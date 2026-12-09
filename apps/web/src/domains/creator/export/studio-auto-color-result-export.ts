import { isEffectivelyHidden } from "../studio-layers";
import { studioAutoColorPairCopy } from "../fill/studio-auto-color-layer-pair-copy";
import { buildStudioPackageArchiveBlob, STUDIO_PACKAGE_ARCHIVE_LIMITS, type StudioPackageArchiveEntry } from "../studio-package-archive";
import { createStudioDownloadFileName } from "./studio-download-file-name";
import {
  StudioImageLayerExportError, studioImageLayerExportIssue, throwIfStudioImageExportAborted,
  type StudioImageLayerExportInput, type StudioImageLayerExportIssue, type StudioImageLayerExportResult,
} from "./studio-image-layer-export-contract";
import { acquireStudioImageLayerSource } from "./studio-image-layer-raster";
import { renderStudioLightingSourcePng } from "./studio-lighting-result-pixels";
import { planStudioAutoColorResultBundle } from "./studio-auto-color-result-plan";

interface AutoColorExportDependencies {
  readonly acquireSource?: typeof acquireStudioImageLayerSource;
  readonly renderSource?: typeof renderStudioLightingSourcePng;
  readonly archive?: typeof buildStudioPackageArchiveBlob;
}
const LABELS = { source: "sourceName", color: "baseName", lineart: "lineName", background: "backgroundName" } as const;

/** 검증된 원본과 두 장 또는 세 장의 결과 PNG를 순차 출력한다. 불투명도·배치는 manifest에만 기록한다. */
export async function exportStudioAutoColorResultBundle(
  input: StudioImageLayerExportInput, dependencies: AutoColorExportDependencies = {},
): Promise<StudioImageLayerExportResult> {
  const check = () => { throwIfStudioImageExportAborted(input.signal); input.assertCurrent?.(); };
  check();
  const plan = planStudioAutoColorResultBundle(input.page.elements, input.selectedId);
  const entries: StudioPackageArchiveEntry[] = [], issues: StudioImageLayerExportIssue[] = [];
  const results: Array<Record<string, unknown>> = [];
  let completedBytes = 0;
  for (const [index, slot] of plan.slots.entries()) {
    check();
    const layer = slot.layer, label = studioAutoColorPairCopy(LABELS[slot.role]);
    const metadata = {
      role: slot.role, layerId: layer.id, name: layer.name ?? label, hidden: isEffectivelyHidden(layer, input.page.groups ?? []),
      opacity: layer.opacity ?? 1, blendMode: layer.blendMode ?? "source-over", frameClipId: layer.frameClipId ?? null, clipBelow: Boolean(layer.clipBelow),
      geometry: { x: layer.x, y: layer.y, width: layer.width, height: layer.height, rotation: layer.rotation,
        flipped: Boolean(layer.flipped), flippedY: Boolean(layer.flippedY), skewX: layer.skewX ?? 0, skewY: layer.skewY ?? 0 },
    };
    try {
      const lease = await (dependencies.acquireSource ?? acquireStudioImageLayerSource)(layer, input.sourceWorkId, input.signal);
      try {
        check();
        const blob = await (dependencies.renderSource ?? renderStudioLightingSourcePng)(layer, lease, input.signal);
        check();
        if (blob.type !== "image/png" || blob.size < 1 || blob.size > STUDIO_PACKAGE_ARCHIVE_LIMITS.maxEntryBytes
          || completedBytes + blob.size > STUDIO_PACKAGE_ARCHIVE_LIMITS.maxTotalBytes) throw new StudioImageLayerExportError(studioAutoColorPairCopy("exportInvalidPng"));
        completedBytes += blob.size;
        const path = "images/" + slot.role + ".png";
        entries.push({ path, data: blob });
        results.push({ ...metadata, status: "exported", path, pixelMode: "source-rgba", byteLength: blob.size });
      } finally { lease.release(); }
    } catch (error) {
      check();
      if (error instanceof DOMException && error.name === "AbortError") throw error;
      const reason = studioImageLayerExportIssue(error);
      issues.push({ layerId: layer.id, name: label, reason });
      results.push({ ...metadata, status: "failed", error: reason });
    }
    input.onProgress?.(index + 1, plan.slots.length);
  }
  check();
  if (!entries.length) throw new StudioImageLayerExportError(issues[0]?.reason ?? studioAutoColorPairCopy("exportEmpty"));
  const exportedCount = entries.length;
  const manifest = {
    schema: plan.pair.version === 2 ? "toonstudio.auto-color-layer-pair/v2" : "toonstudio.auto-color-layer-pair/v1", pageId: input.page.id, selectedLayerId: input.selectedId,
    sourceLayerId: plan.pair.sourceLayerId, baseLayerId: plan.pair.baseLayerId, lineartLayerId: plan.pair.lineartLayerId,
    ...(plan.pair.version === 2 ? { backgroundLayerId: plan.pair.backgroundLayerId } : {}),
    pixelMode: "source-rgba", opacityAndGeometry: "manifest-only", totalCount: plan.slots.length,
    exportedCount, complete: issues.length === 0, entries: results,
  };
  entries.unshift({ path: "manifest.json", data: new Blob([JSON.stringify(manifest, null, 2) + "\n"], { type: "application/json" }) });
  const blob = await (dependencies.archive ?? buildStudioPackageArchiveBlob)(entries, { signal: input.signal, crc32ExecutionMode: "worker" });
  check();
  return {
    blob, exportedCount, totalCount: plan.slots.length, issues,
    fileName: createStudioDownloadFileName({ title: input.title, fallbackTitle: studioAutoColorPairCopy("exportTitle"), suffix: issues.length ? studioAutoColorPairCopy("exportPartialSuffix") : studioAutoColorPairCopy("exportSuffix"), extension: "zip" }),
  };
}
