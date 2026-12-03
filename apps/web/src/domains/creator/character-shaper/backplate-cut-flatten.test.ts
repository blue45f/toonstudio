import { describe, expect, it } from "vitest";

import { createStudioCutBackplateStagePort } from "../studio-cuttoon-editor/studio-cut-backplate-stage-port";
import { flattenCutBackplate } from "./backplate-cut-flatten";

/** 1024×512 PNG 의 서명 + IHDR(크기만 읽는다). */
const PNG_1024x512 = `data:image/png;base64,${btoa(String.fromCharCode(
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0, 0, 0x04, 0x00, 0, 0, 0x02, 0x00, 8, 6, 0, 0,
))}`;

interface FakeNode {
  readonly attrs: Record<string, unknown>;
  shown: boolean;
  getAttr(key: string): unknown;
  visible(value?: boolean): boolean;
}

function node(attrs: Record<string, unknown>): FakeNode {
  return {
    attrs, shown: true,
    getAttr(key) { return this.attrs[key]; },
    visible(value?: boolean) { if (value !== undefined) this.shown = value; return this.shown; },
  };
}

function fakeStage(nodes: FakeNode[], selection: Record<string, FakeNode[]>) {
  const layout = { width: 300, height: 200, x: -40, y: 10, rotation: 90, scaleX: -2, scaleY: 2 };
  const reads: Array<{ visible: Record<string, boolean>; layout: typeof layout; pixelRatio: number }> = [];
  const stage = {
    width: () => layout.width, height: () => layout.height, x: () => layout.x, y: () => layout.y,
    scaleX: () => layout.scaleX, scaleY: () => layout.scaleY,
    rotation: (angle?: number) => { if (angle !== undefined) layout.rotation = angle; return layout.rotation; },
    size: (box: { width: number; height: number }) => { layout.width = box.width; layout.height = box.height; },
    position: (point: { x: number; y: number }) => { layout.x = point.x; layout.y = point.y; },
    scale: (value: { x: number; y: number }) => { layout.scaleX = value.x; layout.scaleY = value.y; },
    draw: () => undefined,
    findOne: (selector: (candidate: FakeNode) => boolean) => nodes.find(selector) ?? null,
    find: (selector: string) => selection[selector] ?? [],
    toCanvas: ({ pixelRatio }: { pixelRatio: number }) => {
      const visible = Object.fromEntries([...nodes, ...Object.values(selection).flat()]
        .map((entry) => [String(entry.attrs.name ?? entry.attrs.studioElementId), entry.shown]));
      reads.push({ visible, layout: { ...layout }, pixelRatio });
      return { width: Math.round(layout.width * pixelRatio), height: Math.round(layout.height * pixelRatio) } as HTMLCanvasElement;
    },
  };
  return { stage, reads, layout };
}

describe("컷 백플레이트 평탄화", () => {
  it("연결 캐릭터 레이어와 선택 표시만 빼고 컷 사각형을 원래 PNG 크기로 읽은 뒤 되돌린다", () => {
    const character = node({ studioElementId: "cut-1" });
    const background = node({ studioElementId: "bg" });
    const bubble = node({ studioElementId: "bubble" });
    const transformer = node({ name: "transformer" });
    const { stage, reads, layout } = fakeStage([background, character, bubble], { Transformer: [transformer] });
    const port = createStudioCutBackplateStagePort(() => ({
      stageRef: { current: stage },
      canvasH: 1280,
      effScale: 0.5,
      poserInitialElementId: "cut-1",
      elementById: new Map([["cut-1", { type: "image", x: 100, y: 200, width: 400, height: 200, rotation: 0, src: PNG_1024x512 }]]),
    }));
    const result = flattenCutBackplate(port);
    expect(result).toMatchObject({ ok: true, width: 1024, height: 512, elementId: "cut-1", characterExcluded: true });
    expect(reads).toHaveLength(1);
    const [read] = reads;
    expect(read!.visible).toEqual({ bg: true, "cut-1": false, bubble: true, transformer: false });
    // 문서 보기: 회전·반전 없이 컷 사각형(문서 × 배율)이 스테이지 원점에 오도록 옮긴다.
    expect(read!.layout).toMatchObject({ width: 200, height: 100, rotation: 0, scaleX: 0.5, scaleY: 0.5 });
    expect(read!.layout.x).toBeCloseTo(-50, 9);
    expect(read!.layout.y).toBeCloseTo(-100, 9);
    // 출력 픽셀 = 컷 PNG 픽셀(1024 / (400 × 0.5)).
    expect(read!.pixelRatio).toBeCloseTo(1024 / 200, 9);
    // 읽은 뒤 화면 배치와 표시 상태를 되돌린다.
    expect(layout).toMatchObject({ width: 300, height: 200, x: -40, y: 10, rotation: 90, scaleX: -2, scaleY: 2 });
    expect([character.shown, transformer.shown, background.shown]).toEqual([true, true, true]);
  });

  it("원고에서 연 컷이 아니거나 회전한 컷이면 이유를 돌려준다", () => {
    const { stage } = fakeStage([], {});
    const base = { stageRef: { current: stage }, canvasH: 1280, effScale: 1 };
    expect(flattenCutBackplate(createStudioCutBackplateStagePort(() => ({ ...base, elementById: new Map() }))))
      .toMatchObject({ ok: false });
    const rotated = createStudioCutBackplateStagePort(() => ({
      ...base, poserInitialElementId: "c", elementById: new Map([["c", { type: "image", x: 0, y: 0, width: 10, height: 10, rotation: 15 }]]),
    }));
    expect(flattenCutBackplate(rotated)).toMatchObject({ ok: false, message: expect.stringContaining("회전") });
    const noStage = createStudioCutBackplateStagePort(() => ({
      ...base, stageRef: { current: null }, poserInitialElementId: "c", elementById: new Map([["c", { type: "image", x: 0, y: 0, width: 10, height: 10 }]]),
    }));
    expect(flattenCutBackplate(noStage)).toMatchObject({ ok: false });
  });

  it("읽기가 실패해도 숨긴 노드를 다시 보이게 한다", () => {
    const character = node({ studioElementId: "cut-1" });
    const { stage } = fakeStage([character], {});
    const broken = { ...stage, toCanvas: () => { throw new Error("canvas lost"); } };
    const port = createStudioCutBackplateStagePort(() => ({
      stageRef: { current: broken }, canvasH: 800, effScale: 1, poserInitialElementId: "cut-1",
      elementById: new Map([["cut-1", { type: "image", x: 0, y: 0, width: 100, height: 50 }]]),
    }));
    expect(flattenCutBackplate(port)).toMatchObject({ ok: false, message: expect.stringContaining("canvas lost") });
    expect(character.shown).toBe(true);
  });
});
