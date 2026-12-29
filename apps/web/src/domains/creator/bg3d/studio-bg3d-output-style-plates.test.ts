import { beforeEach, describe, expect, it, vi } from "vitest";

import { DEFAULT_STUDIO_BG3D_SIX_PASS_LT } from "../contracts/studio-bg3d-six-pass-settings";
import { studioBg3dLtInputFromCapture } from "./studio-bg3d-lt-capture-input";
import { renderStudioBg3dLtLayers } from "./studio-bg3d-lt-render";
import { prepareStudioBg3dLtWorkerRequest } from "./studio-bg3d-lt-render-worker-client";
import { patchStudioBg3dLtStyle } from "./studio-bg3d-lt-style-edit";
import { renderStudioBg3dLtLayersPooled } from "./studio-bg3d-lt-worker-pool";
import { renderStudioBg3dStylePlates } from "./studio-bg3d-output-style-plates";
import {
  STUDIO_BG3D_ASSISTANT_OUTPUT_STYLES,
  studioBg3dAssistantLineSettings,
  studioBg3dAssistantOutputSettings,
} from "./studio-bg3d-scene-assistant";
import { DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT } from "./studio-bg3d-scene-document";

vi.mock("./studio-bg3d-lt-worker-pool", () => ({ renderStudioBg3dLtLayersPooled: vi.fn() }));
const render = vi.mocked(renderStudioBg3dLtLayersPooled);
const defaults = DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT;
const settings = {
  line: { ...defaults.output.line, color: "#26394c", depthStrength: 1 },
  tone: { ...defaults.output.tone, levels: 3 },
};

function capture() {
  const width = 16, height = 8;
  const rgba = new Uint8Array(width * height * 4);
  const unprocessedRgba = new Uint8ClampedArray(rgba.length);
  const depth = new Float32Array(width * height);
  for (let index = 0; index < depth.length; index++) {
    const alpha = index === 0 ? 0 : index === 1 ? 125 : 255;
    rgba.set([0, 170, 0, alpha], index * 4);
    unprocessedRgba.set([92, 155, 218, alpha], index * 4);
    depth[index] = index % width < width / 2 ? 0.1 : 0.95;
  }
  return studioBg3dLtInputFromCapture({ width, height, rgba, unprocessedRgba, depth,
    depthProjection: { kind: "perspective", nearMeters: 0.1, farMeters: 100 } });
}

beforeEach(() => {
  render.mockReset().mockImplementation(async (input, style) => {
    expect(prepareStudioBg3dLtWorkerRequest(input, style)).not.toBeNull();
    return renderStudioBg3dLtLayers(input, style);
  });
});

describe("장면 도우미의 작화 미리보기", () => {
  it("한 캡처로 각 스타일을 직접 고른 원고와 같은 레이어를 만들고 원색·알파·깊이를 보존한다", async () => {
    const input = capture(), before = structuredClone({ input, settings });
    const { signal } = new AbortController();
    const plates = await renderStudioBg3dStylePlates(input, settings, signal);
    const scene = { ...defaults, output: { ...defaults.output, ...settings } };
    for (const { id } of STUDIO_BG3D_ASSISTANT_OUTPUT_STYLES) {
      const { output } = patchStudioBg3dLtStyle(scene, {
        line: studioBg3dAssistantLineSettings(id), tone: studioBg3dAssistantOutputSettings(id).tone,
      });
      expect(plates[id]).toEqual(renderStudioBg3dLtLayers(input, output).layers);
    }
    expect(plates.line.map(layer => layer.role)).toEqual(["main-line"]);
    expect(plates.tone.map(layer => layer.role)).toEqual(["tone", "main-line"]);
    expect(plates.color[0]?.data.slice(0, 8)).toEqual(Uint8ClampedArray.of(0, 0, 0, 0, 92, 155, 218, 125));
    expect(plates.reference[0]?.data.slice(4, 8)).toEqual(Uint8ClampedArray.of(92, 155, 218, 69));
    expect(plates.color[0]?.data.buffer).not.toBe(input.rgba.buffer);
    expect(render).toHaveBeenCalledTimes(2);
    for (const [raster, , options] of render.mock.calls) {
      expect(raster).toBe(input);
      expect(options?.signal).toBe(signal);
    }
    expect({ input, settings }).toEqual(before);
  });

  it("6패스는 컬러와 참고까지 원본 밑색·그림자·선형 깊이와 합성 설정을 유지한다", async () => {
    const raw = capture();
    const input = { ...raw, flatColorRgba: new Uint8Array(raw.rgba.length).fill(180),
      shadowRgba: new Uint8Array(raw.rgba.length), linearDepth: new Float32Array(raw.width * raw.height).fill(0.5),
      linearDepthNearMeters: 0.1, linearDepthFarMeters: 100 };
    const sixPassLt = { ...DEFAULT_STUDIO_BG3D_SIX_PASS_LT, depthFogOpacity: 0.4 };
    const before = structuredClone(input);
    const plates = await renderStudioBg3dStylePlates(input, { ...settings, sixPassLt }, new AbortController().signal);
    expect(render).toHaveBeenCalledTimes(4);
    for (const layers of Object.values(plates)) {
      expect(layers.map(layer => layer.role)).toEqual(["color", "tone", "shadow", "depth", "texture-line", "main-line"]);
      expect(layers[0]?.data[0]).toBe(180);
      expect(layers[3]).toMatchObject({ opacity: 0.4, blendMode: "screen" });
    }
    expect(input).toEqual(before);
  });

  it("촬영 크기가 미리보기 한도를 넘으면 워커를 예약하지 않는다", async () => {
    const input = { width: 257, height: 1, rgba: new Uint8Array(257 * 4) };
    await expect(renderStudioBg3dStylePlates(input, settings, new AbortController().signal)).rejects.toThrow(RangeError);
    expect(render).not.toHaveBeenCalled();
  });

  it("취소한 요청은 시작하지 않고 처리 중 취소하면 남은 스타일을 예약하지 않는다", async () => {
    const input = capture(), controller = new AbortController();
    await expect(renderStudioBg3dStylePlates(input, settings, AbortSignal.abort())).rejects.toMatchObject({ name: "AbortError" });
    expect(render).not.toHaveBeenCalled();
    render.mockImplementationOnce(async (image, style) => {
      controller.abort();
      return renderStudioBg3dLtLayers(image, style);
    });
    await expect(renderStudioBg3dStylePlates(input, settings, controller.signal)).rejects.toMatchObject({ name: "AbortError" });
    expect(render).toHaveBeenCalledOnce();
  });

  it("워커가 실패하면 다른 스타일로 대체하거나 부분 결과를 반환하지 않는다", async () => {
    const failure = new Error("작화 처리 실패");
    render.mockRejectedValueOnce(failure);
    await expect(renderStudioBg3dStylePlates(capture(), settings, new AbortController().signal)).rejects.toBe(failure);
    expect(render).toHaveBeenCalledOnce();
  });
});
