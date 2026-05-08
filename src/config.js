const path = require("path");

const projectRoot = path.resolve(__dirname, "..");

function numberEnv(name, fallback) {
  const value = process.env[name];
  if (value === undefined || value === "") return fallback;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function boolEnv(name, fallback) {
  const value = process.env[name];
  if (value === undefined || value === "") return fallback;
  return ["1", "true", "yes", "on"].includes(String(value).toLowerCase());
}

function stringListEnv(name, fallback) {
  const value = process.env[name];
  const source = value === undefined || value === "" ? fallback : value;
  return String(source || "")
    .split(",")
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
}

module.exports = {
  projectRoot,
  onebotWsUrl: process.env.ONEBOT_WS_URL || "ws://127.0.0.1:3001",
  onebotAccessToken: process.env.ONEBOT_ACCESS_TOKEN || "",
  expectedSelfId: process.env.EXPECTED_QQ ? Number(process.env.EXPECTED_QQ) : 3848862515,
  requireExpectedSelf: boolEnv("REQUIRE_EXPECTED_QQ", true),
  replyCooldownMs: numberEnv("REPLY_COOLDOWN_MS", 3000),
  botFeatures: stringListEnv("BOT_FEATURES", "pdf"),

  contentProvider: process.env.CONTENT_PROVIDER || "local",
  contentIdPattern: process.env.CONTENT_ID_PATTERN || "\\d{3,}",
  authorizedContentDir: process.env.AUTHORIZED_CONTENT_DIR || path.join(projectRoot, "authorized-content"),
  contentManifestUrlTemplate: process.env.CONTENT_MANIFEST_URL_TEMPLATE || "",
  allowedImageHosts: (process.env.ALLOWED_IMAGE_HOSTS || "")
    .split(",")
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean),
  contentMaxImages: numberEnv("CONTENT_MAX_IMAGES", 240),
  contentRequestTimeoutMs: numberEnv("CONTENT_REQUEST_TIMEOUT_MS", 30000),
  contentProxy: process.env.CONTENT_PROXY || "",
  contentBearerToken: process.env.CONTENT_BEARER_TOKEN || "",
  contentUserAgent:
    process.env.CONTENT_USER_AGENT ||
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36",
  pdfScriptCommand: process.env.PDF_SCRIPT_COMMAND || "python",
  pdfScriptPath: process.env.PDF_SCRIPT_PATH || "",
  pdfScriptOptionPath: process.env.PDF_SCRIPT_OPTION_PATH || "",
  pdfScriptCleanImages: boolEnv("PDF_SCRIPT_CLEAN_IMAGES", false),
  pdfScriptTimeoutMs: numberEnv("PDF_SCRIPT_TIMEOUT_MS", 15 * 60 * 1000),
  keepWorkFiles: boolEnv("KEEP_WORK_FILES", false),
  workDir: process.env.WORK_DIR || path.join(projectRoot, "work"),
  musicCommandPattern: process.env.MUSIC_COMMAND_PATTERN || "^(?:音乐|music)\\s+(.+)$",
  musicLibraryDir: process.env.MUSIC_LIBRARY_DIR || "",
  musicMaxMatches: numberEnv("MUSIC_MAX_MATCHES", 8),
  llmApiBaseUrl: process.env.LLM_API_BASE_URL || "",
  llmApiKey: process.env.LLM_API_KEY || "",
  llmModel: process.env.LLM_MODEL || "",
  llmSystemPrompt:
    process.env.LLM_SYSTEM_PROMPT ||
    "You are a concise QQ chat assistant. Reply helpfully in Chinese unless the user asks otherwise.",
  llmTemperature: numberEnv("LLM_TEMPERATURE", 0.7),
  llmMaxTokens: numberEnv("LLM_MAX_TOKENS", 512),
  llmRequestTimeoutMs: numberEnv("LLM_REQUEST_TIMEOUT_MS", 30000),
};
