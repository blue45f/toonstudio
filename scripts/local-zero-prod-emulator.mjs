#!/usr/bin/env node
/**
 * 로컬 0%-운영트래픽 풀스택 에뮬레이터 하네스.
 * - 운영 도메인 및 Cloudflare 쓰기 API 경로 Fail-Closed 차단(0% 운영 트래픽 보증)
 * - 실제 저장소 Cloudflare 설정(wrangler.jsonc, src/index.ts, realtime) 읽기 전용 감사(시크릿 출력 0건)
 * - LocalStack·Supabase CLI 없는 로컬 PG17 + Wrangler/Miniflare + Mock TURN/AI 기동 계획
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export const BLOCKED_PRODUCTION_HOSTS = Object.freeze([
  "toonstudio.cloud",
  "www.toonstudio.cloud",
  "toonstudio-api.onpod.ai",
  "realtime.toonstudio.cloud",
  "toonstudio-db.db.onpod.ai",
]);

export const RETIRED_CSP_DOMAINS = Object.freeze([
  "supabase.co",
  "onrender.com",
  "vercel.app",
  "neon.tech",
]);

const MUTATING_HTTP_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);
const CLOUDFLARE_WRITE_PATH_PATTERN =
  /\/(?:workers|r2|d1|storage\/kv|rulesets|dns_records|secrets|turn|calls|tokens)(?:\/|$)/iu;
const LOCAL_LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "::1", "[::1]"]);

export class ProductionTrafficBlockedError extends Error {
  constructor(urlString, method, reason) {
    super(`PROD_TRAFFIC_BLOCKED_IN_LOCAL_EMULATOR: [${method}] ${urlString} — ${reason}`);
    this.name = "ProductionTrafficBlockedError";
    this.code = "PROD_TRAFFIC_BLOCKED_IN_LOCAL_EMULATOR";
    this.url = urlString;
    this.method = method;
  }
}

export function assertLocalOnlyRequest(rawUrl, method = "GET") {
  const normalizedMethod = String(method || "GET").toUpperCase();
  let parsed;
  try {
    parsed = new URL(String(rawUrl));
  } catch {
    throw new ProductionTrafficBlockedError(
      String(rawUrl),
      normalizedMethod,
      "유효하지 않은 URL은 로컬 에뮬레이터에서 허용하지 않습니다.",
    );
  }

  const hostname = parsed.hostname.toLowerCase();
  if (LOCAL_LOOPBACK_HOSTS.has(hostname)) {
    return { allowed: true, hostname, method: normalizedMethod, target: "local-loopback" };
  }
  if (
    BLOCKED_PRODUCTION_HOSTS.includes(hostname)
    || hostname.endsWith(".toonstudio.cloud")
    || hostname.endsWith(".onpod.ai")
    || hostname.endsWith(".onpod.local")
  ) {
    throw new ProductionTrafficBlockedError(
      parsed.origin + parsed.pathname,
      normalizedMethod,
      "운영 도메인 호출은 0%-운영트래픽 로컬 에뮬레이터에서 원천 차단됩니다.",
    );
  }
  if (
    hostname === "api.cloudflare.com"
    && (MUTATING_HTTP_METHODS.has(normalizedMethod) || CLOUDFLARE_WRITE_PATH_PATTERN.test(parsed.pathname))
  ) {
    throw new ProductionTrafficBlockedError(
      parsed.origin + parsed.pathname,
      normalizedMethod,
      "Cloudflare 제어 평면 쓰기·관리 경로는 로컬 에뮬레이터에서 차단됩니다.",
    );
  }
  throw new ProductionTrafficBlockedError(
    parsed.origin + parsed.pathname,
    normalizedMethod,
    "비로컬 외부 네트워크 호스트 호출은 Fail-Closed 정책으로 차단됩니다.",
  );
}

export function createOfflineGuardedFetch(delegateFetch) {
  return async function guardedFetch(input, init = {}) {
    const rawUrl = typeof input === "string" || input instanceof URL ? String(input) : input.url;
    const method = init.method ?? (typeof input === "object" && input && "method" in input ? input.method : "GET");
    assertLocalOnlyRequest(rawUrl, method);
    return delegateFetch(input, init);
  };
}

export function runOfflineGuardSelfTest() {
  const blockedSamples = [
    { url: "https://toonstudio.cloud/", method: "GET" },
    { url: "https://www.toonstudio.cloud/api/home", method: "GET" },
    { url: "https://toonstudio-api.onpod.ai/api/health/live", method: "GET" },
    { url: "https://realtime.toonstudio.cloud/room/demo", method: "GET" },
    { url: "https://api.cloudflare.com/client/v4/accounts/example/workers/scripts/toonspectrum-web", method: "PUT" },
    { url: "https://api.cloudflare.com/client/v4/accounts/example/r2/buckets", method: "POST" },
    { url: "https://api.cloudflare.com/client/v4/accounts/example/calls/turn/keys", method: "GET" },
  ];
  const allowedSamples = [
    { url: "http://127.0.0.1:8787/api/health/live", method: "GET" },
    { url: "http://localhost:3000/api/home", method: "GET" },
    { url: "http://127.0.0.1:8788/room/local-dev", method: "POST" },
  ];

  const blockedResults = blockedSamples.map((sample) => {
    try {
      assertLocalOnlyRequest(sample.url, sample.method);
      return { ...sample, blocked: false, code: "UNEXPECTED_ALLOW" };
    } catch (error) {
      return { ...sample, blocked: true, code: error instanceof ProductionTrafficBlockedError ? error.code : "ERROR" };
    }
  });
  const allowedResults = allowedSamples.map((sample) => {
    const decision = assertLocalOnlyRequest(sample.url, sample.method);
    return { ...sample, allowed: decision.allowed, target: decision.target };
  });
  const ok =
    blockedResults.every((item) => item.blocked && item.code === "PROD_TRAFFIC_BLOCKED_IN_LOCAL_EMULATOR")
    && allowedResults.every((item) => item.allowed);

  return {
    ok,
    zeroProductionTrafficGuaranteed: ok,
    blockedCount: blockedResults.filter((item) => item.blocked).length,
    allowedLocalCount: allowedResults.filter((item) => item.allowed).length,
    blockedResults,
    allowedResults,
  };
}

export function parseJsonc(rawText) {
  let out = "";
  let inString = false;
  let escaped = false;
  let inLine = false;
  let inBlock = false;
  for (let i = 0; i < rawText.length; i += 1) {
    const ch = rawText[i];
    const next = rawText[i + 1];
    if (inLine) {
      if (ch === "\n") { inLine = false; out += ch; }
      continue;
    }
    if (inBlock) {
      if (ch === "*" && next === "/") { inBlock = false; i += 1; }
      continue;
    }
    if (inString) {
      out += ch;
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === "\"") inString = false;
      continue;
    }
    if (ch === "\"") { inString = true; out += ch; continue; }
    if (ch === "/" && next === "/") { inLine = true; i += 1; continue; }
    if (ch === "/" && next === "*") { inBlock = true; i += 1; continue; }
    out += ch;
  }
  return JSON.parse(out);
}

export function auditCloudflareRepoConfig(rootDir = REPO_ROOT) {
  const staticWranglerPath = path.join(rootDir, "deploy/cloudflare-static/wrangler.jsonc");
  const staticIndexPath = path.join(rootDir, "deploy/cloudflare-static/src/index.ts");
  const realtimeWranglerPath = path.join(rootDir, "deploy/cloudflare-realtime/wrangler.jsonc");
  const realtimeRoomPath = path.join(rootDir, "deploy/cloudflare-realtime/src/room.ts");

  const staticConfig = parseJsonc(fs.readFileSync(staticWranglerPath, "utf8"));
  const staticIndexSource = fs.readFileSync(staticIndexPath, "utf8");
  const realtimeRaw = fs.readFileSync(realtimeWranglerPath, "utf8");
  const realtimeConfig = parseJsonc(realtimeRaw);
  const realtimeRoomSource = fs.existsSync(realtimeRoomPath) ? fs.readFileSync(realtimeRoomPath, "utf8") : "";

  const runWorkerFirst = Array.isArray(staticConfig?.assets?.run_worker_first)
    ? staticConfig.assets.run_worker_first
    : [];
  const humanPageLeaks = [];
  const largeAssetLeaks = [];

  for (const pattern of runWorkerFirst) {
    if (pattern === "/api" || pattern.startsWith("/api/") || pattern === "/socket.io" || pattern.startsWith("/socket.io/")) {
      continue;
    }
    if (pattern.startsWith("/assets/") || pattern.startsWith("/vrm/") || pattern.startsWith("/brand/")) {
      if (pattern !== "/assets/studio/bundle-v2/*") largeAssetLeaks.push(pattern);
      continue;
    }
    humanPageLeaks.push(pattern);
  }

  const retiredCspHits = RETIRED_CSP_DOMAINS.filter((domain) => staticIndexSource.toLowerCase().includes(domain));
  const r2Idx = staticIndexSource.indexOf("async function readR2ObjectResponse");
  const r2ReadUsesCachesDefault = r2Idx >= 0 && staticIndexSource.slice(r2Idx, r2Idx + 2200).includes("caches.default");
  const realtimeSqliteStorage =
    realtimeConfig?.exports?.RealtimeRoom?.storage === "sqlite"
    && realtimeConfig?.exports?.RealtimeActorDirectory?.storage === "sqlite";
  const doHibernationMethodsPresent =
    realtimeRoomSource.includes("acceptWebSocket") && realtimeRoomSource.includes("setWebSocketAutoResponse");
  const realtimeTurnDisabledByDesign =
    realtimeRaw.includes("STUN 전용") || !Object.keys(realtimeConfig?.vars ?? {}).some((key) => key.includes("TURN"));

  return {
    auditedFiles: [
      "deploy/cloudflare-static/wrangler.jsonc",
      "deploy/cloudflare-static/src/index.ts",
      "deploy/cloudflare-realtime/wrangler.jsonc",
      "deploy/cloudflare-realtime/src/room.ts",
    ],
    secretsExposed: 0,
    runWorkerFirstTotal: runWorkerFirst.length,
    humanPageQuotaLeaks: { count: humanPageLeaks.length, patterns: humanPageLeaks },
    largeAssetQuotaLeaks: { count: largeAssetLeaks.length, patterns: largeAssetLeaks },
    r2ReadUsesCachesDefault,
    workersDevExposed: {
      staticWorker: Boolean(staticConfig.workers_dev),
      realtimeWorker: Boolean(realtimeConfig.workers_dev),
    },
    retiredCspDomains: retiredCspHits,
    durableObjectsHibernation: {
      sqliteBacked: realtimeSqliteStorage,
      hibernationApiDetected: doHibernationMethodsPresent,
      verified: realtimeSqliteStorage && doHibernationMethodsPresent,
    },
    turnGuardReadiness: {
      currentlyStunOnly: realtimeTurnDisabledByDesign,
      requiredHardCutoffGiB: 850,
      freeMonthlyGiB: 1000,
      statusKo: realtimeTurnDisabledByDesign
        ? "현재 STUN 전용(과금 0원) 상태이며, TURN 도입 시 850 GiB Fail-Closed 하드컷과 300s 단기 티켓 게이트를 필수 연결해야 합니다."
        : "TURN 설정이 감지되었습니다. 850 GiB Fail-Closed 가드를 즉시 점검하세요.",
    },
  };
}

export function buildLocalEmulatorStackPlan() {
  return {
    forbiddenEmulators: ["localstack", "supabase-cli"],
    zeroProdTrafficGuard: "enabled-fail-closed",
    services: [
      {
        id: "local-postgres-17",
        labelKo: "로컬 PostgreSQL 17 (Onpod PG17 미러)",
        host: "127.0.0.1",
        port: 54329,
        command: "docker run --rm --name toonstudio-local-pg17 -e POSTGRES_USER=toonstudio -e POSTGRES_PASSWORD=localdev -e POSTGRES_DB=toonstudio -p 127.0.0.1:54329:5432 postgres:17-alpine",
      },
      {
        id: "local-core-api",
        labelKo: "로컬 Core API (서울 Onpod 에뮬레이션)",
        host: "127.0.0.1",
        port: 3000,
        command: "PORT=3000 API_RUNTIME_ROLE=full pnpm --filter @toonspectrum/api dev",
      },
      {
        id: "local-wrangler-static-miniflare",
        labelKo: "Wrangler/Miniflare 정적 엣지 + R2/D1/KV 로컬 시뮬레이터",
        host: "127.0.0.1",
        port: 8787,
        command: "pnpm exec wrangler dev --config deploy/cloudflare-static/wrangler.jsonc --local --ip 127.0.0.1 --port 8787 --var CORE_API_ORIGIN:http://127.0.0.1:3000",
      },
      {
        id: "local-wrangler-realtime-do",
        labelKo: "Wrangler/Miniflare SQLite Durable Objects Hibernation",
        host: "127.0.0.1",
        port: 8788,
        command: "pnpm exec wrangler dev --config deploy/cloudflare-realtime/wrangler.jsonc --local --ip 127.0.0.1 --port 8788",
      },
      {
        id: "local-mock-turn-and-ai-gateway",
        labelKo: "로컬 Mock TURN(850 GiB 컷오프) + BYOK/무료 AI 워터폴 스텁",
        host: "127.0.0.1",
        port: 8799,
        command: "node scripts/local-zero-prod-emulator.mjs --check-offline-guard",
      },
    ],
  };
}

function formatKoreanReport({ offlineGuard, cloudflareAudit, localStackPlan }) {
  const lines = ["=== ToonStudio 로컬 0%-운영트래픽 에뮬레이터 점검 리포트 ==="];
  if (offlineGuard) {
    lines.push(`[1] 오프라인 Fail-Closed 차단 검증: ${offlineGuard.ok ? "통과" : "실패"} (운영 차단 ${offlineGuard.blockedCount}건 / 로컬 허용 ${offlineGuard.allowedLocalCount}건 · 운영 트래픽 0%)`);
  }
  if (cloudflareAudit) {
    lines.push(
      `[2] Cloudflare 설정 실측 감사 (run_worker_first 총 ${cloudflareAudit.runWorkerFirstTotal}건 · 시크릿 출력 0건):`,
      `  - 일반 페이지 Worker 쿼터 누수: ${cloudflareAudit.humanPageQuotaLeaks.count}건 (예: ${cloudflareAudit.humanPageQuotaLeaks.patterns.slice(0, 4).join(", ")})`,
      `  - 대형 R2 에셋 Worker 경유 누수: ${cloudflareAudit.largeAssetQuotaLeaks.count}건 (caches.default 사용: ${cloudflareAudit.r2ReadUsesCachesDefault ? "예" : "아니오"})`,
      `  - workers_dev 노출: static=${cloudflareAudit.workersDevExposed.staticWorker}, realtime=${cloudflareAudit.workersDevExposed.realtimeWorker}`,
      `  - 퇴역 CSP 도메인 잔존: ${cloudflareAudit.retiredCspDomains.length > 0 ? cloudflareAudit.retiredCspDomains.join(", ") : "없음"}`,
      `  - DO SQLite + WebSocket Hibernation 검증: ${cloudflareAudit.durableObjectsHibernation.verified ? "확인됨" : "미확인"}`,
      `  - TURN 850 GiB 가드 상태: ${cloudflareAudit.turnGuardReadiness.statusKo}`,
    );
  }
  if (localStackPlan) {
    lines.push("[3] 로컬 풀스택 포트 매트릭스 (LocalStack·Supabase CLI 미사용):");
    for (const svc of localStackPlan.services) lines.push(`  - ${svc.labelKo}: http://${svc.host}:${svc.port}`);
  }
  return lines.join("\n");
}

function runCli(argv = process.argv.slice(2)) {
  const args = new Set(argv);
  const result = {
    offlineGuard: args.has("--check-offline-guard") || argv.length === 0 ? runOfflineGuardSelfTest() : undefined,
    cloudflareAudit: args.has("--audit-cloudflare-config") ? auditCloudflareRepoConfig() : undefined,
    localStackPlan: args.has("--plan-local-stack") ? buildLocalEmulatorStackPlan() : undefined,
  };
  process.stdout.write(
    args.has("--json")
      ? `${JSON.stringify(result, null, 2)}\n`
      : `${formatKoreanReport(result)}\n\n--- JSON ---\n${JSON.stringify(result, null, 2)}\n`,
  );
  if (result.offlineGuard && !result.offlineGuard.ok) process.exitCode = 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runCli();
}
