#!/usr/bin/env node

/**
 * ToonStudio 다이나믹 멀티 클라우드 & 로컬 통합 배포 계획 생성기 (Offline Plan Preview Only)
 *
 * 이 스크립트는 실제 원격 클라우드 배포를 실행하지 않으며(`deployed: false`, `deploymentAuthorized: false`),
 * 워크스페이스 검증 매트릭스와 환경별 참조 명령 프리뷰만 생성한다.
 * 실제 운영 배포 권위는 Cloudflare(`toonspectrum-web`)와 서울 onpod(`toonstudio-api`·`toonstudio-db`)뿐이며
 * `DEPLOY.md`와 `docs/operations/infrastructure-map.md`의 승인·SHA 절차를 따른다.
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

export const SUPPORTED_DEPLOY_TARGETS = Object.freeze([
  {
    id: "local-pnpm-preview",
    category: "local",
    labelKo: "로컬 즉시 프리뷰 (Zero-Docker pnpm 멀티 서버)",
    requiresApprovalSha: false,
    supportsOffline: true,
    estimatedBootSec: 4,
    commandPreview:
      "pnpm --parallel --filter @toonstudio/web --filter @toonstudio/brush-lab preview",
  },
  {
    id: "local-docker-compose",
    category: "local",
    labelKo: "로컬 & 단일 클라우드 VM Docker Compose 풀스택",
    requiresApprovalSha: false,
    supportsOffline: true,
    estimatedBootSec: 18,
    commandPreview:
      "docker compose -f deploy/multi-env/docker-compose.local.yml up --build -d",
  },
  {
    id: "cloudflare-edge-static",
    category: "cloud-edge",
    labelKo: "Cloudflare Workers 정적 에셋 + R2 글로벌 엣지 (운영 권위)",
    requiresApprovalSha: true,
    supportsOffline: false,
    estimatedBootSec: 35,
    commandPreview: "node scripts/deploy-cloudflare-static.mjs --dry-run",
  },
  {
    id: "onpod-container-cloud",
    category: "cloud-container",
    labelKo: "Onpod 컨테이너 클라우드 (`toonstudio-api` / `toonstudio-db`, 별도 승인 필수)",
    requiresApprovalSha: true,
    supportsOffline: false,
    estimatedBootSec: 45,
    commandPreview:
      "node scripts/deployment-preflight.mjs --profile onpod-current --operation onpod-image-update",
  },
  {
    id: "aws-ecs-cloudfront",
    category: "cloud-hyperscaler",
    labelKo: "AWS ECS Fargate + S3 / CloudFront 하이브리드 이식성 참조 (미운영·별도 승인 대상)",
    requiresApprovalSha: true,
    supportsOffline: false,
    estimatedBootSec: 60,
    commandPreview:
      "aws s3 sync apps/web/dist s3://$AWS_STATIC_BUCKET --delete && aws ecs update-service --cluster toonstudio --service api --force-new-deployment",
  },
  {
    id: "gcp-cloud-run",
    category: "cloud-hyperscaler",
    labelKo: "Google Cloud Run 컨테이너 + Cloud Storage CDN 이식성 참조 (미운영·별도 승인 대상)",
    requiresApprovalSha: true,
    supportsOffline: false,
    estimatedBootSec: 50,
    commandPreview:
      "gcloud run deploy toonstudio-api --image ghcr.io/blue45f/toonstudio-api:$COMMIT_SHA --region asia-northeast3 --allow-unauthenticated",
  },
  {
    id: "self-hosted-k8s",
    category: "cloud-portable",
    labelKo: "표준 Kubernetes (K8s / Helm / K3s) 멀티 클라우드 호환 참조 매니페스트",
    requiresApprovalSha: true,
    supportsOffline: true,
    estimatedBootSec: 30,
    commandPreview: "kubectl apply -f deploy/multi-env/k8s-portable-stack.yaml --dry-run=client",
  },
]);

export const DEPLOYABLE_WORKSPACES = Object.freeze([
  {
    id: "web",
    packageName: "toonstudio",
    labelKo: "ToonStudio 메인 웹 스튜디오 (3D Labs · Character Shaper 포함)",
    buildCommand: "pnpm run build",
    verifyCommand: "pnpm exec tsx scripts/verify-blender-editorial-remix-ai-gate.mts",
    artifactDir: "apps/web/dist",
    defaultPort: 4173,
  },
  {
    id: "brush-lab",
    packageName: "@toonstudio/brush-lab",
    labelKo: "브러시 랩스 (Brush Labs · 분광 안료/WebGPU 링버퍼)",
    buildCommand: "pnpm --filter @toonstudio/brush-lab run build",
    verifyCommand:
      "./node_modules/.bin/vitest run apps/brush-lab/src/bench/metrics/webtoon-brush-verify-ai-remix.test.ts apps/brush-lab/src/boundary.test.ts",
    artifactDir: "apps/brush-lab/dist",
    defaultPort: 4175,
  },
  {
    id: "api",
    packageName: "@webtoon-nest/api",
    labelKo: "Core API & 실시간 협업 백엔드",
    buildCommand: "pnpm --filter @webtoon-nest/api run build",
    verifyCommand:
      "./node_modules/.bin/vitest run scripts/deployment-preflight.test.mjs",
    artifactDir: "apps/api/dist",
    defaultPort: 3000,
  },
]);

export const SUPPORTED_DEPLOY_ENVIRONMENTS = Object.freeze([
  "local",
  "preview",
  "production",
]);

const SENSITIVE_KEY_NAME_PATTERN =
  /(SECRET|TOKEN|PASSWORD|PASSWD|PRIVATE_KEY|SIGNING_KEY|API_KEY|SERVICE_ROLE|DATABASE_URL|DIRECT_URL|POSTGRES_URL|REDIS_URL|CONNECTION_STRING|COOKIE|CREDENTIAL)/i;

const RETIRED_PROVIDER_PATTERN =
  /(?:^|[./@-])(vercel\.app|vercel\.com|vercel|onrender\.com|render\.com|render|neon\.tech|neon\.build|supabase\.co)(?:$|[/:?#@.-])/i;

const CLIENT_SECRET_VALUE_PATTERN =
  /^(?:postgres(?:ql)?:\/\/|rediss?:\/\/|sk-[A-Za-z0-9_-]{8,}|gh[pousr]_[A-Za-z0-9_]{8,}|glpat-|xox[baprs]-|bearer\s+\S|eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.)/i;

const LOOPBACK_HOSTNAME_PATTERN = /^(?:127\.0\.0\.1|localhost|0\.0\.0\.0|\[::1\]|::1)$/i;

function isSensitiveEnvKey(key) {
  return SENSITIVE_KEY_NAME_PATTERN.test(String(key ?? ""));
}

/**
 * 민감 환경변수 값을 마스킹해 출력·로그·JSON 리포트에서 시크릿 유출을 원천 차단한다.
 */
export function redactEnvironmentValue(key, rawValue) {
  const trimmed = typeof rawValue === "string" ? rawValue.trim() : "";
  if (!trimmed) return "[UNSET]";
  if (isSensitiveEnvKey(key) || CLIENT_SECRET_VALUE_PATTERN.test(trimmed)) {
    return "[REDACTED:configured]";
  }
  if (RETIRED_PROVIDER_PATTERN.test(trimmed)) {
    return "[BLOCKED:retired-provider]";
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.username || parsed.password) {
      return "[REDACTED:configured]";
    }
  } catch {
    // URL이 아닌 일반 설정값은 통과한다.
  }
  return trimmed;
}

function inspectUrlOrigin({ key, rawValue, environment, requireHttps, forbidLoopback }) {
  if (!rawValue) return [];
  const urlIssues = [];
  let parsed;
  try {
    parsed = new URL(rawValue);
  } catch {
    return [{
      code: "INVALID_URL",
      key,
      message: `${key} 값이 올바른 URL 형식이 아닙니다.`,
    }];
  }
  if (RETIRED_PROVIDER_PATTERN.test(parsed.hostname) || RETIRED_PROVIDER_PATTERN.test(parsed.href)) {
    urlIssues.push({
      code: "RETIRED_PROVIDER_FORBIDDEN",
      key,
      message: `${key}에 퇴역 공급자 호스트가 포함되어 있습니다(Cloudflare/onpod/GCP만 허용).`,
    });
  }
  if (requireHttps && parsed.protocol !== "https:") {
    urlIssues.push({
      code: "INSECURE_ORIGIN_PROTOCOL",
      key,
      message: `${environment} 환경에서는 ${key}가 https:// 프로토콜이어야 합니다.`,
    });
  }
  if (forbidLoopback && LOOPBACK_HOSTNAME_PATTERN.test(parsed.hostname)) {
    urlIssues.push({
      code: "LOOPBACK_ORIGIN_FORBIDDEN",
      key,
      message: `${environment} 환경에서는 ${key}에 localhost/loopback 주소를 사용할 수 없습니다.`,
    });
  }
  return urlIssues;
}

/**
 * local / preview / production 환경변수를 시크릿 유출 없이 검증·정규화한다.
 * 민감값 원문은 issues·normalizedPublicEnv·redactedEnvSummary 어디에도 남기지 않는다.
 */
export function validateAndNormalizeDeployEnvironment(options = {}) {
  const rawEnvironment = typeof options.environment === "string"
    ? options.environment.trim().toLowerCase()
    : "local";
  const env = options.env && typeof options.env === "object" ? options.env : {};
  const requireAuthoritativeSecrets = options.requireAuthoritativeSecrets === true;

  if (!SUPPORTED_DEPLOY_ENVIRONMENTS.includes(rawEnvironment)) {
    throw new Error(
      `지원하지 않는 배포 환경입니다: ${rawEnvironment} (허용: ${SUPPORTED_DEPLOY_ENVIRONMENTS.join(", ")})`,
    );
  }

  const environment = rawEnvironment;
  const issues = [];
  const rawString = (key) => {
    const val = env[key];
    return typeof val === "string" ? val.trim() : "";
  };

  // 1. 모든 VITE_* / PUBLIC_* 클라이언트 공개 변수에서 서버 시크릿 누출 차단
  const clientPublicVars = {};
  for (const key of Object.keys(env).sort()) {
    if (!key.startsWith("VITE_") && !key.startsWith("PUBLIC_")) continue;
    const val = rawString(key);
    if (!val) continue;
    if (isSensitiveEnvKey(key) || CLIENT_SECRET_VALUE_PATTERN.test(val)) {
      issues.push({
        code: "CLIENT_BUNDLE_SECRET_LEAK",
        key,
        message: `${key}는 정적 클라이언트 번들에 포함되므로 비밀값·DB URL·토큰을 담을 수 없습니다.`,
      });
      continue;
    }
    clientPublicVars[key] = val;
  }

  // 2. 퇴역 공급자(Vercel / Render / Neon 등) URL·호스트 재도입 검사 (원문 미노출)
  for (const key of [
    "DATABASE_URL",
    "DIRECT_URL",
    "POSTGRES_URL",
    "STUDIO_LIVE_POSTGRES_URL",
    "PUBLIC_SITE_URL",
    "SITE_URL",
    "API_ORIGIN",
    "PUBLIC_API_ORIGIN",
    "VITE_API_BASE_URL",
    "PUBLIC_READ_API_ORIGINS",
    "CORS_ORIGIN",
    "DEPLOY_PROVIDER",
    "HOST_PROVIDER",
  ]) {
    const val = rawString(key);
    if (val && RETIRED_PROVIDER_PATTERN.test(val)) {
      issues.push({
        code: "RETIRED_PROVIDER_FORBIDDEN",
        key,
        message: `${key}에서 퇴역 공급자 식별자가 감지되었습니다. 현역 인프라(Cloudflare/onpod/GCP/Upstash)만 사용하세요.`,
      });
    }
  }

  // 3. 환경별 공개 설정 정규화
  const defaultsByEnv = {
    local: {
      nodeEnv: rawString("NODE_ENV") === "test" ? "test" : "development",
      publicSiteUrl: rawString("PUBLIC_SITE_URL") || rawString("SITE_URL") || "http://127.0.0.1:4173",
      apiOrigin: rawString("API_ORIGIN") || rawString("PUBLIC_API_ORIGIN") || "http://127.0.0.1:3001",
      authRateLimitMode: rawString("AUTH_RATE_LIMIT_MODE") || "local",
      federatedDataPlaneEnabled: rawString("FEDERATED_DATA_PLANE_ENABLED") || "false",
      requireHttps: false,
      forbidLoopback: false,
    },
    preview: {
      nodeEnv: "production",
      publicSiteUrl: rawString("PUBLIC_SITE_URL") || rawString("SITE_URL") || "https://preview.toonstudio.cloud",
      apiOrigin: rawString("API_ORIGIN") || rawString("PUBLIC_API_ORIGIN") || "https://preview-api.toonstudio.cloud",
      authRateLimitMode: rawString("AUTH_RATE_LIMIT_MODE") || "distributed",
      federatedDataPlaneEnabled: rawString("FEDERATED_DATA_PLANE_ENABLED") || "true",
      requireHttps: true,
      forbidLoopback: true,
    },
    production: {
      nodeEnv: "production",
      publicSiteUrl: rawString("PUBLIC_SITE_URL") || rawString("SITE_URL") || "https://www.toonstudio.cloud",
      apiOrigin: rawString("API_ORIGIN") || rawString("PUBLIC_API_ORIGIN") || "https://toonstudio-api.onpod.ai",
      authRateLimitMode: rawString("AUTH_RATE_LIMIT_MODE") || "distributed",
      federatedDataPlaneEnabled: rawString("FEDERATED_DATA_PLANE_ENABLED") || "true",
      requireHttps: true,
      forbidLoopback: true,
    },
  };

  const preset = defaultsByEnv[environment];
  const viteApiBaseUrl = rawString("VITE_API_BASE_URL") || preset.apiOrigin;

  for (const [key, val] of [
    ["PUBLIC_SITE_URL", preset.publicSiteUrl],
    ["API_ORIGIN", preset.apiOrigin],
    ["VITE_API_BASE_URL", viteApiBaseUrl],
  ]) {
    issues.push(...inspectUrlOrigin({
      key,
      rawValue: val,
      environment,
      requireHttps: preset.requireHttps,
      forbidLoopback: preset.forbidLoopback,
    }));
  }

  const publicReadOrigins = rawString("PUBLIC_READ_API_ORIGINS")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
  for (const originItem of publicReadOrigins) {
    issues.push(...inspectUrlOrigin({
      key: "PUBLIC_READ_API_ORIGINS",
      rawValue: originItem,
      environment,
      requireHttps: preset.requireHttps,
      forbidLoopback: preset.forbidLoopback,
    }));
  }

  const corsOrigin = rawString("CORS_ORIGIN");
  if (environment !== "local" && corsOrigin === "*") {
    issues.push({
      code: "WILDCARD_CORS_FORBIDDEN",
      key: "CORS_ORIGIN",
      message: `${environment} 환경에서는 와일드카드(*) CORS_ORIGIN을 허용하지 않습니다.`,
    });
  }

  // 4. 권한 시크릿 존재/형식 검증 (값 원문 절대 미반환)
  const secretKeysToCheck =
    environment === "local"
      ? ["DATABASE_URL", "CLOUDFLARE_EDGE_ORIGIN_SECRET", "AUTH_JWT_SECRET"]
      : [
          "DATABASE_URL",
          "CLOUDFLARE_EDGE_ORIGIN_SECRET",
          "AUTH_JWT_SECRET",
          "UPSTASH_COORDINATION_REST_URL",
          "UPSTASH_COORDINATION_REST_TOKEN",
        ];

  const secretStatus = {};
  for (const secretKey of secretKeysToCheck) {
    const val = rawString(secretKey);
    const configured = val.length > 0;
    const formatOk = !configured
      ? false
      : secretKey === "DATABASE_URL"
        ? /^postgres(?:ql)?:\/\//i.test(val)
        : secretKey === "UPSTASH_COORDINATION_REST_URL"
          ? /^https:\/\//i.test(val)
          : val.length >= 16;
    secretStatus[secretKey] = {
      configured,
      formatOk,
      redacted: redactEnvironmentValue(secretKey, val),
    };
    if (requireAuthoritativeSecrets && (!configured || !formatOk)) {
      issues.push({
        code: configured ? "INVALID_SECRET_FORMAT" : "MISSING_REQUIRED_SECRET",
        key: secretKey,
        message: configured
          ? `${secretKey} 형식이 안전 기준에 맞지 않습니다.`
          : `${environment} 환경에 필요한 ${secretKey}가 설정되지 않았습니다.`,
      });
    }
  }

  const redactedEnvSummary = {};
  for (const key of Object.keys(env).sort()) {
    redactedEnvSummary[key] = redactEnvironmentValue(key, env[key]);
  }

  const deduplicatedIssues = [];
  const seenIssueKeys = new Set();
  for (const issue of issues) {
    const dedupKey = `${issue.code}:${issue.key}`;
    if (!seenIssueKeys.has(dedupKey)) {
      seenIssueKeys.add(dedupKey);
      deduplicatedIssues.push(Object.freeze(issue));
    }
  }

  const normalizedPublicEnvCandidate = Object.freeze({
    ...clientPublicVars,
    NODE_ENV: preset.nodeEnv,
    TOONSTUDIO_DEPLOY_ENV: environment,
    PUBLIC_SITE_URL: preset.publicSiteUrl.replace(/\/+$/u, ""),
    API_ORIGIN: preset.apiOrigin.replace(/\/+$/u, ""),
    VITE_API_BASE_URL: viteApiBaseUrl.replace(/\/+$/u, ""),
    AUTH_RATE_LIMIT_MODE: preset.authRateLimitMode,
    FEDERATED_DATA_PLANE_ENABLED: preset.federatedDataPlaneEnabled,
  });

  // 검증에 실패한 경우 정규화된 공개 환경변수를 방출하지 않는다(fail-closed).
  const valid = deduplicatedIssues.length === 0;

  return Object.freeze({
    valid,
    environment,
    requireAuthoritativeSecrets,
    issues: Object.freeze(deduplicatedIssues),
    normalizedPublicEnv: valid ? normalizedPublicEnvCandidate : null,
    secretStatus: Object.freeze(secretStatus),
    redactedEnvSummary: Object.freeze(redactedEnvSummary),
  });
}

export function buildDynamicDeployMatrix(options = {}) {
  const requestedTargets =
    Array.isArray(options.targets) && options.targets.length > 0
      ? options.targets
      : SUPPORTED_DEPLOY_TARGETS.map((t) => t.id);

  const requestedWorkspaces =
    Array.isArray(options.workspaces) && options.workspaces.length > 0
      ? options.workspaces
      : DEPLOYABLE_WORKSPACES.map((w) => w.id);

  const targets = SUPPORTED_DEPLOY_TARGETS.filter((t) =>
    requestedTargets.includes(t.id),
  );
  const workspaces = DEPLOYABLE_WORKSPACES.filter((w) =>
    requestedWorkspaces.includes(w.id),
  );

  if (targets.length === 0) {
    throw new Error(
      `지원하지 않는 배포 타겟입니다: ${requestedTargets.join(", ")}`,
    );
  }
  if (workspaces.length === 0) {
    throw new Error(
      `지원하지 않는 워크스페이스입니다: ${requestedWorkspaces.join(", ")}`,
    );
  }

  const commitSha =
    typeof options.commitSha === "string" && options.commitSha.trim().length > 0
      ? options.commitSha.trim()
      : "HEAD";

  const envContract =
    options.environment || options.env
      ? validateAndNormalizeDeployEnvironment({
          environment: options.environment ?? "local",
          env: options.env ?? {},
          requireAuthoritativeSecrets: options.requireAuthoritativeSecrets === true,
        })
      : undefined;

  return Object.freeze({
    schemaVersion: 1,
    commitSha,
    generatedAt: options.generatedAt ?? "2026-11-09T00:00:00.000Z",
    executionStatus: "offline-plan-only",
    deployed: false,
    deploymentAuthorized: false,
    ...(envContract ? { envContract } : {}),
    parallelStrategy: {
      failFast: false,
      maxParallelWorkspaces: workspaces.length,
      maxParallelTargets: targets.length,
    },
    githubActionsMatrix: {
      workspace: workspaces.map((w) => ({
        id: w.id,
        packageName: w.packageName,
        labelKo: w.labelKo,
        buildCommand: w.buildCommand,
        verifyCommand: w.verifyCommand,
        artifactDir: w.artifactDir,
        defaultPort: w.defaultPort,
      })),
      target: targets.map((t) => ({
        id: t.id,
        category: t.category,
        labelKo: t.labelKo,
        requiresApprovalSha: t.requiresApprovalSha,
        supportsOffline: t.supportsOffline,
        commandPreview: t.commandPreview,
      })),
    },
    summaryKo: `병렬 워크스페이스 ${workspaces.length}종(${workspaces.map((w) => w.id).join(", ")}) × 배포 환경 ${targets.length}종(${targets.map((t) => t.id).join(", ")}) 오프라인 계획 프리뷰 준비 완료 (실제 배포 아님)`,
  });
}

export function formatDynamicDeployPlanMarkdown(plan) {
  const wsRows = plan.githubActionsMatrix.workspace
    .map(
      (w) =>
        `| \`${w.id}\` | ${w.labelKo} | \`${w.buildCommand}\` | \`${w.verifyCommand}\` | \`${w.defaultPort}\` |`,
    )
    .join("\n");

  const targetRows = plan.githubActionsMatrix.target
    .map(
      (t) =>
        `| \`${t.id}\` | ${t.category} | ${t.labelKo} | ${t.supportsOffline ? "YES" : "NO"} | \`${t.commandPreview}\` |`,
    )
    .join("\n");

  return [
    "# ToonStudio 다이나믹 멀티 클라우드 & 로컬 병렬 배포 플랜 (오프라인 프리뷰)",
    "",
    `- **요약:** ${plan.summaryKo}`,
    `- **실행 상태:** \`${plan.executionStatus}\` (\`deployed: false\`, \`deploymentAuthorized: false\` — 운영 반영 증거가 아님)`,
    `- **기준 커밋:** \`${plan.commitSha}\``,
    "",
    "## 1. 병렬 빌드·Verify AI 검증 워크스페이스 매트릭스",
    "",
    "| 워크스페이스 | 설명 | 빌드 명령 | Verify AI 게이트 명령 | 기본 포트 |",
    "|---|---|---|---|---:|",
    wsRows,
    "",
    "## 2. 다중 클라우드 & 로컬 배포 환경 매트릭스",
    "",
    "| 타겟 ID | 분류 | 환경 설명 | 오프라인/로컬 가능 | 실행 명령 프리뷰 |",
    "|---|---|---|:---:|---|",
    targetRows,
    "",
  ].join("\n");
}

function parseCliArgs(argv) {
  const out = {
    targets: [],
    workspaces: [],
    environment: undefined,
    validateEnv: false,
    strictSecrets: false,
    githubMatrixOnly: false,
    reportPath: undefined,
    jsonPath: undefined,
    commitSha: process.env.GITHUB_SHA ?? "HEAD",
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--github-matrix") {
      out.githubMatrixOnly = true;
    } else if (arg === "--validate-env") {
      out.validateEnv = true;
    } else if (arg === "--strict-secrets") {
      out.strictSecrets = true;
    } else if (arg === "--env" && argv[i + 1]) {
      out.environment = argv[i + 1].trim();
      i += 1;
    } else if (arg === "--target" && argv[i + 1]) {
      out.targets.push(
        ...argv[i + 1]
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean),
      );
      i += 1;
    } else if (arg === "--workspace" && argv[i + 1]) {
      out.workspaces.push(
        ...argv[i + 1]
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean),
      );
      i += 1;
    } else if (arg === "--report" && argv[i + 1]) {
      out.reportPath = argv[i + 1];
      i += 1;
    } else if (arg === "--json" && argv[i + 1]) {
      out.jsonPath = argv[i + 1];
      i += 1;
    } else if (arg === "--sha" && argv[i + 1]) {
      out.commitSha = argv[i + 1];
      i += 1;
    }
  }
  return out;
}

const isDirectRun =
  process.argv[1] &&
  resolve(process.argv[1]).endsWith("multi-env-dynamic-deploy.mjs");

if (isDirectRun) {
  const cli = parseCliArgs(process.argv.slice(2));
  const plan = buildDynamicDeployMatrix({
    targets: cli.targets,
    workspaces: cli.workspaces,
    commitSha: cli.commitSha,
    ...(cli.environment || cli.validateEnv
      ? {
          environment: cli.environment ?? "local",
          env: process.env,
          requireAuthoritativeSecrets: cli.strictSecrets,
        }
      : {}),
  });

  if (cli.validateEnv && plan.envContract && !plan.envContract.valid) {
    process.stderr.write(`${JSON.stringify(plan.envContract.issues)}\n`);
    process.exitCode = 1;
  }

  if (cli.jsonPath) {
    const resolvedJson = resolve(cli.jsonPath);
    mkdirSync(dirname(resolvedJson), { recursive: true });
    writeFileSync(resolvedJson, `${JSON.stringify(plan, null, 2)}\n`, "utf8");
  }

  if (cli.reportPath) {
    const resolvedReport = resolve(cli.reportPath);
    mkdirSync(dirname(resolvedReport), { recursive: true });
    writeFileSync(
      resolvedReport,
      formatDynamicDeployPlanMarkdown(plan),
      "utf8",
    );
  }

  if (cli.githubMatrixOnly) {
    process.stdout.write(`${JSON.stringify(plan.githubActionsMatrix)}\n`);
  } else {
    process.stdout.write(formatDynamicDeployPlanMarkdown(plan));
  }
}
