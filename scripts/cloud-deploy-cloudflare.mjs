#!/usr/bin/env node
/**
 * GitHub Actions 클라우드 배포용 Cloudflare 정적 웹·R2·Apex 리다이렉트 실행기
 *
 * 비밀값은 절대 출력하지 않으며, 배포 전 원격 활성 버전 ID와 RELEASE_SHA를 조회하여:
 * 1) 롤백 대상 버전을 아티팩트와 Step Summary에 기록하고
 * 2) 동일 40자리 SHA의 중복 배포를 자동 차단하며
 * 3) 배포 직후 /studio 교차 출처 격리 헤더 및 에지 출처 인증(edgeOriginAuth=enforced)을 검증한다.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  GITHUB_DEPLOY_ENVIRONMENT,
  GITHUB_REPO_SLUG,
  ONPOD_CANONICAL_ORIGIN,
  isPlaceholderCredentialValue,
  redactSensitiveText,
} from "./lib/deploy-auth-env.mjs";
import { createWorkerStateReader, isTransientWorkerStateStatus } from "./lib/cloudflare-worker-state-reader.mjs";
import { DEFAULT_WEB_URL } from "./verify-production-post-deploy-smoke.mjs";

const MODULE_PATH = realpathSync(fileURLToPath(import.meta.url));
export const ROOT = resolve(dirname(MODULE_PATH), "..");

const CLOUDFLARE_API = "https://api.cloudflare.com/client/v4";
const STATIC_WORKER_NAME = "toonspectrum-web";
const PRE_CUTOVER_VERSION_PREFIX = "70517470";
const OPTIONAL_ASSET_LANE_ORIGIN_VARS = [
  "B2_PUBLIC_ASSET_ORIGIN",
  "PUBLIC_OPEN_ASSET_ORIGIN",
  "IMAGEKIT_ASSET_ORIGIN",
];
const RETIRED_ASSET_LANE_HOSTS = [
  "vercel.app",
  "onrender.com",
  "supabase.co",
  "neon.tech",
  "oraclecloud.com",
];
const FORBIDDEN_ASSET_LANE_HOST_LABEL = ["o", "c", "i"].join("");

function validateOptionalAssetLaneOrigin(raw, varName) {
  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error(`[cloud-deploy:cloudflare] ${varName}는 유효한 HTTPS 원점 URL이어야 합니다.`);
  }
  const hostname = parsed.hostname.trim().toLowerCase().replace(/\.+$/u, "");
  const isRetiredHost = !hostname
    || RETIRED_ASSET_LANE_HOSTS.some((suffix) => hostname === suffix || hostname.endsWith(`.${suffix}`))
    || hostname.split(".").some((label) =>
      label === FORBIDDEN_ASSET_LANE_HOST_LABEL
      || label.startsWith(`${FORBIDDEN_ASSET_LANE_HOST_LABEL}-`)
      || label.endsWith(`-${FORBIDDEN_ASSET_LANE_HOST_LABEL}`));
  if (
    parsed.protocol !== "https:"
    || parsed.username !== ""
    || parsed.password !== ""
    || parsed.search !== ""
    || parsed.hash !== ""
    || isRetiredHost
  ) {
    throw new Error(`[cloud-deploy:cloudflare] ${varName}에 허용되지 않는 프로토콜·호스트·자격증명·쿼리가 포함되었습니다.`);
  }
  const schemeMatch = /^https:\/\/[^/?#]+(\/[^?#]*)?/iu.exec(raw);
  const rawPath = schemeMatch?.[1] ?? "";
  let decodedPath;
  try {
    decodedPath = decodeURIComponent(rawPath);
  } catch {
    throw new Error(`[cloud-deploy:cloudflare] ${varName} 경로의 퍼센트 인코딩이 올바르지 않습니다.`);
  }
  for (const candidate of [rawPath, decodedPath]) {
    if (!candidate) continue;
    if (candidate.includes("\\") || candidate.includes("//") || candidate.split("/").includes("..")) {
      throw new Error(`[cloud-deploy:cloudflare] ${varName} 경로에 허용되지 않는 상대 경로가 포함되었습니다.`);
    }
  }
  const normalizedPath = parsed.pathname.replace(/\/+$/u, "");
  return `${parsed.origin}${normalizedPath}`;
}

/** 5-Lane 선택형 분산 오리진·라우팅 변수를 검증해 Wrangler --var 인자 배열로 변환한다. */
export function buildOptionalAssetLaneWranglerVars(env = process.env) {
  const args = [];
  for (const varName of OPTIONAL_ASSET_LANE_ORIGIN_VARS) {
    const raw = typeof env?.[varName] === "string" ? env[varName].trim() : "";
    if (!raw) continue;
    args.push("--var", `${varName}:${validateOptionalAssetLaneOrigin(raw, varName)}`);
  }
  const rawRouting = typeof env?.ASSET_LANE_ROUTING_JSON === "string" ? env.ASSET_LANE_ROUTING_JSON.trim() : "";
  if (rawRouting) {
    let parsed;
    try {
      parsed = JSON.parse(rawRouting);
    } catch {
      throw new Error("[cloud-deploy:cloudflare] ASSET_LANE_ROUTING_JSON은 유효한 JSON 객체여야 합니다.");
    }
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error("[cloud-deploy:cloudflare] ASSET_LANE_ROUTING_JSON은 JSON 객체(맵)여야 합니다.");
    }
    args.push("--var", `ASSET_LANE_ROUTING_JSON:${JSON.stringify(parsed)}`);
  }
  return args;
}

function appendStepSummary(lines, env = process.env) {
  const summaryPath = env.GITHUB_STEP_SUMMARY;
  if (!summaryPath) return;
  appendFileSync(summaryPath, `${lines.join("\n")}\n`, "utf8");
}

function appendStepOutput(entries, env = process.env) {
  const outputPath = env.GITHUB_OUTPUT;
  if (!outputPath) return;
  const lines = Object.entries(entries).map(
    ([key, value]) => `${key}=${String(value ?? "").replace(/[\r\n]/gu, " ")}`,
  );
  appendFileSync(outputPath, `${lines.join("\n")}\n`, "utf8");
}

export function parseCloudflareDeployArgs(argv) {
  let unit = "static-web";
  let dryRun = false;
  let syncWorkerSecrets = false;

  for (const arg of argv) {
    if (arg === "--") continue;
    if (arg === "--dry-run") dryRun = true;
    else if (arg === "--sync-worker-secrets") syncWorkerSecrets = true;
    else if (arg.startsWith("--unit=")) unit = arg.slice("--unit=".length);
    else throw new Error("[cloud-deploy:cloudflare] 지원하지 않는 옵션입니다(원문 미출력).");
  }
  if (!["static-web", "apex-redirect"].includes(unit)) {
    throw new Error(`[cloud-deploy:cloudflare] 알 수 없는 배포 단위입니다: ${unit}`);
  }
  return { unit, dryRun, syncWorkerSecrets };
}

export function verifyPrebuiltStaticDist(rootDir, expectedSha) {
  if (!/^[0-9a-f]{40}$/u.test(expectedSha || "")) {
    throw new Error("[cloud-deploy:cloudflare] RELEASE_SHA는 소문자 40자리 16진수 SHA여야 합니다.");
  }
  for (const rel of ["dist/index.html", "dist/.assetsignore", "dist/sw.js", "dist/.vite/build-meta.json"]) {
    if (!existsSync(join(rootDir, rel))) {
      throw new Error(`[cloud-deploy:cloudflare] 사전 빌드 필수 산출물이 누락되었습니다: ${rel}`);
    }
  }
  const meta = JSON.parse(readFileSync(join(rootDir, "dist/.vite/build-meta.json"), "utf8"));
  if (meta?.gitSha !== expectedSha) {
    throw new Error(
      `[cloud-deploy:cloudflare] dist/.vite/build-meta.json의 gitSha(${String(meta?.gitSha ?? "missing")})가 RELEASE_SHA(${expectedSha})와 일치하지 않습니다.`,
    );
  }
  return meta;
}

function extractReleaseShaFromBindings(bindings) {
  if (!Array.isArray(bindings)) return null;
  const releaseShaBinding = bindings.find((b) => b?.name === "RELEASE_SHA" && b?.type === "plain_text");
  const text = typeof releaseShaBinding?.text === "string" ? releaseShaBinding.text.trim() : "";
  return text || null;
}

export async function fetchActiveWorkerState(accountId, apiToken, scriptName = STATIC_WORKER_NAME, fetchImpl = fetch, readOptions) {
  const read = createWorkerStateReader(fetchImpl, { authorization: `Bearer ${apiToken}` }, readOptions);
  const deploymentsRes = await read(
    `${CLOUDFLARE_API}/accounts/${accountId}/workers/scripts/${scriptName}/deployments`,
  );

  if (!deploymentsRes.ok) {
    throw new Error(
      `[cloud-deploy:cloudflare] Cloudflare Worker 배포 이력 조회 실패 (HTTP ${deploymentsRes.status}). CLOUDFLARE_API_TOKEN의 Workers Scripts 권한을 확인하세요.`,
    );
  }

  const deploymentsBody = deploymentsRes.body;
  const latestDeployment = deploymentsBody?.result?.deployments?.[0] ?? null;
  const activeVersionId = latestDeployment?.versions?.[0]?.version_id ?? null;

  // 롤백 직후 /settings는 가장 최근 업로드된 버전의 변수를 반환할 수 있으므로
  // 실제 활성 배포 버전(/versions/{activeVersionId})의 bindings를 우선 조회한다.
  let activeReleaseSha = null;
  if (activeVersionId) {
    const versionRes = await read(
      `${CLOUDFLARE_API}/accounts/${accountId}/workers/scripts/${scriptName}/versions/${activeVersionId}`,
    );
    if (versionRes.ok) {
      const versionBody = versionRes.body;
      activeReleaseSha = extractReleaseShaFromBindings(versionBody?.result?.resources?.bindings)
        ?? extractReleaseShaFromBindings(versionBody?.result?.bindings);
    } else if (isTransientWorkerStateStatus(versionRes.status) || [401, 403].includes(versionRes.status)) {
      // A failed active-version read is not evidence for the latest uploaded settings.
      throw new Error(`[cloud-deploy:cloudflare] Cloudflare 활성 Worker 버전 조회 실패 (HTTP ${versionRes.status}).`);
    }
  }

  if (!activeReleaseSha) {
    const settingsRes = await read(
      `${CLOUDFLARE_API}/accounts/${accountId}/workers/scripts/${scriptName}/settings`,
    );
    if (!settingsRes.ok) {
      throw new Error(
        `[cloud-deploy:cloudflare] Cloudflare Worker 설정 조회 실패 (HTTP ${settingsRes.status}).`,
      );
    }
    const settingsBody = settingsRes.body;
    activeReleaseSha = extractReleaseShaFromBindings(settingsBody?.result?.bindings);
  }

  return {
    deploymentId: latestDeployment?.id ?? null,
    activeVersionId,
    activeReleaseSha,
    activeVersions: (latestDeployment?.versions ?? []).map((version) => ({
      versionId: version.version_id, percentage: version.percentage,
    })),
  };
}

export function assertWorkerState(state) {
  const versionId = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/iu;
  if (!versionId.test(state.activeVersionId ?? "") || !/^[a-f0-9]{40}$/u.test(state.activeReleaseSha ?? "")
    || state.activeVersions?.length !== 1 || state.activeVersions[0].versionId !== state.activeVersionId
    || state.activeVersions[0].percentage !== 100) {
    throw new Error("[cloud-deploy:cloudflare] 운영 SHA·Worker 버전·100% 단일 배포 상태를 확인하지 못했습니다. 롤백 대상을 확인하세요.");
  }
}

export function assertWorkerReleaseTransition(previous, current, releaseSha) {
  assertWorkerState(previous);
  assertWorkerState(current);
  if (current.activeVersionId === previous.activeVersionId || current.activeReleaseSha !== releaseSha) {
    throw new Error("[cloud-deploy:cloudflare] 목표 SHA의 단일 Worker 버전 100% 전환을 확인하지 못했습니다. 롤백 증거를 확인하세요.");
  }
}

export async function verifyLiveStaticWebSmoke(publicBaseUrl = "https://www.toonstudio.cloud", fetchImpl = fetch) {
  const [studioRes, providersRes, capRes] = await Promise.all([
    fetchImpl(`${publicBaseUrl}/studio`, {
      redirect: "manual",
      headers: { accept: "text/html,application/xhtml+xml,*/*;q=0.8" },
    }),
    fetchImpl(`${publicBaseUrl}/api/auth/providers`),
    fetchImpl(`${publicBaseUrl}/api/health/capabilities`),
  ]);

  if (studioRes.status !== 200) {
    await Promise.allSettled([studioRes.body?.cancel?.(), providersRes.body?.cancel?.(), capRes.body?.cancel?.()]);
    throw new Error(`[cloud-deploy:cloudflare] 배포 후 /studio 응답 오류: HTTP ${studioRes.status}`);
  }
  const coop = studioRes.headers.get("cross-origin-opener-policy") || "";
  const coep = studioRes.headers.get("cross-origin-embedder-policy") || "";
  if (coop !== "same-origin" || !["credentialless", "require-corp"].includes(coep)) {
    await Promise.allSettled([studioRes.body?.cancel?.(), providersRes.body?.cancel?.(), capRes.body?.cancel?.()]);
    throw new Error(
      `[cloud-deploy:cloudflare] /studio 교차 출처 격리 헤더 누락 (COOP=${coop || "none"}, COEP=${coep || "none"})`,
    );
  }
  await studioRes.body?.cancel?.();

  if (providersRes.status !== 200) {
    await Promise.allSettled([providersRes.body?.cancel?.(), capRes.body?.cancel?.()]);
    throw new Error(`[cloud-deploy:cloudflare] /api/auth/providers 응답 오류: HTTP ${providersRes.status}`);
  }
  await providersRes.body?.cancel?.();

  if (capRes.status !== 200) {
    await capRes.body?.cancel?.();
    throw new Error(`[cloud-deploy:cloudflare] /api/health/capabilities 응답 오류: HTTP ${capRes.status}`);
  }
  const capBody = await capRes.json();
  if (capBody?.edgeOriginAuth !== "enforced") {
    throw new Error(
      `[cloud-deploy:cloudflare] 에지 출처 인증 상태 불일치: edgeOriginAuth=${String(capBody?.edgeOriginAuth ?? "missing")}`,
    );
  }

  return {
    studioStatus: studioRes.status,
    coop,
    coep,
    providersStatus: providersRes.status,
    edgeOriginAuth: capBody.edgeOriginAuth,
  };
}

function runCommandOrThrow(executable, args, { cwd = ROOT, env = process.env, input } = {}) {
  const result = spawnSync(executable, args, {
    cwd,
    env,
    input,
    stdio: input !== undefined ? ["pipe", "inherit", "inherit"] : "inherit",
  });
  if (result.status !== 0) {
    throw new Error(`[cloud-deploy:cloudflare] 명령 실패 (종료 코드 ${result.status ?? 1}): ${executable}`);
  }
}

function extractHttpStatus(error, outputText = "") {
  if (error && typeof error === "object" && Number.isInteger(error.httpStatus)) {
    return error.httpStatus;
  }
  const source = `${error instanceof Error ? error.message : String(error ?? "")}\n${outputText}`;
  const match = source.match(/\bHTTP\s+(\d{3})\b/iu)
    ?? source.match(/\[code:\s*(\d{3})\]/iu)
    ?? source.match(/\bstatus[:=\s]+(\d{3})\b/iu);
  return match ? Number(match[1]) : null;
}

export function writeCloudflareFailureStepSummary({
  unit = "static-web",
  step = "unknown",
  error,
  rollbackVersionId = null,
  env = process.env,
} = {}) {
  if (!env?.GITHUB_STEP_SUMMARY) return "";
  const safeMessage = redactSensitiveText(error instanceof Error ? error.message : String(error ?? "알 수 없는 오류"))
    .replace(/[\r\n]+/gu, " ")
    .trim();
  const httpStatus = extractHttpStatus(error);
  let remediation = "실패 로그와 GitHub Environment `production-deploy`의 `CLOUDFLARE_API_TOKEN`·`CLOUDFLARE_ACCOUNT_ID`를 확인하세요.";
  if (step === "sync:cloudflare-r2-assets" || step === "verify-r2-permission" || httpStatus === 403) {
    remediation = "CLOUDFLARE_API_TOKEN의 `Workers R2 Storage:Edit`·`Workers Scripts:Edit` 권한을 확인하고 `pnpm run deploy:auth -- --set-cloudflare-token --sync-github` 또는 `pnpm run deploy:auth:sync`로 갱신하세요.";
  } else if (rollbackVersionId) {
    remediation = `직전 정상 버전으로 복구하려면 \`pnpm exec wrangler versions deploy ${rollbackVersionId}@100 --name toonspectrum-web --yes\`를 실행하세요.`;
  }
  const lines = [
    `### ❌ Cloudflare ${unit} 클라우드 배포 실패`,
    `- **실패 단계:** \`${step}\``,
    `- **HTTP 상태:** \`${httpStatus !== null ? String(httpStatus) : "N/A"}\``,
    `- **원인:** ${safeMessage}`,
    `- **조치 방법:** ${remediation}`,
  ];
  appendStepSummary(lines, env);
  return `${lines.join("\n")}\n`;
}

function writeMissingAuthSummary(env = process.env) {
  appendStepSummary(
    [
      "### ❌ Cloudflare 클라우드 배포 중단 (인증 시크릿 미설정)",
      "",
      `GitHub Environment \`${GITHUB_DEPLOY_ENVIRONMENT}\`에 \`CLOUDFLARE_API_TOKEN\` 또는 \`CLOUDFLARE_ACCOUNT_ID\`가 설정되어 있지 않습니다.`,
      "",
      "로컬 PC에서 아래 명령으로 한 번만 등록·동기화하면 이후 로컬 env가 없는 클라우드 환경에서도 바로 배포할 수 있습니다:",
      "```bash",
      "# 1) Workers Scripts:Edit + Workers R2 Storage:Edit 권한 토큰을 표준 입력으로 등록 후 GitHub에 동기화",
      "pnpm run deploy:auth -- --set-cloudflare-token --sync-github",
      "```",
      `또는 저장소 환경 설정(\`https://github.com/${GITHUB_REPO_SLUG}/settings/environments\`)의 \`${GITHUB_DEPLOY_ENVIRONMENT}\`에 \`CLOUDFLARE_API_TOKEN\` Secret을 추가해 주세요.`,
    ],
    env,
  );
}

async function runApexRedirect({ dryRun, env }) {
  runCommandOrThrow("pnpm", ["run", "verify:cloudflare-apex-redirect"], { env });
  if (dryRun) return;

  const token = (env.CLOUDFLARE_API_TOKEN || "").trim();
  const accountId = (env.CLOUDFLARE_ACCOUNT_ID || "").trim();
  if (isPlaceholderCredentialValue(token) || !/^[0-9a-f]{32}$/iu.test(accountId)) {
    writeMissingAuthSummary(env);
    throw new Error("[cloud-deploy:cloudflare] CLOUDFLARE_API_TOKEN 및 CLOUDFLARE_ACCOUNT_ID가 필요합니다.");
  }

  const uploadOut = execFileSync(
    "pnpm",
    ["exec", "wrangler", "versions", "upload", "--config", "deploy/cloudflare-apex-redirect/wrangler.jsonc"],
    { cwd: ROOT, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
  );
  const versionMatch = uploadOut.match(/Worker Version ID:\s*([0-9a-f-]{36})/iu);
  if (!versionMatch) {
    throw new Error("[cloud-deploy:cloudflare] Apex Worker Version ID를 업로드 결과에서 찾지 못했습니다.");
  }
  const newVersionId = versionMatch[1];
  runCommandOrThrow(
    "pnpm",
    [
      "exec",
      "wrangler",
      "versions",
      "deploy",
      `${newVersionId}@100`,
      "--yes",
      "--config",
      "deploy/cloudflare-apex-redirect/wrangler.jsonc",
    ],
    { env },
  );
  appendStepSummary(
    [
      "### ✅ Cloudflare Apex 리다이렉트 Worker 배포 완료",
      `- **신규 활성 Version ID:** \`${newVersionId}\``,
    ],
    env,
  );
}

export async function runStaticWeb({ dryRun, syncWorkerSecrets, env }, {
  rootDir = ROOT, runCommand = runCommandOrThrow, readWorkerState = fetchActiveWorkerState,
  verifySmoke = verifyLiveStaticWebSmoke,
} = {}) {
  const releaseSha = (env.RELEASE_SHA || "").trim();
  const coreOrigin = new URL((env.CORE_API_ORIGIN || ONPOD_CANONICAL_ORIGIN).trim()).origin;

  let activeStep = "init";
  let rollbackVersionId = null;
  try {
    activeStep = "verify-prebuilt-dist";
    verifyPrebuiltStaticDist(rootDir, releaseSha);
    const run = (bin, args, options = {}) => runCommand(bin, args, { cwd: rootDir, env, ...options });
    activeStep = "cloudflare-static-rules";
    run("node", ["scripts/cloudflare-static-rules.mjs", "--check"]);
    activeStep = "verify-static-illustration";
    run("node", ["scripts/verify-static-illustration.mjs", "dist/index.html"]);
    activeStep = "verify-static-service-worker";
    run("node", ["scripts/verify-static-service-worker.mjs"]);

    if (dryRun) {
      activeStep = "sync:cloudflare-r2-assets:dry-run";
      run("pnpm", ["run", "sync:cloudflare-r2-assets:dry-run"]);
      activeStep = "wrangler-deploy:dry-run";
      const optionalAssetLaneVars = buildOptionalAssetLaneWranglerVars(env);
      run(
        "pnpm",
        [
          "exec",
          "wrangler",
          "deploy",
          "--dry-run",
          "--config",
          "deploy/cloudflare-static/wrangler.jsonc",
          "--var",
          `CORE_API_ORIGIN:${coreOrigin}`,
          "--var",
          `RELEASE_SHA:${releaseSha}`,
          ...optionalAssetLaneVars,
        ],
        { env },
      );
      appendStepSummary(
        [
          "### ✅ Cloudflare 정적 웹 + R2 클라우드 드라이런 통과",
          `- **검증 SHA:** \`${releaseSha}\``,
          `- **대상 Core API Origin:** \`${coreOrigin}\``,
          "- **실제 운영 배포 여부:** 미실행 (`deployed: false`)",
        ],
        env,
      );
      return;
    }

    activeStep = "auth-config";
    const token = (env.CLOUDFLARE_API_TOKEN || "").trim();
    const accountId = (env.CLOUDFLARE_ACCOUNT_ID || "").trim();
    if (isPlaceholderCredentialValue(token) || !/^[0-9a-f]{32}$/iu.test(accountId)) {
      writeMissingAuthSummary(env);
      const authError = new Error("[cloud-deploy:cloudflare] CLOUDFLARE_API_TOKEN 및 CLOUDFLARE_ACCOUNT_ID가 필요합니다.");
      authError.failureSummaryWritten = true;
      throw authError;
    }

    activeStep = "read-worker-state";
    const remoteState = await readWorkerState(accountId, token, STATIC_WORKER_NAME);
    rollbackVersionId = remoteState.activeVersionId ?? null;
    if (remoteState.activeReleaseSha && remoteState.activeReleaseSha === releaseSha) {
      throw new Error(
        `[cloud-deploy:cloudflare] 동일 SHA 중복 배포 차단: ${STATIC_WORKER_NAME}에 이미 RELEASE_SHA=${releaseSha}가 활성 배포되어 있습니다.`,
      );
    }
    if (remoteState.activeVersionId?.startsWith(PRE_CUTOVER_VERSION_PREFIX)) {
      throw new Error("[cloud-deploy:cloudflare] 컷오버 이전 Worker 버전이 감지되어 배포를 중단합니다.");
    }

    assertWorkerState(remoteState);
    const artifactDir = join(rootDir, "artifacts/cloud-deploy");
    mkdirSync(artifactDir, { recursive: true });
    writeFileSync(
      join(artifactDir, "cloudflare-rollback.json"),
      `${JSON.stringify(
        {
          unit: STATIC_WORKER_NAME,
          targetReleaseSha: releaseSha,
          previousVersionId: remoteState.activeVersionId,
          previousReleaseSha: remoteState.activeReleaseSha,
          recordedAt: new Date().toISOString(),
        },
        null,
        2,
      )}\n`,
      "utf8",
    );

    const transitionArgs = ["--dist", join(rootDir, "dist"), "--sha", releaseSha,
      "--snapshot", join(artifactDir, "web-before.json")];
    activeStep = "verify-web-release-transition:capture";
    run("node", ["scripts/verify-web-release-transition.mjs", "capture", ...transitionArgs,
      "--previous-sha", remoteState.activeReleaseSha, "--report", join(artifactDir, "web-capture.json")]);

    if (syncWorkerSecrets) {
      activeStep = "wrangler-secret-put";
      const originSecret = (env.CORE_ORIGIN_SECRET || "").trim();
      if (!isPlaceholderCredentialValue(originSecret) && Buffer.byteLength(originSecret, "utf8") >= 32) {
        run(
          "pnpm",
          ["exec", "wrangler", "secret", "put", "CORE_ORIGIN_SECRET", "--config", "deploy/cloudflare-static/wrangler.jsonc"],
          { env, input: originSecret },
        );
      }
      const neisKey = (env.NEIS_API_KEY || "").trim();
      if (!isPlaceholderCredentialValue(neisKey)) {
        run(
          "pnpm",
          ["exec", "wrangler", "secret", "put", "NEIS_API_KEY", "--config", "deploy/cloudflare-static/wrangler.jsonc"],
          { env, input: neisKey },
        );
      }
    }

    activeStep = "sync:cloudflare-r2-assets";
    const r2SyncEnv = (env.TOONSTUDIO_R2_LIVE_EDGE_ORIGIN || "").trim()
      ? env
      : { ...env, TOONSTUDIO_R2_LIVE_EDGE_ORIGIN: DEFAULT_WEB_URL };
    run("pnpm", ["run", "sync:cloudflare-r2-assets"], { env: r2SyncEnv });
    activeStep = "wrangler-deploy";
    const optionalAssetLaneVars = buildOptionalAssetLaneWranglerVars(env);
    run(
      "pnpm",
      [
        "exec",
        "wrangler",
        "deploy",
        "--config",
        "deploy/cloudflare-static/wrangler.jsonc",
        "--var",
        `CORE_API_ORIGIN:${coreOrigin}`,
        "--var",
        `RELEASE_SHA:${releaseSha}`,
        ...optionalAssetLaneVars,
      ],
      { env },
    );

    activeStep = "verify-worker-release-transition";
    const postDeployState = await readWorkerState(accountId, token, STATIC_WORKER_NAME);
    // 원격 상태 불일치도 사후 HTTP 검사와 같은 증거 보관 정책으로 남긴다.
    writeFileSync(join(artifactDir, "web-worker-state.json"), `${JSON.stringify({
      targetReleaseSha: releaseSha, previous: remoteState, current: postDeployState,
    }, null, 2)}\n`, "utf8");
    assertWorkerReleaseTransition(remoteState, postDeployState, releaseSha);
    run("node", ["scripts/verify-web-release-transition.mjs", "verify", ...transitionArgs,
      "--report", join(artifactDir, "web-transition.json")]);

    activeStep = "post-deploy-smoke";
    const smoke = await verifySmoke(DEFAULT_WEB_URL);

    appendStepOutput(
      {
        web_sha: releaseSha,
        worker_version_id: postDeployState.activeVersionId ?? "",
        previous_worker_version_id: remoteState.activeVersionId ?? "",
      },
      env,
    );

    appendStepSummary(
      [
        "### ✅ Cloudflare 정적 웹 + R2 운영 배포 및 사후 스모크 완료",
        `- **승인·반영 SHA (\`RELEASE_SHA\`):** \`${releaseSha}\``,
        `- **신규 활성 Worker Version ID:** \`${postDeployState.activeVersionId ?? "확인 필요"}\``,
        `- **직전 정상 롤백 대상 Version ID:** \`${remoteState.activeVersionId ?? "미기록"}\` (복구 명령: \`pnpm exec wrangler versions deploy ${remoteState.activeVersionId ?? "<version-id>"}@100 --name toonspectrum-web --yes\`)`,
        `- **사후 스모크:** \`/studio\` HTTP ${smoke.studioStatus} (\`COOP=${smoke.coop}\`, \`COEP=${smoke.coep}\`), \`/api/auth/providers\` HTTP ${smoke.providersStatus}, \`edgeOriginAuth=${smoke.edgeOriginAuth}\``,
        "- **웹 전환 검사:** 승인 SHA·SW/manifest·신규/이전 JS/CSS 바이트 및 누락 자산 404 검증 통과. 브라우저·원고 복원 검증은 별도입니다.",
      ],
      env,
    );
  } catch (error) {
    if (error && typeof error === "object" && !error.step) {
      error.step = activeStep;
    }
    if (error && typeof error === "object" && !error.rollbackVersionId && rollbackVersionId) {
      error.rollbackVersionId = rollbackVersionId;
    }
    if (!(error && typeof error === "object" && error.failureSummaryWritten)) {
      writeCloudflareFailureStepSummary({
        unit: "static-web",
        step: activeStep,
        error,
        rollbackVersionId,
        env,
      });
      if (error && typeof error === "object") {
        error.failureSummaryWritten = true;
      }
    }
    throw error;
  }
}

async function main() {
  const options = parseCloudflareDeployArgs(process.argv.slice(2));
  if (options.unit === "apex-redirect") {
    try {
      await runApexRedirect({ dryRun: options.dryRun, env: process.env });
    } catch (error) {
      if (!(error && typeof error === "object" && error.failureSummaryWritten)) {
        writeCloudflareFailureStepSummary({
          unit: "apex-redirect",
          step: (error && typeof error === "object" && typeof error.step === "string") ? error.step : "apex-redirect",
          error,
          env: process.env,
        });
        if (error && typeof error === "object") error.failureSummaryWritten = true;
      }
      throw error;
    }
    return;
  }
  await runStaticWeb({
    dryRun: options.dryRun,
    syncWorkerSecrets: options.syncWorkerSecrets,
    env: process.env,
  });
}

if (process.argv[1] && realpathSync(process.argv[1]) === MODULE_PATH) {
  main().catch((error) => {
    if (!(error && typeof error === "object" && error.failureSummaryWritten)) {
      writeCloudflareFailureStepSummary({
        unit: "cloudflare",
        step: (error && typeof error === "object" && typeof error.step === "string") ? error.step : "cli",
        error,
        rollbackVersionId: (error && typeof error === "object" && typeof error.rollbackVersionId === "string")
          ? error.rollbackVersionId
          : null,
        env: process.env,
      });
    }
    console.error(redactSensitiveText(error instanceof Error ? error.message : String(error)));
    process.exitCode = 1;
  });
}
