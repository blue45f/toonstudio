'use strict';
/**
 * skill-router-git.cjs: Zero-Spawn Pure-JS Binary `.git/index` (DIRC v2/v3/v4) Worktree Diff Sensor.
 * Detects modified tracked source files directly from Git's binary index via O_NOFOLLOW Buffer reads
 * and lstat mtime/size comparison (supports linked git worktrees, 0 child_process spawns).
 */
const fs = require('node:fs');
const path = require('node:path');

const DIRC_MAGIC = 0x44495243;
const MAX_INDEX_BYTES = 32 * 1024 * 1024;
const MAX_INDEX_ENTRIES = 120000;
const SOURCE_EXT_RE = /\.(?:wgsl|rs|sql|tsx|jsx|ts|js|mjs|cjs|py|vrm|glb|gltf|blend)$/i;
const SKIP_DIR_RE = /(?:^|\/)(?:node_modules|dist|build|target|\.next|\.turbo|coverage|\.cache)\//;
const gitDirtyCache = new Map();

function resolveGitIndexLocation(cwd) {
  if (!cwd || typeof cwd !== 'string') return null;
  let dir;
  try { dir = fs.realpathSync(path.resolve(cwd)); } catch { return null; }
  for (let depth = 0; depth < 6 && dir && dir !== path.dirname(dir); depth += 1) {
    const dotGit = path.join(dir, '.git');
    try {
      const st = fs.lstatSync(dotGit);
      if (st.isDirectory() && !st.isSymbolicLink()) {
        const idxPath = path.join(dotGit, 'index');
        return { workRoot: dir, indexPath: idxPath };
      }
      if (st.isFile() && !st.isSymbolicLink() && st.size > 8 && st.size < 4096) {
        const raw = fs.readFileSync(dotGit, 'utf8').trim();
        if (raw.startsWith('gitdir:')) {
          const gitDirRaw = raw.slice(7).trim();
          const gitDir = path.isAbsolute(gitDirRaw) ? gitDirRaw : path.resolve(dir, gitDirRaw);
          return { workRoot: dir, indexPath: path.join(gitDir, 'index') };
        }
      }
    } catch {}
    dir = path.dirname(dir);
  }
  return null;
}

function readGitVarint(buf, offset, len) {
  if (offset >= len) return null;
  let b = buf[offset];
  let val = b & 0x7f;
  let pos = offset + 1;
  while ((b & 0x80) !== 0) {
    if (pos >= len || pos - offset > 6) return null;
    val += 1;
    b = buf[pos++];
    val = (val << 7) + (b & 0x7f);
  }
  return { value: val, nextOffset: pos };
}

function detectGitModifiedFiles(cwd, maxReturn = 8) {
  if (!cwd || typeof cwd !== 'string') return [];
  const now = Date.now();
  const rawHit = gitDirtyCache.get(cwd);
  if (rawHit && now - rawHit.ts < 1200) return rawHit.files.slice(0, maxReturn);

  const loc = resolveGitIndexLocation(cwd);
  if (!loc) return [];
  const { workRoot, indexPath } = loc;
  let idxStat;
  try {
    idxStat = fs.lstatSync(indexPath);
    if (!idxStat.isFile() || idxStat.isSymbolicLink() || idxStat.size < 12 || idxStat.size > MAX_INDEX_BYTES) return [];
  } catch { return []; }

  const cacheHit = gitDirtyCache.get(workRoot);
  if (cacheHit && cacheHit.mtimeMs === idxStat.mtimeMs && cacheHit.size === idxStat.size && now - cacheHit.ts < 3000) {
    gitDirtyCache.set(cwd, cacheHit);
    return cacheHit.files.slice(0, maxReturn);
  }

  let fd = -1;
  let buf;
  try {
    fd = fs.openSync(indexPath, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
    buf = Buffer.allocUnsafe(idxStat.size);
    const readBytes = fs.readSync(fd, buf, 0, idxStat.size, 0);
    fs.closeSync(fd);
    fd = -1;
    if (readBytes < 12) return [];
  } catch {
    if (fd >= 0) { try { fs.closeSync(fd); } catch {} }
    return [];
  }

  if (buf.readUInt32BE(0) !== DIRC_MAGIC) return [];
  const version = buf.readUInt32BE(4);
  if (version < 2 || version > 4) return [];
  const numEntries = buf.readUInt32BE(8);
  if (numEntries === 0 || numEntries > MAX_INDEX_ENTRIES) return [];

  const rootPrefix = workRoot.endsWith(path.sep) ? workRoot : workRoot + path.sep;
  const primaryDirty = [];
  const testDirty = [];
  let offset = 12;
  let prevPath = '';
  let statChecks = 0;
  const maxStatChecks = 4096;

  for (let i = 0; i < numEntries && offset + 62 <= buf.length; i += 1) {
    const entryStart = offset;
    const mtimeSec = buf.readUInt32BE(entryStart + 8);
    const mode = buf.readUInt32BE(entryStart + 24);
    const expectedSize = buf.readUInt32BE(entryStart + 36);
    const flags = buf.readUInt16BE(entryStart + 60);
    const extended = version >= 3 && (flags & 0x4000) !== 0;
    let nameStart = entryStart + (extended ? 64 : 62);
    if (nameStart >= buf.length) break;

    let relPath;
    if (version === 4) {
      const vi = readGitVarint(buf, nameStart, buf.length);
      if (!vi) break;
      const nulPos = buf.indexOf(0, vi.nextOffset);
      if (nulPos < 0) break;
      const suffix = buf.toString('utf8', vi.nextOffset, nulPos);
      const keepLen = Math.max(0, prevPath.length - vi.value);
      relPath = prevPath.slice(0, keepLen) + suffix;
      prevPath = relPath;
      offset = nulPos + 1;
    } else {
      const nulPos = buf.indexOf(0, nameStart);
      if (nulPos < 0) break;
      relPath = buf.toString('utf8', nameStart, nulPos);
      prevPath = relPath;
      const entryLen = (nulPos + 1 - entryStart + 7) & ~7;
      offset = entryStart + entryLen;
    }

    // Only inspect regular tracked source files (0100644 / 0100755)
    if ((mode & 0xf000) !== 0x8000) continue;
    if (!relPath || relPath.includes('\0') || SKIP_DIR_RE.test(relPath) || !SOURCE_EXT_RE.test(relPath)) continue;
    if (statChecks >= maxStatChecks) continue;

    const absCandidate = path.resolve(workRoot, relPath);
    if (!absCandidate.startsWith(rootPrefix)) continue;
    statChecks += 1;
    try {
      const st = fs.lstatSync(absCandidate);
      if (!st.isFile() || st.isSymbolicLink()) continue;
      const sizeDiff = (st.size >>> 0) !== expectedSize;
      const mtimeDiff = Math.floor(st.mtimeMs / 1000) !== mtimeSec;
      if (sizeDiff || mtimeDiff) {
        if (/\.(?:test|spec)\./i.test(relPath)) {
          if (testDirty.length < maxReturn) testDirty.push(relPath);
        } else if (primaryDirty.length < maxReturn) {
          primaryDirty.push(relPath);
          if (primaryDirty.length >= maxReturn) break;
        }
      }
    } catch {}
  }

  const files = primaryDirty.concat(testDirty).slice(0, maxReturn);
  if (gitDirtyCache.size > 48) gitDirtyCache.clear();
  const entry = { ts: now, mtimeMs: idxStat.mtimeMs, size: idxStat.size, files };
  gitDirtyCache.set(workRoot, entry);
  gitDirtyCache.set(cwd, entry);
  return files.slice(0, maxReturn);
}

module.exports = {
  resolveGitIndexLocation,
  detectGitModifiedFiles,
};
