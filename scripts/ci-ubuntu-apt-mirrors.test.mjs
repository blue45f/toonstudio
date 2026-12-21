import assert from 'node:assert/strict';
import { constants, readFileSync } from 'node:fs';
import {
  MICROSOFT_APT_SOURCE_PATHS,
  MIRROR_PATH,
  disableHostedMicrosoftAptSources,
  prioritizeUbuntuAptMirrors,
  runUbuntuAptMirrorSetup,
} from './ci-ubuntu-apt-mirrors.mjs';

const { test } = process.env.VITEST ? await import('vitest') : await import('node:test');

test('학습 브라우저 검사는 APT 미러가 지원하는 Ubuntu 24.04 러너를 고정한다', () => {
  const workflow = readFileSync(new URL('../.github/workflows/learning-quality.yml', import.meta.url), 'utf8');
  const learningJob = workflow.split(/^ {2}learning-quality:$/mu)[1]?.split(/^ {2}[a-z][a-z0-9-]*:$/mu)[0] ?? '';
  assert.match(learningJob, /^ {4}runs-on: ubuntu-24\.04$/mu);
  assert.match(learningJob, /scripts\/ci-ubuntu-apt-mirrors\.mjs/);
});

const aws = 'http://us-east-2.ec2.archive.ubuntu.com/ubuntu/\tpriority:1\n';
const canonical = 'https://archive.ubuntu.com/ubuntu/\tpriority:2\nhttps://security.ubuntu.com/ubuntu/\tpriority:3\n';
const original = aws + canonical;
const desired = original.replace('priority:1', 'priority:3').replace('archive.ubuntu.com/ubuntu/\tpriority:2', 'archive.ubuntu.com/ubuntu/\tpriority:1').replace('security.ubuntu.com/ubuntu/\tpriority:3', 'security.ubuntu.com/ubuntu/\tpriority:2');
const env = { GITHUB_ACTIONS: 'true', RUNNER_ENVIRONMENT: 'github-hosted', RUNNER_OS: 'Linux', RUNNER_ARCH: 'X64', ImageOS: 'ubuntu24' };

function fakeFs(content = original, overrides = {}, microsoftFiles = {}) {
  const writes = [];
  const truncated = [];
  const stat = { uid: 0, nlink: 1, mode: 0o100644, size: Buffer.byteLength(content), isFile: () => true, isSymbolicLink: () => false };
  const msFdBase = 100;
  const fdPath = new Map([[42, MIRROR_PATH]]);
  const msEntries = new Map();
  MICROSOFT_APT_SOURCE_PATHS.forEach((p, idx) => {
    if (p in microsoftFiles) {
      const value = microsoftFiles[p];
      const text = typeof value === 'string' ? value : value.content ?? '';
      const entryStat = typeof value === 'string'
        ? { uid: 0, nlink: 1, mode: 0o100644, size: Buffer.byteLength(text), isFile: () => true, isSymbolicLink: () => false }
        : value.stat;
      msEntries.set(p, { fd: msFdBase + idx, stat: entryStat, text });
      fdPath.set(msFdBase + idx, p);
    }
  });
  const fs = {
    readFileSync: (path) => {
      if (path === '/etc/os-release') return 'ID=ubuntu\nVERSION_ID="24.04"\n';
      if (path === '/etc/apt/sources.list.d/ubuntu.sources') return 'URIs: mirror+file:/etc/apt/apt-mirrors.txt\nSuites: noble noble-updates noble-security\nSigned-By: /usr/share/keyrings/ubuntu-archive-keyring.gpg\n';
      if (path === 42) return content;
      return content;
    },
    lstatSync: (path) => {
      if (path === MIRROR_PATH) return stat;
      if (msEntries.has(path)) return msEntries.get(path).stat;
      if (MICROSOFT_APT_SOURCE_PATHS.includes(path)) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
      return { isDirectory: () => true, isSymbolicLink: () => false };
    },
    openSync: (path, flags) => {
      assert.ok(flags & constants.O_NOFOLLOW);
      assert.ok(flags & constants.O_NONBLOCK);
      if (path === MIRROR_PATH) return 42;
      if (msEntries.has(path)) return msEntries.get(path).fd;
      throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
    },
    fstatSync: (fd) => (fd === 42 ? stat : msEntries.get(fdPath.get(fd)).stat),
    writeSync: (fd, buffer, offset, length, position) => { assert.equal(fd, 42); assert.equal(position, offset); writes.push(buffer.subarray(offset, offset + length).toString()); return length; },
    ftruncateSync: (fd, length) => {
      if (fd !== 42) {
        const path = fdPath.get(fd);
        truncated.push({ path, length });
        msEntries.get(path).stat.size = length;
      }
    },
    fsyncSync: () => {},
    closeSync: () => {},
    ...overrides,
  };
  return { fs, writes, truncated };
}
const run = (fs, extra = {}) => runUbuntuAptMirrorSetup({ fs, env, platform: 'linux', arch: 'x64', euid: 0, ...extra });

test('공식 AWS 목록의 priority만 변경하고 재실행은 멱등이다', () => {
  assert.deepEqual(prioritizeUbuntuAptMirrors(original), { changed: true, reason: 'aws-priorities-updated', content: desired });
  assert.equal(prioritizeUbuntuAptMirrors(desired).content, desired);
  assert.equal(prioritizeUbuntuAptMirrors(desired).changed, false);
  assert.equal(prioritizeUbuntuAptMirrors(original.replaceAll('\n', '\r\n')).content, desired.replaceAll('\n', '\r\n'));
});
for (const region of ['us-east-1', 'us-west-2']) {
  test(`AWS ${region}의 주소와 행 순서를 보존하고 priority만 변경한다`, () => {
    const input = original.replace('us-east-2', region);
    const expected = desired.replace('us-east-2', region);
    assert.equal(Buffer.byteLength(input), 152);
    assert.deepEqual(prioritizeUbuntuAptMirrors(input), {
      changed: true, reason: 'aws-priorities-updated', content: expected,
    });
    const { fs, writes } = fakeFs(expected);
    assert.deepEqual(run(fs), { changed: false, reason: 'aws-already-prioritized' });
    assert.deepEqual(writes, []);
  });
}
test('여러 클라우드 주소나 등록되지 않은 미러가 있으면 파일을 쓰지 않는다', () => {
  const west = aws.replace('us-east-2', 'us-west-2');
  const azure = aws.replace('us-east-2.ec2.archive', 'azure.archive');
  for (const input of [
    west + original, west + azure + canonical,
    original.replace('us-east-2', 'us-west-9'),
    original.replace('us-east-2.ec2.archive.ubuntu.com', 'us-east-1.ec2.archive.ubuntu.com.example.invalid'),
  ]) {
    const { fs, writes } = fakeFs(input);
    assert.throws(() => run(fs), /APT_MIRROR_(?:FORMAT|LAYOUT)/u);
    assert.deepEqual(writes, []);
  }
});
test('관측하지 않은 Azure 및 공식 canonical-only 경로는 변경하지 않는다', () => {
  for (const content of [original.replace('us-east-2.ec2.archive', 'azure.archive'), canonical]) {
    assert.equal(prioritizeUbuntuAptMirrors(content).content, content);
    assert.equal(prioritizeUbuntuAptMirrors(content).changed, false);
  }
});
test('추가·누락·중복·비공식 URI·혼합 priority·추가 metadata를 거부한다', () => {
  for (const content of [original + aws, aws, original.replace('security.ubuntu.com', 'evil.invalid'), original.replace('priority:2', 'priority:1'), original.replace('priority:1\n', 'priority:1 arch:amd64\n'), original.replace('https://archive', 'http://archive'), original.trimEnd(), original + '# unexpected\n']) {
    assert.throws(() => prioritizeUbuntuAptMirrors(content), /APT_MIRROR_/u);
  }
});
test('고정 파일만 O_NOFOLLOW로 열고 검증된 전체 결과를 쓴다', () => {
  const { fs, writes } = fakeFs();
  assert.deepEqual(run(fs), { changed: true, reason: 'aws-priorities-updated' });
  assert.deepEqual(writes, [desired]);
});
test('플랫폼·호스팅·OS·권한 불일치에서 쓰지 않는다', () => {
  for (const extra of [{ platform: 'darwin' }, { arch: 'arm64' }, { euid: 1000 }, { env: { ...env, RUNNER_ENVIRONMENT: 'self-hosted' } }, { env: { ...env, ImageOS: 'ubuntu22' } }, { env: { ...env, RUNNER_ARCH: 'ARM64' } }]) {
    const { fs, writes } = fakeFs();
    assert.throws(() => run(fs, extra), /APT_MIRROR_RUNNER_UNSUPPORTED/u);
    assert.deepEqual(writes, []);
  }
});
test('symlink·비일반 파일·가변 경로·서식 불일치에서 쓰지 않는다', () => {
  const invalidStats = [
    { isFile: () => false, isSymbolicLink: () => true },
    { uid: 1000, nlink: 1, mode: 0o100644, size: 152, isFile: () => true },
    { uid: 0, nlink: 2, mode: 0o100644, size: 152, isFile: () => true },
    { uid: 0, nlink: 1, mode: 0o100666, size: 152, isFile: () => true },
  ];
  for (const stat of invalidStats) {
    const { fs, writes } = fakeFs(original, { fstatSync: () => stat });
    assert.throws(() => run(fs), /APT_MIRROR_FILE_UNSAFE/u);
    assert.deepEqual(writes, []);
  }
  const { fs, writes } = fakeFs(original + aws);
  assert.throws(() => run(fs), /APT_MIRROR_LAYOUT/u);
  assert.deepEqual(writes, []);
});
test('다른 source 참조와 최종 O_NOFOLLOW 거부를 실패로 전파한다', () => {
  const fixture = fakeFs();
  const read = fixture.fs.readFileSync;
  fixture.fs.readFileSync = (path) => path === '/etc/apt/sources.list.d/ubuntu.sources' ? 'URIs: https://archive.ubuntu.com/ubuntu/\n' : read(path);
  assert.throws(() => run(fixture.fs), /APT_MIRROR_SOURCE_UNEXPECTED/u);
  assert.deepEqual(fixture.writes, []);
  const race = fakeFs(original, { openSync: () => { throw Object.assign(new Error('ELOOP'), { code: 'ELOOP' }); } });
  assert.throws(() => run(race.fs), /ELOOP/u);
  assert.deepEqual(race.writes, []);
});
test('Microsoft APT source 파일(.list, .sources)이 있으면 O_NOFOLLOW로 안전하게 비워 403 오류를 방지하고 멱등이다', () => {
  const msFiles = {
    '/etc/apt/sources.list.d/microsoft-prod.list': 'deb [arch=amd64] https://packages.microsoft.com/ubuntu/24.04/prod noble main\n',
    '/etc/apt/sources.list.d/microsoft-prod.sources': 'Types: deb\nURIs: https://packages.microsoft.com/ubuntu/24.04/prod\nSuites: noble\n',
  };
  const { fs, writes, truncated } = fakeFs(desired, {}, msFiles);
  assert.deepEqual(run(fs), { changed: true, reason: 'microsoft-sources-disabled' });
  assert.deepEqual(writes, []);
  assert.deepEqual(truncated, [
    { path: '/etc/apt/sources.list.d/microsoft-prod.list', length: 0 },
    { path: '/etc/apt/sources.list.d/microsoft-prod.sources', length: 0 },
  ]);
  assert.deepEqual(run(fs), { changed: false, reason: 'aws-already-prioritized' });
});
test('symlink·비안전 권한·부모 symlink 상태의 Microsoft APT source 파일은 거부하고 비우지 않는다', () => {
  const { fs: parentSymFs, truncated: parentTruncated } = fakeFs(desired, {
    lstatSync: (p) => (p === '/etc/apt/sources.list.d' ? { isDirectory: () => false, isSymbolicLink: () => true } : { isDirectory: () => true, isSymbolicLink: () => false }),
  });
  assert.throws(() => run(parentSymFs), /APT_MIRROR_PARENT_UNSAFE/u);
  assert.deepEqual(parentTruncated, []);

  const unsafeStats = [
    { isFile: () => false, isSymbolicLink: () => true },
    { uid: 1000, nlink: 1, mode: 0o100644, size: 80, isFile: () => true },
    { uid: 0, nlink: 2, mode: 0o100644, size: 80, isFile: () => true },
    { uid: 0, nlink: 1, mode: 0o100666, size: 80, isFile: () => true },
  ];
  for (const stat of unsafeStats) {
    const { fs, truncated } = fakeFs(desired, {}, { '/etc/apt/sources.list.d/microsoft-prod.sources': { stat } });
    assert.throws(() => run(fs), /APT_MIRROR_FILE_UNSAFE/u);
    assert.deepEqual(truncated, []);
  }
});
test('ARM64(ubuntu24-arm64/ubuntu24)·X64 호스팅 Ubuntu 24 러너에서 disableHostedMicrosoftAptSources가 Microsoft source만 안전하게 비활성화하고 ubuntu22-arm64 등은 거부한다', () => {
  const msFiles = {
    '/etc/apt/sources.list.d/microsoft-prod.sources': 'Types: deb\nURIs: https://packages.microsoft.com/ubuntu/24.04/prod\nSuites: noble\n',
  };
  for (const imageOs of ['ubuntu24-arm64', 'ubuntu24']) {
    const { fs, truncated } = fakeFs(desired, {}, msFiles);
    assert.deepEqual(
      disableHostedMicrosoftAptSources({
        fs,
        env: { ...env, RUNNER_ARCH: 'ARM64', ImageOS: imageOs },
        platform: 'linux',
        arch: 'arm64',
        euid: 0,
      }),
      { changed: true, reason: 'microsoft-sources-disabled' },
    );
    assert.deepEqual(truncated, [{ path: '/etc/apt/sources.list.d/microsoft-prod.sources', length: 0 }]);
    assert.deepEqual(
      disableHostedMicrosoftAptSources({
        fs,
        env: { ...env, RUNNER_ARCH: 'ARM64', ImageOS: imageOs },
        platform: 'linux',
        arch: 'arm64',
        euid: 0,
      }),
      { changed: false, reason: 'microsoft-sources-already-clean' },
    );
  }
  const { fs, truncated } = fakeFs(desired, {}, msFiles);
  for (const [overrideEnv, overrideArch] of [
    [{ ...env, RUNNER_ENVIRONMENT: 'self-hosted' }, 'x64'],
    [{ ...env, RUNNER_ARCH: 'ARM64', ImageOS: 'ubuntu22-arm64' }, 'arm64'],
    [{ ...env, RUNNER_ARCH: 'X64', ImageOS: 'ubuntu24-arm64' }, 'x64'],
  ]) {
    assert.throws(
      () => disableHostedMicrosoftAptSources({ fs, env: overrideEnv, platform: 'linux', arch: overrideArch, euid: 0 }),
      /APT_MIRROR_RUNNER_UNSUPPORTED/u,
    );
  }
  assert.throws(
    () => run(fs, { env: { ...env, RUNNER_ARCH: 'ARM64', ImageOS: 'ubuntu24-arm64' }, arch: 'arm64' }),
    /APT_MIRROR_RUNNER_UNSUPPORTED/u,
  );
  assert.deepEqual(truncated, []);
});
