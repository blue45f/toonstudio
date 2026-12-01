/**
 * 얼굴 파츠 추천(G05) 기술자 — 합성 표식점으로 크기 · 이동 · 화면 안 회전 · 좌우 반전 불변, 수동 6점 경로, 주사선 폭을 본다.
 */
import { describe, expect, it } from "vitest";

import {
  defaultFaceMatchManualPoints,
  extractFaceMatchDescriptors,
  faceMatchKeypointsFromLandmarks,
  faceMatchKeypointsFromManualPoints,
  faceMatchManualPointsFromKeypoints,
  faceMatchScanline,
  type FaceMatchDescriptorValues,
} from "./character-face-match-descriptors";
import { AVERAGE_PHOTO_FACE, syntheticLandmarks, type Placement } from "./character-face-match-test-fixtures";

const BASE: Placement = { scale: 100, rotationDeg: 0, x: 400, y: 300, width: 800, height: 900 };

function describeAt(placement: Placement, face = AVERAGE_PHOTO_FACE): FaceMatchDescriptorValues {
  const keypoints = faceMatchKeypointsFromLandmarks(syntheticLandmarks(face, placement), placement.width, placement.height);
  expect(keypoints).not.toBeNull();
  const values = extractFaceMatchDescriptors(keypoints!);
  expect(values).not.toBeNull();
  return values!;
}

function expectSame(a: FaceMatchDescriptorValues, b: FaceMatchDescriptorValues) {
  expect(Object.keys(b).sort()).toEqual(Object.keys(a).sort());
  for (const [id, value] of Object.entries(a)) expect(b[id as keyof FaceMatchDescriptorValues], id).toBeCloseTo(value, 4);
}

describe("extractFaceMatchDescriptors", () => {
  it("정면 합성 얼굴에서 정의대로 잰다(눈 사이 거리 단위)", () => {
    const values = describeAt(BASE);
    expect(values.eyeTilt).toBeCloseTo(4, 3);
    expect(values.eyeSize).toBeCloseTo(0.48, 3);
    expect(values.eyeAspect).toBeCloseTo(0.16 / 0.48, 3);
    expect(values.noseLength).toBeCloseTo(0.72, 4);
    expect(values.noseWidth).toBeCloseTo(0.55, 4);
    expect(values.mouthWidth).toBeCloseTo(0.8, 4);
    expect(values.lipRatio).toBeCloseTo(0.29 / 0.8, 4);
    expect(values.lowerFace).toBeCloseTo(1.9, 4);
    expect(values.eyeSpacing).toBeCloseTo(1 / 1.9, 4);
    expect(values.faceWidth).toBeGreaterThan(1.8);
    expect(values.jawLower!).toBeLessThan(values.jawMid!);
    expect(values.aspect).toBeCloseTo(1.9 / values.faceWidth!, 4);
    expect(values.chinAngle).toBeGreaterThan(60);
    expect(values.chinAngle).toBeLessThan(160);
  });

  it("크기 · 이동 · 화면 안 회전 · 좌우 반전에 영향받지 않는다", () => {
    const reference = describeAt(BASE);
    expectSame(reference, describeAt({ ...BASE, scale: 37 }));
    expectSame(reference, describeAt({ ...BASE, x: 120, y: 610 }));
    expectSame(reference, describeAt({ ...BASE, rotationDeg: 23 }));
    expectSame(reference, describeAt({ ...BASE, rotationDeg: -71, scale: 64 }));
    expectSame(reference, describeAt({ ...BASE, mirror: true }));
    // 가로세로가 다른 이미지에서도 픽셀 좌표로 옮기므로 비율이 지켜진다.
    expectSame(reference, describeAt({ ...BASE, width: 1600, height: 500, x: 800, y: 200 }));
  });

  it("눈꼬리 · 코 너비 같은 변화는 그 기술자만 바꾼다", () => {
    const base = describeAt(BASE);
    const tilted = describeAt(BASE, { ...AVERAGE_PHOTO_FACE, eyeTiltDeg: 12 });
    expect(tilted.eyeTilt! - base.eyeTilt!).toBeCloseTo(8, 3);
    expect(tilted.noseWidth).toBeCloseTo(base.noseWidth!, 6);
    const wideNose = describeAt(BASE, { ...AVERAGE_PHOTO_FACE, noseWidth: 0.7 });
    expect(wideNose.noseWidth).toBeCloseTo(0.7, 4);
    expect(wideNose.eyeTilt).toBeCloseTo(base.eyeTilt!, 6);
  });

  it("수동 6점은 잴 수 있는 항목만 낸다", () => {
    const keypoints = faceMatchKeypointsFromLandmarks(syntheticLandmarks(AVERAGE_PHOTO_FACE, { ...BASE, rotationDeg: 15 }), BASE.width, BASE.height)!;
    const manual = faceMatchManualPointsFromKeypoints(keypoints);
    expect(manual.eyeA.x).toBeLessThan(manual.eyeB.x);
    const values = extractFaceMatchDescriptors(faceMatchKeypointsFromManualPoints(manual))!;
    expect(Object.keys(values).sort()).toEqual(["eyeSpacing", "lowerFace", "mouthWidth", "noseLength"]);
    expect(values.lowerFace).toBeCloseTo(1.9, 4);
    expect(values.mouthWidth).toBeCloseTo(0.8, 4);
    expect(values.noseLength).toBeCloseTo(0.72, 4);
  });

  it("눈이 겹치면 기술자를 내지 않는다", () => {
    const points = defaultFaceMatchManualPoints(100, 100);
    expect(extractFaceMatchDescriptors(faceMatchKeypointsFromManualPoints({ ...points, eyeB: points.eyeA }))).toBeNull();
  });

  it("점이 모자란 FaceLandmarker 결과는 받지 않는다", () => {
    expect(faceMatchKeypointsFromLandmarks([{ x: 0.5, y: 0.5 }], 100, 100)).toBeNull();
  });

  it("주사선은 선분 교점의 최소 · 최대 x 를 준다", () => {
    const square = [[{ x: 0, y: 0 }, { x: 2, y: 0 }], [{ x: 2, y: 0 }, { x: 2, y: 2 }], [{ x: 2, y: 2 }, { x: 0, y: 2 }], [{ x: 0, y: 2 }, { x: 0, y: 0 }]] as const;
    expect(faceMatchScanline(square, 1)).toEqual({ min: 0, max: 2 });
    expect(faceMatchScanline(square, 3)).toBeNull();
  });
});
