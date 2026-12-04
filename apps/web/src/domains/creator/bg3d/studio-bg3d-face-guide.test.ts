import { describe, expect, it } from "vitest";

import {
  STUDIO_BG3D_FACE_GUIDE_LANDMARKS,
  STUDIO_BG3D_FACE_GUIDE_NOTE,
  STUDIO_BG3D_FACE_GUIDE_VIEWBOX,
  listStudioBg3dFaceGuideLandmarks,
  studioBg3dFaceGuidePoint,
} from "./studio-bg3d-face-guide";

describe("얼굴 영역 가이드", () => {
  it("눈·코·입 세 종류를 모두 담는다", () => {
    expect(listStudioBg3dFaceGuideLandmarks("eye").length).toBe(2);
    expect(listStudioBg3dFaceGuideLandmarks("nose").length).toBe(2);
    expect(listStudioBg3dFaceGuideLandmarks("mouth").length).toBe(3);
    expect(listStudioBg3dFaceGuideLandmarks().length)
      .toBe(STUDIO_BG3D_FACE_GUIDE_LANDMARKS.length);
  });

  it("모든 랜드마크가 얼굴 기준틀 안에 있고 양쪽 눈이 대칭이다", () => {
    for (const landmark of STUDIO_BG3D_FACE_GUIDE_LANDMARKS) {
      expect(landmark.x).toBeGreaterThanOrEqual(0);
      expect(landmark.x).toBeLessThanOrEqual(1);
      expect(landmark.y).toBeGreaterThanOrEqual(0);
      expect(landmark.y).toBeLessThanOrEqual(1);
      expect(landmark.labelKo.length).toBeGreaterThan(0);
    }
    const eyes = listStudioBg3dFaceGuideLandmarks("eye");
    expect(eyes[0]!.x + eyes[1]!.x).toBeCloseTo(1, 10);
    expect(eyes[0]!.y).toBe(eyes[1]!.y);
  });

  it("기준틀 좌표를 SVG 픽셀 좌표로 바꾸고 범위를 벗어나지 않는다", () => {
    const point = studioBg3dFaceGuidePoint({
      id: "eye-left",
      labelKo: "왼쪽 눈",
      kind: "eye",
      x: 0.35,
      y: 0.38,
    });
    expect(point.x).toBe(0.35 * STUDIO_BG3D_FACE_GUIDE_VIEWBOX.width);
    expect(point.y).toBe(0.38 * STUDIO_BG3D_FACE_GUIDE_VIEWBOX.height);
    const clamped = studioBg3dFaceGuidePoint({
      id: "out",
      labelKo: "범위 밖",
      kind: "nose",
      x: 1.5,
      y: -0.5,
    });
    expect(clamped.x).toBe(STUDIO_BG3D_FACE_GUIDE_VIEWBOX.width);
    expect(clamped.y).toBe(0);
  });

  it("근사 참고 가이드임을 숨기지 않는다", () => {
    expect(STUDIO_BG3D_FACE_GUIDE_NOTE).toContain("참고 가이드");
    expect(STUDIO_BG3D_FACE_GUIDE_NOTE).toContain("그린 텍스처는 바뀌지 않아요");
  });
});
