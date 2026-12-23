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

import type { SceneId } from "@/shared/components/scene/scene-media";

/** 목적지마다 한 장면. 글을 읽지 않아도 무엇으로 나가는지 보인다. */
export const EXPORT_TARGET_SCENES: Readonly<Record<StudioExportTargetId, SceneId>> = {
  "webtoon-platform": "longroll",
  social: "flyers",
  print: "printvan",
  "image-pdf": "pagecircle",
  editable: "layer",
  ebook: "booklet",
  video: "bigcamera",
  archive: "cabinet",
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
