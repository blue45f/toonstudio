/**
 * `toonstudio ai-credits` Google 구독·API 경로와 로컬 설정을 분리하는 마스킹 진단 모듈.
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
  "계정별 갱신·만료일 확인 → 검증된 무료·구독 포함 잔액 배분 → 외부 API 과금 없는 로컬 실행";

// 이 모듈은 로컬 설정만 읽는다. 설치·키 존재를 계정 인증이나 무료 잔액의 증거로 승격하지 않는다.
const UNVERIFIED_BENEFIT = Object.freeze({
  readinessScope: "local-configuration",
  accountVerified: false,
  creditBalanceVerified: false,
  includedBenefitVerified: false,
  availableCredits: null,
  generationAllowed: false,
  ready: false,
  status: "unverified",
});

export { LOCAL_INFRA_ENV_FILENAME };

export const GOOGLE_PRO_EXPIRY_PRIORITY_ORDER = Object.freeze([
  Object.freeze({
    rank: 1,
    id: "daily-reset",
    cycleKo: "일일·주기 갱신 (제공자별 시각 확인)",
    providersKo: "Cloudflare 무료 뉴런 · Gemini API 무료 할당 · Antigravity 구독 기본 할당",
    ruleKo: "각 계정의 무료·구독 포함 한도와 다음 갱신 시각을 확인한 뒤 사용 순서를 정합니다.",
  }),
  Object.freeze({
    rank: 2,
    id: "monthly-expiring",
    cycleKo: "월간 갱신·소멸 (계정별 갱신일 확인)",
    providersKo: "Google Flow 구독 크레딧 · 활성화가 확인된 Gemini Developer API 제공 크레딧",
    ruleKo: "Flow와 API의 잔액·만료일·적용 프로젝트를 각각 확인합니다. 로컬 진단에는 과금 차단 기능이 없습니다.",
  }),
  Object.freeze({
    rank: 3,
    id: "retained-balance",
    cycleKo: "무료·구독 포함 잔액 (출처·만료 확인)",
    providersKo: "Claude · OpenAI · Meshy의 확인된 무료·구독 포함 혜택",
    ruleKo: "무료 제공 출처·잔액·사용 조건을 확인해야 합니다. API 키 존재만 확인된 항목은 사용 계획에서 보류합니다.",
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
 * Google 구독·API·Cloud별 설정과 미확인 계정 상태를 순수하게 보고한다.
 * 키·CLI 설치는 인증, 구독 혜택 활성화, 무료 잔액 또는 과금 차단의 증거가 아니다.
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
  const agyCliInstalled = Boolean(cliAvailability.agy?.installed);
  const geminiApiCliInstalled = Boolean(cliAvailability["gemini-api"]?.installed);
  const gcloudCliInstalled = Boolean(cliAvailability.gcloud?.installed);
  const googleFlow = {
    ...UNVERIFIED_BENEFIT,
    id: "google-flow",
    labelKo: "Google Flow (웹 구독 혜택)",
    walletId: "google-flow-subscription",
    accessMode: "web-subscription",
    gflowCliInstalled,
    gflowCliStatus: gflowCliInstalled ? MASK_SET : MASK_MISSING,
    localCredentialsConfigured: null,
    localCredentialsChecked: false,
    apiKeysApplyToFlow: false,
    imageQuotaVerified: false,
    remainingImages: null,
    authCommand: null,
    checkCommand: "toonstudio design-tools --check flow",
    accountUrl: "https://labs.google/fx/tools/flow",
    activityUrl: "https://one.google.com/ai/activity",
    envStatus: {
      GOOGLE_FLOW_API_KEY: maskKey("GOOGLE_FLOW_API_KEY"),
      GEMINI_API_KEY: maskKey("GEMINI_API_KEY"),
    },
    noteKo: "Flow 계정·영상 크레딧·이미지 한도는 미확인입니다. Flow 웹의 프로필과 활동 화면에서 확인하세요. gflow는 설치 여부만 점검했으며 Gemini API 키는 별도 API 경로의 설정입니다.",
  };

  const antigravity = {
    ...UNVERIFIED_BENEFIT,
    id: "google-antigravity",
    labelKo: "Antigravity CLI (Google AI 구독 기본 할당)",
    walletId: "google-antigravity-subscription",
    accessMode: "google-account-oauth",
    command: "agy",
    installed: agyCliInstalled,
    cliStatus: agyCliInstalled ? MASK_SET : MASK_MISSING,
    localCredentialsConfigured: null,
    localCredentialsChecked: false,
    baselineQuotaVerified: false,
    paidOverageEnabled: null,
    usageCommand: "/usage",
    creditCommand: "/credits",
    noteKo: "개인 Google AI 구독의 코딩 기본 할당은 공식 agy에서 계정 로그인 후 /usage로 확인하세요. 초과 AI 크레딧과 API 키 사용은 별도 결제 경로이며 이 진단은 활성 상태를 확인하지 않습니다.",
  };

  const aiStudioKeyConfigured = hasAny(["GEMINI_API_KEY", "ONPOD_API_ENV_GEMINI_TTS_API_KEY"]);
  const aiStudioAndCloud = {
    ...UNVERIFIED_BENEFIT,
    id: "google-ai-studio-cloud",
    labelKo: "Gemini Developer API · Google Cloud 별도 잔액",
    geminiApiCliInstalled,
    geminiApiCliStatus: geminiApiCliInstalled ? MASK_SET : MASK_MISSING,
    gcloudCliInstalled,
    gcloudCliStatus: gcloudCliInstalled ? MASK_SET : MASK_MISSING,
    localCredentialsConfigured: aiStudioKeyConfigured,
    localCredentialsChecked: true,
    billingGuardEnforced: false,
    envStatus: {
      GEMINI_API_KEY: maskKey("GEMINI_API_KEY"),
      ONPOD_API_ENV_GEMINI_TTS_API_KEY: maskKey("ONPOD_API_ENV_GEMINI_TTS_API_KEY"),
    },
    developerApi: {
      ...UNVERIFIED_BENEFIT,
      walletId: "google-gemini-developer-api",
      accessMode: "api-key",
      localCredentialsConfigured: aiStudioKeyConfigured,
      localCredentialsChecked: true,
      credentialValidityVerified: false,
      freeTierVerified: false,
      billingUrl: "https://aistudio.google.com/billing",
    },
    cloud: {
      ...UNVERIFIED_BENEFIT,
      walletId: "google-cloud-project",
      accessMode: "google-cloud-adc",
      localCredentialsConfigured: null,
      localCredentialsChecked: false,
      billingUrl: "https://console.cloud.google.com/billing",
    },
    noteKo: "API 키 설정 여부만 확인했습니다. Gemini Developer API 제공 크레딧의 활성화·적용 프로젝트·잔액과 Google Cloud 크레딧은 각 결제 화면에서 따로 확인하세요. 이 진단은 생성 요청이나 과금 차단을 수행하지 않습니다.",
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

  const configuredByPriorityId = {
    "daily-reset": agyCliInstalled || hasAny([
      "STUDIO_AI_FREE_CLOUDFLARE_API_TOKEN",
      "CLOUDFLARE_WORKERS_AI_API_TOKEN",
      "GEMINI_API_KEY",
      "GOOGLE_AI_API_KEY",
      "STUDIO_AI_FREE_GEMINI_API_KEY",
    ]),
    "monthly-expiring": gflowCliInstalled || aiStudioKeyConfigured,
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
    antigravity,
    aiStudioAndCloud,
    googleDriveBackup,
    creativePerks,
    expiryPriorityOrder: GOOGLE_PRO_EXPIRY_PRIORITY_ORDER.map((entry) => ({
      ...entry,
      configured: Boolean(configuredByPriorityId[entry.id]),
      readinessScope: entry.id === "local-zero-cost" ? "local-installation" : "benefit-unverified",
      ready: entry.id === "local-zero-cost" && Boolean(configuredByPriorityId[entry.id]),
    })),
    expiryPrioritySummaryKo: EXPIRY_PRIORITY_SUMMARY_KO,
  };
}
