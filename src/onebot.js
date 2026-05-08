const WebSocket = require("ws");

class OneBotClient {
  constructor({ wsUrl, accessToken, logger }) {
    this.wsUrl = wsUrl;
    this.accessToken = accessToken;
    this.logger = logger || console;
    this.ws = null;
    this.seq = 0;
    this.pending = new Map();
    this.handlers = new Set();
    this.reconnectDelayMs = 1000;
    this.reconnectTimer = null;
  }

  connect() {
    clearTimeout(this.reconnectTimer);
    this.logger.info("Connecting OneBot WebSocket:", this.wsUrl);

    this.ws = new WebSocket(this.buildUrl(), {
      headers: this.accessToken ? { Authorization: `Bearer ${this.accessToken}` } : undefined,
    });

    this.ws.on("open", () => {
      this.reconnectDelayMs = 1000;
      this.logger.info("OneBot WebSocket connected");
    });

    this.ws.on("message", (raw) => this.onMessage(raw));
    this.ws.on("close", () => this.scheduleReconnect("OneBot WebSocket closed"));
    this.ws.on("error", (err) => this.logger.error("OneBot WebSocket error:", err.message));
  }

  onEvent(handler) {
    this.handlers.add(handler);
  }

  buildUrl() {
    if (!this.accessToken) return this.wsUrl;
    const url = new URL(this.wsUrl);
    if (!url.searchParams.has("access_token")) {
      url.searchParams.set("access_token", this.accessToken);
    }
    return url.toString();
  }

  onMessage(raw) {
    let payload;
    try {
      payload = JSON.parse(raw.toString());
    } catch {
      return;
    }

    if (payload.echo && this.pending.has(payload.echo)) {
      const { resolve, reject, timer } = this.pending.get(payload.echo);
      clearTimeout(timer);
      this.pending.delete(payload.echo);
      if (payload.status === "ok" || payload.retcode === 0) {
        resolve(payload.data);
      } else {
        reject(new Error(payload.wording || payload.message || `OneBot retcode ${payload.retcode}`));
      }
      return;
    }

    for (const handler of this.handlers) {
      Promise.resolve(handler(payload)).catch((err) => this.logger.error("Event handler failed:", err.message));
    }
  }

  scheduleReconnect(reason) {
    this.logger.warn(`${reason}; reconnecting in ${this.reconnectDelayMs}ms`);
    clearTimeout(this.reconnectTimer);
    this.reconnectTimer = setTimeout(() => this.connect(), this.reconnectDelayMs);
    this.reconnectDelayMs = Math.min(this.reconnectDelayMs * 2, 30000);
  }

  call(action, params = {}, timeoutMs = 15000) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return Promise.reject(new Error("OneBot WebSocket is not connected"));
    }

    const echo = `qqbot-${Date.now()}-${++this.seq}`;
    this.ws.send(JSON.stringify({ action, params, echo }));

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(echo);
        reject(new Error(`OneBot action timeout: ${action}`));
      }, timeoutMs);
      this.pending.set(echo, { resolve, reject, timer });
    });
  }
}

module.exports = { OneBotClient };
