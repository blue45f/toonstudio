import { SlidersHorizontal } from "lucide-react";
import { Fragment, useId, useState } from "react";
import type { ReactNode } from "react";

import { pickStudioCutsToMerge, studioCutMergeGateCopy } from "../canvas/studio-cut-merge-gate";
import { isEffectivelyHidden, isEffectivelyLocked } from "../layer/layers";
import { requestStudioInspectorFocus } from "../studio-inspector-focus";
import { STUDIO_DESKTOP_FLOATING_QUERY } from "../workspace/StudioDesktopFloatingSurface";
import { CutActionPicture } from "./StudioCutPictures";
import { StudioCutCount } from "./StudioCutCount";
import { StudioCutLayoutList } from "./StudioCutLayoutList";

import type { StudioToolBeltContentProps } from "../StudioToolBeltContent";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { useMediaQuery } from "@/shared/hooks/use-media-query";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

const ACTION = buttonClass({
  size: "sm", variant: "outline",
  className: "h-auto min-h-16 w-full min-w-0 flex-wrap justify-center gap-1.5 whitespace-normal rounded-xl px-2 py-2 text-sm [word-break:keep-all]",
});
type Section = "add" | "split" | "merge" | "layouts";

function CutSection({ title, note, children }: { readonly title: string; readonly note?: string; readonly children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="grid min-w-0 gap-2 [word-break:keep-all]">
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
  return <CutChoices key={toolBelt.activePage.id} toolBelt={toolBelt} />;
}

function CutChoices({ toolBelt }: { readonly toolBelt: StudioToolBeltContentProps }) {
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

  // 여는 순간 한 번 정한다. 원고 옆에서 여러 번 눌러도 같은 자리에 같은 버튼이 남는다.
  const [order] = useState<readonly Section[]>(() => {
    if (!mergeDescription) return ["merge", "add", "split", "layouts"];
    if (!splitDescription) return ["split", "add", "merge", "layouts"];
    if (toolBelt.elements.length === 0) return ["add", "layouts", "split", "merge"];
    return ["add", "split", "merge", "layouts"];
  });
  const change = (run: () => void) => () => {
    run();
    if (!besideCanvas) setMenu(null);
  };
  const openSplitSettings = () => {
    if (!besideCanvas) setMenu(null);
    stableHandlers.openInspectorRoute({ primary: "properties" });
    requestStudioInspectorFocus("element.cut-frame");
  };

  const sections = {
    add: (
      <CutSection
        title={bt("컷 넣기", "Add cuts")}
        note={bt("마지막 컷 아래에 넣어요. 자리가 모자라면 원고가 자동으로 늘어나요.", "New cuts go below the last one. The canvas grows if needed.")}
      >
        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,8rem),1fr))] gap-2">
          <button type="button" className={ACTION} disabled={Boolean(lockReason)} aria-describedby={lockReason ? lockId : undefined} onClick={change(stableHandlers.addFrame)}>
            <CutActionPicture action="add" />{bt("컷 추가", "Add cut")}
          </button>
          <button type="button" className={ACTION} disabled={Boolean(lockReason)} aria-describedby={lockReason ? lockId : undefined} onClick={change(stableHandlers.addDiagonalSplit)}>
            <CutActionPicture action="diagonal" />{bt("사선 컷", "Diagonal pair")}
          </button>
        </div>
        <StudioCutCount key={toolBelt.activePage.id} pageId={toolBelt.activePage.id} elements={toolBelt.elements}
          height={toolBelt.activePage.canvasH} disabled={Boolean(lockReason)} onApply={stableHandlers.setPageCutCount}
          onDone={() => { if (!besideCanvas) setMenu(null); }} />
      </CutSection>
    ),
    split: (
      <CutSection title={bt("고른 컷 나누기", "Split the selected cut")}>
        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,8rem),1fr))] gap-2">
          <button type="button" className={ACTION} disabled={Boolean(splitDescription)} aria-describedby={splitDescription} onClick={change(() => stableHandlers.splitFrameSelected("vertical"))}>
            <CutActionPicture action="vertical" />{bt("세로로 분할", "Split side by side")}
          </button>
          <button type="button" className={ACTION} disabled={Boolean(splitDescription)} aria-describedby={splitDescription} onClick={change(() => stableHandlers.splitFrameSelected("horizontal"))}>
            <CutActionPicture action="horizontal" />{bt("가로로 분할", "Split top and bottom")}
          </button>
        </div>
        {splitReason ? <p id={splitReasonId} className="text-xs text-fg-3">{splitReason}</p> : null}
        {!splitDescription ? (
          <button type="button" className={buttonClass({ size: "sm", variant: "quiet", className: "min-h-11 justify-start gap-1.5 px-1 text-xs" })} onClick={openSplitSettings}>
            <SlidersHorizontal size={14} aria-hidden />{bt("비율·간격 바꾸기", "Change ratio and gap")}
          </button>
        ) : null}
      </CutSection>
    ),
    merge: (
      <CutSection
        title={bt("컷 합치기", "Merge cuts")}
        note={bt("이웃한 두 컷과 그 사이를 합쳐요. 그림은 제자리에 남아요.", "Turns two neighboring cuts into one and fills the gap between them. Your art isn't moved or removed.")}
      >
        <button type="button" className={ACTION} disabled={Boolean(mergeDescription)} aria-describedby={mergeDescription} onClick={change(stableHandlers.mergeSelectedCuts)}>
          <CutActionPicture action="merge" />{bt("고른 두 컷 합치기", "Merge the two selected cuts")}
        </button>
        {mergeReason ? <p id={mergeReasonId} className="text-xs text-fg-3">{mergeReason}</p> : null}
      </CutSection>
    ),
    layouts: (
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
    ),
  } satisfies Record<Section, ReactNode>;
  return (
    <div data-studio-cut-tool="true" className="grid min-w-0 gap-4 p-3">
      {lockReason ? <p id={lockId} role="status" className="rounded-lg border border-line bg-card px-3 py-2 text-xs text-fg-2">{lockReason}</p> : null}
      {order.map((name) => <Fragment key={name}>{sections[name]}</Fragment>)}
    </div>
  );
}
