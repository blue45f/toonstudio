import { isEffectivelyHidden } from "../studio-layers";
import { buildStudioPackageArchiveBlob, type StudioPackageArchiveEntry } from "../studio-package-archive";
import { createStudioDownloadFileName } from "./studio-download-file-name";
import {
  StudioImageLayerExportError, studioImageLayerExportIssue, throwIfStudioImageExportAborted,
  type StudioImageLayerExportInput, type StudioImageLayerExportIssue, type StudioImageLayerExportResult,
} from "./studio-image-layer-export-contract";
import { acquireStudioImageLayerSource } from "./studio-image-layer-raster";
import { planStudioLightingResultBundle, type StudioLightingResultRole } from "./studio-lighting-result-plan";
import { renderStudioLightingSourcePng } from "./studio-lighting-result-pixels";

interface LightingExportDependencies {
  readonly acquireSource?: typeof acquireStudioImageLayerSource;
  readonly renderSource?: typeof renderStudioLightingSourcePng;
  readonly archive?: typeof buildStudioPackageArchiveBlob;
}

export const STUDIO_LIGHTING_RESULT_LABELS: Readonly<Record<StudioLightingResultRole, string>> = {
  source: "조명 편집 원본", color: "색상 레이어", composite: "조명 합성 결과",
  normal: "RGB 노멀맵", shadow: "그림자", light: "빛", output: "조명 출력",
};

export async function exportStudioLightingResultBundle(
  input: StudioImageLayerExportInput,
  dependencies: LightingExportDependencies = {},
): Promise<StudioImageLayerExportResult> {
  const check = () => { throwIfStudioImageExportAborted(input.signal); input.assertCurrent?.(); };
  check();
  const plan = planStudioLightingResultBundle(input.page.elements, input.selectedId);
  const entries: StudioPackageArchiveEntry[] = [];
  const issues: StudioImageLayerExportIssue[] = [];
  const results: Array<Record<string, unknown>> = [];
  const totalCount = plan.slots.filter(slot => slot.status !== "not-used").length;
  let completed = 0;
  for (const slot of plan.slots) {
    check();
    const label = STUDIO_LIGHTING_RESULT_LABELS[slot.role];
    if (!slot.layer) {
      results.push({ role: slot.role, layerId: slot.layerId, status: slot.status });
      if (slot.status === "missing" && slot.layerId) {
        issues.push({ layerId: slot.layerId, name: label, reason: "저장된 참조 레이어가 문서에 없어 파일을 포함하지 않았어요." });
        input.onProgress?.(++completed, totalCount);
      }
      continue;
    }
    const layer = slot.layer;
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
        if (blob.type !== "image/png" || blob.size < 1) throw new StudioImageLayerExportError("조명 결과의 PNG 파일이 올바르지 않아요.");
        const path = `images/${slot.role}.png`;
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
    input.onProgress?.(++completed, totalCount);
  }
  check();
  if (!entries.length) throw new StudioImageLayerExportError(issues[0]?.reason ?? "출력할 수 있는 조명 파일이 없어요.");
  const exportedCount = entries.length;
  const manifest = {
    schema: "toonstudio.normal-lighting-result/v1", pageId: input.page.id, ownerId: plan.owner.id,
    output: plan.document.output, settings: plan.document.settings,
    sourceLayerId: plan.document.sourceLayerId, normalLayerId: plan.document.normalLayerId, outputLayerIds: plan.document.outputLayerIds,
    pixelMode: "source-rgba", opacityAndGeometry: "manifest-only",
    totalCount, exportedCount, complete: issues.length === 0, entries: results,
  };
  entries.unshift({ path: "manifest.json", data: new Blob([JSON.stringify(manifest, null, 2) + "\n"], { type: "application/json" }) });
  const blob = await (dependencies.archive ?? buildStudioPackageArchiveBlob)(entries, { signal: input.signal, crc32ExecutionMode: "worker" });
  check();
  return {
    blob, exportedCount, totalCount, issues,
    fileName: createStudioDownloadFileName({ title: input.title, fallbackTitle: "툰스튜디오", suffix: issues.length ? "조명-결과-부분출력" : "조명-결과", extension: "zip" }),
  };
}
