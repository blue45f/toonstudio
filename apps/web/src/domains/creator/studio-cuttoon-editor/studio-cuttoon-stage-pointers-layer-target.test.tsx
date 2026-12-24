// @vitest-environment jsdom

/** 레이어 패널이 «그리기 대상»으로 보여 주는 레이어에 획이 실제로 들어가는지, 실제 포인터 경로로 본다. */
import { act, cleanup, render } from "@testing-library/react";
import { useRef, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { layerOperationsContext } from "../layer/__fixtures__/layer-operations-context";
import { getStudioActiveDrawingGroupId, refuseBlockedDrawingTarget, setStudioActiveDrawingGroupId } from "../layer/studio-active-layer-target-store";
import { createStudioLayerOperations } from "../layer/studio-layer-operations";
import { resetStudioReliabilityStatus } from "../studio-reliability-status-store";
import { resetStudioStrokeFocusActivityForTests } from "../studio-stroke-focus-activity";
import { disposeStudioSafeModeRuntime } from "../workspace/safe-mode-runtime";
import { bindStudioAdvancedFillRun, bindStudioLassoFillRun } from "./studio-cuttoon-advanced-fill-run";
import { resetStudioDrawingStabilityTelemetryForTests } from "./studio-cuttoon-drawing-stability-telemetry";
import { createLiveStageStabilityHarness, createTestStagePointerEvent } from "./studio-cuttoon-stage-pointers-stability-fixture";
import { useStudioPerSurfaceSelectionContinuity } from "./useStudioPerSurfaceSelectionContinuity";

import type { LayerGroup } from "../layer/layers";
import type { El } from "../studio-element-model";

import { useI18n } from "@/shared/lib/i18n";

let open: ReturnType<typeof createLiveStageStabilityHarness> | null = null;
beforeEach(() => {
  let now = 5000;
  vi.spyOn(performance, "now").mockImplementation(() => (now += 9));
});
afterEach(() => {
  cleanup();
  open?.transport.dispose();
  open = null;
  setStudioActiveDrawingGroupId(null);
  useI18n.setState({ lang: "ko" });
  disposeStudioSafeModeRuntime();
  resetStudioReliabilityStatus();
  resetStudioStrokeFocusActivityForTests();
  resetStudioDrawingStabilityTelemetryForTests();
  vi.restoreAllMocks();
});

/** 펜으로 짧은 획 하나를 긋는다. 저장된 획과 그때 뜬 안내를 돌려준다. */
function drawStroke(groups: readonly LayerGroup[], host: Record<string, unknown> = {}) {
  open?.transport.dispose();
  const saved: El[] = [];
  const h = createLiveStageStabilityHarness({
    host: {
      masterEditMode: false, groups, activePage: { id: "page-1", canvasH: 800, elements: [], groups },
      queueDeferredStrokeCommit: vi.fn((batch: { strokes?: readonly El[] } | El) => { saved.push(...("strokes" in batch && batch.strokes ? batch.strokes : [batch as El])); }),
      ...host,
    },
  });
  open = h;
  const pen = (type: string, index: number) => createTestStagePointerEvent(type, {
    pointerId: 7, pointerType: "pen", clientX: 100 + index * 6, clientY: 120, timeStamp: 1000 + 8 * index,
    pressure: type === "pointerup" ? 0 : 0.6, ...(type === "pointerup" ? {} : { buttons: 1 }),
  });
  const down = pen("pointerdown", 0);
  h.stage.setPointersPositions(down);
  h.pointers.onStageDown(h.stageEvent(down));
  const started = h.drawingRef.current;
  for (let index = 1; index < 12; index += 1) h.windowTarget.dispatchEvent(pen("pointermove", index));
  h.windowTarget.dispatchEvent(pen("pointerup", 12));
  return { started, stroke: h.committedBatches.at(-1)?.at(-1) ?? saved.at(-1) ?? null, errors: vi.mocked(h.host.setError as (message: string) => void).mock.calls.map(([message]) => message) };
}

/** 저장된 획이 속한 레이어. */
function strokeLayer(groups: readonly LayerGroup[], activeGroupIdRef: { current: string | null }, host: Record<string, unknown> = {}): string | undefined {
  const { stroke } = drawStroke(groups, { activeGroupIdRef, ...host });
  if (stroke?.type !== "draw") throw new Error("획이 저장되지 않았다");
  return stroke.groupId;
}

const line: LayerGroup = { id: "line", name: "선화" };
const paint: LayerGroup = { id: "paint", name: "채색" };

/** 편집기처럼 원고 기록이 바뀔 때마다 선택을 정리한다. 이때 «그룹 안에 들어간 상태»는 풀린다. */
function EditorSelection({ history, enteredRef }: { readonly history: number; readonly enteredRef: { current: string | null } }) {
  const [, setEntered] = useState<string | null>(null);
  const refs = { elements: useRef([]), pending: useRef(null), selected: useRef<string | null>(null), marquee: useRef<string[]>([]) };
  useStudioPerSurfaceSelectionContinuity({
    documentScopeKey: "doc", activePageId: "page-1", masterEditMode: false, pagesHi: history, selectedId: null, marqueeIds: [],
    activeElementsRef: refs.elements, pendingStrokeCommitsRef: refs.pending, selectedIdRef: refs.selected, marqueeIdsRef: refs.marquee,
    activeGroupIdRef: enteredRef, setSelectedId: () => {}, setMarqueeIds: () => {}, setActiveGroupId: setEntered,
  });
  return null;
}

describe("그리기 대상 레이어 · 실제 포인터 경로", () => {
  it("새 레이어를 만들고 이어 그린 획은 모두 그 레이어에 들어간다", () => {
    const enteredRef: { current: string | null } = { current: null };
    const view = render(<EditorSelection history={0} enteredRef={enteredRef} />);
    let groups: readonly LayerGroup[] = [];
    createStudioLayerOperations(layerOperationsContext({
      activeGroupIdRef: enteredRef, updateActivePage: (patch: { groups?: readonly LayerGroup[] }) => { groups = patch.groups ?? groups; },
    })).handleLayerNavigatorAction({ type: "create-group", seedIds: [], name: "선화", activateForDrawing: true });
    const created = groups.find((group) => group.id !== "ink" && group.id !== "ink-2")!.id;
    expect(getStudioActiveDrawingGroupId()).toBe(created);

    // 레이어를 만든 것도, 획 하나를 저장한 것도 기록을 한 칸 옮긴다.
    act(() => { view.rerender(<EditorSelection history={1} enteredRef={enteredRef} />); });
    expect(strokeLayer(groups, enteredRef)).toBe(created);
    act(() => { view.rerender(<EditorSelection history={2} enteredRef={enteredRef} />); });
    expect(strokeLayer(groups, enteredRef)).toBe(created);
  });

  it("패널이 보여 주는 대상만 따르고, 캔버스에서 그룹 안에 들어간 것만으로는 바뀌지 않는다", () => {
    setStudioActiveDrawingGroupId("line");
    expect(strokeLayer([line, paint], { current: "paint" })).toBe("line");
    setStudioActiveDrawingGroupId(null);
    expect(strokeLayer([line, paint], { current: "paint" })).toBeUndefined();
  });

  it("이 페이지에 없는 레이어는 대상이 되지 않는다", () => {
    setStudioActiveDrawingGroupId("line");
    expect(strokeLayer([paint], { current: null })).toBeUndefined();
  });

  it.each([
    ["ko", "잠긴 레이어예요. 자물쇠를 풀면 그릴 수 있어요."],
    ["en", "This layer is locked. Unlock it to draw on it."],
  ] as const)("고른 레이어가 잠겨 있으면 다른 곳에 그리지 않고 이유를 알리며, 자물쇠를 풀면 그 레이어에 그린다 (%s)", (lang, message) => {
    useI18n.setState({ lang });
    setStudioActiveDrawingGroupId("line");
    for (const tool of ["draw", "eraser"]) {
      const { started, stroke, errors } = drawStroke([{ ...line, locked: true }, paint], tool === "eraser" ? { drawMode: "eraser" } : {});
      expect([started, stroke]).toEqual([null, null]);
      expect(errors).toEqual([message]);
    }
    expect(strokeLayer([line, paint], { current: null })).toBe("line");
  });

  it("마스터를 편집하는 동안에는 페이지의 레이어 id를 획에 붙이지 않는다", () => {
    setStudioActiveDrawingGroupId("line");
    expect(strokeLayer([line, paint], { current: null }, { masterEditMode: true })).toBeUndefined();
  });

  it.each([
    ["ko", "«선화» 레이어가 숨겨져 있어서 그려도 보이지 않아요. 다시 표시하거나 다른 레이어를 그리기 대상으로 고르세요."],
    ["en", "The “선화” layer is hidden, so anything you draw won't show. Show it again or choose another layer to draw on."],
  ] as const)("숨긴 레이어가 대상이면 획을 시작하지 않고 이유를 알린다 (%s)", (lang, message) => {
    useI18n.setState({ lang });
    setStudioActiveDrawingGroupId("line");
    const { started, stroke, errors } = drawStroke([{ ...line, hidden: true }, paint]);
    expect([started, stroke]).toEqual([null, null]);
    expect(errors).toEqual([message]);
    // 다른 레이어가 대상이면 숨긴 레이어가 있어도 그대로 그린다.
    setStudioActiveDrawingGroupId("paint");
    expect(strokeLayer([{ ...line, hidden: true }, paint], { current: null })).toBe("paint");
  });

  it("다시 표시하고 그리면 그 안내를 거두고, 다른 안내는 건드리지 않는다", () => {
    setStudioActiveDrawingGroupId("line");
    let shown: string | null = null;
    const setError = vi.fn((next: string | null | ((current: string | null) => string | null)) => { shown = typeof next === "function" ? next(shown) : next; });
    drawStroke([{ ...line, hidden: true }], { setError });
    expect(shown).toContain("숨겨져 있어서");
    drawStroke([line], { setError });
    expect(shown).toBeNull();

    drawStroke([{ ...line, hidden: true }], { setError });
    shown = "저장하지 못했어요.";
    drawStroke([line], { setError });
    expect(shown).toBe("저장하지 못했어요.");
  });

  it("잠기거나 숨긴 레이어가 대상이면 채우기도 시작하지 않고 같은 이유를 알리며, 풀거나 다시 표시하면 채운다", async () => {
    setStudioActiveDrawingGroupId("line");
    const frame = { x: 0, y: 0, width: 100, height: 100, rotation: 0 };
    const fill = async (groups: readonly LayerGroup[], kind: "tap" | "lasso") => {
      let shown: string | null = null;
      const setAdvancedFillBusy = vi.fn();
      // 계산을 시작한 직후 멈추게 해서 시작했는지만 본다.
      const abortRef: { current: AbortController | null } = { current: null };
      const host = {
        advancedFillAbortRef: abortRef, advancedFillArmed: true, advancedFillSettings: { lassoFill: "current" }, selected: null,
        advancedFillVirtualTarget: { id: "fill", frame, blankSrc: "", sourceElementCount: 1 }, pagesHiRef: { current: 0 },
        advancedFillRunIdRef: { current: 0 }, activeElementsRef: { current: [] }, advancedFillRasterLayers: [],
        captureStudioMutationTicket: vi.fn(), setAdvancedFillStatus: vi.fn(),
        setAdvancedFillBusy: (busy: boolean) => { setAdvancedFillBusy(busy); abortRef.current?.abort(); },
        fillLayerId: () => getStudioActiveDrawingGroupId(),
        refuseBlockedFillTarget: () => refuseBlockedDrawingTarget(groups, (next) => { shown = typeof next === "function" ? next(shown) : next; }),
      };
      if (kind === "tap") await bindStudioAdvancedFillRun(host)({ x: 50, y: 50 }, frame);
      else await bindStudioLassoFillRun(host)([{ x: 10, y: 10 }, { x: 50, y: 10 }, { x: 50, y: 50 }], frame);
      // 멈춘 뒤에도 불러오던 계산 모듈은 끝까지 기다려야 다음 파일의 시험에 걸리지 않는다.
      await vi.dynamicImportSettled();
      return { shown, started: setAdvancedFillBusy.mock.calls.length > 0 };
    };
    for (const kind of ["tap", "lasso"] as const) {
      expect(await fill([{ ...line, hidden: true }], kind)).toEqual({ started: false, shown: expect.stringContaining("«선화» 레이어가 숨겨져 있어서") });
      expect(await fill([{ ...line, locked: true }], kind)).toEqual({ started: false, shown: "잠긴 레이어예요. 자물쇠를 풀면 그릴 수 있어요." });
      expect(await fill([line], kind)).toEqual({ started: true, shown: null });
    }
  });

  it("칠한 뒤에 다른 레이어를 골라도, 넣을 때는 칠한 레이어가 잠겼는지 본다", () => {
    setStudioActiveDrawingGroupId("paint");
    const ask = (groups: readonly LayerGroup[], layerId?: string | null) => {
      let shown: string | null = null;
      const refused = refuseBlockedDrawingTarget(groups, (next) => { shown = typeof next === "function" ? next(shown) : next; }, layerId);
      return { refused, shown };
    };
    const lockedLine = [{ ...line, locked: true }, paint];
    expect(ask(lockedLine, "line")).toEqual({ refused: true, shown: "잠긴 레이어예요. 자물쇠를 풀면 그릴 수 있어요." });
    expect(ask(lockedLine).refused).toBe(false);
    expect(ask([line, { ...paint, locked: true }], "line").refused).toBe(false);
    // 레이어 밖에 칠했거나 그 레이어가 지워졌으면 막지 않는다.
    expect(ask([line, { ...paint, locked: true }], null).refused).toBe(false);
    expect(ask([{ ...paint, locked: true }], "line").refused).toBe(false);
  });

  it("선택 도구로 빈 곳을 눌러 선택을 풀어도 그리기 대상은 그대로다", () => {
    setStudioActiveDrawingGroupId("line");
    const entered = { current: "line" as string | null };
    const setSelectedId = vi.fn();
    drawStroke([line, paint], { tool: "select", recentColors: [], selected: { id: "a", type: "draw" }, activeGroupIdRef: entered, setSelectedId });
    expect(setSelectedId).toHaveBeenCalledWith(null);
    expect(entered.current).toBeNull();
    expect(getStudioActiveDrawingGroupId()).toBe("line");
  });

  it("고른 그림을 그룹으로 묶거나 다른 그룹을 풀어도 그리기 대상은 그대로다", () => {
    setStudioActiveDrawingGroupId("ink");
    const loose = { id: "loose", type: "draw", points: [0, 0, 9, 9], stroke: "#111111", strokeWidth: 3 } as unknown as El;
    const operations = createStudioLayerOperations(layerOperationsContext({ elements: [loose], elementById: new Map([[loose.id, loose]]), activeGroupIdRef: { current: "ink-2" } }));
    operations.handleLayerNavigatorAction({ type: "create-group", seedIds: ["loose"] });
    expect(getStudioActiveDrawingGroupId()).toBe("ink");
    operations.handleLayerNavigatorAction({ type: "ungroup", groupId: "ink-2" });
    expect(getStudioActiveDrawingGroupId()).toBe("ink");
  });

  it("캔버스에서 마지막 획을 지워도 그리던 레이어는 남고, 패널에서 지우면 레이어도 사라진다", () => {
    setStudioActiveDrawingGroupId("ink");
    const strokes = ["ink", "ink-2"].map((groupId) => ({ id: `stroke-${groupId}`, type: "draw", groupId, points: [0, 0, 9, 9], stroke: "#111111", strokeWidth: 3 }) as unknown as El);
    const removed = (remove: (operations: ReturnType<typeof createStudioLayerOperations>) => void) => {
      const context = layerOperationsContext({ elements: strokes, elementById: new Map(strokes.map((stroke) => [stroke.id, stroke])) });
      remove(createStudioLayerOperations(context));
      const patch = vi.mocked(context.commit).mock.calls[0]?.[1] as { groups?: readonly LayerGroup[] } | undefined;
      return context.groups.map(({ id }) => id).filter((id) => patch?.groups && !patch.groups.some((group) => group.id === id));
    };
    expect(removed((operations) => operations.deleteLayerElements(["stroke-ink"]))).toEqual([]);
    // 그리던 레이어가 아니면 지금처럼 빈 그룹을 치운다.
    expect(removed((operations) => operations.deleteLayerElements(["stroke-ink-2"]))).toEqual(["ink-2"]);
    expect(removed((operations) => operations.handleLayerNavigatorAction({ type: "delete-items", ids: ["stroke-ink"] }))).toEqual(["ink"]);
  });
});
