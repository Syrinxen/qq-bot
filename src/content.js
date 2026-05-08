const crypto = require("crypto");
const { execFile } = require("child_process");
const fs = require("fs/promises");
const path = require("path");
const { promisify } = require("util");
const { fetch, ProxyAgent } = require("undici");
const { PDFDocument } = require("pdf-lib");
const { imagesToPdf } = require("./pdf");

const execFileAsync = promisify(execFile);
const IMAGE_EXTENSIONS = new Set([".jpg", ".jpeg", ".png", ".webp", ".gif", ".avif"]);

async function createContentPdf(contentId, cfg, logger) {
  const runId = `${contentId}-${Date.now()}`;
  const runDir = path.join(cfg.workDir, runId);
  await fs.mkdir(runDir, { recursive: true });

  try {
    if (cfg.contentProvider === "script") {
      return await createPdfWithScript(contentId, cfg, runDir, logger);
    }

    const imageFiles =
      cfg.contentProvider === "manifest"
        ? await collectManifestImages(contentId, cfg, runDir, logger)
        : await collectLocalImages(contentId, cfg, runDir);

    if (!imageFiles.length) {
      throw new Error("未找到可打包的图片资源");
    }

    const safeId = contentId.replace(/[^\dA-Za-z_-]/g, "_");
    const pdfFile = path.join(runDir, `content-${safeId}.pdf`);
    await imagesToPdf(imageFiles, pdfFile);

    return {
      pdfFile,
      fileName: `content-${safeId}.pdf`,
      imageCount: imageFiles.length,
      runDir,
    };
  } catch (err) {
    if (!cfg.keepWorkFiles) {
      fs.rm(runDir, { recursive: true, force: true }).catch(() => {});
    }
    throw err;
  }
}

async function createPdfWithScript(contentId, cfg, runDir, logger) {
  if (!cfg.pdfScriptPath) {
    throw new Error("PDF_SCRIPT_PATH 未配置");
  }

  const scriptPath = path.resolve(cfg.pdfScriptPath);
  await fs.access(scriptPath).catch(() => {
    throw new Error(`PDF 脚本不存在：${scriptPath}`);
  });

  const safeId = contentId.replace(/[^\dA-Za-z_-]/g, "_");
  const pdfFile = path.join(runDir, `content-${safeId}.pdf`);
  const args = [scriptPath, contentId, "-o", pdfFile];
  if (cfg.pdfScriptOptionPath) {
    args.push("--option", path.resolve(cfg.pdfScriptOptionPath));
  }
  if (cfg.pdfScriptCleanImages) {
    args.push("--clean-images");
  }

  logger.info(`Running PDF script: ${cfg.pdfScriptCommand} ${args.join(" ")}`);
  const { stdout, stderr } = await execFileAsync(cfg.pdfScriptCommand, args, {
    cwd: runDir,
    timeout: cfg.pdfScriptTimeoutMs,
    maxBuffer: 1024 * 1024 * 20,
    windowsHide: true,
  });

  if (stdout.trim()) logger.info(stdout.trim());
  if (stderr.trim()) logger.warn(stderr.trim());

  const stat = await fs.stat(pdfFile).catch(() => null);
  if (!stat || stat.size === 0) {
    throw new Error(`PDF 脚本执行完成，但未生成有效文件：${pdfFile}`);
  }

  return {
    pdfFile,
    fileName: `content-${safeId}.pdf`,
    imageCount: await countPdfPages(pdfFile),
    runDir,
  };
}

async function countPdfPages(pdfFile) {
  try {
    const bytes = await fs.readFile(pdfFile);
    const pdf = await PDFDocument.load(bytes);
    return pdf.getPageCount();
  } catch {
    return 0;
  }
}

async function collectLocalImages(contentId, cfg, runDir) {
  const sourceDir = path.resolve(cfg.authorizedContentDir, contentId);
  const entries = await fs.readdir(sourceDir, { withFileTypes: true }).catch((err) => {
    if (err.code === "ENOENT") {
      throw new Error(`本地授权内容目录不存在：${sourceDir}`);
    }
    throw err;
  });

  const files = entries
    .filter((entry) => entry.isFile() && IMAGE_EXTENSIONS.has(path.extname(entry.name).toLowerCase()))
    .map((entry) => path.join(sourceDir, entry.name))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" }))
    .slice(0, cfg.contentMaxImages);

  const copied = [];
  for (let index = 0; index < files.length; index += 1) {
    const ext = path.extname(files[index]) || ".img";
    const dest = path.join(runDir, `${String(index + 1).padStart(4, "0")}${ext}`);
    await fs.copyFile(files[index], dest);
    copied.push(dest);
  }

  return copied;
}

async function collectManifestImages(contentId, cfg, runDir, logger) {
  if (!cfg.contentManifestUrlTemplate) {
    throw new Error("CONTENT_MANIFEST_URL_TEMPLATE 未配置");
  }

  const manifestUrl = cfg.contentManifestUrlTemplate.replace(/\{id\}/g, encodeURIComponent(contentId));
  logger.info(`Fetching authorized content manifest ${manifestUrl}`);
  const response = await fetchWithTimeout(
    manifestUrl,
    fetchOptions(cfg, { headers: requestHeaders(cfg) }),
    cfg.contentRequestTimeoutMs
  );
  const manifest = await response.json();
  const imageUrls = normalizeManifestImages(manifest).slice(0, cfg.contentMaxImages);

  if (!imageUrls.length) {
    throw new Error("授权内容清单中没有图片 URL");
  }

  const imageFiles = [];
  for (let i = 0; i < imageUrls.length; i += 1) {
    assertAllowedImageHost(imageUrls[i], cfg);
    imageFiles.push(await downloadImage(imageUrls[i], i, runDir, cfg));
  }

  return imageFiles;
}

function normalizeManifestImages(manifest) {
  if (Array.isArray(manifest)) return manifest.map(String);
  if (Array.isArray(manifest?.images)) {
    return manifest.images.map((item) => (typeof item === "string" ? item : item.url)).filter(Boolean);
  }
  return [];
}

function assertAllowedImageHost(url, cfg) {
  if (!cfg.allowedImageHosts.length) {
    throw new Error("ALLOWED_IMAGE_HOSTS 未配置，无法下载远程图片");
  }

  const host = new URL(url).host.toLowerCase();
  if (!cfg.allowedImageHosts.includes(host)) {
    throw new Error(`图片域名未授权：${host}`);
  }
}

async function downloadImage(url, index, dir, cfg) {
  const response = await fetchWithTimeout(
    url,
    fetchOptions(cfg, { headers: requestHeaders(cfg) }),
    cfg.contentRequestTimeoutMs
  );
  const contentType = response.headers.get("content-type") || "";
  if (!contentType.startsWith("image/")) {
    throw new Error(`远程资源不是图片：${url}`);
  }

  const buffer = Buffer.from(await response.arrayBuffer());
  const hash = crypto.createHash("sha1").update(buffer).digest("hex").slice(0, 10);
  const file = path.join(dir, `${String(index + 1).padStart(4, "0")}-${hash}.img`);
  await fs.writeFile(file, buffer);
  return file;
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 30000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { ...options, signal: controller.signal });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status} for ${url}`);
    }
    return response;
  } finally {
    clearTimeout(timer);
  }
}

function fetchOptions(cfg, options = {}) {
  if (!cfg.contentProxy) return options;
  return {
    ...options,
    dispatcher: new ProxyAgent(cfg.contentProxy),
  };
}

function requestHeaders(cfg) {
  return {
    "user-agent": cfg.contentUserAgent,
    ...(cfg.contentBearerToken ? { authorization: `Bearer ${cfg.contentBearerToken}` } : {}),
  };
}

module.exports = { createContentPdf };
