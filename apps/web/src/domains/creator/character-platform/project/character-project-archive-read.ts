/**
 * 캐릭터 프로젝트 파일 읽기 — 아무것도 적용하기 전에 컨테이너·매니페스트·항목 무결성을 검증한다.
 *
 * 1. ZIP 안전: 저장소의 경계 ZIP 리더(`readStudioZipArchive`)가 압축을 풀기 전에 중앙 디렉터리만으로
 *    항목 수·항목/전체 크기·압축률(압축 폭탄)·절대 경로·`..`·중복(대소문자·정규화 충돌) 경로를 거절한다.
 *    종류를 알기 전에는 Blender 패키지 가져오기와 같은(더 넓은) 한도로 읽고, 매니페스트가 프로젝트일 때만
 *    프로젝트 한도(`CHARACTER_PROJECT_ZIP_LIMITS`)로 다시 연다. 그래서 Blender 패키지가 프로젝트 한도에 걸리지 않는다.
 * 2. 매니페스트: 하나뿐이어야 하고, `kind`로 Blender 패키지와 프로젝트를 가른다. 더 새 스키마는 거절한다.
 * 3. 항목: 목록에 있는 항목마다 존재·길이(풀기 전)·SHA-256·미디어 형식을 확인한다. 실패한 항목은 이유와 함께
 *    보고하고 결과에서 뺀다(부분 적용하지 않는다). 목록에 없는 파일은 무시하고 보고한다.
 */
import {
  readStudioZipArchive,
  STUDIO_ZIP_READER_LIMITS,
  StudioZipReaderError,
  type StudioZipArchive,
  type StudioZipEntry,
  type StudioZipInflateRawAdapter,
  type StudioZipReaderLimits,
} from "../../studio-zip-reader";
import { BLENDER_PACKAGE_LIMITS } from "../../vrm/studio-vrm-blender-package-import";

import {
  CHARACTER_PROJECT_BLENDER_PACKAGE_KIND,
  CHARACTER_PROJECT_KIND,
  CHARACTER_PROJECT_MANIFEST_MAX_BYTES,
  CHARACTER_PROJECT_MANIFEST_PATH,
  CHARACTER_PROJECT_MAX_ENTRIES,
  CharacterProjectError,
  migrateCharacterProjectManifest,
  sha256Hex,
  type CharacterProjectEntryRole,
  type CharacterProjectManifestV1,
} from "./character-project-format";

/** 경계 리더의 고정 한도보다 좁힌 프로젝트 전용 한도. */
export const CHARACTER_PROJECT_ZIP_LIMITS = Object.freeze({
  maxArchiveBytes: 400_000_000,
  // 도구가 만든 디렉터리 항목과 보고만 할 낯선 파일 몇 개를 허용한다.
  maxEntries: CHARACTER_PROJECT_MAX_ENTRIES + 23,
  maxEntryCompressedBytes: 256_000_000,
  maxEntryUncompressedBytes: 256_000_000,
  maxTotalUncompressedBytes: 400_000_000,
  maxPathBytes: 512,
  maxCompressionRatio: 100,
});

/** 종류를 알기 전 첫 읽기 한도 — Blender 패키지 가져오기(`prepareBlenderCharacterPackage`)와 같다. */
export const CHARACTER_PACKAGE_PROBE_ZIP_LIMITS = Object.freeze({
  maxArchiveBytes: STUDIO_ZIP_READER_LIMITS.maxArchiveBytes,
  maxEntries: BLENDER_PACKAGE_LIMITS.files,
  maxEntryCompressedBytes: STUDIO_ZIP_READER_LIMITS.maxEntryCompressedBytes,
  maxEntryUncompressedBytes: STUDIO_ZIP_READER_LIMITS.maxEntryUncompressedBytes,
  maxTotalUncompressedBytes: STUDIO_ZIP_READER_LIMITS.maxTotalUncompressedBytes,
  maxPathBytes: STUDIO_ZIP_READER_LIMITS.maxPathBytes,
  maxCompressionRatio: STUDIO_ZIP_READER_LIMITS.maxCompressionRatio,
});

type ZipLimits = Pick<StudioZipReaderLimits, "maxArchiveBytes" | "maxEntries"> & Partial<StudioZipReaderLimits>;

export type CharacterProjectIssueCode =
  | "entry-missing"
  | "entry-size-mismatch"
  | "entry-unreadable"
  | "entry-hash-mismatch"
  | "entry-media-mismatch"
  | "entry-invalid"
  | "entry-unlisted"
  | "entry-not-applied"
  | "model-reference";

export interface CharacterProjectIssue {
  readonly code: CharacterProjectIssueCode;
  readonly role: CharacterProjectEntryRole | null;
  readonly path: string | null;
  /** 해요체 사용자 문구. */
  readonly message: string;
  /** 원인 원문(기존 검증기 문구 등). */
  readonly detail: string | null;
  /** 참고 정보(복원은 다른 항목이 맡아 잃는 것이 없다). 확인할 문제 수에 세지 않는다. */
  readonly informational?: boolean;
}

export type CharacterProjectArchiveRead =
  | {
      readonly kind: "character-project";
      readonly manifest: CharacterProjectManifestV1;
      /** 매니페스트 경로 → SHA-256까지 확인한 바이트. */
      readonly files: ReadonlyMap<string, Uint8Array>;
      readonly issues: readonly CharacterProjectIssue[];
    }
  | { readonly kind: "blender-package" };

export interface CharacterProjectReadOptions {
  readonly signal?: AbortSignal;
  /** DecompressionStream이 없는 런타임용 raw-DEFLATE 어댑터. */
  readonly inflateRaw?: StudioZipInflateRawAdapter;
}

const ROLE_LABELS: Readonly<Record<CharacterProjectEntryRole, string>> = Object.freeze({
  model: "모델 원본",
  "avatar-forge": "아바타 포지(체형·얼굴·헤어)",
  "character-document-v3": "캐릭터 저작 문서 V3",
  "surface-ink": "3D 펜선",
  groom: "헤어 저작(그룸)",
  "surface-paint": "표면 페인팅 목록",
  "surface-paint-png": "표면 페인팅 PNG",
  presets: "파츠 프리셋",
  thumbnail: "썸네일",
});

export function characterProjectRoleLabel(role: CharacterProjectEntryRole): string {
  return ROLE_LABELS[role];
}

export function characterProjectIssue(
  code: CharacterProjectIssueCode,
  record: { readonly role: CharacterProjectEntryRole; readonly path: string | null } | null,
  message: string,
  detail: string | null = null,
): CharacterProjectIssue {
  return Object.freeze({ code, role: record?.role ?? null, path: record?.path ?? null, message, detail });
}

/**
 * 리더 오류를 사용자 문구로 바꾼다. `subject`는 무엇이 한도를 넘었는지다 — 종류를 알기 전에는 "파일",
 * 프로젝트 매니페스트를 확인한 뒤에는 "프로젝트 파일".
 */
function zipFailure(error: unknown, limits: ZipLimits = CHARACTER_PROJECT_ZIP_LIMITS, subject = "프로젝트 파일"): CharacterProjectError {
  if (!(error instanceof StudioZipReaderError)) {
    return new CharacterProjectError("archive-unreadable", `${subject}을 읽지 못했어요.`, error instanceof Error ? error.message : null);
  }
  const at = error.path ? ` (${error.path})` : "";
  const messages: Partial<Record<StudioZipReaderError["code"], string>> = {
    ABORTED: "프로젝트 파일 읽기를 취소했어요.",
    ARCHIVE_SIZE_LIMIT: `${subject}이 ${Math.round(limits.maxArchiveBytes / 1_000_000)} MB 한도를 넘었어요.`,
    ENTRY_COUNT_LIMIT: `ZIP 안의 파일 수가 안전 한도(${limits.maxEntries}개)를 넘었어요.`,
    ENTRY_SIZE_LIMIT: `ZIP 안의 파일이 크기 한도를 넘었어요${at}.`,
    TOTAL_SIZE_LIMIT: "ZIP을 모두 풀면 안전 한도를 넘는 크기가 돼요.",
    ZIP_BOMB: `압축률이 비정상적으로 높은 파일이 있어요(압축 폭탄 의심)${at}.`,
    PATH_INVALID: `절대 경로나 '..'처럼 안전하지 않은 파일 경로가 있어요${at}.`,
    PATH_DUPLICATE: `같은 이름(대소문자만 다른 이름 포함)의 파일이 두 번 들어 있어요${at}.`,
    CRC_MISMATCH: `ZIP 안의 파일이 손상됐어요${at}.`,
    ENCRYPTED_UNSUPPORTED: "암호가 걸린 ZIP은 열 수 없어요.",
  };
  if (error.code === "ABORTED") return new CharacterProjectError("aborted", messages.ABORTED ?? "", error.message);
  return new CharacterProjectError(
    "zip-unsafe",
    messages[error.code] ?? "ZIP 구조가 올바르지 않아 열 수 없어요.",
    error.message,
  );
}

function basenameKey(path: string): string {
  return (path.split("/").at(-1) ?? path).normalize("NFC").toLowerCase();
}

function pathKey(path: string): string {
  return path.normalize("NFC").toLowerCase();
}

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

function mediaMatches(mediaType: string, bytes: Uint8Array): boolean {
  if (mediaType === "image/png") return PNG_SIGNATURE.every((value, index) => bytes[index] === value);
  if (mediaType === "model/vrm" || mediaType === "model/gltf-binary") {
    return bytes.byteLength >= 20 && new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(0, true) === 0x46546c67;
  }
  if (mediaType === "application/json") {
    const first = bytes.find((value) => value !== 0x20 && value !== 0x0a && value !== 0x0d && value !== 0x09);
    return first === 0x7b || first === 0x5b;
  }
  return false;
}

async function readManifestValue(archive: StudioZipArchive, entry: StudioZipEntry, signal?: AbortSignal): Promise<unknown> {
  if (entry.uncompressedBytes > CHARACTER_PROJECT_MANIFEST_MAX_BYTES) {
    throw new CharacterProjectError("manifest-invalid", "프로젝트 설명 파일(character-package.json)이 1 MB를 넘었어요.");
  }
  let bytes: Uint8Array;
  try {
    bytes = await archive.readEntry(entry, { signal });
  } catch (error) {
    throw zipFailure(error, CHARACTER_PACKAGE_PROBE_ZIP_LIMITS, "파일");
  }
  try {
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch (error) {
    throw new CharacterProjectError("manifest-invalid", "프로젝트 설명 파일(character-package.json)을 JSON으로 읽지 못했어요.", error instanceof Error ? error.message : null);
  }
}

export async function readCharacterProjectArchive(
  source: Blob | Uint8Array,
  options: CharacterProjectReadOptions = {},
): Promise<CharacterProjectArchiveRead> {
  const { signal } = options;
  const open = async (limits: ZipLimits, subject: string): Promise<StudioZipArchive> => {
    try {
      return await readStudioZipArchive(source, { limits, signal, inflateRaw: options.inflateRaw });
    } catch (error) {
      throw zipFailure(error, limits, subject);
    }
  };
  const manifestOf = (candidate: StudioZipArchive): StudioZipEntry => {
    const manifests = candidate.entries.filter((entry) => !entry.directory && basenameKey(entry.path) === CHARACTER_PROJECT_MANIFEST_PATH);
    if (manifests.length === 0) {
      throw new CharacterProjectError("manifest-missing", "프로젝트 설명 파일(character-package.json)이 없어요. 툰스튜디오 캐릭터 프로젝트 파일인지 확인해 주세요.");
    }
    if (manifests.length > 1) {
      throw new CharacterProjectError("manifest-ambiguous", "character-package.json이 둘 이상 있어 어느 것을 열지 정할 수 없어요.");
    }
    return manifests[0] as StudioZipEntry;
  };
  // 종류를 알기 전에는 Blender 패키지 가져오기와 같은 한도로 읽는다.
  const probe = await open(CHARACTER_PACKAGE_PROBE_ZIP_LIMITS, "파일");
  const value = await readManifestValue(probe, manifestOf(probe), signal);
  const kind = typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>).kind : undefined;
  if (kind === CHARACTER_PROJECT_BLENDER_PACKAGE_KIND) return Object.freeze({ kind: "blender-package" as const });
  if (kind !== CHARACTER_PROJECT_KIND) {
    throw new CharacterProjectError("kind-unsupported", "툰스튜디오 캐릭터 프로젝트나 Blender 캐릭터 패키지가 아니에요.", typeof kind === "string" ? kind.slice(0, 80) : null);
  }
  // 프로젝트 파일이면 프로젝트 한도로 다시 연다(중앙 디렉터리만 다시 읽는다).
  const archive = await open(CHARACTER_PROJECT_ZIP_LIMITS, "프로젝트 파일");
  const files = archive.entries.filter((entry) => !entry.directory);
  const manifestEntry = manifestOf(archive);
  const manifest = migrateCharacterProjectManifest(value);
  const base = manifestEntry.path.slice(0, manifestEntry.path.length - CHARACTER_PROJECT_MANIFEST_PATH.length);
  const byPath = new Map(files.map((entry) => [pathKey(entry.path), entry] as const));
  const listed = new Set<string>([manifestEntry.path]);
  const verified = new Map<string, Uint8Array>();
  const issues: CharacterProjectIssue[] = [];
  for (const record of manifest.entries) {
    if (signal?.aborted) throw new CharacterProjectError("aborted", "프로젝트 파일 읽기를 취소했어요.");
    const label = characterProjectRoleLabel(record.role);
    const entry = byPath.get(pathKey(base + record.path));
    if (!entry) {
      issues.push(characterProjectIssue("entry-missing", record, `${label} 파일(${record.path})이 빠져 있어요.`));
      continue;
    }
    listed.add(entry.path);
    if (entry.uncompressedBytes !== record.bytes) {
      issues.push(characterProjectIssue("entry-size-mismatch", record,
        `${label} 파일(${record.path})의 크기가 설명 파일과 달라요(${entry.uncompressedBytes} ≠ ${record.bytes}바이트).`));
      continue;
    }
    let bytes: Uint8Array;
    try {
      bytes = await archive.readEntry(entry, { signal });
    } catch (error) {
      const failure = zipFailure(error);
      if (failure.code === "aborted") throw failure;
      issues.push(characterProjectIssue("entry-unreadable", record, `${label} 파일(${record.path})을 읽지 못했어요.`, failure.detail));
      continue;
    }
    if (await sha256Hex(bytes) !== record.sha256) {
      issues.push(characterProjectIssue("entry-hash-mismatch", record, `${label} 파일(${record.path})의 SHA-256이 설명 파일과 달라요. 파일이 손상됐거나 바뀌었어요.`));
      continue;
    }
    if (!mediaMatches(record.mediaType, bytes)) {
      issues.push(characterProjectIssue("entry-media-mismatch", record, `${label} 파일(${record.path})의 내용이 ${record.mediaType} 형식이 아니에요.`));
      continue;
    }
    verified.set(record.path, bytes);
  }
  for (const entry of files) {
    if (!listed.has(entry.path)) {
      issues.push(characterProjectIssue("entry-unlisted", null, `설명 파일에 없는 파일(${entry.path})은 열지 않고 무시했어요.`));
    }
  }
  return Object.freeze({ kind: "character-project" as const, manifest, files: verified, issues: Object.freeze(issues) });
}
