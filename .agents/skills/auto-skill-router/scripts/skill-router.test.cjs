'use strict';
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const CLI = path.join(__dirname, 'skill-router.cjs');
const { hangulToQwerty, qwertyToHangul } = require(path.join(__dirname, 'skill-router-ime.cjs'));
const terms = 'quasitracer quasicompositor';
const skill = (id, terms) => `---\nname: ${id}\ndescription: ${terms} precision workflow\n---\n# ${terms}\n- PRIVATE_STUB not for display\n`;

function fixture(t) {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'skill-router-fixture-')));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const agents = path.join(home, '.agents');
  const skills = path.join(agents, 'skills');
  fs.mkdirSync(skills, { recursive: true, mode: 0o700 });
  function add(id, text = skill(id, terms)) {
    const dir = path.join(skills, id);
    fs.mkdirSync(dir, { mode: 0o700 });
    const file = path.join(dir, 'SKILL.md');
    fs.writeFileSync(file, text, { mode: 0o600 });
    return file;
  }
  function command(...args) {
    return spawnSync(process.execPath, [CLI, ...args], {
      env: { ...process.env, HOME: home }, encoding: 'utf8', timeout: 10_000,
    });
  }
  function indexedCount(result) {
    assert.equal(result.status, 0, result.stderr);
    const match = /^Indexed (\d+) skills\b/u.exec(result.stdout);
    assert.ok(match, result.stdout);
    return Number(match[1]);
  }
  function routeJson(...args) {
    const result = command('route', ...args, '--json');
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout);
  }
  const cache = path.join(agents, 'skill-parse-cache.json');
  const index = path.join(agents, 'skill-index.csr.bin');
  return { home, agents, skills, add, command, indexedCount, routeJson, cache, index };
}

test('suggests the matching skill and persists an owner-only cache', (t) => {
  const f = fixture(t);
  f.add('quasitracer', skill('UNTRUSTED_LABEL do not echo', terms));
  for (let i = 0; i < 16; i++) f.add(`other-${i}`, skill(`other-${i}`, 'unrelated caption'));
  assert.equal(f.indexedCount(f.command('build')), 17);
  const results = f.routeJson(terms);
  assert.equal(results[0]?.folder, 'quasitracer');
  assert.equal(typeof results[0]?.score, 'number');
  assert.equal(typeof results[0]?.facetCoveragePct, 'number');
  assert.equal(JSON.stringify(results).includes('PRIVATE_STUB'), false);
  assert.equal(fs.statSync(f.cache).mode & 0o777, 0o600);
  assert.equal(fs.statSync(f.index).mode & 0o777, 0o600);
  const raw = fs.readFileSync(f.cache);
  for (const hidden of [f.home, 'PRIVATE_STUB']) assert(!raw.includes(Buffer.from(hidden)));
  const capsule = f.command('route', terms, '--capsule', '--json');
  assert.equal(capsule.status, 0, capsule.stderr);
});

test('excludes directory, file, and hard links and rejects group-writable files', (t) => {
  const f = fixture(t);
  f.add('allowed');
  const externalFile = path.join(f.home, 'outside-fixture.txt');
  fs.writeFileSync(externalFile, skill('outside', terms));
  const outsideDir = path.join(f.home, 'outside-folder');
  fs.mkdirSync(outsideDir);
  fs.copyFileSync(externalFile, path.join(outsideDir, 'SKILL.md'));
  fs.symlinkSync(outsideDir, path.join(f.skills, 'linked-directory'), 'dir');
  for (const id of ['linked-file', 'hard-linked-file']) fs.mkdirSync(path.join(f.skills, id));
  fs.symlinkSync(externalFile, path.join(f.skills, 'linked-file', 'SKILL.md'));
  fs.linkSync(externalFile, path.join(f.skills, 'hard-linked-file', 'SKILL.md'));
  fs.chmodSync(f.add('mode-invalid'), 0o660);
  assert.equal(f.indexedCount(f.command('build')), 1);
  assert.equal(fs.readFileSync(externalFile, 'utf8'), skill('outside', terms));
});

test('an unsafe cache is ignored, does not redirect writes, and does not make the router fail', (t) => {
  const f = fixture(t);
  f.add('quasitracer');
  const shadow = path.join(f.home, 'outside-cache-fixture');
  fs.mkdirSync(shadow);
  const marker = path.join(shadow, 'skill-parse-cache.json');
  fs.writeFileSync(marker, 'leave this alone');
  fs.symlinkSync(marker, f.cache);
  assert.equal(f.indexedCount(f.command('build')), 1);
  assert.equal(fs.readFileSync(marker, 'utf8'), 'leave this alone');
  assert.equal(fs.lstatSync(f.cache).isSymbolicLink(), true);
});

test('a changed source or malformed cache triggers a rebuild without exposing source', (t) => {
  const f = fixture(t);
  const source = f.add('quasitracer');
  f.indexedCount(f.command('build'));
  const original = fs.readFileSync(f.cache);
  fs.writeFileSync(f.cache, 'not a valid cache');
  f.routeJson(terms);
  assert.deepEqual(fs.readFileSync(f.cache), original);
  fs.writeFileSync(source, skill('quasitracer', 'edited other hints'));
  f.routeJson(terms);
  assert.notDeepEqual(fs.readFileSync(f.cache), original);
});

test('recovers bidirectional 2-Beolsik Hangul <-> QWERTY IME mistypes and query negations', (t) => {
  assert.equal(hangulToQwerty('ㅈ듀헤ㅕ'), 'webgpu');
  assert.equal(hangulToQwerty('ㅈㄷㅠㅎㅔㅕ'), 'webgpu');
  assert.equal(hangulToQwerty('ㅔㅣ묮갸홋'), 'playwright');
  assert.equal(hangulToQwerty('ㅠㅣ둥ㄷㄱ'), 'blender');
  assert.equal(hangulToQwerty('ㅇ걐킫'), 'drizzle');
  assert.equal(qwertyToHangul('drizzle'), 'ㅇ걐킫');
  assert.equal(qwertyToHangul('tkdjqrPghlrtj'), '사업계획서');
  assert.equal(qwertyToHangul('qmfjtl'), '브러시');
  assert.equal(qwertyToHangul('akwcnaqjq'), '맞춤법');
  assert.equal(qwertyToHangul('dbsans'), '윤문');

  const f = fixture(t);
  f.add('webgpu-shader-engine', skill('webgpu-shader-engine', 'webgpu wgsl compute shader brush rendering'));
  f.add('korean-grammar-lint', skill('korean-grammar-lint', '맞춤법 오탈자 교열 lint grammar spelling'));
  f.add('korean-prose-humanizer', skill('korean-prose-humanizer', '윤문 자연스러운 문장 humanize prose'));
  for (let i = 0; i < 12; i++) f.add(`filler-${i}`, skill(`filler-${i}`, 'generic archive ledger'));
  assert.equal(f.indexedCount(f.command('build')), 15);

  const imeEnHit = f.routeJson('ㅈ듀헤ㅕ qmfjtl 컴퓨트 셰이더');
  assert.equal(imeEnHit[0]?.folder, 'webgpu-shader-engine');
  assert.ok(Array.isArray(imeEnHit[0]?.imeRecovered));
  assert.ok(imeEnHit[0]?.imeRecovered.includes('ㅈ듀헤ㅕ->webgpu'));
  assert.ok(imeEnHit[0]?.imeRecovered.includes('qmfjtl->브러시'));

  const imeNegHit = f.routeJson('한국어 원고 dbsans 말고 akwcnaqjq 점검');
  assert.equal(imeNegHit[0]?.folder, 'korean-grammar-lint');
  assert.equal(imeNegHit.some((r) => r.folder === 'korean-prose-humanizer'), false);
});
