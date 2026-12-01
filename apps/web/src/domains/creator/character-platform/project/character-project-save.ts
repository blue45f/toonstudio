/**
 * 지금 셰이퍼 상태를 캐릭터 프로젝트 파일 바이트로 모은다(브라우저 전용, 화면에서 지연 로드).
 *
 * 항목과 바이트 출처:
 * - 모델: 번들 샘플은 같은 출처 정적 파일(`selectableSampleVrmUrl`)을 다시 받고, 업로드·생성 VRM은 이 기기
 *   라이브러리(SQLite/OPFS) 행의 Blob을, 현재 탭에만 있는 모델은 포저의 메모리 사본을, 작품 컷 채색 세션은
 *   세션이 받은 Blob을 그대로 넣는다. 바이트를 얻지 못하면 이유와 함께 참조(번들 ID 또는 SHA-256)만 남긴다.
 * - 아바타 포지: 포저의 현재 상태를 `sanitizeAvatarForgeState`로 정규화(체형 비율·둘레 포함).
 * - 저작 문서·3D 펜선·그룸: 저작 권위의 현재 문서(V3 직렬화기, 펜선·그룸은 문서 안의 같은 값).
 * - 표면 페인팅: 기존 영속 경로(`persistStudioVrmTexturePaintRuntime`)로 PNG를 만들되, 라이브러리에 쓰지 않고
 *   이 파일로만 모은다(내보내기 ZIP과 같은 방식).
 * - 프리셋: 이 캐릭터와 관련된 개인 파츠 프리셋. 썸네일: 지금 장면을 320 px로 캡처.
 *
 * 저장은 누른 순간의 상태 하나로 만든다. 문서·포지는 그때의 값을, 표면 페인팅 런타임과 캡처 장면은 그때 잡은
 * 객체(`sources`)를 쓴다. 기다리는 일이 끝날 때마다 `isCurrent`로 모델·VRM이 그대로인지 확인하고, 바뀌었으면
 * 다른 캐릭터의 페인팅·썸네일이 섞이지 않게 `target-changed`로 멈춘다.
 */
import { createAvatarForgeState, sanitizeAvatarForgeState } from "../../vrm/studio-vrm-avatar-forge";
import { captureStudioVrmRgba, encodeStudioVrmCapturePngBlob } from "../../vrm/studio-vrm-raster-capture";
import { persistStudioVrmTexturePaintRuntime } from "../../vrm/studio-vrm-texture-paint-persistence";
import {
  canonicalizeVrmContentHash,
  getStoredVrmModel,
  inspectVrmGlbBytes,
  isUsableVrmAssetResponse,
  selectableSampleVrmUrl,
  type VrmLibraryEntry,
} from "../../vrm/vrm-library";
import { serializeCharacterDocumentV3, type CharacterDocumentV3 } from "../document/character-document-v3";
import { characterRuntimeThumbnailSize } from "../thumbnail/character-runtime-thumbnail-store";

import { writeCharacterProjectArchive, type CharacterProjectWriteFile } from "./character-project-archive-write";
import {
  CHARACTER_PROJECT_FILE_SUFFIX,
  CHARACTER_PROJECT_KIND,
  CHARACTER_PROJECT_ROLE_RULES,
  CHARACTER_PROJECT_SCHEMA_VERSION,
  CHARACTER_PROJECT_TEXT_LIMITS,
  CharacterProjectError,
  characterProjectFileStem,
  characterProjectModelFileName,
  characterProjectName,
  characterProjectReferenceReasonLabel,
  sha256Hex,
  type CharacterProjectManifestV1,
  type CharacterProjectModelMediaType,
  type CharacterProjectModelReferenceReason,
  type CharacterProjectModelSource,
} from "./character-project-format";
import { pickCharacterProjectPresets } from "./character-project-identity";
import { characterProjectLicenseNeedsPersonalUseNotice, describeCharacterProjectModelLicense } from "./character-project-license";

import type { CharacterPartPresetV1 } from "../presets/character-part-preset";
import type { StudioVrmSurfacePaintSettings } from "../../vrm/studio-vrm-scene-document";
import type { StudioVrmPoserHost } from "../../vrm/StudioVrmPoserHost";
import type * as THREE from "three";

export type CharacterProjectSaveStep = "model" | "paint" | "thumbnail" | "archive";

export interface CharacterProjectSaveNote {
  readonly code: "model-reference" | "license-personal" | "thumbnail-skipped" | "model-not-vrm";
  readonly message: string;
}

export interface CharacterProjectPaintCollection {
  readonly settings: StudioVrmSurfacePaintSettings;
  /** `sha256:<hex>` → PNG 바이트. */
  readonly pngs: ReadonlyMap<string, Uint8Array>;
}

export type CharacterProjectSavePaintRuntime = Parameters<typeof persistStudioVrmTexturePaintRuntime>[0];

/** 썸네일을 그릴 장면(포저 캡처 ref의 값과 같은 모양). */
export interface CharacterProjectSaveCapture {
  readonly gl?: THREE.WebGLRenderer | null;
  readonly scene?: THREE.Scene | null;
  readonly camera?: THREE.Camera | null;
}

/** 저장을 누른 순간에 잡은 런타임 객체. 기다리는 동안 ref가 다른 모델의 것으로 바뀌어도 이 값을 쓴다. */
export interface CharacterProjectSaveSources {
  readonly paintRuntime: CharacterProjectSavePaintRuntime | null;
  readonly capture: CharacterProjectSaveCapture | null;
}

export interface CharacterProjectSaveDependencies {
  readonly fetchBundledModel: (url: string, signal?: AbortSignal) => Promise<Uint8Array | null>;
  readonly readStoredModel: (id: string) => Promise<Blob | null>;
  readonly collectPaint: (runtime: CharacterProjectSavePaintRuntime | null, h: StudioVrmPoserHost, signal?: AbortSignal) => Promise<CharacterProjectPaintCollection | null>;
  readonly captureThumbnail: (capture: CharacterProjectSaveCapture | null, h: StudioVrmPoserHost, signal?: AbortSignal) => Promise<Uint8Array | null>;
}

export interface CharacterProjectSaveInput {
  readonly h: StudioVrmPoserHost;
  /** 저작 권위의 현재 문서(미리보기가 아닌 확정 문서). */
  readonly document: CharacterDocumentV3;
  readonly presets: readonly CharacterPartPresetV1[];
  readonly projectId: string;
  readonly createdAt: string;
  readonly now?: Date;
  readonly signal?: AbortSignal;
  /** 누른 순간의 표면 페인팅 런타임·캡처 장면. 없으면 시작할 때 `h`의 ref에서 한 번 읽는다. */
  readonly sources?: CharacterProjectSaveSources;
  /** 저장을 누른 모델·VRM이 아직 화면의 것인지. false면 `target-changed`로 멈춘다. */
  readonly isCurrent?: () => boolean;
  readonly onStep?: (step: CharacterProjectSaveStep) => void;
  readonly dependencies?: Partial<CharacterProjectSaveDependencies>;
}

export interface CharacterProjectSaveResult {
  readonly bytes: Uint8Array<ArrayBuffer>;
  readonly manifest: CharacterProjectManifestV1;
  readonly fileName: string;
  readonly notes: readonly CharacterProjectSaveNote[];
}

function throwIfAborted(signal: AbortSignal | undefined): void {
  if (signal?.aborted) throw new CharacterProjectError("aborted", "프로젝트 파일 만들기를 취소했어요.");
}

function targetChanged(): CharacterProjectError {
  return new CharacterProjectError("target-changed", "저장하는 동안 캐릭터나 모델이 바뀌어 저장을 멈췄어요. 다시 저장해 주세요.");
}

/** 누른 순간의 ref 값을 읽는다(호출한 쪽이 `sources`를 넘기지 않았을 때만 쓴다). */
export function readCharacterProjectSaveSources(h: StudioVrmPoserHost): CharacterProjectSaveSources {
  return Object.freeze({ paintRuntime: h.texturePaintRuntimeRef?.current ?? null, capture: h.captureRef?.current ?? null });
}

async function defaultFetchBundledModel(url: string, signal?: AbortSignal): Promise<Uint8Array | null> {
  try {
    const response = await fetch(url, { signal, credentials: "same-origin" });
    if (!isUsableVrmAssetResponse(response)) return null;
    return new Uint8Array(await response.arrayBuffer());
  } catch (error) {
    if (signal?.aborted) throw error;
    return null;
  }
}

async function defaultReadStoredModel(id: string): Promise<Blob | null> {
  return (await getStoredVrmModel(id))?.blob ?? null;
}

async function defaultCollectPaint(
  runtime: CharacterProjectSavePaintRuntime | null,
  h: StudioVrmPoserHost,
  signal?: AbortSignal,
): Promise<CharacterProjectPaintCollection | null> {
  if (!runtime || typeof runtime.exportPaintedTargets !== "function") return null;
  const pngs = new Map<string, Uint8Array>();
  const settings = await persistStudioVrmTexturePaintRuntime(runtime, {
    signal,
    includeRestoredArtifacts: true,
    pngSession: h.pngSessionRef?.current ?? undefined,
    dependencies: {
      // 파일이 바이트를 소유한다. 라이브러리 참조를 새로 잡거나 모델·문서 기록을 바꾸지 않는다.
      saveArtifact: async (artifact) => {
        pngs.set(artifact.metadata.contentHash, new Uint8Array(await artifact.archiveEntry.data.arrayBuffer()));
        return { receipt: artifact.metadata, deduplicated: false, creationReceipt: null, mutationGeneration: null };
      },
    },
  });
  return settings.textures.length > 0 ? Object.freeze({ settings, pngs }) : null;
}

async function defaultCaptureThumbnail(
  capture: CharacterProjectSaveCapture | null,
  h: StudioVrmPoserHost,
  signal?: AbortSignal,
): Promise<Uint8Array | null> {
  if (!capture?.gl || !capture.scene || !capture.camera) return null;
  if (typeof h.acquireVrmCaptureOperation !== "function" || typeof h.releaseVrmCaptureOperation !== "function"
    || !h.acquireVrmCaptureOperation("export")) return null;
  const size = characterRuntimeThumbnailSize({ gl: capture.gl, camera: capture.camera });
  let rgba: Uint8ClampedArray;
  let releaseHelpers: (() => void) | undefined;
  try {
    releaseHelpers = h.acquireVrmCaptureHelperLease?.({ subjectOnly: true });
    rgba = captureStudioVrmRgba(capture.gl, capture.scene, capture.camera, size, { alpha: 0 });
  } finally {
    try { releaseHelpers?.(); } finally { h.releaseVrmCaptureOperation("export"); }
  }
  const blob = await encodeStudioVrmCapturePngBlob(rgba, size, { signal, session: h.pngSessionRef?.current ?? undefined });
  return new Uint8Array(await blob.arrayBuffer());
}

interface ResolvedModel {
  readonly entry: VrmLibraryEntry;
  readonly source: CharacterProjectModelSource;
  readonly bytes: Uint8Array | null;
  readonly missingReason: CharacterProjectModelReferenceReason;
}

function activeEntry(h: StudioVrmPoserHost): VrmLibraryEntry | null {
  const id = typeof h.activeModelId === "string" ? h.activeModelId : "";
  const entries: readonly VrmLibraryEntry[] = Array.isArray(h.libraryEntries) ? h.libraryEntries : [];
  const session = h.cutPaintSession;
  if (session && session.entry.id === id) return session.entry;
  return entries.find((entry) => entry.id === id) ?? null;
}

async function resolveModel(h: StudioVrmPoserHost, deps: CharacterProjectSaveDependencies, signal?: AbortSignal): Promise<ResolvedModel> {
  const entry = activeEntry(h);
  if (!entry) throw new CharacterProjectError("precondition", "지금 모델의 라이브러리 정보를 찾지 못해 저장할 수 없어요.");
  const session = h.cutPaintSession;
  const blobBytes = async (blob: Blob | null | undefined) => blob ? new Uint8Array(await blob.arrayBuffer()) : null;
  try {
    if (session && session.entry === entry) {
      return { entry, source: { kind: "work" }, bytes: await blobBytes(session.blob), missingReason: "read-failed" };
    }
    if (entry.source === "sample") {
      const url = selectableSampleVrmUrl(entry.id);
      return { entry, source: { kind: "bundled", bundledId: entry.id }, bytes: url ? await deps.fetchBundledModel(url, signal) : null, missingReason: "bundled-unavailable" };
    }
    if (entry.source === "memory") {
      const stored: unknown = h.memoryVrmModelsRef?.current?.get?.(entry.id);
      const blob = typeof stored === "object" && stored !== null && "blob" in stored && stored.blob instanceof Blob ? stored.blob : null;
      return { entry, source: { kind: "memory" }, bytes: await blobBytes(blob), missingReason: "memory-copy-missing" };
    }
    return { entry, source: { kind: "library" }, bytes: await blobBytes(await deps.readStoredModel(entry.id)), missingReason: "library-row-missing" };
  } catch {
    // 바이트를 읽지 못한 것은 저장 실패가 아니라 참조 저장 사유다. 취소만 그대로 멈춘다.
    if (signal?.aborted) throw new CharacterProjectError("aborted", "프로젝트 파일 만들기를 취소했어요.");
    const source: CharacterProjectModelSource = entry.source === "sample" ? { kind: "bundled", bundledId: entry.id }
      : entry.source === "memory" ? { kind: "memory" } : { kind: "library" };
    return { entry, source, bytes: null, missingReason: "read-failed" };
  }
}

function json(value: unknown): Uint8Array {
  return new TextEncoder().encode(JSON.stringify(value));
}

export async function buildCharacterProjectFile(input: CharacterProjectSaveInput): Promise<CharacterProjectSaveResult> {
  const { h, signal } = input;
  const deps: CharacterProjectSaveDependencies = {
    fetchBundledModel: defaultFetchBundledModel,
    readStoredModel: defaultReadStoredModel,
    collectPaint: defaultCollectPaint,
    captureThumbnail: defaultCaptureThumbnail,
    ...input.dependencies,
  };
  const notes: CharacterProjectSaveNote[] = [];
  const now = input.now ?? new Date();
  const sources = input.sources ?? readCharacterProjectSaveSources(h);
  const ensureCurrent = () => {
    throwIfAborted(signal);
    if (input.isCurrent && !input.isCurrent()) throw targetChanged();
  };
  input.onStep?.("model");
  const resolved = await resolveModel(h, deps, signal);
  ensureCurrent();
  const tooLarge = resolved.bytes !== null && resolved.bytes.byteLength > CHARACTER_PROJECT_ROLE_RULES.model.maxBytes;
  const embedded = resolved.bytes !== null && !tooLarge ? resolved.bytes : null;
  let gltfJson: unknown = null;
  let mediaType: CharacterProjectModelMediaType = "model/vrm";
  if (resolved.bytes) {
    try {
      gltfJson = inspectVrmGlbBytes(resolved.bytes).json;
    } catch {
      mediaType = "model/gltf-binary";
      notes.push({ code: "model-not-vrm", message: "모델에서 VRM 정보를 읽지 못해 GLB로 넣었어요. 이용 조건은 확인되지 않은 것으로 기록했어요." });
    }
  }
  const sha256 = resolved.bytes ? await sha256Hex(resolved.bytes) : canonicalizeVrmContentHash(resolved.entry.contentHash)?.slice("sha256:".length) ?? null;
  ensureCurrent();
  const referenceReason = embedded ? null : tooLarge ? "too-large" : resolved.missingReason;
  if (referenceReason) {
    notes.push({ code: "model-reference", message: `모델 원본은 넣지 못하고 참조만 저장했어요(${characterProjectReferenceReasonLabel(referenceReason)}). 다른 기기에서는 같은 모델이 있어야 열 수 있어요.` });
  }
  const license = describeCharacterProjectModelLicense({
    gltfJson,
    authority: resolved.entry.licenseAuthority ?? null,
    bundledNotice: resolved.entry.licenseNotice ?? null,
  });
  if (characterProjectLicenseNeedsPersonalUseNotice(license)) {
    notes.push({ code: "license-personal", message: "모델 이용 조건이 재배포를 허락하는지 확인되지 않았어요. 이 파일은 본인 기기 사이에서 옮기는 용도로만 쓰세요." });
  }

  const displayName = characterProjectName(resolved.entry.name || (typeof h.modelName === "string" ? h.modelName : ""), "캐릭터", CHARACTER_PROJECT_TEXT_LIMITS.displayName);
  const files: CharacterProjectWriteFile[] = [];
  if (embedded) files.push({ role: "model", path: characterProjectModelFileName(displayName, mediaType), mediaType, data: embedded });
  files.push({ role: "avatar-forge", path: "state/avatar-forge.json", mediaType: "application/json", data: json(sanitizeAvatarForgeState(h.avatarForgeState ?? createAvatarForgeState())) });
  const document = input.document;
  files.push({ role: "character-document-v3", path: "state/character-document-v3.json", mediaType: "application/json", data: new TextEncoder().encode(serializeCharacterDocumentV3(document)) });
  if (document.surfaceInk.layers.some((layer) => layer.strokes.length > 0)) {
    files.push({ role: "surface-ink", path: "state/surface-ink.json", mediaType: "application/json", data: json(document.surfaceInk) });
  }
  if (document.groom.groups.length > 0) files.push({ role: "groom", path: "state/groom.json", mediaType: "application/json", data: json(document.groom) });

  input.onStep?.("paint");
  let paint: CharacterProjectPaintCollection | null;
  try {
    paint = await deps.collectPaint(sources.paintRuntime, h, signal);
  } catch (error) {
    // 모델이 바뀌어 런타임이 정리됐다면 그 오류 대신 무엇이 바뀌었는지 알린다.
    ensureCurrent();
    throw error;
  }
  ensureCurrent();
  if (paint) {
    files.push({ role: "surface-paint", path: "state/surface-paint.json", mediaType: "application/json", data: json(paint.settings) });
    for (const [hash, bytes] of paint.pngs) {
      files.push({ role: "surface-paint-png", path: `paint/${hash.slice("sha256:".length)}.png`, mediaType: "image/png", data: bytes });
    }
  }
  const presets = pickCharacterProjectPresets(input.presets, document, resolved.entry.id);
  if (presets.length > 0) files.push({ role: "presets", path: "state/presets.json", mediaType: "application/json", data: json(presets) });

  input.onStep?.("thumbnail");
  // 썸네일은 선택 항목이다. 캡처가 막히거나 실패해도 저장은 계속하고 이유를 알린다.
  const thumbnail = await deps.captureThumbnail(sources.capture, h, signal).catch((): null => null);
  ensureCurrent();
  if (thumbnail && thumbnail.byteLength <= CHARACTER_PROJECT_ROLE_RULES.thumbnail.maxBytes) {
    files.push({ role: "thumbnail", path: "thumbnail.png", mediaType: "image/png", data: thumbnail });
  } else {
    notes.push({ code: "thumbnail-skipped", message: "지금은 장면을 캡처할 수 없어 썸네일은 넣지 않았어요." });
  }

  input.onStep?.("archive");
  const { bytes, manifest } = await writeCharacterProjectArchive({
    signal,
    modifiedAt: now,
    files,
    manifest: {
      kind: CHARACTER_PROJECT_KIND,
      schemaVersion: CHARACTER_PROJECT_SCHEMA_VERSION,
      projectId: input.projectId,
      displayName,
      createdAt: input.createdAt,
      savedAt: now.toISOString(),
      generator: { app: "toonstudio-web", surface: "character-shaper", build: null },
      model: {
        name: displayName,
        mediaType,
        sha256,
        bytes: resolved.bytes?.byteLength ?? resolved.entry.byteSize ?? null,
        storage: embedded ? "embedded" : "reference",
        referenceReason,
        source: resolved.source,
        sourceModelId: resolved.entry.id,
        sourceDocumentId: document.documentId,
        license,
      },
    },
  });
  return Object.freeze({
    bytes,
    manifest,
    fileName: `${characterProjectFileStem(displayName)}${CHARACTER_PROJECT_FILE_SUFFIX}`,
    notes: Object.freeze(notes),
  });
}
