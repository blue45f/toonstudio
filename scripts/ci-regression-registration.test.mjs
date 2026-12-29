import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { collectRegressionCandidates, lostRequiredCoverage, planRegressionRegistration, readBuildJobTargets, readDatabaseJobTargets } from "./ci-regression-registration.mjs";
import { resolveRequiredTargets } from "./run-core-vitest.mjs";

const { test } = process.env.VITEST ? await import("vitest") : await import("node:test");
const bg = "apps/web/src/domains/creator/bg3d/";
const route = "apps/web/src/app/routes/";
const hud = "apps/web/src/shared/components/";
const api = "apps/api/src/modules/test/";

test("새 회귀·수정 회귀·수정 소스와 이름이 대응하는 기존 미등록 회귀를 발견한다", () => {
  const files = [
    bg + "studio-stage-companion-placement.ts",
    bg + "studio-stage-companion-placement.test.ts",
    bg + "studio-stage-companion-placement.skinned.test.ts",
    bg + "__tests__/studio-stage-companion-placement.test.ts",
    route + "SurfaceTelemetryDomainCoverage.test.tsx",
    hud + "SurfaceTelemetryAudioHud.test.tsx",
    bg + "unrelated.test.ts",
    "e2e/browser.spec.ts",
  ];
  assert.deepEqual(collectRegressionCandidates([
    files[0], files[4], files[5], bg + "untracked.test.ts", files[7],
    "apps/web/src/../unsafe.test.ts", bg + "deleted.test.ts",
  ], files), [files[1], files[2], files[3], files[4], files[5]].sort());
});

test("실제 글롭·디렉터리·개별 실행 선택자와 별도 레인을 대조해 빠진 테스트만 한 번 등록한다", () => {
  const root = mkdtempSync(join(tmpdir(), "toon-regression-registration-"));
  const a = bg + "studio-stage-companion-placement.test.ts";
  const b = route + "SurfaceTelemetryDomainCoverage.test.tsx";
  const c = hud + "SurfaceTelemetryAudioHud.test.tsx";
  const serial = bg + "expensive.perf.test.ts";
  const db = api + "storage.integration.test.ts";
  const dedicated = api + "new.integration.test.ts";
  const all = [a, b, c, serial, db, dedicated];
  try {
    for (const file of all) {
      mkdirSync(dirname(join(root, file)), { recursive: true });
      writeFileSync(join(root, file), "export {};\n");
    }
    const initial = [route + "SurfaceTelemetry*.test.tsx", hud.slice(0, -1), serial, db].sort();
    const plan = planRegressionRegistration({ candidates: all, targets: initial, cwd: root, serial: [serial], database: [db] });
    assert.deepEqual(plan.missing, [a]);
    assert.deepEqual(plan.dedicated, [dedicated]);
    assert.deepEqual(plan.duplicate, []);
    assert.ok(initial.every(target => plan.targets.includes(target)));
    assert.equal(plan.targets.filter(target => target === a).length, 1);
    const second = planRegressionRegistration({ candidates: all, targets: plan.targets, cwd: root, serial: [serial], database: [db] });
    assert.deepEqual(second.missing, []);
    assert.deepEqual(second.targets, plan.targets);
    assert.deepEqual(resolveRequiredTargets([a], { cwd: root }), [a]);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("교차 샤드 중복은 자동 등록으로 숨기지 않는다", () => {
  const file = bg + "studio-stage-companion-placement.test.ts";
  const plan = planRegressionRegistration({
    candidates: [file], targets: ["apps/web/src", file], serial: [], database: [],
    resolveTargets: selectors => selectors.length ? [file] : [],
  });
  assert.deepEqual(plan.duplicate, [{ file, shards: ["studio-foundation", "studio-3d"] }]);
  assert.deepEqual(plan.missing, []);
});

test("원격 필수 lint와 커밋 훅이 같은 등록기를 각각 검증·쓰기 모드로 실행한다", () => {
  const workflow = readFileSync(new URL("../.github/workflows/ci.yml", import.meta.url), "utf8");
  const hook = readFileSync(new URL("../.husky/pre-commit", import.meta.url), "utf8");
  assert.match(workflow, /ci-regression-registration\.mjs --files-from=/u);
  assert.match(hook, /ci-regression-registration\.mjs --staged --write --stage/u);
  assert.match(workflow, /node --test[^\n]+scripts\/ci-regression-registration\.test\.mjs/u);
});

test("실제 필수 DB 작업의 직접 실행 대상은 일반 정적 등록을 요구하지 않고 미등록 DB는 차단한다", () => {
  const workflow = readFileSync(new URL("../.github/workflows/ci.yml", import.meta.url), "utf8");
  const databaseJob = readDatabaseJobTargets(workflow);
  const existing = ["studio-role-pipeline-migration.integration.test.ts", "studio-work-asset.repository.integration.test.ts", "community-publication-race.integration.test.ts"]
    .map(name => "apps/api/src/modules/creator/" + name);
  const unknown = api + "unknown.integration.test.ts";
  assert.ok(existing.every(file => databaseJob.includes(file)));
  assert.ok(!databaseJob.includes(unknown));
  const result = planRegressionRegistration({ candidates: [...existing, unknown], targets: [], databaseJob, database: [], serial: [], resolveTargets: () => [] });
  assert.deepEqual(result.dedicated, [unknown]);
  assert.deepEqual(result.missing, []);
  const duplicate = planRegressionRegistration({ candidates: [existing[0]], targets: [existing[0]], databaseJob, database: [], serial: [], resolveTargets: values => values });
  assert.deepEqual(duplicate.duplicate, [{ file: existing[0], shards: ["product", "database"] }]);
});

test("실제 필수 build 작업(전체 체크아웃)의 3D 소품 회귀는 sparse 샤드 중복 등록 없이 소유권을 유지한다", () => {
  const workflow = readFileSync(new URL("../.github/workflows/ci.yml", import.meta.url), "utf8");
  const buildJob = readBuildJobTargets(workflow);
  const propPackTargets = [
    "everyday-props-pack.test.ts",
    "mapped-props-pack.test.ts",
    "multi-object-layout.test.ts",
    "object-insert-catalog.test.ts",
    "premium-world.test.ts",
    "refined-props.test.ts",
  ].map(name => "apps/web/src/domains/creator/workspace/" + name);
  assert.ok(propPackTargets.every(file => buildJob.includes(file)));
  const result = planRegressionRegistration({ candidates: propPackTargets, targets: [], databaseJob: [], buildJob, database: [], serial: [], resolveTargets: () => [] });
  assert.deepEqual(result.missing, []);
  assert.deepEqual(result.duplicate, []);
  const duplicate = planRegressionRegistration({ candidates: [propPackTargets[2]], targets: [propPackTargets[2]], databaseJob: [], buildJob, database: [], serial: [], resolveTargets: values => values });
  assert.deepEqual(duplicate.duplicate, [{ file: propPackTargets[2], shards: ["studio-foundation", "build"] }]);
});

test("목록만 변경해 살아 있는 기존 테스트가 사라지면 차단하고 글롭 전환·삭제는 허용한다", () => {
  const root = mkdtempSync(join(tmpdir(), "toon-regression-retention-"));
  const a = bg + "old.test.ts", b = bg + "second.test.ts", deleted = bg + "removed.test.ts";
  try {
    for (const file of [a, b]) {
      mkdirSync(dirname(join(root, file)), { recursive: true });
      writeFileSync(join(root, file), "export {};\n");
    }
    const previous = [a, b, deleted];
    const options = { previous, cwd: root, serial: [], database: [], databaseJob: [] };
    assert.deepEqual(lostRequiredCoverage({ ...options, targets: [b] }), [{ file: a, shards: [] }]);
    assert.deepEqual(lostRequiredCoverage({ ...options, targets: [bg + "*.test.ts"] }), []);
    assert.deepEqual(lostRequiredCoverage({ ...options, targets: [b], serial: [a] }), []);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
