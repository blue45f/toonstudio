#!/usr/bin/env node
/**
 * 로컬 0%-운영트래픽 풀스택 에뮬레이터 하네스 (P1-8 & P2 하드닝 버전).
 * - 루프백 전용 Fail-Closed 차단 + 리다이렉트 모든 홉 재검증 + 오류 URL 마스킹
 * - 로컬 환경변수 운영 호스트 유출 검증 + LocalStack/Supabase CLI 없는 로컬 스택 계획
 * - 실제 127.0.0.1:8799 Mock TURN/AI HTTP 리스너(`--serve-mock-gateway`) 지원
 * - 실제 저장소 Cloudflare 설정·코드·시크릿 패턴 실측 감사(주석 의존 제거)
 */
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export const BLOCKED_PRODUCTION_HOSTS = Object.freeze([
  "toonstudio.cloud", "www.toonstudio.cloud", "toonstudio-api.onpod.ai",
  "realtime.toonstudio.cloud", "toonstudio-db.db.onpod.ai", "api.cloudflare.com",
]);

export const RETIRED_CSP_DOMAINS = Object.freeze(["supabase.co", "onrender.com", "vercel.app", "neon.tech"]);

const LOCAL_LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "::1", "[::1]"]);
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const MAX_REDIRECT_HOPS = 5;
const SECRET_LEAK_PATTERNS = [
  /\bcfat_[A-Za-z0-9_-]{32,}\b/u,
  /\bop_[uk]_[A-Za-z0-9_-]{20,}\b/u,
  /\b(?:sk|rk)_(?:live|test)_[0-9A-Za-z]{20,}\b/u,
  /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/u,
];

export class ProductionTrafficBlockedError extends Error {
  constructor(redactedTarget, method, reason) {
    super(`PROD_TRAFFIC_BLOCKED_IN_LOCAL_EMULATOR: [${method}] ${redactedTarget} — ${reason}`);
    this.name = "ProductionTrafficBlockedError";
    this.code = "PROD_TRAFFIC_BLOCKED_IN_LOCAL_EMULATOR";
    this.url = redactedTarget;
    this.method = method;
  }
}

/** 루프백만 허용하는 Fail-Closed 검사. 유효하지 않은 URL이나 자격증명/쿼리는 즉시 마스킹한다(P2). */
export function assertLocalOnlyRequest(rawUrl, method = "GET") {
  const normalizedMethod = String(method || "GET").toUpperCase();
  let parsed;
  try {
    parsed = new URL(String(rawUrl));
  } catch {
    throw new ProductionTrafficBlockedError(
      "<redacted-invalid-url>",
      normalizedMethod,
      "유효하지 않은 URL은 로컬 에뮬레이터에서 허용하지 않습니다.",
    );
  }
  const hostname = parsed.hostname.toLowerCase();
  if (LOCAL_LOOPBACK_HOSTS.has(hostname) && (parsed.protocol === "http:" || parsed.protocol === "https:")) {
    return { allowed: true, hostname, method: normalizedMethod, target: "local-loopback" };
  }
  const sanitizedTarget = `${parsed.protocol}//${parsed.host}${parsed.pathname}`;
  throw new ProductionTrafficBlockedError(
    sanitizedTarget,
    normalizedMethod,
    "비로컬·운영 호스트 호출은 0%-운영트래픽 로컬 에뮬레이터에서 Fail-Closed 차단됩니다.",
  );
}

/** P1-8: redirect: "manual" 강제 및 모든 리다이렉트 홉 재검증(로컬 302 -> 운영 도메인 우회 차단). */
export function createOfflineGuardedFetch(delegateFetch, maxRedirects = MAX_REDIRECT_HOPS) {
  return async function guardedFetch(input, init = {}) {
    let currentUrl = typeof input === "string" || input instanceof URL ? String(input) : input.url;
    let currentMethod = String(
      init.method ?? (typeof input === "object" && input && "method" in input ? input.method : "GET"),
    ).toUpperCase();

    for (let hop = 0; hop <= maxRedirects; hop += 1) {
      assertLocalOnlyRequest(currentUrl, currentMethod);
      const response = await delegateFetch(currentUrl, { ...init, method: currentMethod, redirect: "manual" });
      if (!response || !REDIRECT_STATUSES.has(response.status)) return response;
      const location = typeof response.headers?.get === "function" ? response.headers.get("location") : null;
      if (!location) return response;
      if (hop === maxRedirects) {
        throw new ProductionTrafficBlockedError(
          "<redacted-redirect-loop>",
          currentMethod,
          `허용 리다이렉트 홉(${maxRedirects})을 초과했습니다.`,
        );
      }
      currentUrl = new URL(location, currentUrl).toString();
      if (response.status === 303) currentMethod = "GET";
    }
    throw new ProductionTrafficBlockedError("<redacted>", currentMethod, "리다이렉트 검사에 실패했습니다.");
  };
}

/** P1-8: 로컬 프로세스 기동 전 환경변수에 운영 호스트가 섞여 있으면 즉시 기동을 거부한다. */
export function validateLocalEmulatorEnv(env = process.env) {
  const violations = [];
  for (const [key, rawValue] of Object.entries(env)) {
    if (typeof rawValue !== "string" || !rawValue.trim()) continue;
    const lower = rawValue.toLowerCase();
    const hit = BLOCKED_PRODUCTION_HOSTS.some((host) => lower.includes(host))
      || lower.includes(".toonstudio.cloud")
      || lower.includes(".onpod.ai")
      || lower.includes(".onpod.local");
    if (hit) violations.push({ envVar: key, reason: "운영 호스트 패턴 감지" });
  }
  if (violations.length > 0) {
    throw new ProductionTrafficBlockedError(
      `env:${violations.map((v) => v.envVar).join(",")}`,
      "ENV",
      "로컬 에뮬레이터 환경변수에 운영 호스트가 포함되어 있습니다.",
    );
  }
  return { ok: true, checkedCount: Object.keys(env).length };
}

export function runOfflineGuardSelfTest() {
  const blockedSamples = [
    { url: "https://toonstudio.cloud/", method: "GET" },
    { url: "https://www.toonstudio.cloud/api/home", method: "GET" },
    { url: "https://toonstudio-api.onpod.ai/api/health/live", method: "GET" },
    { url: "https://realtime.toonstudio.cloud/room/demo", method: "GET" },
    { url: "https://api.cloudflare.com/client/v4/accounts/example/workers/scripts/toonspectrum-web", method: "PUT" },
    { url: "https://api.cloudflare.com/client/v4/accounts/example/r2/buckets", method: "POST" },
    { url: `https://${"sampleUser"}:${"samplePass"}@example.com/?token=sample`, method: "GET" },
  ];
  const allowedSamples = [
    { url: "http://127.0.0.1:8787/api/health/live", method: "GET" },
    { url: "http://localhost:3000/api/home", method: "GET" },
    { url: "http://127.0.0.1:8788/room/local-dev", method: "POST" },
  ];

  const blockedResults = blockedSamples.map((sample) => {
    try {
      assertLocalOnlyRequest(sample.url, sample.method);
      return { url: "<allowed>", method: sample.method, blocked: false, code: "UNEXPECTED_ALLOW" };
    } catch (error) {
      return {
        url: error instanceof ProductionTrafficBlockedError ? error.url : "<redacted>",
        method: sample.method,
        blocked: true,
        code: error instanceof ProductionTrafficBlockedError ? error.code : "ERROR",
      };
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
    staticFetchGuardSampleCheckPassed: ok,
    scopeNoteKo:
      "assertLocalOnlyRequest·createOfflineGuardedFetch는 래핑된 fetch와 리다이렉트 홉을 Fail-Closed 차단하며, validateLocalEmulatorEnv가 로컬 환경변수 유출을 막습니다. 프로세스 외부 원시 소켓(pg 등)은 OS/컨테이너 네트워크 격리와 함께 사용하세요.",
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
    if (inLine) { if (ch === "\n") { inLine = false; out += ch; } continue; }
    if (inBlock) { if (ch === "*" && next === "/") { inBlock = false; i += 1; } continue; }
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

/** P1-8: 주석이 아닌 실제 설정(secrets/vars)과 소스 코드에서 TURN 구성 및 시크릿 누출을 실측 감사한다. */
export function auditCloudflareRepoConfig(rootDir = REPO_ROOT) {
  const staticWranglerPath = path.join(rootDir, "deploy/cloudflare-static/wrangler.jsonc");
  const staticIndexPath = path.join(rootDir, "deploy/cloudflare-static/src/index.ts");
  const realtimeWranglerPath = path.join(rootDir, "deploy/cloudflare-realtime/wrangler.jsonc");
  const realtimeSrcDir = path.join(rootDir, "deploy/cloudflare-realtime/src");
  const realtimeRoomPath = path.join(realtimeSrcDir, "room.ts");

  const staticRaw = fs.readFileSync(staticWranglerPath, "utf8");
  const staticIndexSource = fs.readFileSync(staticIndexPath, "utf8");
  const realtimeRaw = fs.readFileSync(realtimeWranglerPath, "utf8");
  const realtimeRoomSource = fs.existsSync(realtimeRoomPath) ? fs.readFileSync(realtimeRoomPath, "utf8") : "";
  const staticConfig = parseJsonc(staticRaw);
  const realtimeConfig = parseJsonc(realtimeRaw);

  let secretPatternMatchesFound = 0;
  for (const content of [staticRaw, staticIndexSource, realtimeRaw, realtimeRoomSource]) {
    for (const pattern of SECRET_LEAK_PATTERNS) {
      if (pattern.test(content)) secretPatternMatchesFound += 1;
    }
  }

  const runWorkerFirst = Array.isArray(staticConfig?.assets?.run_worker_first) ? staticConfig.assets.run_worker_first : [];
  const humanPageLeaks = [];
  const largeAssetLeaks = [];
  for (const pattern of runWorkerFirst) {
    if (pattern === "/api" || pattern.startsWith("/api/") || pattern === "/socket.io" || pattern.startsWith("/socket.io/")) continue;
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

  const requiredSecrets = Array.isArray(realtimeConfig?.secrets?.required) ? realtimeConfig.secrets.required : [];
  const varKeys = Object.keys(realtimeConfig?.vars ?? {});
  const hasTurnSecretOrVar = [...requiredSecrets, ...varKeys].some((key) => /\bTURN\b|_TURN_|TURN_/iu.test(key));
  const realtimeCodeFiles = fs.existsSync(realtimeSrcDir)
    ? fs.readdirSync(realtimeSrcDir).filter((name) => name.endsWith(".ts") && !name.endsWith(".test.ts"))
    : [];
  const hasTurnUrlInCode = realtimeCodeFiles.some((file) =>
    /turns?:\/\/|turn\.cloudflare\.com|TURN_API_TOKEN/iu.test(fs.readFileSync(path.join(realtimeSrcDir, file), "utf8")),
  );
  const currentlyStunOnly = !hasTurnSecretOrVar && !hasTurnUrlInCode;

  return {
    auditedFiles: [
      "deploy/cloudflare-static/wrangler.jsonc", "deploy/cloudflare-static/src/index.ts",
      "deploy/cloudflare-realtime/wrangler.jsonc", "deploy/cloudflare-realtime/src/room.ts",
    ],
    secretPatternMatchesFound,
    runWorkerFirstTotal: runWorkerFirst.length,
    humanPageQuotaLeaks: { count: humanPageLeaks.length, patterns: humanPageLeaks },
    largeAssetQuotaLeaks: { count: largeAssetLeaks.length, patterns: largeAssetLeaks },
    r2ReadUsesCachesDefault,
    workersDevExposed: { staticWorker: Boolean(staticConfig.workers_dev), realtimeWorker: Boolean(realtimeConfig.workers_dev) },
    retiredCspDomains: retiredCspHits,
    durableObjectsHibernation: { sqliteBacked: realtimeSqliteStorage, hibernationApiDetected: doHibernationMethodsPresent, verified: realtimeSqliteStorage && doHibernationMethodsPresent },
    turnGuardReadiness: {
      currentlyStunOnly, hasTurnSecretOrVar, hasTurnUrlInCode, requiredHardCutoffGiB: 850, freeMonthlyGiB: 1000,
      statusKo: currentlyStunOnly
        ? "설정 시크릿·변수·실시간 Worker 소스 어디에도 TURN 발급 코드가 없는 STUN 전용 상태입니다. TURN 도입 시 850 GiB Fail-Closed 하드컷을 선행 연결하세요."
        : "TURN 설정 또는 발급 코드가 감지되었습니다. 850 GiB Fail-Closed 가드를 즉시 점검하세요.",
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
        command: "docker run --rm --name toonstudio-local-pg17 -e POSTGRES_USER=toonstudio -e POSTGRES_PASSWORD=${LOCAL_PG_PASSWORD:?set local password} -e POSTGRES_DB=toonstudio -p 127.0.0.1:54329:5432 postgres:17-alpine",
      },
      {
        id: "local-core-api",
        labelKo: "로컬 Core API (로컬 PG17 DSN 명시 주입 · 운영 DB 연결 차단)",
        host: "127.0.0.1",
        port: 3000,
        command: "LOCAL_ZERO_PROD_GUARD=1 PGHOST=127.0.0.1 PGPORT=54329 PGDATABASE=toonstudio DATABASE_URL=postgresql://toonstudio@127.0.0.1:54329/toonstudio CORE_API_ORIGIN=http://127.0.0.1:3000 API_CORS_ALLOWED_ORIGINS=http://127.0.0.1:8787 PORT=3000 API_RUNTIME_ROLE=full pnpm --filter @toonspectrum/api dev",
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
        labelKo: "로컬 Mock TURN(850 GiB 컷오프) + BYOK/무료 AI 워터폴 HTTP 리스너",
        host: "127.0.0.1",
        port: 8799,
        command: "node scripts/local-zero-prod-emulator.mjs --serve-mock-gateway --port 8799",
      },
    ],
  };
}

/** P1-8: 127.0.0.1 전용 로컬 Mock TURN(850 GiB 컷오프) & AI 게이트웨이 HTTP 리스너. */
export function createLocalMockGatewayServer() {
  return http.createServer((req, res) => {
    const parsed = new URL(req.url || "/", "http://127.0.0.1");
    res.setHeader("content-type", "application/json; charset=utf-8");
    res.setHeader("cache-control", "no-store");
    if (parsed.pathname === "/health") {
      res.writeHead(200);
      res.end(JSON.stringify({ status: "ok", mode: "local-zero-prod-mock-gateway" }));
      return;
    }
    if (parsed.pathname === "/mock/turn/ticket") {
      const usedGiB = Number(parsed.searchParams.get("usedGiB") ?? "0");
      if (!Number.isFinite(usedGiB) || usedGiB < 0 || !(usedGiB < 850)) {
        res.writeHead(429);
        res.end(JSON.stringify({ allowed: false, reasonCode: "TURN_FREE_QUOTA_EXHAUSTED", overageChargeKrw: 0 }));
        return;
      }
      res.writeHead(200);
      res.end(JSON.stringify({ allowed: true, ttlSeconds: 300, iceServers: ["stun:stun.cloudflare.com:3478"], overageChargeKrw: 0 }));
      return;
    }
    res.writeHead(404);
    res.end(JSON.stringify({ error: "NOT_FOUND" }));
  });
}

function formatKoreanReport({ offlineGuard, cloudflareAudit, localStackPlan }) {
  const lines = ["=== ToonStudio 로컬 0%-운영트래픽 에뮬레이터 점검 리포트 ==="];
  if (offlineGuard) {
    lines.push(`[1] 오프라인 Fail-Closed 차단 검증: ${offlineGuard.ok ? "통과" : "실패"} (운영 차단 ${offlineGuard.blockedCount}건 / 로컬 허용 ${offlineGuard.allowedLocalCount}건)`);
  }
  if (cloudflareAudit) {
    lines.push(
      `[2] Cloudflare 설정 실측 감사 (run_worker_first 총 ${cloudflareAudit.runWorkerFirstTotal}건 · 시크릿 패턴 탐지 ${cloudflareAudit.secretPatternMatchesFound}건):`,
      `  - 일반 페이지 Worker 쿼터 누수: ${cloudflareAudit.humanPageQuotaLeaks.count}건`,
      `  - 대형 R2 에셋 Worker 경유 누수: ${cloudflareAudit.largeAssetQuotaLeaks.count}건 (caches.default: ${cloudflareAudit.r2ReadUsesCachesDefault ? "예" : "아니오"})`,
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
  if (args.has("--serve-mock-gateway")) {
    const portFlagIndex = argv.indexOf("--port");
    const port = portFlagIndex >= 0 ? Number(argv[portFlagIndex + 1]) : 8799;
    const safePort = Number.isSafeInteger(port) && port > 0 && port <= 65535 ? port : 8799;
    createLocalMockGatewayServer().listen(safePort, "127.0.0.1", () => {
      process.stdout.write(`local-zero-prod-mock-gateway listening on http://127.0.0.1:${safePort}\n`);
    });
    return;
  }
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
