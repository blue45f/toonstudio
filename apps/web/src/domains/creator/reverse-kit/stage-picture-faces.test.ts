// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { readStagePosePicture } from "./stage-picture-pose";
import { readStagePictureFaces, stagePictureFaces } from "./stage-picture-faces";
import { createCutFaceLandmarker } from "./reverse-cut-face-landmarker";

const engine = vi.hoisted(() => ({ init: vi.fn(), detect: vi.fn(), close: vi.fn() }));
vi.mock("../workspace/mediapipe-vision-assets", async importOriginal => ({
  ...await importOriginal<typeof import("../workspace/mediapipe-vision-assets")>(),
  resolveStudioMediaPipeVisionWasmFileset: async () => ({ variant: "nosimd", fileset: {} }),
}));
vi.mock("../workspace/mediapipe-vision-init-arbiter", async importOriginal => ({
  ...await importOriginal<typeof import("../workspace/mediapipe-vision-init-arbiter")>(),
  loadStudioMediaPipeVisionModule: async () => ({ FaceLandmarker: { createFromOptions: engine.init } }),
}));
beforeEach(() => {
  engine.init.mockImplementation(async () => ({ detect: engine.detect, close: engine.close }));
});
afterEach(() => { vi.resetAllMocks(); });

const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
async function sample(signal: AbortSignal) {
  const image = new Image();
  image.src = png;
  Object.defineProperties(image, { naturalWidth: { value: 1 }, naturalHeight: { value: 1 } });
  return { image, picture: await readStagePosePicture(png, signal) };
}

function face(x: number) {
  const points = Array.from({ length: 478 }, () => ({ x, y: 0.4 }));
  points[33].x -= 0.05;
  points[263].x += 0.05;
  return points;
}
function signals(map: Record<string, number>) {
  return { categories: Object.entries(map).map(([categoryName, score]) => ({ categoryName, score })) };
}
const scene = {
  faceLandmarks: [face(0.75), face(0.25)],
  faceBlendshapes: [
    signals({ eyeBlinkRight: 0.96, browInnerUp: 0.6, browDownLeft: 0.2, browDownRight: 0, eyeLookUpLeft: 0.3 }),
    signals({ mouthSmileLeft: 0.9, mouthSmileRight: 0.7, mouthFrownLeft: 0, mouthFrownRight: 0, jawOpen: 0.1 }),
  ],
};

it("어깨 없이 얼굴만 나온 다인 컷을 왼쪽부터 고르고 표정과 중심만 전달한다", async () => {
  const { signal } = new AbortController();
  const { picture, image } = await sample(signal);
  engine.detect.mockReturnValue(scene);
  const result = await readStagePictureFaces(picture, image, true, signal);
  expect(result).toEqual([
    { x: 0.25, y: 0.4, values: { mouth: 0.8, jaw: 0.1 } },
    { x: 0.75, y: 0.4, values: { rightEye: 0.96, innerBrow: 0.5 } },
  ]);
  expect(engine.init).toHaveBeenCalledWith({}, expect.objectContaining({
    numFaces: 4, runningMode: "IMAGE", outputFacialTransformationMatrixes: false,
  }));
  expect(engine.detect).toHaveBeenCalledExactlyOnceWith(image);
  expect(engine.close).toHaveBeenCalledOnce();
  await createCutFaceLandmarker("CPU", signal);
  expect(engine.init).toHaveBeenLastCalledWith({}, expect.objectContaining({
    numFaces: 1, runningMode: "IMAGE", outputFacialTransformationMatrixes: true,
  }));
});

it("감지 결과가 없으면 기본 표정을 만들지 않고 좌표와 표정의 개수가 다르면 거절한다", () => {
  expect(stagePictureFaces({ faceLandmarks: [], faceBlendshapes: [] })).toEqual([]);
  expect(() => stagePictureFaces({ ...scene, faceBlendshapes: scene.faceBlendshapes.slice(1) })).toThrow();
  expect(() => stagePictureFaces({ faceLandmarks: [...scene.faceLandmarks, ...scene.faceLandmarks, face(0.5)],
    faceBlendshapes: Array.from({ length: 5 }, () => signals({ jawOpen: 0 })) })).toThrow();
  expect(stagePictureFaces({
    faceLandmarks: [face(Number.NaN), face(0.9)], faceBlendshapes: [signals({ jawOpen: 1 }), signals({ jawOpen: -1 })],
  }).map(value => value.values)).toEqual([{}, {}]);
});

it("권리 미확인, 바뀐 그림, 취소된 요청은 인식기를 띄우지 않는다", async () => {
  const controller = new AbortController();
  const { picture, image } = await sample(controller.signal);
  await expect(readStagePictureFaces(picture, image, false, controller.signal)).rejects.toThrow();
  image.removeAttribute("src");
  await expect(readStagePictureFaces(picture, image, true, controller.signal)).rejects.toThrow();
  controller.abort();
  await expect(readStagePictureFaces(picture, image, true, controller.signal)).rejects.toThrow();
  expect(engine.init).not.toHaveBeenCalled();
});

it("초기화 중 취소하면 늦게 받은 인식기도 얼굴을 읽지 않고 해제한다", async () => {
  const controller = new AbortController();
  const { picture, image } = await sample(controller.signal);
  const ready = Promise.withResolvers<void>();
  engine.init.mockImplementationOnce(async () => {
    await ready.promise;
    return { detect: engine.detect, close: engine.close };
  });
  const result = readStagePictureFaces(picture, image, true, controller.signal);
  await vi.waitFor(() => expect(engine.init).toHaveBeenCalledOnce());
  controller.abort();
  ready.resolve();
  await expect(result).rejects.toThrow();
  await vi.waitFor(() => expect(engine.close).toHaveBeenCalledOnce());
  expect(engine.detect).not.toHaveBeenCalled();
});

it("판독 오류가 나도 인식기를 반환하고 재시도를 허용한다", async () => {
  const { signal } = new AbortController();
  const { picture, image } = await sample(signal);
  engine.detect.mockImplementationOnce(() => { throw new Error("지원하지 않는 그림"); }).mockReturnValueOnce(scene);
  await expect(readStagePictureFaces(picture, image, true, signal)).rejects.toThrow();
  expect(await readStagePictureFaces(picture, image, true, signal)).toHaveLength(2);
  expect(engine.close).toHaveBeenCalledTimes(2);
});
