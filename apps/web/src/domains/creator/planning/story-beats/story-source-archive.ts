import type { PlotrCutCard, PlotrDocumentState, StoryCutImage } from "./story-beat-types";
import { isStoryRasterDataUrl } from "./story-image-model";
import {
  STORY_EXPORT_LIMITS,
  assertStoryExportActive,
  assertStoryExportBytes,
  storyExportFilename,
  yieldStoryExport,
} from "./story-export-raster";

interface SourceCandidate {
  readonly scope: "cut" | "merged-cut" | "asset" | "asset-reference" | "asset-snapshot" | "style-reference";
  readonly ownerId: string;
  readonly ownerLabel: string;
  readonly dataUrl: string;
  readonly generated?: StoryCutImage;
  readonly importSource?: PlotrCutCard["importSource"];
}

export interface StorySourceArchiveOptions {
  readonly signal?: AbortSignal;
  readonly onProgress?: (completed: number, total: number) => void;
}

export interface StorySourceArchiveResult {
  readonly bytes: Uint8Array;
  readonly mimeType: "application/zip";
  readonly filename: string;
  readonly sourceImageCount: number;
  readonly uniqueFileCount: number;
}

/** 외부 URL을 요청하거나 이미지를 다시 인코딩하지 않는다. */
export function decodeStoryOriginalRaster(dataUrl: string): { bytes: Uint8Array; mimeType: string; extension: string } {
  const comma = dataUrl.indexOf(",");
  const base64 = dataUrl.slice(comma + 1);
  const estimatedBytes = Math.floor(base64.length * 3 / 4);
  if (comma < 0 || estimatedBytes > STORY_EXPORT_LIMITS.maxSourceBytes + 2) {
    throw new RangeError("원본 한 장은 12 MiB 이하여야 해요.");
  }
  if (!isStoryRasterDataUrl(dataUrl)) {
    throw new TypeError("원본 이미지가 유효한 PNG·JPEG·WebP 데이터가 아니에요.");
  }
  const binary = atob(base64);
  if (binary.length > STORY_EXPORT_LIMITS.maxSourceBytes) throw new RangeError("원본 한 장은 12 MiB 이하여야 해요.");
  const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
  const mimeType = dataUrl.slice(5, dataUrl.indexOf(";"));
  return { bytes, mimeType, extension: mimeType === "image/jpeg" ? "jpg" : mimeType === "image/webp" ? "webp" : "png" };
}

function collectSources(document: PlotrDocumentState): readonly SourceCandidate[] {
  const sources: SourceCandidate[] = [];
  for (const cut of document.cuts) {
    if (cut.generatedImage) sources.push({ scope: "cut", ownerId: cut.id, ownerLabel: cut.sceneTitle, dataUrl: cut.generatedImage.dataUrl, generated: cut.generatedImage, importSource: cut.generatedImage.origin === "imported" ? cut.importSource : undefined });
    for (const original of cut.sourceImages ?? []) {
      sources.push({ scope: "merged-cut", ownerId: cut.id, ownerLabel: cut.sceneTitle, dataUrl: original.dataUrl, generated: original });
    }
  }
  for (const asset of document.assets) {
    if (asset.generatedImage) sources.push({ scope: "asset", ownerId: asset.id, ownerLabel: asset.name, dataUrl: asset.generatedImage.dataUrl, generated: asset.generatedImage });
    if (asset.referenceImageDataUrl) sources.push({ scope: "asset-reference", ownerId: asset.id, ownerLabel: asset.name, dataUrl: asset.referenceImageDataUrl });
    if (asset.originalVisualSnapshot?.referenceImageDataUrl) sources.push({ scope: "asset-snapshot", ownerId: asset.id, ownerLabel: asset.name, dataUrl: asset.originalVisualSnapshot.referenceImageDataUrl });
  }
  const styles = [document.artStyle, ...document.customStylePresets];
  for (const [index, style] of styles.entries()) {
    for (const reference of style.referenceImages ?? []) {
      sources.push({ scope: "style-reference", ownerId: `${index}:${style.presetId}`, ownerLabel: style.labelKo, dataUrl: reference });
    }
  }
  if (sources.length > 1000) throw new RangeError("한 출처 ZIP에는 원본 참조를 1000개까지 담을 수 있어요.");
  return sources;
}

/** 원본 바이트와 SHA-256 목록을 담는다. 전자서명 검증을 의미하지 않는다. */
export async function exportStorySourceArchive(
  document: PlotrDocumentState,
  options: StorySourceArchiveOptions = {},
): Promise<StorySourceArchiveResult> {
  const { signal, onProgress } = options;
  assertStoryExportActive(signal);
  if (document.cuts.length > STORY_EXPORT_LIMITS.maxCuts) throw new RangeError("한 번에 200컷까지 내보낼 수 있어요.");
  const sources = collectSources(document);
  if (!sources.length) throw new Error("보존할 실제 생성 이미지나 첨부 원본이 없어요.");
  if (!globalThis.crypto?.subtle) throw new Error("원본 해시 계산에는 보안 연결 또는 localhost가 필요해요.");
  const { strToU8, zipSync } = await import("fflate");
  assertStoryExportActive(signal);
  const files: Record<string, Uint8Array> = {};
  const fileByHash = new Map<string, string>();
  const entries: object[] = [];
  let byteCount = 0;
  onProgress?.(0, sources.length);
  for (const [index, source] of sources.entries()) {
    assertStoryExportActive(signal);
    const original = decodeStoryOriginalRaster(source.dataUrl);
    const digest = await crypto.subtle.digest("SHA-256", Uint8Array.from(original.bytes).buffer);
    assertStoryExportActive(signal);
    const sha256 = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
    let path = fileByHash.get(sha256);
    if (!path) {
      path = `originals/${String(fileByHash.size + 1).padStart(4, "0")}-${sha256.slice(0, 16)}.${original.extension}`;
      byteCount += original.bytes.byteLength;
      assertStoryExportBytes(byteCount);
      files[path] = original.bytes;
      fileByHash.set(sha256, path);
    }
    const generated = source.generated;
    entries.push({
      scope: source.scope,
      ownerId: source.ownerId,
      ownerLabel: source.ownerLabel,
      path,
      mimeType: original.mimeType,
      bytes: original.bytes.byteLength,
      sha256,
      ...(generated?.origin === "imported" ? { imported: { width: generated.width, height: generated.height, importedAtIso: generated.createdAtIso, inputFingerprint: generated.inputFingerprint, source: source.importSource } } : generated?.origin === "rendered" ? { rendered: { width: generated.width, height: generated.height, model: generated.model, provider: generated.provider, renderedAtIso: generated.createdAtIso, inputFingerprint: generated.inputFingerprint } } : generated ? {
        generation: {
          width: generated.width, height: generated.height, model: generated.model,
          provider: generated.provider, prompt: generated.prompt,
          createdAtIso: generated.createdAtIso, inputFingerprint: generated.inputFingerprint,
        },
      } : {}),
    });
    onProgress?.(index + 1, sources.length);
    await yieldStoryExport(signal);
  }
  files["manifest.json"] = strToU8(JSON.stringify({
    schema: "toonstudio.story-source-archive",
    schemaVersion: 1,
    title: document.title,
    projectId: document.projectId,
    documentUpdatedAtIso: document.updatedAtIso,
    integrity: { algorithm: "SHA-256", scope: "original-file-bytes", authenticatedSignature: false },
    provenance: {
      originalBytesPreserved: true,
      c2paSignatureStatus: "not-verified",
      synthIdStatus: "not-verified",
      derivedExportWatermarkPreservation: "not-guaranteed",
    },
    sources: entries,
  }, null, 2));
  files["README.txt"] = strToU8([
    "ToonStudio 원본 출처 ZIP",
    "originals/는 현재 문서에 보존된 PNG·JPEG·WebP 원본 바이트입니다. 재인코딩하지 않았습니다.",
    "동일 바이트는 한 파일을 여러 출처에서 참조할 수 있습니다.",
    "manifest.json의 SHA-256은 파일 무결성 비교용이며 작성자 인증이나 전자서명이 아닙니다.",
    "원본 안의 메타데이터도 바이트 그대로 담지만 C2PA 서명의 존재·유효성·신뢰 체인은 검사하지 않습니다.",
    "SynthID를 검출하지 않으며 합성·리사이즈·PDF·PSD 등 파생 출력에서 보존된다고 보장하지 않습니다.",
    "manifest에는 프로젝트 이름, 참조 정보와 생성 프롬프트가 포함될 수 있습니다. 공유 전에 확인하세요.",
    "이 ZIP은 원본 이미지 보관용입니다. 전체 편집 프로젝트를 복원하는 백업 형식은 아닙니다.",
  ].join("\n"));
  for (const [path, bytes] of Object.entries(files)) {
    if (!path.startsWith("originals/")) byteCount += bytes.byteLength;
  }
  assertStoryExportBytes(byteCount);
  await yieldStoryExport(signal);
  const bytes = zipSync(files, { level: 0 });
  assertStoryExportBytes(bytes.byteLength);
  await yieldStoryExport(signal);
  return {
    bytes, mimeType: "application/zip", filename: `${storyExportFilename(document.title)}-sources.zip`,
    sourceImageCount: sources.length, uniqueFileCount: fileByHash.size,
  };
}
