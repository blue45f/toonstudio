import { Eye, EyeOff, Highlighter } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore, type ReactElement } from "react";

import { groupOfItem, type LayerGroup } from "./layers";
import {
  EMPTY_DRAFT_LAYER_VIEW_STATE,
  loadDraftLayerViewState,
  saveDraftLayerViewState,
  toggleDraftLayerVisibility,
  type DraftLayerToggleAction,
  type DraftLayerViewState,
  type DraftVisibilityLayerLike,
} from "./studio-draft-layer-visibility";
import { useStudioStableHandlers } from "../workspace/stable-handlers";
import { isStudioDraftElement } from "./studio-draft-layers";
import {
  STUDIO_LAYER_NAVIGATOR_COARSE_TARGET as coarseTarget,
  STUDIO_LAYER_NAVIGATOR_FOCUS_RING as focusRing,
} from "./studio-layer-navigator-row-ui";
import { colorStudioLayerRows, getStudioColoredLayers, isStudioLayerColored, subscribeStudioColoredLayers } from "./studio-layer-view-color";

import type { StudioLayerNavigatorItem } from "./studio-layer-navigator";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

/**
 * 기록에서 `true`는 이 단추가 숨긴 것, `false`는 손으로 꺼 둔 것이다. 숨긴 것이 다시 켜졌으면 지운다.
 * 남겨 두면 나중에 손으로 끈 것까지 되돌리기가 켠다. 손으로 꺼 둔 기록은 켜져 보여도 남긴다. 실행 취소로 잠깐 켜졌다 돌아오기도 한다.
 */
function forgetShownDrafts(hidden: DraftLayerViewState, drafts: readonly DraftVisibilityLayerLike[]): DraftLayerViewState {
  if (!hidden.snapshot) return hidden;
  const shown = new Set(drafts.flatMap(({ id, visible }) => (visible ? [id] : [])));
  const before = Object.entries(hidden.snapshot.visibilityById);
  const kept = before.filter(([id, wasVisible]) => !(wasVisible && shown.has(id)));
  if (kept.length === before.length) return hidden;
  return { batchHidden: true, snapshot: { ...hidden.snapshot, visibilityById: Object.fromEntries(kept) } };
}

type DraftAction = Extract<DraftLayerToggleAction, "hidden" | "restored" | "shown">;

export interface StudioDraftLayersToggleProps {
  readonly items: readonly StudioLayerNavigatorItem[];
  readonly groups: readonly LayerGroup[];
  readonly pageId: string;
  readonly disabled: boolean;
  readonly onAction: (action: { type: "settle-strokes" } | { type: "set-items-hidden"; ids: readonly string[]; hidden: boolean }) => void;
}

const buttonClass = cn(
  "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-md border border-line bg-card px-3 text-xs font-medium text-fg-2 transition-colors duration-150 [word-break:keep-all] hover:border-accent/50 hover:bg-raised hover:text-fg disabled:cursor-not-allowed disabled:opacity-40 motion-reduce:transition-none",
  coarseTarget,
  focusRing,
);

/**
 * 레이어 목록 머리의 «밑그림 숨기기»와 «파랗게 보기». 숨기기는 원고에 남아 실행 취소되고, 무엇을 숨겼는지는 이 기기가 페이지마다 기억한다.
 * 파랗게 보기는 화면에서만 바뀌므로 읽기 전용이거나 잠긴 레이어에서도 된다.
 */
export function StudioDraftLayersToggle({ items, groups, pageId, disabled, onAction }: StudioDraftLayersToggleProps): ReactElement | null {
  const bt = useBilingual("studio.draftLayers");
  const colored = useSyncExternalStore(subscribeStudioColoredLayers, getStudioColoredLayers, getStudioColoredLayers);
  const [remembered, setRemembered] = useState(() => loadDraftLayerViewState(pageId));
  const saved = useRef(remembered);
  useEffect(() => {
    if (saved.current === remembered) return;
    saved.current = remembered;
    saveDraftLayerViewState(pageId, remembered);
  }, [pageId, remembered]);

  // 꺼 둔 폴더에 든 것은 폴더를 켜야 보이므로 이 단추들로 다루지 않는다.
  const draftRows = items.filter((item) => isStudioDraftElement({ ...item, layerRole: item.role }, groups) && groupOfItem(item, groups)?.hidden !== true);
  const drafts = draftRows.map((item) => ({ id: item.id, visible: item.hidden !== true, isDraft: true }));
  const hidden = forgetShownDrafts(remembered, drafts);
  if (hidden !== remembered) setRemembered(hidden);

  const plan = (action: DraftAction, now?: number): { readonly ids: readonly string[]; readonly viewState: DraftLayerViewState } => {
    const off = drafts.filter(({ visible }) => !visible);
    // 손으로 꺼 둔 것은 꺼진 채로 둔다. 그것뿐이면 단추가 할 일이 없어지므로 그때만 보인다.
    const others = off.filter(({ id }) => hidden.snapshot?.visibilityById[id] !== false);
    const rows = action === "hidden" ? drafts : action === "shown" && others.length > 0 ? others : off;
    const { layers, viewState } = toggleDraftLayerVisibility(rows, action === "restored" ? hidden : EMPTY_DRAFT_LAYER_VIEW_STATE, now);
    const ids = layers.flatMap(({ id, visible }, index) => (visible === rows[index]!.visible ? [] : [id]));
    if (action === "hidden") return { ids, viewState };
    // 보이게 한 뒤에도 꺼져 있는 것은 손으로 끈 것이다. 이 일을 취소해도 잊지 않게 적어 둔다.
    const stillOff = off.filter(({ id }) => !ids.includes(id)).map(({ id }) => [id, false] as const);
    return { ids, viewState: stillOff.length === 0 ? EMPTY_DRAFT_LAYER_VIEW_STATE
      : { batchHidden: true, snapshot: { capturedAt: hidden.snapshot?.capturedAt ?? 0, visibilityById: Object.fromEntries(stillOff) } } };
  };
  const latest = useStudioStableHandlers({
    press: (action: DraftAction) => {
      const { ids, viewState } = plan(action);
      // 원고를 먼저 바꾼다. 아직 보이는 채로 기억하면 «다시 켜진 것»으로 보고 바로 지운다.
      onAction({ type: "set-items-hidden", ids, hidden: action === "hidden" });
      setRemembered(viewState);
    },
  });
  if (drafts.length === 0) return null;

  const action: DraftAction = drafts.some(({ id, visible }) => !visible && hidden.snapshot?.visibilityById[id] === true)
    ? "restored"
    : drafts.some(({ visible }) => visible) ? "hidden" : "shown";
  const label = action === "hidden"
    ? bt("밑그림 {count}개 숨기기", "Hide drafts ({count})")
    : action === "restored"
      ? bt("밑그림 {count}개 다시 보이기", "Show drafts again ({count})")
      : bt("꺼 둔 밑그림 {count}개 보이기", "Show hidden drafts ({count})");
  const Icon = action === "hidden" ? EyeOff : Eye;
  const colorable = draftRows.filter(({ canShowColor }) => canShowColor !== false);
  const isBlue = colorable.every((row) => isStudioLayerColored(colored, row));
  return (
    <div className="mt-2 flex min-w-0 flex-wrap gap-1.5">
      <button
        type="button"
        disabled={disabled}
        data-studio-draft-layers-toggle={action}
        title={bt(
          "작업 역할이 «밑그림»이나 «콘티»인 레이어와 따라 그리려고 깐 틀이에요. 손으로 꺼 둔 것은 다시 보일 때도 꺼진 채로 둬요.",
          "Layers marked Draft or Storyboard, plus tracing guides. Ones you turned off yourself stay off when you show drafts again.",
        )}
        onClick={() => {
          // 방금 그은 획은 아직 목록에 없다. 원고에 먼저 넣고 새 목록으로 정해야 그 획도 함께 숨기고 되돌린다.
          onAction({ type: "settle-strokes" });
          latest.press(action);
        }}
        className={buttonClass}
      >
        <Icon size={14} aria-hidden />
        {label.replace("{count}", String(plan(action, 0).ids.length))}
      </button>
      {colorable.length > 0 ? (
        <button
          type="button"
          aria-pressed={isBlue}
          title={bt(
            "밑그림을 화면에서만 파란 선으로 보여요. 원고와 내보내는 그림의 색은 그대로예요.",
            "Shows drafts as blue lines on screen only. Your page and exports keep their own colors.",
          )}
          onClick={() => colorStudioLayerRows(colorable.map(({ id }) => id), !isBlue, items)}
          className={cn(buttonClass, isBlue && "border-cool/50 bg-cool/10 text-cool")}
        >
          <Highlighter size={14} aria-hidden />
          {bt("파랗게 보기", "Show in blue")}
        </button>
      ) : null}
    </div>
  );
}
