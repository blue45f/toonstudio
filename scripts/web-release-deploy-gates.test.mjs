import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { assertWorkerReleaseTransition, fetchActiveWorkerState, runStaticWeb } from "./cloud-deploy-cloudflare.mjs";

const { test } = process.env.VITEST ? await import("vitest") : await import("node:test");
const previousSha = "a".repeat(40);
const targetSha = "b".repeat(40);
const previousVersion = "11111111-1111-4111-8111-111111111111";
const targetVersion = "22222222-2222-4222-8222-222222222222";

function workerState(versionId, sha) {
  return { deploymentId: "fixture-deployment", activeVersionId: versionId, activeReleaseSha: sha,
    activeVersions: [{ versionId, percentage: 100 }] };
}

function runnerFixture({ oldState = workerState(previousVersion, previousSha), newState = workerState(targetVersion, targetSha), failAt } = {}) {
  const rootDir = mkdtempSync(join(tmpdir(), "web-deploy-gates-"));
  mkdirSync(join(rootDir, "dist/.vite"), { recursive: true });
  for (const name of ["index.html", "sw.js", ".assetsignore"]) writeFileSync(join(rootDir, "dist", name), "fixture");
  writeFileSync(join(rootDir, "dist/.vite/build-meta.json"), JSON.stringify({ gitSha: targetSha }));
  const output = join(rootDir, "github-output.txt");
  const summary = join(rootDir, "github-summary.md");
  writeFileSync(output, "");
  writeFileSync(summary, "");
  const events = [];
  let stateReads = 0;
  const read = (filename) => readFileSync(filename, "utf8");
  const rollbackPath = join(rootDir, "artifacts/cloud-deploy/cloudflare-rollback.json");
  const assertNoSuccess = () => {
    assert.doesNotMatch(read(output), /(?:^|\n)web_sha=/u);
    assert.doesNotMatch(read(summary), /운영 배포 및 사후 스모크 완료/u);
  };
  const runtime = {
    rootDir,
    runCommand(bin, args, options) {
      assert.equal(options.cwd, rootDir);
      const stage = args[0] === "scripts/verify-web-release-transition.mjs" ? args[1]
        : args.includes("wrangler") && args.includes("deploy") ? (args.includes("--dry-run") ? "dry-run" : "publish")
          : args.includes("sync:cloudflare-r2-assets") ? "r2"
            : args.includes("secret") ? "secret" : "preflight";
      events.push({ stage, bin, args: [...args], env: options.env });
      assertNoSuccess();
      if (["capture", "secret", "r2", "publish", "verify"].includes(stage)) {
        const rollback = JSON.parse(read(rollbackPath));
        assert.equal(rollback.previousVersionId, oldState.activeVersionId);
        assert.equal(rollback.previousReleaseSha, oldState.activeReleaseSha);
        assert.equal(rollback.targetReleaseSha, targetSha);
      }
      if (stage === failAt) throw new Error(`fixture-${stage}-failure`);
    },
    async readWorkerState() {
      stateReads += 1;
      events.push({ stage: stateReads === 1 ? "old-state" : "new-state" });
      assertNoSuccess();
      return structuredClone(stateReads === 1 ? oldState : newState);
    },
    async verifySmoke(baseUrl) {
      assert.equal(baseUrl, "https://www.toonstudio.cloud");
      events.push({ stage: "smoke" });
      assertNoSuccess();
      if (failAt === "smoke") throw new Error("fixture-smoke-failure");
      return { studioStatus: 200, coop: "same-origin", coep: "credentialless", providersStatus: 200, edgeOriginAuth: "enforced" };
    },
  };
  const env = {
    RELEASE_SHA: targetSha, CLOUDFLARE_ACCOUNT_ID: "c".repeat(32), CLOUDFLARE_API_TOKEN: "fixture_valid_token",
    CORE_ORIGIN_SECRET: "fixture".padEnd(48, "x"), NEIS_API_KEY: "fixture_valid_neis_key",
    GITHUB_OUTPUT: output, GITHUB_STEP_SUMMARY: summary,
  };
  return { rootDir, runtime, env, events, output, summary, rollbackPath, assertNoSuccess,
    invoke(options = {}) { return runStaticWeb({ dryRun: false, syncWorkerSecrets: true, env, ...options }, runtime); },
    close() { rmSync(rootDir, { recursive: true, force: true }); } };
}

test("Worker 상태 조회는 배포 비율을 보존하여 분할 트래픽을 단일 전환으로 숨기지 않는다", async () => {
  const state = await fetchActiveWorkerState("c".repeat(32), "fixture-token", "toonspectrum-web", async (url) => ({
    ok: true,
    json: async () => url.endsWith("/deployments")
      ? { result: { deployments: [{ id: "deployment", versions: [{ version_id: previousVersion, percentage: 40 }, { version_id: targetVersion, percentage: 60 }] }] } }
      : { result: { bindings: [{ type: "plain_text", name: "RELEASE_SHA", text: targetSha }] } },
  }));
  assert.deepEqual(state.activeVersions, [{ versionId: previousVersion, percentage: 40 }, { versionId: targetVersion, percentage: 60 }]);
  assert.throws(() => assertWorkerReleaseTransition(workerState(previousVersion, previousSha), state, targetSha));
});

test("목표 SHA와 서로 다른 이전·신규 단일 100% 버전만 전환 성공이다", () => {
  const previous = workerState(previousVersion, previousSha);
  const current = workerState(targetVersion, targetSha);
  assert.doesNotThrow(() => assertWorkerReleaseTransition(previous, current, targetSha));
  assert.throws(() => assertWorkerReleaseTransition(previous, workerState(previousVersion, targetSha), targetSha));
  assert.throws(() => assertWorkerReleaseTransition(previous, current, "c".repeat(40)));
});

const invalidStates = [
  ["잘못된 버전 ID", (state) => ({ ...state, activeVersionId: "bogus" })],
  ["없는 버전 ID", (state) => ({ ...state, activeVersionId: null })],
  ["짧은 SHA", (state) => ({ ...state, activeReleaseSha: "abc123" })],
  ["없는 SHA", (state) => ({ ...state, activeReleaseSha: null })],
  ["없는 활성 목록", (state) => ({ ...state, activeVersions: undefined })],
  ["빠진 배포 비율", (state) => ({ ...state, activeVersions: [{ versionId: state.activeVersionId }] })],
  ["99% 활성", (state) => ({ ...state, activeVersions: [{ versionId: state.activeVersionId, percentage: 99 }] })],
  ["문자열 100%", (state) => ({ ...state, activeVersions: [{ versionId: state.activeVersionId, percentage: "100" }] })],
  ["버전 목록 불일치", (state) => ({ ...state, activeVersions: [{ versionId: "33333333-3333-4333-8333-333333333333", percentage: 100 }] })],
  ["두 버전 분할", (state) => ({ ...state, activeVersions: [{ versionId: state.activeVersionId, percentage: 50 }, { versionId: "33333333-3333-4333-8333-333333333333", percentage: 50 }] })],
];

for (const [name, invalidate] of invalidStates) {
  test(`${name} 상태는 배포 전 중단하고 배포 후에도 완료로 기록하지 않는다`, async () => {
    const previous = workerState(previousVersion, previousSha);
    const current = workerState(targetVersion, targetSha);
    assert.throws(() => assertWorkerReleaseTransition(invalidate(previous), current, targetSha));
    assert.throws(() => assertWorkerReleaseTransition(previous, invalidate(current), targetSha));
    const before = runnerFixture({ oldState: invalidate(previous) });
    try {
      await assert.rejects(() => before.invoke());
      before.assertNoSuccess();
      assert.ok(!before.events.some(({ stage }) => ["capture", "secret", "r2", "publish", "new-state", "verify", "smoke"].includes(stage)), "불완전한 롤백 상태에서 공개 자산이나 시크릿을 변경하지 않는다");
    } finally { before.close(); }
    const after = runnerFixture({ newState: invalidate(current) });
    try {
      await assert.rejects(() => after.invoke());
      after.assertNoSuccess();
      assert.ok(after.events.some(({ stage }) => stage === "publish"));
      assert.ok(!after.events.some(({ stage }) => stage === "verify" || stage === "smoke"));
      assert.ok(existsSync(after.rollbackPath));
      assert.ok(existsSync(join(after.rootDir, "artifacts/cloud-deploy/web-worker-state.json")));
    } finally { after.close(); }
  });
}

test("이전 운영 캡처 → 시크릿/R2 → Worker 배포 → 새 상태/HTTP 검사 → smoke 순서로 성공한다", async () => {
  const fixture = runnerFixture();
  try {
    await fixture.invoke();
    const stages = fixture.events.map(({ stage }) => stage);
    assert.deepEqual(stages.filter((stage) => stage !== "preflight"), ["old-state", "capture", "secret", "secret", "r2", "publish", "new-state", "verify", "smoke"]);
    const { DEFAULT_WEB_URL } = await import("./verify-production-post-deploy-smoke.mjs");
    const r2 = fixture.events.find(({ stage }) => stage === "r2");
    assert.equal(r2?.env?.TOONSTUDIO_R2_LIVE_EDGE_ORIGIN, DEFAULT_WEB_URL);
    const capture = fixture.events.find(({ stage }) => stage === "capture");
    const verify = fixture.events.find(({ stage }) => stage === "verify");
    const value = (event, flag) => event.args[event.args.indexOf(flag) + 1];
    assert.equal(value(capture, "--previous-sha"), previousSha);
    assert.equal(value(capture, "--sha"), targetSha);
    assert.equal(value(verify, "--sha"), targetSha);
    assert.equal(value(capture, "--snapshot"), value(verify, "--snapshot"));
    assert.notEqual(value(capture, "--report"), value(verify, "--report"));
    assert.match(readFileSync(fixture.output, "utf8"), new RegExp(`^web_sha=${targetSha}$`, "mu"));
    assert.match(readFileSync(fixture.summary, "utf8"), /운영 배포 및 사후 스모크 완료/u);
  } finally { fixture.close(); }
});

for (const stage of ["capture", "publish", "verify", "smoke"]) {
  test(`${stage} 실패는 뒤 단계를 중단하고 성공 출력 없이 롤백 증거를 보존한다`, async () => {
    const fixture = runnerFixture({ failAt: stage });
    try {
      await assert.rejects(() => fixture.invoke(), new RegExp(`fixture-${stage}-failure`, "u"));
      fixture.assertNoSuccess();
      assert.ok(existsSync(fixture.rollbackPath));
      const stages = fixture.events.map((event) => event.stage);
      assert.equal(stages.at(-1), stage);
      if (stage === "capture") assert.ok(!stages.some((value) => ["secret", "r2", "publish"].includes(value)));
      if (stage === "verify") assert.ok(existsSync(join(fixture.rootDir, "artifacts/cloud-deploy/web-worker-state.json")));
    } finally { fixture.close(); }
  });
}

test("dry-run은 시크릿 없이 로컬 계약만 검사하며 운영 조회·캡처·성공 output을 실행하지 않는다", async () => {
  const fixture = runnerFixture();
  try {
    await fixture.invoke({ dryRun: true, env: { RELEASE_SHA: targetSha, GITHUB_OUTPUT: fixture.output, GITHUB_STEP_SUMMARY: fixture.summary } });
    fixture.assertNoSuccess();
    assert.ok(fixture.events.some(({ stage }) => stage === "dry-run"));
    assert.ok(!fixture.events.some(({ stage }) => ["old-state", "new-state", "capture", "verify", "secret", "r2", "publish", "smoke"].includes(stage)));
    assert.equal(existsSync(fixture.rollbackPath), false);
    assert.match(readFileSync(fixture.summary, "utf8"), /deployed: false/u);
  } finally { fixture.close(); }
});

test("이미 배포된 SHA와 퇴역 Worker를 새 전환 검사로 우회하지 않는다", async () => {
  for (const oldState of [workerState(previousVersion, targetSha), workerState("70517470-1111-4111-8111-111111111111", previousSha)]) {
    const fixture = runnerFixture({ oldState });
    try {
      await assert.rejects(() => fixture.invoke());
      fixture.assertNoSuccess();
      assert.ok(!fixture.events.some(({ stage }) => ["capture", "secret", "r2", "publish"].includes(stage)));
    } finally { fixture.close(); }
  }
});
