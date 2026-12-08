import { describe, expect, it } from "vitest";

import {
  CUT_CAMERA_ANGLE_LABELS,
  CUT_CAMERA_ANGLE_ORDER,
  CUT_EMOTION_LABELS,
  CUT_EMOTION_ORDER,
  CUT_SHOT_SCALE_LABELS,
  CUT_SHOT_SCALE_ORDER,
  isCutCameraAngle,
  isCutEmotion,
  isCutShotScale,
} from "./webtoon-cut-vocabulary";

describe("webtoon-cut-vocabulary", () => {
  it("keeps complete, unique, frozen orders matching every label table", () => {
    expect(Object.isFrozen(CUT_EMOTION_ORDER)).toBe(true);
    expect(Object.isFrozen(CUT_SHOT_SCALE_ORDER)).toBe(true);
    expect(Object.isFrozen(CUT_CAMERA_ANGLE_ORDER)).toBe(true);
    expect(Object.isFrozen(CUT_EMOTION_LABELS)).toBe(true);
    expect(Object.isFrozen(CUT_SHOT_SCALE_LABELS)).toBe(true);
    expect(Object.isFrozen(CUT_CAMERA_ANGLE_LABELS)).toBe(true);

    expect([...CUT_EMOTION_ORDER].sort()).toEqual(Object.keys(CUT_EMOTION_LABELS).sort());
    expect([...CUT_SHOT_SCALE_ORDER].sort()).toEqual(Object.keys(CUT_SHOT_SCALE_LABELS).sort());
    expect([...CUT_CAMERA_ANGLE_ORDER].sort()).toEqual(Object.keys(CUT_CAMERA_ANGLE_LABELS).sort());

    expect(new Set(CUT_EMOTION_ORDER).size).toBe(CUT_EMOTION_ORDER.length);
    expect(new Set(CUT_SHOT_SCALE_ORDER).size).toBe(CUT_SHOT_SCALE_ORDER.length);
    expect(new Set(CUT_CAMERA_ANGLE_ORDER).size).toBe(CUT_CAMERA_ANGLE_ORDER.length);
  });

  it("provides non-empty ko and en labels for every emotion, shot scale, and camera angle", () => {
    for (const emotion of CUT_EMOTION_ORDER) {
      const pair = CUT_EMOTION_LABELS[emotion];
      expect(Object.isFrozen(pair)).toBe(true);
      expect(pair.ko.trim().length).toBeGreaterThan(0);
      expect(pair.en.trim().length).toBeGreaterThan(0);
    }

    for (const scale of CUT_SHOT_SCALE_ORDER) {
      const pair = CUT_SHOT_SCALE_LABELS[scale];
      expect(Object.isFrozen(pair)).toBe(true);
      expect(pair.ko.trim().length).toBeGreaterThan(0);
      expect(pair.en.trim().length).toBeGreaterThan(0);
    }

    for (const angle of CUT_CAMERA_ANGLE_ORDER) {
      const pair = CUT_CAMERA_ANGLE_LABELS[angle];
      expect(Object.isFrozen(pair)).toBe(true);
      expect(pair.ko.trim().length).toBeGreaterThan(0);
      expect(pair.en.trim().length).toBeGreaterThan(0);
    }
  });

  it("narrows valid vocabulary tokens safely and rejects prototype keys or unknown types", () => {
    for (const emotion of CUT_EMOTION_ORDER) expect(isCutEmotion(emotion)).toBe(true);
    for (const scale of CUT_SHOT_SCALE_ORDER) expect(isCutShotScale(scale)).toBe(true);
    for (const angle of CUT_CAMERA_ANGLE_ORDER) expect(isCutCameraAngle(angle)).toBe(true);

    for (const invalid of ["unknown", "constructor", "toString", "__proto__", "", null, undefined, 42]) {
      expect(isCutEmotion(invalid)).toBe(false);
      expect(isCutShotScale(invalid)).toBe(false);
      expect(isCutCameraAngle(invalid)).toBe(false);
    }
  });
});
