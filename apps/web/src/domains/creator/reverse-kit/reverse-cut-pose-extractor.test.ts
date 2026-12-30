import { afterEach, describe, expect, it, vi } from "vitest";

import { createPanelImportRights } from "../panel-detect/panel-import-rights";
import {
  disposePhotoFaceLandmarker,
  extract3dPoseFromCutImage,
  inferHandGripPresetFromFingerEdits,
  initPhotoFaceLandmarker,
  selectDominantQuickExpression,
  toExtractedPoseMetadata,
} from "./reverse-cut-pose-extractor";

// 실제 초기화 대기열은 유지하고 WASM과 외부 모델을 불러오는 경계만 대체한다.
const vision = vi.hoisted(() => {
  const fileset = { wasmLoaderPath: "/vision.js", wasmBinaryPath: "/vision.wasm" };
  const pose = vi.fn(), hand = vi.fn(), face = vi.fn();
  const load = vi.fn(async () => ({
    PoseLandmarker: { createFromOptions: pose },
    HandLandmarker: { createFromOptions: hand },
    FaceLandmarker: { createFromOptions: face },
  }));
  return { fileset, pose, hand, face, load };
});
vi.mock("../workspace/mediapipe-vision-assets", async importOriginal => ({
  ...await importOriginal<typeof import("../workspace/mediapipe-vision-assets")>(),
  resolveStudioMediaPipeVisionWasmFileset: async () => ({ variant: "nosimd", fileset: vision.fileset }),
}));
vi.mock("../workspace/mediapipe-vision-init-arbiter", async importOriginal => ({
  ...await importOriginal<typeof import("../workspace/mediapipe-vision-init-arbiter")>(),
  loadStudioMediaPipeVisionModule: vision.load,
}));

afterEach(() => {
  disposePhotoFaceLandmarker();
  vi.clearAllMocks();
});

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
    expect(stages).toEqual([
      "loading-image", "loading-detectors", "detecting-pose", "detecting-hands", "detecting-face", "solving", "done",
    ]);
    expect(vision.load).not.toHaveBeenCalled();

    const metadata = toExtractedPoseMetadata(result);
    expect(metadata.status).toBe("extracted");
    expect(metadata.expressionId).toBe("smile");
    expect(metadata.expressionDetected).toBe(true);
    expect(Object.keys(metadata.handGrips)).toEqual(result.handDetectedSides);
    expect(Object.values(metadata.handGrips)).toEqual([result.handGripId]);
    expect(metadata.appliedJointCount).toBe(result.appliedJoints.length);
  });

  it("얼굴 미감지와 감지한 무표정을 구분하고 한 장의 양손 모양을 각각 전달한다", async () => {
    const result = await extract3dPoseFromCutImage(
      { sourceDataUrl: VALID_PNG, sourceRights: confirmedRights() },
      {
        decodeImage: async () => ({ width: 512, height: 512 }),
        detectPose: async () => makePoseLandmarks(false),
        detectHands: async () => ({ landmarks: [], worldLandmarks: [], handedness: [] }),
        detectFace: async () => null,
      },
    );
    expect(toExtractedPoseMetadata(result)).toMatchObject({ status: "extracted", expressionDetected: false, handGrips: {} });
    expect(toExtractedPoseMetadata({
      ...result, handDetectedSides: ["right"], bones: { rightHand: [0, 0, 0], leftIndexProximal: [0, 0, -1.25] },
    }).handGrips).toEqual({});
    const metadata = toExtractedPoseMetadata({
      ...result, expressionId: "calm", expressionDetected: true,
      mannequinJoints: {}, appliedJoints: ["leftUpperArm"], handDetectedSides: ["right", "left"],
      bones: { leftIndexProximal: [0, 0, -1.25], rightIndexProximal: [0, 0, 0] },
    });
    expect(metadata).toMatchObject({ expressionId: "calm", expressionDetected: true,
      handGrips: { left: "fist", right: "open-hand" }, mannequinJoints: { leftUpperArm: [0, 0, 0] } });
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

  it("외부 주소와 픽셀 상한을 넘긴 이미지는 인식기를 불러오기 전에 거절한다", async () => {
    const decodeImage = vi.fn(async () => ({ width: 4097, height: 4096 }));
    const loadPoseDetector = vi.fn();
    const options = { sourceRights: confirmedRights(), sourceDataUrl: VALID_PNG };
    await expect(extract3dPoseFromCutImage(
      { ...options, sourceDataUrl: "https://example.invalid/cut.png" }, { decodeImage, loadPoseDetector },
    )).rejects.toMatchObject({ code: "invalid-source" });
    expect(decodeImage).not.toHaveBeenCalled();
    await expect(extract3dPoseFromCutImage(options, { decodeImage, loadPoseDetector }))
      .rejects.toMatchObject({ code: "image-too-large" });
    expect(loadPoseDetector).not.toHaveBeenCalled();
    expect(vision.load).not.toHaveBeenCalled();
  });

  it("주입한 인식기에서 손만 실패해도 팔 범위와 표정을 보존하고 기본 모델을 호출하지 않는다", async () => {
    const result = await extract3dPoseFromCutImage(
      { sourceDataUrl: VALID_PNG, sourceRights: confirmedRights(), jointScope: "arms" },
      {
        decodeImage: async () => ({ width: 512, height: 512 }),
        loadPoseDetector: async () => ({ detect: () => makePoseLandmarks() }),
        loadHandDetector: async () => { throw new Error("hand model unavailable"); },
        loadFaceDetector: async () => ({ detect: () => makeFaceResult([
          { categoryName: "mouthSmileLeft", score: 0.82 },
          { categoryName: "mouthSmileRight", score: 0.86 },
        ]) }),
      },
    );
    expect(result.status).toBe("extracted");
    expect(result.appliedJoints).toContain("leftUpperArm");
    expect(result.appliedJoints).not.toContain("leftUpperLeg");
    expect(result.handGripId).toBe("open-hand");
    expect(result.expressionId).toBe("smile");
    expect(result.warnings).toEqual(["hand model unavailable"]);
    expect(vision.load).not.toHaveBeenCalled();
  });

  it("인식기가 준비되기 전 취소되면 해당 인식기를 실행하거나 다음 단계로 넘어가지 않는다", async () => {
    const controller = new AbortController();
    const detect = vi.fn(), detectFace = vi.fn();
    await expect(extract3dPoseFromCutImage(
      { sourceDataUrl: VALID_PNG, sourceRights: confirmedRights(), signal: controller.signal },
      {
        decodeImage: async () => ({ width: 512, height: 512 }),
        detectPose: async () => makePoseLandmarks(),
        loadHandDetector: async () => {
          controller.abort();
          return { detect };
        },
        detectFace,
      },
    )).rejects.toThrow(/취소/);
    expect(detect).not.toHaveBeenCalled();
    expect(detectFace).not.toHaveBeenCalled();
  });

  it("기본 인식기는 같은 이미지와 장치로 포즈부터 손·얼굴 순서로 분석한다", async () => {
    const image = { width: 512, height: 512 };
    const detectPose = vi.fn(() => makePoseLandmarks());
    const detectHands = vi.fn(() => makeCurledHandResult());
    const detectFace = vi.fn(() => makeFaceResult([{ categoryName: "mouthSmileLeft", score: 0.92 }]));
    vision.pose.mockResolvedValueOnce({ detect: detectPose, close: vi.fn() });
    vision.hand.mockResolvedValueOnce({ detect: detectHands, close: vi.fn() });
    vision.face.mockResolvedValueOnce({ detect: detectFace, close: vi.fn() });
    try {
      const result = await extract3dPoseFromCutImage(
        { sourceDataUrl: VALID_PNG, sourceRights: confirmedRights(), delegate: "CPU" },
        { decodeImage: async () => image },
      );
      expect(result.status).toBe("extracted");
      expect(result.warnings).toEqual([]);
      expect(result.expressionDetected).toBe(true);
      expect(result.handDetectedSides).toHaveLength(1);
      for (const create of [vision.pose, vision.hand, vision.face]) {
        expect(create).toHaveBeenCalledWith(vision.fileset, expect.objectContaining({
          baseOptions: expect.objectContaining({ delegate: "CPU" }), runningMode: "IMAGE",
        }));
      }
      for (const detect of [detectPose, detectHands, detectFace]) expect(detect).toHaveBeenCalledWith(image);
      expect(detectPose).toHaveBeenCalledBefore(detectHands);
      expect(detectHands).toHaveBeenCalledBefore(detectFace);
    } finally {
      const tracking = await import("../vrm/studio-vrm-webcam-tracking");
      tracking.disposePhotoPoseLandmarker();
      tracking.disposePhotoHandLandmarker();
    }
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

describe("정지 컷 얼굴 인식기 초기화", () => {
  it("같은 장치 요청을 한 번만 초기화하고 다른 장치와 섞지 않는다", async () => {
    const detector = { close: vi.fn() };
    vision.face.mockResolvedValueOnce(detector);
    const first = initPhotoFaceLandmarker({ delegate: "CPU" });
    const second = initPhotoFaceLandmarker({ delegate: "CPU" });
    await expect(initPhotoFaceLandmarker({ delegate: "GPU" })).rejects.toThrow(/another delegate/);
    await expect(first).resolves.toBe(detector);
    await expect(second).resolves.toBe(detector);
    await expect(initPhotoFaceLandmarker({ delegate: "CPU" })).resolves.toBe(detector);
    expect(vision.load).toHaveBeenCalledWith("nosimd");
    expect(vision.face).toHaveBeenCalledTimes(1);
    expect(vision.face).toHaveBeenCalledWith(vision.fileset, expect.objectContaining({
      baseOptions: expect.objectContaining({ delegate: "CPU" }),
      runningMode: "IMAGE",
      outputFaceBlendshapes: true,
      outputFacialTransformationMatrixes: true,
      numFaces: 1,
    }));
    disposePhotoFaceLandmarker();
    disposePhotoFaceLandmarker();
    expect(detector.close).toHaveBeenCalledTimes(1);
  });

  it("취소된 대기 요청은 생성을 건너뛰고 해제 후 도착한 인식기는 닫아 다음 요청과 분리한다", async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(initPhotoFaceLandmarker({ signal: controller.signal })).rejects.toMatchObject({ code: "aborted" });
    expect(vision.face).not.toHaveBeenCalled();
    const stale = { close: vi.fn() }, ready = { close: vi.fn() };
    vision.face.mockImplementationOnce(async () => {
      disposePhotoFaceLandmarker();
      return stale;
    }).mockResolvedValueOnce(ready);
    await expect(initPhotoFaceLandmarker()).rejects.toThrow(/disposed/);
    expect(stale.close).toHaveBeenCalledTimes(1);
    await expect(initPhotoFaceLandmarker()).resolves.toBe(ready);
    expect(ready.close).not.toHaveBeenCalled();
  });
});
