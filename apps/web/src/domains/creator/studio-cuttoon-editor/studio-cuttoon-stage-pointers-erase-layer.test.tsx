// @vitest-environment jsdom

/** 지우개로 그은 획이 고른 레이어만 지우도록 저장되는지, 실제 포인터 경로로 본다. */
import { cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { setStudioPenErases, useStudioPenErases } from "../brush/studio-pen-erase-store";
import { createLayerGroup, type LayerGroup } from "../layer/layers";
import { setStudioActiveDrawingGroupId } from "../layer/studio-active-layer-target-store";
import { resetStudioReliabilityStatus } from "../studio-reliability-status-store";
import { resetStudioStrokeFocusActivityForTests } from "../studio-stroke-focus-activity";
import { disposeStudioSafeModeRuntime } from "../workspace/safe-mode-runtime";
import { resetStudioDrawingStabilityTelemetryForTests } from "./studio-cuttoon-drawing-stability-telemetry";
import { createLiveStageStabilityHarness, createTestStagePointerEvent } from "./studio-cuttoon-stage-pointers-stability-fixture";
import { commitStudioDeferredStrokeBatch } from "./studio-deferred-stroke-commit";

import type { El } from "../studio-element-model";

import { useI18n } from "@/shared/lib/i18n";

type Host = Readonly<Record<string, unknown>>;
type Commit = (elements: El[], patch?: { groups?: LayerGroup[] }, pageId?: string) => boolean;

let open: ReturnType<typeof createLiveStageStabilityHarness> | null = null;
beforeEach(() => {
  let now = 5000;
  vi.spyOn(performance, "now").mockImplementation(() => (now += 9));
  useI18n.setState({ lang: "ko" });
});
afterEach(() => {
  cleanup();
  open?.transport.dispose();
  open = null;
  setStudioActiveDrawingGroupId(null);
  setStudioPenErases(false);
  disposeStudioSafeModeRuntime();
  resetStudioReliabilityStatus();
  resetStudioStrokeFocusActivityForTests();
  resetStudioDrawingStabilityTelemetryForTests();
  vi.restoreAllMocks();
});

const drawn = (id: string, groupId: string): El =>
  ({ id, type: "draw", kind: "freehand", mode: "pen", brush: "pen", points: [0, 0, 9, 9], stroke: "#111111", strokeWidth: 4, groupId }) as unknown as El;

/** 레이어 하나를 고르고 획 하나를 긋는다. 저장할 때의 인자와 그때 뜬 안내를 돌려준다. */
function drawOn(layer: LayerGroup, elements: El[], host: Host = {}, contact: { button?: number; buttons: number } = { buttons: 1 }) {
  setStudioActiveDrawingGroupId(layer.id);
  const groups = [createLayerGroup("color", "채색"), layer];
  const page = { id: "page-1", canvasH: 800, elements, groups };
  const commit = vi.fn<Commit>(() => true);
  const waiting: El[] = [];
  const h = createLiveStageStabilityHarness({
    host: {
      masterEditMode: false, elements, groups, activePage: page, pagesHistoryRef: { current: [[page]] }, pagesHiRef: { current: 0 }, commit,
      queueDeferredStrokeCommit: vi.fn((stroke: El) => { waiting.push(stroke); }), ...host,
    },
  });
  open = h;
  const send = (type: string, index: number) => createTestStagePointerEvent(type, {
    pointerId: 7, pointerType: "pen", clientX: 100 + index * 6, clientY: 120, timeStamp: 1000 + 8 * index,
    pressure: type === "pointerup" ? 0 : 0.6, ...(type === "pointerup" ? {} : contact),
  });
  const down = send("pointerdown", 0);
  h.stage.setPointersPositions(down);
  h.pointers.onStageDown(h.stageEvent(down));
  for (let index = 1; index < 12; index += 1) h.windowTarget.dispatchEvent(send("pointermove", index));
  h.windowTarget.dispatchEvent(send("pointerup", 12));
  // 지우개는 잠시 모아 두었다가 확정하기도 한다. 그때는 모은 것을 확정하는 길로 저장한다.
  if (waiting.length > 0) {
    commitStudioDeferredStrokeBatch({
      baseElements: elements, baseGroups: groups, commit, document: null, reportError: vi.fn(),
      batch: { pageId: page.id, strokes: waiting as never, retryCount: 0 } as never,
    });
  }
  const [saved, patch] = commit.mock.calls.at(-1) ?? [];
  return {
    commits: commit.mock.calls.length, saved, patch,
    notices: vi.mocked(h.host.announceDrawingShortcut as (message: string) => void).mock.calls.map(([message]) => message),
  };
}

describe("고른 레이어만 지우는 지우개", () => {
  const color = drawn("채색", "color");
  const eraser: Host = { drawMode: "eraser", announceDrawingShortcut: vi.fn() };
  beforeEach(() => vi.mocked(eraser.announceDrawingShortcut as () => void).mockClear());

  it("첫 지우개 획과 레이어 설정을 한 번에 저장해서, 되돌리기도 한 번이다", () => {
    const line = createLayerGroup("line", "선화");
    const { commits, saved, patch, notices } = drawOn(line, [color, drawn("선화", "line")], eraser);
    expect(commits).toBe(1);
    expect(saved?.at(-1)).toMatchObject({ mode: "eraser", groupId: "line" });
    expect(patch?.groups?.map(({ compositePath }) => compositePath)).toEqual([undefined, [{ id: "erase:line" }]]);
    expect(notices).toEqual([]);
  });

  it("펜으로 그은 획은 레이어 설정을 바꾸지 않는다", () => {
    const { commits, patch } = drawOn(createLayerGroup("line", "선화"), [color, drawn("선화", "line")], { announceDrawingShortcut: vi.fn() });
    expect(commits).toBe(1);
    expect(patch).toBeUndefined();
  });

  it("그림이 없는 레이어를 지우면 다른 레이어를 고르라고 알린다", () => {
    const { notices } = drawOn(createLayerGroup("no-art", "빈 레이어"), [color], eraser);
    expect(notices).toEqual(["«빈 레이어» 레이어에는 지울 그림이 없어요. 지울 그림이 있는 레이어를 고르세요."]);
  });

  it("펜의 뒤쪽으로 지우기 시작하면 화면에 알리고, 펜 끝으로 그을 때는 알리지 않는다", () => {
    const penErases = () => renderHook(() => useStudioPenErases()).result.current;
    const line = createLayerGroup("line", "선화");
    const elements = [color, drawn("선화", "line")];
    drawOn(line, elements, { announceDrawingShortcut: vi.fn() });
    expect(penErases()).toBe(false);
    open?.transport.dispose();
    const { saved, patch } = drawOn(line, elements, { announceDrawingShortcut: vi.fn() }, { button: 5, buttons: 32 });
    expect(saved?.at(-1)).toMatchObject({ mode: "eraser", groupId: "line" });
    expect(patch?.groups?.[1]?.compositePath).toEqual([{ id: "erase:line" }]);
    expect(penErases()).toBe(true);
  });
});
