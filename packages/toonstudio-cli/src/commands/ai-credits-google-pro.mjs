/**
 * `toonstudio ai-credits` Google AI Pro 혜택 · gflow/gcloud CLI · 로컬 `.env.infrastructure.local` 마스킹 진단 모듈.
 *
 * 보안 불변식:
 * - API 키·토큰·자격증명 원문은 메모리 객체에조차 저장·반환·출력하지 않는다.
 * - `.env.infrastructure.local` 파싱 결과는 `{ [key]: true }` 불리언 맵만 반환하고, 상태는 `"<SET>"` / `"<MISSING>"`만 허용한다.
 */

import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import {
  LOCAL_INFRA_ENV_FILENAME,
  hasSecretAtLeast32Bytes,
} from "./ai-credits-key-kinds.mjs";
import { readTrimmedEnv } from "./ai-credits-probes.mjs";

const MASK_SET = "<SET>";
const MASK_MISSING = "<MISSING>";
const FORBIDDEN_OBJECT_KEYS = new Set(["__proto__", "constructor", "prototype"]);
const GOOGLE_DRIVE_CLIENT_ID_KEYS = Object.freeze([
  "GOOGLE_DRIVE_OAUTH_CLIENT_ID",
  "ONPOD_API_ENV_GOOGLE_DRIVE_OAUTH_CLIENT_ID",
  "GOOGLE_OAUTH_CLIENT_ID",
  "ONPOD_API_ENV_GOOGLE_OAUTH_CLIENT_ID",
]);
const GOOGLE_DRIVE_CLIENT_SECRET_KEYS = Object.freeze([
  "GOOGLE_DRIVE_OAUTH_CLIENT_SECRET",
  "ONPOD_API_ENV_GOOGLE_DRIVE_OAUTH_CLIENT_SECRET",
  "GOOGLE_OAUTH_CLIENT_SECRET",
  "ONPOD_API_ENV_GOOGLE_OAUTH_CLIENT_SECRET",
]);
const GOOGLE_DRIVE_STATE_SECRET_GROUPS = Object.freeze([
  Object.freeze([
    "PERSONAL_CLOUD_OAUTH_STATE_SECRET",
    "ONPOD_API_ENV_PERSONAL_CLOUD_OAUTH_STATE_SECRET",
  ]),
  Object.freeze([
    "AUTH_STATE_SECRET",
    "ONPOD_API_ENV_AUTH_STATE_SECRET",
  ]),
]);
const GOOGLE_DRIVE_TOKEN_KEY_GROUPS = Object.freeze([
  Object.freeze([
    "PERSONAL_CLOUD_TOKEN_ENCRYPTION_KEY",
    "ONPOD_API_ENV_PERSONAL_CLOUD_TOKEN_ENCRYPTION_KEY",
  ]),
]);
const EXPIRY_PRIORITY_SUMMARY_KO =
  "일일 리셋(Cloudflare·Gemini 무료) → 월간 소멸(Google Flow·AI Studio 95% 차단선) → 보유 잔액(Claude·Meshy) → 로컬 ₩0(Ollama·GPU 브리지)";

export { LOCAL_INFRA_ENV_FILENAME };
export const AI_STUDIO_SAFETY_CUTOFF_PERCENT = 95;

export const GOOGLE_PRO_EXPIRY_PRIORITY_ORDER = Object.freeze([
  Object.freeze({
    rank: 1,
    id: "daily-reset",
    cycleKo: "일일 리셋 (매일 00:00 UTC)",
    providersKo: "Cloudflare Workers AI 무료 뉴런 · Google Gemini 무료 일일 할당",
    ruleKo: "매일 자정(UTC) 초기화되는 무료 일일 풀을 최우선으로 사용해 당일 소멸을 막습니다.",
  }),
  Object.freeze({
    rank: 2,
    id: "monthly-expiring",
    cycleKo: "월간 소멸 (이월 불가)",
    providersKo: "Google Flow 월간 크레딧 · Google AI Studio 월간 개발자 크레딧(95% 차단선) · NotebookLM Plus · Whisk",
    ruleKo: "월말 이월 없이 소멸하는 Google AI Pro 혜택을 95% 안전 차단선 안에서 계획 배분합니다.",
  }),
  Object.freeze({
    rank: 3,
    id: "retained-balance",
    cycleKo: "보유 잔액 (충전·워크스페이스)",
    providersKo: "Anthropic Claude 보유 크레딧 · Meshy 3D 보유 크레딧 · OpenAI 키",
    ruleKo: "일일·월간 무료 풀이 부족할 때만 보유 크레딧을 사용하며, 잔액이 없는 슬롯은 건너뜁니다.",
  }),
  Object.freeze({
    rank: 4,
    id: "local-zero-cost",
    cycleKo: "로컬 ₩0 영구 폴백",
    providersKo: "Ollama · ComfyUI · ToonStudio 로컬 GPU 브리지 · WebGPU/WASM",
    ruleKo: "클라우드 무료·크레딧 소진 후 오프라인 로컬 런타임으로 비용 ₩0 작업을 이어갑니다.",
  }),
]);

/** `.env` 우변이 비어 있지 않은지 불리언으로만 판별한다(값 원문은 저장·반환 금지). */
function hasNonEmptyDotEnvValue(rawValue) {
  const trimmed = rawValue.trim();
  if (trimmed.length === 0 || trimmed.startsWith("#")) return false;
  const firstChar = trimmed[0];
  if (firstChar === "\"" || firstChar === "'") {
    let closeIndex = -1;
    for (let idx = 1; idx < trimmed.length; idx += 1) {
      if (trimmed[idx] === "\\" && firstChar === "\"") {
        idx += 1;
        continue;
      }
      if (trimmed[idx] === firstChar) {
        closeIndex = idx;
        break;
      }
    }
    const inner = closeIndex >= 0 ? trimmed.slice(1, closeIndex) : trimmed.slice(1);
    return inner.trim().length > 0;
  }
  return trimmed.replace(/\s+#.*$/u, "").trim().length > 0;
}

/**
 * `.env` 텍스트에서 주석·빈 줄을 제외하고 `KEY=non-empty`만 `{ [key]: true }` 맵으로 반환한다.
 * @param {string} rawText
 * @returns {Record<string, true>}
 */
export function parseDotEnvKeyPresence(rawText) {
  if (typeof rawText !== "string" || rawText.length === 0) return {};
  /** @type {Record<string, true>} */
  const presence = {};
  const lines = rawText.split(/\r?\n/u);
  for (let i = 0; i < lines.length; i += 1) {
    const line = (i === 0 ? lines[i].replace(/^\uFEFF/u, "") : lines[i]).trim();
    if (line.length === 0 || line.startsWith("#")) continue;
    const match = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=(.*)$/u.exec(line);
    if (!match || FORBIDDEN_OBJECT_KEYS.has(match[1])) continue;
    if (hasNonEmptyDotEnvValue(match[2])) {
      presence[match[1]] = true;
    } else {
      delete presence[match[1]];
    }
  }
  return presence;
}

/**
 * `cwd`의 `.env.infrastructure.local` 키 존재 여부(`{ [key]: true }`)만 안전하게 읽는다.
 * @param {string | undefined} cwd
 * @returns {Record<string, true>}
 */
export function readLocalInfraEnvPresence(cwd) {
  if (typeof cwd !== "string" || cwd.trim().length === 0) return {};
  const envPath = join(cwd, LOCAL_INFRA_ENV_FILENAME);
  try {
    if (!statSync(envPath).isFile()) return {};
    return parseDotEnvKeyPresence(readFileSync(envPath, "utf8"));
  } catch {
    return {};
  }
}

/** 프로세스 `env`와 로컬 `.env.infrastructure.local` 키 존재 맵을 합쳐 설정 여부를 판정한다. */
export function hasMergedEnvKey(env, localEnvPresence, key) {
  return readTrimmedEnv(env, key).length > 0 || localEnvPresence?.[key] === true;
}

/** 병합된 환경 키 상태를 `<SET>` 또는 `<MISSING>`으로만 마스킹한다. */
export function maskMergedEnvStatus(env, localEnvPresence, key) {
  return hasMergedEnvKey(env, localEnvPresence, key) ? MASK_SET : MASK_MISSING;
}

/**
 * Google AI Pro 혜택 · `gflow`/`gcloud` CLI · `.env.infrastructure.local` 마스킹 상태 및
 * 소멸 우선순위 체크리스트 리포트를 순수하게 생성한다.
 * @param {{
 *   env?: Record<string, string | undefined>;
 *   localEnvPresence?: Record<string, true>;
 *   localEnvKeyKinds?: Record<string, string>;
 *   cliAvailability?: Record<string, { installed: boolean }>;
 *   localEnvIncluded?: boolean;
 * }} [input]
 */
export function buildGoogleAiProPerksReport(input = {}) {
  const env = input.env ?? {};
  const localEnvPresence = input.localEnvPresence ?? {};
  const localEnvKeyKinds = input.localEnvKeyKinds ?? {};
  const cliAvailability = input.cliAvailability ?? {};
  const detectedKeyCount = Object.keys(localEnvPresence).length;
  const localEnvIncluded = Boolean(input.localEnvIncluded || detectedKeyCount > 0);
  const hasKey = (key) => hasMergedEnvKey(env, localEnvPresence, key);
  const hasAny = (keys) => keys.some((key) => hasKey(key));
  const maskKey = (key) => maskMergedEnvStatus(env, localEnvPresence, key);
  const maskDirectOrOnpodKey = (key) => (hasAny([key, `ONPOD_API_ENV_${key}`]) ? MASK_SET : MASK_MISSING);

  const gflowCliInstalled = Boolean(cliAvailability.gflow?.installed);
  const gcloudCliInstalled = Boolean(cliAvailability.gcloud?.installed);
  const flowKeyConfigured = hasAny(["GOOGLE_FLOW_API_KEY", "GEMINI_API_KEY"]);
  const googleFlowReady = gflowCliInstalled || flowKeyConfigured;
  const googleFlow = {
    id: "google-flow",
    labelKo: "Google Flow (월간 크레딧 · gflow CLI)",
    gflowCliInstalled,
    gflowCliStatus: gflowCliInstalled ? MASK_SET : MASK_MISSING,
    authCommand: "gflow auth login",
    envStatus: {
      GOOGLE_FLOW_API_KEY: maskKey("GOOGLE_FLOW_API_KEY"),
      GEMINI_API_KEY: maskKey("GEMINI_API_KEY"),
    },
    ready: googleFlowReady,
    status: googleFlowReady ? MASK_SET : MASK_MISSING,
    noteKo: gflowCliInstalled
      ? "gflow CLI가 설치되어 있습니다. 세션 갱신 시 `gflow auth login`을 실행해 월간 Flow 크레딧을 사용하세요."
      : flowKeyConfigured
        ? "Flow/Gemini 키는 <SET>이나 `gflow` CLI가 미설치입니다. 로컬 자동화 전 `gflow` 설치 후 `gflow auth login`을 진행하세요."
        : "`gflow` CLI와 GOOGLE_FLOW_API_KEY/GEMINI_API_KEY가 모두 <MISSING>입니다. `gflow` 설치 후 `gflow auth login`으로 연결하세요.",
  };

  const aiStudioKeyConfigured = hasAny(["GEMINI_API_KEY", "ONPOD_API_ENV_GEMINI_TTS_API_KEY"]);
  const aiStudioAndCloud = {
    id: "google-ai-studio-cloud",
    labelKo: "Google AI Studio · Cloud 개발자 크레딧",
    gcloudCliInstalled,
    gcloudCliStatus: gcloudCliInstalled ? MASK_SET : MASK_MISSING,
    safetyCutoffPercent: AI_STUDIO_SAFETY_CUTOFF_PERCENT,
    envStatus: {
      GEMINI_API_KEY: maskKey("GEMINI_API_KEY"),
      ONPOD_API_ENV_GEMINI_TTS_API_KEY: maskKey("ONPOD_API_ENV_GEMINI_TTS_API_KEY"),
    },
    ready: aiStudioKeyConfigured,
    status: aiStudioKeyConfigured ? MASK_SET : MASK_MISSING,
    noteKo: gcloudCliInstalled && aiStudioKeyConfigured
      ? "gcloud CLI와 Gemini API 키가 준비되었습니다. 월간 개발자 크레딧은 95% 안전 차단선(5% 여유 버퍼) 안에서 비전 QA·TTS 리허설에 배분하세요."
      : aiStudioKeyConfigured
        ? "Gemini API 키가 <SET> 상태입니다(gcloud CLI 미설치). AI Studio 월간 크레딧은 95% 안전 차단선 안에서 사용해 초과 과금을 막으세요."
        : gcloudCliInstalled
          ? "gcloud CLI는 설치됨(<SET>)이나 GEMINI_API_KEY / ONPOD_API_ENV_GEMINI_TTS_API_KEY가 <MISSING>입니다. 키 연결 후 95% 안전 차단선 안에서 운용하세요."
          : "gcloud CLI와 AI Studio 키가 모두 <MISSING>입니다. GEMINI_API_KEY 설정 후 95% 안전 차단선 안에서 월간 크레딧을 배분하세요.",
  };

  const driveClientIdReady = hasAny(GOOGLE_DRIVE_CLIENT_ID_KEYS);
  const driveClientSecretReady = hasAny(GOOGLE_DRIVE_CLIENT_SECRET_KEYS);
  const driveStateSecretReady = hasSecretAtLeast32Bytes(
    env,
    localEnvPresence,
    localEnvKeyKinds,
    GOOGLE_DRIVE_STATE_SECRET_GROUPS,
  );
  const driveTokenKeyReady = hasSecretAtLeast32Bytes(
    env,
    localEnvPresence,
    localEnvKeyKinds,
    GOOGLE_DRIVE_TOKEN_KEY_GROUPS,
  );
  const driveMissing = [];
  if (!driveClientIdReady) driveMissing.push("client-id");
  if (!driveClientSecretReady) driveMissing.push("client-secret");
  if (!driveStateSecretReady) driveMissing.push("state-secret");
  if (!driveTokenKeyReady) driveMissing.push("token-encryption-key");
  const driveBackupConfigured = driveMissing.length === 0;
  const driveBackupReason = driveBackupConfigured ? null : `missing-${driveMissing.join("+")}`;

  const googleDriveBackup = {
    id: "google-drive-backup",
    labelKo: "Google Drive 개인 클라우드 백업",
    configContract: "personalCloudProviderConfig('google-drive')",
    requiredEnvGroups: {
      clientId: ["GOOGLE_DRIVE_OAUTH_CLIENT_ID", "GOOGLE_OAUTH_CLIENT_ID"],
      clientSecret: ["GOOGLE_DRIVE_OAUTH_CLIENT_SECRET", "GOOGLE_OAUTH_CLIENT_SECRET"],
      stateSecret: ["PERSONAL_CLOUD_OAUTH_STATE_SECRET", "AUTH_STATE_SECRET"],
      tokenEncryptionKey: ["PERSONAL_CLOUD_TOKEN_ENCRYPTION_KEY"],
    },
    requirements: {
      clientId: driveClientIdReady ? MASK_SET : MASK_MISSING,
      clientSecret: driveClientSecretReady ? MASK_SET : MASK_MISSING,
      stateSecret: driveStateSecretReady ? MASK_SET : MASK_MISSING,
      tokenEncryptionKey: driveTokenKeyReady ? MASK_SET : MASK_MISSING,
    },
    envStatus: {
      GOOGLE_DRIVE_OAUTH_CLIENT_ID: maskDirectOrOnpodKey("GOOGLE_DRIVE_OAUTH_CLIENT_ID"),
      GOOGLE_OAUTH_CLIENT_ID: maskDirectOrOnpodKey("GOOGLE_OAUTH_CLIENT_ID"),
      GOOGLE_DRIVE_OAUTH_CLIENT_SECRET: maskDirectOrOnpodKey("GOOGLE_DRIVE_OAUTH_CLIENT_SECRET"),
      GOOGLE_OAUTH_CLIENT_SECRET: maskDirectOrOnpodKey("GOOGLE_OAUTH_CLIENT_SECRET"),
      PERSONAL_CLOUD_OAUTH_STATE_SECRET: maskDirectOrOnpodKey("PERSONAL_CLOUD_OAUTH_STATE_SECRET"),
      AUTH_STATE_SECRET: maskDirectOrOnpodKey("AUTH_STATE_SECRET"),
      PERSONAL_CLOUD_TOKEN_ENCRYPTION_KEY: maskDirectOrOnpodKey("PERSONAL_CLOUD_TOKEN_ENCRYPTION_KEY"),
    },
    missing: driveMissing,
    reason: driveBackupReason,
    configured: driveBackupConfigured,
    ready: driveBackupConfigured,
    status: driveBackupConfigured ? MASK_SET : MASK_MISSING,
    noteKo: driveBackupConfigured
      ? "Google Drive OAuth 자격증명(client-id · client-secret)과 32바이트 이상 암호화 키(state-secret · token-encryption-key)가 모두 준비되었습니다. 구독 스토리지에 대용량 .toon · .glb · Flow .mp4 백업을 연동할 수 있습니다."
      : `Google Drive 개인 클라우드 OAuth 설정이 미완료입니다(${driveBackupReason}). GOOGLE_DRIVE_OAUTH_CLIENT_ID(또는 GOOGLE_OAUTH_CLIENT_ID), GOOGLE_DRIVE_OAUTH_CLIENT_SECRET(또는 GOOGLE_OAUTH_CLIENT_SECRET), 32바이트 이상 PERSONAL_CLOUD_OAUTH_STATE_SECRET(또는 AUTH_STATE_SECRET) 및 PERSONAL_CLOUD_TOKEN_ENCRYPTION_KEY를 설정하세요.`,
  };

  const creativePerks = {
    notebookLmPlus: {
      id: "notebooklm-plus",
      labelKo: "NotebookLM Plus",
      accessMode: "web-subscription",
      noteKo: "작품 설정집·회차 대본 마크다운(.md)을 소스로 올려 설정 모순 검수와 독자 홍보 오디오 브리핑에 활용하세요.",
    },
    whisk: {
      id: "google-whisk",
      labelKo: "Google Whisk",
      accessMode: "web-subscription",
      url: "https://labs.google/fx/tools/whisk",
      noteKo: "주인공(Subject)·배경(Scene)·화풍(Style) 3슬롯으로 컷 시안을 조합하고 생성 결과를 Flow 클립으로 연계하세요.",
    },
  };

  const readyByPriorityId = {
    "daily-reset": hasAny([
      "STUDIO_AI_FREE_CLOUDFLARE_API_TOKEN",
      "CLOUDFLARE_WORKERS_AI_API_TOKEN",
      "GEMINI_API_KEY",
      "GOOGLE_AI_API_KEY",
      "STUDIO_AI_FREE_GEMINI_API_KEY",
    ]),
    "monthly-expiring": googleFlow.ready || aiStudioAndCloud.ready,
    "retained-balance": hasAny(["ANTHROPIC_API_KEY", "MESHY_API_KEY", "OPENAI_API_KEY"]),
    "local-zero-cost": Boolean(cliAvailability.ollama?.installed),
  };

  return {
    secretsMasked: true,
    localInfraEnv: {
      filename: LOCAL_INFRA_ENV_FILENAME,
      included: localEnvIncluded,
      detectedKeyCount,
      secretsMasked: true,
    },
    googleFlow,
    aiStudioAndCloud,
    googleDriveBackup,
    creativePerks,
    expiryPriorityOrder: GOOGLE_PRO_EXPIRY_PRIORITY_ORDER.map((entry) => ({
      ...entry,
      ready: Boolean(readyByPriorityId[entry.id]),
    })),
    expiryPrioritySummaryKo: EXPIRY_PRIORITY_SUMMARY_KO,
  };
}
