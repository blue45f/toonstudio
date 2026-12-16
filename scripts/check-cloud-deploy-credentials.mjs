import { appendFileSync, realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { GITHUB_REPO_SLUG, redactSensitiveText } from "./lib/deploy-auth-env.mjs";

export const DEFAULT_CLOUDFLARE_R2_BUCKET = "toonspectrum-public-assets";
const CLOUDFLARE_API = "https://api.cloudflare.com/client/v4";

const GROUPS = {
  cloudflare: [
    ["HAS_CLOUDFLARE_ACCOUNT_ID", "CLOUDFLARE_ACCOUNT_ID"],
    ["HAS_CLOUDFLARE_API_TOKEN", "CLOUDFLARE_API_TOKEN"],
  ],
  onpod: [["HAS_ONPOD_DEPLOY_TOKEN", "ONPOD_DEPLOY_TOKEN"]],
};

const REMEDIATION_BY_TARGET = {
  cloudflare: [
    "`CLOUDFLARE_ACCOUNT_ID`(32자리) 및 `Workers Scripts:Edit` + `Workers R2 Storage:Edit` 권한이 있는 `CLOUDFLARE_API_TOKEN`을 확인하세요.",
    "로컬 동기화: `pnpm run deploy:auth -- --set-cloudflare-token --sync-github` 또는 `pnpm run deploy:auth:sync`",
  ].join(" "),
  onpod: [
    "`ONPOD_DEPLOY_TOKEN` 및 필요 시 `ONPOD_API_ENV_JSON` 설정을 확인하세요.",
    "로컬 동기화: `pnpm run deploy:auth:sync`",
  ].join(" "),
};

export function requiredCloudDeploymentInputs(target, env = {}) {
  const baseGroups = GROUPS[target];
  if (!baseGroups) throw new Error(`알 수 없는 대상: ${target}`);
  const groups = [...baseGroups];
  if (target === "onpod") {
    const syncFlag = String(env.SYNC_API_ENV ?? env.ONPOD_SYNC_API_ENV ?? "").trim().toLowerCase();
    if (syncFlag !== "true" && syncFlag !== "false") {
      throw new Error("onpod 확인 시 환경 동기화 여부(SYNC_API_ENV)는 'true' 또는 'false'여야 합니다.");
    }
    if (syncFlag === "true") {
      groups.push(["HAS_ONPOD_API_ENV_JSON", "ONPOD_API_ENV_JSON"]);
    }
  }
  const missing = [];
  for (const names of groups) {
    const hasNonSecretFlag = names.some((name) => name.startsWith("HAS_"));
    const present = names.some((name) => {
      const value = env[name];
      if (!value) return false;
      return name.startsWith("HAS_") ? value === "true" : String(value).trim().length > 0;
    });
    if (!present) missing.push(names.find((name) => !name.startsWith("HAS_")) || names[0]);
    else if (hasNonSecretFlag && env[names[0]] === "false") {
      missing.push(names[1] || names[0]);
    }
  }
  return missing;
}

export function extractHttpStatusFromError(error) {
  if (error && typeof error === "object" && Number.isInteger(error.httpStatus)) {
    return error.httpStatus;
  }
  const message = error instanceof Error ? error.message : String(error ?? "");
  const match = message.match(/\bHTTP\s+(\d{3})\b/iu) ?? message.match(/\bstatus[:=\s]+(\d{3})\b/iu);
  return match ? Number(match[1]) : null;
}

export function writeCredentialFailureStepSummary({
  step = "check-cloud-deploy-credentials",
  target = "cloudflare",
  error,
  env = process.env,
} = {}) {
  const summaryPath = env?.GITHUB_STEP_SUMMARY;
  if (!summaryPath) return "";
  const rawMessage = error instanceof Error ? error.message : String(error ?? "알 수 없는 오류");
  const safeMessage = redactSensitiveText(rawMessage).replace(/[\r\n]+/gu, " ").trim();
  const httpStatus = extractHttpStatusFromError(error);
  const remediation = (error && typeof error === "object" && typeof error.remediation === "string")
    ? error.remediation
    : (REMEDIATION_BY_TARGET[target] ?? `\`https://github.com/${GITHUB_REPO_SLUG}/settings/environments\`에서 배포 자격증명을 확인하세요.`);
  const lines = [
    "### ❌ 클라우드 배포 사전 인증·권한 검증 실패",
    `- **실패 단계:** \`${step}\``,
    `- **대상:** \`${target}\``,
    `- **HTTP 상태:** \`${httpStatus !== null ? String(httpStatus) : "N/A (사전 설정 검증)"}\``,
    `- **원인:** ${safeMessage}`,
    `- **조치 방법:** ${remediation}`,
  ];
  const block = `${lines.join("\n")}\n`;
  appendFileSync(summaryPath, block, "utf8");
  return block;
}

function scrubToken(text, token) {
  const safe = redactSensitiveText(String(text ?? ""));
  return token ? safe.split(token).join("[REDACTED]") : safe;
}

/**
 * Cloudflare R2 버킷 접근 사전 검증.
 * 비파괴 Read 프로브(`GET .../objects?per_page=1`)로 토큰 유효성과 읽기 권한을 빠르게 확인하며,
 * 실제 에셋 업로드(`sync:cloudflare-r2-assets`)에는 쓰기 권한(`Workers R2 Storage:Edit`)이 필요합니다.
 * Read 전용 토큰은 이 사전 검증을 통과하더라도 업로드 단계에서 403이 발생할 수 있습니다.
 */
export async function verifyCloudflareR2BucketPermission({
  accountId = "",
  apiToken = "",
  bucket = DEFAULT_CLOUDFLARE_R2_BUCKET,
  fetchImpl = fetch,
} = {}) {
  const cleanAccountId = String(accountId || "").trim();
  const cleanToken = String(apiToken || "").trim();
  if (!/^[0-9a-f]{32}$/iu.test(cleanAccountId) || !cleanToken) {
    const error = new Error(
      "R2 사전 권한 검증을 위해 32자리 CLOUDFLARE_ACCOUNT_ID와 CLOUDFLARE_API_TOKEN 값이 필요합니다.",
    );
    error.step = "verify-cloudflare-r2-precheck";
    error.remediation = REMEDIATION_BY_TARGET.cloudflare;
    throw error;
  }

  const endpoint = `${CLOUDFLARE_API}/accounts/${cleanAccountId}/r2/buckets/${encodeURIComponent(bucket)}/objects?per_page=1`;
  let response;
  try {
    response = await fetchImpl(endpoint, {
      method: "GET",
      headers: { authorization: `Bearer ${cleanToken}` },
    });
  } catch (networkError) {
    const error = new Error(
      `Cloudflare R2(${bucket}) API 연결 실패: ${scrubToken(networkError instanceof Error ? networkError.message : networkError, cleanToken)}`,
      { cause: networkError },
    );
    error.step = "verify-cloudflare-r2-precheck";
    error.remediation = "네트워크 상태 및 Cloudflare API 접근 가능 여부를 확인한 뒤 다시 시도하세요.";
    throw error;
  }

  const body = await response.json().catch(() => null);

  if (!response.ok || body?.success === false) {
    const apiCode = body?.errors?.[0]?.code ?? null;
    const apiMsg = body?.errors?.[0]?.message ?? "";
    const detail = [
      `HTTP ${response.status}`,
      apiCode !== null ? `code=${apiCode}` : "",
      apiMsg ? scrubToken(apiMsg, cleanToken) : "",
    ].filter(Boolean).join(", ");
    const error = new Error(
      `Cloudflare R2(${bucket}) 버킷 읽기 사전 검증 실패 (${detail}).`,
    );
    error.step = "verify-cloudflare-r2-precheck";
    error.httpStatus = response.status;
    error.remediation = response.status === 403 || response.status === 401
      ? `이 사전 검증은 비파괴 R2 Read 프로브(\`GET objects\`)를 수행하며, 실제 에셋 업로드에는 \`Workers R2 Storage:Edit\`(Write, 버킷 \`${bucket}\`) 권한이 필요합니다. Read 권한조차 거부되었거나 토큰이 만료되었으니 \`Workers R2 Storage:Edit\` 범위로 갱신하세요. ${REMEDIATION_BY_TARGET.cloudflare}`
      : `Cloudflare R2 버킷(\`${bucket}\`) 존재 여부 및 토큰 권한(읽기 프로브 + 업로드용 \`Workers R2 Storage:Edit\`)을 확인하세요.`;
    throw error;
  }

  return { ok: true, status: response.status, bucket, probeScope: "read" };
}

function parseArgs(argv) {
  let target = "";
  let verifyR2 = process.env.VERIFY_CLOUDFLARE_R2 === "true";
  let r2Bucket = DEFAULT_CLOUDFLARE_R2_BUCKET;
  for (const arg of argv) {
    if (arg === "--verify-r2") verifyR2 = true;
    else if (arg.startsWith("--r2-bucket=")) r2Bucket = arg.slice("--r2-bucket=".length) || DEFAULT_CLOUDFLARE_R2_BUCKET;
    else if (!arg.startsWith("-") && !target) target = arg;
  }
  return { target, verifyR2, r2Bucket };
}

async function runCli(argv = process.argv.slice(2), env = process.env) {
  const { target, verifyR2, r2Bucket } = parseArgs(argv);
  const resolvedTarget = target || "unknown";
  let step = "check-cloud-deploy-credentials";
  try {
    const missing = requiredCloudDeploymentInputs(target, env);
    if (missing.length > 0) {
      const error = new Error(`필수 클라우드 배포 설정 누락 (${target}): ${missing.join(", ")}`);
      error.step = step;
      error.remediation = REMEDIATION_BY_TARGET[target] ?? REMEDIATION_BY_TARGET.cloudflare;
      throw error;
    }
    if (target === "cloudflare" && verifyR2) {
      step = "verify-cloudflare-r2-precheck";
      await verifyCloudflareR2BucketPermission({
        accountId: env.CLOUDFLARE_ACCOUNT_ID,
        apiToken: env.CLOUDFLARE_API_TOKEN,
        bucket: r2Bucket,
      });
    }
  } catch (error) {
    const failStep = (error && typeof error === "object" && typeof error.step === "string") ? error.step : step;
    writeCredentialFailureStepSummary({ step: failStep, target: resolvedTarget, error, env });
    process.stderr.write(`${redactSensitiveText(error instanceof Error ? error.message : String(error))}\n`);
    process.exitCode = 1;
  }
}

const currentFile = realpathSync(fileURLToPath(import.meta.url));
if (process.argv[1] && realpathSync(process.argv[1]) === currentFile) {
  await runCli();
}
