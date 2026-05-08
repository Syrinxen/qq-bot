const POLL_MS = 3000;

const state = {
  dashboard: null,
  selectedBotId: null,
  activeLogTab: "bot",
  editingBotId: null,
  seenQrKey: null,
  refreshInFlight: false,
};

const elements = {
  botList: document.getElementById("botList"),
  heroTitle: document.getElementById("heroTitle"),
  heroSubtitle: document.getElementById("heroSubtitle"),
  heroStatus: document.getElementById("heroStatus"),
  statusSummary: document.getElementById("statusSummary"),
  suggestions: document.getElementById("suggestions"),
  processGrid: document.getElementById("processGrid"),
  logTabs: document.getElementById("logTabs"),
  logOutput: document.getElementById("logOutput"),
  qrContainer: document.getElementById("qrContainer"),
  startAllButton: document.getElementById("startAllButton"),
  stopAllButton: document.getElementById("stopAllButton"),
  startSelectedButton: document.getElementById("startSelectedButton"),
  stopSelectedButton: document.getElementById("stopSelectedButton"),
  addBotButton: document.getElementById("addBotButton"),
  editSelectedButton: document.getElementById("editSelectedButton"),
  removeSelectedButton: document.getElementById("removeSelectedButton"),
  modalBackdrop: document.getElementById("modalBackdrop"),
  closeModalButton: document.getElementById("closeModalButton"),
  modalTitle: document.getElementById("modalTitle"),
  botForm: document.getElementById("botForm"),
  qrModalBackdrop: document.getElementById("qrModalBackdrop"),
  closeQrModalButton: document.getElementById("closeQrModalButton"),
  qrModalBody: document.getElementById("qrModalBody"),
  qrModalTitle: document.getElementById("qrModalTitle"),
};

bootstrap().catch((error) => {
  console.error(error);
  window.controlCenter.showError("Dashboard Failed", error.message || String(error));
});

async function bootstrap() {
  bindEvents();
  await refreshDashboard();
  window.setInterval(refreshDashboard, POLL_MS);
}

function bindEvents() {
  elements.startAllButton.addEventListener("click", async () => withAction(() => window.controlCenter.startAll()));
  elements.stopAllButton.addEventListener("click", async () => withAction(() => window.controlCenter.stopAll()));
  elements.startSelectedButton.addEventListener("click", async () => {
    const bot = getSelectedBot();
    if (!bot) return;
    await withAction(() => window.controlCenter.startBot(bot.bot.id));
  });
  elements.stopSelectedButton.addEventListener("click", async () => {
    const bot = getSelectedBot();
    if (!bot) return;
    await withAction(() => window.controlCenter.stopBot(bot.bot.id));
  });
  elements.addBotButton.addEventListener("click", () => openBotModal());
  elements.editSelectedButton.addEventListener("click", () => {
    const selected = getSelectedBot();
    if (!selected) return;
    openBotModal(selected.bot);
  });
  elements.removeSelectedButton.addEventListener("click", onRemoveSelectedBot);
  elements.closeModalButton.addEventListener("click", closeBotModal);
  elements.modalBackdrop.addEventListener("click", (event) => {
    if (event.target === elements.modalBackdrop) closeBotModal();
  });
  elements.closeQrModalButton.addEventListener("click", closeQrModal);
  elements.qrModalBackdrop.addEventListener("click", (event) => {
    if (event.target === elements.qrModalBackdrop) closeQrModal();
  });
  elements.botForm.addEventListener("submit", onSubmitBotForm);
}

async function refreshDashboard() {
  if (state.refreshInFlight) return;
  state.refreshInFlight = true;
  try {
    const dashboard = await window.controlCenter.getDashboard();
    state.dashboard = dashboard;

    if (!state.selectedBotId && dashboard.bots.length) {
      state.selectedBotId = dashboard.bots[0].bot.id;
    }

    if (!dashboard.bots.some((item) => item.bot.id === state.selectedBotId) && dashboard.bots.length) {
      state.selectedBotId = dashboard.bots[0].bot.id;
    }

    render();
  } finally {
    state.refreshInFlight = false;
  }
}

function render() {
  renderBotList();

  const selected = getSelectedBot();
  if (!selected) {
    elements.heroTitle.textContent = "没有可用机器人";
    elements.heroSubtitle.textContent = "先创建一个实例，再开始监控与控制。";
    setHeroStatus("空闲", "offline");
    elements.statusSummary.innerHTML = "";
    elements.suggestions.innerHTML = renderEmptyState("当前没有机器人配置。");
    elements.processGrid.innerHTML = "";
    elements.logTabs.innerHTML = "";
    elements.logOutput.textContent = "";
    renderQr(null);
    return;
  }

  elements.heroTitle.textContent = selected.bot.name;
  elements.heroSubtitle.textContent = `${selected.bot.qq} | ${selected.bot.onebotWsUrl}`;
  setHeroStatus(selected.status.label, selected.status.level);

  renderStatusSummary(selected);
  renderSuggestions(selected);
  renderProcesses(selected);
  renderLogs(selected);
  renderQr(selected.qrCode);
  syncQrModal(selected);
}

function renderBotList() {
  const bots = state.dashboard?.bots || [];
  elements.botList.innerHTML = bots
    .map((entry) => {
      const isActive = entry.bot.id === state.selectedBotId;
      const processCount = entry.processes.filter((item) => item.pid).length;
      return `
        <button class="bot-item ${isActive ? "active" : ""}" data-bot-id="${entry.bot.id}">
          <div class="bot-topline">
            <div>
              <h3 class="bot-name">${escapeHtml(entry.bot.name)}</h3>
              <p class="bot-meta">${escapeHtml(entry.bot.qq)}</p>
            </div>
            <span class="${statusChipClass(entry.status.level)}">${escapeHtml(entry.status.label)}</span>
          </div>
          <div class="bot-bottomline">
            <span class="bot-meta">${escapeHtml((entry.bot.features || []).join(" / ") || "pdf")}</span>
            <span class="bot-meta">${processCount} 个运行进程</span>
          </div>
        </button>
      `;
    })
    .join("");

  for (const button of elements.botList.querySelectorAll("[data-bot-id]")) {
    button.addEventListener("click", () => {
      state.selectedBotId = button.dataset.botId;
      render();
    });
  }
}

function renderStatusSummary(selected) {
  const connectedAt = selected.status.timestamps?.botConnectedAt;
  const cards = [
    {
      label: "QQ 进程",
      value: selected.status.qqRunning ? "在线" : "离线",
      meta: selected.status.qqRunning ? "桌面客户端已运行" : "等待 QQ 拉起",
    },
    {
      label: "NapCat",
      value: selected.status.napcatRunning ? "已启动" : "未启动",
      meta: selected.status.napcatRunning ? "桥接层正常驻留" : "等待桥接进程启动",
    },
    {
      label: "OneBot",
      value: selected.status.onebotPortOpen ? "可连接" : "不可用",
      meta: selected.status.onebotPortOpen ? "3001 端口响应中" : "接口尚未就绪",
    },
    {
      label: "机器人链路",
      value: selected.status.botConnected ? "已接通" : "等待中",
      meta: connectedAt ? `最近接通 ${formatDateTime(connectedAt)}` : "尚未建立事件链路",
    },
  ];

  elements.statusSummary.innerHTML = cards
    .map(
      (card) => `
        <article class="summary-card">
          <p class="summary-label">${escapeHtml(card.label)}</p>
          <p class="summary-value">${escapeHtml(card.value)}</p>
          <p class="summary-meta">${escapeHtml(card.meta)}</p>
        </article>
      `
    )
    .join("");
}

function renderSuggestions(selected) {
  if (!selected.suggestions.length) {
    elements.suggestions.innerHTML = `
      <article class="suggestion-card">
        <p>当前没有需要处理的异常，控制台正处于稳定监测状态。</p>
      </article>
    `;
    return;
  }

  elements.suggestions.innerHTML = selected.suggestions
    .map(
      (text) => `
        <article class="suggestion-card">
          <p>${escapeHtml(text)}</p>
        </article>
      `
    )
    .join("");
}

function renderProcesses(selected) {
  elements.processGrid.innerHTML = selected.processes
    .map((processInfo) => {
      const cpu = clamp(processInfo.cpu || 0, 0, 100);
      const memoryMb = Math.max(0, Math.round((processInfo.memory || 0) / 1024 / 1024));
      const memoryWidth = clamp(memoryMb / 8, 0, 100);
      const isRunning = Boolean(processInfo.pid);

      return `
        <article class="process-card">
          <div class="process-heading">
            <div>
              <p class="process-label">${escapeHtml(processInfo.key)}</p>
              <h4 class="process-name">${escapeHtml(isRunning ? processInfo.name || processInfo.key : "未运行")}</h4>
            </div>
            <span class="${statusChipClass(isRunning ? "healthy" : "offline")}">${isRunning ? `PID ${processInfo.pid}` : "离线"}</span>
          </div>

          <div class="process-metrics">
            <div>
              <div class="metric-line">
                <span class="metric-title">CPU</span>
                <span class="metric-value">${cpu.toFixed(1)}%</span>
              </div>
              <div class="metric-bar"><span style="width:${cpu}%"></span></div>
            </div>

            <div>
              <div class="metric-line">
                <span class="metric-title">内存</span>
                <span class="metric-value">${escapeHtml(processInfo.memoryLabel)}</span>
              </div>
              <div class="metric-bar"><span style="width:${memoryWidth}%"></span></div>
            </div>
          </div>

          <p class="${isRunning ? "process-command" : "process-empty"}">${escapeHtml(
            processInfo.commandLine || "当前没有挂接到该实例的进程。"
          )}</p>
        </article>
      `;
    })
    .join("");
}

function renderLogs(selected) {
  const tabs = [
    { key: "bot", label: "Bot 输出" },
    { key: "botErr", label: "Bot 错误" },
    { key: "napcat", label: "NapCat 输出" },
    { key: "napcatErr", label: "NapCat 错误" },
  ];

  if (!tabs.some((item) => item.key === state.activeLogTab)) {
    state.activeLogTab = "bot";
  }

  elements.logTabs.innerHTML = tabs
    .map(
      (tab) => `
        <button class="log-tab ${tab.key === state.activeLogTab ? "active" : ""}" data-log-tab="${tab.key}">
          ${escapeHtml(tab.label)}
        </button>
      `
    )
    .join("");

  for (const button of elements.logTabs.querySelectorAll("[data-log-tab]")) {
    button.addEventListener("click", () => {
      state.activeLogTab = button.dataset.logTab;
      renderLogs(selected);
    });
  }

  elements.logOutput.textContent = selected.logs[state.activeLogTab] || "当前日志为空。";
}

function renderQr(qrCode) {
  if (!qrCode) {
    elements.qrContainer.className = "qr-stage is-empty";
    elements.qrContainer.innerHTML = `<p class="qr-placeholder">当前没有登录挑战</p>`;
    return;
  }

  elements.qrContainer.className = "qr-stage";
  elements.qrContainer.innerHTML = `
    <div class="qr-frame">
      <img src="${qrCode.dataUrl}" alt="QQ 登录二维码" />
      <p class="qr-meta">二维码更新时间：${formatDateTime(qrCode.updatedAt)}</p>
    </div>
  `;
}

function syncQrModal(selected) {
  const qrCode = selected?.qrCode;
  const qrKey = qrCode ? `${selected.bot.id}:${qrCode.updatedAt}` : null;

  if (!qrCode || !selected.status.qrRequired) {
    if (state.seenQrKey && state.seenQrKey === qrKey) {
      closeQrModal();
    }
    return;
  }

  if (state.seenQrKey === qrKey) return;

  state.seenQrKey = qrKey;
  elements.qrModalTitle.textContent = `${selected.bot.name} 需要重新登录`;
  elements.qrModalBody.innerHTML = `
    <div class="qr-modal-card">
      <img src="${qrCode.dataUrl}" alt="QQ 登录二维码弹窗" />
      <p>请使用手机 QQ 扫描二维码恢复登录。<br />更新时间：${formatDateTime(qrCode.updatedAt)}</p>
    </div>
  `;
  elements.qrModalBackdrop.classList.remove("hidden");
}

function closeQrModal() {
  elements.qrModalBackdrop.classList.add("hidden");
}

function openBotModal(bot) {
  state.editingBotId = bot?.id || null;
  elements.modalTitle.textContent = bot ? "编辑机器人" : "新增机器人";
  elements.botForm.name.value = bot?.name || "";
  elements.botForm.id.value = bot?.id || "";
  elements.botForm.qq.value = bot?.qq || "";
  elements.botForm.onebotWsUrl.value = bot?.onebotWsUrl || "ws://127.0.0.1:3001";
  elements.botForm.projectPath.value = bot?.projectPath || "";
  elements.botForm.napcatShell.value = bot?.napcatShell || "";
  elements.botForm.qqExe.value = bot?.qqExe || "";
  elements.botForm.qrCodePath.value = bot?.qrCodePath || "";
  elements.botForm.env.value = JSON.stringify(bot?.env || {}, null, 2);
  elements.modalBackdrop.classList.remove("hidden");
}

function closeBotModal() {
  elements.modalBackdrop.classList.add("hidden");
  state.editingBotId = null;
  elements.botForm.reset();
}

async function onSubmitBotForm(event) {
  event.preventDefault();

  try {
    const formData = new FormData(elements.botForm);
    const envText = String(formData.get("env") || "{}").trim();
    const env = envText ? JSON.parse(envText) : {};

    const robot = {
      id: String(formData.get("id") || "").trim(),
      name: String(formData.get("name") || "").trim(),
      qq: String(formData.get("qq") || "").trim(),
      onebotWsUrl: String(formData.get("onebotWsUrl") || "").trim(),
      projectPath: String(formData.get("projectPath") || "").trim(),
      napcatShell: String(formData.get("napcatShell") || "").trim(),
      qqExe: String(formData.get("qqExe") || "").trim(),
      qrCodePath: String(formData.get("qrCodePath") || "").trim(),
      env,
    };

    const bots = state.dashboard?.bots.map((item) => item.bot) || [];
    const nextBots = state.editingBotId
      ? bots.map((item) => (item.id === state.editingBotId ? robot : item))
      : [...bots, robot];

    await withAction(() => window.controlCenter.saveBots(nextBots));
    state.selectedBotId = robot.id;
    closeBotModal();
  } catch (error) {
    console.error(error);
    window.controlCenter.showError("配置无效", error.message || String(error));
  }
}

async function onRemoveSelectedBot() {
  const selected = getSelectedBot();
  if (!selected) return;
  const confirmed = window.confirm(`确认移除 ${selected.bot.name} 吗？这只会从控制台配置中移除该实例。`);
  if (!confirmed) return;

  const bots = state.dashboard?.bots.map((item) => item.bot).filter((item) => item.id !== selected.bot.id) || [];
  await withAction(() => window.controlCenter.saveBots(bots));
  state.selectedBotId = bots[0]?.id || null;
}

async function withAction(task) {
  try {
    await task();
    await refreshDashboard();
  } catch (error) {
    console.error(error);
    await window.controlCenter.showError("操作失败", error.message || String(error));
  }
}

function getSelectedBot() {
  return state.dashboard?.bots.find((item) => item.bot.id === state.selectedBotId) || null;
}

function setHeroStatus(label, level) {
  elements.heroStatus.textContent = label;
  elements.heroStatus.className = statusChipClass(level);
}

function statusChipClass(level) {
  const normalized = ["healthy", "warning", "degraded", "offline"].includes(level) ? level : "offline";
  return `status-chip status-chip-${normalized}`;
}

function formatDateTime(isoString) {
  if (!isoString) return "--";
  return new Date(isoString).toLocaleString("zh-CN", { hour12: false });
}

function renderEmptyState(text) {
  return `<article class="suggestion-card"><p class="empty-copy">${escapeHtml(text)}</p></article>`;
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}
