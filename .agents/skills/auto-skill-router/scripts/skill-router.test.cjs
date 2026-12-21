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

test('falls back to the host skill library when HOME is a Gemini sandbox user directory', (t) => {
  const host = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'skill-router-host-')));
  t.after(() => fs.rmSync(host, { recursive: true, force: true }));
  const skills = path.join(host, '.agents', 'skills');
  fs.mkdirSync(skills, { recursive: true, mode: 0o700 });
  const dir = path.join(skills, 'quasitracer');
  fs.mkdirSync(dir, { mode: 0o700 });
  fs.writeFileSync(path.join(dir, 'SKILL.md'), skill('quasitracer', terms), { mode: 0o600 });
  const sandboxHome = path.join(host, '.gemini', 'users', 'sandbox-user');
  fs.mkdirSync(sandboxHome, { recursive: true, mode: 0o700 });
  const result = spawnSync(process.execPath, [CLI, 'build'], {
    env: { ...process.env, HOME: sandboxHome }, encoding: 'utf8', timeout: 10_000,
  });
  assert.equal(result.status, 0, result.stderr);
  const match = /^Indexed (\d+) skills\b/u.exec(result.stdout);
  assert.ok(match, result.stdout);
  assert.equal(Number(match[1]), 1);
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

test('recovers Korean sub-syllable Jamo typos and synthesizes a monotonic 4-phase Execution DAG', (t) => {
  const { decomposeHangulToJamo } = require(path.join(__dirname, 'skill-router-ime.cjs'));
  const { matchKoreanJamoFuzzy } = require(path.join(__dirname, 'skill-router-nlp.cjs'));
  assert.equal(decomposeHangulToJamo('브러쉬'), 'ㅂㅡㄹㅓㅅㅜㅣ');
  assert.equal(matchKoreanJamoFuzzy('사엽계획서')?.word, '사업계획서');
  assert.equal(matchKoreanJamoFuzzy('브러쉬')?.word, '브러시');
  assert.equal(matchKoreanJamoFuzzy('쉐이더')?.word, '셰이더');
  assert.equal(matchKoreanJamoFuzzy('마춤법')?.word, '맞춤법');
  assert.equal(matchKoreanJamoFuzzy('플래이라이트')?.word, '플레이라이트');

  const f = fixture(t);
  f.add('postgres-drizzle-schema', skill('postgres-drizzle-schema', 'postgresql drizzle schema migration sql'));
  f.add('webgpu-brush-core', skill('webgpu-brush-core', 'webgpu wgsl compute shader brush rendering'));
  f.add('unslop-ui-polish', skill('unslop-ui-polish', 'unslop vibecoded ui typography polish'));
  f.add('playwright-ux-audit', skill('playwright-ux-audit', 'playwright e2e accessibility audit verification'));
  for (let i = 0; i < 12; i++) f.add(`filler-dag-${i}`, skill(`filler-dag-${i}`, 'generic archive ledger'));
  assert.equal(f.indexedCount(f.command('build')), 16);

  const planRes = f.command(
    'plan',
    '수파배이스 드리쥴 스키마 설계하고 웹지피우 브러쉬 쉐이더 구현하고 바이브코딩 슬롭 정돈하고 플래이라이트 접근성 테스트 검증',
    '--top',
    '4',
    '--json',
  );
  assert.equal(planRes.status, 0, planRes.stderr);
  const parsed = JSON.parse(planRes.stdout);
  assert.ok(parsed.collectiveCoveragePct >= 75);
  assert.equal(parsed.executionPlan.length, 4);
  assert.deepEqual(
    parsed.executionPlan.map((step) => step.phaseOrder),
    [1, 2, 3, 4],
  );
  assert.equal(typeof parsed.executionPlan[0]?.gateCheckKo, 'string');
  assert.equal(parsed.executionPlan[0]?.folder, 'postgres-drizzle-schema');
  assert.equal(parsed.executionPlan[1]?.folder, 'webgpu-brush-core');
  assert.equal(parsed.executionPlan[2]?.folder, 'unslop-ui-polish');
  assert.equal(parsed.executionPlan[3]?.folder, 'playwright-ux-audit');
});

test('decodes Hangul Choseong, Jamo-corrupted compounds, mixed-script negations, and O_NOFOLLOW file symbol headers', (t) => {
  const { matchKoreanChoseong, segmentKoreanCompoundRich } = require(path.join(__dirname, 'skill-router-nlp.cjs'));
  assert.equal(matchKoreanChoseong('ㅍㄹㅇㄹㅇㅌ'), '플레이라이트');
  assert.equal(matchKoreanChoseong('ㅅㅍㅂㅇㅅ'), '수파베이스');
  assert.equal(matchKoreanChoseong('ㅋㅋㅋㅋ'), null);
  const rich = segmentKoreanCompoundRich('수파배이스드리쥴스키마마이그레이션');
  assert.deepEqual(
    rich?.map((x) => x.word),
    ['수파베이스', '드리즐', '스키마', '마이그레이션'],
  );

  const f = fixture(t);
  f.add('drizzle-pg-engine', skill('drizzle-pg-engine', 'drizzle postgres schema migration sql'));
  f.add('prisma-orm-legacy', skill('prisma-orm-legacy', 'prisma schema client migration'));
  f.add('webgpu-compute-core', skill('webgpu-compute-core', 'webgpu wgsl compute shader pipeline'));
  for (let i = 0; i < 10; i++) f.add(`filler-ext-${i}`, skill(`filler-ext-${i}`, 'generic archive ledger'));
  assert.equal(f.indexedCount(f.command('build')), 13);

  const workDir = path.join(f.home, 'workspace');
  fs.mkdirSync(workDir, { recursive: true });
  const gpuTs = path.join(workDir, 'worker.ts');
  fs.writeFileSync(gpuTs, 'export async function init() { return navigator.gpu.requestAdapter(); }\n');
  const symTs = path.join(workDir, 'symlink-drizzle.ts');
  const outsideTs = path.join(f.home, 'outside-drizzle.ts');
  fs.writeFileSync(outsideTs, "import { pgTable } from 'drizzle-orm/pg-core';\n");
  fs.symlinkSync(outsideTs, symTs);

  const byHeader = f.routeJson('pipeline optimization', '--cwd', workDir, '--files', 'worker.ts');
  assert.equal(byHeader[0]?.folder, 'webgpu-compute-core');

  const symlinkIgnored = f.routeJson('pipeline optimization', '--cwd', workDir, '--files', 'symlink-drizzle.ts');
  assert.equal(symlinkIgnored.some((r) => r.folder === 'drizzle-pg-engine'), false);

  const traversalIgnored = f.routeJson('pipeline optimization', '--cwd', workDir, '--files', '../outside-drizzle.ts');
  assert.equal(traversalIgnored.some((r) => r.folder === 'drizzle-pg-engine'), false);

  const absoluteOutsideIgnored = f.routeJson('pipeline optimization', '--cwd', workDir, '--files', outsideTs);
  assert.equal(absoluteOutsideIgnored.some((r) => r.folder === 'drizzle-pg-engine'), false);

  const gluedNeg = f.routeJson('Prisma말고Drizzle스키마마이그레이션해줘');
  assert.equal(gluedNeg[0]?.folder, 'drizzle-pg-engine');
  assert.equal(gluedNeg.some((r) => r.folder === 'prisma-orm-legacy'), false);
});

test('handles contrastive migration negations, 2-stage chained IME+Jamo/keydrop typos, leaf-dir symbols, and parallel-wave DAGs', (t) => {
  const f = fixture(t);
  f.add('drizzle-pg-engine', skill('drizzle-pg-engine', 'drizzle postgres schema migration sql'));
  f.add('prisma-orm-legacy', skill('prisma-orm-legacy', 'prisma schema client migration'));
  f.add('webgpu-compute-core', skill('webgpu-compute-core', 'webgpu wgsl compute shader pipeline'));
  f.add('offline-opfs-engine', skill('offline-opfs-engine', 'offline opfs sqlite sync durability'));
  f.add('playwright-a11y-audit', skill('playwright-a11y-audit', 'playwright accessibility verification audit'));
  f.add('psst-grant-planner', skill('psst-grant-planner', 'business_plan psst financial startup grant'));
  for (let i = 0; i < 10; i++) f.add(`filler-wave-${i}`, skill(`filler-wave-${i}`, 'generic archive ledger'));
  assert.equal(f.indexedCount(f.command('build')), 16);

  const migKo = f.routeJson('Prisma 대신 Drizzle 스키마 설계');
  assert.equal(migKo[0]?.folder, 'drizzle-pg-engine');
  assert.equal(migKo.some((r) => r.folder === 'prisma-orm-legacy'), false);

  const migEn = f.routeJson('migrate from Prisma to Drizzle postgres schema');
  assert.equal(migEn[0]?.folder, 'drizzle-pg-engine');
  assert.equal(migEn.some((r) => r.folder === 'prisma-orm-legacy'), false);

  const chained = f.routeJson('tkdjqrpghlrtj 재무모델');
  assert.equal(chained[0]?.folder, 'psst-grant-planner');
  assert.ok(chained[0]?.imeRecovered?.includes('tkdjqrpghlrtj->사업계획서'));

  const keydrop = f.routeJson('ㅈ듀혀 컴퓨트 셰이더');
  assert.equal(keydrop[0]?.folder, 'webgpu-compute-core');
  assert.ok(keydrop[0]?.imeRecovered?.includes('ㅈ듀혀->webgpu'));

  const leafDir = path.join(f.home, 'leaf-gpu-pkg');
  fs.mkdirSync(leafDir, { recursive: true });
  fs.writeFileSync(path.join(leafDir, 'renderer.ts'), 'export const dev = navigator.gpu;\n');
  const leafHit = f.routeJson('pipeline optimization', '--cwd', leafDir);
  assert.equal(leafHit[0]?.folder, 'webgpu-compute-core');

  const waveOut = f.command(
    'plan',
    'Drizzle 스키마 설계하고 WebGPU 컴퓨트 셰이더와 오프라인 OPFS 동기화 구현하고 Playwright 접근성 감사',
    '--top',
    '4',
    '--json',
  );
  assert.equal(waveOut.status, 0, waveOut.stderr);
  const parsed = JSON.parse(waveOut.stdout);
  assert.equal(parsed.activationBundle.maxConcurrency, 2);
  assert.equal(parsed.activationBundle.parallelWaves, 3);
  assert.equal(parsed.activationBundle.criticalPathSteps, 3);
  assert.equal(parsed.activationBundle.parallelSpeedup, 1.33);
  const parallelSteps = parsed.executionPlan.filter((s) => s.executionMode === 'parallel');
  assert.equal(parallelSteps.length, 2);
  assert.deepEqual(parallelSteps[0]?.dependsOnSteps, [1]);
  assert.deepEqual(parsed.executionPlan[3]?.dependsOnSteps, [2, 3]);
});

test('decodes stacktrace error signatures, strips glued mixed-script particles, and handles multi-source exclusions', (t) => {
  const f = fixture(t);
  f.add('drizzle-pg-engine', skill('drizzle-pg-engine', 'drizzle postgres schema migration sql'));
  f.add('prisma-orm-legacy', skill('prisma-orm-legacy', 'prisma schema client migration'));
  f.add('firebase-legacy-sync', skill('firebase-legacy-sync', 'firebase firestore auth sync'));
  f.add('terminal-port-doctor', skill('terminal-port-doctor', 'terminal eaddrinuse process ports diagnostics'));
  f.add('wgsl-uniformity-guard', skill('wgsl-uniformity-guard', 'webgpu wgsl shader uniformity validation'));
  f.add('expo-native-module', skill('expo-native-module', 'expo module native bridge'));
  f.add('playwright-a11y-audit', skill('playwright-a11y-audit', 'playwright accessibility wcag axe verification'));
  f.add('closed-surface-mesh', skill('closed-surface-mesh', 'closed surface uv mesh target'));
  for (let i = 0; i < 10; i++) f.add(`filler-diag-${i}`, skill(`filler-diag-${i}`, 'generic archive ledger'));
  assert.equal(f.indexedCount(f.command('build')), 18);

  const portErr = f.command('plan', 'Error: listen EADDRINUSE: address already in use :::3000 포트 충돌 해결해줘', '--json');
  assert.equal(portErr.status, 0, portErr.stderr);
  const portParsed = JSON.parse(portErr.stdout);
  assert.equal(portParsed.results[0]?.folder, 'terminal-port-doctor');
  assert.deepEqual(portParsed.diagnosticsDetected, ['terminal-port-fs']);

  const wgslErr = f.routeJson('GPUValidationError: WGSL Tint shader module compilation failed: workgroup uniformity violation');
  assert.equal(wgslErr[0]?.folder, 'wgsl-uniformity-guard');
  assert.equal(wgslErr.some((r) => r.folder === 'expo-native-module'), false);

  const axeErr = f.routeJson('TimeoutError: locator.click: Target closed & axe-core Serious violation color-contrast WCAG 2.1 AA');
  assert.equal(axeErr[0]?.folder, 'playwright-a11y-audit');
  assert.equal(axeErr.some((r) => r.folder === 'closed-surface-mesh'), false);

  const multiNeg = f.command('plan', 'drop Prisma and Firebase in favor of Drizzle이랑 PostgreSQL로 스키마 설계', '--json');
  assert.equal(multiNeg.status, 0, multiNeg.stderr);
  const multiParsed = JSON.parse(multiNeg.stdout);
  assert.equal(multiParsed.results[0]?.folder, 'drizzle-pg-engine');
  assert.equal(multiParsed.results.some((r) => r.folder === 'prisma-orm-legacy' || r.folder === 'firebase-legacy-sync'), false);
  assert.deepEqual(multiParsed.negatedTargets, ['prisma', 'firebase']);
  assert.deepEqual(multiParsed.uncoveredFacets, []);
});

test('extracts inline prompt paths/packages, pins explicit slash commands, and bounds multi-token Korean phrase negations', (t) => {
  const f = fixture(t);
  f.add('rust-memory-engine', skill('rust-memory-engine', 'rust cargo memory layout optimization'));
  f.add('speech-audio-engine', skill('speech-audio-engine', 'speech engine audio synthesis'));
  f.add('blender-3d-rig', skill('blender-3d-rig', 'blender 3d modeling rigging mesh'));
  f.add('brush-2d-stroke', skill('brush-2d-stroke', '2d_brush brush stroke webtoon inking'));
  f.add('unslop-ui-clean', skill('unslop-ui-clean', 'unslop ui layout spacing color'));
  f.add('ts-react-arch', skill('ts-react-arch', 'typescript typecheck react component props'));
  f.add('string-bio-db', skill('string-bio-db', 'string protein database interaction'));
  for (let i = 0; i < 10; i++) f.add(`filler-pin-${i}`, skill(`filler-pin-${i}`, 'generic archive ledger'));
  assert.equal(f.indexedCount(f.command('build')), 17);

  const inlineRs = f.routeJson('crates/brush-engine/src/lib.rs 메모리 레이아웃 최적화');
  assert.equal(inlineRs[0]?.folder, 'rust-memory-engine');
  assert.equal(inlineRs.some((r) => r.folder === 'speech-audio-engine'), false);

  const slashPin = f.routeJson('/unslop-ui-clean 화면 정리');
  assert.equal(slashPin[0]?.folder, 'unslop-ui-clean');

  const scopedNeg = f.command('plan', '3D 블렌더 모델링 말고 2D 웹툰 브러시 스트로크 엔진만 고도화해줘', '--json');
  assert.equal(scopedNeg.status, 0, scopedNeg.stderr);
  const scopedParsed = JSON.parse(scopedNeg.stdout);
  assert.equal(scopedParsed.results[0]?.folder, 'brush-2d-stroke');
  assert.equal(scopedParsed.results.some((r) => r.folder === 'blender-3d-rig'), false);
  assert.ok(scopedParsed.negatedTargets.includes('블렌더'));
  assert.ok(scopedParsed.negatedTargets.includes('3d'));

  const tsDiag = f.command('plan', 'error TS2322: Type string | undefined is not assignable to type string in React props', '--json');
  const tsParsed = JSON.parse(tsDiag.stdout);
  assert.equal(tsParsed.results[0]?.folder, 'ts-react-arch');
  assert.equal(tsParsed.results.some((r) => r.folder === 'string-bio-db'), false);
  assert.deepEqual(tsParsed.diagnosticsDetected, ['typescript-type-check']);
});

test('fingerprints raw code AST snippets, gates temporal deferrals, and reads binary .git/index DIRC modified files', (t) => {
  const f = fixture(t);
  f.add('postgres-drizzle-migrations', skill('postgres-drizzle-migrations', 'postgresql drizzle schema rls migration sql'));
  f.add('blender-export', skill('blender-export', 'blender export 3d mesh gltf'));
  f.add('playwright-ux-verification', skill('playwright-ux-verification', 'playwright e2e locator accessibility verification'));
  f.add('notifications-toasts', skill('notifications-toasts', 'toast notification banner alert'));
  f.add('webgpu-compute-core', skill('webgpu-compute-core', 'webgpu wgsl compute shader pipeline'));
  for (let i = 0; i < 10; i++) f.add(`filler-ast-${i}`, skill(`filler-ast-${i}`, 'generic archive ledger'));
  assert.equal(f.indexedCount(f.command('build')), 15);

  // 1. Raw Drizzle code AST + Korean temporal deferral
  const astDefer = f.command(
    'plan',
    "플레이라이트 E2E 테스트는 나중에 하고 export const episodes = pgTable('episodes', { id: uuid('id').defaultRandom().primaryKey() }); 마이그레이션 점검",
    '--json',
  );
  assert.equal(astDefer.status, 0, astDefer.stderr);
  const astParsed = JSON.parse(astDefer.stdout);
  assert.equal(astParsed.results[0]?.folder, 'postgres-drizzle-migrations');
  assert.equal(astParsed.results.some((r) => r.folder === 'blender-export' || r.folder === 'playwright-ux-verification'), false);
  assert.deepEqual(astParsed.codeSignaturesDetected, ['ast-drizzle-orm-schema']);
  assert.ok(astParsed.negatedTargets.includes('플레이라이트'));

  // 2. Raw Playwright Locator AST without 'toast' string literal hijacking
  const pwAst = f.routeJson("await page.getByRole('button', { name: '출고' }).click(); await expect(page.getByTestId('toast')).toBeVisible(); 플래키 수정");
  assert.equal(pwAst[0]?.folder, 'playwright-ux-verification');
  assert.equal(pwAst.some((r) => r.folder === 'notifications-toasts'), false);

  // 3. Pure-JS binary .git/index DIRC v2 reader (linked gitdir worktree, 0 git subprocess spawns)
  const workRoot = path.join(f.home, 'dirc-worktree');
  const realGitDir = path.join(f.home, 'dirc-gitdir');
  fs.mkdirSync(path.join(workRoot, 'src'), { recursive: true, mode: 0o700 });
  fs.mkdirSync(realGitDir, { recursive: true, mode: 0o700 });
  fs.writeFileSync(path.join(workRoot, '.git'), `gitdir: ${realGitDir}\n`, { mode: 0o600 });
  const dirtyFile = path.join(workRoot, 'src', 'kernel.ts');
  fs.writeFileSync(dirtyFile, 'export const gpu = navigator.gpu;\n', { mode: 0o600 });

  const relName = Buffer.from('src/kernel.ts\0', 'utf8');
  const rawEntryLen = 62 + relName.length;
  const paddedEntryLen = (rawEntryLen + 7) & ~7;
  const idxBuf = Buffer.alloc(12 + paddedEntryLen + 20, 0);
  idxBuf.write('DIRC', 0, 4, 'ascii');
  idxBuf.writeUInt32BE(2, 4); // version 2
  idxBuf.writeUInt32BE(1, 8); // 1 entry
  idxBuf.writeUInt32BE(100, 12 + 8); // stale mtimeSec -> triggers dirty detection
  idxBuf.writeUInt32BE(0o100644, 12 + 24); // regular file mode
  idxBuf.writeUInt32BE(1, 12 + 36); // stale file size
  idxBuf.writeUInt16BE(13, 12 + 60); // name length flags
  relName.copy(idxBuf, 12 + 62);
  fs.writeFileSync(path.join(realGitDir, 'index'), idxBuf, { mode: 0o600 });

  const gitHit = f.command('plan', '파이프라인 최적화', '--cwd', workRoot, '--git', '--json');
  assert.equal(gitHit.status, 0, gitHit.stderr);
  const gitParsed = JSON.parse(gitHit.stdout);
  assert.deepEqual(gitParsed.gitFilesDetected, ['src/kernel.ts']);
  assert.equal(gitParsed.results[0]?.folder, 'webgpu-compute-core');
});

test('separates unified git diff +/- patch polarity and preserves defect-prevention polarity goals', (t) => {
  const f = fixture(t);
  f.add('postgres-drizzle-migrations', skill('postgres-drizzle-migrations', 'postgresql drizzle schema migration sql'));
  f.add('prisma-orm-legacy', skill('prisma-orm-legacy', 'prisma client schema migration'));
  f.add('webgpu-memory-layout', skill('webgpu-memory-layout', 'webgpu wgsl memory leak layout buffer register spill'));
  f.add('wasm-cargo-engine', skill('wasm-cargo-engine', 'rust cargo wasm wgpu optimization'));
  f.add('version-bump', skill('version-bump', 'version bump semver release tag'));
  f.add('adversarial-red-audit', skill('adversarial-red-audit', 'adversarial red_team audit verification readiness'));
  for (let i = 0; i < 10; i++) f.add(`filler-diff-${i}`, skill(`filler-diff-${i}`, 'generic archive ledger'));
  assert.equal(f.indexedCount(f.command('build')), 16);

  // 1. Unified Git Diff Polarity: deleted `-` Prisma import becomes negatedTargets=['prisma'], canonical `b/` path extracted
  const diffQuery = [
    'diff --git a/apps/api/src/db/schema.ts b/apps/api/src/db/schema.ts',
    '--- a/apps/api/src/db/schema.ts',
    '+++ b/apps/api/src/db/schema.ts',
    '@@ -1,3 +1,3 @@',
    "-import { PrismaClient } from '@prisma/client';",
    '-const prisma = new PrismaClient();',
    "+import { pgTable, uuid } from 'drizzle-orm/pg-core';",
    "+export const cuts = pgTable('cuts', { id: uuid('id').defaultRandom().primaryKey() });",
    '스키마 마이그레이션 점검',
  ].join('\n');
  const diffRes = f.command('plan', diffQuery, '--json');
  assert.equal(diffRes.status, 0, diffRes.stderr);
  const diffParsed = JSON.parse(diffRes.stdout);
  assert.equal(diffParsed.results[0]?.folder, 'postgres-drizzle-migrations');
  assert.equal(diffParsed.results.some((r) => r.folder === 'prisma-orm-legacy'), false);
  assert.deepEqual(diffParsed.diffFilesDetected, ['apps/api/src/db/schema.ts']);
  assert.deepEqual(diffParsed.inlineFilesDetected, ['apps/api/src/db/schema.ts']);
  assert.ok(diffParsed.codeSignaturesDetected.includes('ast-unified-git-diff'));
  assert.ok(diffParsed.codeSignaturesDetected.includes('ast-drizzle-orm-schema'));
  assert.deepEqual(diffParsed.negatedTargets, ['prisma']);

  // 2. Korean & English Defect-Prevention Polarity: "메모리 누수 없이" & "without memory leaks" must NOT negate 'memory'
  const koDefect = f.command('plan', '메모리 누수 없이 WebGPU 버퍼 레이아웃 최적화', '--json');
  const koDefectParsed = JSON.parse(koDefect.stdout);
  assert.equal(koDefectParsed.results[0]?.folder, 'webgpu-memory-layout');
  assert.equal(koDefectParsed.negatedTargets ?? undefined, undefined);

  const enDefect = f.command('plan', 'optimize WebGPU WGSL buffer layout without memory leaks or register spills', '--json');
  const enDefectParsed = JSON.parse(enDefect.stdout);
  assert.equal(enDefectParsed.results[0]?.folder, 'webgpu-memory-layout');
  assert.equal(enDefectParsed.negatedTargets ?? undefined, undefined);

  // 3. Cargo.toml manifest AST without `version = "0.4.2"` misfiring `version-bump`
  const cargoQuery = '[package]\nname = "brush"\nversion = "0.4.2"\n[lib]\ncrate-type = ["cdylib"]\n[dependencies]\nwgpu = "24.0"\n최적화';
  const cargoRes = f.command('plan', cargoQuery, '--json');
  const cargoParsed = JSON.parse(cargoRes.stdout);
  assert.equal(cargoParsed.results[0]?.folder, 'wasm-cargo-engine');
  assert.equal(cargoParsed.results.some((r) => r.folder === 'version-bump'), false);
  assert.ok(cargoParsed.codeSignaturesDetected.includes('ast-cargo-wasm-manifest'));

  // 4. Phase-Lock Read-Only Audit Steering
  const lockRes = f.routeJson('코드는 수정하지 말고 현재 변경분 레드팀 적대적 감사만 진행해줘');
  assert.equal(lockRes[0]?.folder, 'adversarial-red-audit');
});

test('supports multi-turn session continuity, submodular loaded-skill deduplication, code fences, workPackets, and chained batch MCP', (t) => {
  const f = fixture(t);
  f.add('postgres-drizzle-migrations', skill('postgres-drizzle-migrations', 'postgresql drizzle schema rls migration sql'));
  f.add('offline-pwa-sync', skill('offline-pwa-sync', 'offline pwa opfs sync storage durability'));
  f.add('playwright-ux-verification', skill('playwright-ux-verification', 'playwright e2e wcag accessibility verification'));
  f.add('webgpu-impl-performance', skill('webgpu-impl-performance', 'webgpu wgsl shader rendering performance bottleneck'));
  f.add('c4-architecture', skill('c4-architecture', 'mermaid c4 architecture container diagrams'));
  f.add('nestjs-zod', skill('nestjs-zod', 'nestjs zod controller dto validation'));
  f.add('adversarial-fresh-verifier', skill('adversarial-fresh-verifier', 'adversarial red_team audit verification'));
  for (let i = 0; i < 10; i++) f.add(`filler-v47-${i}`, skill(`filler-v47-${i}`, 'generic archive ledger'));
  assert.equal(f.indexedCount(f.command('build')), 17);

  // 1. Multi-turn anaphoric carryover resolves elliptical follow-up while off-topic chatter still abstains
  const followRes = f.command(
    'plan',
    '방금 짠 거 렌더링 병목 최적화해줘',
    '--prior',
    '웹툰 WebGPU WGSL 브러시 셰이더 구현',
    '--json',
  );
  assert.equal(followRes.status, 0, followRes.stderr);
  const followParsed = JSON.parse(followRes.stdout);
  assert.equal(followParsed.results[0]?.folder, 'webgpu-impl-performance');
  assert.equal(followParsed.sessionCarryoverUsed, true);

  const chatterWithPrior = f.routeJson(
    '방금 점심 먹었는데 오늘 저녁 메뉴로 치킨 먹을까 피자 먹을까',
    '--prior',
    '웹툰 WebGPU WGSL 브러시 셰이더 구현',
  );
  assert.deepEqual(chatterWithPrior, []);

  // 2. Submodular alreadyLoadedSkills deduplication skips loaded skills & preserves collective coverage
  const dedupRes = f.command(
    'plan',
    '수파베이스 드리즐 스키마에 오프라인 PWA 동기화랑 플레이라이트 접근성 검증도 붙여줘',
    '--loaded',
    'user:postgres-drizzle-migrations',
    '--top',
    '2',
    '--json',
  );
  assert.equal(dedupRes.status, 0, dedupRes.stderr);
  const dedupParsed = JSON.parse(dedupRes.stdout);
  assert.deepEqual(dedupParsed.dedupedLoadedSkills, ['postgres-drizzle-migrations']);
  assert.equal(dedupParsed.results.some((r) => r.folder === 'postgres-drizzle-migrations'), false);
  assert.ok(dedupParsed.results.some((r) => r.folder === 'offline-pwa-sync'));
  assert.ok(dedupParsed.results.some((r) => r.folder === 'playwright-ux-verification'));
  assert.ok(dedupParsed.collectiveCoveragePct >= 75);
  assert.equal(dedupParsed.activationBundle.workPackets.length, 2);

  // 3. Markdown code-fence language decoder + Mermaid C4 AST + read-only phase-lock workPackets
  const fenceRes = f.command(
    'plan',
    '```mermaid\nC4Container\nContainer(api, "Studio API", "NestJS")\n```\n컨테이너 아키텍처 다이어그램 정리',
    '--json',
  );
  const fenceParsed = JSON.parse(fenceRes.stdout);
  assert.equal(fenceParsed.results[0]?.folder, 'c4-architecture');
  assert.deepEqual(fenceParsed.fencedLangsDetected, ['mermaid']);
  assert.ok(fenceParsed.codeSignaturesDetected.includes('ast-mermaid-c4-diagram'));

  const lockPlan = JSON.parse(
    f.command('plan', '코드는 수정하지 말고 현재 변경분 레드팀 적대적 검증만 해줘', '--json').stdout,
  );
  assert.equal(lockPlan.phaseLock, 'readonly-audit');
  assert.equal(lockPlan.activationBundle.workPackets[0]?.readOnlyAudit, true);

  // 4. Chained multi-ticket batch CLI (--q ... --chain) produces disjoint incremental skill assignments
  const chainedRes = f.command(
    'route',
    '--q',
    '수파베이스 드리즐 스키마 설계',
    '--q',
    '거기에 오프라인 PWA 동기화 추가',
    '--q',
    '방금 만든 거 플레이라이트 접근성 검증',
    '--top',
    '1',
    '--chain',
    '--json',
  );
  assert.equal(chainedRes.status, 0, chainedRes.stderr);
  const chainedParsed = JSON.parse(chainedRes.stdout);
  assert.equal(chainedParsed.length, 3);
  const picked = chainedParsed.map((s) => s.results[0]?.folder);
  assert.deepEqual(picked, ['postgres-drizzle-migrations', 'offline-pwa-sync', 'playwright-ux-verification']);
});

test('gates bilingual contrastive retentions, decodes CLI commands, and partitions workPacket files with isolationMode', (t) => {
  const f = fixture(t);
  f.add('postgres-drizzle-migrations', skill('postgres-drizzle-migrations', 'postgresql drizzle schema rls migration sql'));
  f.add('prisma-orm-legacy', skill('prisma-orm-legacy', 'prisma client schema migration'));
  f.add('unslop', skill('unslop', 'unslop vibecoded ui slop declutter spacing'));
  f.add('humanize-korean', skill('humanize-korean', 'humanize korean prose natural translation'));
  f.add('webgpu-wgsl-compute-shaders', skill('webgpu-wgsl-compute-shaders', 'webgpu wgsl compute shader brush pipeline'));
  f.add('offline-pwa-firebase-sync', skill('offline-pwa-firebase-sync', 'offline pwa opfs sqlite sync durability'));
  f.add('playwright-ux-verification', skill('playwright-ux-verification', 'playwright e2e accessibility verification'));
  f.add('adversarial-fresh-verifier', skill('adversarial-fresh-verifier', 'adversarial red_team audit verification'));
  for (let i = 0; i < 8; i++) f.add(`filler-v48-${i}`, skill(`filler-v48-${i}`, 'generic archive ledger'));
  assert.equal(f.indexedCount(f.command('build')), 16);

  // 1. Korean & English contrastive retention ("그대로 두고", "keep untouched") + "사실과 수치는 그대로 두고" non-negated guard
  const koRetain = JSON.parse(
    f.command('plan', 'DB 스키마 마이그레이션은 그대로 두고 바이브코딩 UI 슬롭만 정돈해줘', '--json').stdout,
  );
  assert.equal(koRetain.results[0]?.folder, 'unslop');
  assert.equal(koRetain.results.some((r) => r.folder === 'postgres-drizzle-migrations'), false);
  assert.ok(koRetain.negatedTargets.includes('스키마'));

  const enRetain = JSON.parse(
    f.command('plan', 'keep Prisma schema untouched and optimize WebGPU WGSL compute shader', '--json').stdout,
  );
  assert.equal(enRetain.results[0]?.folder, 'webgpu-wgsl-compute-shaders');
  assert.equal(enRetain.results.some((r) => r.folder === 'prisma-orm-legacy'), false);
  assert.deepEqual(enRetain.negatedTargets, ['prisma', 'schema']);

  const factsGuard = JSON.parse(
    f.command('plan', '사실과 수치는 그대로 두고 한국어 번역투를 자연스럽게 윤문해줘', '--json').stdout,
  );
  assert.equal(factsGuard.results[0]?.folder, 'humanize-korean');
  assert.equal(factsGuard.negatedTargets ?? undefined, undefined);

  // 2. CLI command decoding + glued colloquial Korean suffixes
  const cliOut = JSON.parse(
    f.command('plan', 'npx playwright test --project=chromium 접근성 검증돌려줘', '--json').stdout,
  );
  assert.equal(cliOut.results[0]?.folder, 'playwright-ux-verification');
  assert.deepEqual(cliOut.cliUrlSignalsDetected, ['cli-playwright-test']);

  // 3. Disjoint parallel files -> disjoint-files vs shared file -> cow-worktree vs phaseLock -> readonly-shared
  const disjointPlan = JSON.parse(
    f.command(
      'plan',
      'WebGPU WGSL 컴퓨트 셰이더 구현하고 오프라인 OPFS SQLite 동기화 구현해줘',
      '--files',
      'apps/web/src/gpu/brush.wgsl,apps/web/src/storage/opfs-sync.ts',
      '--top',
      '2',
      '--json',
    ).stdout,
  );
  const pkts = disjointPlan.activationBundle.workPackets;
  assert.equal(pkts.length, 2);
  assert.ok(pkts.every((p) => p.isolationMode === 'disjoint-files'));
  const gpuPkt = pkts.find((p) => p.skill === 'webgpu-wgsl-compute-shaders');
  const opfsPkt = pkts.find((p) => p.skill === 'offline-pwa-firebase-sync');
  assert.deepEqual(gpuPkt?.scopedFiles, ['apps/web/src/gpu/brush.wgsl']);
  assert.deepEqual(opfsPkt?.scopedFiles, ['apps/web/src/storage/opfs-sync.ts']);

  const sharedPlan = JSON.parse(
    f.command(
      'plan',
      'WebGPU WGSL 컴퓨트 셰이더 구현하고 오프라인 OPFS SQLite 동기화 구현해줘',
      '--files',
      'apps/web/src/core/runtime-bridge.ts',
      '--top',
      '2',
      '--json',
    ).stdout,
  );
  assert.ok(sharedPlan.activationBundle.workPackets.every((p) => p.isolationMode === 'cow-worktree'));

  const roPlan = JSON.parse(
    f.command('plan', '코드는 수정하지 말고 apps/api/src/main.ts 에 대해 레드팀 적대적 검증만 해줘', '--json').stdout,
  );
  assert.equal(roPlan.phaseLock, 'readonly-audit');
  assert.equal(roPlan.activationBundle.workPackets[0]?.isolationMode, 'readonly-shared');
});

test('splits markdown checklist polarity and pasted multi-turn transcripts, and assigns mergeGate/role/token budgets', (t) => {
  const f = fixture(t);
  f.add('postgres-drizzle-migrations', skill('postgres-drizzle-migrations', 'postgresql drizzle schema rls migration sql'));
  f.add('prisma-orm-legacy', skill('prisma-orm-legacy', 'prisma client schema migration'));
  f.add('unslop', skill('unslop', 'unslop vibecoded ui slop declutter spacing'));
  f.add('webgpu-impl-performance', skill('webgpu-impl-performance', 'webgpu wgsl shader rendering performance bottleneck'));
  f.add('offline-pwa-firebase-sync', skill('offline-pwa-firebase-sync', 'offline pwa opfs sqlite sync firestore rules'));
  f.add('playwright-ux-verification', skill('playwright-ux-verification', 'playwright e2e accessibility verification'));
  for (let i = 0; i < 8; i++) f.add(`filler-v49-${i}`, skill(`filler-v49-${i}`, 'generic archive ledger'));
  assert.equal(f.indexedCount(f.command('build')), 14);

  // 1. Markdown Checklist Polarity: - [x] completed domains excluded from active Top-K
  const checklist = JSON.parse(
    f.command(
      'plan',
      '- [x] PostgreSQL Drizzle 스키마 마이그레이션 완료\n- [ ] 바이브코딩 UI 슬롭 정돈\n- [ ] 플레이라이트 접근성 검증',
      '--top',
      '2',
      '--json',
    ).stdout,
  );
  assert.equal(checklist.completedTasksDetected?.length, 1);
  assert.equal(checklist.results.some((r) => r.folder === 'postgres-drizzle-migrations'), false);
  assert.ok(checklist.results.some((r) => r.folder === 'unslop'));
  assert.ok(checklist.results.some((r) => r.folder === 'playwright-ux-verification'));

  // 2. All-completed checklist abstains cleanly
  const allDone = JSON.parse(
    f.command('plan', '- [x] PostgreSQL Drizzle 스키마 완료\n- [X] 플레이라이트 접근성 검증 완료', '--json').stdout,
  );
  assert.deepEqual(allDone.results, []);
  assert.equal(allDone.completedTasksDetected?.length, 2);

  // 3. Pasted multi-turn User:/Assistant: transcript auto-splits prior turn & scrubs Assistant noise
  const transcript = JSON.parse(
    f.command(
      'plan',
      'User: 웹툰 WebGPU WGSL 브러시 셰이더 파이프라인 구현\nAssistant: Prisma 예시를 참고해 기본 뼈대를 작성했어요.\nUser: 방금 짠 거 렌더링 병목 최적화해줘',
      '--json',
    ).stdout,
  );
  assert.equal(transcript.transcriptTurnsDetected, 2);
  assert.equal(transcript.sessionCarryoverUsed, true);
  assert.equal(transcript.results[0]?.folder, 'webgpu-impl-performance');
  assert.equal(transcript.results.some((r) => r.folder === 'prisma-orm-legacy'), false);

  // 4. WorkPacket mergeGate, recommendedRole & token budget on shared CoW worktree
  const shared = JSON.parse(
    f.command(
      'plan',
      'WebGPU WGSL 셰이더 최적화와 오프라인 OPFS 동기화 구현',
      '--files',
      'apps/web/src/core/runtime-bridge.ts',
      '--top',
      '2',
      '--json',
    ).stdout,
  );
  assert.ok(shared.activationBundle.totalEstimatedContextTokens >= 360);
  assert.ok(shared.activationBundle.workPackets.every((p) => p.mergeGate === 'three-way-ast-merge'));
  assert.ok(shared.activationBundle.workPackets.every((p) => p.recommendedRole === 'core-implementer'));
});


