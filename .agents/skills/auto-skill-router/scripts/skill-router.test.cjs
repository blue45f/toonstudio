'use strict';
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const CLI = path.join(__dirname, 'skill-router.cjs');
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
  function call(...args) {
    const result = command(...args);
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout);
  }
  const cacheDir = path.join(agents, 'skill-router-cache');
  const cache = path.join(cacheDir, 'index-v4.bin');
  return { home, agents, skills, add, call, command, cacheDir, cache };
}

test('suggests only IDs and scores and persists an owner-only cache', (t) => {
  const f = fixture(t);
  f.add('quasitracer', skill('UNTRUSTED_LABEL do not echo', terms));
  for (let i = 0; i < 16; i++) f.add(`other-${i}`, skill(`other-${i}`, 'unrelated caption'));
  assert.deepEqual(f.call('build'), { indexedSkills: 17 });
  const results = f.call('route', terms);
  assert.equal(results[0]?.id, 'quasitracer');
  assert.deepEqual(Object.keys(results[0]).sort(), ['confidence', 'id', 'mmrScore', 'score']);
  assert.equal(fs.statSync(f.cacheDir).mode & 0o777, 0o700);
  assert.equal(fs.statSync(f.cache).mode & 0o777, 0o600);
  const raw = fs.readFileSync(f.cache);
  for (const hidden of [f.home, 'PRIVATE_STUB', 'UNTRUSTED_LABEL']) assert(!raw.includes(Buffer.from(hidden)));
  assert.deepEqual(fs.readdirSync(f.cacheDir), ['index-v4.bin']);
  assert.notEqual(f.command('route', terms, '--capsule').status, 0);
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
  assert.deepEqual(f.call('build'), { indexedSkills: 1 });
  assert.equal(fs.readFileSync(externalFile, 'utf8'), skill('outside', terms));
});

test('an unsafe cache is ignored, does not redirect writes, and does not make the router fail', (t) => {
  const f = fixture(t);
  f.add('quasitracer');
  const shadow = path.join(f.home, 'outside-cache-fixture');
  fs.mkdirSync(shadow);
  const marker = path.join(shadow, 'index-v4.bin');
  fs.writeFileSync(marker, 'leave this alone');
  fs.symlinkSync(shadow, f.cacheDir, 'dir');
  assert.deepEqual(f.call('build'), { indexedSkills: 1 });
  assert.equal(fs.readFileSync(marker, 'utf8'), 'leave this alone');
  assert.deepEqual(fs.readdirSync(shadow), ['index-v4.bin']);
});

test('a changed source or malformed cache triggers a rebuild without exposing source', (t) => {
  const f = fixture(t);
  const source = f.add('quasitracer');
  f.call('build');
  const original = fs.readFileSync(f.cache);
  fs.writeFileSync(f.cache, 'not a valid cache');
  f.call('route', terms);
  assert.deepEqual(fs.readFileSync(f.cache), original);
  fs.writeFileSync(source, skill('quasitracer', 'edited other hints'));
  f.call('route', terms);
  assert.notDeepEqual(fs.readFileSync(f.cache), original);
});
