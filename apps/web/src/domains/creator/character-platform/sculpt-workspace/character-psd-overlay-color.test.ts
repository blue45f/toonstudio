import { describe, expect, it } from "vitest";

import { compensateCharacterEyeRgb, compensateCharacterPenRgb } from "./character-psd-overlay-color";

const bytes = (...values: number[]) => new Uint8ClampedArray(values);
const crop = (rgba: Uint8ClampedArray) => ({ left: 0, top: 0, width: rgba.length / 4, height: 1, rgba });

describe("PSD independent overlay byte-space stage calibration", () => {
  it("uses straight eye colour within the body mask, preserves support and clips unattainable colour", () => {
    // RGB/alpha observed at (163,47) of the controlled Chromium mixed-eye fixture.
    const input = crop(bytes(255, 220, 190, 39, 9, 8, 7, 0, 1, 2, 3, 255));
    const base = bytes(165, 117, 96, 128, 10, 20, 30, 255, 5, 5, 5, 255);
    const target = bytes(182, 139, 117, 128, 200, 200, 200, 255, 70, 80, 90, 255);
    const result = compensateCharacterEyeRgb(input, base, target, 3, 1);
    expect(result.rgba).toEqual(bytes(255, 255, 233, 39, 9, 8, 7, 0, 1, 2, 3, 255));
    expect(input.rgba).toEqual(bytes(255, 220, 190, 39, 9, 8, 7, 0, 1, 2, 3, 255));
  });

  it("retains crop origin and does not infer straight colour from transparent body or target", () => {
    const input = { ...crop(bytes(25, 50, 75, 100)), left: 1 };
    expect(compensateCharacterEyeRgb(input, bytes(0, 0, 0, 255, 8, 9, 10, 0),
      bytes(1, 2, 3, 255, 4, 5, 6, 100), 2, 1)).toEqual(input);
    expect(compensateCharacterEyeRgb(input, bytes(0, 0, 0, 255, 8, 9, 10, 100),
      bytes(1, 2, 3, 255, 4, 5, 6, 0), 2, 1)).toEqual(input);
  });

  it("solves pen premultiplied stage differences using opacity without modifying raw alpha or metadata", () => {
    const input = { ...crop(bytes(73, 124, 190, 178, 9, 8, 7, 0)), opacity: 0.5, hidden: false, name: "pen" };
    // Actual fixture pen-only observed before165/117/96 and after141/119/139 at effective 89/255.
    const base = bytes(165, 117, 96, 255, 1, 2, 3, 100);
    const target = bytes(141, 119, 139, 255, 10, 20, 30, 100);
    const result = compensateCharacterPenRgb(input, base, target, 2, 1, input.opacity);
    expect(result).toEqual({ ...input, rgba: bytes(96, 123, 219, 178, 9, 8, 7, 0) });
    expect(input.rgba).toEqual(bytes(73, 124, 190, 178, 9, 8, 7, 0));
    expect(compensateCharacterPenRgb({ ...input, hidden: true }, base, target, 2, 1, 0))
      .toEqual({ ...input, hidden: true });
    expect(compensateCharacterPenRgb({ ...input, opacity: 0 }, base, target, 2, 1, 0))
      .toEqual({ ...input, opacity: 0 });
  });

  it("accounts for transparent previous and target frames; fully opaque stroke keeps raw RGB", () => {
    const input = crop(bytes(7, 8, 9, 128, 5, 6, 7, 255));
    expect(compensateCharacterPenRgb(input, bytes(234, 123, 78, 0, 9, 8, 7, 100),
      bytes(70, 80, 90, 128, 90, 80, 70, 255), 2, 1, 1).rgba).toEqual(bytes(70, 80, 90, 128, 5, 6, 7, 255));
  });

  it("rejects invalid sizes, crop bounds and opacity", () => {
    const input = crop(bytes(10, 20, 30, 40));
    const frame = bytes(100, 100, 100, 255);
    expect(() => compensateCharacterEyeRgb(input, frame, bytes(1), 1, 1)).toThrow(RangeError);
    expect(() => compensateCharacterEyeRgb({ ...input, left: 1 }, frame, frame, 1, 1)).toThrow(RangeError);
    expect(() => compensateCharacterPenRgb(input, frame, frame, 1, 1, NaN)).toThrow(RangeError);
  });
});
