// @vitest-environment jsdom

/** 원근자 손잡이를 실제 Konva로 끈다. 놓은 자리와 그려진 자리, 확대·이동·회전한 화면, 되돌리기를 본다. */
import { act, cleanup, render } from "@testing-library/react";
import { useLayoutEffect, useState } from "react";
import { Layer, Stage } from "react-konva/lib/ReactKonvaCore";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createDefaultStudioDrawingAssistDocument, type StudioDrawingAssistPreviewCandidate, type StudioPerspectiveAssistDocument } from "../brush/studio-drawing-assist-document";
import { deriveStudioDrawingAssistDocumentSnapshot } from "../cuttoon-edit/studio-host-canvas-element-helpers";
import { runStudioCommitDrawingAssistDocument } from "../cuttoon-edit/studio-host-content-insert-helpers";
import { runStudioPreviewDrawingAssistDocument } from "../cuttoon-edit/studio-host-pixel-stroke-helpers";
import { planStudioCanvasStageLayout } from "../studio-view-controls";
import { appendStudioPagesHistorySnapshot } from "../workspace/pending-stroke-durability";
import { createStudioDrawingAssistHandlers } from "./drawing-assist-handlers";
import { StudioPerspectiveOverlay } from "./StudioPerspectiveOverlay";
import "../render/studio-konva-runtime";

import type { PageState } from "../project/page-state";
import type { VanishingPoint } from "../studio-perspective-guide";
import type Konva from "konva";

const WIDTH = 800;
const HEIGHT = 1_200;
type Point = readonly [x: number, y: number];
type View = Partial<Parameters<typeof planStudioCanvasStageLayout>[0]>;

const vp = (id: string, x: number, y: number): VanishingPoint => ({ id, x, y });
const START: StudioPerspectiveAssistDocument = { active: true, eyeLevelY: 300, lockHorizon: false, points: [vp("a", 100, 300), vp("b", 50, 330), vp("가로", 9_000_400, 300)] };

/** 화면을 놓는 방식. 확대하고 스크롤하면 Stage는 보이는 곳만큼만 그리고 원점을 옮긴다. */
const VIEWS: readonly (readonly [name: string, view: View])[] = [
  ["그대로", {}],
  ["확대하고 스크롤함", { scale: 2.5, viewportClip: { viewportWidth: 600, viewportHeight: 500, scrollLeft: 700, scrollTop: 900 } }],
  ["줄이고 뒤집음", { scale: 0.4, canvasFlipH: true }],
  ["90도 돌림", { canvasRotation: 90 }],
  ["180도 돌림", { canvasRotation: 180 }],
  ["확대하고 뒤집어 270도 돌림", { scale: 1.6, canvasFlipH: true, canvasRotation: 270 }],
];

let stage: Konva.Stage;
let history: readonly PageState[][];
let undo: () => void;
let shown: StudioPerspectiveAssistDocument;

/** 원근자만 있는 편집기. 미리보기, 저장, 되돌리기 목록은 편집기의 실제 함수가 한다. */
function Editor({ perspective, view, disabled = false }: { readonly perspective: StudioPerspectiveAssistDocument; readonly view: View; readonly disabled?: boolean }) {
  const viewport = { canvasWidth: WIDTH, canvasHeight: HEIGHT };
  const [pages, setPages] = useState(() => {
    const drawingAssist = { ...createDefaultStudioDrawingAssistDocument(viewport), perspective };
    const page: PageState = { id: "page", elements: [], bg: "#fff", bgGrad: null, canvasW: WIDTH, canvasH: HEIGHT, drawingAssist };
    return { history: [[page]], historyIndex: 0 };
  });
  const [preview, setPreview] = useState<StudioDrawingAssistPreviewCandidate | null>(null);
  // 편집이 잠기면 편집기는 미리보기를 버린다.
  if (disabled && preview !== null) setPreview(null);
  const snapshot = deriveStudioDrawingAssistDocumentSnapshot({
    history: pages.history, historyIndex: pages.historyIndex, fallbackPages: [], currentPageId: "page", showIsometricOnDraw: false, preview,
  });
  if (snapshot === null) throw new Error("페이지가 없다");
  const handlers = createStudioDrawingAssistHandlers({
    canvasW: WIDTH, canvasH: HEIGHT, clearDrawingAssistPreview: () => setPreview(null),
    previewStudioDrawingAssistDocument: (update) => runStudioPreviewDrawingAssistDocument({ update, blocked: false, current: snapshot, setPreview }),
    commitStudioDrawingAssistDocument: (update) => runStudioCommitDrawingAssistDocument({
      update, masterEditMode: false, currentStudioDrawingAssistDocument: () => snapshot, setDrawingAssistPreview: setPreview,
      commitPages: (next) => { setPages(appendStudioPagesHistorySnapshot(pages.history, pages.historyIndex, next)); return true; },
    }),
  });
  const { points, eyeLevelY, lockHorizon } = snapshot.document.perspective;
  useLayoutEffect(() => {
    shown = snapshot.document.perspective;
    history = pages.history;
    undo = () => setPages({ ...pages, historyIndex: pages.historyIndex - 1 });
  });
  const { width, height, x, y, scaleX, scaleY, rotation } = planStudioCanvasStageLayout({
    documentWidth: WIDTH, documentHeight: HEIGHT, scale: 1, canvasFlipH: false, canvasRotation: 0, captureDocumentView: false, viewportClip: null, ...view,
  });
  return (
    <Stage ref={(node) => { if (node) stage = node; }} width={width} height={height} x={x} y={y} scaleX={scaleX} scaleY={scaleY} rotation={rotation}>
      <Layer>
        <StudioPerspectiveOverlay
          points={points} canvasWidth={WIDTH} canvasHeight={HEIGHT} effScale={view.scale ?? 1} eyeLevelY={eyeLevelY} lockHorizon={lockHorizon} disabled={disabled}
          onPreviewPoint={handlers.previewVanishingPointById} onCommitPoint={handlers.moveVanishingPointById} onCancelPoint={handlers.cancelStudioDrawingAssistPreview}
          onPreviewEyeLevelY={handlers.previewPerspectiveEyeLevelY} onCommitEyeLevelY={handlers.setPerspectiveEyeLevelY} onCancelEyeLevel={handlers.cancelStudioDrawingAssistPreview}
        />
      </Layer>
    </Stage>
  );
}

/** 문서의 자리가 화면(Stage 왼쪽 위에서 잰 px)의 어디인지. */
const onScreen = ([x, y]: Point): { x: number; y: number } => stage.getAbsoluteTransform().point({ x, y });
function handle<Node extends Konva.Node>(name: string, index = 0): Node {
  const node = stage.find<Node>(`.${name}`)[index];
  if (node === undefined) throw new Error(`${name}이 없다`);
  return node;
}
/** 그려진 눈높이 선의 양 끝(문서 좌표). */
function drawnLine(): number[] {
  const line = handle<Konva.Line>("eye-level-handle");
  const toDocument = stage.getAbsoluteTransform().copy().invert();
  const [x1 = NaN, y1 = NaN, x2 = NaN, y2 = NaN] = line.points();
  return [[x1, y1], [x2, y2]].flatMap(([x = NaN, y = NaN]) => {
    const end = toDocument.point(line.getAbsoluteTransform().point({ x, y }));
    return [end.x, end.y];
  });
}
/** 화면에 그려진 손잡이의 자리(문서 좌표). */
const drawnPoint = (index: number): number[] => {
  const { x, y } = stage.getAbsoluteTransform().copy().invert().point(handle("vp-handle", index).getAbsolutePosition());
  return [x, y];
};
function expectClose(actual: readonly number[], expected: readonly number[]): void {
  expect(actual).toHaveLength(expected.length);
  actual.forEach((value, index) => expect(value).toBeCloseTo(expected[index] ?? NaN, 4));
}
const mouse = (type: string, point: Point): MouseEvent => {
  const { x, y } = onScreen(point);
  return new MouseEvent(type, { clientX: x, clientY: y, button: 0, bubbles: true });
};
/** 손잡이를 `from`에서 잡는다. 자리는 모두 문서 좌표이고, 화면 자리로 바꿔 보낸다. */
function press(node: Konva.Node, from: Point): void {
  act(() => {
    const evt = mouse("mousedown", from);
    stage.setPointersPositions(evt);
    node.fire("mousedown", { evt, pointerId: 999 }, true);
  });
}
const moveTo = (point: Point): void => act(() => { window.dispatchEvent(mouse("mousemove", point)); });
const release = (point: Point): void => act(() => { window.dispatchEvent(mouse("mouseup", point)); });

const canvasPrototype = globalThis.HTMLCanvasElement.prototype as unknown as { getContext: unknown };
const originalGetContext = canvasPrototype.getContext;
beforeEach(() => {
  // jsdom에는 2D 컨텍스트가 없다. 픽셀은 보지 않고 자리만 보므로 그리기는 아무 일도 하지 않는다.
  canvasPrototype.getContext = () => new Proxy({ canvas: null, getImageData: () => ({ data: new Uint8ClampedArray(4) }) }, {
    get: (target: Record<string, unknown>, property: string) => (property in target ? target[property] : () => undefined),
    set: () => true,
  });
});
afterEach(() => {
  cleanup();
  canvasPrototype.getContext = originalGetContext;
});

describe.each(VIEWS)("원근자 손잡이 끌기: %s", (_name, view) => {
  it("눈높이 선은 끄는 동안 포인터를 따라가고, 놓은 높이에 그려지고 저장된다", () => {
    render(<Editor perspective={START} view={view} />);
    expectClose(drawnLine(), [-WIDTH, 300, WIDTH * 2, 300]);
    press(handle("eye-level-handle"), [200, 300]);
    for (const [x, y] of [[230, 330], [260, 350]] as const) {
      moveTo([x, y]);
      // 포인터가 선 위에 있고, 선은 옆으로 밀리지 않는다.
      expectClose(drawnLine(), [-WIDTH, y, WIDTH * 2, y]);
      expect(shown.eyeLevelY).toBeCloseTo(y, 4);
    }
    release([260, 350]);
    expectClose(drawnLine(), [-WIDTH, 350, WIDTH * 2, 350]);
    expect(shown.eyeLevelY).toBeCloseTo(350, 4);
    // 눈높이에 있던 소실점만 따라온다. 지나온 높이의 소실점과 방향을 뜻하는 먼 소실점은 그대로다.
    expectClose(shown.points.flatMap(({ x, y }) => [x, y]), [100, 350, 50, 330, 9_000_400, 300]);

    // 놓은 자리에서 다시 끌어도 두 배로 벌어지지 않는다.
    press(handle("eye-level-handle"), [260, 350]);
    moveTo([260, 340]);
    release([260, 340]);
    expectClose(drawnLine(), [-WIDTH, 340, WIDTH * 2, 340]);
    expect(shown.eyeLevelY).toBeCloseTo(340, 4);
  });

  it("소실점 손잡이는 포인터를 따라가고, 눈높이를 잠그면 가로로만 따라간다", () => {
    for (const lockHorizon of [false, true]) {
      const { unmount } = render(<Editor perspective={{ ...START, lockHorizon, points: [vp("a", 100, 300)] }} view={view} />);
      press(handle("vp-handle"), [100, 300]);
      moveTo([140, 380]);
      const expected = [140, lockHorizon ? 300 : 380];
      expectClose(drawnPoint(0), expected);
      release([140, 380]);
      expectClose(drawnPoint(0), expected);
      expectClose(shown.points.flatMap(({ x, y }) => [x, y]), expected);
      unmount();
    }
  });
});

describe("눈높이 선 끌기", () => {
  it("여러 번 움직여 놓아도 되돌리기 한 번에 처음 높이로 돌아온다", () => {
    render(<Editor perspective={START} view={{}} />);
    press(handle("eye-level-handle"), [200, 300]);
    for (const y of [310, 330, 350]) moveTo([200, y]);
    release([200, 350]);
    expect(history).toHaveLength(2);
    act(undo);
    expect(shown).toEqual(START);
    expectClose(drawnLine(), [-WIDTH, 300, WIDTH * 2, 300]);
  });

  it("눈높이를 잠갔으면 소실점을 모두 데려가고, 먼 방향은 그대로 둔다", () => {
    const points = [vp("a", 100, 300), vp("b", 700, 300), vp("가로", 9_000_400, 300)];
    render(<Editor perspective={{ ...START, lockHorizon: true, points }} view={{}} />);
    press(handle("eye-level-handle"), [200, 300]);
    moveTo([200, 420]);
    release([200, 420]);
    expect(shown).toMatchObject({ eyeLevelY: 420, lockHorizon: true, points: [vp("a", 100, 420), vp("b", 700, 420), vp("가로", 9_000_400, 300)] });
  });

  it("끄는 중에 편집이 잠기면 선과 소실점을 저장된 자리에 다시 그린다", () => {
    for (const [name, from, to] of [["eye-level-handle", [200, 300], [200, 350]], ["vp-handle", [100, 300], [140, 380]]] as const) {
      const { rerender, unmount } = render(<Editor perspective={START} view={{}} />);
      press(handle(name), from);
      moveTo(to);
      rerender(<Editor perspective={START} view={{}} disabled />);
      const expectSaved = () => {
        expectClose(drawnLine(), [-WIDTH, 300, WIDTH * 2, 300]);
        expectClose(drawnPoint(0), [100, 300]);
      };
      expectSaved();
      release(to);
      rerender(<Editor perspective={START} view={{}} />);
      expectSaved();
      expect(history).toHaveLength(1);
      unmount();
    }
  });

  it("브라우저가 끌기를 거두면 저장된 높이에 다시 그리고 저장하지 않는다", () => {
    render(<Editor perspective={START} view={{}} />);
    const line = handle("eye-level-handle");
    press(line, [200, 300]);
    moveTo([200, 350]);
    act(() => { line.fire("pointercancel", { evt: new MouseEvent("pointercancel") }, true); });
    expectClose(drawnLine(), [-WIDTH, 300, WIDTH * 2, 300]);
    release([200, 350]);
    expectClose(drawnLine(), [-WIDTH, 300, WIDTH * 2, 300]);
    expect([shown, history.length]).toEqual([START, 1]);
  });
});
