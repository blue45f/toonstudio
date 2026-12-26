import { Columns2, Combine, Plus, Rows2, SlidersHorizontal, SquareSplitHorizontal } from "lucide-react";
import { useId } from "react";
import type { ReactNode } from "react";

import { pickStudioCutsToMerge, studioCutMergeGateCopy } from "../canvas/studio-cut-merge-gate";
import { isEffectivelyHidden, isEffectivelyLocked } from "../layer/layers";
import { requestStudioInspectorFocus } from "../studio-inspector-focus";
import { STUDIO_DESKTOP_FLOATING_QUERY } from "../workspace/StudioDesktopFloatingSurface";
import { StudioPageCutCount } from "./StudioPageCutCount";
import { StudioCutLayoutList } from "./StudioCutLayoutList";

import type { StudioToolBeltContentProps } from "../StudioToolBeltContent";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { useMediaQuery } from "@/shared/hooks/use-media-query";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

const ACTION = buttonClass({ size: "sm", variant: "outline", className: "min-h-11 w-full min-w-0 justify-center gap-1.5 whitespace-normal" });

function CutSection({ title, note, children }: { readonly title: string; readonly note?: string; readonly children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="grid min-w-0 gap-2">
      <div className="grid gap-0.5">
        <h3 id={id} className="text-sm font-semibold text-fg">{title}</h3>
        {note ? <p className="text-xs leading-relaxed text-fg-3">{note}</p> : null}
      </div>
      {children}
    </section>
  );
}

/**
 * «컷» 창 — 컷 넣기, 고른 컷 나누기와 합치기, 컷 템플릿을 한곳에 둔다. 도구 줄·메뉴·검색·휴대전화가 모두 이 창을 연다.
 *
 * 넓은 화면에서는 원고 옆에 떠 있으므로 넣은 뒤에도 열어 둔다. 새 컷이 골라져 있어 바로 나눌 수 있다.
 * 좁은 화면에서는 창이 원고를 덮으므로 넣거나 나눈 뒤 닫아 결과를 보여 준다.
 */
export function StudioCutToolPopoverBody({ toolBelt }: { readonly toolBelt: StudioToolBeltContentProps }) {
  const bt = useBilingual("studio.cutTool");
  const besideCanvas = useMediaQuery(STUDIO_DESKTOP_FLOATING_QUERY);
  const lockId = useId(), splitReasonId = useId(), mergeReasonId = useId();
  const { setMenu, stableHandlers } = toolBelt;
  const groups = toolBelt.activePage.groups ?? [];
  const cut = toolBelt.selected?.type === "frame" ? toolBelt.selected : null;

  const lockReason = toolBelt.activeSurfaceReviewLocked
    ? bt("검수 잠금을 풀어야 컷을 바꿀 수 있어요.", "Cuts can't change while the page is locked for review.")
    : toolBelt.pageEditLocked
      ? bt("이 페이지는 편집이 잠겨 있어 컷을 바꿀 수 없어요.", "This page is locked, so its cuts can't change.")
      : toolBelt.collaborationDocumentLocked
        ? bt("함께 쓰는 문서가 잠겨 있어 컷을 바꿀 수 없어요.", "This shared document is locked, so its cuts can't change.")
        : toolBelt.masterEditMode
          ? bt("마스터를 편집하는 중에는 컷을 넣을 수 없어요. 페이지로 돌아온 뒤 넣어 주세요.", "You can't add cuts to the master. Go back to a page first.")
          : null;
  const splitReason = lockReason ? null
    : !cut ? bt("캔버스에서 나눌 컷을 하나 고르세요.", "Select one cut on the canvas to split it.")
      : isEffectivelyLocked(cut, groups) ? bt("잠금을 풀어야 나눌 수 있는 컷이에요.", "Unlock this cut to split it.")
        : isEffectivelyHidden(cut, groups) ? bt("숨긴 컷이에요. 레이어에서 다시 보이게 한 뒤 나누세요.", "This cut is hidden. Show it in Layers first.")
          : null;
  const splitDescription = lockReason ? lockId : splitReason ? splitReasonId : undefined;
  const toMerge = pickStudioCutsToMerge(toolBelt.elements, groups, toolBelt.marqueeIds);
  const mergeReason = lockReason || typeof toMerge !== "string" ? null : studioCutMergeGateCopy(toMerge);
  const mergeDescription = lockReason ? lockId : mergeReason ? mergeReasonId : undefined;

  const change = (run: () => void) => () => {
    run();
    if (!besideCanvas) setMenu(null);
  };
  const openSplitSettings = () => {
    if (!besideCanvas) setMenu(null);
    stableHandlers.openInspectorRoute({ primary: "properties" });
    requestStudioInspectorFocus("element.cut-frame");
  };

  return (
    <div data-studio-cut-tool="true" className="grid min-w-0 gap-5 p-2">
      {lockReason ? <p id={lockId} role="status" className="rounded-lg border border-line bg-card px-3 py-2 text-xs text-fg-2">{lockReason}</p> : null}

      <CutSection
        title={bt("컷 넣기", "Add cuts")}
        note={bt("맨 아래 컷 다음에 페이지 너비로 놓고, 자리가 모자라면 캔버스를 늘려요.", "New cuts go below the last one at full page width. The canvas grows if it runs out of room.")}
      >
        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,9rem),1fr))] gap-2">
          <button type="button" className={ACTION} disabled={Boolean(lockReason)} aria-describedby={lockReason ? lockId : undefined} onClick={change(stableHandlers.addFrame)}>
            <Plus size={16} aria-hidden />{bt("컷 추가", "Add cut")}
          </button>
          <button type="button" className={ACTION} disabled={Boolean(lockReason)} aria-describedby={lockReason ? lockId : undefined} onClick={change(stableHandlers.addDiagonalSplit)}>
            <SquareSplitHorizontal size={16} aria-hidden />{bt("사선 컷", "Diagonal pair")}
          </button>
        </div>
        <StudioPageCutCount key={toolBelt.activePage.id} pageId={toolBelt.activePage.id} elements={toolBelt.elements}
          height={toolBelt.activePage.canvasH} disabled={Boolean(lockReason)} onApply={stableHandlers.setPageCutCount}
          onDone={() => { if (!besideCanvas) setMenu(null); }} />
      </CutSection>

      <CutSection title={bt("고른 컷 나누기", "Split the selected cut")}>
        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,9rem),1fr))] gap-2">
          <button type="button" className={ACTION} disabled={Boolean(splitDescription)} aria-describedby={splitDescription} onClick={change(() => stableHandlers.splitFrameSelected("vertical"))}>
            <Columns2 size={16} aria-hidden />{bt("세로로 분할", "Split side by side")}
          </button>
          <button type="button" className={ACTION} disabled={Boolean(splitDescription)} aria-describedby={splitDescription} onClick={change(() => stableHandlers.splitFrameSelected("horizontal"))}>
            <Rows2 size={16} aria-hidden />{bt("가로로 분할", "Split top and bottom")}
          </button>
        </div>
        {splitReason ? <p id={splitReasonId} className="text-xs text-fg-3">{splitReason}</p> : null}
        {!splitDescription ? (
          <button type="button" className={buttonClass({ size: "sm", variant: "quiet", className: "min-h-11 justify-start gap-1.5 px-1 text-xs" })} onClick={openSplitSettings}>
            <SlidersHorizontal size={14} aria-hidden />{bt("비율·간격 바꾸기", "Change ratio and gap")}
          </button>
        ) : null}
      </CutSection>

      <CutSection
        title={bt("컷 합치기", "Merge cuts")}
        note={bt("이웃한 컷 둘을 사이 간격까지 메워 한 컷으로 만들어요. 그림은 옮기거나 지우지 않아요.", "Turns two neighboring cuts into one and fills the gap between them. Your art isn't moved or removed.")}
      >
        <button type="button" className={ACTION} disabled={Boolean(mergeDescription)} aria-describedby={mergeDescription} onClick={change(stableHandlers.mergeSelectedCuts)}>
          <Combine size={16} aria-hidden />{bt("고른 두 컷 합치기", "Merge the two selected cuts")}
        </button>
        {mergeReason ? <p id={mergeReasonId} className="text-xs text-fg-3">{mergeReason}</p> : null}
      </CutSection>

      <CutSection
        title={bt("컷 템플릿", "Cut layouts")}
        note={toolBelt.elements.length > 0
          ? bt("고르면 지금 페이지의 그림과 글자를 지우고 이 배치로 바꿔요. 바꾸기 전에 한 번 더 물어봐요.", "Choosing one clears the drawings and text on this page and applies the layout. You'll be asked to confirm first.")
          : bt("빈 페이지를 한 번에 나눠요.", "Lay out an empty page in one step.")}
      >
        <StudioCutLayoutList
          label={bt("컷 템플릿", "Cut layouts")} layouts={toolBelt.panelLayoutPresets} loading={toolBelt.panelLayoutsLoading} error={toolBelt.panelLayoutsError}
          disabledReasonId={lockReason ? lockId : undefined} onApply={(layout) => { void stableHandlers.applyPanelLayout(layout); }}
        />
      </CutSection>
    </div>
  );
}
