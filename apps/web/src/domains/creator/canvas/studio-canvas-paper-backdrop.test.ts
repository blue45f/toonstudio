import { describe, expect, it } from "vitest";
import { studioCanvasPaperBackdrop } from "./studio-canvas-paper-backdrop";

const view = { rotation: 0, scaleY: 1 };
describe("studio paper presentation fallback", () => {
  it("keeps default, intentional dark, and other opaque backgrounds", () => {
    expect(studioCanvasPaperBackdrop("#ffffff", null, view)).toBe("#ffffff");
    expect(studioCanvasPaperBackdrop("#000", null, view)).toBe("#000");
    expect(studioCanvasPaperBackdrop("#123456FF", null, view)).toBe("#123456FF");
  });
  it("does not double-compose transparent or invalid page colors", () => {
    for (const color of ["transparent", "#12345680", "#1234", "rgba(0,0,0,0.4)", "url(test)"])
      expect(studioCanvasPaperBackdrop(color, null, view)).toBeUndefined();
    expect(studioCanvasPaperBackdrop("#fff", [], view)).toBeUndefined();
    expect(studioCanvasPaperBackdrop("#fff", ["#fff", "#0000"], view)).toBeUndefined();
  });
  it("follows the document gradient direction with rotation and mirroring", () => {
    const g = ["#fff", "#f00", "#000"];
    expect(studioCanvasPaperBackdrop("#fff", g, view)).toBe("linear-gradient(180deg, #fff, #f00, #000)");
    expect(studioCanvasPaperBackdrop("#fff", g, { rotation: 90, scaleY: 1 })).toBe("linear-gradient(270deg, #fff, #f00, #000)");
    expect(studioCanvasPaperBackdrop("#fff", g, { rotation: 90, scaleY: -1 })).toBe("linear-gradient(90deg, #fff, #f00, #000)");
    expect(studioCanvasPaperBackdrop("#fff", g, { rotation: 180, scaleY: 1 })).toBe("linear-gradient(0deg, #fff, #f00, #000)");
    expect(studioCanvasPaperBackdrop("#fff", ["#abcd00"], view)).toBe("#abcd00");
  });
});
