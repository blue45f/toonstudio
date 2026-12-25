import { describe, expect, it } from "vitest";

import { studioBubbleBody, studioBubblePartBox, type StudioBubbleBodySource } from "./studio-bubble-body";
import { STUDIO_BUBBLE_SHADOW } from "./studio-bubble-shadow";

import type { BubbleEl } from "../studio-element-model";

const say = (over: Partial<BubbleEl> = {}): StudioBubbleBodySource & Partial<BubbleEl> => ({ id: "say", variant: "speech", width: 200, height: 120, fill: "#ffffff", ...over });
const picked = { shadowColor: "#223344", shadowBlur: 8, shadowOffsetX: -4, shadowOffsetY: 5, shadowOpacity: 0.4 } as const;
const SHADOW = { color: "#223344", blur: 8, offsetX: -4, offsetY: 5, opacity: 0.4 };
const shadows = (over: Partial<BubbleEl>) => studioBubbleBody(say(over), "classic").map(({ shadow }) => shadow);

describe("말풍선의 그림자", () => {
  it("켠 말풍선에만 지고, 켜지 않은 말풍선은 테마가 무엇이든 그림자가 없다", () => {
    for (const theme of ["classic", "soft", "vivid"] as const) expect(studioBubbleBody(say(), theme)[0]!.shadow).toBeUndefined();
    expect(shadows({ shadowBlur: 8 })).toEqual([undefined]);
    expect(shadows(picked)).toEqual([SHADOW]);
  });

  it("어느 모양이든 바깥 윤곽에 지고, 안쪽 장식에는 지지 않는다", () => {
    for (const variant of ["double", "shout", "angry", "whisper", "phone", "heart", "box", "scared"] as const) expect(shadows({ ...picked, variant })).toEqual([SHADOW]);
    expect(shadows({ ...picked, customShapePoints: [0, 0, 200, 0, 100, 120] })).toEqual([SHADOW]);
    // 스스로 빛나는 모양도 고른 그림자를 먼저 따른다.
    expect(shadows({ ...picked, variant: "system" })).toEqual([SHADOW, undefined]);
  });

  it("생각 말풍선은 몸통에 방울의 그림자가 묻지 않게 방울을 뒤에 둔다", () => {
    const parts = studioBubbleBody(say({ ...picked, variant: "thought" }), "classic");
    expect(parts.map(({ shape }) => shape)).toEqual(["ellipse", "ellipse", "ellipse", "path"]);
    expect(parts.map(({ shadow }) => shadow)).toEqual([SHADOW, SHADOW, SHADOW, SHADOW]);
  });

  it("보이지 않게 한 그림자는 모양에 딸린 빛까지 끄고, 빠졌거나 틀린 값은 속성 패널에 보이는 값으로 그린다", () => {
    expect(shadows({ ...picked, shadowOpacity: 0, variant: "scared" })).toEqual([undefined]);
    expect(shadows({ shadowColor: "#000000" })).toEqual([STUDIO_BUBBLE_SHADOW]);
    expect(shadows({ shadowColor: "", shadowBlur: Number.NaN, shadowOffsetX: Infinity, shadowOpacity: 3 })).toEqual([{ ...STUDIO_BUBBLE_SHADOW, opacity: 1 }]);
    expect(shadows({ ...picked, shadowBlur: -3 })).toEqual([{ ...SHADOW, blur: 0 }]);
  });

  it("가져온 점이 많은 커스텀 윤곽의 그림자 칸도 함수 인자 한도를 넘지 않는다", () => {
    const points = Array.from({ length: 400_000 }, (_, index) => index % 2 === 0 ? (index / 2) % 201 : 20 + Math.floor(index / 2) % 121);
    const [part] = studioBubbleBody(say({ ...picked, customShapePoints: points }), "classic");
    expect(studioBubblePartBox(part!)).toEqual({ x: 0, y: 20, width: 200, height: 120 });
  });

  it("도형마다 놓인 칸을 잰다", () => {
    const [bubble] = studioBubbleBody(say(), "classic"), [dot] = studioBubbleBody(say({ variant: "thought" }), "classic");
    expect(studioBubblePartBox(bubble!)).toEqual({ x: 0, y: 0, width: 200, height: 150 });
    expect(studioBubblePartBox(dot!)).toMatchObject({ width: 28, height: 22 });
  });
});
