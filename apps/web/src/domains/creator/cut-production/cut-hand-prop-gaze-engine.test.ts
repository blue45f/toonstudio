import { describe, expect, it } from "vitest";
import { CUT_PSD_FOLDERS, type CutRgbaBuffer } from "./cut-production-types";
import {
  computeCharacterEyeContactPlan,
  CUT_HAND_PROP_POSE_IDS,
  CUT_HAND_PROP_POSE_LABELS,
  generateHandPropPartLayer,
} from "./cut-hand-prop-gaze-engine";

function bufferDigest(buffer: CutRgbaBuffer): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < buffer.data.length; i += 4) {
    hash = Math.imul(hash ^ buffer.data[i]!, 0x01000193);
    hash = Math.imul(hash ^ buffer.data[i + 1]!, 0x01000193);
    hash = Math.imul(hash ^ buffer.data[i + 2]!, 0x01000193);
    hash = Math.imul(hash ^ buffer.data[i + 3]!, 0x01000193);
  }
  return (hash >>> 0).toString(16);
}

function opaqueCount(buffer: CutRgbaBuffer): number {
  let count = 0;
  for (let i = 3; i < buffer.data.length; i += 4) {
    if (buffer.data[i]! > 20) count += 1;
  }
  return count;
}

describe("cut-hand-prop-gaze-engine", () => {
  it("6종 손·소품 포즈를 청색 스케치와 선화 레이어로 구분 생성한다", () => {
    expect(CUT_HAND_PROP_POSE_IDS).toHaveLength(6);
    const sketchDigests: string[] = [];
    for (const poseId of CUT_HAND_PROP_POSE_IDS) {
      expect(CUT_HAND_PROP_POSE_LABELS[poseId].length).toBeGreaterThan(0);
      const sketch = generateHandPropPartLayer({ width: 112, height: 112, poseId, mode: "rough-sketch" });
      const lineart = generateHandPropPartLayer({ width: 112, height: 112, poseId, mode: "lineart" });
      expect(sketch.role).toBe("rough-sketch");
      expect(sketch.folder).toBe(CUT_PSD_FOLDERS.roughSketch);
      expect(sketch.source.isServerAi).toBe(false);
      expect(sketch.aiProvenance).toBeUndefined();
      expect(sketch.poseId).toBe(poseId);
      expect(lineart.role).toBe("lineart");
      expect(lineart.folder).toBe(CUT_PSD_FOLDERS.characterColor);
      expect(lineart.source.isServerAi).toBe(false);
      expect(lineart.aiProvenance).toBeUndefined();
      expect(opaqueCount(sketch.rgba)).toBeGreaterThan(100);
      expect(opaqueCount(lineart.rgba)).toBeGreaterThan(100);
      // 청색 스케치의 모든 불투명 픽셀은 청색 우위를 유지한다.
      const d = sketch.rgba.data;
      let nonBlue = 0;
      for (let i = 0; i < d.length; i += 4) {
        if (d[i + 3]! > 20 && d[i + 2]! - Math.max(d[i]!, d[i + 1]!) <= 28) nonBlue += 1;
      }
      expect(nonBlue).toBe(0);
      const digest = bufferDigest(sketch.rgba);
      expect(sketchDigests).not.toContain(digest);
      sketchDigests.push(digest);
    }
  });

  it("mirrorX와 handScale 옵션이 픽셀 배치를 결정적으로 바꾼다", () => {
    const base = generateHandPropPartLayer({ width: 96, height: 96, poseId: "pointing", mode: "lineart" });
    const mirrored = generateHandPropPartLayer({
      width: 96,
      height: 96,
      poseId: "pointing",
      mode: "lineart",
      mirrorX: true,
    });
    const scaled = generateHandPropPartLayer({
      width: 96,
      height: 96,
      poseId: "pointing",
      mode: "lineart",
      handScale: 0.65,
    });
    expect(bufferDigest(mirrored.rgba)).not.toBe(bufferDigest(base.rgba));
    expect(bufferDigest(scaled.rgba)).not.toBe(bufferDigest(base.rgba));
  });

  it("화자·대상 좌표와 카메라 피치에 따라 시선 가이드와 동공 오프셋을 클램프해 계산한다", () => {
    const right = computeCharacterEyeContactPlan({
      frameWidth: 800,
      frameHeight: 600,
      speakerXRatio: 0.25,
      targetXRatio: 0.75,
      cameraPitchDeg: 0,
    });
    expect(right.pupilOffsetXRatio).toBeGreaterThan(0);
    expect(right.pupilOffsetXRatio).toBeLessThanOrEqual(0.35);
    expect(right.pupilOffsetYRatio).toBe(0);
    expect(right.gazeGuidePoints[0].x).toBe(200);
    expect(right.gazeGuidePoints[1].x).toBe(600);
    expect(right.angleDeg).toBe(0);
    expect(right.summaryKo).toContain("오른쪽");

    const extreme = computeCharacterEyeContactPlan({
      frameWidth: 800,
      frameHeight: 600,
      speakerXRatio: 1,
      targetXRatio: 0,
      cameraPitchDeg: 80,
    });
    expect(extreme.pupilOffsetXRatio).toBe(-0.35);
    expect(extreme.pupilOffsetYRatio).toBe(-0.35);
    expect(extreme.gazeGuidePoints[1].y).toBeLessThan(extreme.gazeGuidePoints[0].y);
    expect(extreme.summaryKo).toContain("왼쪽");
    expect(extreme.summaryKo).toContain("위쪽");
  });
});
