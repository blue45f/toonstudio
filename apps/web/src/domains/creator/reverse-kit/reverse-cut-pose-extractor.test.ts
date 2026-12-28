import { describe, expect, it, vi } from "vitest";

import { createPanelImportRights } from "../panel-detect/panel-import-rights";
import {
  extract3dPoseFromCutImage,
  inferHandGripPresetFromFingerEdits,
  selectDominantQuickExpression,
  toExtractedPoseMetadata,
} from "./reverse-cut-pose-extractor";

const VALID_PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

function confirmedRights() {
  return createPanelImportRights({
    confirmed: true,
    attestedAt: "2026-12-28T00:00:00.000Z",
    source: {
      fileName: "cut-01.png",
      mimeType: "image/png",
      sizeBytes: 256,
      width: 512,
      height: 512,
      sha256: "a".repeat(64),
    },
  });
}

function makePoseLandmarks(lowLegVisibility = false) {
  const normalized = Array.from({ length: 33 }, (_, i) => ({
    x: 0.5,
    y: 0.2 + i * 0.02,
    z: 0,
    visibility: lowLegVisibility && i >= 25 ? 0.12 : 0.92,
    presence: lowLegVisibility && i >= 25 ? 0.12 : 0.92,
  }));
  const world = Array.from({ length: 33 }, () => ({
    x: 0,
    y: 0,
    z: 0,
    visibility: 0.92,
    presence: 0.92,
  }));
  // 표준 MediaPipe 좌표(+X 오른쪽 화면, +Y 아래, +Z 카메라 뒤쪽)로 서 있는 인물 자세 구성
  const setPoint = (index: number, x: number, y: number, z: number, vis = 0.95) => {
    world[index] = { x, y, z, visibility: vis, presence: vis };
    normalized[index] = { x: 0.5 + x * 0.3, y: 0.5 + y * 0.3, z, visibility: vis, presence: vis };
  };
  setPoint(0, 0, -0.68, -0.05);
  setPoint(7, 0.08, -0.68, 0);
  setPoint(8, -0.08, -0.68, 0);
  setPoint(11, 0.2, -0.45, 0);
  setPoint(12, -0.2, -0.45, 0);
  setPoint(13, 0.38, -0.22, -0.05);
  setPoint(14, -0.36, -0.22, -0.05);
  setPoint(15, 0.45, -0.02, -0.15);
  setPoint(16, -0.42, -0.02, -0.1);
  setPoint(23, 0.12, 0.0, 0);
  setPoint(24, -0.12, 0.0, 0);
  setPoint(25, 0.13, 0.42, 0.02, lowLegVisibility ? 0.12 : 0.92);
  setPoint(26, -0.13, 0.42, 0.02, lowLegVisibility ? 0.12 : 0.92);
  setPoint(27, 0.14, 0.84, 0.04, lowLegVisibility ? 0.1 : 0.9);
  setPoint(28, -0.14, 0.84, 0.04, lowLegVisibility ? 0.1 : 0.9);
  return { landmarks: [normalized], worldLandmarks: [world] };
}

function makeCurledHandResult() {
  const buildFistLandmarks = () => {
    const pts = Array.from({ length: 21 }, () => ({ x: 0, y: 0, z: 0 }));
    pts[0] = { x: 0, y: 0, z: 0 };
    // 엄지
    pts[1] = { x: 0.02, y: -0.02, z: -0.01 };
    pts[2] = { x: 0.04, y: -0.05, z: -0.02 };
    pts[3] = { x: 0.03, y: -0.06, z: -0.05 };
    pts[4] = { x: 0.01, y: -0.05, z: -0.06 };
    // 네 손가락을 강하게 말아 주먹 모양 형성
    const baseXs = [0.03, 0.01, -0.01, -0.03];
    baseXs.forEach((bx, fIdx) => {
      const base = 5 + fIdx * 4;
      pts[base] = { x: bx, y: -0.09, z: 0 };
      pts[base + 1] = { x: bx, y: -0.1, z: -0.03 };
      pts[base + 2] = { x: bx, y: -0.07, z: -0.04 };
      pts[base + 3] = { x: bx, y: -0.05, z: -0.015 };
    });
    return pts;
  };
  const hand = buildFistLandmarks();
  return {
    landmarks: [hand.map((p) => ({ x: 0.65 + p.x, y: 0.5 + p.y, z: p.z }))],
    worldLandmarks: [hand],
    handedness: [[{ categoryName: "Left", score: 0.94 }]],
  };
}

function makeFaceResult(categories: readonly { categoryName: string; score: number }[]) {
  return {
    faceBlendshapes: [{ categories }],
    facialTransformationMatrixes: [{
      rows: 4,
      columns: 4,
      data: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
    }],
  };
}

describe("reverse-cut-pose-extractor", () => {
  it("2D 컷에서 3D 포즈·손 파지·표정과 부위별 신뢰도를 온디바이스로 추출한다", async () => {
    const stages: string[] = [];
    const result = await extract3dPoseFromCutImage(
      {
        sourceDataUrl: VALID_PNG,
        sourceRights: confirmedRights(),
        onProgress: (stage) => stages.push(stage),
      },
      {
        decodeImage: async () => ({ width: 512, height: 512 }),
        detectPose: async () => makePoseLandmarks(false),
        detectHands: async () => makeCurledHandResult(),
        detectFace: async () => makeFaceResult([
          { categoryName: "mouthSmileLeft", score: 0.82 },
          { categoryName: "mouthSmileRight", score: 0.86 },
        ]),
      },
    );

    expect(result.status).toBe("extracted");
    expect(result.confidence.quality).toBe("high");
    expect(result.confidence.overall).toBeGreaterThan(0.8);
    expect(result.confidence.lowConfidenceGroups).toEqual([]);
    expect(result.appliedJoints.length).toBeGreaterThanOrEqual(6);
    expect(Object.keys(result.mannequinJoints).length).toBeGreaterThan(0);
    expect(Object.keys(result.bones).length).toBeGreaterThan(0);
    expect(result.expressionDetected).toBe(true);
    expect(result.expressionId).toBe("smile");
    expect(result.handDetectedSides.length).toBe(1);
    expect(["fist", "sword-hilt", "phone-grip"]).toContain(result.handGripId);
    expect(stages).toContain("done");

    const metadata = toExtractedPoseMetadata(result);
    expect(metadata.status).toBe("extracted");
    expect(metadata.expressionId).toBe("smile");
    expect(metadata.appliedJointCount).toBe(result.appliedJoints.length);
  });

  it("가려진 다리 관절은 lowConfidenceGroups 에 표시해 수동 보정 지점을 안내한다", async () => {
    const result = await extract3dPoseFromCutImage(
      { sourceDataUrl: VALID_PNG, sourceRights: confirmedRights() },
      {
        decodeImage: async () => ({ width: 512, height: 512 }),
        detectPose: async () => makePoseLandmarks(true),
        detectHands: async () => ({ landmarks: [], worldLandmarks: [], handedness: [] }),
        detectFace: async () => makeFaceResult([
          { categoryName: "browDownLeft", score: 0.9 },
          { categoryName: "browDownRight", score: 0.88 },
        ]),
      },
    );

    expect(result.status).toBe("extracted");
    expect(result.confidence.lowConfidenceGroups).toContain("leftLeg");
    expect(result.confidence.lowConfidenceGroups).toContain("rightLeg");
    expect(result.expressionId).toBe("angry");
    expect(result.handGripId).toBe("open-hand");
  });

  it("인물이 검출되지 않거나 인식기가 실패하면 overlay-only 로 안전하게 폴백한다", async () => {
    const empty = await extract3dPoseFromCutImage(
      { sourceDataUrl: VALID_PNG, sourceRights: confirmedRights() },
      {
        decodeImage: async () => ({ width: 256, height: 256 }),
        detectPose: async () => ({ landmarks: [], worldLandmarks: [] }),
      },
    );
    expect(empty.status).toBe("overlay-only");
    expect(empty.appliedJoints).toEqual([]);
    expect(empty.expressionId).toBe("calm");
    expect(empty.handGripId).toBe("open-hand");
    expect(empty.warnings.length).toBeGreaterThan(0);

    const failed = await extract3dPoseFromCutImage(
      { sourceDataUrl: VALID_PNG, sourceRights: confirmedRights() },
      {
        decodeImage: async () => ({ width: 256, height: 256 }),
        detectPose: async () => { throw new Error("WASM load timeout"); },
      },
    );
    expect(failed.status).toBe("overlay-only");
    expect(failed.warnings[0]).toContain("WASM load timeout");
  });

  it("권리 미확인 sourceRights 는 디코딩 전에 fail-closed 로 거부한다", async () => {
    const decodeImage = vi.fn();
    await expect(
      extract3dPoseFromCutImage(
        {
          sourceDataUrl: VALID_PNG,
          sourceRights: { ...confirmedRights(), confirmed: false },
        },
        { decodeImage },
      ),
    ).rejects.toThrow(/권리/);
    expect(decodeImage).not.toHaveBeenCalled();
  });

  it("지배 표정 및 손가락 굴곡 파지 휴리스틱이 5종 표정과 파지를 정확히 구분한다", () => {
    expect(selectDominantQuickExpression({ happy: 0.1, angry: 0.05 }).expressionId).toBe("calm");
    expect(selectDominantQuickExpression({ happy: 0.72, angry: 0.1 }).expressionId).toBe("smile");
    expect(selectDominantQuickExpression({ angry: 0.65, sad: 0.2 }).expressionId).toBe("angry");
    expect(selectDominantQuickExpression({ sad: 0.58, happy: 0.05 }).expressionId).toBe("sad");
    expect(selectDominantQuickExpression({ surprised: 0.61 }).expressionId).toBe("surprise");

    expect(inferHandGripPresetFromFingerEdits({}, [])).toBe("open-hand");
    expect(inferHandGripPresetFromFingerEdits({
      leftIndexProximal: [0, 0, -1.25],
      leftMiddleProximal: [0, 0, -1.3],
      leftRingProximal: [0, 0, -1.2],
    }, ["left"])).toBe("fist");
    expect(inferHandGripPresetFromFingerEdits({
      leftIndexProximal: [0, 0, -0.82],
      leftMiddleProximal: [0, 0, -0.84],
    }, ["left"])).toBe("sword-hilt");
    expect(inferHandGripPresetFromFingerEdits({
      leftIndexProximal: [0, 0, -0.12],
      leftMiddleProximal: [0, 0, -0.1],
    }, ["left"])).toBe("open-hand");
  });

  it("AbortSignal이 이미지 디코드·포즈·손·표정 단계 사이에서 취소되면 즉시 중단한다", async () => {
    // 1) 이미지 디코드 직후 취소 → 포즈 추출기를 호출하지 않는다
    const afterDecode = new AbortController();
    const detectPose1 = vi.fn();
    await expect(
      extract3dPoseFromCutImage(
        { sourceDataUrl: VALID_PNG, sourceRights: confirmedRights(), signal: afterDecode.signal },
        {
          decodeImage: async () => {
            afterDecode.abort();
            return { width: 512, height: 512 };
          },
          detectPose: detectPose1,
        },
      ),
    ).rejects.toThrow(/취소/);
    expect(detectPose1).not.toHaveBeenCalled();

    // 2) 포즈 인식 중 취소 → overlay-only로 삼키지 않고 중단, 손 추출기 미호출
    const duringPose = new AbortController();
    const detectHands2 = vi.fn();
    await expect(
      extract3dPoseFromCutImage(
        { sourceDataUrl: VALID_PNG, sourceRights: confirmedRights(), signal: duringPose.signal },
        {
          decodeImage: async () => ({ width: 512, height: 512 }),
          detectPose: async () => {
            duringPose.abort();
            throw new Error("detector interrupted");
          },
          detectHands: detectHands2,
        },
      ),
    ).rejects.toThrow(/취소/);
    expect(detectHands2).not.toHaveBeenCalled();

    // 3) 손 인식 직후 취소 → 표정 추출기 미호출
    const afterHands = new AbortController();
    const detectFace3 = vi.fn();
    await expect(
      extract3dPoseFromCutImage(
        { sourceDataUrl: VALID_PNG, sourceRights: confirmedRights(), signal: afterHands.signal },
        {
          decodeImage: async () => ({ width: 512, height: 512 }),
          detectPose: async () => makePoseLandmarks(false),
          detectHands: async () => {
            afterHands.abort();
            return makeCurledHandResult();
          },
          detectFace: detectFace3,
        },
      ),
    ).rejects.toThrow(/취소/);
    expect(detectFace3).not.toHaveBeenCalled();

    // 4) 표정 인식 직후 취소 → 결과 반환 대신 중단
    const afterFace = new AbortController();
    await expect(
      extract3dPoseFromCutImage(
        { sourceDataUrl: VALID_PNG, sourceRights: confirmedRights(), signal: afterFace.signal },
        {
          decodeImage: async () => ({ width: 512, height: 512 }),
          detectPose: async () => makePoseLandmarks(false),
          detectHands: async () => makeCurledHandResult(),
          detectFace: async () => {
            afterFace.abort();
            return makeFaceResult([{ categoryName: "mouthSmileLeft", score: 0.9 }]);
          },
        },
      ),
    ).rejects.toThrow(/취소/);
  });
});
