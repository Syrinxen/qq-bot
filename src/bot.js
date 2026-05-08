require("dotenv").config();

const fsSync = require("fs");
const fs = require("fs/promises");
const path = require("path");
const cfg = require("./config");
const { createChatReply } = require("./chat");
const { createContentPdf } = require("./content");
const { extractContentId, isMentioningSelf, replyTarget, textWithoutMentions } = require("./message");
const { extractMusicQuery, resolveMusicFile } = require("./music");
const { OneBotClient } = require("./onebot");

const logger = {
  info: (...args) => console.log(new Date().toISOString(), "INFO", ...args),
  warn: (...args) => console.warn(new Date().toISOString(), "WARN", ...args),
  error: (...args) => console.error(new Date().toISOString(), "ERROR", ...args),
};

const instanceLock = acquireInstanceLock();
if (!instanceLock.acquired) {
  logger.error(`Another bot instance is already running for lock ${instanceLock.lockPath} (pid ${instanceLock.ownerPid})`);
  process.exit(1);
}

const bot = new OneBotClient({
  wsUrl: cfg.onebotWsUrl,
  accessToken: cfg.onebotAccessToken,
  logger,
});

let selfId = null;
let selfReady = false;
let lastReplyAt = 0;
const seen = new Set();
const activeJobs = new Map();

const featureHandlers = buildFeatureHandlers();

bot.onEvent(handleEvent);
bot.connect();

async function handleEvent(event) {
  if (event.post_type !== "message") return;
  if (!["group", "private"].includes(event.message_type)) return;
  if (event.message_id && seen.has(event.message_id)) return;

  await initializeSelf();
  if (!selfReady) return;
  if (isOwnMessage(event)) return;

  const target = replyTarget(event);
  if (!target) return;

  const mentioned = event.message_type === "group" ? isMentioningSelf(event.message, selfId) : true;
  if (!mentioned) return;

  if (event.message_id) remember(event.message_id);

  const text = textWithoutMentions(event.message);
  const textValue = String(text || "").trim();
  if (!textValue) return;

  for (const handler of featureHandlers) {
    const matched = await handler.match(textValue, event, target);
    if (!matched) continue;

    const now = Date.now();
    if (now - lastReplyAt < cfg.replyCooldownMs) return;
    lastReplyAt = now;

    const key = `${handler.key}:${matched.jobKey}`;
    if (activeJobs.has(key)) {
      await sendText(target, handler.busyMessage(matched));
      return;
    }

    activeJobs.set(key, true);
    try {
      await handler.run(matched, event, target);
    } finally {
      activeJobs.delete(key);
    }
    return;
  }

  if (shouldPromptForMissingId(event, textValue) && cfg.botFeatures.includes("pdf")) {
    logger.info(`Missing PDF ID prompt: ${describeEvent(event, textValue)}`);
    await sendText(target, "请附带数字内容 ID，例如：@bot 1436047");
  }
}

function buildFeatureHandlers() {
  const handlers = [];

  if (cfg.botFeatures.includes("pdf")) {
    handlers.push({
      key: "pdf",
      busyMessage: (matched) => `ID ${matched.contentId} 正在处理中，请稍候。`,
      async match(text) {
        const contentId = extractContentId(text, cfg.contentIdPattern);
        return contentId ? { type: "pdf", contentId, jobKey: contentId } : null;
      },
      async run(matched, event, target) {
        await runPdfJob(target, matched.contentId);
      },
    });
  }

  if (cfg.botFeatures.includes("music")) {
    handlers.push({
      key: "music",
      busyMessage: (matched) => `音乐文件 ${matched.query} 正在准备，请稍候。`,
      async match(text) {
        const query = extractMusicQuery(text, cfg.musicCommandPattern);
        return query ? { type: "music", query, jobKey: query.toLowerCase() } : null;
      },
      async run(matched, event, target) {
        await runMusicJob(target, matched.query);
      },
    });
  }

  if (cfg.botFeatures.includes("chat")) {
    handlers.push({
      key: "chat",
      busyMessage: () => "我正在回复上一条消息，请稍候。",
      async match(text) {
        return { type: "chat", prompt: text, jobKey: "chat" };
      },
      async run(matched, event, target) {
        await runChatJob(target, matched.prompt);
      },
    });
  }

  return handlers;
}

async function initializeSelf() {
  if (selfId !== null) return;

  const login = await bot.call("get_login_info", {});
  selfId = Number(login.user_id);
  logger.info(`Logged in as ${login.nickname || ""} (${selfId})`);

  if (cfg.expectedSelfId && selfId !== cfg.expectedSelfId) {
    logger.error(`Expected QQ ${cfg.expectedSelfId}, but OneBot is logged in as ${selfId}`);
    selfReady = !cfg.requireExpectedSelf;
    return;
  }

  selfReady = true;
}

function isOwnMessage(event) {
  const candidates = [event.user_id, event.sender?.user_id].filter((value) => value !== undefined);
  return candidates.some((value) => Number(value) === selfId);
}

function shouldPromptForMissingId(event, text) {
  if (!text || !text.trim()) return false;
  if (event.message_type === "group") {
    return /\S/.test(text);
  }
  return true;
}

function describeEvent(event, text) {
  return JSON.stringify({
    messageType: event.message_type,
    subType: event.sub_type,
    userId: event.user_id,
    senderId: event.sender?.user_id,
    groupId: event.group_id,
    messageId: event.message_id,
    text,
  });
}

async function runPdfJob(target, contentId) {
  try {
    await sendText(target, `主人，${contentId}任务收到了喵，不要再用力了喵!`);
    const result = await createContentPdf(contentId, cfg, logger);
    await uploadFile(target, result.pdfFile, result.fileName);

    if (!cfg.keepWorkFiles) {
      await fs.rm(result.runDir, { recursive: true, force: true });
      logger.info(`Cleaned work files for ID ${contentId}: ${result.runDir}`);
    }

    await sendText(target, `${contentId}任务完成了喵，要注意身体哦Ciallo～(∠・ω< )⌒★`);
  } catch (err) {
    logger.error(`PDF job failed for ${contentId}:`, err.message);
    await sendText(target, `处理 ID ${contentId} 失败：${err.message}`);
  }
}

async function runMusicJob(target, query) {
  try {
    await sendText(target, `正在准备音乐文件：${query}`);
    const music = await resolveMusicFile(query, cfg);
    await uploadFile(target, music.file, music.fileName);
    await sendText(target, `音乐文件已发送：${music.title}`);
  } catch (err) {
    logger.error(`Music job failed for ${query}:`, err.message);
    await sendText(target, `音乐发送失败：${err.message}`);
  }
}

async function runChatJob(target, prompt) {
  try {
    const reply = await createChatReply(prompt, cfg);
    await sendText(target, reply);
  } catch (err) {
    logger.error(`Chat job failed:`, err.message);
    await sendText(target, `聊天回复失败：${err.message}`);
  }
}

function remember(messageId) {
  seen.add(messageId);
  if (seen.size > 1000) {
    seen.delete(seen.values().next().value);
  }
}

async function sendText(target, text) {
  if (target.type === "group") {
    await bot.call("send_group_msg", {
      group_id: target.groupId,
      message: [
        { type: "at", data: { qq: String(target.userId) } },
        { type: "text", data: { text: ` ${text}` } },
      ],
    });
    return;
  }

  await bot.call("send_private_msg", {
    user_id: target.userId,
    message: [{ type: "text", data: { text } }],
  });
}

async function uploadFile(target, file, name) {
  const absoluteFile = path.resolve(file);
  if (target.type === "group") {
    await bot.call(
      "upload_group_file",
      {
        group_id: target.groupId,
        file: absoluteFile,
        name,
      },
      120000
    );
    return;
  }

  await bot.call(
    "upload_private_file",
    {
      user_id: target.userId,
      file: absoluteFile,
      name,
    },
    120000
  );
}

process.on("SIGINT", () => {
  releaseInstanceLock();
  logger.info("Stopping bot");
  process.exit(0);
});

process.on("SIGTERM", () => {
  releaseInstanceLock();
  logger.info("Stopping bot");
  process.exit(0);
});

process.on("exit", () => {
  releaseInstanceLock();
});

function acquireInstanceLock() {
  const lockDir = cfg.workDir || path.join(cfg.projectRoot, "work");
  fsSync.mkdirSync(lockDir, { recursive: true });

  const lockKey = `${cfg.expectedSelfId || "unknown"}-${cfg.onebotWsUrl || "ws"}`.replace(/[^a-zA-Z0-9._-]/g, "_");
  const lockPath = path.join(lockDir, `bot-instance-${lockKey}.lock.json`);

  try {
    const existing = JSON.parse(fsSync.readFileSync(lockPath, "utf8"));
    if (existing?.pid && isPidAlive(existing.pid)) {
      return { acquired: false, ownerPid: existing.pid, lockPath };
    }
  } catch {}

  fsSync.writeFileSync(
    lockPath,
    JSON.stringify(
      {
        pid: process.pid,
        startedAt: new Date().toISOString(),
        onebotWsUrl: cfg.onebotWsUrl,
        expectedSelfId: cfg.expectedSelfId,
      },
      null,
      2
    ),
    "utf8"
  );

  return { acquired: true, lockPath };
}

function releaseInstanceLock() {
  if (!instanceLock?.lockPath) return;

  try {
    const existing = JSON.parse(fsSync.readFileSync(instanceLock.lockPath, "utf8"));
    if (existing?.pid !== process.pid) return;
  } catch {
    return;
  }

  try {
    fsSync.unlinkSync(instanceLock.lockPath);
  } catch {}
}

function isPidAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}
