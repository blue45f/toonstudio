import { describe, expect, it } from "vitest";

import { STUDIO_CRDT_SCENE_ELEMENT_KEYS_BY_TYPE } from "../live/studio-crdt-scene-schema";
import { planStudioSelectionFlip } from "../workspace/autolayout-selection-ux";
import { elBounds } from "../workspace/element-geometry";
import { planStudioSelectionQuarterTurn, planStudioSelectionShear } from "./studio-selection-turn";

import type { DrawEl, El, FrameEl, ImageEl } from "../studio-element-model";

const stroke: DrawEl = { id: "stroke", type: "draw", points: [0, 0, 10, 0], stroke: "#111111", strokeWidth: 2, brush: "pen" };
const image: ImageEl = { id: "image", type: "image", x: 20, y: 0, width: 10, height: 10, rotation: 0, src: "" };
const text = { id: "text", type: "text", text: "가나다", x: 100, y: 200, width: 120, fontSize: 40, fill: "#111111", rotation: 0 } satisfies El;
const sticker = { id: "sticker", type: "sticker", text: "쾅", x: 50, y: 60, fontSize: 80, rotation: 0 } satisfies El;
const bubble = { id: "bubble", type: "bubble", variant: "speech", text: "안녕", x: 10, y: 20, width: 200, height: 100, fill: "#ffffff", textFill: "#111111", rotation: 0 } satisfies El;
const focus = { id: "focus", type: "focusLines", x: 0, y: 0, width: 300, height: 200, lineCount: 40, innerRadius: 20, outerRadius: 90, stroke: "#111111", strokeWidth: 2, noise: 0, rotation: 0 } satisfies El;
const speed = { id: "speed", type: "speedLines", x: 0, y: 0, width: 300, height: 200, lineCount: 40, direction: "horizontal", stroke: "#111111", strokeWidth: 2, noise: 0, rotation: 0 } satisfies El;
const cut: FrameEl = { id: "cut", type: "frame", x: 24, y: 24, width: 672, height: 360 };

const turned = (elements: El[], ids = elements.map(({ id }) => id)): El[] => {
  const plan = planStudioSelectionQuarterTurn(elements, ids);
  if (plan.kind === "refused") throw new Error(plan.reason);
  return plan.next;
};
/** 놓은 요소의 가운데가 원고에서 있는 자리. */
const middle = (element: El) => {
  const { x, y, w, h } = elBounds(element);
  const { rotation = 0, skewX = 0 } = element as { rotation?: number; skewX?: number };
  const radians = (rotation * Math.PI) / 180, localX = w / 2 + Math.tan((skewX * Math.PI) / 180) * (h / 2), localY = h / 2;
  return [x + localX * Math.cos(radians) - localY * Math.sin(radians), y + localX * Math.sin(radians) + localY * Math.cos(radians)];
};
const near = (actual: readonly number[], wanted: readonly number[]) => { actual.forEach((value, index) => { expect(value).toBeCloseTo(wanted[index]!, 6); }); };

describe("선택을 90° 돌리기", () => {
  it("선도 그림도 시계 방향으로 돌아 배치가 그대로다", () => {
    const left = { ...image, id: "left", x: 0 }, right = { ...image, id: "right", x: 90 };
    const [a, b] = turned([left, right]) as ImageEl[];
    // 왼쪽 그림은 위로, 오른쪽 그림은 아래로 간다.
    near(middle(a!), [50, -40]);
    near(middle(b!), [50, 50]);
    expect([a!.rotation, b!.rotation]).toEqual([90, 90]);
    const [line, dot, idle] = turned([{ ...stroke, points: [0, 5, 100, 5] }, { ...image, x: 90 }, { ...image, id: "idle", x: 300 }], ["stroke", "image"]);
    const { points } = line as DrawEl;
    // 그림이 있던 오른쪽 끝이 선에서도 아래쪽 끝이 된다.
    expect(points[3]! - points[1]!).toBeCloseTo(100, 6);
    expect(Math.abs(middle(dot!)[1]! - points[3]!)).toBeLessThan(10);
    expect(idle).toEqual({ ...image, id: "idle", x: 300 });
  });

  it.each([["그림", { ...image, width: 100, height: 50 }], ["돌아가 있던 그림", { ...image, width: 100, height: 50, rotation: 30 }], ["글자", text], ["기울인 글자", { ...text, skewX: 20 }], ["효과음", sticker], ["말풍선", bubble], ["집중선", focus]] as [string, El][])(
    "%s은 제자리에서 돌고, 네 번 돌리면 처음으로 온다", (_name, element) => {
      let next = element;
      for (let count = 1; count <= 4; count += 1) {
        [next] = turned([next]) as [El];
        near(middle(next), middle(element));
      }
      near([(next as ImageEl).x, (next as ImageEl).y, (next as ImageEl).rotation], [(element as ImageEl).x, (element as ImageEl).y, (element as ImageEl).rotation]);
    },
  );

  it("컷은 폭과 높이를 바꾸고 꼭짓점도 돌린다", () => {
    const slanted: FrameEl = { ...cut, points: [100, 0, 672, 0, 572, 360, 0, 360], editableFrame: { version: 1, vertices: [{ x: 100, y: 0, cornerRadius: 4 }, { x: 672, y: 0, cornerRadius: 0 }, { x: 0, y: 360, cornerRadius: 0 }] } };
    const [next] = turned([slanted]) as [FrameEl];
    expect([next.x, next.y, next.width, next.height]).toEqual([180, -132, 360, 672]);
    // 왼쪽 위에서 100 떨어진 꼭짓점은 오른쪽 위에서 100 아래로 간다.
    expect(next.points).toEqual([360, 100, 360, 672, 0, 572, 0, 0]);
    expect(next.editableFrame?.vertices[0]).toEqual({ x: 360, y: 100, cornerRadius: 4 });
  });

  it("저장할 수 없는 속성을 만들지 않는다", () => {
    for (const element of [text, sticker, bubble, focus, speed, cut] as El[]) {
      const allowed = STUDIO_CRDT_SCENE_ELEMENT_KEYS_BY_TYPE[element.type as "text"];
      expect(Object.keys(turned([element])[0]!).filter((key) => key !== "id" && key !== "type" && !allowed.has(key)), element.type).toEqual([]);
    }
  });

  it("네모는 돌리고, 돌려도 똑바로 그려지는 도형은 까닭을 말한다", () => {
    const box: DrawEl = { ...stroke, kind: "rect", points: [0, 0, 100, 40] };
    const [next] = turned([box]) as [DrawEl];
    near([elBounds(next).x, elBounds(next).y, elBounds(next).w, elBounds(next).h], [30, -30, 40, 100]);
    expect(planStudioSelectionQuarterTurn([{ ...box, kind: "triangle" }, image], ["stroke", "image"])).toMatchObject({ kind: "refused", reason: expect.stringContaining("돌릴 수 없어요") });
  });
});

describe("사선 컷 뒤집기", () => {
  it("꼭짓점을 뒤집고, 두 번 뒤집으면 처음으로 온다", () => {
    const slanted: FrameEl = { ...cut, points: [100, 0, 672, 0, 572, 360, 0, 360] };
    const [across] = planStudioSelectionFlip([slanted], ["cut"], "horizontal") as [FrameEl];
    expect(across).toEqual({ ...slanted, points: [572, 0, 0, 0, 100, 360, 672, 360] });
    expect(planStudioSelectionFlip([across], ["cut"], "horizontal")).toEqual([slanted]);
    expect((planStudioSelectionFlip([slanted], ["cut"], "vertical")![0] as FrameEl).points).toEqual([100, 360, 672, 360, 572, 0, 0, 0]);
    expect(planStudioSelectionFlip([cut], ["cut"], "horizontal")![0]).toBe(cut);
  });
});

describe("선택을 가로로 기울이기", () => {
  const slanted = (element: El) => {
    const plan = planStudioSelectionShear([element], [element.id]);
    if (plan.kind === "refused") throw new Error(plan.reason);
    return plan.next[0]!;
  };

  it("세로로 그은 선은 가운데를 두고 옆으로 기운다", () => {
    const { points } = slanted({ ...stroke, points: [0, 0, 0, 10] }) as DrawEl;
    const shift = Math.tan((15 * Math.PI) / 180) * 5;
    near(points, [-shift, 0, shift, 10]);
  });

  it("글자, 효과음, 그림은 제자리에서 기운다", () => {
    for (const element of [text, sticker, { ...image, width: 80, height: 120, rotation: 30 }] as El[]) {
      const next = slanted(element);
      expect((next as ImageEl).skewX, element.type).toBe(15);
      near(middle(next), middle(element));
    }
    expect(planStudioSelectionShear([{ ...text, skewX: 60 }], ["text"])).toMatchObject({ kind: "refused", why: "limit" });
  });

  it("기울기를 저장할 수 없는 요소는 오류 대신 무엇이 되는지 말한다", () => {
    for (const element of [bubble, cut, focus, speed, { ...stroke, kind: "rect" }] as El[]) {
      expect(planStudioSelectionShear([text, element], ["text", element.id]), element.type).toMatchObject({ kind: "refused", why: "kind", reason: expect.stringContaining("기울일 수 있어요") });
    }
  });
});
