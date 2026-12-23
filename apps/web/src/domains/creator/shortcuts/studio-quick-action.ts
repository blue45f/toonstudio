import { planStudioTransparentColorToggle, setStudioTransparentColorActive } from "../brush/studio-transparent-color-store";
import type { QuickMenuActionId } from "../drawing/studio-quickmenu-and-quickshape";
import { isEffectivelyLocked } from "../layer/layers";
import { getStudioActiveDrawingGroupId } from "../layer/studio-active-layer-target-store";
import type { StudioCuttoonEditorViewSession } from "../studio-cuttoon-editor/StudioCuttoonEditorViewSession";
import type { StudioDrawingErgonomicsSession } from "../studio-cuttoon-editor/StudioDrawingQuickErgonomicsBar";
import { formatStabilizerLabel, resolveNextSymmetryMode, stepBrushWidth } from "../studio-cuttoon-editor/studio-drawing-ergonomics-presets";
import { confirmStudioDestructiveAction } from "../workspace/destructive-action-preview";
import { cycleStudioStabilizerStrength } from "../workspace/draw-prefs";
import type { RadialDialActionId } from "./studio-radial-quick-dial-engine";

/** «새 선화 레이어»는 레이어 창을 함께 열어서 다이얼이 직접 한다. */
export type StudioQuickActionId = QuickMenuActionId | Exclude<RadialDialActionId, "new-layer">;

/** 그리기 옵션 막대의 세션에 더해 칸이 실제로 쓰는 것. */
export type StudioQuickActionSession = Partial<Pick<StudioCuttoonEditorViewSession,
  "studioMainMenuGroups" | "elements" | "selected" | "selectedId" | "marqueeIds" | "setMenu" | "setFxPickerSection">>;

export interface StudioQuickActionRun {
  /** 묻는 창이 열린 사이 원고가 바뀔 수 있어, 쓸 때마다 지금 세션을 읽는다. */
  readonly session: () => StudioDrawingErgonomicsSession;
  readonly blockedReason?: string;
  readonly viewBlockedReason?: string;
  readonly bt: (ko: string, en: string) => string;
  readonly fitCanvas: () => void;
  readonly actualSize: () => void;
  /** 고른 칸을 알린다. 덧붙이는 말은 바뀐 상태이거나 하지 못한 이유다. */
  readonly say: (note?: string) => void;
}

/** 메뉴에 같은 일을 하는 줄이 있는 칸. 그 줄을 실행해 켜짐 표시와 막힌 이유까지 메뉴와 같게 한다. */
const MENU_COMMAND: Partial<Record<StudioQuickActionId, string>> = {
  undo: "edit.undo",
  redo: "edit.redo",
  "tool-fill": "tool.fill",
  "colordrop-fill": "tool.fill",
  "correct-current-stroke": "brush.correct-current-stroke",
  "tool-lettering": "insert.balloon",
  "lettering-batch-edit": "text.dialogue-batch",
  "lettering-overflow-check": "text.localization-qa",
  "toggle-chrome": "window.canvas-only",
  "toggle-clipping-mask": "layer.clipping-mask",
};

/** 원고와 도구를 바꾸지 않아 편집이 잠겨 있어도 되는 칸. */
const WHILE_LOCKED: ReadonlySet<StudioQuickActionId> = new Set([
  "flip-canvas", "flip-canvas-h", "toggle-webtoon-guides", "fit-canvas", "fit-view", "actual-size-view", "reset-view",
  "toggle-chrome", "toggle-size-lock", "toggle-bg3d", "tool-select", "tool-comment", "open-export-menu",
  "lettering-batch-edit", "lettering-overflow-check", "lettering-sfx-place",
]);
/** 배율이 잠기면 못 하는 칸. 좌우 반전은 보기 변환 자체가 멈췄을 때만 못 한다. */
const ZOOMS: ReadonlySet<StudioQuickActionId> = new Set(["fit-canvas", "fit-view", "actual-size-view", "reset-view"]);
const FLIPS: ReadonlySet<StudioQuickActionId> = new Set(["flip-canvas", "flip-canvas-h"]);

/** 휠이나 다이얼의 칸 하나를 실행하고, 스스로 알리지 않는 일은 `say`로 알린다. */
export function runStudioQuickAction(id: StudioQuickActionId, run: StudioQuickActionRun): void {
  const { bt, say } = run;
  const s = run.session();
  const sayState = (on: boolean) => { say(on ? bt("켬", "On") : bt("끔", "Off")); };
  const blocked = WHILE_LOCKED.has(id) ? undefined : run.blockedReason;
  if (blocked) { say(blocked); return; }
  if (run.viewBlockedReason && (ZOOMS.has(id) || (s.viewTransformSuppressed && FLIPS.has(id)))) { say(run.viewBlockedReason); return; }

  const commandId = MENU_COMMAND[id];
  const row = commandId && s.studioMainMenuGroups?.flatMap(({ items }) => items).find((item) => item.commandId === commandId);
  if (row) {
    if (row.disabled) { say(row.unavailableReason); return; }
    row.onSelect();
    if (id === "toggle-clipping-mask") return; // 결과는 실행한 쪽이 알린다. 또 알리면 같은 자리에 글이 겹친다.
    if (row.checked === undefined) say();
    else sayState(!row.checked);
    return;
  }

  switch (id) {
    case "undo": s.undo?.(); break;
    case "redo": s.redo?.(); break;
    case "brush-larger": s.setStrokeWidth((width) => stepBrushWidth(width, 1)); break;
    case "brush-smaller": s.setStrokeWidth((width) => stepBrushWidth(width, -1)); break;
    case "tool-eraser": s.activatePrimaryCanvasTool("draw", "eraser"); break;
    case "tool-select": s.activatePrimaryCanvasTool("select"); break;
    case "tool-eyedropper":
    case "eyedropper": s.setEyedropperActive?.(true); break;
    case "toggle-bg3d": s.studioLeftToolRailHandlers.toggleBg3dEditor(); break;
    case "open-export-menu": s.setExportMenuOpen(true); break;
    case "cycle-symmetry": s.changeStudioSymmetryType?.(resolveNextSymmetryMode(s.symmetryType)); break;
    case "reset-view": s.studioToolBeltContentHandlers?.resetView?.(); break;
    case "lettering-sfx-place":
      s.setFxPickerSection?.("sfx");
      s.setMenu?.("sticker");
      break;
    case "toggle-transparent-color": {
      const transparent = planStudioTransparentColorToggle(s);
      s.activatePrimaryCanvasTool("draw", "pen");
      setStudioTransparentColorActive(transparent); // 펜으로 바꾸면 꺼지므로 바꾼 다음에 켠다.
      sayState(transparent);
      return;
    }
    case "cycle-stabilizer":
      s.setStabilizer((current) => cycleStudioStabilizerStrength(current));
      say(formatStabilizerLabel(cycleStudioStabilizerStrength(s.stabilizer), bt));
      return;
    case "toggle-perspective-snap":
      s.setPerspectiveRulerActive?.((active) => !active);
      sayState(!s.perspectiveRulerActive);
      return;
    case "toggle-webtoon-guides":
      s.setShowWebtoonGuides((visible) => !visible);
      sayState(!s.showWebtoonGuides);
      return;
    case "toggle-alpha-lock": {
      const image = s.selected?.type === "image" && (s.marqueeIds?.length ?? 0) < 2 ? s.selected : null;
      if (!image || isEffectivelyLocked(image, [...(s.groups ?? [])])) {
        say(bt("잠기지 않은 이미지 레이어 하나를 먼저 선택하세요.", "Select one unlocked image layer first."));
        return;
      }
      s.studioInspectorAsideHandlers?.handleLayerNavigatorAction(
        { type: "set-item-flag", id: image.id, flag: "alphaLocked", value: !image.alphaLocked },
      );
      sayState(!image.alphaLocked);
      return;
    }
    // 여기부터는 실행한 쪽이 스스로 알린다. 한 번 더 알리면 같은 자리에 글이 겹친다.
    case "flip-canvas":
    case "flip-canvas-h": s.studioOptionsBarsHandlers?.toggleCanvasFlip?.(); return;
    case "toggle-size-lock": s.studioOptionsBarsHandlers?.toggleSizeLock?.(); return;
    case "toggle-quickshape": s.studioOptionsBarsHandlers?.toggleQuickShape?.(); return;
    case "tool-comment": s.studioLeftToolRailHandlers.toggleStudioCommentPinPlacement?.(); return;
    case "fit-canvas":
    case "fit-view": run.fitCanvas(); return;
    case "actual-size-view": run.actualSize(); return;
    case "merge-down": {
      const ids = s.marqueeIds ?? [];
      s.studioInspectorAsideHandlers?.handleLayerNavigatorAction(
        ids.length > 1 ? { type: "merge-selected", ids } : { type: "merge-down", id: s.selectedId ?? "" },
      );
      return;
    }
    case "clear-layer": void clearDrawingLayer(run); return;
  }
  say();
}

/** 지금 그리는 레이어의 그림을 모두 지운다. 이어 그릴 수 있게 빈 레이어는 남긴다. */
async function clearDrawingLayer({ session, bt, say }: StudioQuickActionRun): Promise<void> {
  const target = () => {
    const s = session();
    const layer = s.groups?.find((group) => group.id === getStudioActiveDrawingGroupId());
    return { layer, ids: (s.elements ?? []).filter((element) => layer && element.groupId === layer.id).map(({ id }) => id) };
  };
  const { layer, ids } = target();
  if (!layer || ids.length === 0) {
    say(bt("그림이 있는 레이어를 먼저 골라 그리기 대상으로 정하세요.", "Choose a layer with artwork as the drawing target first."));
    return;
  }
  if (layer.locked) {
    say(bt("잠긴 레이어는 비울 수 없어요.", "A locked layer can't be cleared."));
    return;
  }
  const asks = session().appSettings?.general?.confirmBeforeClearLayer ?? true;
  if (asks && !(await confirmStudioDestructiveAction({
    id: "layer.clear",
    title: `${layer.name} · ${bt("레이어 비우기", "Clear layer")}`,
    losses: [{ label: bt("이 레이어의 그림", "Artwork on this layer"), count: ids.length, note: bt("빈 레이어는 남아요", "The empty layer stays") }],
    reversibility: "undoable",
    confirmLabel: bt("비우기", "Clear"),
  }))) return;
  session().studioInspectorAsideHandlers?.handleLayerNavigatorAction({ type: "delete-items", ids: target().ids, keepGroups: true });
  say();
}
