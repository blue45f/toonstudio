#!/usr/bin/env node
/**
 * 로컬 `.env`가 전혀 없는 클라우드 환경(Codex Cloud, Codespaces, 원격 컨테이너 등)에서
 * GitHub Actions `cloud-production-deploy.yml`을 안전하게 조회·실행하는 진입점 (`pnpm run deploy:cloud`)
 *
 *   pnpm run deploy:cloud -- --status                           # origin/main CI 게이트 및 GitHub Environment 준비 상태 + 변경 영역 진단
 *   pnpm run deploy:cloud -- --smart --watch                    # 변경 영역(web/api/apex)만 자동 선별 배포 (무변경 단위 안전 건너뛰기)
 *   pnpm run deploy:cloud -- --web --api-image --smart          # 요청 단위 중 실제 변경된 단위만 실행하고 나머지는 건너뛰기
 *   pnpm run deploy:cloud -- --dry-run                          # 원격 변경 없이 클라우드 빌드·드라이런 실행
 *   pnpm run deploy:cloud -- --web --watch                      # Cloudflare 정적 웹 + R2 운영 배포 실행
 *   pnpm run deploy:cloud -- --api-image --watch                # Core API 불변 GHCR 이미지 빌드·발행
 *   pnpm run deploy:cloud -- --api-onpod --confirm-onpod        # 서울 onpod Core API 이미지 교체(상시 승인, 안전 확인 플래그 포함)
 *   pnpm run deploy:cloud -- --sync-api-env --confirm-onpod     # GitHub에 주입된 ONPOD_API_ENV_JSON을 onpod에 동기화(DATABASE_URL 보존)
 */
import { execFileSync } from "node:child_process";
import { realpathSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  GITHUB_DEPLOY_ENVIRONMENT,
  GITHUB_REPO_SLUG,
  redactSensitiveText,
} from "./lib/deploy-auth-env.mjs";
import { printCloudStatus as printCloudStatusImpl } from "./lib/dispatch-cloud-status.mjs";
import {
  classifyDeployChangedFiles,
  formatDeployScopeLines,
  planSmartDeploySelection,
  resolveChangedFilesBetweenRefs,
  resolveDeployBaseSha,
} from "./lib/deploy-change-scope.mjs";
import {
  WORKFLOW_DEPLOY_MODES,
  assertSafeDeployArguments,
  buildSelfHealingExecPath,
  resolveWorkflowModePlan,
} from "./lib/deploy-manifest-briefing.mjs";
import { inspectReleaseCi } from "./release-required-ci.mjs";
import { REQUIRED_ONPOD_CONFIRM } from "./cloud-deploy-onpod.mjs";
import { inspectGitHubEnvironmentStatus, verifyCloudflareApiToken } from "./setup-deploy-auth.mjs";

const MODULE_PATH = realpathSync(fileURLToPath(import.meta.url));
export const ROOT = resolve(dirname(MODULE_PATH), "..");
export const CLOUD_DEPLOY_WORKFLOW_FILE = "cloud-production-deploy.yml";
const GITHUB_API_ORIGIN = "https://api.github.com";
const GITHUB_WORKFLOW_API_VERSION = "2026-03-10";
const TLS_CA_ERROR_PATTERN = /x509:|unknown authority|certificate|tls:/iu;
const SHARED_RETRY_WAIT_ARRAY = new Int32Array(new SharedArrayBuffer(4));

function isTlsCertificateError(error) {
  const details = [];
  let current = error;
  for (let depth = 0; depth < 3 && current; depth += 1) {
    if (current instanceof Error) {
      details.push(current.message);
    } else {
      details.push(String(current));
    }
    if (typeof current === "object" && "stderr" in current) {
      const stderr = current.stderr;
      if (typeof stderr === "string") details.push(stderr);
      else if (Buffer.isBuffer(stderr)) details.push(stderr.toString("utf8"));
    }
    current = typeof current === "object" && "cause" in current ? current.cause : null;
  }
  return TLS_CA_ERROR_PATTERN.test(details.join("\n"));
}

function resolveGitHubToken({ rootDir = ROOT, execEnv = process.env, exec = execFileSync } = {}) {
  const fromEnv = (execEnv?.GH_TOKEN ?? execEnv?.GITHUB_TOKEN ?? "").trim();
  const token = fromEnv || exec("gh", ["auth", "token"], {
    cwd: rootDir,
    env: execEnv,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
  if (!token || /[\r\n"]/u.test(token)) {
    throw new Error("[deploy:cloud] GitHub REST 폴백용 인증 토큰을 확인하지 못했습니다.");
  }
  return token;
}

function requestGitHubRestViaCurl({
  endpoint,
  method = "GET",
  body = null,
  apiVersion = GITHUB_WORKFLOW_API_VERSION,
  rootDir = ROOT,
  execEnv = process.env,
  exec = execFileSync,
}) {
  const token = resolveGitHubToken({ rootDir, execEnv, exec });
  const normalizedPath = endpoint.replace(/^\/+/u, "");
  const url = `${GITHUB_API_ORIGIN}/${normalizedPath}`;
  const curlConfigLines = [
    'header = "Accept: application/vnd.github+json"',
    `header = "X-GitHub-Api-Version: ${apiVersion}"`,
    `header = "Authorization: Bearer ${token}"`,
  ];
  const args = ["--fail", "--silent", "--show-error", "-X", method, "--config", "-"];
  if (body !== null) {
    curlConfigLines.push('header = "Content-Type: application/json"');
    args.push("--data-raw", JSON.stringify(body));
  }
  args.push(url);
  const raw = exec("curl", args, {
    cwd: rootDir,
    env: execEnv,
    input: `${curlConfigLines.join("\n")}\n`,
    encoding: "utf8",
    stdio: ["pipe", "pipe", "pipe"],
    maxBuffer: 16 * 1024 * 1024,
  });
  return raw ? JSON.parse(raw) : {};
}

/**
 * macOS 등에서 bare `gh` CLI가 x509 인증서 검증에 실패할 때 `gh auth token`과 native `fetch`로
 * GitHub Actions workflow_dispatch 요청을 보낼 수 있는 비동기 REST 폴백 헬퍼다.
 */
export async function dispatchCloudWorkflowViaFetch(
  fields,
  {
    repoSlug = GITHUB_REPO_SLUG,
    workflowFile = CLOUD_DEPLOY_WORKFLOW_FILE,
    rootDir = ROOT,
    execEnv = buildExecEnv(),
    exec = execFileSync,
    fetchImpl = globalThis.fetch,
  } = {},
) {
  if (typeof fetchImpl !== "function") {
    throw new Error("[deploy:cloud] fetch 구현이 없어 GitHub REST 폴백을 실행할 수 없습니다.");
  }
  const token = resolveGitHubToken({ rootDir, execEnv, exec });
  const url = `${GITHUB_API_ORIGIN}/repos/${repoSlug}/actions/workflows/${workflowFile}/dispatches`;
  const res = await fetchImpl(url, {
    method: "POST",
    headers: {
      Accept: "application/vnd.github+json",
      "Content-Type": "application/json",
      "X-GitHub-Api-Version": GITHUB_WORKFLOW_API_VERSION,
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ ref: "main", inputs: fields }),
  });
  if (!res.ok) {
    throw new Error(`[deploy:cloud] GitHub REST 디스패치 실패 (${res.status})`);
  }
  const text = await res.text();
  return text ? JSON.parse(text) : {};
}

function defaultSleepSync(ms) {
  if (ms <= 0) return;
  Atomics.wait(SHARED_RETRY_WAIT_ARRAY, 0, 0, ms);
}

function buildExecEnv(baseEnv = process.env) {
  const healed = buildSelfHealingExecPath({ env: baseEnv });
  return {
    ...baseEnv,
    PATH: healed.path,
    ...(healed.home ? { HOME: healed.home } : {}),
  };
}

export function parseCloudDispatchArgs(argv) {
  assertSafeDeployArguments(argv, { context: "deploy:cloud" });

  const out = {
    help: false,
    status: false,
    offlinePlan: false,
    json: false,
    localOAuth: false,
    dryRun: false,
    smart: false,
    mode: "",
    web: false,
    apex: false,
    apiImage: false,
    apiOnpod: false,
    syncApiEnv: false,
    syncWorkerSecrets: false,
    confirmOnpod: false,
    watch: false,
    watchIntervalSec: 15,
    sha: "",
    baseSha: "",
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--") continue;
    if (arg === "--help" || arg === "-h") out.help = true;
    else if (arg === "--status") out.status = true;
    else if (arg === "--plan") out.offlinePlan = true;
    else if (arg === "--json") out.json = true;
    else if (arg === "--check-local-oauth") out.localOAuth = true;
    else if (arg === "--dry-run") out.dryRun = true;
    else if (arg === "--smart") out.smart = true;
    else if (arg === "--mode" && argv[i + 1]) {
      out.mode = argv[i + 1].trim();
      i += 1;
    } else if (arg.startsWith("--mode=")) {
      out.mode = arg.slice("--mode=".length).trim();
    } else if (arg === "--web") out.web = true;
    else if (arg === "--apex") out.apex = true;
    else if (arg === "--api-image") out.apiImage = true;
    else if (arg === "--api-onpod") out.apiOnpod = true;
    else if (arg === "--sync-api-env") out.syncApiEnv = true;
    else if (arg === "--sync-worker-secrets") out.syncWorkerSecrets = true;
    else if (arg === "--confirm-onpod") out.confirmOnpod = true;
    else if (arg === "--watch") out.watch = true;
    else if (arg === "--watch-interval" && argv[i + 1]) {
      out.watchIntervalSec = Number(argv[i + 1].trim());
      i += 1;
    } else if (arg.startsWith("--watch-interval=")) {
      out.watchIntervalSec = Number(arg.slice("--watch-interval=".length).trim());
    } else if (arg === "--sha" && argv[i + 1]) {
      out.sha = argv[i + 1].trim();
      i += 1;
    } else if (arg.startsWith("--sha=")) {
      out.sha = arg.slice("--sha=".length).trim();
    } else if (arg === "--base-sha" && argv[i + 1]) {
      out.baseSha = argv[i + 1].trim();
      i += 1;
    } else if (arg.startsWith("--base-sha=")) {
      out.baseSha = arg.slice("--base-sha=".length).trim();
    } else {
      throw new Error("[deploy:cloud] 지원하지 않는 옵션입니다. `--help`로 사용법을 확인하세요(원문 미출력).");
    }
  }

  if (out.mode && !WORKFLOW_DEPLOY_MODES.includes(out.mode)) {
    throw new Error(
      `[deploy:cloud] 지원하지 않는 \`--mode\` 값입니다. 허용 값: ${WORKFLOW_DEPLOY_MODES.join(", ")}`,
    );
  }

  if (!Number.isSafeInteger(out.watchIntervalSec) || out.watchIntervalSec < 5 || out.watchIntervalSec > 60) {
    throw new Error("[deploy:cloud] `--watch-interval`은 5~60초 사이의 정수여야 합니다.");
  }

  if (out.sha && !/^[0-9a-f]{40}$/u.test(out.sha)) {
    throw new Error("[deploy:cloud] `--sha`는 소문자 40자리 16진수 커밋 SHA여야 합니다.");
  }
  if (out.baseSha && !/^[0-9a-f]{40}$/u.test(out.baseSha)) {
    throw new Error("[deploy:cloud] `--base-sha`는 소문자 40자리 16진수 커밋 SHA여야 합니다.");
  }

  const anyMutating =
    out.web || out.apex || out.apiImage || out.apiOnpod || out.syncApiEnv || out.syncWorkerSecrets;
  if (out.localOAuth) {
    if (out.dryRun || out.smart || anyMutating || out.watch || out.mode) {
      throw new Error("[deploy:cloud] --check-local-oauth는 읽기 전용 상태 조회에서 사용할 수 있습니다.");
    }
    out.status = true;
  }
  if (out.json) {
    if (out.dryRun || out.smart || anyMutating || out.watch || out.mode) {
      throw new Error("[deploy:cloud] --json은 읽기 전용 상태 조회(--status / deploy:doctor)에서만 사용할 수 있습니다.");
    }
    out.status = true;
  }
  if ((out.dryRun || out.mode === "dry-run") && (anyMutating || out.smart)) {
    throw new Error("[deploy:cloud] `--dry-run`은 실제 배포 플래그(`--web`, `--api-onpod`, `--smart` 등)와 함께 쓸 수 없습니다.");
  }
  if ((out.apiOnpod || out.syncApiEnv) && !out.confirmOnpod) {
    throw new Error(
      "[deploy:cloud] 서울 onpod 반영(`--api-onpod`, `--sync-api-env`)은 실수 방지를 위해 `--confirm-onpod` 안전 확인 플래그를 함께 지정해야 합니다(상시 승인 범위 내 자율 실행 가능).",
    );
  }
  if (out.syncWorkerSecrets && !out.web && out.mode !== "web-only") {
    throw new Error("[deploy:cloud] `--sync-worker-secrets`는 `--web` 배포와 함께 실행하세요.");
  }

  if (out.dryRun && out.mode && out.mode !== "dry-run") {
    throw new Error("[deploy:cloud] --dry-run과 다른 --mode를 함께 쓸 수 없습니다.");
  }
  if (out.smart && out.mode) {
    throw new Error("[deploy:cloud] --smart와 --mode는 별도로 사용하세요.");
  }
  if (out.offlinePlan && (!out.sha || out.status || out.watch || out.smart || out.mode === "smart-release" || out.baseSha)) {
    throw new Error("[deploy:cloud] --plan은 명시적인 --sha와 배포 범위가 필요하며 상태 조회·자동 범위·감시를 실행하지 않습니다.");
  }
  if (!out.status && (out.offlinePlan || out.mode || out.dryRun || anyMutating) && !out.smart && out.mode !== "smart-release") {
    resolveExplicitModePlan(out);
  }

  if (!out.help && !out.status && !out.offlinePlan && !out.dryRun && !anyMutating && !out.smart && !out.mode) {
    out.status = true;
  }
  return out;
}

export function resolveOriginMainSha({
  rootDir = ROOT,
  execEnv = buildExecEnv(),
  repoSlug = GITHUB_REPO_SLUG,
  execFileImpl = execFileSync,
} = {}) {
  try {
    const out = execFileImpl(
      "gh",
      ["api", `repos/${repoSlug}/commits/heads/main`, "--jq", ".sha"],
      { cwd: rootDir, env: execEnv, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
    ).trim();
    if (/^[0-9a-f]{40}$/u.test(out)) return out;
  } catch (error) {
    if (isTlsCertificateError(error)) {
      try {
        const payload = requestGitHubRestViaCurl({
          endpoint: `repos/${repoSlug}/commits/heads/main`,
          rootDir,
          execEnv,
          exec: execFileImpl,
        });
        const restSha = typeof payload?.sha === "string" ? payload.sha.trim() : "";
        if (/^[0-9a-f]{40}$/u.test(restSha)) return restSha;
      } catch {
        // REST 폴백 실패 시 로컬 git ls-remote 폴백
      }
    }
    // GitHub API 실패 시 로컬 git ls-remote 폴백
  }
  const lsRemote = execFileImpl("git", ["ls-remote", "origin", "refs/heads/main"], {
    cwd: rootDir,
    env: execEnv,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
  const sha = lsRemote.split(/\s+/u)[0] || "";
  if (!/^[0-9a-f]{40}$/u.test(sha)) {
    throw new Error("[deploy:cloud] 원격 origin/main의 40자리 SHA를 확인하지 못했습니다.");
  }
  return sha;
}

export function inspectCommitRequiredGates(
  sha,
  {
    rootDir = ROOT,
    execEnv = buildExecEnv(),
    repoSlug = GITHUB_REPO_SLUG,
    execFileImpl = execFileSync,
  } = {},
) {
  return inspectReleaseCi(sha, { rootDir, execEnv, repoSlug, execFileImpl });
}

export function buildWorkflowDispatchFields(options, resolvedSha) {
  const fields = {
    ref: resolvedSha,
    deploy_web: String(Boolean(options.web)),
    deploy_apex_redirect: String(Boolean(options.apex)),
    build_api_image: String(Boolean(options.apiImage)),
    deploy_api_onpod: String(Boolean(options.apiOnpod)),
    sync_api_env_onpod: String(Boolean(options.syncApiEnv)),
    sync_worker_secrets: String(Boolean(options.syncWorkerSecrets)),
    onpod_confirm: options.confirmOnpod ? REQUIRED_ONPOD_CONFIRM : "NONE",
  };
  if (options.mode || options.dryRun) {
    fields.mode = options.dryRun ? "dry-run" : options.mode;
  }
  return fields;
}

function resolveExplicitModePlan(options) {
  return resolveWorkflowModePlan({
    mode: options.dryRun ? "dry-run" : options.mode,
    deployWeb: options.web,
    deployApex: options.apex,
    buildApiImage: options.apiImage,
    deployApiOnpod: options.apiOnpod,
    syncApiEnvOnpod: options.syncApiEnv,
    syncWorkerSecrets: options.syncWorkerSecrets,
    onpodConfirm: options.confirmOnpod ? REQUIRED_ONPOD_CONFIRM : "NONE",
  });
}

export function buildOfflineDispatchPlan(options) {
  const plan = resolveExplicitModePlan(options);
  if (!plan.anyLiveDeploy && plan.mode !== "dry-run") {
    throw new Error("[deploy:cloud] --plan에 배포 범위(예: --mode web-only) 또는 --dry-run을 지정하세요.");
  }
  const variableNames = [];
  const secretNames = [];
  if (plan.effectiveDeployWeb || plan.effectiveDeployApex) {
    variableNames.push("CLOUDFLARE_ACCOUNT_ID");
    secretNames.push("CLOUDFLARE_API_TOKEN");
  }
  const optionalSecretNames = plan.effectiveSyncWorkerSecrets ? ["CORE_ORIGIN_SECRET", "NEIS_API_KEY"] : [];
  if (plan.effectiveDeployApiOnpod || plan.effectiveSyncApiEnvOnpod) secretNames.push("ONPOD_DEPLOY_TOKEN");
  if (plan.effectiveSyncApiEnvOnpod) secretNames.push("ONPOD_API_ENV_JSON");
  return {
    schemaVersion: "toonstudio.deploy-offline-plan.v1",
    status: "unverified-offline",
    repository: GITHUB_REPO_SLUG,
    workflow: CLOUD_DEPLOY_WORKFLOW_FILE,
    environment: GITHUB_DEPLOY_ENVIRONMENT,
    dispatch: { ref: "main", inputs: buildWorkflowDispatchFields(options, options.sha) },
    effective: plan,
    configurationSource: "GitHub Actions production-deploy environment (no local dotenv or OAuth)",
    configurationNames: { variables: variableNames, secrets: secretNames, optionalSecrets: optionalSecretNames },
    stillRequired: ["origin/main SHA", "exact CI core + verify", "environment access and configured values", "standing approval and release preflight"],
  };
}

export function inspectDeployChangeScope({
  rootDir = ROOT,
  targetSha,
  baseSha = "",
  execEnv = buildExecEnv(),
  repoSlug = GITHUB_REPO_SLUG,
  execFileImpl = execFileSync,
} = {}) {
  const baseInfo = resolveDeployBaseSha({
    rootDir,
    targetSha,
    explicitBaseSha: baseSha,
    execEnv,
    execFileImpl,
  });
  if (!baseInfo.baseSha) {
    return {
      unknownScope: true,
      baseSha: "",
      baseShaSource: baseInfo.source,
      diffSource: "unavailable",
      scope: null,
    };
  }
  const diff = resolveChangedFilesBetweenRefs({
    rootDir,
    baseSha: baseInfo.baseSha,
    targetSha,
    repoSlug,
    execEnv,
    execFileImpl,
  });
  if (!diff.ok) {
    return {
      unknownScope: true,
      baseSha: baseInfo.baseSha,
      baseShaSource: baseInfo.source,
      diffSource: diff.source,
      scope: null,
    };
  }
  return {
    unknownScope: false,
    baseSha: baseInfo.baseSha,
    baseShaSource: baseInfo.source,
    diffSource: diff.source,
    scope: classifyDeployChangedFiles(diff.changedFiles),
  };
}

export function resolveSmartDispatchFields(
  options,
  targetSha,
  {
    rootDir = ROOT,
    execEnv = buildExecEnv(),
    repoSlug = GITHUB_REPO_SLUG,
    execFileImpl = execFileSync,
    log = console.log,
  } = {},
) {
  if (!options.smart) {
    return {
      shouldDispatch: true,
      fields: buildWorkflowDispatchFields(options, targetSha),
      scopeInfo: null,
      plan: null,
    };
  }

  const scopeInfo = inspectDeployChangeScope({
    rootDir,
    targetSha,
    baseSha: options.baseSha,
    execEnv,
    repoSlug,
    execFileImpl,
  });
  for (const line of formatDeployScopeLines({ ...scopeInfo, targetSha })) {
    log(line);
  }

  const plan = planSmartDeploySelection({
    requestedOptions: options,
    scope: scopeInfo.scope,
    unknownScope: scopeInfo.unknownScope,
  });

  for (const skipped of plan.skippedUnits) {
    log(`• [smart skip] ${skipped.unit}: ${skipped.reason}`);
  }
  for (const warning of plan.warnings) {
    log(`• [안내] ${warning}`);
  }

  if (plan.blockedReason) {
    throw new Error(plan.blockedReason);
  }

  if (!plan.shouldDispatch) {
    log("• 변경된 운영 배포 단위가 없어 GitHub Actions 워크플로 실행을 건너뜁니다.");
    return {
      shouldDispatch: false,
      fields: null,
      scopeInfo,
      plan,
    };
  }

  return {
    shouldDispatch: true,
    fields: buildWorkflowDispatchFields(plan.effectiveOptions, targetSha),
    scopeInfo,
    plan,
  };
}

function printHelp(log = console.log) {
  log(
    [
      "사용법: pnpm run deploy:cloud -- [옵션]",
      "  --plan                  로컬에서만 요청 미리 보기 (--sha와 명시 범위 필요, 인증/원격 접근 없음)",
      "  --status                원격 origin/main SHA, 필수 CI(core·verify), GitHub Environment 및 변경 영역 진단(기본)",
      "  --json                  크로스-LLM 기계 판독용 단일 JSON 브리핑 출력 (`pnpm run deploy:doctor -- --json`, 시크릿 0노출)",
      "  --check-local-oauth     로컬 Wrangler 로그인으로 Worker 버전과 R2 객체 조회 (deploy:doctor)",
      "  --mode <프리셋>         Actions 단일 프리셋 지정 (custom | smart-release | web-only | api-only | dry-run)",
      "  --smart                 변경 영역(webChanged·apiChanged·apexChanged)에 따라 무변경 단위를 안전 건너뛰기/자동 선별",
      "  --base-sha <40자리-sha> 변경 영역 비교 기준 SHA 명시 (생략 시 배포 원장 → 직전 커밋 순으로 자동 탐색)",
      "  --dry-run               실제 배포 없이 클라우드 빌드 + Cloudflare/Onpod 드라이런 워크플로 실행",
      "  --web                   Cloudflare 정적 웹(toonspectrum-web) + R2 에셋 배포",
      "  --apex                  Cloudflare Apex 리다이렉트 Worker 배포",
      "  --api-image             Core API 불변 GHCR 이미지 빌드·발행",
      "  --api-onpod             서울 onpod(toonstudio-api) 이미지 교체 (`--confirm-onpod` 안전 확인 필수, 상시 승인 범위)",
      "  --sync-api-env          GitHub의 ONPOD_API_ENV_JSON을 onpod에 반영 (`--confirm-onpod` 안전 확인 필수, DATABASE_URL 보존, 상시 승인 범위)",
      "  --sync-worker-secrets   정적 Worker 시크릿(CORE_ORIGIN_SECRET·NEIS_API_KEY)도 함께 동기화 (`--web`과 함께)",
      "  --confirm-onpod         서울 onpod 운영 반영 실수 방지 안전 확인 플래그(상시 승인 범위 내 자율 지정 가능)",
      "  --sha <40자리-sha>      대상 origin/main SHA 명시 (생략 시 현재 origin/main 끝 SHA 자동 고정)",
      "  --watch                 워크플로 디스패치 직후 완료될 때까지 실행 상태 추적",
      "  --watch-interval <초>   --watch 폴링 간격(5~60초, 기본 15초)",
    ].join("\n"),
  );
}

export async function printCloudStatus({
  rootDir = ROOT,
  execEnv = buildExecEnv(),
  targetSha = "",
  baseSha = "",
  localOAuth = false,
  json = false,
  log = console.log,
  resolveOriginMainShaImpl = resolveOriginMainSha,
  inspectGitHubEnvironmentStatusImpl = inspectGitHubEnvironmentStatus,
  inspectCommitRequiredGatesImpl = inspectCommitRequiredGates,
  inspectDeployChangeScopeImpl = inspectDeployChangeScope,
  inspectLocalCloudflareOAuthImpl,
  resolveLocalCloudflareAccountIdImpl,
  verifyCloudflareApiTokenImpl = verifyCloudflareApiToken,
} = {}) {
  return printCloudStatusImpl({
    rootDir,
    execEnv,
    targetSha,
    baseSha,
    localOAuth,
    json,
    log,
    resolveOriginMainShaImpl,
    inspectGitHubEnvironmentStatusImpl,
    inspectCommitRequiredGatesImpl,
    inspectDeployChangeScopeImpl,
    inspectLocalCloudflareOAuthImpl,
    resolveLocalCloudflareAccountIdImpl,
    verifyCloudflareApiTokenImpl,
  });
}

function watchWorkflowRunViaRestCurl({
  runId,
  watchIntervalSec,
  rootDir,
  execEnv,
  exec,
  sleepSync = defaultSleepSync,
  maxPolls = 180,
}) {
  const intervalMs = Math.max(5, Number(watchIntervalSec) || 15) * 1000;
  for (let poll = 0; poll < maxPolls; poll += 1) {
    const run = requestGitHubRestViaCurl({
      endpoint: `repos/${GITHUB_REPO_SLUG}/actions/runs/${runId}`,
      rootDir,
      execEnv,
      exec,
    });
    if (run?.status === "completed") {
      if (run.conclusion === "success") return;
      throw new Error(`workflow run ${runId} finished with conclusion=${run.conclusion ?? "unknown"}`);
    }
    sleepSync(intervalMs);
  }
  throw new Error(`workflow run ${runId} watch timed out`);
}

/** 응답에서 받은 실행 ID만 추적한다. 응답 유실 시 배포 요청을 다시 보내지 않는다. */
export function dispatchCloudWorkflow(
  fields,
  {
    watch,
    watchIntervalSec = 15,
    rootDir = ROOT,
    execEnv = buildExecEnv(),
    exec = execFileSync,
    log = console.log,
    sleepSync = defaultSleepSync,
    maxWatchPolls = 180,
  },
) {
  const options = { cwd: rootDir, env: execEnv };
  const workflowUrl = `https://github.com/${GITHUB_REPO_SLUG}/actions/workflows/${CLOUD_DEPLOY_WORKFLOW_FILE}`;
  const dispatchEndpoint = `repos/${GITHUB_REPO_SLUG}/actions/workflows/${CLOUD_DEPLOY_WORKFLOW_FILE}/dispatches`;
  const payload = { ref: "main", inputs: fields };
  let response;
  try {
    const output = exec("gh", [
      "api", "--method", "POST", "-H", `X-GitHub-Api-Version: ${GITHUB_WORKFLOW_API_VERSION}`,
      dispatchEndpoint, "--input", "-",
    ], { ...options, encoding: "utf8", input: JSON.stringify(payload), stdio: ["pipe", "pipe", "pipe"] });
    response = JSON.parse(output);
  } catch (error) {
    if (isTlsCertificateError(error)) {
      try {
        response = requestGitHubRestViaCurl({
          endpoint: dispatchEndpoint,
          method: "POST",
          body: payload,
          rootDir,
          execEnv,
          exec,
        });
      } catch (fallbackError) {
        throw new Error(`[deploy:cloud] 배포 요청 결과를 확인하지 못했습니다. 재실행 전에 실행 기록을 확인하세요. ${workflowUrl}`, {
          cause: fallbackError,
        });
      }
    } else {
      throw new Error(`[deploy:cloud] 배포 요청 결과를 확인하지 못했습니다. 재실행 전에 실행 기록을 확인하세요. ${workflowUrl}`, {
        cause: error,
      });
    }
  }
  const id = response?.workflow_run_id;
  if (!Number.isSafeInteger(id) || id <= 0) {
    throw new Error(`[deploy:cloud] GitHub가 실행 ID를 반환하지 않았습니다. 실행 기록을 확인하세요. ${workflowUrl}`);
  }
  const runUrl = `https://github.com/${GITHUB_REPO_SLUG}/actions/runs/${id}`;
  log(`GitHub Actions 배포 요청 접수 · ${fields.ref} · ${runUrl}`);
  if (watch) {
    try {
      exec(
        "gh",
        ["run", "watch", String(id), "--repo", GITHUB_REPO_SLUG, "--exit-status", "--interval", String(watchIntervalSec)],
        { ...options, stdio: "inherit" },
      );
    } catch (watchError) {
      if (isTlsCertificateError(watchError)) {
        try {
          watchWorkflowRunViaRestCurl({
            runId: id,
            watchIntervalSec,
            rootDir,
            execEnv,
            exec,
            sleepSync,
            maxWatchPolls,
          });
          return runUrl;
        } catch (restWatchError) {
          throw new Error(`[deploy:cloud] 배포 작업의 성공을 확인하지 못했습니다. 현재 상태와 실패 단계를 확인하세요. ${runUrl}`, {
            cause: restWatchError,
          });
        }
      }
      throw new Error(`[deploy:cloud] 배포 작업의 성공을 확인하지 못했습니다. 현재 상태와 실패 단계를 확인하세요. ${runUrl}`, {
        cause: watchError,
      });
    }
  }
  return runUrl;
}

async function main() {
  const options = parseCloudDispatchArgs(process.argv.slice(2));
  if (options.help) {
    printHelp();
    return;
  }

  if (options.offlinePlan) {
    console.log(JSON.stringify(buildOfflineDispatchPlan(options), null, 2));
    return;
  }

  const execEnv = buildExecEnv();
  if (options.status) {
    await printCloudStatus({
      execEnv,
      targetSha: options.sha,
      baseSha: options.baseSha,
      localOAuth: options.localOAuth,
      json: options.json,
    });
    return;
  }

  const originMainSha = resolveOriginMainSha({ execEnv });
  const targetSha = options.sha || originMainSha;
  if (targetSha !== originMainSha) {
    throw new Error(
      `[deploy:cloud] 지정한 SHA(${targetSha})가 현재 origin/main 끝(${originMainSha})과 일치하지 않습니다.`,
    );
  }

  const gateStatus = inspectCommitRequiredGates(targetSha, { execEnv });
  if (!gateStatus.allGreen && !options.dryRun && options.mode !== "dry-run") {
    throw new Error(
      `[deploy:cloud] 대상 SHA(${targetSha})의 필수 CI가 아직 녹색이 아닙니다 (ci.yml main push ${gateStatus.runStatus}, core=${gateStatus.gates.core}, verify=${gateStatus.gates.verify}).`,
    );
  }

  const resolution = resolveSmartDispatchFields(options, targetSha, { execEnv });
  if (!resolution.shouldDispatch || !resolution.fields) {
    return;
  }
  dispatchCloudWorkflow(resolution.fields, {
    watch: options.watch,
    watchIntervalSec: options.watchIntervalSec,
    execEnv,
  });
}

if (process.argv[1] && realpathSync(process.argv[1]) === MODULE_PATH) {
  main().catch((error) => {
    console.error(redactSensitiveText(error instanceof Error ? error.message : String(error)));
    process.exitCode = 1;
  });
}
