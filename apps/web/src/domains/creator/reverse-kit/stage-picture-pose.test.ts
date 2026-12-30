// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createStudioVrmPhotoPoseInferenceResult } from "../vrm/studio-vrm-photo-pose";
import {
  disposePhotoPoseLandmarker, disposePoseLandmarker, initPhotoPoseLandmarker, initPoseLandmarker,
} from "../vrm/studio-vrm-webcam-tracking";
import { extractStagePictureBodies, readStagePosePicture } from "./stage-picture-pose";

// 실제 IMAGE/VIDEO 초기화 분기와 캐시는 두고 기기 모델·WASM을 불러오는 지점만 대체한다.
const vision = vi.hoisted(() => ({
  create: vi.fn(), detect: vi.fn(), aux: vi.fn(), close: vi.fn(),
}));
vi.mock("../workspace/mediapipe-vision-assets", async importOriginal => ({
  ...await importOriginal<typeof import("../workspace/mediapipe-vision-assets")>(),
  resolveStudioMediaPipeVisionWasmFileset: async () => ({ variant: "nosimd", fileset: {} }),
}));
vi.mock("../workspace/mediapipe-vision-init-arbiter", async importOriginal => ({
  ...await importOriginal<typeof import("../workspace/mediapipe-vision-init-arbiter")>(),
  loadStudioMediaPipeVisionModule: async () => ({
    PoseLandmarker: { createFromOptions: vision.create },
    HandLandmarker: { createFromOptions: vision.aux },
    FaceLandmarker: { createFromOptions: vision.aux },
  }),
}));
beforeEach(() => {
  vision.create.mockImplementation(async () => ({ detect: vision.detect, close: vision.close }));
});
afterEach(() => {
  disposePhotoPoseLandmarker();
  disposePoseLandmarker();
  vi.clearAllMocks();
});

const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

function raisedLeftArm(x = 0.5, y = 0.5, lower = false) {
  const points = Array.from({ length: 33 }, () => ({ x: 0, y: 0, z: 0, visibility: 0.95, presence: 0.95 }));
  for (const [index, x, y] of [
    [0, 0, -0.68], [7, 0.08, -0.68], [8, -0.08, -0.68],
    [11, 0.2, -0.45], [12, -0.2, -0.45], [13, 0.37, -0.62], [14, -0.36, -0.22],
    [15, 0.42, -0.83], [16, -0.42, -0.02], [23, 0.12, 0], [24, -0.12, 0],
    [25, 0.13, 0.42], [26, -0.13, 0.42], [27, 0.14, 0.84], [28, -0.14, 0.84],
  ]) points[index] = { ...points[index], x, y, z: index === 0 ? -0.08 : 0 };
  if (lower) { points[13].y = -0.23; points[15].y = -0.03; }
  return {
    landmarks: [points.map(p => ({ ...p, x: x + 0.3 * p.x, y: y + 0.3 * p.y }))],
    worldLandmarks: [points],
  };
}

function preview() {
  const image = document.createElement("img");
  image.src = png;
  Object.defineProperties(image, { naturalWidth: { value: 1 }, naturalHeight: { value: 1 } });
  return image;
}

it("원고 PNG의 실제 형식과 크기를 확인하고 외부 주소와 과대 이미지를 거부한다", async () => {
  const { signal } = new AbortController();
  expect(await readStagePosePicture(png, signal)).toMatchObject({ width: 1, height: 1, dataUrl: png });
  await expect(readStagePosePicture("https://example.invalid/image.png", signal)).rejects.toThrow();
  const header = atob(png.split(",")[1]).slice(0, 16);
  const huge = btoa(header + String.fromCharCode(0, 0, 24, 0, 0, 0, 24, 0));
  await expect(readStagePosePicture("data:image/png;base64," + huge, signal)).rejects.toThrow();
});

it("권리 확인 전·원본 변경 후와 취소 뒤에는 인식기를 준비하지 않는다", async () => {
  const request = new AbortController();
  const picture = await readStagePosePicture(png, request.signal);
  await expect(extractStagePictureBodies(picture, preview(), false, request.signal)).rejects.toThrow(/권리/);
  await expect(extractStagePictureBodies(picture, document.createElement("img"), true, request.signal))
    .rejects.toMatchObject({ code: "stale-generation" });
  request.abort();
  await expect(extractStagePictureBodies(picture, preview(), true, request.signal)).rejects.toMatchObject({ name: "AbortError" });
  expect(vision.create).not.toHaveBeenCalled();
});

it("한 사람이 보이면 몸 자세만 풀고 얼굴과 손 인식기를 실행하지 않는다", async () => {
  const { signal } = new AbortController();
  const picture = await readStagePosePicture(png, signal);
  vision.detect.mockReturnValueOnce(raisedLeftArm());
  const image = preview();
  const [result] = await extractStagePictureBodies(picture, image, true, signal);
  expect(vision.detect).toHaveBeenCalledWith(image);
  expect(result.bones.leftUpperArm).toBeDefined();
  expect(result.bones.rightUpperArm).toBeDefined();
  expect(result.bones.leftUpperArm).not.toEqual(result.bones.rightUpperArm);
  expect(Object.keys(result).sort()).toEqual(["bones", "confidence", "x", "y"]);
  expect(vision.aux).not.toHaveBeenCalled();
});

it("원고 전용 인식기만 네 명을 찾고 일반 사진과 웹캠의 단인 캐시는 교체하거나 닫지 않는다", async () => {
  const { signal } = new AbortController();
  const picture = await readStagePosePicture(png, signal);
  const ordinary = { detect: vi.fn(), close: vi.fn() };
  const video = { detect: vi.fn(), close: vi.fn() };
  vision.create.mockResolvedValueOnce(ordinary).mockResolvedValueOnce(video);
  const photo = await initPhotoPoseLandmarker({ delegate: "CPU" });
  const webcam = await initPoseLandmarker();
  expect(photo).not.toBe(webcam);
  vision.detect.mockReturnValueOnce(raisedLeftArm());
  await extractStagePictureBodies(picture, preview(), true, signal);
  expect(await initPhotoPoseLandmarker({ delegate: "CPU" })).toBe(photo);
  expect(await initPoseLandmarker()).toBe(webcam);
  expect(vision.create).toHaveBeenCalledTimes(3);
  expect(vision.create.mock.calls[0][1]).toMatchObject({ runningMode: "IMAGE", numPoses: 1, baseOptions: { delegate: "CPU" } });
  expect(vision.create.mock.calls[1][1].runningMode).toBe("VIDEO");
  expect(vision.create.mock.calls[1][1].numPoses ?? 1).toBe(1);
  expect(vision.create.mock.calls[2][1]).toMatchObject({ runningMode: "IMAGE", numPoses: 4, baseOptions: { delegate: "GPU" } });
  expect(vision.close).toHaveBeenCalledOnce();
  for (const detector of [ordinary, video]) {
    expect(detector.close).not.toHaveBeenCalled();
    expect(detector.detect).not.toHaveBeenCalled();
  }
});

it("원고 분석 취소 후 늦게 열린 인식기를 닫고 뒤에 대기하던 일반 사진 초기화를 이어간다", async () => {
  const request = new AbortController();
  const picture = await readStagePosePicture(png, request.signal);
  const started = Promise.withResolvers<void>();
  const abandoned = { detect: vi.fn(), close: vi.fn() };
  const late = Promise.withResolvers<typeof abandoned>();
  vision.create.mockImplementationOnce(() => { started.resolve(); return late.promise; });
  const reading = extractStagePictureBodies(picture, preview(), true, request.signal);
  await started.promise;
  const ordinary = initPhotoPoseLandmarker();
  request.abort();
  await expect(reading).rejects.toMatchObject({ code: "aborted" });
  expect(vision.create).toHaveBeenCalledOnce();
  late.resolve(abandoned);
  expect(await ordinary).toBe(await initPhotoPoseLandmarker());
  expect(abandoned.detect).not.toHaveBeenCalled();
  expect(abandoned.close).toHaveBeenCalledOnce();
  expect(vision.create.mock.calls[1][1]).toMatchObject({ runningMode: "IMAGE", numPoses: 1 });
  expect(vision.close).not.toHaveBeenCalled();
});

it("원고 초기화 실패와 검출 예외 뒤 재시도할 수 있고 만들어진 인식기는 각각 한 번씩 닫는다", async () => {
  const { signal } = new AbortController();
  const picture = await readStagePosePicture(png, signal);
  const read = () => extractStagePictureBodies(picture, preview(), true, signal);
  vision.create.mockRejectedValueOnce(new Error("init"));
  await expect(read()).rejects.toThrow("init");
  expect(vision.close).not.toHaveBeenCalled();
  vision.detect.mockImplementationOnce(() => { throw new Error("detect"); });
  await expect(read()).rejects.toThrow("detect");
  expect(vision.close).toHaveBeenCalledOnce();
  vision.detect.mockReturnValueOnce(raisedLeftArm());
  await expect(read()).resolves.toHaveLength(1);
  expect(vision.create).toHaveBeenCalledTimes(3);
  expect(vision.close).toHaveBeenCalledTimes(2);
});

it("한 번의 검출로 최대 네 명을 왼쪽부터 정렬하고 같은 열이면 위쪽을 먼저 둔다", async () => {
  const { signal } = new AbortController();
  const picture = await readStagePosePicture(png, signal);
  const sources = [raisedLeftArm(0.8), raisedLeftArm(0.5, 0.72), raisedLeftArm(0.2, 0.5, true), raisedLeftArm(0.5, 0.28)];
  const raw = {
    landmarks: sources.flatMap(p => p.landmarks), worldLandmarks: sources.flatMap(p => p.worldLandmarks), close: vi.fn(),
  };
  vision.detect.mockReturnValueOnce(raw);
  const results = await extractStagePictureBodies(picture, preview(), true, signal);
  expect(results.map(p => Math.round(p.x * 100))).toEqual([20, 50, 50, 80]);
  expect(results[1].y).toBeLessThan(results[2].y);
  expect(results[0].bones).toEqual(createStudioVrmPhotoPoseInferenceResult(1, sources[2], { mirror: false }).bones);
  expect(results[0].bones.leftUpperArm).not.toEqual(results[3].bones.leftUpperArm);
  expect(vision.detect).toHaveBeenCalledOnce();
  expect(raw.close).toHaveBeenCalledOnce();
  expect(vision.close).toHaveBeenCalledOnce();
  expect(() => createStudioVrmPhotoPoseInferenceResult(1, raw)).toThrow();
});

it("검출이 없거나 표식과 공간 좌표 수가 어긋나거나 손상된 경우 다른 사람의 자세를 섞지 않는다", async () => {
  const { signal } = new AbortController();
  const picture = await readStagePosePicture(png, signal);
  const run = () => extractStagePictureBodies(picture, preview(), true, signal);
  const { landmarks, worldLandmarks } = raisedLeftArm();
  vision.detect.mockReturnValueOnce({ landmarks: [], worldLandmarks: [] });
  expect(await run()).toEqual([]);
  for (const value of [
    { landmarks, worldLandmarks: [] },
    { landmarks: [landmarks[0].slice(1)], worldLandmarks },
    { landmarks: Array(5).fill(landmarks[0]), worldLandmarks: Array(5).fill(worldLandmarks[0]) },
    { landmarks, worldLandmarks: [worldLandmarks[0].map((p, i) => i === 3 ? { ...p, x: NaN } : p)] },
  ]) {
    const close = vi.fn();
    vision.detect.mockReturnValueOnce({ ...value, close });
    await expect(run()).rejects.toMatchObject({ code: "protocol" });
    expect(close).toHaveBeenCalledOnce();
  }
  expect(vision.create).toHaveBeenCalledTimes(5);
  expect(vision.close).toHaveBeenCalledTimes(5);
});
