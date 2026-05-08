const fs = require("fs/promises");
const path = require("path");

const AUDIO_EXTENSIONS = new Set([".mp3", ".flac", ".wav", ".m4a", ".ogg", ".aac"]);

function extractMusicQuery(text, pattern) {
  const regex = new RegExp(pattern, "i");
  const match = String(text || "").match(regex);
  if (!match) return null;
  return (match[1] || "").trim();
}

async function resolveMusicFile(query, cfg) {
  if (!cfg.musicLibraryDir) {
    throw new Error("MUSIC_LIBRARY_DIR is not configured.");
  }

  const libraryDir = path.resolve(cfg.musicLibraryDir);
  const entries = await fs.readdir(libraryDir, { withFileTypes: true }).catch((error) => {
    if (error.code === "ENOENT") {
      throw new Error(`Music library not found: ${libraryDir}`);
    }
    throw error;
  });

  const candidates = entries
    .filter((entry) => entry.isFile() && AUDIO_EXTENSIONS.has(path.extname(entry.name).toLowerCase()))
    .map((entry) => entry.name);

  const normalizedQuery = String(query || "").trim().toLowerCase();
  if (!normalizedQuery) {
    throw new Error("Please provide a music title after the command.");
  }

  const exact = candidates.find((name) => stripExtension(name).toLowerCase() === normalizedQuery);
  if (exact) {
    return buildMusicResult(libraryDir, exact);
  }

  const fuzzyMatches = candidates.filter((name) => stripExtension(name).toLowerCase().includes(normalizedQuery));
  if (!fuzzyMatches.length) {
    throw new Error(`No music file matched "${query}".`);
  }

  if (fuzzyMatches.length > cfg.musicMaxMatches) {
    throw new Error(`Too many matches for "${query}". Please be more specific.`);
  }

  return buildMusicResult(libraryDir, fuzzyMatches[0]);
}

function buildMusicResult(libraryDir, fileName) {
  return {
    file: path.join(libraryDir, fileName),
    fileName,
    title: stripExtension(fileName),
  };
}

function stripExtension(fileName) {
  return fileName.replace(/\.[^.]+$/, "");
}

module.exports = {
  extractMusicQuery,
  resolveMusicFile,
};
