import { resolveStudioExportPageSelection } from "../export/studio-export-page-selection";
import {
  type StudioExportPreflightResult,
  type StudioExportTargetId,
} from "../export/export-preflight";
import {
  estimateStudioExportBytes,
  recommendedStudioExportDraft,
  type StudioExportDraftInput,
  type StudioManuscriptExportFacts,
  type StudioRecommendedManuscriptBasis,
} from "../project/project-export-snapshot";

export const EXPORT_TARGET_VISUALS: Readonly<Record<StudioExportTargetId, string>> = {
  "webtoon-platform": "/brand/atelier-editorial/export-webtoon-platform.webp",
  social: "/brand/atelier-editorial/export-social.webp",
  print: "/brand/atelier-editorial/export-print.webp",
  "image-pdf": "/brand/atelier-editorial/export-image-pdf.webp",
  editable: "/brand/atelier-editorial/export-editable.webp",
  ebook: "/brand/atelier-editorial/export-ebook.webp",
  video: "/brand/atelier-editorial/export-video.webp",
  archive: "/brand/atelier-editorial/export-archive.webp",
};

export function computeManuscriptBasis(
  manuscript: StudioManuscriptExportFacts | null,
  selectionMode: "all" | "custom",
  selectionExpression: string,
): StudioRecommendedManuscriptBasis | null {
  if (!manuscript || manuscript.pages.length === 0) return null;
  let selectedIndices = manuscript.pages.map((_, index) => index);
  if (selectionMode === "custom") {
    const resolved = resolveStudioExportPageSelection(manuscript.pages.length, selectionExpression);
    if (resolved.ok && resolved.indices.length > 0) {
      selectedIndices = resolved.indices;
    }
  }
  // 원고 순서에서 처음 선택된 페이지를 출력 배율의 기준으로 맞춘다.
  const sourceWidth = manuscript.pages[selectedIndices[0] ?? 0]?.width ?? 0;
  const sourceHeight = selectedIndices.reduce(
    (sum, index) => sum + (manuscript.pages[index]?.height ?? 0),
    0,
  );
  if (sourceWidth <= 0 || sourceHeight <= 0) return null;
  return {
    documentId: manuscript.documentId,
    sourceWidth,
    sourceHeight,
  };
}

export function buildInitialDraft(
  projectId: string,
  target: StudioExportTargetId,
  manuscript: StudioManuscriptExportFacts | null,
): StudioExportDraftInput {
  const basis = computeManuscriptBasis(manuscript, "all", "");
  const recommended = recommendedStudioExportDraft(projectId, target, basis);
  if (!manuscript || !basis) return recommended;
  return {
    ...recommended,
    documentId: manuscript.documentId,
    width: basis.sourceWidth,
    height: basis.sourceHeight,
    estimatedFileSizeBytes: estimateStudioExportBytes({
      width: basis.sourceWidth,
      height: basis.sourceHeight,
      format: recommended.format,
    }),
  };
}

export function numberValue(value: string, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export function updatePreflight(
  results: readonly StudioExportPreflightResult[],
  next: StudioExportPreflightResult,
): readonly StudioExportPreflightResult[] {
  return Object.freeze(
    [
      ...results.filter(
        (item) => item.target !== next.target || item.policyVersion !== next.policyVersion,
      ),
      next,
    ].sort((a, b) =>
      `${a.target}:${a.policyVersion}`.localeCompare(`${b.target}:${b.policyVersion}`),
    ),
  );
}

export function resultTone(result: StudioExportPreflightResult | null): string {
  if (!result) return "border-line bg-panel";
  if (result.status === "pass") return "border-success/30 bg-success-soft/15";
  if (result.status === "warning") return "border-warning/35 bg-warning-soft/15";
  return "border-danger/35 bg-danger-soft/15";
}
