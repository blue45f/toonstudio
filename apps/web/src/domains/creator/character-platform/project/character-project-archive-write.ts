/**
 * 캐릭터 프로젝트 파일 쓰기 — fflate ZIP 컨테이너.
 *
 * - 이미 압축된 바이트(VRM/GLB·PNG)는 다시 압축하지 않고 STORE로 넣는다.
 * - JSON은 DEFLATE로 줄이되, 압축률이 읽기 쪽 압축 폭탄 한도의 절반(50배)을 넘으면 STORE로 넣어
 *   우리 파일이 우리 리더의 안전 검사에 걸리지 않게 한다.
 * - 매니페스트는 모든 항목의 경로·미디어 형식·길이·SHA-256을 적고 맨 앞에 둔다. 쓰기 전에 같은 파서로
 *   다시 검증해 리더가 거절할 파일을 만들지 않는다.
 */
import { deflateSync, zipSync, type Zippable } from "fflate";

import {
  CHARACTER_PROJECT_MANIFEST_MAX_BYTES,
  CHARACTER_PROJECT_MANIFEST_PATH,
  CHARACTER_PROJECT_MAX_ENTRIES,
  CHARACTER_PROJECT_ROLE_RULES,
  CharacterProjectError,
  parseCharacterProjectManifest,
  sha256Hex,
  type CharacterProjectEntryRecord,
  type CharacterProjectEntryRole,
  type CharacterProjectManifestV1,
} from "./character-project-format";

export interface CharacterProjectWriteFile {
  readonly role: CharacterProjectEntryRole;
  readonly path: string;
  readonly mediaType: string;
  readonly data: Uint8Array;
}

export interface CharacterProjectWriteInput {
  readonly manifest: Omit<CharacterProjectManifestV1, "entries">;
  readonly files: readonly CharacterProjectWriteFile[];
  /** ZIP 항목 시각. 같은 입력이면 같은 바이트가 나오도록 저장 시각을 넘긴다. */
  readonly modifiedAt?: Date;
  readonly signal?: AbortSignal;
}

export interface CharacterProjectWriteResult {
  readonly bytes: Uint8Array<ArrayBuffer>;
  readonly manifest: CharacterProjectManifestV1;
}

/** 읽기 쪽 `maxCompressionRatio`(100)보다 넉넉히 낮춘 쓰기 상한. */
const MAX_WRITE_COMPRESSION_RATIO = 50;
const COMPRESSIBLE_MEDIA_TYPES = new Set(["application/json"]);

function throwIfAborted(signal: AbortSignal | undefined): void {
  if (signal?.aborted) throw new CharacterProjectError("aborted", "프로젝트 파일 만들기를 취소했어요.");
}

function compressionLevel(mediaType: string, data: Uint8Array): 0 | 6 {
  if (!COMPRESSIBLE_MEDIA_TYPES.has(mediaType) || data.byteLength < 512) return 0;
  const compressed = deflateSync(data, { level: 6 });
  return compressed.byteLength > 0 && data.byteLength / compressed.byteLength <= MAX_WRITE_COMPRESSION_RATIO ? 6 : 0;
}

function assertFile(file: CharacterProjectWriteFile): void {
  const rule = CHARACTER_PROJECT_ROLE_RULES[file.role];
  if (!rule.path.test(file.path) || !rule.mediaTypes.includes(file.mediaType)) {
    throw new CharacterProjectError("save-failed", "프로젝트 파일 항목 경로가 올바르지 않아요.", `${file.role}: ${file.path}`);
  }
  if (file.data.byteLength < 1 || file.data.byteLength > rule.maxBytes) {
    throw new CharacterProjectError("save-failed", "프로젝트 파일 항목이 크기 한도를 넘었어요.", `${file.path}: ${file.data.byteLength} bytes`);
  }
}

/** ZIP 날짜 필드는 1980~2099년만 담는다. 범위 밖 시계는 고정 시각으로 대신한다. */
function zipTime(value: Date | undefined): Date {
  const time = value ?? new Date();
  const year = time.getFullYear();
  return Number.isFinite(time.getTime()) && year >= 1980 && year <= 2099 ? time : new Date(2026, 0, 1);
}

export async function writeCharacterProjectArchive(input: CharacterProjectWriteInput): Promise<CharacterProjectWriteResult> {
  if (input.files.length > CHARACTER_PROJECT_MAX_ENTRIES) {
    throw new CharacterProjectError("save-failed", "프로젝트 파일에 넣을 항목이 너무 많아요.");
  }
  const entries: CharacterProjectEntryRecord[] = [];
  for (const file of input.files) {
    throwIfAborted(input.signal);
    assertFile(file);
    entries.push(Object.freeze({
      role: file.role,
      path: file.path,
      mediaType: file.mediaType,
      bytes: file.data.byteLength,
      sha256: await sha256Hex(file.data),
    }));
  }
  throwIfAborted(input.signal);
  const manifestValue = { ...input.manifest, entries };
  // 리더와 같은 파서로 확인한다. 실패하면 파일을 만들지 않는다.
  const manifest = parseCharacterProjectManifest(JSON.parse(JSON.stringify(manifestValue)));
  const manifestBytes = new TextEncoder().encode(`${JSON.stringify(manifestValue, null, 2)}\n`);
  if (manifestBytes.byteLength > CHARACTER_PROJECT_MANIFEST_MAX_BYTES) {
    throw new CharacterProjectError("save-failed", "프로젝트 설명 파일이 1 MB를 넘었어요.");
  }
  const mtime = zipTime(input.modifiedAt);
  // 객체 키 삽입 순서가 ZIP 항목 순서다. 매니페스트를 맨 앞에 둔다.
  const zippable: Zippable = {
    [CHARACTER_PROJECT_MANIFEST_PATH]: [manifestBytes, { level: compressionLevel("application/json", manifestBytes), mtime }],
  };
  for (const file of input.files) {
    zippable[file.path] = [file.data, { level: compressionLevel(file.mediaType, file.data), mtime }];
  }
  throwIfAborted(input.signal);
  return Object.freeze({ bytes: zipSync(zippable), manifest });
}
