import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import {
  ProductionTrafficBlockedError,
  assertLocalOnlyRequest,
  auditCloudflareRepoConfig,
  buildLocalEmulatorStackPlan,
  createOfflineGuardedFetch,
  parseJsonc,
  runOfflineGuardSelfTest,
} from "./local-zero-prod-emulator.mjs";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SCRIPT_PATH = path.join(REPO_ROOT, "scripts/local-zero-prod-emulator.mjs");

test("운영 도메인과 Cloudflare 쓰기 API 경로는 Fail-Closed로 차단하고 로컬 루프백만 허용한다", async () => {
  const blockedTargets = [
    ["https://toonstudio.cloud/", "GET"],
    ["https://www.toonstudio.cloud/api/home", "GET"],
    ["https://toonstudio-api.onpod.ai/api/auth/session", "POST"],
    ["https://realtime.toonstudio.cloud/room/test", "GET"],
    ["https://toonstudio-db.db.onpod.ai:5432/", "GET"],
    ["https://api.cloudflare.com/client/v4/accounts/acct/workers/scripts/toonspectrum-web", "PUT"],
    ["https://api.cloudflare.com/client/v4/accounts/acct/r2/buckets", "POST"],
    ["https://api.cloudflare.com/client/v4/zones/zone/rulesets", "PATCH"],
    ["https://example.com/unlisted-external", "GET"],
  ];

  for (const [url, method] of blockedTargets) {
    assert.throws(
      () => assertLocalOnlyRequest(url, method),
      (error) =>
        error instanceof ProductionTrafficBlockedError
        && error.code === "PROD_TRAFFIC_BLOCKED_IN_LOCAL_EMULATOR",
      `운영/외부 URL 차단이 필요합니다: ${method} ${url}`,
    );
  }

  assert.equal(assertLocalOnlyRequest("http://127.0.0.1:8787/api/home", "GET").allowed, true);
  assert.equal(assertLocalOnlyRequest("http://localhost:3000/api/health/live", "GET").allowed, true);

  let delegateCalled = 0;
  const guardedFetch = createOfflineGuardedFetch(async (url) => {
    delegateCalled += 1;
    return { ok: true, url };
  });

  await assert.rejects(
    () => guardedFetch("https://www.toonstudio.cloud/api/ranking"),
    ProductionTrafficBlockedError,
  );
  assert.equal(delegateCalled, 0);

  const localRes = await guardedFetch("http://127.0.0.1:8787/api/ranking");
  assert.equal(localRes.ok, true);
  assert.equal(delegateCalled, 1);
});

test("자가 검증(--check-offline-guard)이 0% 운영 트래픽 계약을 통과한다", () => {
  const selfTest = runOfflineGuardSelfTest();
  assert.equal(selfTest.ok, true);
  assert.equal(selfTest.zeroProductionTrafficGuaranteed, true);
  assert.ok(selfTest.blockedCount >= 7);
  assert.ok(selfTest.allowedLocalCount >= 3);
});

test("JSONC 파서가 URL 리터럴 내 // 를 훼손하지 않고 주석만 제거한다", () => {
  const parsed = parseJsonc(`{
    // 라인 주석
    "url": "https://www.toonstudio.cloud/api",
    /* 블록 주석 */
    "enabled": true
  }`);
  assert.equal(parsed.url, "https://www.toonstudio.cloud/api");
  assert.equal(parsed.enabled, true);
});

test("저장소 실제 Cloudflare 설정 감사(--audit-cloudflare-config)가 쿼터 누수·DO Hibernation·퇴역 CSP를 정확히 보고한다", () => {
  const report = auditCloudflareRepoConfig(REPO_ROOT);

  assert.equal(report.secretsExposed, 0);
  assert.ok(report.runWorkerFirstTotal >= 50);
  assert.ok(report.humanPageQuotaLeaks.count >= 15);
  assert.ok(report.humanPageQuotaLeaks.patterns.includes("/ranking"));
  assert.ok(report.largeAssetQuotaLeaks.count >= 30);
  assert.equal(report.r2ReadUsesCachesDefault, false);
  assert.equal(report.workersDevExposed.staticWorker, true);
  assert.equal(report.workersDevExposed.realtimeWorker, true);
  assert.ok(report.retiredCspDomains.includes("supabase.co"));
  assert.equal(report.durableObjectsHibernation.verified, true);
  assert.equal(report.turnGuardReadiness.requiredHardCutoffGiB, 850);
  assert.equal(report.turnGuardReadiness.freeMonthlyGiB, 1000);
});

test("로컬 풀스택 계획(--plan-local-stack)은 LocalStack·Supabase CLI를 배제하고 PG17·Wrangler/Miniflare·Mock TURN/AI를 제공한다", () => {
  const plan = buildLocalEmulatorStackPlan();
  assert.deepEqual(plan.forbiddenEmulators, ["localstack", "supabase-cli"]);
  assert.equal(plan.zeroProdTrafficGuard, "enabled-fail-closed");

  const combinedCommands = plan.services.map((svc) => svc.command.toLowerCase()).join("\n");
  assert.equal(combinedCommands.includes("localstack"), false);
  assert.equal(combinedCommands.includes("supabase"), false);
  assert.equal(combinedCommands.includes("postgres:17"), true);
  assert.equal(combinedCommands.includes("wrangler dev"), true);
});

test("CLI 실행 시 한국어 리포트와 JSON 요약을 시크릿 누출 없이 출력한다", () => {
  const output = execFileSync(
    process.execPath,
    [SCRIPT_PATH, "--check-offline-guard", "--audit-cloudflare-config", "--plan-local-stack"],
    { encoding: "utf8" },
  );

  assert.match(output, /오프라인 Fail-Closed 차단 검증: 통과/u);
  assert.match(output, /일반 페이지 Worker 쿼터 누수/u);
  assert.match(output, /DO SQLite \+ WebSocket Hibernation 검증: 확인됨/u);
  assert.doesNotMatch(output, /cfat_|op_u_|ONPOD_API_ENV_/u);
});
