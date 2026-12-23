import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";
import { isStudioTransparentColorActive, setStudioTransparentColorActive } from "../brush/studio-transparent-color-store";
import { runStudioToggleCommentPinPlacement } from "../cuttoon-edit/studio-host-comment-workflow-and-recovery-helpers";
import { runStudioToggleSelectedClippingMask } from "../cuttoon-edit/studio-host-pixel-and-retouch-helpers";
import { buildStudioOptionsBarsRestHandlers } from "../cuttoon-edit/studio-host-surface-handlers";
import { QUICK_MENU_ACTION_LABELS_KO, type QuickMenuActionId } from "../drawing/studio-quickmenu-and-quickshape";
import { layerOperationsContext } from "../layer/__fixtures__/layer-operations-context";
import { setStudioActiveDrawingGroupId } from "../layer/studio-active-layer-target-store";
import { createStudioLayerOperations } from "../layer/studio-layer-operations";
import { STUDIO_COMMAND_CATALOG } from "../studio-command-catalog";
import type { StudioDrawingErgonomicsSession } from "../studio-cuttoon-editor/StudioDrawingQuickErgonomicsBar";
import type { El } from "../studio-element-model";
import { setStudioDestructiveConfirmPresenter } from "../workspace/destructive-action-preview";
import type { StudioMainMenuItem } from "../workspace/main-menu-model";
import { RADIAL_DIAL_ACTION_CATALOG } from "./studio-radial-quick-dial-presets";
import { runStudioQuickAction, type StudioQuickActionId } from "./studio-quick-action";

vi.mock("../studio-legacy-editor-runtime-helpers", () => ({
  createStudioPixelEditCanvas: vi.fn(), encodeStudioPixelEditResultPng: vi.fn(),
  loadStudioPixelEditImage: vi.fn(), yieldStudioPixelEditMainThread: vi.fn(),
}));

/** 메뉴에 실제로 줄이 있는 명령만 메뉴에 넣는다. 없는 명령에 이어 두면 시험이 실패한다. */
const MENU_COMMANDS = STUDIO_COMMAND_CATALOG
  .filter(({ origins }) => origins.some(({ source }) => source === "menu")).map(({ id }) => id);

function editor(overrides: Partial<StudioDrawingErgonomicsSession> = {}, rows: Record<string, Partial<StudioMainMenuItem>> = {}) {
  const calls: string[] = [];
  const spy = (name: string) => (...args: readonly unknown[]) => {
    calls.push([name, ...args.map((arg) => typeof arg === "string" || typeof arg === "boolean" ? arg : "")].join(" ").trim());
  };
  const session = {
    activeSurfaceReviewLocked: false, pageEditLocked: false, canvasInteractionBlocked: false, scopedCanvasDrawingAvailable: true,
    tool: "draw", drawMode: "pen", activatePrimaryCanvasTool: spy("도구"), strokeWidth: 8, setStrokeWidth: spy("두께"),
    stabilizer: 0, setStabilizer: spy("손떨림 보정"), showWebtoonGuides: false, setShowWebtoonGuides: spy("폭 가이드"),
    effScale: 1, setZoom: spy("배율"), zoomLocked: false, viewTransformSuppressed: false, bg3dOpen: false,
    exportMenuOpen: false, setExportMenuOpen: spy("내보내기"), setEyedropperActive: spy("스포이드"),
    setPerspectiveRulerActive: spy("원근 자"), changeStudioSymmetryType: spy("대칭"), undo: spy("undo"), redo: spy("redo"),
    setMenu: spy("창"), setFxPickerSection: spy("효과 종류"),
    studioLeftToolRailHandlers: { toggleBg3dEditor: spy("3D 배경"), toggleStudioCommentPinPlacement: spy("댓글 핀") },
    studioOptionsBarsHandlers: {
      toggleSizeLock: spy("크기 고정"), toggleQuickShape: spy("도형 스냅"), toggleCanvasFlip: spy("보기 반전"),
    },
    studioToolBeltContentHandlers: { resetView: spy("보기 초기화") },
    studioInspectorAsideHandlers: { handleLayerNavigatorAction: (action: { readonly type: string }) => { calls.push(`레이어 ${action.type}`); } },
    selected: { id: "photo", type: "image" }, selectedId: "photo", marqueeIds: [], elements: [], groups: [],
    studioMainMenuGroups: [{
      id: "all", label: "", items: MENU_COMMANDS.map((commandId) => ({
        id: commandId, commandId, label: commandId, icon: () => null, onSelect: spy(`메뉴 ${commandId}`), ...rows[commandId],
      })),
    }],
    ...overrides,
  } as unknown as StudioDrawingErgonomicsSession;
  const said: (string | undefined)[] = [];
  const run = (id: StudioQuickActionId, blockedReason?: string, viewBlockedReason?: string) => runStudioQuickAction(id, {
    session: () => session, blockedReason, viewBlockedReason, bt: (ko) => ko,
    fitCanvas: spy("화면 맞춤"), actualSize: spy("100%"), say: (note) => { said.push(note); },
  });
  return { calls, said, run, session };
}

beforeEach(() => { setStudioTransparentColorActive(false); setStudioActiveDrawingGroupId(null); });
afterEach(() => { setStudioDestructiveConfirmPresenter(null); setStudioActiveDrawingGroupId(null); });

/** 칸마다 하는 일 하나. 이름과 다른 일을 하거나 레이어 창만 여는 칸이 생기면 여기서 드러난다. */
const DOES: Record<StudioQuickActionId, readonly string[]> = {
  undo: ["메뉴 edit.undo"],
  redo: ["메뉴 edit.redo"],
  "brush-larger": ["두께"],
  "brush-smaller": ["두께"],
  "tool-fill": ["메뉴 tool.fill"],
  "colordrop-fill": ["메뉴 tool.fill"],
  "tool-eyedropper": ["스포이드 true"],
  eyedropper: ["스포이드 true"],
  "flip-canvas": ["보기 반전"],
  "flip-canvas-h": ["보기 반전"],
  "tool-eraser": ["도구 draw eraser"],
  "tool-select": ["도구 select"],
  "cycle-stabilizer": ["손떨림 보정"],
  "correct-current-stroke": ["메뉴 brush.correct-current-stroke"],
  "toggle-transparent-color": ["도구 draw pen"],
  "toggle-perspective-snap": ["원근 자"],
  "toggle-size-lock": ["크기 고정"],
  "toggle-quickshape": ["도형 스냅"],
  "cycle-symmetry": ["대칭 vertical"],
  "toggle-bg3d": ["3D 배경"],
  "tool-lettering": ["메뉴 insert.balloon"],
  "lettering-batch-edit": ["메뉴 text.dialogue-batch"],
  "lettering-overflow-check": ["메뉴 text.localization-qa"],
  "lettering-sfx-place": ["효과 종류 sfx", "창 sticker"],
  "toggle-webtoon-guides": ["폭 가이드"],
  "tool-comment": ["댓글 핀"],
  "actual-size-view": ["100%"],
  "fit-view": ["화면 맞춤"],
  "fit-canvas": ["화면 맞춤"],
  "reset-view": ["보기 초기화"],
  "toggle-chrome": ["메뉴 window.canvas-only"],
  "open-export-menu": ["내보내기 true"],
  "toggle-alpha-lock": ["레이어 set-item-flag"],
  "toggle-clipping-mask": ["메뉴 layer.clipping-mask"],
  "merge-down": ["레이어 merge-down"],
  "clear-layer": [],
};

describe("휠과 다이얼의 칸", () => {
  it("모든 칸이 이름과 같은 일 하나를 한다", () => {
    const ids = [
      ...Object.keys(QUICK_MENU_ACTION_LABELS_KO) as QuickMenuActionId[],
      ...RADIAL_DIAL_ACTION_CATALOG.map(({ id }) => id).filter((id) => id !== "new-layer"),
    ];
    expect(new Set(ids)).toEqual(new Set(Object.keys(DOES)));
    for (const id of ids as StudioQuickActionId[]) {
      const { run, calls } = editor();
      run(id);
      expect(calls, id).toEqual(DOES[id]);
    }
  });

  it("켜고 끄는 칸은 바뀐 상태를 말한다", () => {
    const said = (id: StudioQuickActionId, overrides = {}, rows = {}) => {
      const it = editor(overrides, rows);
      it.run(id);
      return it.said;
    };
    expect(said("toggle-webtoon-guides", { showWebtoonGuides: true })).toEqual(["끔"]);
    expect(said("toggle-perspective-snap", { perspectiveRulerActive: true })).toEqual(["끔"]);
    expect(said("cycle-stabilizer", { stabilizer: 0 })).toEqual(["보정 약함"]);
    expect(said("toggle-chrome", {}, { "window.canvas-only": { checked: false } })).toEqual(["켬"]);
    expect(said("toggle-alpha-lock", { selected: { id: "photo", type: "image", alphaLocked: true } })).toEqual(["끔"]);
    expect(said("toggle-transparent-color")).toEqual(["켬"]);
    expect(isStudioTransparentColorActive()).toBe(true);
  });

  it("실행한 쪽이 스스로 알리는 칸은 또 알리지 않는다", () => {
    for (const id of ["flip-canvas", "flip-canvas-h", "toggle-size-lock", "toggle-quickshape", "tool-comment", "fit-view", "actual-size-view", "merge-down", "toggle-clipping-mask"] as const) {
      const { run, calls, said } = editor({}, { "layer.clipping-mask": { checked: false } });
      run(id);
      expect(calls, id).toEqual(DOES[id]);
      expect(said, id).toEqual([]);
    }
  });

  it.each([
    ["ko", ["크기 잠금", "스마트 도형 켜짐 · 그려서 손을 떼면 다듬어요", "댓글 핀 배치 취소", "아래 레이어에 클리핑"]],
    ["en", ["Size locked", "Smart shape on · Draw, then lift to clean it up", "Comment pin placement cancelled", "Clipped to the layer below"]],
  ])("스스로 알리는 실제 처리기는 화면 언어로 한 번 알린다 (%s)", (lang, expected) => {
    const before = useI18n.getState().lang;
    useI18n.setState({ lang });
    const announced: string[] = [];
    const announceDrawingShortcut = (message: string) => { announced.push(message); };
    const { run, said } = editor({
      studioOptionsBarsHandlers: buildStudioOptionsBarsRestHandlers({
        announceDrawingShortcut, activatePrimaryCanvasTool: vi.fn(), setEyedropperActive: vi.fn(), setQuickShapeActive: vi.fn(),
        commitProDrawPrefsMutation: () => ({ prefs: { opacityLocked: false, sizeLocked: true } }), quickShapeActive: false,
      } as unknown as Parameters<typeof buildStudioOptionsBarsRestHandlers>[0]),
      studioLeftToolRailHandlers: {
        toggleBg3dEditor: vi.fn(),
        toggleStudioCommentPinPlacement: () => {
          runStudioToggleCommentPinPlacement({
            announceDrawingShortcut, commentPlacementPhaseRef: { current: "placing" }, setStudioCommentInteractionNotice: vi.fn(),
            stopStudioCommentPlacementSession: vi.fn(), startStudioCommentPlacementSession: vi.fn(),
            setPointCommentComposer: vi.fn(), setPointCommentAnchor: vi.fn(), restoreStudioCanvasViewportFocus: vi.fn(),
          });
        },
      },
    }, {
      "layer.clipping-mask": {
        checked: false,
        onSelect: () => runStudioToggleSelectedClippingMask({
          announceDrawingShortcut, lockedMessage: "", patchEl: () => true, setError: vi.fn(), selected: { id: "photo", type: "image" } as El,
        }),
      },
    });
    for (const id of ["toggle-size-lock", "toggle-quickshape", "tool-comment", "toggle-clipping-mask"] as const) run(id);
    useI18n.setState({ lang: before });
    expect(announced).toEqual(expected);
    expect(said).toEqual([]);
  });

  it("지금 할 수 없는 일은 하지 않고, 메뉴와 같은 이유를 말한다", () => {
    const reason = "클리핑할 레이어 하나를 먼저 선택하세요.";
    const clip = editor({}, { "layer.clipping-mask": { disabled: true, unavailableReason: reason } });
    clip.run("toggle-clipping-mask");
    expect(clip.calls).toEqual([]);
    expect(clip.said).toEqual([reason]);

    for (const overrides of [
      { selected: null }, { selected: { id: "line", type: "draw" } }, { marqueeIds: ["photo", "photo-2"] },
      { selected: { id: "photo", type: "image", locked: true } },
    ]) {
      const alpha = editor(overrides as Partial<StudioDrawingErgonomicsSession>);
      alpha.run("toggle-alpha-lock");
      expect(alpha.calls, JSON.stringify(overrides)).toEqual([]);
      expect(alpha.said, JSON.stringify(overrides)).toEqual([expect.stringContaining("이미지 레이어")]);
    }
  });

  it("편집이 잠겨 있으면 원고를 바꾸는 칸은 이유만 말하고, 보기를 바꾸는 칸은 그대로 된다", () => {
    for (const id of Object.keys(DOES) as StudioQuickActionId[]) {
      const { run, calls, said } = editor();
      run(id, "검수 잠금");
      expect(said.includes("검수 잠금") !== calls.length > 0, id).toBe(true);
    }
    const locked = (id: StudioQuickActionId) => {
      const it = editor();
      it.run(id, "검수 잠금");
      return it.calls;
    };
    for (const id of ["undo", "tool-fill", "tool-lettering", "toggle-clipping-mask", "merge-down", "clear-layer"] as const) {
      expect(locked(id), id).toEqual([]);
    }
    for (const id of ["flip-canvas", "fit-canvas", "toggle-webtoon-guides", "tool-comment", "toggle-chrome"] as const) {
      expect(locked(id), id).toEqual(DOES[id]);
    }
  });

  it("배율이 잠겨 있으면 화면 크기를 바꾸는 칸이, 보기 변환이 멈췄으면 좌우 반전도 이유를 말한다", () => {
    const zooms = ["fit-canvas", "fit-view", "actual-size-view", "reset-view"] as const;
    const flips = ["flip-canvas", "flip-canvas-h"] as const;
    for (const [viewTransformSuppressed, blocked] of [[false, zooms], [true, [...zooms, ...flips]]] as const) {
      for (const id of [...zooms, ...flips]) {
        const { run, calls, said } = editor({ viewTransformSuppressed });
        run(id, undefined, "지금은 보기를 바꿀 수 없어요");
        const refused = (blocked as readonly string[]).includes(id);
        expect(calls, id).toEqual(refused ? [] : DOES[id]);
        expect(said, id).toEqual(refused ? ["지금은 보기를 바꿀 수 없어요"] : []);
      }
    }
  });

  it("여러 레이어를 골랐으면 고른 레이어끼리 합친다", () => {
    const { run, calls } = editor({ marqueeIds: ["a", "b"] });
    run("merge-down");
    expect(calls).toEqual(["레이어 merge-selected"]);
  });
});

describe("레이어 비우기", () => {
  const stroke = (id: string, groupId?: string) => ({ id, type: "draw", groupId, points: [], x: 0, y: 0 }) as unknown as El;

  function drawing({ confirmFirst = true, layer = "ink" as string | null, locked = false } = {}) {
    const elements = [stroke("a", "ink"), stroke("b", "ink-2"), stroke("c", "ink"), stroke("d")];
    const base = layerOperationsContext();
    const groups = base.groups.map((group) => group.id === "ink" ? { ...group, locked } : group);
    const ctx = layerOperationsContext({
      elements, groups, elementById: new Map(elements.map((element) => [element.id, element])),
      activePage: { ...base.activePage, elements, groups },
    });
    setStudioActiveDrawingGroupId(layer);
    const it = editor({
      elements, groups, studioInspectorAsideHandlers: createStudioLayerOperations(ctx),
      appSettings: { shortcuts: {}, general: { confirmBeforeClearLayer: confirmFirst } },
    });
    return { ...it, ctx };
  }

  it("그리던 레이어의 그림만 한 번에 지우고, 빈 레이어와 그리기 대상은 남긴다", async () => {
    const { run, ctx, said } = drawing({ confirmFirst: false });
    run("clear-layer");
    await vi.waitFor(() => { expect(ctx.commit).toHaveBeenCalledOnce(); });
    const [next, patch] = ctx.commit.mock.calls[0]!;
    expect(next.map(({ id }) => id)).toEqual(["b", "d"]);
    expect(patch).not.toHaveProperty("groups");
    expect(ctx.setActiveGroupId).not.toHaveBeenCalled();
    expect(said).toEqual([undefined]);
  });

  it("설정이 켜져 있으면 무엇이 사라지는지 먼저 묻고, 그만두면 아무것도 지우지 않는다", async () => {
    const ask = vi.fn(() => false);
    setStudioDestructiveConfirmPresenter(ask);
    const refused = drawing();
    refused.run("clear-layer");
    await vi.waitFor(() => { expect(ask).toHaveBeenCalledOnce(); });
    expect(ask).toHaveBeenCalledWith(expect.objectContaining({ reversibility: "undoable" }), expect.stringMatching(/선화[\s\S]*2개/u));
    await Promise.resolve();
    expect(refused.ctx.commit).not.toHaveBeenCalled();
    expect(refused.said).toEqual([]);

    setStudioDestructiveConfirmPresenter(() => true);
    const accepted = drawing();
    accepted.run("clear-layer");
    await vi.waitFor(() => { expect(accepted.ctx.commit).toHaveBeenCalledOnce(); });
  });

  it("그릴 레이어를 고르지 않았거나 비었거나 잠겨 있으면 이유를 말한다", () => {
    for (const [options, reason] of [
      [{ layer: null }, /레이어를 먼저/u], [{ layer: "gone" }, /레이어를 먼저/u], [{ locked: true }, /잠긴/u],
    ] as const) {
      const { run, ctx, said } = drawing({ confirmFirst: false, ...options });
      run("clear-layer");
      expect(ctx.commit).not.toHaveBeenCalled();
      expect(said).toEqual([expect.stringMatching(reason)]);
    }
  });
});
