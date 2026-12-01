/**
 * 캐릭터 프로젝트 파일(`.toonchar.zip`) 형식 — 매니페스트 계약, 엄격 검증, 스키마 이행.
 *
 * Blender 캐릭터 패키지와 같은 컨테이너(`.toonchar.zip`)와 같은 매니페스트 이름(`character-package.json`)을 쓰고
 * 매니페스트의 `kind`(형식 ID)로 구분한다. 파일 레코드는 Blender 패키지의 `{ path, bytes, sha256 }`에
 * `role`·`mediaType`을 더한 모양이다. 형식은 이 저장소의 기존 계약(CharacterDocument V3, 표면 펜선,
 * 아바타 포지, 표면 페인팅 PNG 아티팩트, 파츠 프리셋)에서 세웠고 다른 제품의 프로젝트 형식을 참고하지 않았다.
 *
 * 이 모듈은 순수 함수만 둔다(브라우저 API·스토리지 없음).
 */
import type { StudioVrmLicenseMetadataReceipt } from "../../vrm/studio-vrm-license-metadata";

export const CHARACTER_PROJECT_KIND = "toonstudio.character-project" as const;
/** Blender 파이프라인 패키지의 형식 ID. 같은 매니페스트 이름을 쓰므로 여는 쪽이 이 값으로 갈라 준다. */
export const CHARACTER_PROJECT_BLENDER_PACKAGE_KIND = "toonstudio.character-package" as const;
export const CHARACTER_PROJECT_SCHEMA_VERSION = 1 as const;
export const CHARACTER_PROJECT_MANIFEST_PATH = "character-package.json";
export const CHARACTER_PROJECT_FILE_SUFFIX = ".toonchar.zip";
export const CHARACTER_PROJECT_MANIFEST_MAX_BYTES = 1_000_000;

/** 매니페스트 문자열 한도(UTF-16 길이). 쓰는 쪽(저장·Blender 계획)과 읽는 쪽(파서)이 같은 값을 쓴다. */
export const CHARACTER_PROJECT_TEXT_LIMITS = Object.freeze({
  displayName: 120,
  modelName: 120,
  licenseBadge: 80,
  licenseSummary: 300,
  licenseDetail: 200,
  licenseDetails: 12,
  licenseUnknownReason: 500,
  licenseUrl: 2_048,
  bundledNoticeLabel: 120,
  bundledNoticeSummary: 600,
  redistributionReason: 500,
  redistributionReasons: 16,
});

const ELLIPSIS = "…";

function isDisallowedControl(code: number, multiline: boolean): boolean {
  return (code < 32 && !(multiline && code === 10)) || code === 127;
}

/**
 * 매니페스트 파서가 받는 글로 맞춘다. 거절될 제어 문자는 공백으로 바꾸고(여러 줄이면 줄바꿈은 남긴다), 한 줄 글은
 * 공백을 접고 앞뒤를 다듬는다. `maximum`을 넘으면 코드 포인트 경계에서 잘라 끝에 "…"을 붙인다.
 */
export function clampCharacterProjectText(value: string, maximum: number, options: { readonly multiline?: boolean } = {}): string {
  const multiline = options.multiline === true;
  let cleaned = "";
  for (const char of value) cleaned += isDisallowedControl(char.codePointAt(0) ?? 0, multiline) ? " " : char;
  if (!multiline) cleaned = cleaned.replace(/\s+/gu, " ").trim();
  if (cleaned.length <= maximum) return cleaned;
  let kept = "";
  for (const char of cleaned) {
    if (kept.length + char.length > maximum - ELLIPSIS.length) break;
    kept += char;
  }
  return `${kept.trimEnd()}${ELLIPSIS}`;
}

/** 한 줄 이름(표시 이름·모델 이름). 다듬은 결과가 비면 `fallback`을 같은 규칙으로 쓴다. */
export function characterProjectName(value: string, fallback: string, maximum: number): string {
  return clampCharacterProjectText(value, maximum) || clampCharacterProjectText(fallback, maximum);
}

export type CharacterProjectEntryRole =
  | "model"
  | "avatar-forge"
  | "character-document-v3"
  | "surface-ink"
  | "groom"
  | "surface-paint"
  | "surface-paint-png"
  | "presets"
  | "thumbnail";

export type CharacterProjectModelMediaType = "model/vrm" | "model/gltf-binary";

interface CharacterProjectRoleRule {
  readonly path: RegExp;
  readonly mediaTypes: readonly string[];
  readonly maxBytes: number;
  readonly multiple: boolean;
}

/** 역할마다 경로·미디어 형식·크기 상한이 고정된다. 상한은 해당 저장소 계약의 상한과 같다. */
export const CHARACTER_PROJECT_ROLE_RULES: Readonly<Record<CharacterProjectEntryRole, CharacterProjectRoleRule>> = Object.freeze({
  model: { path: /^model\/[A-Za-z0-9][A-Za-z0-9._-]{0,79}\.(?:vrm|glb)$/u, mediaTypes: ["model/vrm", "model/gltf-binary"], maxBytes: 256_000_000, multiple: false },
  "avatar-forge": { path: /^state\/avatar-forge\.json$/u, mediaTypes: ["application/json"], maxBytes: 256 * 1024, multiple: false },
  "character-document-v3": { path: /^state\/character-document-v3\.json$/u, mediaTypes: ["application/json"], maxBytes: 8 * 1024 * 1024, multiple: false },
  "surface-ink": { path: /^state\/surface-ink\.json$/u, mediaTypes: ["application/json"], maxBytes: 4 * 1024 * 1024, multiple: false },
  groom: { path: /^state\/groom\.json$/u, mediaTypes: ["application/json"], maxBytes: 8 * 1024 * 1024, multiple: false },
  "surface-paint": { path: /^state\/surface-paint\.json$/u, mediaTypes: ["application/json"], maxBytes: 256 * 1024, multiple: false },
  "surface-paint-png": { path: /^paint\/[0-9a-f]{64}\.png$/u, mediaTypes: ["image/png"], maxBytes: 96_000_000, multiple: true },
  presets: { path: /^state\/presets\.json$/u, mediaTypes: ["application/json"], maxBytes: 2 * 1024 * 1024, multiple: false },
  thumbnail: { path: /^thumbnail\.png$/u, mediaTypes: ["image/png"], maxBytes: 4 * 1024 * 1024, multiple: false },
});

/** 표면 페인팅 텍스처 상한(장면 문서 계약과 같다). */
export const CHARACTER_PROJECT_MAX_PAINT_PNGS = 128;
export const CHARACTER_PROJECT_MAX_ENTRIES = 1 + 8 + CHARACTER_PROJECT_MAX_PAINT_PNGS;

export interface CharacterProjectEntryRecord {
  readonly role: CharacterProjectEntryRole;
  readonly path: string;
  readonly mediaType: string;
  /** 저장된(압축을 푼) 바이트 길이. Blender 패키지의 `bytes`와 같은 뜻이다. */
  readonly bytes: number;
  /** 소문자 16진 SHA-256. */
  readonly sha256: string;
}

export type CharacterProjectModelSource =
  | { readonly kind: "bundled"; readonly bundledId: string }
  | { readonly kind: "library" }
  | { readonly kind: "memory" }
  | { readonly kind: "work" };

/** 모델 바이트를 넣지 못하고 참조만 남긴 이유. */
export type CharacterProjectModelReferenceReason =
  | "bundled-unavailable"
  | "library-row-missing"
  | "memory-copy-missing"
  | "too-large"
  | "read-failed";

const REFERENCE_REASON_LABELS: Readonly<Record<CharacterProjectModelReferenceReason, string>> = Object.freeze({
  "bundled-unavailable": "번들 모델 파일을 내려받지 못했어요",
  "library-row-missing": "이 기기 라이브러리에서 모델 원본을 찾지 못했어요",
  "memory-copy-missing": "현재 탭에 있던 모델 사본이 사라졌어요",
  "too-large": "모델이 256 MB 한도보다 커요",
  "read-failed": "모델 원본을 읽지 못했어요",
});

export function characterProjectReferenceReasonLabel(reason: CharacterProjectModelReferenceReason): string {
  return REFERENCE_REASON_LABELS[reason];
}

export type CharacterProjectLicenseDecision = "allow" | "warn" | "block" | "unknown";

export interface CharacterProjectModelLicense {
  readonly authority: "verified" | "unknown";
  /** VRM meta에서 읽은 이용 조건 receipt(저장소 라이선스 권위와 같은 값). */
  readonly receipt: StudioVrmLicenseMetadataReceipt | null;
  readonly unknownReason: string | null;
  readonly badge: string;
  readonly summary: string;
  readonly details: readonly string[];
  readonly licenseUrl: string | null;
  /** 번들 모델 카탈로그의 라이선스 고지(있을 때만). */
  readonly bundledNotice: { readonly label: string; readonly summary: string; readonly licenseUrl: string } | null;
  /** `project-archive-redistribution` 정책 판정. 허락이 아니면 화면이 개인 이동용임을 알린다. */
  readonly redistribution: { readonly decision: CharacterProjectLicenseDecision; readonly reasons: readonly string[] };
}

export interface CharacterProjectModel {
  readonly name: string;
  readonly mediaType: CharacterProjectModelMediaType;
  /** 모델 바이트의 SHA-256. 참조만 남겼고 바이트를 읽지 못했으면 null. */
  readonly sha256: string | null;
  readonly bytes: number | null;
  readonly storage: "embedded" | "reference";
  readonly referenceReason: CharacterProjectModelReferenceReason | null;
  readonly source: CharacterProjectModelSource;
  /** 저장한 기기의 모델 ID. 다른 기기에서 새 ID로 설치되면 문서 식별자를 옮기는 데 쓴다. */
  readonly sourceModelId: string;
  /** 저장 당시 저작 문서 ID. */
  readonly sourceDocumentId: string;
  readonly license: CharacterProjectModelLicense;
}

export interface CharacterProjectManifestV1 {
  readonly kind: typeof CHARACTER_PROJECT_KIND;
  readonly schemaVersion: typeof CHARACTER_PROJECT_SCHEMA_VERSION;
  readonly projectId: string;
  readonly displayName: string;
  readonly createdAt: string;
  readonly savedAt: string;
  readonly generator: { readonly app: "toonstudio-web"; readonly surface: "character-shaper"; readonly build: string | null };
  readonly model: CharacterProjectModel;
  readonly entries: readonly CharacterProjectEntryRecord[];
}

export type CharacterProjectErrorCode =
  | "aborted"
  | "archive-unreadable"
  | "zip-unsafe"
  | "manifest-missing"
  | "manifest-ambiguous"
  | "manifest-invalid"
  | "kind-unsupported"
  | "schema-newer"
  | "schema-unsupported"
  | "model-missing"
  | "model-invalid"
  | "model-unresolved"
  | "precondition"
  | "save-failed"
  | "restore-failed"
  /** 저장하는 동안 모델·VRM이 바뀌어 누른 순간의 상태로 파일을 만들 수 없게 됐다. */
  | "target-changed";

export class CharacterProjectError extends Error {
  constructor(
    readonly code: CharacterProjectErrorCode,
    message: string,
    readonly detail: string | null = null,
  ) {
    super(message);
    this.name = "CharacterProjectError";
  }
}

const HEX_64 = /^[0-9a-f]{64}$/u;
const PROJECT_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{7,127}$/u;
const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?Z$/u;
const MANIFEST_KEYS = new Set(["kind", "schemaVersion", "projectId", "displayName", "createdAt", "savedAt", "generator", "model", "entries"]);
const LICENSE_DECISIONS = new Set<string>(["allow", "warn", "block", "unknown"]);
const REFERENCE_REASONS = new Set<string>(["bundled-unavailable", "library-row-missing", "memory-copy-missing", "too-large", "read-failed"]);

function invalid(message: string): never {
  throw new CharacterProjectError("manifest-invalid", "프로젝트 설명 파일(character-package.json)이 올바르지 않아요.", message);
}

function record(value: unknown, label: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) invalid(`${label} must be an object`);
  return value as Record<string, unknown>;
}

/** 이름·경로는 한 줄만, 이용 조건 설명은 줄바꿈까지 허용한다. 그 밖의 제어 문자는 언제나 거절한다. */
function text(value: unknown, label: string, maximum: number, options: { readonly allowEmpty?: boolean; readonly multiline?: boolean } = {}): string {
  if (typeof value !== "string" || (!options.allowEmpty && value.trim().length === 0) || value.length > maximum
    || [...value].some((char) => {
      const code = char.codePointAt(0) ?? 0;
      return (code < 32 && !(options.multiline === true && code === 10)) || code === 127;
    })) {
    invalid(`${label} must be text up to ${maximum} characters`);
  }
  return value;
}

function nullableText(value: unknown, label: string, maximum: number, multiline = false): string | null {
  return value === null ? null : text(value, label, maximum, { multiline });
}

function positiveInteger(value: unknown, label: string, maximum: number): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 1 || value > maximum) {
    invalid(`${label} must be an integer between 1 and ${maximum}`);
  }
  return value;
}

function sha256(value: unknown, label: string): string {
  if (typeof value !== "string" || !HEX_64.test(value)) invalid(`${label} must be lowercase SHA-256`);
  return value;
}

function isoTime(value: unknown, label: string): string {
  if (typeof value !== "string" || !ISO_TIME.test(value) || Number.isNaN(Date.parse(value))) invalid(`${label} must be an ISO UTC time`);
  return value;
}

function textList(value: unknown, label: string, maximumItems: number, maximumLength: number): readonly string[] {
  if (!Array.isArray(value) || value.length > maximumItems) invalid(`${label} must be a list of up to ${maximumItems} items`);
  return Object.freeze(value.map((item, index) => text(item, `${label}[${index}]`, maximumLength, { allowEmpty: true, multiline: true })));
}

function parseEntry(value: unknown, index: number): CharacterProjectEntryRecord {
  const source = record(value, `entries[${index}]`);
  const role = source.role;
  if (typeof role !== "string" || !Object.prototype.hasOwnProperty.call(CHARACTER_PROJECT_ROLE_RULES, role)) {
    invalid(`entries[${index}].role is unsupported`);
  }
  const rule = CHARACTER_PROJECT_ROLE_RULES[role as CharacterProjectEntryRole];
  const path = text(source.path, `entries[${index}].path`, 160);
  if (!rule.path.test(path)) invalid(`entries[${index}].path ${path} does not match role ${role}`);
  const mediaType = text(source.mediaType, `entries[${index}].mediaType`, 64);
  if (!rule.mediaTypes.includes(mediaType)) invalid(`entries[${index}].mediaType ${mediaType} is not allowed for ${role}`);
  return Object.freeze({
    role: role as CharacterProjectEntryRole,
    path,
    mediaType,
    bytes: positiveInteger(source.bytes, `entries[${index}].bytes`, rule.maxBytes),
    sha256: sha256(source.sha256, `entries[${index}].sha256`),
  });
}

function parseSource(value: unknown): CharacterProjectModelSource {
  const source = record(value, "model.source");
  if (source.kind === "bundled") {
    const bundledId = text(source.bundledId, "model.source.bundledId", 128);
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/u.test(bundledId)) invalid("model.source.bundledId is invalid");
    return Object.freeze({ kind: "bundled", bundledId });
  }
  if (source.kind === "library" || source.kind === "memory" || source.kind === "work") return Object.freeze({ kind: source.kind });
  return invalid("model.source.kind is unsupported");
}

function parseReceipt(value: unknown): StudioVrmLicenseMetadataReceipt | null {
  if (value === null) return null;
  const receipt = record(value, "model.license.receipt");
  if (receipt.schema !== "toonstudio.vrm-license-metadata" || receipt.version !== 1) invalid("model.license.receipt schema is unsupported");
  if (JSON.stringify(receipt).length > 72 * 1024) invalid("model.license.receipt is too large");
  return receipt as unknown as StudioVrmLicenseMetadataReceipt;
}

function parseLicense(value: unknown): CharacterProjectModelLicense {
  const source = record(value, "model.license");
  if (source.authority !== "verified" && source.authority !== "unknown") invalid("model.license.authority is invalid");
  const redistribution = record(source.redistribution, "model.license.redistribution");
  if (typeof redistribution.decision !== "string" || !LICENSE_DECISIONS.has(redistribution.decision)) {
    invalid("model.license.redistribution.decision is invalid");
  }
  const notice = source.bundledNotice === null ? null : record(source.bundledNotice, "model.license.bundledNotice");
  const limits = CHARACTER_PROJECT_TEXT_LIMITS;
  return Object.freeze({
    authority: source.authority,
    receipt: parseReceipt(source.receipt),
    unknownReason: nullableText(source.unknownReason, "model.license.unknownReason", limits.licenseUnknownReason, true),
    badge: text(source.badge, "model.license.badge", limits.licenseBadge),
    summary: text(source.summary, "model.license.summary", limits.licenseSummary, { multiline: true }),
    details: textList(source.details, "model.license.details", limits.licenseDetails, limits.licenseDetail),
    licenseUrl: nullableText(source.licenseUrl, "model.license.licenseUrl", limits.licenseUrl),
    bundledNotice: notice ? Object.freeze({
      label: text(notice.label, "model.license.bundledNotice.label", limits.bundledNoticeLabel),
      summary: text(notice.summary, "model.license.bundledNotice.summary", limits.bundledNoticeSummary, { multiline: true }),
      licenseUrl: text(notice.licenseUrl, "model.license.bundledNotice.licenseUrl", limits.licenseUrl),
    }) : null,
    redistribution: Object.freeze({
      decision: redistribution.decision as CharacterProjectLicenseDecision,
      reasons: textList(redistribution.reasons, "model.license.redistribution.reasons", limits.redistributionReasons, limits.redistributionReason),
    }),
  });
}

function parseModel(value: unknown): CharacterProjectModel {
  const source = record(value, "model");
  const storage = source.storage;
  if (storage !== "embedded" && storage !== "reference") invalid("model.storage is invalid");
  const referenceReason = source.referenceReason;
  if (storage === "embedded" ? referenceReason !== null
    : typeof referenceReason !== "string" || !REFERENCE_REASONS.has(referenceReason)) {
    invalid("model.referenceReason does not match model.storage");
  }
  const mediaType = source.mediaType;
  if (mediaType !== "model/vrm" && mediaType !== "model/gltf-binary") invalid("model.mediaType is invalid");
  const embedded = storage === "embedded";
  return Object.freeze({
    name: text(source.name, "model.name", CHARACTER_PROJECT_TEXT_LIMITS.modelName),
    mediaType,
    sha256: embedded || source.sha256 !== null ? sha256(source.sha256, "model.sha256") : null,
    bytes: embedded || source.bytes !== null ? positiveInteger(source.bytes, "model.bytes", Number.MAX_SAFE_INTEGER) : null,
    storage,
    referenceReason: referenceReason as CharacterProjectModelReferenceReason | null,
    source: parseSource(source.source),
    sourceModelId: text(source.sourceModelId, "model.sourceModelId", 256),
    sourceDocumentId: text(source.sourceDocumentId, "model.sourceDocumentId", 256),
    license: parseLicense(source.license),
  });
}

/** 현재 스키마(v1) 매니페스트를 엄격하게 검증한다. 알 수 없는 최상위 키도 거절한다. */
export function parseCharacterProjectManifest(value: unknown): CharacterProjectManifestV1 {
  const source = record(value, "manifest");
  for (const key of Object.keys(source)) if (!MANIFEST_KEYS.has(key)) invalid(`unknown manifest key ${key}`);
  if (source.kind !== CHARACTER_PROJECT_KIND) invalid("manifest.kind is not a character project");
  if (source.schemaVersion !== CHARACTER_PROJECT_SCHEMA_VERSION) invalid("manifest.schemaVersion must be 1");
  const projectId = text(source.projectId, "projectId", 128);
  if (!PROJECT_ID.test(projectId)) invalid("projectId is invalid");
  const generator = record(source.generator, "generator");
  if (generator.app !== "toonstudio-web" || generator.surface !== "character-shaper") invalid("generator is unsupported");
  const model = parseModel(source.model);
  if (!Array.isArray(source.entries) || source.entries.length > CHARACTER_PROJECT_MAX_ENTRIES) invalid("entries must be a bounded list");
  const entries = source.entries.map(parseEntry);
  const paths = new Set<string>();
  const singletons = new Set<CharacterProjectEntryRole>();
  for (const entry of entries) {
    const key = entry.path.normalize("NFC").toLowerCase();
    if (paths.has(key) || key === CHARACTER_PROJECT_MANIFEST_PATH) invalid(`duplicate entry path ${entry.path}`);
    paths.add(key);
    if (!CHARACTER_PROJECT_ROLE_RULES[entry.role].multiple) {
      if (singletons.has(entry.role)) invalid(`duplicate ${entry.role} entry`);
      singletons.add(entry.role);
    }
  }
  const modelEntry = entries.find((entry) => entry.role === "model");
  if (model.storage === "embedded") {
    if (!modelEntry) invalid("embedded model needs a model entry");
    if (modelEntry.sha256 !== model.sha256 || modelEntry.bytes !== model.bytes || modelEntry.mediaType !== model.mediaType) {
      invalid("model entry does not match model metadata");
    }
  } else if (modelEntry) invalid("reference model must not carry a model entry");
  return Object.freeze({
    kind: CHARACTER_PROJECT_KIND,
    schemaVersion: CHARACTER_PROJECT_SCHEMA_VERSION,
    projectId,
    displayName: text(source.displayName, "displayName", CHARACTER_PROJECT_TEXT_LIMITS.displayName),
    createdAt: isoTime(source.createdAt, "createdAt"),
    savedAt: isoTime(source.savedAt, "savedAt"),
    generator: Object.freeze({
      app: "toonstudio-web" as const,
      surface: "character-shaper" as const,
      build: nullableText(generator.build ?? null, "generator.build", 128),
    }),
    model,
    entries: Object.freeze(entries),
  });
}

/** 한 단계 이행: `from` 버전의 매니페스트 JSON을 `from + 1` 버전 JSON으로 바꾼다. */
export interface CharacterProjectManifestMigration {
  readonly from: number;
  readonly migrate: (value: Record<string, unknown>) => Record<string, unknown>;
}

/**
 * 출시된 이전 스키마가 없으므로 비어 있다. v2를 만들 때 `{ from: 1, migrate }`를 여기에 더하고
 * `CHARACTER_PROJECT_SCHEMA_VERSION`을 올린다. 단계를 건너뛰는 이행은 두지 않는다.
 */
export const CHARACTER_PROJECT_MANIFEST_MIGRATIONS: readonly CharacterProjectManifestMigration[] = Object.freeze([]);

/**
 * 이전 스키마는 명시한 단계로만 현재 버전까지 올리고, 더 새 스키마는 적용 전에 거절한다.
 * 이행 단계가 없는 이전 버전도 거절한다(추측해서 읽지 않는다).
 */
export function migrateCharacterProjectManifest(
  value: unknown,
  migrations: readonly CharacterProjectManifestMigration[] = CHARACTER_PROJECT_MANIFEST_MIGRATIONS,
): CharacterProjectManifestV1 {
  let current = record(value, "manifest");
  const version = current.schemaVersion;
  if (typeof version !== "number" || !Number.isSafeInteger(version) || version < 0) invalid("manifest.schemaVersion is missing");
  if (version > CHARACTER_PROJECT_SCHEMA_VERSION) {
    throw new CharacterProjectError(
      "schema-newer",
      `이 프로젝트 파일은 더 새 툰스튜디오(형식 v${version})에서 만들었어요. 이 화면은 v${CHARACTER_PROJECT_SCHEMA_VERSION}까지 열 수 있어요. 툰스튜디오를 새로 고친 뒤 다시 열어 주세요.`,
    );
  }
  for (let step = version; step < CHARACTER_PROJECT_SCHEMA_VERSION; step += 1) {
    const migration = migrations.find((candidate) => candidate.from === step);
    if (!migration) {
      throw new CharacterProjectError("schema-unsupported", `형식 v${step} 프로젝트 파일을 지금 형식으로 옮기는 방법이 없어 열 수 없어요.`);
    }
    current = record(migration.migrate(current), `migration v${step}`);
    if (current.schemaVersion !== step + 1) invalid(`migration from v${step} did not produce v${step + 1}`);
  }
  return parseCharacterProjectManifest(current);
}

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new CharacterProjectError("precondition", "SHA-256을 계산할 수 없어요. HTTPS 또는 localhost에서 다시 시도해 주세요.");
  }
  const buffer = bytes.buffer;
  let view: Uint8Array<ArrayBuffer>;
  if (buffer instanceof ArrayBuffer) view = new Uint8Array(buffer, bytes.byteOffset, bytes.byteLength);
  else {
    view = new Uint8Array(bytes.byteLength);
    view.set(bytes);
  }
  const digest = await subtle.digest("SHA-256", view);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** 파일 이름으로 쓸 수 있는 짧은 이름. */
export function characterProjectFileStem(name: string): string {
  const cleaned = name.normalize("NFKC").replace(/[\\/:*?"<>|\s]+/gu, "-").replace(/-+/gu, "-").replace(/^[-.]+|[-.]+$/gu, "");
  return cleaned.length > 0 ? cleaned.slice(0, 48) : "character";
}

export function characterProjectModelFileName(name: string, mediaType: CharacterProjectModelMediaType): string {
  const stem = characterProjectFileStem(name).replace(/[^A-Za-z0-9._-]/gu, "").replace(/^[._-]+/u, "") || "character";
  return `model/${stem.slice(0, 64)}.${mediaType === "model/vrm" ? "vrm" : "glb"}`;
}
