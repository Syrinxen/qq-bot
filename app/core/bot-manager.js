const fs = require("fs");
const fsp = require("fs/promises");
const net = require("net");
const os = require("os");
const path = require("path");
const { spawn, execFile } = require("child_process");
const { promisify } = require("util");
const pidusage = require("pidusage");

const execFileAsync = promisify(execFile);
const projectRoot = path.resolve(__dirname, "..", "..");
const configDir = path.join(projectRoot, "config");
const configPath = path.join(configDir, "bots.json");
const stateRoot = path.join(projectRoot, "work", "control-center");
const powershellExe = path.join(process.env.SystemRoot || "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");

class BotManager {
  constructor() {
    this.nodeExe = null;
    this.cachedBots = [];
  }

  async init() {
    await fsp.mkdir(configDir, { recursive: true });
    await fsp.mkdir(stateRoot, { recursive: true });
    await this.ensureConfig();
    this.nodeExe = await resolveNodeExe();
  }

  async ensureConfig() {
    if (fs.existsSync(configPath)) return;
    const defaultConfig = [
      {
        id: "maid-3848862515",
        name: "Maid 3848862515",
        qq: "3848862515",
        projectPath: projectRoot,
        onebotWsUrl: "ws://127.0.0.1:3001",
        napcatShell: "D:\\Codex\\napcat\\shell",
        qqExe: "D:\\qq\\QQ.exe",
        qrCodePath: "D:\\Codex\\napcat\\shell\\cache\\qrcode.png",
        env: {
          CONTENT_PROVIDER: "script",
          PDF_SCRIPT_COMMAND: "python",
          PDF_SCRIPT_PATH: "scripts\\pdf\\jmcomic_to_pdf.py",
          PDF_SCRIPT_OPTION_PATH: "scripts\\pdf\\jmcomic_option.yml",
          PDF_SCRIPT_CLEAN_IMAGES: "true",
          PDF_SCRIPT_TIMEOUT_MS: "900000",
          KEEP_WORK_FILES: "false",
        },
      },
    ];
    await fsp.writeFile(configPath, JSON.stringify(defaultConfig, null, 2), "utf8");
  }

  async listBots() {
    const raw = JSON.parse(await fsp.readFile(configPath, "utf8"));
    this.cachedBots = raw.map((item) => this.normalizeBot(item));
    return this.cachedBots;
  }

  async saveBots(bots) {
    const normalized = bots.map((item) => this.normalizeBot(item));
    await fsp.writeFile(configPath, JSON.stringify(normalized, null, 2), "utf8");
    this.cachedBots = normalized;
    return normalized;
  }

  normalizeBot(bot) {
    const id = safeId(bot.id || bot.qq || `bot-${Date.now()}`);
    const projectPathValue = path.resolve(bot.projectPath || projectRoot);
    const stateDir = path.join(stateRoot, id);

    return {
      id,
      name: bot.name || `Robot ${bot.qq || id}`,
      qq: String(bot.qq || ""),
      features: String(bot.env?.BOT_FEATURES || "pdf")
        .split(",")
        .map((item) => item.trim().toLowerCase())
        .filter(Boolean),
      projectPath: projectPathValue,
      onebotWsUrl: bot.onebotWsUrl || "ws://127.0.0.1:3001",
      onebotAccessToken: bot.onebotAccessToken || "",
      napcatShell: path.resolve(bot.napcatShell || "D:\\Codex\\napcat\\shell"),
      qqExe: path.resolve(bot.qqExe || "D:\\qq\\QQ.exe"),
      qrCodePath: path.resolve(bot.qrCodePath || path.join(bot.napcatShell || "D:\\Codex\\napcat\\shell", "cache", "qrcode.png")),
      env: { ...(bot.env || {}) },
      stateDir,
      botLogPath: bot.botLogPath ? path.resolve(bot.botLogPath) : path.join(stateDir, "bot.log"),
      botErrLogPath: bot.botErrLogPath ? path.resolve(bot.botErrLogPath) : path.join(stateDir, "bot.err.log"),
      legacyBotLogPath: path.join(projectPathValue, "bot.log"),
      legacyBotErrLogPath: path.join(projectPathValue, "bot.err.log"),
      runtimePath: path.join(stateDir, "runtime.json"),
    };
  }

  async getDashboardState() {
    const bots = await this.listBots();
    const processList = await queryRelevantProcesses();
    return {
      updatedAt: new Date().toISOString(),
      bots: await Promise.all(bots.map((bot) => this.getBotState(bot, processList))),
    };
  }

  async getBotState(bot, processList) {
    await fsp.mkdir(bot.stateDir, { recursive: true });

    const runtime = await readJson(bot.runtimePath, {});
    const processMatches = resolveProcessMatches(bot, runtime, processList);
    const metrics = await collectMetrics(processMatches);
    const logs = await this.readLogs(bot);
    const onebotPort = parseWsPort(bot.onebotWsUrl);
    const onebotPortOpen = onebotPort ? await isPortOpen(onebotPort.host, onebotPort.port) : false;

    const napcatSignals = analyzeNapcatLog(logs.napcat);
    const botSignals = analyzeBotLog(logs.bot, logs.botErr);
    const qrCode = await getQrCodePayload(bot.qrCodePath);
    const qrRequired = Boolean(qrCode) && (!napcatSignals.onebotStartedAt || qrCode.updatedAt >= napcatSignals.onebotStartedAt);

    return {
      bot,
      runtime,
      status: summarizeStatus({
        processMatches,
        metrics,
        botSignals,
        napcatSignals,
        qrRequired,
        onebotPortOpen,
      }),
      qrCode,
      metrics,
      processes: formatProcesses(processMatches, metrics),
      logs,
      suggestions: buildSuggestions({ processMatches, botSignals, napcatSignals, qrRequired, onebotPortOpen }),
    };
  }

  async startBotInstance(botId) {
    const bot = await this.getBotById(botId);
    const runtime = await readJson(bot.runtimePath, {});

    await this.startNapcat(bot, runtime);
    await delay(2500);
    await this.startWorker(bot, runtime);

    return this.getDashboardState();
  }

  async stopBotInstance(botId) {
    const bot = await this.getBotById(botId);
    const runtime = await readJson(bot.runtimePath, {});

    await this.stopWorker(bot, runtime);
    await this.stopNapcat(bot, runtime);
    await writeJson(bot.runtimePath, {
      ...runtime,
      botPid: null,
      napcatPid: null,
      lastStoppedAt: new Date().toISOString(),
    });

    return this.getDashboardState();
  }

  async startAll() {
    const bots = await this.listBots();
    for (const bot of bots) {
      await this.startBotInstance(bot.id);
    }
    return this.getDashboardState();
  }

  async stopAll() {
    const bots = await this.listBots();
    for (const bot of bots) {
      await this.stopBotInstance(bot.id);
    }
    return this.getDashboardState();
  }

  async startNapcat(bot, runtime) {
    const processList = await queryRelevantProcesses();
    const napcatMatches = findNapcatProcesses(bot, runtime, processList);
    const existing = napcatMatches[0] || null;
    if (napcatMatches.length > 1) {
      await killExtraProcesses(napcatMatches.slice(1));
    }
    if (existing) {
      await writeJson(bot.runtimePath, {
        ...runtime,
        napcatPid: existing.pid,
        lastAttachedAt: new Date().toISOString(),
      });
      return existing.pid;
    }

    const running = runtime.napcatPid && (await isPidRunning(runtime.napcatPid));
    if (running) return runtime.napcatPid;

    const shellDir = bot.napcatShell;
    const mainPath = path.join(shellDir, "napcat.mjs").replace(/\\/g, "/");
    await fsp.mkdir(shellDir, { recursive: true });
    await fsp.writeFile(path.join(shellDir, "loadNapCat.js"), `(async () => {await import('file:///${mainPath}')})()`, "utf8");

    const child = spawn(path.join(shellDir, "NapCatWinBootMain.exe"), [bot.qqExe, path.join(shellDir, "NapCatWinBootHook.dll"), bot.qq], {
      cwd: shellDir,
      detached: true,
      windowsHide: true,
      env: {
        ...process.env,
        NAPCAT_PATCH_PACKAGE: path.join(shellDir, "qqnt.json"),
        NAPCAT_LOAD_PATH: path.join(shellDir, "loadNapCat.js"),
        NAPCAT_INJECT_PATH: path.join(shellDir, "NapCatWinBootHook.dll"),
        NAPCAT_LAUNCHER_PATH: path.join(shellDir, "NapCatWinBootMain.exe"),
        NAPCAT_MAIN_PATH: path.join(shellDir, "napcat.mjs"),
      },
      stdio: [
        "ignore",
        fs.openSync(path.join(shellDir, "napcat.log"), "a"),
        fs.openSync(path.join(shellDir, "napcat.err.log"), "a"),
      ],
    });
    child.unref();

    await writeJson(bot.runtimePath, {
      ...runtime,
      napcatPid: child.pid,
      lastStartedAt: new Date().toISOString(),
    });

    return child.pid;
  }

  async stopNapcat(bot, runtime) {
    if (runtime.napcatPid) {
      await killPid(runtime.napcatPid);
    }

    const processList = await queryRelevantProcesses();
    const napcatMatches = findNapcatProcesses(bot, runtime, processList);
    await killExtraProcesses(napcatMatches);
    const qqProcess = processList.find((item) => item.name === "QQ.exe" && item.commandLine.includes(`-q ${bot.qq}`));
    if (qqProcess) {
      await killPid(qqProcess.pid);
    }
  }

  async startWorker(bot, runtime) {
    const processList = await queryRelevantProcesses();
    const botMatches = findBotProcesses(bot, runtime, processList);
    const existing = botMatches[0] || null;
    if (botMatches.length > 1) {
      await killExtraProcesses(botMatches.slice(1));
    }
    if (existing) {
      await writeJson(bot.runtimePath, {
        ...runtime,
        botPid: existing.pid,
        lastAttachedAt: new Date().toISOString(),
      });
      return existing.pid;
    }

    const running = runtime.botPid && (await isPidRunning(runtime.botPid));
    if (running) return runtime.botPid;

    await fsp.mkdir(bot.stateDir, { recursive: true });
    const envFileValues = await readEnvFile(path.join(bot.projectPath, ".env"));
    const child = spawn(this.nodeExe, ["src/bot.js"], {
      cwd: bot.projectPath,
      detached: true,
      windowsHide: true,
      env: {
        ...process.env,
        ...envFileValues,
        ...bot.env,
        ONEBOT_WS_URL: bot.onebotWsUrl,
        ONEBOT_ACCESS_TOKEN: bot.onebotAccessToken || envFileValues.ONEBOT_ACCESS_TOKEN || "",
        EXPECTED_QQ: bot.qq,
        REQUIRE_EXPECTED_QQ: "true",
      },
      stdio: [
        "ignore",
        fs.openSync(bot.botLogPath, "a"),
        fs.openSync(bot.botErrLogPath, "a"),
      ],
    });
    child.unref();

    await writeJson(bot.runtimePath, {
      ...runtime,
      botPid: child.pid,
      lastStartedAt: new Date().toISOString(),
    });

    return child.pid;
  }

  async stopWorker(bot, runtime) {
    if (runtime.botPid) {
      await killPid(runtime.botPid);
    }

    const processList = await queryRelevantProcesses();
    const botMatches = findBotProcesses(bot, runtime, processList);
    await killExtraProcesses(botMatches);
  }

  async readLogs(bot) {
    const napcatLogPath = path.join(bot.napcatShell, "napcat.log");
    const napcatErrLogPath = path.join(bot.napcatShell, "napcat.err.log");
    return {
      bot: await tailAnyFile([bot.botLogPath, bot.legacyBotLogPath]),
      botErr: await tailAnyFile([bot.botErrLogPath, bot.legacyBotErrLogPath]),
      napcat: await tailFile(napcatLogPath),
      napcatErr: await tailFile(napcatErrLogPath),
    };
  }

  async getBotById(botId) {
    const bots = this.cachedBots.length ? this.cachedBots : await this.listBots();
    const bot = bots.find((item) => item.id === botId);
    if (!bot) {
      throw new Error(`Bot not found: ${botId}`);
    }
    return bot;
  }
}

function summarizeStatus({ processMatches, botSignals, napcatSignals, qrRequired, onebotPortOpen }) {
  const botRunning = Boolean(processMatches.bot);
  const napcatRunning = Boolean(processMatches.napcat);
  const qqRunning = Boolean(processMatches.qq);
  const botConnected = Boolean(botSignals.connectedAt);
  const onebotStarted = Boolean(napcatSignals.onebotStartedAt);

  let level = "offline";
  let label = "Stopped";

  if (qrRequired) {
    level = "warning";
    label = "Login Required";
  } else if (botRunning && napcatRunning && qqRunning && botConnected && onebotPortOpen) {
    level = "healthy";
    label = "Running";
  } else if (botRunning || napcatRunning || qqRunning) {
    level = "degraded";
    label = onebotStarted ? "Waiting for Bot" : "Starting";
  }

  return {
    level,
    label,
    botRunning,
    napcatRunning,
    qqRunning,
    botConnected,
    onebotStarted,
    onebotPortOpen,
    qrRequired,
    timestamps: {
      botConnectedAt: botSignals.connectedAt,
      onebotStartedAt: napcatSignals.onebotStartedAt,
      qrUpdatedAt: qrRequired ? napcatSignals.qrPromptAt : null,
    },
  };
}

function buildSuggestions({ processMatches, botSignals, napcatSignals, qrRequired, onebotPortOpen }) {
  const suggestions = [];
  if (qrRequired) {
    suggestions.push("登录状态已失效，请在二维码弹窗中扫码完成 QQ 重新授权。");
  }
  if (processMatches.napcat && !onebotPortOpen) {
    suggestions.push("NapCat 进程已启动，但 OneBot 端口不可用。请检查 NapCat 登录和端口配置。");
  }
  if (processMatches.bot && !botSignals.connectedAt) {
    suggestions.push("机器人进程已运行，但尚未连上 OneBot。通常等待 NapCat 登录完成后会自动恢复。");
  }
  if (botSignals.errorSummary) {
    suggestions.push(`最近一次机器人错误：${botSignals.errorSummary}`);
  }
  if (napcatSignals.loginErrorSummary) {
    suggestions.push(`NapCat 登录异常：${napcatSignals.loginErrorSummary}`);
  }
  return suggestions;
}

function formatProcesses(processMatches, metrics) {
  return ["bot", "napcat", "qq"].map((key) => {
    const processInfo = processMatches[key];
    return {
      key,
      pid: processInfo ? processInfo.pid : null,
      name: processInfo ? processInfo.name : null,
      commandLine: processInfo ? processInfo.commandLine : null,
      cpu: metrics[key]?.cpu ?? 0,
      memory: metrics[key]?.memory ?? 0,
      memoryLabel: formatBytes(metrics[key]?.memory ?? 0),
    };
  });
}

function analyzeBotLog(log, errorLog) {
  const lines = (log || "").split(/\r?\n/).filter(Boolean);
  const errorLines = `${log || ""}\n${errorLog || ""}`.split(/\r?\n/).filter(Boolean);
  return {
    connectedAt: extractLatestIso(lines, "OneBot WebSocket connected"),
    errorSummary: extractLatestError(errorLines),
  };
}

function analyzeNapcatLog(log) {
  const lines = (log || "").split(/\r?\n/).filter(Boolean);
  return {
    onebotStartedAt: extractLatestNapcatTimestamp(lines, "Server Started") || extractLatestNapcatTimestamp(lines, "WebSocket"),
    qrPromptAt: extractLatestNapcatTimestamp(lines, "二维码已保存"),
    loginErrorSummary: extractLatestNapcatError(lines),
  };
}

function extractLatestIso(lines, keyword) {
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    if (!lines[index].includes(keyword)) continue;
    const match = lines[index].match(/^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z)/);
    return match ? match[1] : null;
  }
  return null;
}

function extractLatestNapcatTimestamp(lines, keyword) {
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    if (!lines[index].includes(keyword)) continue;
    const match = lines[index].match(/(\d{2}-\d{2} \d{2}:\d{2}:\d{2})/);
    if (!match) return null;
    const year = new Date().getFullYear();
    const parsed = new Date(`${year}-${match[1].replace(" ", "T")}`);
    return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
  }
  return null;
}

function extractLatestError(lines) {
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    if (lines[index].includes("ERROR") || lines[index].includes("Error") || lines[index].includes("错误")) {
      return lines[index].trim();
    }
  }
  return null;
}

function extractLatestNapcatError(lines) {
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    if (lines[index].includes("error") || lines[index].includes("错误")) {
      return lines[index].trim();
    }
  }
  return null;
}

async function getQrCodePayload(qrCodePath) {
  try {
    const stat = await fsp.stat(qrCodePath);
    if (!stat.size) return null;
    const bytes = await fsp.readFile(qrCodePath);
    return {
      updatedAt: stat.mtime.toISOString(),
      dataUrl: `data:image/png;base64,${bytes.toString("base64")}`,
    };
  } catch {
    return null;
  }
}

async function tailFile(filePath, lineCount = 120) {
  try {
    const text = await fsp.readFile(filePath, "utf8");
    return text.split(/\r?\n/).slice(-lineCount).join(os.EOL).trim();
  } catch {
    return "";
  }
}

async function tailAnyFile(filePaths, lineCount = 120) {
  for (const filePath of filePaths) {
    const content = await tailFile(filePath, lineCount);
    if (content) return content;
  }
  return "";
}

async function queryRelevantProcesses() {
  const script = `
    $items = Get-CimInstance Win32_Process |
      Where-Object { $_.Name -in @('QQ.exe','NapCatWinBootMain.exe','node.exe') } |
      Select-Object ProcessId,Name,CommandLine
    $items | ConvertTo-Json -Compress
  `;

  try {
    const { stdout } = await execFileAsync(powershellExe, ["-NoProfile", "-Command", script], { windowsHide: true, maxBuffer: 1024 * 1024 * 4 });
    if (!stdout.trim()) return [];
    const parsed = JSON.parse(stdout);
    const list = Array.isArray(parsed) ? parsed : [parsed];
    return list.map((item) => ({
      pid: Number(item.ProcessId),
      name: item.Name,
      commandLine: item.CommandLine || "",
    }));
  } catch {
    return [];
  }
}

function resolveProcessMatches(bot, runtime, processList) {
  const qq = processList.find((item) => item.name === "QQ.exe" && item.commandLine.includes(`-q ${bot.qq}`)) || null;
  const napcat = findNapcatProcesses(bot, runtime, processList)[0] || null;
  const botProcess = findBotProcesses(bot, runtime, processList)[0] || null;

  return { qq, napcat, bot: botProcess };
}

function findNapcatProcesses(bot, runtime, processList) {
  const matches = processList.filter(
    (item) =>
      item.name === "NapCatWinBootMain.exe" &&
      (item.commandLine.includes(bot.qq) || (runtime.napcatPid && item.pid === runtime.napcatPid))
  );
  return preferKnownPid(matches, runtime.napcatPid);
}

function findBotProcesses(bot, runtime, processList) {
  const matches = processList.filter((item) => {
    if (item.name !== "node.exe") return false;
    const isBotCommand = item.commandLine.includes("src\\bot.js") || item.commandLine.includes("src/bot.js");
    if (!isBotCommand) return false;
    return item.commandLine.includes(bot.projectPath) || item.pid === runtime.botPid || item.commandLine.trim() === "node  src/bot.js";
  });

  return preferKnownPid(matches, runtime.botPid);
}

function preferKnownPid(matches, preferredPid) {
  const unique = dedupeProcesses(matches);
  return unique.sort((left, right) => {
    if (preferredPid && left.pid === preferredPid) return -1;
    if (preferredPid && right.pid === preferredPid) return 1;
    return right.pid - left.pid;
  });
}

function dedupeProcesses(processes) {
  const seen = new Set();
  return processes.filter((item) => {
    if (seen.has(item.pid)) return false;
    seen.add(item.pid);
    return true;
  });
}

async function collectMetrics(processMatches) {
  const map = {};
  const pids = Object.entries(processMatches)
    .filter(([, processInfo]) => Boolean(processInfo))
    .map(([key, processInfo]) => ({ key, pid: processInfo.pid }));

  for (const { key, pid } of pids) {
    try {
      map[key] = await pidusage(pid);
    } catch {
      map[key] = { cpu: 0, memory: 0 };
    }
  }

  return map;
}

async function readEnvFile(filePath) {
  try {
    const text = await fsp.readFile(filePath, "utf8");
    return text.split(/\r?\n/).reduce((acc, line) => {
      if (!line || line.trim().startsWith("#")) return acc;
      const index = line.indexOf("=");
      if (index === -1) return acc;
      acc[line.slice(0, index).trim()] = line.slice(index + 1).trim();
      return acc;
    }, {});
  } catch {
    return {};
  }
}

async function resolveNodeExe() {
  try {
    const { stdout } = await execFileAsync("where.exe", ["node"], { windowsHide: true });
    const first = stdout.split(/\r?\n/).find(Boolean);
    if (first) return first.trim();
  } catch {}
  return "node";
}

async function isPidRunning(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function killPid(pid) {
  if (!pid) return;
  try {
    process.kill(pid, "SIGTERM");
  } catch {}
  await delay(500);
  try {
    process.kill(pid, "SIGKILL");
  } catch {}
}

async function killExtraProcesses(processes) {
  for (const processInfo of processes) {
    await killPid(processInfo.pid);
  }
}

async function isPortOpen(host, port) {
  return new Promise((resolve) => {
    const socket = net.createConnection({ host, port, timeout: 1500 });
    socket.once("connect", () => {
      socket.destroy();
      resolve(true);
    });
    socket.once("timeout", () => {
      socket.destroy();
      resolve(false);
    });
    socket.once("error", () => resolve(false));
  });
}

function parseWsPort(wsUrl) {
  try {
    const target = new URL(wsUrl);
    return {
      host: target.hostname,
      port: Number(target.port || (target.protocol === "wss:" ? 443 : 80)),
    };
  } catch {
    return null;
  }
}

async function readJson(filePath, fallback) {
  try {
    return JSON.parse(await fsp.readFile(filePath, "utf8"));
  } catch {
    return fallback;
  }
}

async function writeJson(filePath, value) {
  await fsp.mkdir(path.dirname(filePath), { recursive: true });
  await fsp.writeFile(filePath, JSON.stringify(value, null, 2), "utf8");
}

function formatBytes(bytes) {
  if (!bytes) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  let size = bytes;
  let unitIndex = 0;
  while (size >= 1024 && unitIndex < units.length - 1) {
    size /= 1024;
    unitIndex += 1;
  }
  return `${size.toFixed(size >= 10 || unitIndex === 0 ? 0 : 1)} ${units[unitIndex]}`;
}

function safeId(value) {
  return String(value).replace(/[^a-zA-Z0-9_-]/g, "-");
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

module.exports = {
  BotManager,
};
