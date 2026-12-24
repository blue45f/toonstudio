/**
 * deploy-secret-map-model.ts — 운영자·크리에이터 콘솔용 메타데이터 전용 시크릿 지도 모델.
 *
 * 보안 불변식(AGENTS.md §9):
 * - 실제 비밀값 원문을 타입·상태·props·오류 메시지 어디에도 받지 않고 에코하지 않는다.
 * - `assertMetadataOnlyEntry`/`assertMetadataOnlySnapshot`은 엄격한 화이트리스트 키만 복사한
 *   신규 동결 객체를 반환하며, 위반 시 정적 사유 코드(`MetadataGuardReasonCode`)만 반환한다.
 */

import { resolveJosa } from "@/shared/lib/resolve-josa";

export type SecretTierId =
  | "required-cloud-deploy"
  | "required-api-runtime"
  | "optional-oauth"
  | "optional-local-ai-3d";

export type SecretMapFilterTab =
  | "all"
  | "required-cloud-deploy"
  | "required-api-runtime"
  | "optional"
  | "derived-no-env-needed";

export type SecretLocalStatus = "present" | "missing" | "placeholder";
export type SecretGitHubSyncStatus = "synced" | "missing" | "unchecked" | "not-applicable";

export type MetadataGuardReasonCode =
  | "INVALID_SNAPSHOT_SHAPE"
  | "INVALID_ENTRY_SHAPE"
  | "UNKNOWN_OR_FORBIDDEN_FIELD"
  | "INVALID_ENV_NAME"
  | "INVALID_ENTRY_ID"
  | "DUPLICATE_ENTRY_ID"
  | "DUPLICATE_ENV_NAME"
  | "INVALID_FIELD_TYPE_OR_LENGTH"
  | "INVALID_FINGERPRINT_FORMAT"
  | "RAW_SECRET_PATTERN_DETECTED"
  | "HIGH_ENTROPY_FREE_TEXT_DETECTED"
  | "INVALID_DESTINATION_OR_RULE"
  | "NEVER_UPLOAD_CONFLICT"
  | "MANDATORY_GITHUB_ISOLATION_VIOLATION"
  | "INVALID_REISSUE_URL_OR_HOST"
  | "INVALID_DERIVED_CONSTANT"
  | "INVALID_REDUNDANT_KEY";

export interface SecretMapEntryMetadata {
  readonly id: string;
  readonly envName: string;
  readonly tier: SecretTierId;
  readonly canonicalVault: string;
  readonly syncedDestinations: readonly string[];
  readonly neverUploadTo: readonly string[];
  readonly cloudDeployNeeded: boolean;
  readonly maskedByPlatform: boolean;
  readonly pairedWith?: string | null;
  readonly rotationDays?: number | null;
  readonly rotationAgeDays?: number | null;
  readonly reissueConsoleUrl: string;
  readonly oneLineSyncCommand: string;
  readonly purposeKo: string;
  readonly localStatus: SecretLocalStatus;
  readonly fingerprint: string | null;
  readonly githubSyncStatus: SecretGitHubSyncStatus;
}

export interface DerivedConstantMetadata {
  readonly id: string;
  readonly envName: string;
  readonly derivedValue: string;
  readonly tier: "derived-no-env-needed";
  readonly derivedFrom: string;
  readonly reasonKo: string;
}

export interface DeploySecretMapSnapshot {
  readonly schemaVersion: "toonstudio.secret-lineage-registry.v1";
  readonly updatedAt: string;
  readonly mode: "local-vault-linked" | "cloud-zero-env";
  readonly cloudDeployCommand: string;
  readonly localSyncCommand: string;
  readonly entries: readonly SecretMapEntryMetadata[];
  readonly derivedConstants: readonly DerivedConstantMetadata[];
  readonly redundantEnvKeys: readonly string[];
}

export interface SecretDriftAlert {
  readonly id: string;
  readonly severity: "error" | "warn";
  readonly code:
    | "pair-fingerprint-mismatch"
    | "pair-incomplete"
    | "github-sync-drift"
    | "rotation-expired"
    | "rotation-expiring"
    | "required-cloud-missing"
    | "redundant-env-present";
  readonly envNames: readonly string[];
  readonly messageKo: string;
  readonly recommendedCommand: string;
}

export interface DeploySecretMapSummary {
  readonly requiredCloudReadyCount: number;
  readonly requiredCloudTotalCount: number;
  readonly readinessKnown: boolean;
  readonly cloudDeployReadinessPercent: number | null;
  readonly requiredRuntimeReadyCount: number;
  readonly requiredRuntimeTotalCount: number;
  readonly derivedEliminatedEnvCount: number;
  readonly maskedVaultOnlyCount: number;
  readonly driftAlerts: readonly SecretDriftAlert[];
  readonly recommendedNextCommand: string;
}

export interface SecretMapFilterCriteria {
  readonly tab: SecretMapFilterTab;
  readonly query: string;
  readonly maskedOnly: boolean;
}

export type MetadataValidationResult =
  | { readonly ok: true; readonly snapshot: DeploySecretMapSnapshot }
  | {
      readonly ok: false;
      readonly reasonCode: MetadataGuardReasonCode;
      readonly entryIndex?: number;
      readonly safeEnvName?: string;
      readonly reasonKo: string;
    };

export const GUARD_REASON_MESSAGES_KO: Readonly<Record<MetadataGuardReasonCode, string>> = Object.freeze({
  INVALID_SNAPSHOT_SHAPE: "스냅샷 최상위 구조가 메타데이터 계약과 맞지 않아 표시를 중단했습니다.",
  INVALID_ENTRY_SHAPE: "시크릿 지도 항목 형식이 올바르지 않아 표시를 중단했습니다.",
  UNKNOWN_OR_FORBIDDEN_FIELD: "허용되지 않은 필드 또는 원문 비밀 필드가 감지되어 표시를 차단했습니다.",
  INVALID_ENV_NAME: "환경변수 이름이 허용 규칙(대문자 영문·숫자·밑줄)을 벗어나 차단했습니다.",
  INVALID_ENTRY_ID: "항목 식별자(id) 형식이 허용 규칙을 벗어나 차단했습니다.",
  DUPLICATE_ENTRY_ID: "중복된 항목 식별자(id)가 감지되어 표시를 중단했습니다.",
  DUPLICATE_ENV_NAME: "중복된 환경변수 이름 또는 자동 파생 상수 충돌이 감지되어 표시를 중단했습니다.",
  INVALID_FIELD_TYPE_OR_LENGTH: "메타데이터 필드의 자료형 또는 길이 제한을 위반해 차단했습니다.",
  INVALID_FINGERPRINT_FORMAT: "지문 형식이 허용 규격(fp:<12~64자리 16진수>)과 일치하지 않아 차단했습니다.",
  RAW_SECRET_PATTERN_DETECTED: "원문 시크릿·토큰·자격증명 패턴이 감지되어 메타데이터 모델 유입을 차단했습니다.",
  HIGH_ENTROPY_FREE_TEXT_DETECTED: "자유 텍스트 필드에 고엔트로피 비밀값 의심 문자열이 감지되어 차단했습니다.",
  INVALID_DESTINATION_OR_RULE: "동기화 대상 또는 업로드 금지 규칙 형식이 허용 패턴을 벗어나 차단했습니다.",
  NEVER_UPLOAD_CONFLICT: "업로드 금지 대상과 동기화 대상이 충돌해 표시를 차단했습니다.",
  MANDATORY_GITHUB_ISOLATION_VIOLATION: "필수 격리 키의 GitHub Actions 업로드 금지 정책을 위반해 차단했습니다.",
  INVALID_REISSUE_URL_OR_HOST: "재발급 콘솔 URL이 허용된 공식 HTTPS 호스트 목록과 일치하지 않아 차단했습니다.",
  INVALID_DERIVED_CONSTANT: "자동 파생 상수 항목이 메타데이터 계약을 위반해 차단했습니다.",
  INVALID_REDUNDANT_KEY: "불필요 변수 목록에 허용되지 않은 이름 또는 민감 패턴이 포함되어 차단했습니다.",
});

export class MetadataGuardError extends Error {
  readonly reasonCode: MetadataGuardReasonCode;
  readonly entryIndex?: number;
  readonly safeEnvName?: string;

  constructor(reasonCode: MetadataGuardReasonCode, entryIndex?: number, safeEnvName?: string) {
    const loc = typeof entryIndex === "number" ? ` [#${entryIndex + 1}]` : "";
    const tag = safeEnvName ? ` (${safeEnvName})` : "";
    super(`[${reasonCode}]${loc}${tag} ${GUARD_REASON_MESSAGES_KO[reasonCode]}`);
    this.name = "MetadataGuardError";
    this.reasonCode = reasonCode;
    this.entryIndex = entryIndex;
    this.safeEnvName = safeEnvName;
  }
}

export const SAFE_ENV_NAME_RE = /^[A-Z][A-Z0-9_]{0,63}$/u;
export const SAFE_ENTRY_ID_RE = /^[a-z0-9-]{1,64}$/u;
export const SAFE_FINGERPRINT_RE = /^fp:[0-9a-f]{12,64}$/u;
export const DESTINATION_RE =
  /^(?:github-env|onpod|cloudflare-worker|cloudflare-static|local-cli|local-dev)(?::[a-z0-9-]+)?$/u;
export const NEVER_UPLOAD_RULE_RE =
  /^(?:github-actions|git|cloudflare-workers|onpod:[a-z0-9-]+)$/u;

const VALID_TIERS: ReadonlySet<string> = new Set([
  "required-cloud-deploy", "required-api-runtime", "optional-oauth", "optional-local-ai-3d",
]);
const VALID_LOCAL_STATUSES: ReadonlySet<string> = new Set(["present", "missing", "placeholder"]);
const VALID_GITHUB_STATUSES: ReadonlySet<string> = new Set(["synced", "missing", "unchecked", "not-applicable"]);
const ALLOWED_ENTRY_KEYS: ReadonlySet<string> = new Set([
  "id", "envName", "tier", "canonicalVault", "syncedDestinations", "neverUploadTo",
  "cloudDeployNeeded", "maskedByPlatform", "pairedWith", "rotationDays", "rotationAgeDays",
  "reissueConsoleUrl", "oneLineSyncCommand", "purposeKo", "localStatus", "fingerprint", "githubSyncStatus",
]);
const ALLOWED_DERIVED_KEYS: ReadonlySet<string> = new Set([
  "id", "envName", "derivedValue", "tier", "derivedFrom", "reasonKo",
]);
const ALLOWED_SNAPSHOT_KEYS: ReadonlySet<string> = new Set([
  "schemaVersion", "updatedAt", "mode", "cloudDeployCommand", "localSyncCommand",
  "entries", "derivedConstants", "redundantEnvKeys",
]);

export const MANDATORY_NEVER_UPLOAD_GITHUB: ReadonlySet<string> = new Set([
  "ONPOD_TOKEN", "DATABASE_URL", "ONPOD_DATABASE_URL", "ONPOD_DATABASE_URL_PUBLIC",
  "PRODUCTION_DATABASE_DIRECT_URL", "ANTHROPIC_API_KEY", "STUDIO_AI_ANTHROPIC_API_KEY",
  "GEMINI_API_KEY", "STUDIO_AI_FREE_GEMINI_API_KEY", "OPENAI_API_KEY",
  "MESHY_API_KEY", "TRIPO_API_KEY", "DEEPGRAM_API_KEY", "TOSS_PAYMENTS_SECRET_KEY",
]);

export const ALLOWED_REISSUE_CONSOLE_HOSTS: ReadonlySet<string> = new Set([
  "dash.cloudflare.com", "console.onpod.ai", "developers.kakao.com", "open.neis.go.kr",
  "console.cloud.google.com", "developers.naver.com", "github.com", "developers.tosspayments.com",
  "console.anthropic.com", "aistudio.google.com", "platform.openai.com",
  "www.meshy.ai", "platform.tripo3d.ai", "console.deepgram.com",
]);

export const RAW_SECRET_PATTERNS: readonly RegExp[] = Object.freeze([
  /[a-z][a-z0-9+.-]*:\/\/[^\s/:@]*:[^\s@]+@/iu,
  /(?<![A-Za-z0-9])(?:op_u|op_k|opk)_[A-Za-z0-9_-]{8,}/u,
  /(?<![A-Za-z0-9])(?:gh[pousr]_[A-Za-z0-9]{8,}|github_pat_[A-Za-z0-9_]{16,})/u,
  /(?<![A-Za-z0-9])(?:sk-ant|sk-proj)-[A-Za-z0-9_-]{6,}/u,
  /(?<![A-Za-z0-9])(?:sk|rk)_(?:live|test)_[0-9A-Za-z]{10,}/u,
  /(?<![A-Za-z0-9])(?:live_sk|test_sk|live_gsk|test_gsk)_[A-Za-z0-9_-]{8,}/u,
  /(?<![A-Za-z0-9])sk-[A-Za-z0-9_-]{14,}/u,
  /(?<![A-Za-z0-9])msy_[A-Za-z0-9_-]{6,}/u,
  /(?<![A-Za-z0-9])cfat_[A-Za-z0-9_-]{14,}/u,
  /(?<![A-Za-z0-9])AIza[0-9A-Za-z_-]{14,}/u,
  /(?<![A-Za-z0-9])AKIA[0-9A-Z]{16}(?![A-Za-z0-9])/u,
  /(?<![A-Za-z0-9])xox[baprs]-[0-9A-Za-z-]{10,}/u,
  /(?<![A-Za-z0-9])Bearer\s+[A-Za-z0-9._~+/=-]{10,}/iu,
  /(?<![A-Za-z0-9])eyJ[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}/u,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/u,
]);

const HIGH_ENTROPY_HEX_RE = /(?<![A-Za-z0-9])[A-Fa-f0-9]{32,}(?![A-Za-z0-9])/u;
const HIGH_ENTROPY_B64_RE = /(?<![A-Za-z0-9/+_-])[A-Za-z0-9+/_-]{40,}={0,2}(?![A-Za-z0-9/+_-])/gu;
const HTTPS_URL_STRIP_RE = /https:\/\/[^\s"'`]+/giu;
const SAFE_FP_STRIP_RE = /\bfp:[0-9a-f]{12,64}\b/gu;

export function containsRawSecretPattern(text: string): boolean {
  return Boolean(text) && RAW_SECRET_PATTERNS.some((pattern) => pattern.test(text));
}

export function containsHighEntropySecretToken(text: string): boolean {
  if (!text || text.length < 32) return false;
  const cleaned = text.replace(HTTPS_URL_STRIP_RE, " ").replace(SAFE_FP_STRIP_RE, " ");
  if (HIGH_ENTROPY_HEX_RE.test(cleaned)) return true;
  HIGH_ENTROPY_B64_RE.lastIndex = 0;
  let match = HIGH_ENTROPY_B64_RE.exec(cleaned);
  while (match !== null) {
    const token = match[0];
    if (!/^[A-Z0-9_]+$/u.test(token) && !/^[a-z0-9-]+$/u.test(token)) {
      const classes =
        Number(/[a-z]/u.test(token)) + Number(/[A-Z]/u.test(token)) + Number(/[0-9]/u.test(token)) + Number(/[+/=]/u.test(token));
      if (classes >= 2) return true;
    }
    match = HIGH_ENTROPY_B64_RE.exec(cleaned);
  }
  return false;
}

export function isValidReissueConsoleUrl(rawUrl: string): boolean {
  if (!rawUrl || rawUrl.length > 240 || rawUrl !== rawUrl.trim()) return false;
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === "https:" && parsed.username === "" && parsed.password === "" && ALLOWED_REISSUE_CONSOLE_HOSTS.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

function destinationViolatesNeverUpload(destination: string, rule: string): boolean {
  return destination === rule
    || (rule === "github-actions" && destination.startsWith("github-env:"))
    || (rule === "cloudflare-workers" && destination.startsWith("cloudflare-worker"));
}

function requireBoundedString(val: unknown, maxLen: number, entryIndex?: number, safeEnvName?: string, checkHighEntropy = false): string {
  if (typeof val !== "string" || val.trim().length === 0 || val.length > maxLen) {
    throw new MetadataGuardError("INVALID_FIELD_TYPE_OR_LENGTH", entryIndex, safeEnvName);
  }
  if (containsRawSecretPattern(val)) throw new MetadataGuardError("RAW_SECRET_PATTERN_DETECTED", entryIndex, safeEnvName);
  if (checkHighEntropy && containsHighEntropySecretToken(val)) {
    throw new MetadataGuardError("HIGH_ENTROPY_FREE_TEXT_DETECTED", entryIndex, safeEnvName);
  }
  return val;
}

function requireTokenField(val: unknown, pattern: RegExp, invalidCode: MetadataGuardReasonCode, entryIndex?: number, safeEnvName?: string): string {
  if (typeof val !== "string") throw new MetadataGuardError(invalidCode, entryIndex, safeEnvName);
  if (containsRawSecretPattern(val)) throw new MetadataGuardError("RAW_SECRET_PATTERN_DETECTED", entryIndex, safeEnvName);
  if (!pattern.test(val)) throw new MetadataGuardError(invalidCode, entryIndex, safeEnvName);
  return val;
}

function validateStringList(val: unknown, pattern: RegExp, allowEmpty: boolean, entryIndex?: number, envName?: string): readonly string[] {
  if (!Array.isArray(val) || (!allowEmpty && val.length === 0)) {
    throw new MetadataGuardError("INVALID_DESTINATION_OR_RULE", entryIndex, envName);
  }
  const out: string[] = [];
  for (const item of val) out.push(requireTokenField(item, pattern, "INVALID_DESTINATION_OR_RULE", entryIndex, envName));
  return Object.freeze(out);
}

export function assertMetadataOnlyEntry(entry: unknown, entryIndex?: number): SecretMapEntryMetadata {
  if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
    throw new MetadataGuardError("INVALID_ENTRY_SHAPE", entryIndex);
  }
  const rec = entry as Record<string, unknown>;
  const safeEnvName = typeof rec.envName === "string" && SAFE_ENV_NAME_RE.test(rec.envName) ? rec.envName : undefined;
  for (const key of Object.keys(rec)) {
    if (!ALLOWED_ENTRY_KEYS.has(key)) throw new MetadataGuardError("UNKNOWN_OR_FORBIDDEN_FIELD", entryIndex, safeEnvName);
  }

  const envName = requireTokenField(rec.envName, SAFE_ENV_NAME_RE, "INVALID_ENV_NAME", entryIndex);
  const id = requireTokenField(rec.id, SAFE_ENTRY_ID_RE, "INVALID_ENTRY_ID", entryIndex, envName);
  if (typeof rec.tier !== "string" || !VALID_TIERS.has(rec.tier)) throw new MetadataGuardError("INVALID_FIELD_TYPE_OR_LENGTH", entryIndex, envName);
  if (typeof rec.cloudDeployNeeded !== "boolean" || typeof rec.maskedByPlatform !== "boolean") {
    throw new MetadataGuardError("INVALID_FIELD_TYPE_OR_LENGTH", entryIndex, envName);
  }
  if (typeof rec.localStatus !== "string" || !VALID_LOCAL_STATUSES.has(rec.localStatus)) {
    throw new MetadataGuardError("INVALID_FIELD_TYPE_OR_LENGTH", entryIndex, envName);
  }
  if (typeof rec.githubSyncStatus !== "string" || !VALID_GITHUB_STATUSES.has(rec.githubSyncStatus)) {
    throw new MetadataGuardError("INVALID_FIELD_TYPE_OR_LENGTH", entryIndex, envName);
  }

  const canonicalVault = requireBoundedString(rec.canonicalVault, 120, entryIndex, envName, true);
  const oneLineSyncCommand = requireBoundedString(rec.oneLineSyncCommand, 240, entryIndex, envName, true);
  const purposeKo = requireBoundedString(rec.purposeKo, 300, entryIndex, envName, true);

  if (typeof rec.reissueConsoleUrl !== "string") throw new MetadataGuardError("INVALID_REISSUE_URL_OR_HOST", entryIndex, envName);
  if (containsRawSecretPattern(rec.reissueConsoleUrl)) throw new MetadataGuardError("RAW_SECRET_PATTERN_DETECTED", entryIndex, envName);
  if (!isValidReissueConsoleUrl(rec.reissueConsoleUrl)) throw new MetadataGuardError("INVALID_REISSUE_URL_OR_HOST", entryIndex, envName);

  const fingerprint = rec.fingerprint === null || rec.fingerprint === undefined
    ? null
    : requireTokenField(rec.fingerprint, SAFE_FINGERPRINT_RE, "INVALID_FINGERPRINT_FORMAT", entryIndex, envName);

  let pairedWith: string | null = null;
  if (rec.pairedWith !== null && rec.pairedWith !== undefined) {
    pairedWith = requireTokenField(rec.pairedWith, SAFE_ENV_NAME_RE, "INVALID_FIELD_TYPE_OR_LENGTH", entryIndex, envName);
    if (pairedWith === envName) throw new MetadataGuardError("INVALID_FIELD_TYPE_OR_LENGTH", entryIndex, envName);
  }

  let rotationDays: number | null = null;
  if (rec.rotationDays !== null && rec.rotationDays !== undefined) {
    if (typeof rec.rotationDays !== "number" || !Number.isInteger(rec.rotationDays) || rec.rotationDays < 1 || rec.rotationDays > 3650) {
      throw new MetadataGuardError("INVALID_FIELD_TYPE_OR_LENGTH", entryIndex, envName);
    }
    rotationDays = rec.rotationDays;
  }

  let rotationAgeDays: number | null = null;
  if (rec.rotationAgeDays !== null && rec.rotationAgeDays !== undefined) {
    if (typeof rec.rotationAgeDays !== "number" || !Number.isFinite(rec.rotationAgeDays) || rec.rotationAgeDays < 0 || rec.rotationAgeDays > 36500) {
      throw new MetadataGuardError("INVALID_FIELD_TYPE_OR_LENGTH", entryIndex, envName);
    }
    rotationAgeDays = rec.rotationAgeDays;
  }

  const syncedDestinations = validateStringList(rec.syncedDestinations, DESTINATION_RE, false, entryIndex, envName);
  const neverUploadTo = validateStringList(rec.neverUploadTo, NEVER_UPLOAD_RULE_RE, true, entryIndex, envName);

  for (const dest of syncedDestinations) {
    for (const blocked of neverUploadTo) {
      if (destinationViolatesNeverUpload(dest, blocked)) throw new MetadataGuardError("NEVER_UPLOAD_CONFLICT", entryIndex, envName);
    }
  }
  if (neverUploadTo.includes("github-actions") && rec.cloudDeployNeeded) {
    throw new MetadataGuardError("NEVER_UPLOAD_CONFLICT", entryIndex, envName);
  }
  if (MANDATORY_NEVER_UPLOAD_GITHUB.has(envName)) {
    const hasGhDest = syncedDestinations.some((d) => d.startsWith("github-env:"));
    if (!neverUploadTo.includes("github-actions") || rec.cloudDeployNeeded || hasGhDest) {
      throw new MetadataGuardError("MANDATORY_GITHUB_ISOLATION_VIOLATION", entryIndex, envName);
    }
  }

  return Object.freeze({
    id, envName, tier: rec.tier as SecretTierId, canonicalVault, syncedDestinations, neverUploadTo,
    cloudDeployNeeded: rec.cloudDeployNeeded, maskedByPlatform: rec.maskedByPlatform,
    pairedWith, rotationDays, rotationAgeDays, reissueConsoleUrl: rec.reissueConsoleUrl,
    oneLineSyncCommand, purposeKo, localStatus: rec.localStatus as SecretLocalStatus,
    fingerprint, githubSyncStatus: rec.githubSyncStatus as SecretGitHubSyncStatus,
  });
}

function assertDerivedConstant(item: unknown, index: number): DerivedConstantMetadata {
  if (!item || typeof item !== "object" || Array.isArray(item)) throw new MetadataGuardError("INVALID_DERIVED_CONSTANT", index);
  const rec = item as Record<string, unknown>;
  for (const key of Object.keys(rec)) {
    if (!ALLOWED_DERIVED_KEYS.has(key)) throw new MetadataGuardError("UNKNOWN_OR_FORBIDDEN_FIELD", index);
  }
  const id = requireTokenField(rec.id, SAFE_ENTRY_ID_RE, "INVALID_DERIVED_CONSTANT", index);
  const envName = requireTokenField(rec.envName, SAFE_ENV_NAME_RE, "INVALID_DERIVED_CONSTANT", index);
  if (rec.tier !== "derived-no-env-needed") throw new MetadataGuardError("INVALID_DERIVED_CONSTANT", index, envName);
  return Object.freeze({
    id, envName, tier: "derived-no-env-needed",
    derivedValue: requireBoundedString(rec.derivedValue, 200, index, envName, true),
    derivedFrom: requireBoundedString(rec.derivedFrom, 200, index, envName, true),
    reasonKo: requireBoundedString(rec.reasonKo, 300, index, envName, true),
  });
}

export function assertMetadataOnlySnapshot(snapshot: unknown): DeploySecretMapSnapshot {
  if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot)) throw new MetadataGuardError("INVALID_SNAPSHOT_SHAPE");
  const rec = snapshot as Record<string, unknown>;
  for (const key of Object.keys(rec)) {
    if (!ALLOWED_SNAPSHOT_KEYS.has(key)) throw new MetadataGuardError("UNKNOWN_OR_FORBIDDEN_FIELD");
  }
  if (rec.schemaVersion !== "toonstudio.secret-lineage-registry.v1") throw new MetadataGuardError("INVALID_SNAPSHOT_SHAPE");
  if (rec.mode !== "local-vault-linked" && rec.mode !== "cloud-zero-env") throw new MetadataGuardError("INVALID_SNAPSHOT_SHAPE");
  if (typeof rec.updatedAt !== "string" || !/^\d{4}-\d{2}-\d{2}$/u.test(rec.updatedAt)) throw new MetadataGuardError("INVALID_SNAPSHOT_SHAPE");
  if (!Array.isArray(rec.entries) || !Array.isArray(rec.derivedConstants) || !Array.isArray(rec.redundantEnvKeys)) {
    throw new MetadataGuardError("INVALID_SNAPSHOT_SHAPE");
  }

  const cloudDeployCommand = requireBoundedString(rec.cloudDeployCommand, 240, undefined, undefined, true);
  const localSyncCommand = requireBoundedString(rec.localSyncCommand, 240, undefined, undefined, true);

  const seenEntryIds = new Set<string>();
  const seenEntryEnvs = new Set<string>();
  const safeEntries: SecretMapEntryMetadata[] = [];
  for (let idx = 0; idx < rec.entries.length; idx += 1) {
    const validated = assertMetadataOnlyEntry(rec.entries[idx], idx);
    if (seenEntryIds.has(validated.id)) throw new MetadataGuardError("DUPLICATE_ENTRY_ID", idx, validated.envName);
    if (seenEntryEnvs.has(validated.envName)) throw new MetadataGuardError("DUPLICATE_ENV_NAME", idx, validated.envName);
    seenEntryIds.add(validated.id);
    seenEntryEnvs.add(validated.envName);
    safeEntries.push(validated);
  }

  const seenDerivedIds = new Set<string>();
  const seenDerivedEnvs = new Set<string>();
  const safeDerived: DerivedConstantMetadata[] = [];
  for (let idx = 0; idx < rec.derivedConstants.length; idx += 1) {
    const validated = assertDerivedConstant(rec.derivedConstants[idx], idx);
    if (seenDerivedIds.has(validated.id)) throw new MetadataGuardError("DUPLICATE_ENTRY_ID", idx, validated.envName);
    if (seenDerivedEnvs.has(validated.envName) || seenEntryEnvs.has(validated.envName)) {
      throw new MetadataGuardError("DUPLICATE_ENV_NAME", idx, validated.envName);
    }
    seenDerivedIds.add(validated.id);
    seenDerivedEnvs.add(validated.envName);
    safeDerived.push(validated);
  }

  const safeRedundant: string[] = [];
  for (let idx = 0; idx < rec.redundantEnvKeys.length; idx += 1) {
    safeRedundant.push(requireTokenField(rec.redundantEnvKeys[idx], SAFE_ENV_NAME_RE, "INVALID_REDUNDANT_KEY", idx));
  }

  return Object.freeze({
    schemaVersion: "toonstudio.secret-lineage-registry.v1",
    updatedAt: rec.updatedAt,
    mode: rec.mode,
    cloudDeployCommand,
    localSyncCommand,
    entries: Object.freeze(safeEntries),
    derivedConstants: Object.freeze(safeDerived),
    redundantEnvKeys: Object.freeze(safeRedundant),
  });
}

export function validateMetadataOnlySnapshot(snapshot: DeploySecretMapSnapshot): MetadataValidationResult {
  try {
    return { ok: true, snapshot: assertMetadataOnlySnapshot(snapshot) };
  } catch (error) {
    if (error instanceof MetadataGuardError) {
      return {
        ok: false, reasonCode: error.reasonCode, entryIndex: error.entryIndex,
        safeEnvName: error.safeEnvName, reasonKo: GUARD_REASON_MESSAGES_KO[error.reasonCode],
      };
    }
    return { ok: false, reasonCode: "INVALID_SNAPSHOT_SHAPE", reasonKo: GUARD_REASON_MESSAGES_KO.INVALID_SNAPSHOT_SHAPE };
  }
}

export function filterSecretMapEntries(
  entries: readonly SecretMapEntryMetadata[],
  criteria: SecretMapFilterCriteria,
): readonly SecretMapEntryMetadata[] {
  const q = criteria.query.trim().toLowerCase();
  return entries.filter((entry) => {
    if (criteria.maskedOnly && !entry.maskedByPlatform) return false;
    if (criteria.tab === "required-cloud-deploy" && entry.tier !== "required-cloud-deploy") return false;
    if (criteria.tab === "required-api-runtime" && entry.tier !== "required-api-runtime") return false;
    if (criteria.tab === "optional" && entry.tier !== "optional-oauth" && entry.tier !== "optional-local-ai-3d") return false;
    if (criteria.tab === "derived-no-env-needed") return false;
    if (!q) return true;
    return [entry.envName, entry.purposeKo, entry.canonicalVault, ...entry.syncedDestinations, ...entry.neverUploadTo, entry.reissueConsoleUrl]
      .join(" ").toLowerCase().includes(q);
  });
}

export function filterDerivedConstants(constants: readonly DerivedConstantMetadata[], query: string): readonly DerivedConstantMetadata[] {
  const q = query.trim().toLowerCase();
  return !q ? constants : constants.filter((i) => `${i.envName} ${i.derivedValue} ${i.derivedFrom} ${i.reasonKo}`.toLowerCase().includes(q));
}

function pairImpactCopyKo(leftEnv: string, rightEnv: string): string {
  const pair = `${leftEnv}|${rightEnv}`;
  if (pair.includes("ORIGIN_SECRET")) return "동기화하지 않으면 정적 Worker와 Core API 간 /api/* 403 오류가 발생합니다.";
  if (pair.includes("REALTIME_")) return "동기화하지 않으면 실시간 협업 입장권·제어 검증이 실패합니다.";
  if (pair.includes("ANALYTICS_")) return "동기화하지 않으면 트래픽 분석 D1 RPC 인증이 실패합니다.";
  return "동기화하지 않으면 양쪽 서비스 간 서명 검증이 실패합니다.";
}

export function computeDeploySecretMapSummary(snapshot: DeploySecretMapSnapshot): DeploySecretMapSummary {
  const requiredCloud = snapshot.entries.filter((e) => e.cloudDeployNeeded);
  const requiredRuntime = snapshot.entries.filter((e) => e.tier === "required-api-runtime");
  const readinessKnown = !(snapshot.mode === "cloud-zero-env" && requiredCloud.length > 0 && requiredCloud.every((e) => e.githubSyncStatus === "unchecked"));
  const isCloudReady = (e: SecretMapEntryMetadata) => (e.githubSyncStatus === "synced" ? true : e.githubSyncStatus === "missing" ? false : e.localStatus === "present");

  const requiredCloudReadyCount = requiredCloud.filter(isCloudReady).length;
  const requiredCloudTotalCount = requiredCloud.length;
  const cloudDeployReadinessPercent = !readinessKnown ? null : requiredCloudTotalCount === 0 ? 100 : Math.round((requiredCloudReadyCount / requiredCloudTotalCount) * 100);
  const requiredRuntimeReadyCount = requiredRuntime.filter((e) => e.localStatus === "present").length;
  const byEnv = new Map(snapshot.entries.map((entry) => [entry.envName, entry]));
  const alerts: SecretDriftAlert[] = [];
  const checkedPairs = new Set<string>();

  for (const entry of snapshot.entries) {
    if (entry.pairedWith && byEnv.has(entry.pairedWith)) {
      const pairKey = [entry.envName, entry.pairedWith].sort().join("|");
      if (!checkedPairs.has(pairKey)) {
        checkedPairs.add(pairKey);
        const mate = byEnv.get(entry.pairedWith);
        if (mate) {
          const bothPresent = entry.localStatus === "present" && mate.localStatus === "present";
          const eitherPresent = entry.localStatus === "present" || mate.localStatus === "present";
          if (bothPresent && entry.fingerprint && mate.fingerprint && entry.fingerprint !== mate.fingerprint) {
            alerts.push({
              id: `pair-${pairKey}`, severity: "error", code: "pair-fingerprint-mismatch",
              envNames: [entry.envName, mate.envName],
              messageKo: resolveJosa(`${entry.envName}(${entry.fingerprint})과(와) ${mate.envName}(${mate.fingerprint}) 짝 지문이 다릅니다. ${pairImpactCopyKo(entry.envName, mate.envName)}`),
              recommendedCommand: snapshot.localSyncCommand,
            });
          } else if (eitherPresent && (!bothPresent || !entry.fingerprint || !mate.fingerprint)) {
            alerts.push({
              id: `pair-incomplete-${pairKey}`, severity: "warn", code: "pair-incomplete",
              envNames: [entry.envName, mate.envName],
              messageKo: resolveJosa(`${entry.envName}과(와) ${mate.envName} 짝 중 한쪽만 설정되었거나 지문이 누락되었습니다. ${pairImpactCopyKo(entry.envName, mate.envName)}`),
              recommendedCommand: snapshot.localSyncCommand,
            });
          }
        }
      }
    }
    if (entry.cloudDeployNeeded && entry.githubSyncStatus === "missing") {
      alerts.push({
        id: `gh-missing-${entry.id}`, severity: "warn", code: "github-sync-drift", envNames: [entry.envName],
        messageKo: resolveJosa(`클라우드 필수 키 ${entry.envName}이(가) GitHub production-deploy에 동기화되지 않았습니다.`),
        recommendedCommand: entry.oneLineSyncCommand,
      });
    } else if (entry.cloudDeployNeeded && snapshot.mode === "local-vault-linked" && entry.localStatus !== "present") {
      alerts.push({
        id: `local-missing-${entry.id}`, severity: "warn", code: "required-cloud-missing", envNames: [entry.envName],
        messageKo: resolveJosa(`로컬 저장소에서 클라우드 필수 키 ${entry.envName}이(가) 비어 있거나 예시값 상태입니다.`),
        recommendedCommand: entry.oneLineSyncCommand,
      });
    }
    if (
      typeof entry.rotationDays === "number" && Number.isFinite(entry.rotationDays) && entry.rotationDays > 0
      && typeof entry.rotationAgeDays === "number" && Number.isFinite(entry.rotationAgeDays) && entry.rotationAgeDays >= 0
    ) {
      if (entry.rotationAgeDays >= entry.rotationDays) {
        alerts.push({
          id: `rotation-expired-${entry.id}`, severity: "error", code: "rotation-expired", envNames: [entry.envName],
          messageKo: `${entry.envName} 키가 만료되었습니다(${Math.floor(entry.rotationAgeDays - entry.rotationDays)}일 초과). 즉시 재발급하세요.`,
          recommendedCommand: entry.oneLineSyncCommand,
        });
      } else if (entry.rotationAgeDays >= entry.rotationDays - 14) {
        const remaining = Math.ceil(entry.rotationDays - entry.rotationAgeDays);
        alerts.push({
          id: `rotation-${entry.id}`, severity: remaining <= 3 ? "error" : "warn", code: "rotation-expiring", envNames: [entry.envName],
          messageKo: `${entry.envName} 키 만료까지 ${remaining}일 남았습니다(${entry.rotationAgeDays}/${entry.rotationDays}일 경과).`,
          recommendedCommand: entry.oneLineSyncCommand,
        });
      }
    }
  }

  if (snapshot.redundantEnvKeys.length > 0) {
    alerts.push({
      id: "redundant-envs", severity: "warn", code: "redundant-env-present", envNames: snapshot.redundantEnvKeys,
      messageKo: `불필요·퇴역 환경변수 ${snapshot.redundantEnvKeys.length}건(${snapshot.redundantEnvKeys.slice(0, 3).join(", ")})을 정리해 최소 env 구성을 유지하세요.`,
      recommendedCommand: "node scripts/deploy-secrets-map.mjs --json",
    });
  }

  const urgentAlert = alerts.find((a) => a.severity === "error") ?? alerts.find((a) => a.severity === "warn");
  return {
    requiredCloudReadyCount, requiredCloudTotalCount, readinessKnown, cloudDeployReadinessPercent,
    requiredRuntimeReadyCount, requiredRuntimeTotalCount: requiredRuntime.length,
    derivedEliminatedEnvCount: snapshot.derivedConstants.length,
    maskedVaultOnlyCount: snapshot.entries.filter((e) => e.maskedByPlatform).length,
    driftAlerts: alerts,
    recommendedNextCommand: urgentAlert ? urgentAlert.recommendedCommand : !readinessKnown ? "node scripts/deploy-secrets-map.mjs --check-github" : snapshot.cloudDeployCommand,
  };
}

function makeUncheckedDefaultEntry(
  base: Omit<SecretMapEntryMetadata, "localStatus" | "fingerprint" | "githubSyncStatus" | "rotationAgeDays">,
): SecretMapEntryMetadata {
  return {
    ...base,
    rotationAgeDays: null,
    localStatus: "missing",
    fingerprint: null,
    githubSyncStatus: base.syncedDestinations.includes("github-env:production-deploy") ? "unchecked" : "not-applicable",
  };
}

/** 프로덕션 기본 스냅샷 — 실조회 전 가짜 준비율·가짜 지문을 절대 표시하지 않는다(P1-15). */
export const DEFAULT_DEPLOY_SECRET_MAP_SNAPSHOT: DeploySecretMapSnapshot = assertMetadataOnlySnapshot({
  schemaVersion: "toonstudio.secret-lineage-registry.v1",
  updatedAt: "2026-12-01",
  mode: "cloud-zero-env",
  cloudDeployCommand: "gh workflow run cloud-production-deploy.yml -f mode=smart-release",
  localSyncCommand: "pnpm run deploy:auth:sync",
  redundantEnvKeys: [],
  derivedConstants: [
    { id: "derived-web-url", envName: "WEB_APP_BASE_URL", derivedValue: "https://www.toonstudio.cloud", tier: "derived-no-env-needed", derivedFrom: "deploy/DEPLOY_MANIFEST.json", reasonKo: "정본 웹 주소는 매니페스트에 고정되어 별도 env를 만들지 않는다." },
    { id: "derived-core-api-origin", envName: "CORE_API_ORIGIN", derivedValue: "https://toonstudio-api.onpod.ai", tier: "derived-no-env-needed", derivedFrom: "deploy/DEPLOY_MANIFEST.json", reasonKo: "서울 onpod Core API 주소는 매니페스트·워크플로에서 자동 파생된다." },
    { id: "derived-r2-bucket", envName: "CLOUDFLARE_R2_BUCKET", derivedValue: "toonspectrum-public-assets", tier: "derived-no-env-needed", derivedFrom: "deploy/cloudflare-static/wrangler.jsonc", reasonKo: "R2 버킷명은 wrangler.jsonc 정본에서 자동 파생된다." },
    { id: "derived-ghcr-repository", envName: "CORE_API_IMAGE_REPOSITORY", derivedValue: "ghcr.io/blue45f/toonspectrum-core-api", tier: "derived-no-env-needed", derivedFrom: "deploy/DEPLOY_MANIFEST.json", reasonKo: "불변 GHCR 이미지 저장소는 매니페스트에서 자동 파생된다." },
    { id: "derived-onpod-region", envName: "ONPOD_REGION", derivedValue: "seoul", tier: "derived-no-env-needed", derivedFrom: "deploy/DEPLOY_MANIFEST.json", reasonKo: "서울 리전 상수는 매니페스트에서 자동 파생된다." },
    { id: "derived-db-role-mode", envName: "DATABASE_RUNTIME_ROLE_MODE", derivedValue: "single-owner", tier: "derived-no-env-needed", derivedFrom: "config/deployment/environment-contract.json", reasonKo: "onpod-current 프로필 계약에서 고정되는 비비밀 런타임 모드다." },
  ],
  entries: [
    makeUncheckedDefaultEntry({ id: "cloudflare-account-id", envName: "CLOUDFLARE_ACCOUNT_ID", tier: "required-cloud-deploy", canonicalVault: ".env.infrastructure.local", syncedDestinations: ["github-env:production-deploy"], neverUploadTo: ["git"], cloudDeployNeeded: true, maskedByPlatform: false, reissueConsoleUrl: "https://dash.cloudflare.com/", oneLineSyncCommand: "pnpm run deploy:auth:sync", purposeKo: "Cloudflare 정적 웹·R2·Worker 배포 대상 계정 식별자(32자리 16진수)" }),
    makeUncheckedDefaultEntry({ id: "cloudflare-api-token", envName: "CLOUDFLARE_API_TOKEN", tier: "required-cloud-deploy", canonicalVault: ".env.infrastructure.local", syncedDestinations: ["github-env:production-deploy"], neverUploadTo: ["git", "onpod:toonstudio-api"], cloudDeployNeeded: true, maskedByPlatform: true, reissueConsoleUrl: "https://dash.cloudflare.com/profile/api-tokens", oneLineSyncCommand: "pnpm run deploy:auth -- --set-cloudflare-token && pnpm run deploy:auth:sync", purposeKo: "GitHub Actions 비대화형 Cloudflare 정적 웹·R2·Apex 배포 토큰" }),
    makeUncheckedDefaultEntry({ id: "onpod-deploy-token", envName: "ONPOD_DEPLOY_TOKEN", tier: "required-cloud-deploy", canonicalVault: ".env.infrastructure.local", syncedDestinations: ["github-env:production-deploy"], neverUploadTo: ["git", "cloudflare-workers"], cloudDeployNeeded: true, maskedByPlatform: true, rotationDays: 90, reissueConsoleUrl: "https://console.onpod.ai/", oneLineSyncCommand: "pnpm run deploy:auth -- --provision-onpod-key && pnpm run deploy:auth:sync", purposeKo: "toonstudio-api 단일 앱 범위 제한 배포 키(90일 만료·DB 권한 없음)" }),
    makeUncheckedDefaultEntry({ id: "onpod-api-env-json", envName: "ONPOD_API_ENV_JSON", tier: "required-cloud-deploy", canonicalVault: ".env.infrastructure.local", syncedDestinations: ["github-env:production-deploy", "onpod:toonstudio-api"], neverUploadTo: ["git", "cloudflare-workers"], cloudDeployNeeded: true, maskedByPlatform: true, reissueConsoleUrl: "https://console.onpod.ai/", oneLineSyncCommand: "pnpm run deploy:auth:sync", purposeKo: "DATABASE_URL을 제외한 서울 onpod Core API 런타임 환경변수 번들" }),
    makeUncheckedDefaultEntry({ id: "core-origin-secret", envName: "CORE_ORIGIN_SECRET", tier: "required-cloud-deploy", canonicalVault: ".env.infrastructure.local", syncedDestinations: ["github-env:production-deploy", "cloudflare-worker:toonspectrum-web"], neverUploadTo: ["git"], cloudDeployNeeded: true, maskedByPlatform: true, pairedWith: "CLOUDFLARE_EDGE_ORIGIN_SECRET", reissueConsoleUrl: "https://dash.cloudflare.com/", oneLineSyncCommand: "pnpm run deploy:auth:sync", purposeKo: "정적 Worker↔Core API 신뢰 출처 증명 32바이트 짝 시크릿" }),
    makeUncheckedDefaultEntry({ id: "onpod-token", envName: "ONPOD_TOKEN", tier: "required-api-runtime", canonicalVault: ".env.infrastructure.local", syncedDestinations: ["local-cli:onpod"], neverUploadTo: ["github-actions", "git", "cloudflare-workers"], cloudDeployNeeded: false, maskedByPlatform: true, reissueConsoleUrl: "https://console.onpod.ai/", oneLineSyncCommand: "pnpm run deploy:auth -- --provision-onpod-key", purposeKo: "로컬 onpod CLI·MCP 전권 토큰(GitHub Actions 업로드 절대 금지)" }),
    makeUncheckedDefaultEntry({ id: "database-url", envName: "DATABASE_URL", tier: "required-api-runtime", canonicalVault: "onpod-runtime-generated", syncedDestinations: ["onpod:toonstudio-api"], neverUploadTo: ["github-actions", "git", "cloudflare-workers"], cloudDeployNeeded: false, maskedByPlatform: true, reissueConsoleUrl: "https://console.onpod.ai/", oneLineSyncCommand: "onpod db status toonstudio-db", purposeKo: "서울 onpod PostgreSQL 17 내부 DSN(onpod 자체 관리·CI 동기화 금지)" }),
    makeUncheckedDefaultEntry({ id: "cloudflare-edge-origin-secret", envName: "CLOUDFLARE_EDGE_ORIGIN_SECRET", tier: "required-api-runtime", canonicalVault: ".env.infrastructure.local", syncedDestinations: ["onpod:toonstudio-api"], neverUploadTo: ["git"], cloudDeployNeeded: false, maskedByPlatform: true, pairedWith: "CORE_ORIGIN_SECRET", reissueConsoleUrl: "https://console.onpod.ai/", oneLineSyncCommand: "pnpm run deploy:auth:sync", purposeKo: "Core API 엣지 출처 검증 시크릿(CORE_ORIGIN_SECRET과 동일 지문 필수)" }),
    makeUncheckedDefaultEntry({ id: "vite-kakao-javascript-key", envName: "VITE_KAKAO_JAVASCRIPT_KEY", tier: "optional-oauth", canonicalVault: ".env.production.local", syncedDestinations: ["github-env:production-deploy", "cloudflare-static:build"], neverUploadTo: ["git"], cloudDeployNeeded: false, maskedByPlatform: false, reissueConsoleUrl: "https://developers.kakao.com/console/app", oneLineSyncCommand: "pnpm run deploy:auth:sync", purposeKo: "브라우저 카카오톡 공유 SDK 공개 JavaScript 키(선택)" }),
    makeUncheckedDefaultEntry({ id: "meshy-api-key", envName: "MESHY_API_KEY", tier: "optional-local-ai-3d", canonicalVault: ".env.local", syncedDestinations: ["local-dev:3d-mcp"], neverUploadTo: ["github-actions", "git", "cloudflare-workers"], cloudDeployNeeded: false, maskedByPlatform: true, reissueConsoleUrl: "https://www.meshy.ai/api", oneLineSyncCommand: "pnpm run deploy:info", purposeKo: "선택형 Meshy 3D 로컬 MCP 키(기본 2D→3D는 키 없이 온디바이스 Lift3D 동작)" }),
    makeUncheckedDefaultEntry({ id: "anthropic-api-key", envName: "ANTHROPIC_API_KEY", tier: "optional-local-ai-3d", canonicalVault: ".env.infrastructure.local", syncedDestinations: ["local-dev", "onpod:toonstudio-api"], neverUploadTo: ["github-actions", "git", "cloudflare-workers"], cloudDeployNeeded: false, maskedByPlatform: true, reissueConsoleUrl: "https://console.anthropic.com/settings/keys", oneLineSyncCommand: "pnpm run deploy:info", purposeKo: "선택형 고성능 텍스트 AI 보조 키(GitHub Actions 업로드 금지)" }),
  ],
});
