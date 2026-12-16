import { describe, expect, it } from "vitest";

import { readStudioCuttoonEditorHostSource } from "../studio-cuttoon-editor/read-studio-cuttoon-editor-source";
import type { El } from "../studio-element-model";

import {
  BUBBLE_SCENE_PLACEMENT_REQUEST_ID,
  bubbleScenePlacementCenter,
  buildBubbleScenePlacementRequest,
  buildBubbleScenePlacementScene,
} from "./studio-bubble-scene-placement-input";
import { studioBubbleSpawnSize } from "./studio-bubble-spawn-size";
import { suggestScenePlacements, type ScenePlacementRect } from "./studio-scene-placement-suggestion";

const FRAME = { x: 100, y: 200, width: 600, height: 400 };

const el = (value: Record<string, unknown>) => value as unknown as El;
const bubble = (id: string, x: number, y: number, extra: Record<string, unknown> = {}) =>
  el({ id, type: "bubble", variant: "speech", text: "", x, y, width: 200, height: 100, fill: "#fff", textFill: "#111", rotation: 0, ...extra });
const image = (id: string, x: number, y: number, width: number, height: number, extra: Record<string, unknown> = {}) =>
  el({ id, type: "image", src: "data:image/png;base64,", x, y, width, height, rotation: 0, ...extra });

function overlapArea(a: ScenePlacementRect, b: ScenePlacementRect): number {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

describe("말풍선 자리 추천 입력", () => {
  it("인물 위치는 지어내지 않고, 컷과 겹치는 말풍선·글자·스티커·작은 그림만 차지한 자리로 넘긴다", () => {
    const scene = buildBubbleScenePlacementScene(FRAME, [
      bubble("inside", 120, 220),
      bubble("outside", 900, 220),
      bubble("hidden", 300, 300, { hidden: true }),
      el({ id: "sfx", type: "text", text: "쾅\n쾅쾅", x: 150, y: 450, width: 120, fontSize: 20, fill: "#000", rotation: 0 }),
      el({ id: "sticker", type: "sticker", text: "💥", x: 600, y: 500, fontSize: 64, rotation: 0 }),
      image("prop", 400, 250, 100, 150),
      image("background", 100, 200, 600, 400),
      image("adjustment", 150, 250, 50, 50, { adjustmentLayer: { kind: "curves" } }),
      el({ id: "frame", type: "frame", x: 100, y: 200, width: 600, height: 400 }),
    ]);

    expect(scene.panel).toEqual({ x: 100, y: 200, w: 600, h: 400 });
    expect(scene.figures).toEqual([]);
    expect(scene.occupied).toEqual([
      { x: 120, y: 220, w: 200, h: 100 },
      { x: 150, y: 450, w: 120, h: 48 },
      { x: 600, y: 500, w: 64, h: 64 },
      { x: 400, y: 250, w: 100, h: 150 },
    ]);
  });

  it("세로 글자는 줄 수만큼 넓고 가장 긴 줄만큼 높다", () => {
    const scene = buildBubbleScenePlacementScene(FRAME, [
      el({ id: "v", type: "text", text: "가나다\n라마", x: 200, y: 300, width: 10, fontSize: 30, lineHeight: 1, vertical: true, fill: "#000", rotation: 0 }),
    ]);

    expect(scene.occupied).toEqual([{ x: 200, y: 300, w: 60, h: 90 }]);
  });

  it("요청은 넣을 말풍선 크기를 따르고, 빈 대사는 감정 검사에 넘기지 않는다", () => {
    expect(buildBubbleScenePlacementRequest(studioBubbleSpawnSize("heart"), "  두근  ")).toEqual({
      id: BUBBLE_SCENE_PLACEMENT_REQUEST_ID,
      kind: "balloon",
      width: 200,
      height: 180,
      text: "두근",
    });
    expect(buildBubbleScenePlacementRequest(studioBubbleSpawnSize("speech"), "   ")).toEqual({
      id: BUBBLE_SCENE_PLACEMENT_REQUEST_ID,
      kind: "balloon",
      width: 260,
      height: 140,
    });
  });

  it("화면 언어로 옮긴 요청 이름은 label로 붙이고, 비어 있으면 붙이지 않는다", () => {
    expect(buildBubbleScenePlacementRequest(studioBubbleSpawnSize("speech"), "", " New bubble ")).toEqual({
      id: BUBBLE_SCENE_PLACEMENT_REQUEST_ID,
      kind: "balloon",
      width: 260,
      height: 140,
      label: "New bubble",
    });
    expect(buildBubbleScenePlacementRequest(studioBubbleSpawnSize("speech"), "", "   ")).not.toHaveProperty("label");
  });

  it("패치의 왼쪽 위 좌표를 addBubble이 받는 중심 좌표로 바꾼다", () => {
    expect(bubbleScenePlacementCenter({ x: 10, y: 20 }, { width: 260, height: 140 })).toEqual({ x: 140, y: 90 });
  });

  it("1순위 자리는 컷 안에 들어가고 이미 놓인 말풍선을 피한다", () => {
    const existing = bubble("existing", 112, 212, { width: 260, height: 140 });
    const scene = buildBubbleScenePlacementScene(FRAME, [existing]);
    const size = studioBubbleSpawnSize("speech");
    const [suggestion] = suggestScenePlacements([buildBubbleScenePlacementRequest(size, "안녕")], scene);
    const best = suggestion?.candidates[0];

    expect(best).toBeDefined();
    if (!best) return;
    const rect = { x: best.x, y: best.y, w: size.width, h: size.height };
    expect(best.fitsPanel).toBe(true);
    expect(rect.x).toBeGreaterThanOrEqual(FRAME.x);
    expect(rect.y).toBeGreaterThanOrEqual(FRAME.y);
    expect(rect.x + rect.w).toBeLessThanOrEqual(FRAME.x + FRAME.width);
    expect(rect.y + rect.h).toBeLessThanOrEqual(FRAME.y + FRAME.height);
    expect(overlapArea(rect, { x: 112, y: 212, w: 260, h: 140 })).toBe(0);
  });
});

describe("새 말풍선 기본 크기", () => {
  it("종류별 크기를 한곳에서 정하고 편집기의 addBubble이 같은 값을 쓴다", () => {
    expect(studioBubbleSpawnSize("speech")).toEqual({ width: 260, height: 140 });
    expect(studioBubbleSpawnSize("shout")).toEqual({ width: 260, height: 140 });
    expect(studioBubbleSpawnSize("double")).toEqual({ width: 280, height: 180 });
    expect(studioBubbleSpawnSize("system")).toEqual({ width: 280, height: 150 });
    expect(studioBubbleSpawnSize("heart")).toEqual({ width: 200, height: 180 });

    const host = readStudioCuttoonEditorHostSource("host-relative");
    const addBubble = host.slice(host.indexOf("  function addBubble(\n"), host.indexOf("  function addSticker(emoji:"));
    expect(addBubble).toContain("const { width, height } = studioBubbleSpawnSize(variant);");
    expect(addBubble).not.toMatch(/\b(?:width|height) = \d+;/u);
  });
});
