import { STUDIO_BLEND_MODE_IDS } from "@toonstudio/contracts/studio-blend-mode";
import { describe, expect, it } from "vitest";

import { mapPsdBlendMode } from "../studio-psd-import";

import { PSD_TO_STUDIO_BLEND_MODE, STUDIO_TO_PSD_BLEND_MODE } from "./studio-psd-blend-modes";

describe("PSD 혼합 모드 대응표", () => {
  it("더하기(발광) lighter 는 Linear Dodge 로 나가고, 가져올 때는 식이 똑같은 linear-dodge 가 된다", () => {
    expect(STUDIO_TO_PSD_BLEND_MODE.lighter).toBe("linear dodge");
    expect(STUDIO_TO_PSD_BLEND_MODE["linear-dodge"]).toBe("linear dodge");
    expect(PSD_TO_STUDIO_BLEND_MODE["linear dodge"]).toBe("linear-dodge");
    expect(mapPsdBlendMode("linear dodge")).toBe("linear-dodge");
  });

  it("반전은 흰색을 얹을 Difference 로 나가고, Difference 는 그대로 차이로 읽는다", () => {
    expect(STUDIO_TO_PSD_BLEND_MODE.invert).toBe("difference");
    expect(PSD_TO_STUDIO_BLEND_MODE.difference).toBe("difference");
    expect(mapPsdBlendMode("difference")).toBe("difference");
  });

  it("편집기의 합성 모드를 모두 담는다", () => {
    expect(Object.keys(STUDIO_TO_PSD_BLEND_MODE).toSorted()).toEqual([...STUDIO_BLEND_MODE_IDS].toSorted());
  });

  it("lighter 와 반전 말고는 같은 값으로 왕복하고 PSD 이름이 겹치지 않는다", () => {
    const entries = Object.entries(STUDIO_TO_PSD_BLEND_MODE).filter(([studio]) => studio !== "lighter" && studio !== "invert");
    expect(entries).toHaveLength(26);
    expect(new Set(entries.map(([, psd]) => psd)).size).toBe(entries.length);
    for (const [studio, psd] of entries) {
      expect(PSD_TO_STUDIO_BLEND_MODE[psd]).toBe(studio);
      expect(mapPsdBlendMode(psd)).toBe(studio);
    }
    expect(Object.keys(PSD_TO_STUDIO_BLEND_MODE)).toHaveLength(entries.length);
  });

  it("PSD 이름은 빈칸으로 띄어 쓴 같은 이름이다. 보통과 반전과 더하기(발광)만 다르다", () => {
    const renamed = Object.entries(STUDIO_TO_PSD_BLEND_MODE).filter(([studio, psd]) => psd !== studio.replaceAll("-", " "));
    expect(renamed).toEqual([["source-over", "normal"], ["invert", "difference"], ["lighter", "linear dodge"]]);
  });

  it("표에 없는 PSD 모드는 가져올 때 source-over 로 방어한다", () => {
    expect(mapPsdBlendMode("dissolve")).toBe("source-over");
    expect(mapPsdBlendMode("pass through")).toBe("source-over");
  });
});
