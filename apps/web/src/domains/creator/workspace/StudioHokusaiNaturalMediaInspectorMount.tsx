import { Suspense, type ReactElement } from "react";

import { StudioHokusaiNaturalMediaInspectorSection } from "../studio-page-lazy-ui";

import type { StudioHokusaiNaturalMediaProductResult } from "../render/studio-hokusai-natural-media-product";
import type { El } from "../studio-element-model";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

export type StudioHokusaiNaturalMediaReplaceHandler = (
  result: StudioHokusaiNaturalMediaProductResult,
  targetPageId: string,
  targetMasterEditMode: boolean,
) => boolean;

interface StudioHokusaiNaturalMediaInspectorMountProps {
  readonly visible: boolean;
  readonly selected: El | null;
  readonly currentColor: string;
  readonly documentWidth: number;
  readonly documentHeight: number;
  readonly pageId: string;
  readonly masterEditMode: boolean;
  readonly locks: Readonly<{
    collaboration: boolean;
    surfaceReview: boolean;
    selectedContent: boolean;
  }>;
  readonly onRequestSelectStroke?: () => void;
  readonly onReplace: StudioHokusaiNaturalMediaReplaceHandler;
}

function disabledReason(
  locks: StudioHokusaiNaturalMediaInspectorMountProps["locks"],
  bt: (ko: string, en: string) => string,
): string | null {
  if (locks.collaboration) {
    return bt("협업 문서 잠금을 해제한 뒤 자연매체로 변환할 수 있어요.", "Unlock the shared document first, then convert the stroke.");
  }
  if (locks.surfaceReview) {
    return bt("표면 리뷰를 마친 뒤 자연매체로 변환할 수 있어요.", "Finish the page review first, then convert the stroke.");
  }
  if (locks.selectedContent) {
    return bt("선택 레이어 잠금을 해제한 뒤 자연매체로 변환할 수 있어요.", "Unlock the selected layer first, then convert the stroke.");
  }
  return null;
}

/** Keeps optional natural-media loading and lock messaging outside the already-large inspector. */
export function StudioHokusaiNaturalMediaInspectorMount({
  visible,
  selected,
  currentColor,
  documentWidth,
  documentHeight,
  pageId,
  masterEditMode,
  locks,
  onRequestSelectStroke,
  onReplace,
}: StudioHokusaiNaturalMediaInspectorMountProps): ReactElement | null {
  const bt = useBilingual("studio.naturalMedia");
  if (!visible) return null;
  const reason = disabledReason(locks, bt);
  return (
    <Suspense
      fallback={(
        <div
          className="skeleton skeleton-group h-14 rounded-xl"
          aria-hidden
        />
      )}
    >
      <StudioHokusaiNaturalMediaInspectorSection
        selected={selected}
        currentColor={currentColor}
        documentWidth={documentWidth}
        documentHeight={documentHeight}
        pageId={pageId}
        masterEditMode={masterEditMode}
        disabled={reason !== null}
        disabledReason={reason}
        onRequestSelectStroke={onRequestSelectStroke}
        onReplace={onReplace}
      />
    </Suspense>
  );
}
