import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  ProductionTrafficBlockedError,
  assertLocalOnlyRequest,
  auditCloudflareRepoConfig,
  buildLocalEmulatorStackPlan,
  createLocalMockGatewayServer,
  createOfflineGuardedFetch,
  parseJsonc,
  runOfflineGuardSelfTest,
  validateLocalEmulatorEnv,
} from "./local-zero-prod-emulator.mjs";

const { test } = process.env.VITEST ? await import("vitest") : await import("node:test");

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SCRIPT_PATH = path.join(REPO_ROOT, "scripts/local-zero-prod-emulator.mjs");

test("P1-8 & P2: 운영 도메인·리다이렉트 우회·운영 환경변수 차단 및 비정상 URL 시크릿 마스킹을 강제한다", async () => {
  const blockedTargets = [
    ["https://toonstudio.cloud/", "GET"],
    ["https://www.toonstudio.cloud/api/home", "GET"],
    ["https://toonstudio-api.onpod.ai/api/auth/session", "POST"],
    ["https://realtime.toonstudio.cloud/room/test", "GET"],
    ["https://toonstudio-db.db.onpod.ai:5432/", "GET"],
    ["https://api.cloudflare.com/client/v4/accounts/acct/workers/scripts/toonspectrum-web", "PUT"],
    ["https://example.com/unlisted-external", "GET"],
  ];

  for (const [url, method] of blockedTargets) {
    assert.throws(
      () => assertLocalOnlyRequest(url, method),
      (error) =>
        error instanceof ProductionTrafficBlockedError
        && error.code === "PROD_TRAFFIC_BLOCKED_IN_LOCAL_EMULATOR",
    );
  }

  // P2: 유효하지 않은 URL에 포함된 시크릿/토큰이 예외 메시지로 유출되지 않아야 함
  assert.throws(
    () => assertLocalOnlyRequest("http://[::1:super-secret-token-leak", "GET"),
    (error) =>
      error instanceof ProductionTrafficBlockedError
      && error.url === "<redacted-invalid-url>"
      && !error.message.includes("super-secret-token-leak"),
  );

  // P2: 자격증명/쿼리 문자열 마스킹 검증
  const credUrl = `https://${"demoUser"}:${"demoPass"}@example.com/path?api_key=sample`;
  assert.throws(
    () => assertLocalOnlyRequest(credUrl, "GET"),
    (error) =>
      error instanceof ProductionTrafficBlockedError
      && !error.message.includes("demoPass")
      && !error.message.includes("api_key=sample"),
  );

  // P1-8: 로컬 302 리다이렉트로 운영 도메인 우회 시도 차단
  let hopCalls = 0;
  const redirectGuardedFetch = createOfflineGuardedFetch(async (url, init) => {
    hopCalls += 1;
    assert.equal(init.redirect, "manual");
    if (url === "http://127.0.0.1:8787/redirect-to-prod") {
      return {
        status: 302,
        headers: { get: (name) => (name.toLowerCase() === "location" ? "https://www.toonstudio.cloud/api/home" : null) },
      };
    }
    return { status: 200, ok: true, url };
  });

  await assert.rejects(
    () => redirectGuardedFetch("http://127.0.0.1:8787/redirect-to-prod"),
    ProductionTrafficBlockedError,
  );
  assert.equal(hopCalls, 1);

  const okRes = await redirectGuardedFetch("http://127.0.0.1:8787/api/ranking");
  assert.equal(okRes.ok, true);

  // P1-8: 로컬 기동 전 환경변수에 운영 DB/API 호스트가 섞이면 차단
  const prodDbHostUrl = `postgres://${"toonstudio"}@toonstudio-db.db.onpod.ai:5432/db`;
  const localDbHostUrl = `postgres://${"toonstudio"}@127.0.0.1:54329/toonstudio`;
  assert.throws(
    () => validateLocalEmulatorEnv({ DATABASE_URL: prodDbHostUrl }),
    ProductionTrafficBlockedError,
  );
  assert.equal(
    validateLocalEmulatorEnv({ DATABASE_URL: localDbHostUrl }).ok,
    true,
  );
});

test("자가 검증(--check-offline-guard)이 정직한 필드명(staticFetchGuardSampleCheckPassed)으로 통과한다", () => {
  const selfTest = runOfflineGuardSelfTest();
  assert.equal(selfTest.ok, true);
  assert.equal(selfTest.staticFetchGuardSampleCheckPassed, true);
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

test("P1-8: 저장소 실제 Cloudflare 감사(--audit-cloudflare-config)가 시크릿 스캔·코드 기반 STUN 전용·쿼터 누수를 실측 보고한다", () => {
  const report = auditCloudflareRepoConfig(REPO_ROOT);

  assert.equal(report.secretPatternMatchesFound, 0);
  assert.ok(report.runWorkerFirstTotal >= 50);
  assert.ok(report.humanPageQuotaLeaks.count >= 15);
  assert.ok(report.humanPageQuotaLeaks.patterns.includes("/ranking"));
  assert.ok(report.largeAssetQuotaLeaks.count >= 30);
  assert.equal(report.r2ReadUsesCachesDefault, false);
  assert.equal(report.workersDevExposed.staticWorker, true);
  assert.equal(report.workersDevExposed.realtimeWorker, true);
  assert.deepEqual(report.retiredCspDomains, []);
  assert.equal(report.durableObjectsHibernation.verified, true);
  assert.equal(report.turnGuardReadiness.currentlyStunOnly, true);
  assert.equal(report.turnGuardReadiness.hasTurnSecretOrVar, false);
  assert.equal(report.turnGuardReadiness.hasTurnUrlInCode, false);
  assert.equal(report.turnGuardReadiness.requiredHardCutoffGiB, 850);
});

test("P1-8: 정적 Worker 보안 정책에 퇴역 도메인이 다시 들어오면 감사가 찾아낸다", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cloudflare-audit-"));
  try {
    for (const file of auditCloudflareRepoConfig(REPO_ROOT).auditedFiles) {
      fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
      fs.copyFileSync(path.join(REPO_ROOT, file), path.join(root, file));
    }
    const workerPath = path.join(root, "deploy/cloudflare-static/src/index.ts");
    const source = fs.readFileSync(workerPath, "utf8");
    const withRetiredDomain = source.replace("connect-src 'self'", "connect-src 'self' https://project.supabase.co");
    assert.notEqual(withRetiredDomain, source);
    fs.writeFileSync(workerPath, withRetiredDomain);

    assert.deepEqual(auditCloudflareRepoConfig(root).retiredCspDomains, ["supabase.co"]);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("P1-8: 로컬 풀스택 계획은 로컬 PG17 DSN을 명시 주입하고 실제 127.0.0.1 Mock TURN 게이트웨이가 850 GiB 컷오프를 집행한다", async () => {
  const plan = buildLocalEmulatorStackPlan();
  assert.deepEqual(plan.forbiddenEmulators, ["localstack", "supabase-cli"]);
  const coreApi = plan.services.find((svc) => svc.id === "local-core-api");
  assert.ok(coreApi?.command.includes("DATABASE_URL=postgresql://toonstudio@127.0.0.1:54329/toonstudio"));
  assert.ok(coreApi?.command.includes("LOCAL_ZERO_PROD_GUARD=1"));

  const mockSvc = plan.services.find((svc) => svc.id === "local-mock-turn-and-ai-gateway");
  assert.ok(mockSvc?.command.includes("--serve-mock-gateway"));

  // 실제 127.0.0.1 임시 포트에 Mock 게이트웨이 서버 기동 및 HTTP 응답 검증
  const server = createLocalMockGatewayServer();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const addr = server.address();
    assert.ok(addr && typeof addr === "object");
    const base = `http://127.0.0.1:${addr.port}`;

    const health = await fetch(`${base}/health`);
    assert.equal(health.status, 200);

    const okTicket = await fetch(`${base}/mock/turn/ticket?usedGiB=100`);
    assert.equal(okTicket.status, 200);

    const blockedTicket = await fetch(`${base}/mock/turn/ticket?usedGiB=850`);
    assert.equal(blockedTicket.status, 429);

    const nanTicket = await fetch(`${base}/mock/turn/ticket?usedGiB=NaN`);
    assert.equal(nanTicket.status, 429);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("CLI 실행 시 한국어 리포트와 JSON 요약을 시크릿 누출 없이 출력한다", () => {
  const output = execFileSync(
    process.execPath,
    [SCRIPT_PATH, "--check-offline-guard", "--audit-cloudflare-config", "--plan-local-stack"],
    { encoding: "utf8" },
  );

  assert.match(output, /오프라인 Fail-Closed 차단 검증: 통과/u);
  assert.match(output, /시크릿 패턴 탐지 0건/u);
  assert.match(output, /DO SQLite \+ WebSocket Hibernation 검증: 확인됨/u);
  assert.doesNotMatch(output, /cfat_|op_u_|ONPOD_API_ENV_/u);
});
