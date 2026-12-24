/** 고급 자의 안내선과 손잡이를 실제 Konva 노드로 본다. */
import { afterEach, describe, expect, it, vi } from "vitest";

import { createStudioKonvaPixels } from "../__fixtures__/studio-konva-pixels.test-support";
import {
  createStudioAdvancedRulerOfType,
  normalizeStudioAdvancedRulerDocument,
  type StudioAdvancedRuler,
  type StudioAuthoredConcentricRuler,
} from "./advanced-ruler-document";
import { StudioAdvancedRulerOverlay } from "./StudioAdvancedRulerOverlay";

import type { Node as KonvaNode } from "konva/lib/Node";

const CANVAS = { width: 400, height: 300 };
const RULER: StudioAuthoredConcentricRuler = {
  id: "ring", name: "접시", type: "concentric", enabled: true, visible: true, scope: { kind: "page", groupId: null },
  centerX: 200, centerY: 150, guideSpacing: 100,
};
const ELLIPSE: StudioAuthoredConcentricRuler = { ...RULER, ellipse: { ratio: 0.5, angleDeg: 30 } };

const stages: { destroy: () => void }[] = [];
afterEach(() => { for (const stage of stages.splice(0)) stage.destroy(); });

/** 자 하나를 골라 스냅까지 켠 화면. 끌면 편집기처럼 미리보기를 문서에 얹어 다시 그린다. */
function openOverlay(ruler: StudioAdvancedRuler, { scale = 1, selected = true, disabled = false } = {}) {
  const pixels = createStudioKonvaPixels(CANVAS.width, CANVAS.height);
  stages.push(pixels.stage);
  const pressed = vi.fn();
  pixels.stage.on("pointerdown", pressed);
  const committed: Partial<StudioAdvancedRuler>[] = [];
  let shown = ruler;
  const show = (patch: Partial<StudioAdvancedRuler>): void => {
    const merged = { ...shown, ...patch } as StudioAdvancedRuler;
    const document = normalizeStudioAdvancedRulerDocument({ version: 1, rulers: [merged], activeSnapRulerId: merged.id, selectedRulerId: selected ? merged.id : null });
    shown = document.rulers[0]!;
    pixels.render(
      <StudioAdvancedRulerOverlay document={document} canvas={CANVAS} effScale={scale} disabled={disabled}
        onPreviewRuler={(_id, next) => show(next)} onCommitRuler={(_id, next) => { committed.push(next); show(next); }} onCancelPreview={vi.fn()} />,
    );
  };
  show({});
  const handle = (kind: string): KonvaNode | undefined => pixels.layer.findOne(`.advanced-ruler-${kind}-handle`);
  const drag = (kind: string, to: readonly (readonly [number, number])[]): KonvaNode => {
    const node = handle(kind)!;
    for (const [x, y] of to) {
      node.position({ x, y });
      node.fire("dragmove", {}, true);
      // 손잡이가 끄는 도중에 새로 만들어지면 끌기가 끊긴다.
      expect(handle(kind)).toBe(node);
    }
    node.fire("dragend", {}, true);
    return node;
  };
  return { ...pixels, pressed, committed, handle, drag, read: () => shown };
}
const handlesOf = ({ layer }: ReturnType<typeof openOverlay>): string[] => layer.find("Circle").map((node) => node.name()).sort();
/** 그 자리 둘레 3px 안에 안내선이 있는지. */
const isDrawn = ({ pixel }: ReturnType<typeof openOverlay>, x: number, y: number): boolean =>
  [-1, 0, 1].some((dx) => [-1, 0, 1].some((dy) => pixel(Math.round(x) + dx, Math.round(y) + dy)[3] > 0));

describe("안내선", () => {
  it("원은 가이드 간격마다 원을 긋는다", () => {
    const screen = openOverlay(RULER, { selected: false });
    for (const [x, y] of [[300, 150], [100, 150], [200, 50], [200, 250]] as const) expect(isDrawn(screen, x, y)).toBe(true);
    expect(isDrawn(screen, 250, 150)).toBe(false);
  });

  it("타원은 비율만큼 납작하고, 긴 축이 시계 방향으로 돈다", () => {
    const screen = openOverlay(ELLIPSE, { selected: false });
    const [cos, sin] = [Math.cos(Math.PI / 6), Math.sin(Math.PI / 6)];
    for (const side of [1, -1]) {
      expect(isDrawn(screen, 200 + side * 100 * cos, 150 + side * 100 * sin)).toBe(true);
      expect(isDrawn(screen, 200 - side * 50 * sin, 150 + side * 50 * cos)).toBe(true);
    }
    // 반대로 돌리면 긴 축의 끝이 여기다.
    expect(isDrawn(screen, 200 + 100 * cos, 150 - 100 * sin)).toBe(false);
  });

  it("중심이 페이지에서 멀어도 원과 타원이 페이지에 보인다", () => {
    for (const ruler of [{ ...RULER, centerX: -3_000 }, { ...ELLIPSE, centerX: 200, centerY: 4_000 }]) {
      const screen = openOverlay(ruler, { selected: false });
      expect(Array.from({ length: 40 }, (_value, index) => index * 10).some((x) => isDrawn(screen, x, 150))).toBe(true);
      expect(screen.layer.find("Line").length).toBeGreaterThan(1);
    }
  });

  it("평행선은 자의 원점에서 멀리 떨어진 곳에도 있다", () => {
    const parallel = createStudioAdvancedRulerOfType("parallel", { id: "p", name: "비", canvasWidth: 400, canvasHeight: 300 });
    const screen = openOverlay({ ...parallel, originX: 200, originY: -9_600 } as StudioAdvancedRuler, { selected: false });
    for (const y of [0, 96, 192, 288]) expect(isDrawn(screen, 390, Math.max(1, y))).toBe(true);
  });
});

describe("손잡이", () => {
  it("원에는 중심만, 타원에는 긴 축과 짧은 축의 손잡이가 더 있다. 고르지 않은 자에는 없다", () => {
    expect(handlesOf(openOverlay(RULER))).toEqual(["advanced-ruler-center-handle"]);
    expect(handlesOf(openOverlay(ELLIPSE))).toEqual(["advanced-ruler-angle-handle", "advanced-ruler-center-handle", "advanced-ruler-ratio-handle"]);
    expect(handlesOf(openOverlay(ELLIPSE, { selected: false }))).toEqual([]);
  });

  it("중심을 끌면 모양은 그대로 두고 자리를 옮긴다", () => {
    const screen = openOverlay(ELLIPSE);
    screen.drag("center", [[220, 160], [250, 180]]);
    expect(screen.committed).toEqual([{ centerX: 250, centerY: 180 }]);
    expect(screen.read()).toEqual({ ...ELLIPSE, centerX: 250, centerY: 180 });
  });

  it("긴 축의 손잡이는 각도만 바꾸고, 놓으면 제 거리로 돌아온다", () => {
    const screen = openOverlay(ELLIPSE, { scale: 2 });
    const node = screen.drag("angle", [[260, 160], [200, 280]]);
    expect(screen.read()).toEqual({ ...ELLIPSE, ellipse: { ratio: 0.5, angleDeg: 90 } });
    expect(screen.committed).toHaveLength(1);
    expect(node.x()).toBeCloseTo(200, 6);
    expect(node.y()).toBeCloseTo(150 + 48, 6);
    // 거의 둥근 타원도 돌리기만 해서는 원이 되지 않는다.
    const round = openOverlay({ ...RULER, ellipse: { ratio: 0.998, angleDeg: 0 } });
    round.drag("angle", [[200, 250]]);
    expect(round.read()).toMatchObject({ ellipse: { ratio: 0.998, angleDeg: 90 } });
  });

  it("짧은 축의 손잡이는 비율만 바꾸고, 축에서 벗어나게 끌어도 축 위로 돌아온다", () => {
    const upright = { ...RULER, ellipse: { ratio: 0.5, angleDeg: 0 } };
    const screen = openOverlay(upright);
    const node = screen.drag("ratio", [[200, 190], [330, 168 + 24]]);
    expect(screen.read()).toEqual({ ...upright, ellipse: { ratio: 0.25, angleDeg: 0 } });
    expect(node.position()).toEqual({ x: 200, y: 192 });
  });

  it("끝까지 끌면 놓는 순간 원이 되고, 그 전까지는 손잡이가 사라지지 않는다", () => {
    const screen = openOverlay({ ...RULER, ellipse: { ratio: 0.5, angleDeg: 0 } });
    screen.drag("ratio", [[200, 240], [200, 290], [200, 299]]);
    expect(screen.committed).toEqual([{ ellipse: undefined }]);
    expect(screen.read()).toEqual(RULER);
    expect(screen.read()).not.toHaveProperty("ellipse");
    expect(handlesOf(screen)).toEqual(["advanced-ruler-center-handle"]);
  });

  it("손잡이를 누른 접촉은 화면으로 넘기지 않아 획이 시작되지 않는다", () => {
    for (const ruler of [ELLIPSE, ...(["curve", "fisheye", "parallel", "radial"] as const).map((type) => createStudioAdvancedRulerOfType(type, { id: type, name: type, canvasWidth: 400, canvasHeight: 300 }))]) {
      const screen = openOverlay(ruler);
      const handles = screen.layer.find("Circle").filter((node) => node.name() !== "");
      expect(handles.length).toBeGreaterThan(0);
      for (const node of handles) node.fire("pointerdown", {}, true);
      expect(screen.pressed, ruler.type).not.toHaveBeenCalled();
    }
  });

  it("고칠 수 없을 때는 끌리지 않고 누름도 가로채지 않는다", () => {
    const screen = openOverlay(ELLIPSE, { disabled: true });
    for (const kind of ["angle", "center", "ratio"]) {
      expect(screen.handle(kind)!.draggable()).toBe(false);
      screen.handle(kind)!.fire("pointerdown", {}, true);
    }
    expect(screen.pressed).toHaveBeenCalledTimes(3);
  });
});
