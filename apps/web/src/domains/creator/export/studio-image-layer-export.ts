import { studioPageCanvasWidth } from "../canvas/studio-page-canvas-size";
import { isEffectivelyHidden } from "../layer/layers";
import { isStudioDraftElement } from "../layer/studio-draft-layers";
import { isExcludingStudioDrafts } from "./studio-draft-export";
import { buildStudioPackageArchiveBlob, STUDIO_PACKAGE_ARCHIVE_LIMITS, type StudioPackageArchiveEntry } from "../studio-package-archive";
import { createStudioDownloadFileName, dedupeStudioDownloadFileNames } from "./studio-download-file-name";
import {
  StudioImageLayerExportError, studioImageLayerExportIssue, throwIfStudioImageExportAborted,
  type StudioExportImageLayer, type StudioImageLayerExportInput, type StudioImageLayerExportIssue,
  type StudioImageLayerExportResult,
} from "./studio-image-layer-export-contract";
import {
  acquireStudioImageLayerSource, renderStudioImageLayerDocumentPng, renderStudioImageLayerNativePng,
} from "./studio-image-layer-raster";

import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";

interface StudioImageLayerExportDependencies {
  readonly acquireSource?: typeof acquireStudioImageLayerSource;
  readonly renderDocument?: typeof renderStudioImageLayerDocumentPng;
  readonly renderNative?: typeof renderStudioImageLayerNativePng;
  readonly archive?: typeof buildStudioPackageArchiveBlob;
}

export interface StudioImageLayerManifestEntry {
  readonly layerId: string;
  readonly name: string;
  readonly order: number;
  readonly hidden: boolean;
  readonly sourceGeometry: {
    readonly x: number; readonly y: number; readonly width: number; readonly height: number;
    readonly rotation: number; readonly flipped: boolean; readonly flippedY: boolean;
    readonly skewX: number; readonly skewY: number;
  };
  readonly opacity: number;
  readonly blendMode: string;
  readonly frameClipId: string | null;
  readonly layerRole: string | null;
  readonly path?: string;
  readonly error?: string;
}

function layerManifestEntry(input: StudioImageLayerExportInput, layer: StudioExportImageLayer, order: number): StudioImageLayerManifestEntry {
  return {
    layerId: layer.id, name: layer.name?.trim() || `이미지 ${order + 1}`, order,
    hidden: isEffectivelyHidden(layer, input.page.groups ?? []),
    sourceGeometry: { x: layer.x, y: layer.y, width: layer.width, height: layer.height, rotation: layer.rotation,
      flipped: Boolean(layer.flipped), flippedY: Boolean(layer.flippedY), skewX: layer.skewX ?? 0, skewY: layer.skewY ?? 0 },
    opacity: layer.opacity ?? 1, blendMode: layer.blendMode ?? "source-over",
    frameClipId: layer.frameClipId ?? null, layerRole: layer.layerRole ?? null,
  };
}

/** 자산을 순차 출력하여 디코드 표면을 즉시 해제한다. 실패한 레이어는 manifest에 남긴다. */
export async function exportStudioImageLayerAssets(
  input: StudioImageLayerExportInput,
  dependencies: StudioImageLayerExportDependencies = {},
): Promise<StudioImageLayerExportResult> {
  const check = () => { throwIfStudioImageExportAborted(input.signal); input.assertCurrent?.(); };
  check();
  if (input.kind === "lighting") {
    const { exportStudioLightingResultBundle } = await import("./studio-lighting-result-export");
    return exportStudioLightingResultBundle(input, dependencies);
  }
  if (input.kind === "autocolor") {
    const { exportStudioAutoColorResultBundle } = await import("./studio-auto-color-result-export");
    return exportStudioAutoColorResultBundle(input, dependencies);
  }
  const all = input.page.elements.filter((element): element is StudioExportImageLayer => element.type === "image");
  // 이 묶음에는 숨긴 레이어도 담는다. 그래서 밑그림은 숨긴 것으로 적는 대신 목록에서 뺀다.
  const kept = isExcludingStudioDrafts() ? all.filter(layer => !isStudioDraftElement(layer, input.page.groups ?? [])) : all;
  const layers = input.kind === "native" ? all.filter(layer => layer.id === input.selectedId) : kept;
  if (!layers.length) throw new StudioImageLayerExportError(input.kind === "native" ? "원본을 저장할 이미지 레이어를 선택해 주세요."
    : all.length ? translateBilingualPair("studio.draftExport", "밑그림을 빼면 저장할 이미지 레이어가 없어요.", "There are no image layers left without the drafts.")
    : "현재 페이지에 이미지 레이어가 없어요.");
  if (new Set(layers.map(layer => layer.id)).size !== layers.length) throw new StudioImageLayerExportError("중복된 레이어 ID가 있어 출력할 수 없어요.");
  if (layers.length + 1 > STUDIO_PACKAGE_ARCHIVE_LIMITS.maxFiles) throw new StudioImageLayerExportError("한 번에 출력할 이미지 레이어 수가 너무 많아요.");
  const entries: StudioPackageArchiveEntry[] = [];
  const manifestEntries: StudioImageLayerManifestEntry[] = [];
  const issues: StudioImageLayerExportIssue[] = [];
  const filenames = dedupeStudioDownloadFileNames(layers.map((layer, index) => createStudioDownloadFileName({
    title: `${String(index + 1).padStart(4, "0")}_${layer.name?.trim() || "이미지"}`,
    fallbackTitle: `image-${index + 1}`, extension: "png",
  })));
  let completedBytes = 0;
  for (const [index, layer] of layers.entries()) {
    check();
    const metadata = layerManifestEntry(input, layer, input.page.elements.indexOf(layer));
    const path = `layers/${filenames[index]}`;
    try {
      const lease = await (dependencies.acquireSource ?? acquireStudioImageLayerSource)(layer, input.sourceWorkId, input.signal);
      try {
        check();
        const blob = input.kind === "native"
          ? await (dependencies.renderNative ?? renderStudioImageLayerNativePng)(layer, lease.src, input.signal)
          : await (dependencies.renderDocument ?? renderStudioImageLayerDocumentPng)(input.page, layer, lease.src, input.signal);
        check();
        if (blob.type !== "image/png" || blob.size < 1 || blob.size > STUDIO_PACKAGE_ARCHIVE_LIMITS.maxEntryBytes) {
          throw new StudioImageLayerExportError("PNG 출력의 형식이나 파일 크기가 올바르지 않아요.");
        }
        completedBytes += blob.size;
        if (completedBytes > STUDIO_PACKAGE_ARCHIVE_LIMITS.maxTotalBytes) throw new StudioImageLayerExportError("레이어 PNG 묶음의 안전한 파일 크기를 초과했어요.");
        if (input.kind === "native") return {
          blob, fileName: createStudioDownloadFileName({ title: layer.name || input.title, fallbackTitle: "이미지", suffix: "원본", extension: "png" }),
          exportedCount: 1, totalCount: 1, issues: [],
        };
        entries.push({ path, data: blob });
        manifestEntries.push({ ...metadata, path });
      } finally { lease.release(); }
    } catch (error) {
      check();
      if (error instanceof DOMException && error.name === "AbortError") throw error;
      if (input.kind === "native") throw new StudioImageLayerExportError(studioImageLayerExportIssue(error));
      const reason = studioImageLayerExportIssue(error);
      issues.push({ layerId: layer.id, name: metadata.name, reason });
      manifestEntries.push({ ...metadata, error: reason });
    }
    input.onProgress?.(index + 1, layers.length);
  }
  check();
  if (!entries.length) throw new StudioImageLayerExportError(issues[0]?.reason ?? "출력할 수 있는 이미지가 없어요.");
  const manifest = {
    schema: "toonstudio.image-layer-png/v1", pageId: input.page.id, width: studioPageCanvasWidth(input.page), height: input.page.canvasH,
    ordering: "back-to-front", scope: "current-page-images-including-hidden",
    totalCount: layers.length, exportedCount: entries.length, failedCount: issues.length,
    layers: manifestEntries,
  };
  const exportedCount = entries.length;
  entries.unshift({ path: "manifest.json", data: new Blob([JSON.stringify(manifest, null, 2) + "\n"], { type: "application/json" }) });
  const blob = await (dependencies.archive ?? buildStudioPackageArchiveBlob)(entries, { signal: input.signal, crc32ExecutionMode: "worker" });
  check();
  return {
    blob,
    fileName: createStudioDownloadFileName({ title: input.title, fallbackTitle: "툰스튜디오", suffix: issues.length ? "이미지-레이어-부분출력" : "이미지-레이어", extension: "zip" }),
    exportedCount, totalCount: layers.length, issues,
  };
}
