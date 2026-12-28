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

const immediateRetry = { retryDelayMs: 0 };
function managementResponse(state, url) {
  return {
    ok: true, status: 200,
    json: async () => url.endsWith("/deployments")
      ? { result: { deployments: [{ id: state.deploymentId, versions: state.activeVersions.map(
        ({ versionId, percentage }) => ({ version_id: versionId, percentage }),
      ) }] } }
      : { result: { resources: { bindings: [{ name: "RELEASE_SHA", type: "plain_text", text: state.activeReleaseSha }] } } },
  };
}
function useManagementReadFixture(fixture, { postFailures = [], postState = workerState(targetVersion, targetSha) } = {}) {
  let reads = 0;
  const calls = [];
  fixture.runtime.readWorkerState = async (accountId, token, name) => {
    const post = ++reads > 1;
    fixture.events.push({ stage: post ? "new-state" : "old-state" });
    return fetchActiveWorkerState(accountId, token, name, async (url, init) => {
      calls.push({ post, url, method: init?.method ?? "GET" });
      if (post && url.endsWith("/deployments") && postFailures.length) {
        const failure = postFailures.shift();
        if (failure instanceof Error) throw failure;
        return { ok: false, status: failure };
      }
      return managementResponse(post ? postState : workerState(previousVersion, previousSha), url);
    }, immediateRetry);
  };
  return calls;
}

test("배포 후 Worker 상태의 일시 연결 실패는 조회만 다시 시도하고 publish는 한 번만 실행한다", async () => {
  const fixture = runnerFixture();
  try {
    const calls = useManagementReadFixture(fixture, { postFailures: [new TypeError("fetch failed"), 503] });
    await fixture.invoke();
    assert.equal(fixture.events.filter(({ stage }) => stage === "publish").length, 1);
    assert.equal(calls.filter(({ post, url }) => post && url.endsWith("/deployments")).length, 3);
    assert.ok(calls.every(({ method }) => method === "GET"));
    assert.match(readFileSync(fixture.output, "utf8"), new RegExp(`^web_sha=${targetSha}$`, "mu"));
  } finally { fixture.close(); }
});

for (const { label, failures, expectedReads } of [
  { label: "persistent transport", failures: [new TypeError("fetch failed"), new TypeError("fetch failed"), new TypeError("fetch failed")], expectedReads: 3 },
  { label: "authentication", failures: [401], expectedReads: 1 },
]) {
  test(`Worker 상태 ${label} 실패는 한 번만 publish하고 성공 출력을 금지한다`, async () => {
    const fixture = runnerFixture();
    try {
      const calls = useManagementReadFixture(fixture, { postFailures: [...failures] });
      await assert.rejects(() => fixture.invoke());
      fixture.assertNoSuccess();
      assert.equal(calls.filter(({ post, url }) => post && url.endsWith("/deployments")).length, expectedReads);
      assert.equal(fixture.events.filter(({ stage }) => stage === "publish").length, 1);
      assert.ok(!fixture.events.some(({ stage }) => stage === "verify" || stage === "smoke"));
      assert.ok(existsSync(fixture.rollbackPath));
    } finally { fixture.close(); }
  });
}

test("조회 재시도 성공 뒤에도 실제 SHA 불일치·분할 트래픽은 배포 성공으로 간주하지 않는다", async () => {
  for (const postState of [
    workerState(targetVersion, previousSha),
    { ...workerState(targetVersion, targetSha), activeVersions: [{ versionId: targetVersion, percentage: 50 }, { versionId: previousVersion, percentage: 50 }] },
  ]) {
    const fixture = runnerFixture();
    try {
      useManagementReadFixture(fixture, { postFailures: [new TypeError("fetch failed")], postState });
      await assert.rejects(() => fixture.invoke(), /Worker 버전.*100%/u);
      fixture.assertNoSuccess();
      assert.equal(fixture.events.filter(({ stage }) => stage === "publish").length, 1);
      assert.ok(existsSync(join(fixture.rootDir, "artifacts/cloud-deploy/web-worker-state.json")));
    } finally { fixture.close(); }
  }
});

test("Worker 상태 조회는 응답 본문 연결 오류도 재시도하되 잘못된 JSON은 재시도하지 않는다", async () => {
  let attempts = 0;
  const state = await fetchActiveWorkerState("c".repeat(32), "fixture-token", "toonspectrum-web", async (url) => {
    if (url.endsWith("/deployments") && ++attempts === 1) {
      return { ok: true, status: 200, json: async () => { throw new TypeError("response terminated"); } };
    }
    return managementResponse(workerState(targetVersion, targetSha), url);
  }, immediateRetry);
  assert.equal(attempts, 2);
  assert.equal(state.activeReleaseSha, targetSha);

  let malformedReads = 0;
  await assert.rejects(() => fetchActiveWorkerState("c".repeat(32), "fixture-token", "toonspectrum-web", async () => {
    malformedReads += 1;
    return { ok: true, status: 200, json: async () => { throw new SyntaxError("malformed JSON"); } };
  }, immediateRetry), SyntaxError);
  assert.equal(malformedReads, 1);
});

test("전체 Worker 상태 조회 제한 시간이 지나면 멈춘 fetch/body도 중단한다", async () => {
  const signals = [];
  await assert.rejects(() => fetchActiveWorkerState("c".repeat(32), "fixture-token", "toonspectrum-web", async (_url, { signal }) => {
    signals.push(signal);
    return { ok: true, status: 200, json: () => new Promise(() => {}) };
  }, { attemptTimeoutMs: 10, deadlineMs: 35, retryDelayMs: 0 }), /Worker 상태 조회/u);
  assert.ok(signals.length >= 1 && signals.length <= 3);
  assert.ok(signals.every((signal) => signal.aborted));
});

for (const status of [401, 403, 404, 503]) {
  test(`활성 버전 조회 HTTP ${status} 실패를 최신 업로드 설정으로 숨기지 않는다`, async () => {
    const calls = [];
    await assert.rejects(() => fetchActiveWorkerState("c".repeat(32), "fixture-token", "toonspectrum-web", async (url) => {
      calls.push(url);
      if (url.endsWith("/deployments")) return managementResponse(workerState(targetVersion, targetSha), url);
      if (url.includes("/versions/")) return { ok: false, status };
      throw new Error("unexpected settings fallback");
    }, immediateRetry), new RegExp(`HTTP ${status}`, "u"));
    assert.equal(calls.filter((url) => url.includes("/versions/")).length, status === 503 ? 3 : 1);
    assert.ok(calls.every((url) => !url.endsWith("/settings")));
  });
}

test("활성 버전의 SHA가 없거나 버전 ID가 다르면 최신 업로드를 운영 버전으로 쓰지 않는다", async () => {
  const bindings = [{ name: "RELEASE_SHA", type: "plain_text", text: targetSha }];
  for (const result of [{ id: previousVersion, bindings: [] }, { id: targetVersion, bindings }]) {
    const calls = [];
    await assert.rejects(() => fetchActiveWorkerState("c".repeat(32), "fixture-token", "toonspectrum-web", async (url) => {
      calls.push(url);
      if (url.endsWith("/deployments")) return managementResponse(workerState(previousVersion, previousSha), url);
      if (url.endsWith("/settings")) return Response.json({ result: { bindings } });
      return Response.json({ result });
    }, immediateRetry), /활성 Worker 버전/u);
    assert.equal(calls.length, 2);
  }
});

test("배포 직후 연결이 끊겨도 같은 SHA를 다시 실행하면 쓰기 전에 중단한다", async () => {
  const fixture = runnerFixture();
  try {
    const failure = new TypeError("fetch failed", { cause: Object.assign(new Error("private-context"), { code: "ECONNRESET" }) });
    useManagementReadFixture(fixture, { postFailures: [failure, failure, failure] });
    await assert.rejects(() => fixture.invoke(), /배포 이력.*ECONNRESET/u);
    const summary = readFileSync(fixture.summary, "utf8");
    assert.match(summary, /read-published-worker-state/u);
    assert.doesNotMatch(summary, /private-context|fixture_valid_token/u);
    const rollback = readFileSync(fixture.rollbackPath, "utf8");
    await assert.rejects(() => fixture.invoke(), /동일 SHA 중복 배포 차단/u);
    assert.equal(readFileSync(fixture.rollbackPath, "utf8"), rollback);
    assert.deepEqual(fixture.events.map(({ stage }) => stage).filter(stage => ["r2", "secret", "publish"].includes(stage)),
      ["secret", "secret", "r2", "publish"]);
    fixture.assertNoSuccess();
  } finally { fixture.close(); }
});

test("버전 응답의 잘못된 JSON은 본문을 로그에 남기거나 재시도하지 않는다", async () => {
  let reads = 0;
  await assert.rejects(() => fetchActiveWorkerState("c".repeat(32), "fixture-token", "toonspectrum-web", async (url) => {
    reads += 1;
    if (url.endsWith("/deployments")) return managementResponse(workerState(previousVersion, previousSha), url);
    return new Response("private-context");
  }, immediateRetry), (error) => {
    assert.ok(error instanceof SyntaxError);
    assert.match(error.message, /활성 버전.*JSON/u);
    assert.doesNotMatch(error.message, /private-context/u);
    return true;
  });
  assert.equal(reads, 2);
});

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
