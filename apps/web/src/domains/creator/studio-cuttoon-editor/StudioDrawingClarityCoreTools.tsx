import { Redo2, Undo2 } from "lucide-react";
import { useEffect, useId, useState, type ComponentProps, type PointerEvent as ReactPointerEvent } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { StudioToolArtwork } from "../studio-tool-art/StudioToolArtwork";
import { drawingCommandShortcut, type DrawingCommandSettings } from "./studio-drawing-command-shortcut";
import type { StudioDrawingClarityPanel } from "./StudioDrawingClarityContext";
import type { StudioCuttoonEditorViewSession } from "./StudioCuttoonEditorViewSession";

export type StudioDrawingClarityCoreSession = Pick<StudioCuttoonEditorViewSession,
  "activeSurfaceReviewLocked" | "pageEditLocked" | "canvasInteractionBlocked" | "scopedCanvasDrawingAvailable"
  | "tool" | "drawMode" | "activatePrimaryCanvasTool" | "colorWheelOpen" | "setColorWheelOpen" | "color"
  | "menuEditUndoDisabled" | "menuEditRedoDisabled">
  & {
    readonly appSettings?: DrawingCommandSettings & { readonly general?: { readonly densityMode?: unknown; readonly toolIconStyle?: unknown } };
    readonly bg3dOpen?: boolean;
    readonly advancedFillActive?: boolean;
    readonly advancedFillArmed?: boolean;
    readonly commentPinArmed?: boolean;
    readonly commentPlacementActive?: boolean;
    readonly clarityPanel?: StudioDrawingClarityPanel | null;
    readonly studioMenubarContentHandlers: Pick<StudioCuttoonEditorViewSession["studioMenubarContentHandlers"], "undo" | "redo">;
  };

export interface StudioDrawingClarityV4RailActions {
  readonly onSelectTool: () => void;
  readonly onOpenFill: (trigger: HTMLElement) => void;
  readonly onOpenCutSplit: (trigger: HTMLElement) => void;
  readonly onOpenBubble: (trigger: HTMLElement) => void;
  readonly onToggleBg3d: () => void;
  readonly onPlacePinComment: () => void;
  readonly onOpenAllTools: (trigger: HTMLElement) => void;
}

/**
 * 툴팁 속성: 이름(`data-tooltip`) + 키캡 1개(`data-tooltip-shortcut`) + 한 줄 설명(`data-tooltip-description`).
 * `title`은 쓰지 않는다(브라우저 기본 풍선과 겹치고 낭독이 두 번 된다). 쓸 수 없을 때는 설명 대신
 * 이유(`data-studio-disabled-reason`)가 툴팁 설명이 된다.
 */
function railTooltip(label: string, description: string, disabled: boolean | undefined, disabledReason: string | undefined, shortcut?: string) {
  const showReason = Boolean(disabled && disabledReason);
  return {
    "data-tooltip": label,
    "data-tooltip-shortcut": shortcut,
    "data-tooltip-description": showReason ? undefined : description,
    "data-studio-disabled-reason": showReason ? disabledReason : undefined,
  } as const;
}

function RailCommand({
  shortcut,
  description,
  disabledReason,
  disabledReasonId,
  children,
  ...button
}: ComponentProps<"button"> & {
  readonly shortcut: ReturnType<typeof drawingCommandShortcut>;
  readonly description: string;
  readonly disabledReason?: string;
  readonly disabledReasonId?: string;
}) {
  const { keycap, label, display, "aria-keyshortcuts": keys } = { display: undefined, "aria-keyshortcuts": undefined, keycap: undefined, ...shortcut };
  return (
    <button
      {...button}
      {...railTooltip(label, description, button.disabled, disabledReason, display)}
      aria-keyshortcuts={keys}
      aria-describedby={button.disabled && disabledReasonId ? disabledReasonId : button["aria-describedby"]}
    >
      {children}
      {keycap ? <kbd className="studio-drawing-rail-kbd" aria-hidden>{keycap}</kbd> : null}
    </button>
  );
}

/** 누름: pointerdown 순간 `data-pressed`로 색·테두리만 바꾼다(크기 변화 없음). */
function markPressed(event: ReactPointerEvent<HTMLElement>): void {
  const button = event.target instanceof Element ? event.target.closest("button") : null;
  if (button && !button.disabled && event.currentTarget.contains(button)) button.dataset.pressed = "true";
}
function clearPressed(event: ReactPointerEvent<HTMLElement>): void {
  for (const button of event.currentTarget.querySelectorAll<HTMLElement>("[data-pressed]")) delete button.dataset.pressed;
}

type RailHeldTool = "select" | "pen" | "eraser";
const RAIL_HELD_TOOLS: readonly string[] = ["select", "pen", "eraser"];

/**
 * 손에 든 도구 표시를 누르는 순간(pointerdown) 레일이 먼저 칠한다. 호스트 전환은 클릭에서 지금처럼
 * 동기로 한다(캔버스 입력이 옛 도구로 그려지지 않게). 클릭 다음 프레임에 표시를 호스트 상태로 되돌리므로,
 * 호스트가 거부하거나 누름이 취소되면 다음 프레임에 원래 도구로 돌아온다.
 */
function useOptimisticHeldTool(hostTool: RailHeldTool | null) {
  const [optimistic, setOptimistic] = useState<RailHeldTool | null>(null);
  const [settleTick, setSettleTick] = useState(0);
  useEffect(() => {
    if (settleTick === 0) return;
    const frame = requestAnimationFrame(() => setOptimistic(null));
    return () => cancelAnimationFrame(frame);
  }, [settleTick]);
  return {
    held: optimistic ?? hostTool,
    press(event: ReactPointerEvent<HTMLElement>) {
      // 클릭이 따라오는 주 누름(왼쪽 버튼·첫 손가락·펜)만 칠한다. 오른쪽·가운데 버튼은 click이 없어 되돌릴 때가 없다.
      if (event.button !== 0 || event.isPrimary === false) return;
      const button = event.target instanceof Element ? event.target.closest<HTMLButtonElement>("button[data-studio-rail-tool-id]") : null;
      const id = button?.dataset.studioRailToolId;
      if (button && !button.disabled && id && RAIL_HELD_TOOLS.includes(id)) setOptimistic(id as RailHeldTool);
    },
    settle() { setSettleTick((tick) => tick + 1); },
  };
}

/**
 * 9개 핵심 도구 그룹(선택·펜·지우개·색상·레이어·채우기·컷 분할·말풍선·3D 배경)과 검수·모든 도구 하단 레일을 연결한다.
 * `compact`(간단히·집중)는 7칸: 선택·펜·지우개·채우기·컷 분할·말풍선·모든 도구. 색은 옵션 줄, 레이어는 행1,
 * 3D 배경·핀 댓글은 메뉴와 검색에서 같은 명령으로 닿는다.
 */
export function StudioDrawingClarityCoreTools({ session: s, onOpenLayers, v4Actions, pinnedHostRef, compact = false }: {
  readonly session: StudioDrawingClarityCoreSession;
  readonly onOpenLayers?: (trigger: HTMLElement) => void;
  readonly v4Actions?: StudioDrawingClarityV4RailActions;
  readonly pinnedHostRef?: (host: HTMLDivElement | null) => void;
  readonly compact?: boolean;
}) {
  const bt = useBilingual("studio.drawingClarity");
  const blockedReasonId = useId();
  const blocked = s.activeSurfaceReviewLocked || s.pageEditLocked || (s.canvasInteractionBlocked && s.scopedCanvasDrawingAvailable !== true);
  const blockedReason = s.activeSurfaceReviewLocked
    ? bt("검수 잠금 상태에서는 캔버스 도구를 사용할 수 없어요", "Canvas tools are locked during review")
    : s.pageEditLocked
      ? bt("현재 페이지 편집이 잠겨 있어 도구를 사용할 수 없어요", "Page editing is locked")
      : s.canvasInteractionBlocked && s.scopedCanvasDrawingAvailable !== true
        ? bt("현재 편집 권한이 잠겨 있어 캔버스 도구를 사용할 수 없어요", "Canvas editing is currently locked")
        : undefined;
  const placingPin = Boolean(s.commentPinArmed || s.commentPlacementActive);
  const filling = !placingPin && Boolean(s.advancedFillArmed);
  const primaryToolActive = !placingPin && !filling;
  const hostHeld: RailHeldTool | null = !primaryToolActive ? null
    : s.tool === "select" ? "select"
      : s.tool === "draw" && s.drawMode === "pen" ? "pen"
        : s.tool === "draw" && s.drawMode === "eraser" ? "eraser" : null;
  const heldTool = useOptimisticHeldTool(hostHeld);
  const colorTitle = bt("색상 선택", "Color picker");
  const cutTitle = bt("컷 분할", "Cuts");
  const bubbleTitle = bt("말풍선·대사", "Speech bubble");
  const tip = (label: string, description: string, disabled?: boolean) =>
    railTooltip(label, description, disabled, blocked ? blockedReason : undefined);

  return (
    <div
      className="studio-drawing-clarity-tools"
      role="toolbar"
      aria-orientation="vertical"
      aria-label={bt("그리기 도구", "Drawing tools")}
      data-studio-rail-group-count={compact ? "7" : "9"}
      onPointerDown={(event) => { markPressed(event); heldTool.press(event); }}
      onPointerUp={(event) => { clearPressed(event); heldTool.settle(); }}
      onPointerCancel={(event) => { clearPressed(event); heldTool.settle(); }}
      onPointerLeave={(event) => { clearPressed(event); heldTool.settle(); }}
      onClickCapture={heldTool.settle}
      onContextMenu={heldTool.settle}
      onAuxClick={heldTool.settle}
    >
      {v4Actions ? (
        <RailCommand
          type="button"
          data-studio-rail-tool-id="select"
          data-studio-rail-core-group="true"
          className="studio-drawing-clarity-button"
          disabled={blocked}
          disabledReason={blockedReason}
          disabledReasonId={blockedReasonId}
          aria-pressed={heldTool.held === "select"}
          onClick={v4Actions.onSelectTool}
          shortcut={drawingCommandShortcut(s.appSettings, "tool-select", bt("선택", "Select"))}
          description={bt("그린 것을 골라 옮기거나 크기를 바꿔요.", "Pick what you drew to move or resize it.")}
        >
          <StudioToolArtwork tool="select" />
          <span className="studio-drawing-rail-label">{bt("선택", "Select")}</span>
        </RailCommand>
      ) : null}
      <RailCommand
        type="button"
        data-studio-rail-tool-id="pen"
        data-studio-rail-core-group="true"
        className="studio-drawing-clarity-button"
        disabled={blocked}
        disabledReason={blockedReason}
        disabledReasonId={blockedReasonId}
        aria-pressed={heldTool.held === "pen"}
        onClick={() => s.activatePrimaryCanvasTool("draw", "pen")}
        shortcut={drawingCommandShortcut(s.appSettings, "tool-pen", bt("펜", "Pen"))}
        description={bt("선을 그려요. 누르는 힘에 따라 굵기가 바뀌어요.", "Draws lines. Pressing harder makes them thicker.")}
      >
        <StudioToolArtwork tool="pen" />
        <span className="studio-drawing-rail-label">{bt("펜", "Pen")}</span>
      </RailCommand>
      <RailCommand
        type="button"
        data-studio-rail-tool-id="eraser"
        data-studio-rail-core-group="true"
        className="studio-drawing-clarity-button"
        disabled={blocked}
        disabledReason={blockedReason}
        disabledReasonId={blockedReasonId}
        aria-pressed={heldTool.held === "eraser"}
        onClick={() => s.activatePrimaryCanvasTool("draw", "eraser")}
        shortcut={drawingCommandShortcut(s.appSettings, "tool-eraser", bt("지우개", "Eraser"))}
        description={bt("지금 레이어의 선과 색을 지워요.", "Erases lines and color on the current layer.")}
      >
        <StudioToolArtwork tool="eraser" />
        <span className="studio-drawing-rail-label">{bt("지우개", "Eraser")}</span>
      </RailCommand>
      {compact ? null : <button
        type="button"
        data-studio-rail-tool-id="color"
        data-studio-rail-core-group="true"
        className="studio-drawing-clarity-button"
        disabled={blocked}
        aria-expanded={s.colorWheelOpen}
        aria-describedby={blocked && blockedReason ? blockedReasonId : undefined}
        {...tip(colorTitle, bt("색상환과 팔레트를 열어 그릴 색을 골라요.", "Opens the color wheel and swatches."), blocked)}
        onClick={() => s.setColorWheelOpen((value) => !value)}
      >
        <span className="studio-drawing-color-tool">
          <StudioToolArtwork tool="color" />
          <span className="studio-drawing-clarity-swatch" style={{ backgroundColor: s.color }} aria-hidden />
        </span>
        <span className="studio-drawing-rail-label">{bt("색상", "Color")}</span>
      </button>}
      {onOpenLayers && !compact ? (
        <button
          type="button"
          data-studio-rail-tool-id="layers"
          data-studio-rail-core-group="true"
          className="studio-drawing-clarity-button"
          aria-expanded={s.clarityPanel === "layers"}
          {...tip(bt("레이어", "Layers"), bt("레이어 목록과 속성을 열어요.", "Opens the layer list and properties."))}
          onClick={(event) => onOpenLayers(event.currentTarget)}
        >
          <StudioToolArtwork tool="layers" />
          <span className="studio-drawing-rail-label">{bt("레이어", "Layers")}</span>
        </button>
      ) : null}
      {v4Actions ? (
        <RailCommand
          type="button"
          data-studio-rail-tool-id="fill"
          data-studio-rail-core-group="true"
          className="studio-drawing-clarity-button"
          disabled={blocked}
          disabledReason={blockedReason}
          disabledReasonId={blockedReasonId}
          aria-pressed={filling}
          onClick={(event) => v4Actions.onOpenFill(event.currentTarget)}
          shortcut={drawingCommandShortcut(s.appSettings, "tool-fill", bt("채우기·틈 닫기", "Fill"))}
          description={bt("닫힌 곳을 한 번에 칠해요. 작은 틈은 닫고 칠해요.", "Fills a closed area at once, closing small gaps.")}
        >
          <StudioToolArtwork tool="fill" />
          <span className="studio-drawing-rail-label">{bt("채우기", "Fill")}</span>
        </RailCommand>
      ) : null}
      {v4Actions ? (
        <>
          <button
            type="button"
            data-studio-rail-tool-id="cut-split"
            data-studio-rail-core-group="true"
            className="studio-drawing-clarity-button"
            disabled={blocked}
            aria-expanded={s.clarityPanel === "pages"}
            aria-describedby={blocked && blockedReason ? blockedReasonId : undefined}
            onClick={(event) => v4Actions.onOpenCutSplit(event.currentTarget)}
            {...tip(cutTitle, bt("페이지를 칸으로 나누고 칸 틀을 고쳐요.", "Splits the page into panels and edits panel frames."), blocked)}
          >
            <StudioToolArtwork tool="frame" />
            <span className="studio-drawing-rail-label">{bt("컷 분할", "Cuts")}</span>
          </button>
          <button
            type="button"
            data-studio-rail-tool-id="bubble"
            data-studio-rail-core-group="true"
            className="studio-drawing-clarity-button"
            disabled={blocked}
            aria-haspopup="dialog"
            aria-describedby={blocked && blockedReason ? blockedReasonId : undefined}
            onClick={(event) => v4Actions.onOpenBubble(event.currentTarget)}
            {...tip(bubbleTitle, bt("말풍선을 넣고 대사를 써요.", "Adds a speech bubble for dialogue."), blocked)}
          >
            <StudioToolArtwork tool="bubble" />
            <span className="studio-drawing-rail-label">{bt("말풍선", "Bubble")}</span>
          </button>
          {compact ? null : <>
          <button
            type="button"
            data-studio-rail-tool-id="bg3d"
            data-studio-rail-core-group="true"
            className="studio-drawing-clarity-button"
            aria-expanded={Boolean(s.bg3dOpen)}
            onClick={v4Actions.onToggleBg3d}
            {...tip(bt("3D 배경·캐릭터 배치", "3D stage"), bt("3D 배경을 열어 구도를 잡아요.", "Opens the 3D stage to frame a background."))}
          >
            <StudioToolArtwork tool="bg3d" />
            <span className="studio-drawing-rail-label">{bt("3D 배경", "3D")}</span>
          </button>
          <span role="separator" aria-orientation="horizontal" className="studio-drawing-rail-divider" />
          <RailCommand
            type="button"
            data-studio-rail-tool-id="pin-comment"
            className="studio-drawing-clarity-button"
            aria-pressed={placingPin}
            onClick={v4Actions.onPlacePinComment}
            shortcut={drawingCommandShortcut(s.appSettings, "tool-comment", bt("좌표 핀 댓글", "Pin comment"))}
            description={bt("캔버스의 한 곳을 찍어 댓글을 남겨요.", "Pins a comment to one spot on the canvas.")}
          >
            <StudioToolArtwork tool="pin" />
            <span className="studio-drawing-rail-label">{bt("핀 댓글", "Pin")}</span>
          </RailCommand>
          </>}
        </>
      ) : null}
      {pinnedHostRef ? <div ref={pinnedHostRef} role="group" className="studio-drawing-pinned-tools" aria-label={bt("고정한 도구", "Pinned tools")} /> : null}
      {v4Actions ? (
        <button
          type="button"
          data-studio-rail-all-tools="true"
          className="studio-drawing-clarity-button studio-drawing-clarity-all-tools-btn"
          aria-haspopup="dialog"
          onClick={(event) => v4Actions.onOpenAllTools(event.currentTarget)}
          {...tip(bt("모든 도구", "All tools"), bt("도구 전체 목록을 열어요.", "Opens the full list of tools."))}
        >
          <StudioToolArtwork tool="tools" />
          <span className="studio-drawing-rail-label">{bt("모든 도구", "All tools")}</span>
        </button>
      ) : null}
      <span id="studio-drawing-clarity-desktop-more-slot" className="studio-drawing-clarity-more-slot" />
      {blocked && blockedReason ? (
        <span id={blockedReasonId} className="sr-only" data-studio-disabled-reason-text="true">
          {blockedReason}
        </span>
      ) : null}
    </div>
  );
}

/** PC 기록 명령은 기존 메뉴 권위를 사용하고 모바일은 원래 도크 버튼을 옮겨 쓴다. */
export function StudioDrawingClarityHistory({ session: s }: { readonly session: StudioDrawingClarityCoreSession }) {
  const bt = useBilingual("studio.drawingClarity");
  const undoReasonId = useId();
  const redoReasonId = useId();
  const undoCaption = bt("되돌리기", "Undo"), undoPurpose = bt("실행취소", "Undo");
  const redoCaption = bt("다시", "Redo"), redoPurpose = bt("다시실행", "Redo");
  const undoShortcut = drawingCommandShortcut(s.appSettings, "undo", undoCaption);
  const redoShortcut = drawingCommandShortcut(s.appSettings, "redo", redoCaption);
  const undoKeys = undoShortcut["aria-keyshortcuts"], redoKeys = redoShortcut["aria-keyshortcuts"];
  const undoDisabledReason = s.menuEditUndoDisabled ? bt("되돌릴 작업 이력이 없어요", "Nothing to undo") : undefined;
  const redoDisabledReason = s.menuEditRedoDisabled ? bt("다시 실행할 작업 이력이 없어요", "Nothing to redo") : undefined;

  return (
    <div className="studio-drawing-clarity-history" role="toolbar" aria-label={bt("편집 기록", "Edit history")}>
      <button
        type="button"
        className="studio-drawing-clarity-button"
        disabled={s.menuEditUndoDisabled}
        onClick={s.studioMenubarContentHandlers.undo}
        aria-label={undoCaption === undoPurpose ? undoCaption : `${undoCaption} · ${undoPurpose}`}
        aria-describedby={undoDisabledReason ? undoReasonId : undefined}
        {...railTooltip(undoCaption, bt("방금 한 작업을 한 단계 되돌려요.", "Steps back the last edit."), s.menuEditUndoDisabled, undoDisabledReason, undoShortcut.display)}
        aria-keyshortcuts={undoKeys}
      >
        <Undo2 size={18} aria-hidden />
        <span>{undoCaption}</span>
      </button>
      <button
        type="button"
        className="studio-drawing-clarity-button"
        disabled={s.menuEditRedoDisabled}
        onClick={s.studioMenubarContentHandlers.redo}
        aria-label={redoCaption === redoPurpose ? redoCaption : `${redoCaption} · ${redoPurpose}`}
        aria-describedby={redoDisabledReason ? redoReasonId : undefined}
        {...railTooltip(redoCaption, bt("되돌린 작업을 다시 해요.", "Reapplies the edit you undid."), s.menuEditRedoDisabled, redoDisabledReason, redoShortcut.display)}
        aria-keyshortcuts={redoKeys}
      >
        <Redo2 size={18} aria-hidden />
        <span>{redoCaption}</span>
      </button>
      {undoDisabledReason ? <span id={undoReasonId} className="sr-only">{undoDisabledReason}</span> : null}
      {redoDisabledReason ? <span id={redoReasonId} className="sr-only">{redoDisabledReason}</span> : null}
    </div>
  );
}
