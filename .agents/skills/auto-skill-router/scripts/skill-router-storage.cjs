'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');

const MAX_SOURCE_SIZE = 1024 * 1024;
const MAX_CACHE_SIZE = 32 * 1024 * 1024;
const MAX_SKILLS = 4096;
const SKILL_ID = /^[a-z0-9][a-z0-9_-]{0,63}$/u;
const CACHE_NAME = 'index-v4.bin';
const SKIP_IDS = new Set(['auto-skill-router', 'using-superpowers', 'find-skills']);

function owner() {
  if (typeof process.getuid !== 'function' || typeof fs.constants.O_NOFOLLOW !== 'number') {
    throw new Error('A POSIX filesystem with owner checks is required.');
  }
  return BigInt(process.getuid());
}

function ownedDirectory(directory, exactMode = null) {
  const stat = fs.lstatSync(directory, { bigint: true });
  if (!stat.isDirectory() || stat.uid !== owner() || (stat.mode & 0o022n) !== 0n ||
      (exactMode !== null && (stat.mode & 0o777n) !== exactMode) || fs.realpathSync(directory) !== directory) {
    throw new Error('Untrusted local directory.');
  }
  return directory;
}

function localAgentsDirectory() {
  const home = ownedDirectory(fs.realpathSync(os.homedir()));
  return ownedDirectory(path.join(home, '.agents'));
}

function fileIdentity(stat) {
  return [stat.dev, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].join(':');
}

function authoritativeFile(stat, limit, cache) {
  return stat.isFile() && stat.uid === owner() && stat.nlink === 1n && stat.size <= BigInt(limit) &&
    (cache ? ((stat.mode & 0o777n) === 0o600n) : ((stat.mode & 0o022n) === 0n));
}

function boundedRead(file, limit, cache, expected = null) {
  const fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
  try {
    const before = fs.fstatSync(fd, { bigint: true });
    if (!authoritativeFile(before, limit, cache) || fs.realpathSync(file) !== file ||
        (expected !== null && fileIdentity(before) !== expected)) throw new Error('Untrusted local file.');
    const data = Buffer.alloc(Number(before.size));
    let offset = 0;
    while (offset < data.length) {
      const length = fs.readSync(fd, data, offset, data.length - offset, offset);
      if (length <= 0) throw new Error('Local file changed during read.');
      offset += length;
    }
    if (fileIdentity(fs.fstatSync(fd, { bigint: true })) !== fileIdentity(before)) {
      throw new Error('Local file changed during read.');
    }
    return data;
  } finally { fs.closeSync(fd); }
}

function discoverLocalSkills() {
  const agentsDir = localAgentsDirectory();
  const skills = path.join(agentsDir, 'skills');
  const entries = [];
  const hash = createHash('sha256');
  try { ownedDirectory(skills); }
  catch (error) {
    if (error?.code === 'ENOENT') return { agentsDir, entries, fingerprint: hash.digest().readBigUInt64LE() };
    throw error;
  }
  const ids = fs.readdirSync(skills, { withFileTypes: true })
    .filter(entry => entry.isDirectory() && SKILL_ID.test(entry.name) && !SKIP_IDS.has(entry.name))
    .map(entry => entry.name).sort();
  if (ids.length > MAX_SKILLS) throw new Error('Too many local skills.');
  for (const id of ids) {
    const directory = path.join(skills, id);
    const file = path.join(directory, 'SKILL.md');
    try {
      ownedDirectory(directory);
      const stat = fs.lstatSync(file, { bigint: true });
      if (!authoritativeFile(stat, MAX_SOURCE_SIZE, false)) continue;
      const identity = fileIdentity(stat);
      entries.push({ id, file, identity });
      hash.update(id + '\0' + identity + '\n');
    } catch { /* Skip unusable entries without disclosing their details. */ }
  }
  return { agentsDir, entries, fingerprint: hash.digest().readBigUInt64LE() };
}

function readLocalSkill(entry) {
  return boundedRead(entry.file, MAX_SOURCE_SIZE, false, entry.identity).subarray(0, 16384).toString('utf8');
}

function cacheDirectory(snapshot, create = false) {
  const directory = path.join(ownedDirectory(snapshot.agentsDir), 'skill-router-cache');
  if (create) {
    try { fs.mkdirSync(directory, { mode: 0o700 }); }
    catch (error) { if (error?.code !== 'EEXIST') throw error; }
  }
  return ownedDirectory(directory, 0o700n);
}

function readSkillCache(snapshot) {
  try { return boundedRead(path.join(cacheDirectory(snapshot), CACHE_NAME), MAX_CACHE_SIZE, true); }
  catch { return null; }
}

function writeSkillCache(snapshot, data) {
  if (data.length > MAX_CACHE_SIZE) return;
  let temporary;
  try {
    const directory = cacheDirectory(snapshot, true);
    temporary = path.join(directory, randomUUID() + '.pending');
    const fd = fs.openSync(temporary, fs.constants.O_WRONLY | fs.constants.O_CREAT |
      fs.constants.O_EXCL | fs.constants.O_NOFOLLOW, 0o600);
    try { fs.fchmodSync(fd, 0o600); fs.writeFileSync(fd, data); fs.fsyncSync(fd); }
    finally { fs.closeSync(fd); }
    fs.renameSync(temporary, path.join(cacheDirectory(snapshot), CACHE_NAME));
  } catch { /* Cache failures never block an in-memory result or permit a weaker path. */ }
  finally {
    if (temporary) {
      try { fs.unlinkSync(temporary); } catch { /* File may have been renamed. */ }
    }
  }
}

function atomicWriteOwnerFile(targetPath, data) {
  if (!targetPath) return false;
  let temporary = null;
  try {
    const directory = path.dirname(targetPath);
    fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
    const dirStat = fs.lstatSync(directory);
    if (!dirStat.isDirectory() || dirStat.isSymbolicLink()) return false;
    try {
      const existing = fs.lstatSync(targetPath);
      if (!existing.isFile() || existing.isSymbolicLink() || existing.nlink !== 1) return false;
    } catch (error) {
      if (error?.code !== 'ENOENT') return false;
    }
    temporary = path.join(directory, `.${path.basename(targetPath)}.${process.pid}.${randomUUID().slice(0, 8)}.pending`);
    const fd = fs.openSync(
      temporary,
      fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL | fs.constants.O_NOFOLLOW,
      0o600,
    );
    try {
      fs.fchmodSync(fd, 0o600);
      fs.writeFileSync(fd, data);
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(temporary, targetPath);
    temporary = null;
    return true;
  } catch {
    return false;
  } finally {
    if (temporary) {
      try { fs.unlinkSync(temporary); } catch { /* Renamed or already cleaned up. */ }
    }
  }
}

module.exports = { discoverLocalSkills, readLocalSkill, readSkillCache, writeSkillCache, atomicWriteOwnerFile };

