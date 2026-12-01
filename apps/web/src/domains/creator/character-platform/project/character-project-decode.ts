/**
 * 검증한 항목 바이트를 기존 계약의 검증기·정규화기로 해석해 "열기 계획"을 만든다.
 *
 * - 아바타 포지: `sanitizeAvatarForgeState`(체형 비율·둘레 `bodyShape` 포함, 이전 포지 버전 이행 포함)
 * - 저작 문서: `parseCharacterDocumentV3` · 3D 펜선: `parseCharacterSurfaceInkDocument` + `validateCharacterSurfaceInkDocument`
 * - 그룸: `validateCharacterGroomDocument` · 프리셋: `parseCharacterPartPresetV1`
 * - 표면 페인팅: 장면 문서 계약의 텍스처 레코드 규칙 + PNG 항목의 해시 대조
 *
 * 해석에 실패한 항목은 통째로 빼고 이유를 보고한다(부분 적용하지 않는다). 모델은 반드시 있어야 하므로
 * 모델이 없거나 깨졌으면 열기 전체를 멈춘다. 저작 문서가 멀쩡하면 3D 펜선·그룸은 문서에서 복원하므로 그 보조
 * 파일의 문제는 참고 정보로만 남긴다.
 *
 * 이용 조건은 모델 바이트에서 다시 읽는다(VRM). GLB나 참조만 있는 모델은 매니페스트에 적힌 값뿐이라
 * `licenseSource: "manifest"`로 표시해 화면이 "확인 안 됨"으로 알리게 한다. 번들 고지는 매니페스트가 아니라
 * 이 기기의 카탈로그에서 번들 ID로 다시 얻는다.
 */
import { sanitizeAvatarForgeState, type AvatarForgeState } from "../../vrm/studio-vrm-avatar-forge";
import { isCanonicalStudioVrmTexturePaintBindingDescriptor } from "../../vrm/studio-vrm-texture-paint-binding";
import { canonicalizeStudioVrmTexturePaintChannel } from "../../vrm/studio-vrm-texture-paint-channel";
import { inspectVrmGlbBytes, SAMPLE_VRMS, type BundledVrmLicenseNotice } from "../../vrm/vrm-library";
import {
  parseCharacterDocumentV3,
  type CharacterDocumentV3,
} from "../document/character-document-v3";
import { validateCharacterGroomDocument, type CharacterGroomDocument } from "../groom/character-groom-document";
import { parseCharacterPartPresetV1, type CharacterPartPresetV1 } from "../presets/character-part-preset";
import { validateCharacterSurfaceInkDocument, type CharacterSurfaceInkDocument } from "../surface-ink/character-surface-ink";
import { parseCharacterSurfaceInkDocument } from "../surface-ink/character-surface-ink-storage";

import { characterProjectIssue, characterProjectRoleLabel, type CharacterProjectIssue } from "./character-project-archive-read";
import { characterProjectBundledNotice, describeCharacterProjectModelLicense } from "./character-project-license";
import {
  CHARACTER_PROJECT_MAX_PAINT_PNGS,
  CharacterProjectError,
  characterProjectReferenceReasonLabel,
  type CharacterProjectEntryRecord,
  type CharacterProjectEntryRole,
  type CharacterProjectManifestV1,
  type CharacterProjectModelLicense,
  type CharacterProjectModelSource,
} from "./character-project-format";

import type { StudioVrmSurfacePaintSettings, StudioVrmSurfacePaintTexture } from "../../vrm/studio-vrm-scene-document";

export interface CharacterProjectSurfacePaintPlan {
  readonly settings: StudioVrmSurfacePaintSettings;
  /** `sha256:<hex>` → PNG 바이트(매니페스트 SHA-256 확인 완료). */
  readonly pngs: ReadonlyMap<string, Uint8Array>;
}

export type CharacterProjectModelPlan =
  | { readonly kind: "embedded"; readonly bytes: Uint8Array; readonly fileName: string }
  | { readonly kind: "reference" };

export interface CharacterProjectOpenPlan {
  readonly origin: "character-project" | "blender-package";
  readonly manifest: CharacterProjectManifestV1;
  readonly model: CharacterProjectModelPlan;
  /** VRM 바이트가 있으면 바이트에서 다시 읽은 이용 조건, GLB·참조뿐이면 매니페스트에 적힌 값(번들 고지는 카탈로그). */
  readonly license: CharacterProjectModelLicense;
  /** `manifest`면 파일에 적힌 값을 확인할 방법이 없었다는 뜻이다. 화면은 "확인 안 됨"으로 알리고 개인 이동용 안내를 끄지 않는다. */
  readonly licenseSource: "model" | "manifest";
  readonly avatarForge: AvatarForgeState | null;
  readonly documentV3: CharacterDocumentV3 | null;
  readonly surfaceInk: CharacterSurfaceInkDocument | null;
  readonly groom: CharacterGroomDocument | null;
  readonly surfacePaint: CharacterProjectSurfacePaintPlan | null;
  readonly presets: readonly CharacterPartPresetV1[] | null;
  readonly thumbnail: Uint8Array | null;
  readonly issues: readonly CharacterProjectIssue[];
}

const SHA256_HASH = /^sha256:[0-9a-f]{64}$/u;
const MAX_PRESETS = 500;
const MAX_THUMBNAIL_EDGE = 4_096;

function decodeText(bytes: Uint8Array): string {
  return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
}

function reason(error: unknown): string | null {
  return error instanceof Error && error.message ? error.message.slice(0, 500) : null;
}

function entryFor(manifest: CharacterProjectManifestV1, role: CharacterProjectEntryRole): CharacterProjectEntryRecord | undefined {
  return manifest.entries.find((entry) => entry.role === role);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function decodeAvatarForge(text: string): AvatarForgeState {
  const value: unknown = JSON.parse(text);
  if (!isRecord(value) || typeof value.version !== "number" || (value.version >= 4 && !isRecord(value.proportions))) {
    throw new Error("아바타 포지 상태 형식이 아니에요.");
  }
  return sanitizeAvatarForgeState(value);
}

function decodeSurfaceInk(text: string): CharacterSurfaceInkDocument {
  return validateCharacterSurfaceInkDocument(parseCharacterSurfaceInkDocument(text));
}

function decodePresets(text: string): readonly CharacterPartPresetV1[] {
  const value: unknown = JSON.parse(text);
  if (!Array.isArray(value) || value.length > MAX_PRESETS) throw new Error("프리셋 목록 형식이 아니에요.");
  return Object.freeze(value.map(parseCharacterPartPresetV1));
}

function isTexture(value: unknown, version: 1 | 2): value is StudioVrmSurfacePaintTexture {
  if (!isRecord(value)) return false;
  const textureSlot = canonicalizeStudioVrmTexturePaintChannel(value.textureSlot);
  if (!textureSlot || typeof value.bindingKey !== "string" || typeof value.materialLocator !== "string") return false;
  if (!isCanonicalStudioVrmTexturePaintBindingDescriptor({ bindingKey: value.bindingKey, materialLocator: value.materialLocator, textureSlot })) return false;
  if (version === 1 && textureSlot !== "baseColor") return false;
  return typeof value.hash === "string" && SHA256_HASH.test(value.hash) && value.mime === "image/png"
    && [value.byteSize, value.width, value.height].every((item) => typeof item === "number" && Number.isSafeInteger(item) && item > 0)
    && (value.width as number) <= 4_096 && (value.height as number) <= 4_096;
}

function decodeSurfacePaint(
  text: string,
  manifest: CharacterProjectManifestV1,
  files: ReadonlyMap<string, Uint8Array>,
  issues: CharacterProjectIssue[],
): CharacterProjectSurfacePaintPlan | null {
  const value: unknown = JSON.parse(text);
  if (!isRecord(value) || (value.version !== 1 && value.version !== 2) || !Array.isArray(value.textures)
    || value.textures.length > CHARACTER_PROJECT_MAX_PAINT_PNGS) {
    throw new Error("표면 페인팅 목록 형식이 아니에요.");
  }
  const version = value.version;
  const textures: StudioVrmSurfacePaintTexture[] = [];
  const pngs = new Map<string, Uint8Array>();
  for (const texture of value.textures) {
    if (!isTexture(texture, version)) throw new Error("표면 페인팅 텍스처 레코드가 올바르지 않아요.");
    const path = `paint/${texture.hash.slice("sha256:".length)}.png`;
    const record = manifest.entries.find((entry) => entry.role === "surface-paint-png" && entry.path === path);
    const bytes = files.get(path);
    if (!record) {
      issues.push(characterProjectIssue("entry-missing", { role: "surface-paint-png", path }, `표면 페인팅 PNG(${path})가 설명 파일에 없어 그 재질은 복원하지 않아요.`));
      continue;
    }
    // PNG 항목 자체의 문제(누락·해시 불일치)는 리더가 이미 보고했다. 그 텍스처만 빼고 나머지를 복원한다.
    if (!bytes) continue;
    if (bytes.byteLength !== texture.byteSize) {
      issues.push(characterProjectIssue("entry-invalid", record, `표면 페인팅 PNG(${path}) 크기가 텍스처 기록과 달라 그 재질은 복원하지 않아요.`));
      continue;
    }
    textures.push(texture);
    pngs.set(texture.hash, bytes);
  }
  if (textures.length === 0) return null;
  return Object.freeze({ settings: Object.freeze({ version, textures: Object.freeze(textures) }), pngs });
}

function pngSize(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes.byteLength < 24) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(12) !== 0x49484452) return null;
  return { width: view.getUint32(16), height: view.getUint32(20) };
}

/** 번들 모델이면 이 기기 카탈로그의 고지(매니페스트의 고지는 쓰지 않는다). */
function catalogNotice(source: CharacterProjectModelSource): BundledVrmLicenseNotice | null {
  return source.kind === "bundled" ? SAMPLE_VRMS.find((sample) => sample.id === source.bundledId)?.licenseNotice ?? null : null;
}

/** 확인할 수 없는 매니페스트 이용 조건 — 고지만 카탈로그 값으로 바꾼다. */
function manifestLicense(manifest: CharacterProjectManifestV1): CharacterProjectModelLicense {
  return Object.freeze({ ...manifest.model.license, bundledNotice: characterProjectBundledNotice(catalogNotice(manifest.model.source)) });
}

function decodeModel(manifest: CharacterProjectManifestV1, files: ReadonlyMap<string, Uint8Array>, issues: CharacterProjectIssue[]): {
  readonly model: CharacterProjectModelPlan;
  readonly license: CharacterProjectModelLicense;
  readonly licenseSource: CharacterProjectOpenPlan["licenseSource"];
} {
  if (manifest.model.storage === "reference") {
    const why = manifest.model.referenceReason ? characterProjectReferenceReasonLabel(manifest.model.referenceReason) : "";
    issues.push(characterProjectIssue("model-reference", { role: "model", path: null },
      `모델 원본 대신 참조만 들어 있어요(${why}). 이 기기에 같은 모델이 있어야 열려요.`));
    return { model: { kind: "reference" }, license: manifestLicense(manifest), licenseSource: "manifest" };
  }
  const record = entryFor(manifest, "model");
  const bytes = record ? files.get(record.path) : undefined;
  if (!record || !bytes) {
    const cause = issues.find((issue) => issue.role === "model");
    throw new CharacterProjectError("model-missing", "모델 원본이 빠졌거나 손상돼 프로젝트를 열 수 없어요. 모델은 꼭 있어야 해요.", cause?.message ?? null);
  }
  let gltfJson: unknown = null;
  try {
    if (record.mediaType === "model/vrm") gltfJson = inspectVrmGlbBytes(bytes).json;
    else {
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      if (view.getUint32(4, true) !== 2 || view.getUint32(8, true) !== bytes.byteLength) throw new Error("GLB 2.0 헤더가 올바르지 않아요.");
    }
  } catch (error) {
    throw new CharacterProjectError("model-invalid", "모델 원본이 올바른 VRM/GLB 파일이 아니라 프로젝트를 열 수 없어요.", reason(error));
  }
  const fileName = record.path.slice("model/".length);
  const model: CharacterProjectModelPlan = { kind: "embedded", bytes, fileName };
  if (gltfJson === null) return { model, license: manifestLicense(manifest), licenseSource: "manifest" };
  const license = describeCharacterProjectModelLicense({ gltfJson, bundledNotice: catalogNotice(manifest.model.source) });
  return { model, license, licenseSource: "model" };
}

/** 저작 문서가 이 역할의 내용(3D 펜선·그룸)을 싣고 있는지. 실었으면 복원은 문서가 맡는다. */
export function characterProjectDocumentCarries(document: CharacterDocumentV3, role: CharacterProjectEntryRole): boolean {
  if (role === "surface-ink") return document.surfaceInk.layers.some((layer) => layer.strokes.length > 0);
  if (role === "groom") return document.groom.groups.length > 0;
  return false;
}

/** 저작 문서가 같은 내용을 싣고 있으면 보조 파일의 문제는 잃는 것이 없으므로 참고 정보로 바꾼다. */
function documentCarriedNote(document: CharacterDocumentV3, issue: CharacterProjectIssue): CharacterProjectIssue {
  if (!issue.role || issue.informational || !characterProjectDocumentCarries(document, issue.role)) return issue;
  return Object.freeze({ ...issue, informational: true, message: `${issue.message} 복원은 저작 문서에서 해요.` });
}

/** 검증된 읽기 결과를 열기 계획으로 만든다. 모델이 없거나 깨졌으면 `CharacterProjectError`를 던진다. */
export function decodeCharacterProjectEntries(read: {
  readonly manifest: CharacterProjectManifestV1;
  readonly files: ReadonlyMap<string, Uint8Array>;
  readonly issues: readonly CharacterProjectIssue[];
}): CharacterProjectOpenPlan {
  const { manifest, files } = read;
  const issues: CharacterProjectIssue[] = [...read.issues];
  const { model, license, licenseSource } = decodeModel(manifest, files, issues);
  const decode = <T>(role: CharacterProjectEntryRole, run: (text: string, bytes: Uint8Array) => T): T | null => {
    const record = entryFor(manifest, role);
    const bytes = record ? files.get(record.path) : undefined;
    if (!record || !bytes) return null;
    try {
      return run(role === "thumbnail" ? "" : decodeText(bytes), bytes);
    } catch (error) {
      issues.push(characterProjectIssue("entry-invalid", record,
        `${characterProjectRoleLabel(role)} 파일(${record.path})을 해석하지 못해 복원하지 않아요.`, reason(error)));
      return null;
    }
  };
  const avatarForge = decode("avatar-forge", decodeAvatarForge);
  const documentV3 = decode("character-document-v3", (text) => parseCharacterDocumentV3(JSON.parse(text)));
  const surfaceInk = decode("surface-ink", decodeSurfaceInk);
  const groom = decode("groom", (text) => validateCharacterGroomDocument(JSON.parse(text)));
  const surfacePaint = decode("surface-paint", (text) => decodeSurfacePaint(text, manifest, files, issues));
  const presets = decode("presets", decodePresets);
  const thumbnail = decode("thumbnail", (_text, bytes) => {
    const size = pngSize(bytes);
    if (!size || size.width < 1 || size.height < 1 || size.width > MAX_THUMBNAIL_EDGE || size.height > MAX_THUMBNAIL_EDGE) {
      throw new Error("썸네일 PNG 크기가 올바르지 않아요.");
    }
    return bytes;
  });
  return Object.freeze({
    origin: "character-project" as const,
    manifest,
    model,
    license,
    licenseSource,
    avatarForge,
    documentV3,
    surfaceInk,
    groom,
    surfacePaint,
    presets,
    thumbnail,
    issues: Object.freeze(documentV3 ? issues.map((issue) => documentCarriedNote(documentV3, issue)) : issues),
  });
}
