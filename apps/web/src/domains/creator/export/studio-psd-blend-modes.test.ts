import { describe, expect, it } from "vitest";

import { mapPsdBlendMode } from "../studio-psd-import";

import { PSD_TO_STUDIO_BLEND_MODE, STUDIO_TO_PSD_BLEND_MODE } from "./studio-psd-blend-modes";

describe("PSD 혼합 모드 대응표", () => {
  it("더하기(발광) lighter 는 Linear Dodge 로 나가고, 가져올 때 다시 lighter 가 된다", () => {
    expect(STUDIO_TO_PSD_BLEND_MODE.lighter).toBe("linear dodge");
    expect(PSD_TO_STUDIO_BLEND_MODE["linear dodge"]).toBe("lighter");
    expect(mapPsdBlendMode("linear dodge")).toBe("lighter");
  });

  it("모든 Studio 값이 같은 값으로 왕복하고 PSD 이름이 겹치지 않는다", () => {
    const entries = Object.entries(STUDIO_TO_PSD_BLEND_MODE);
    expect(entries).toHaveLength(17);
    expect(new Set(entries.map(([, psd]) => psd)).size).toBe(entries.length);
    for (const [studio, psd] of entries) {
      expect(PSD_TO_STUDIO_BLEND_MODE[psd]).toBe(studio);
      expect(mapPsdBlendMode(psd)).toBe(studio);
    }
    expect(Object.keys(PSD_TO_STUDIO_BLEND_MODE)).toHaveLength(entries.length);
  });

  it("표에 없는 PSD 모드는 가져올 때 source-over 로 방어한다", () => {
    expect(mapPsdBlendMode("linear burn")).toBe("source-over");
    expect(mapPsdBlendMode("dissolve")).toBe("source-over");
    expect(mapPsdBlendMode("pass through")).toBe("source-over");
  });
});
