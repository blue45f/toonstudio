#!/usr/bin/env node
/**
 * GitHub 호스팅 Ubuntu 24 AWS 러너에서 기존 공식 HTTPS 미러를 우선한다.
 * URI·서명 키·suite는 유지하고 검증한 mirrorlist의 priority만 바꾼다.
 * https://github.com/actions/runner-images/blob/main/images/ubuntu/scripts/build/configure-apt-sources.sh
 */
import * as nodeFs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

export const MIRROR_PATH = '/etc/apt/apt-mirrors.txt';
export const MICROSOFT_APT_SOURCE_PATHS = Object.freeze([
  '/etc/apt/sources.list.d/microsoft-prod.list',
  '/etc/apt/sources.list.d/microsoft-prod.sources',
]);
const MIRROR_KINDS = new Map([
  ['http://us-east-1.ec2.archive.ubuntu.com/ubuntu/', 'aws'],
  ['http://us-east-2.ec2.archive.ubuntu.com/ubuntu/', 'aws'],
  ['http://us-west-2.ec2.archive.ubuntu.com/ubuntu/', 'aws'],
  ['http://azure.archive.ubuntu.com/ubuntu/', 'azure'],
  ['https://archive.ubuntu.com/ubuntu/', 'archive'],
  ['https://security.ubuntu.com/ubuntu/', 'security'],
]);
const ORIGINAL = { aws: 1, azure: 1, archive: 2, security: 3 };
const PRIORITIZED = { aws: 3, archive: 1, security: 2 };

export function prioritizeUbuntuAptMirrors(content) {
  if (typeof content !== 'string' || Buffer.byteLength(content) > 4096) throw new Error('APT_MIRROR_FORMAT');
  const lines = content.split(/(?<=\n)/u);
  const entries = lines.map((line) => {
    const match = /^(https?:\/\/[^\s]+)(\tpriority:)([1-9]\d*)(\r?\n)$/u.exec(line);
    if (!match || !MIRROR_KINDS.has(match[1])) throw new Error('APT_MIRROR_FORMAT');
    const [, uri, separator, priority, ending] = match;
    return { uri, kind: MIRROR_KINDS.get(uri), priority: Number(priority), separator, ending };
  });
  const kinds = new Set(entries.map(({ kind }) => kind));
  if (kinds.size !== entries.length || !kinds.has('archive') || !kinds.has('security') || entries.length > 3) {
    throw new Error('APT_MIRROR_LAYOUT');
  }
  if (kinds.has('aws') && entries.every(({ kind, priority }) => priority === PRIORITIZED[kind])) {
    return { changed: false, reason: 'aws-already-prioritized', content };
  }
  if (!entries.every(({ kind, priority }) => priority === ORIGINAL[kind])) throw new Error('APT_MIRROR_PRIORITY');
  if (!kinds.has('aws')) return { changed: false, reason: kinds.has('azure') ? 'azure-unmodified' : 'canonical-only-unmodified', content };
  return {
    changed: true,
    reason: 'aws-priorities-updated',
    content: entries.map(({ uri, kind, separator, ending }) => `${uri}${separator}${PRIORITIZED[kind]}${ending}`).join(''),
  };
}

function isHostedUbuntu24Base({ env, platform, euid, osRelease }) {
  return env.GITHUB_ACTIONS === 'true' && env.RUNNER_ENVIRONMENT === 'github-hosted'
    && env.RUNNER_OS === 'Linux'
    && platform === 'linux' && euid === 0
    && /^ID=(?:ubuntu|"ubuntu")$/mu.test(osRelease)
    && /^VERSION_ID=(?:24\.04|"24\.04")$/mu.test(osRelease);
}

function isHostedUbuntu24X64(env, arch) {
  return env.RUNNER_ARCH === 'X64' && arch === 'x64' && env.ImageOS === 'ubuntu24';
}

function isHostedUbuntu24Arm64(env, arch) {
  return env.RUNNER_ARCH === 'ARM64' && arch === 'arm64'
    && (env.ImageOS === 'ubuntu24-arm64' || env.ImageOS === 'ubuntu24');
}

export function validateHostedUbuntu24({ env, platform, arch, euid, osRelease }) {
  if (!isHostedUbuntu24Base({ env, platform, euid, osRelease }) || !isHostedUbuntu24X64(env, arch)) {
    throw new Error('APT_MIRROR_RUNNER_UNSUPPORTED');
  }
}

function validateHostedUbuntu24AnyArch({ env, platform, arch, euid, osRelease }) {
  if (!isHostedUbuntu24Base({ env, platform, euid, osRelease })
      || (!isHostedUbuntu24X64(env, arch) && !isHostedUbuntu24Arm64(env, arch))) {
    throw new Error('APT_MIRROR_RUNNER_UNSUPPORTED');
  }
}

function verifyFile(stat, { minSize = 1, maxSize = 4096 } = {}) {
  if (!stat.isFile() || stat.isSymbolicLink?.() || stat.uid !== 0 || stat.nlink !== 1 || (stat.mode & 0o022) !== 0
      || stat.size < minSize || stat.size > maxSize) throw new Error('APT_MIRROR_FILE_UNSAFE');
}

function verifyParentDirs(fs, dirs) {
  for (const dirPath of dirs) {
    const stat = fs.lstatSync(dirPath);
    if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error('APT_MIRROR_PARENT_UNSAFE');
  }
}

function disableOptionalAptSourceFile(fs, sourcePath) {
  let lstat;
  try {
    lstat = fs.lstatSync(sourcePath);
  } catch (error) {
    if (error && error.code === 'ENOENT') return false;
    throw error;
  }
  verifyFile(lstat, { minSize: 0, maxSize: 65536 });
  const fd = fs.openSync(sourcePath, nodeFs.constants.O_RDWR | nodeFs.constants.O_NOFOLLOW | nodeFs.constants.O_NONBLOCK);
  try {
    const fstat = fs.fstatSync(fd);
    verifyFile(fstat, { minSize: 0, maxSize: 65536 });
    if (fstat.size === 0) return false;
    fs.ftruncateSync(fd, 0);
    fs.fsyncSync(fd);
    return true;
  } finally {
    fs.closeSync(fd);
  }
}

function disableMicrosoftAptSourcesInternal(fs) {
  verifyParentDirs(fs, ['/etc', '/etc/apt', '/etc/apt/sources.list.d']);
  let disabled = false;
  for (const sourcePath of MICROSOFT_APT_SOURCE_PATHS) {
    if (disableOptionalAptSourceFile(fs, sourcePath)) disabled = true;
  }
  return disabled;
}

export function disableHostedMicrosoftAptSources({
  env = process.env, platform = process.platform, arch = process.arch, euid = process.geteuid?.(), fs = nodeFs,
} = {}) {
  validateHostedUbuntu24AnyArch({ env, platform, arch, euid, osRelease: fs.readFileSync('/etc/os-release', 'utf8') });
  const changed = disableMicrosoftAptSourcesInternal(fs);
  return { changed, reason: changed ? 'microsoft-sources-disabled' : 'microsoft-sources-already-clean' };
}

export function runUbuntuAptMirrorSetup({
  env = process.env, platform = process.platform, arch = process.arch, euid = process.geteuid?.(), fs = nodeFs,
} = {}) {
  validateHostedUbuntu24({ env, platform, arch, euid, osRelease: fs.readFileSync('/etc/os-release', 'utf8') });
  verifyParentDirs(fs, ['/etc', '/etc/apt', '/etc/apt/sources.list.d']);
  const sources = fs.readFileSync('/etc/apt/sources.list.d/ubuntu.sources', 'utf8');
  if (!/^URIs:[ \t]+mirror\+file:\/etc\/apt\/apt-mirrors\.txt\r?$/mu.test(sources)) {
    throw new Error('APT_MIRROR_SOURCE_UNEXPECTED');
  }
  verifyFile(fs.lstatSync(MIRROR_PATH));
  const fd = fs.openSync(MIRROR_PATH, nodeFs.constants.O_RDWR | nodeFs.constants.O_NOFOLLOW | nodeFs.constants.O_NONBLOCK);
  let result;
  try {
    verifyFile(fs.fstatSync(fd));
    result = prioritizeUbuntuAptMirrors(fs.readFileSync(fd, 'utf8'));
    if (result.changed) {
      const output = Buffer.from(result.content);
      let offset = 0;
      while (offset < output.length) {
        const written = fs.writeSync(fd, output, offset, output.length - offset, offset);
        if (!Number.isInteger(written) || written < 1) throw new Error('APT_MIRROR_WRITE_FAILED');
        offset += written;
      }
      fs.ftruncateSync(fd, output.length);
      fs.fsyncSync(fd);
    }
  } finally {
    fs.closeSync(fd);
  }
  const microsoftDisabled = disableMicrosoftAptSourcesInternal(fs);
  return {
    changed: result.changed || microsoftDisabled,
    reason: result.changed ? result.reason : microsoftDisabled ? 'microsoft-sources-disabled' : result.reason,
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    if (process.argv.length === 2) {
      console.log(JSON.stringify(runUbuntuAptMirrorSetup()));
    } else if (process.argv.length === 3 && process.argv[2] === '--microsoft-sources-only') {
      console.log(JSON.stringify(disableHostedMicrosoftAptSources()));
    } else {
      throw new Error('APT_MIRROR_ARGUMENTS_UNSUPPORTED');
    }
  } catch (error) {
    console.error(`Ubuntu APT 미러 준비 실패: ${error instanceof Error ? error.message : 'UNKNOWN'}`);
    process.exitCode = 1;
  }
}
