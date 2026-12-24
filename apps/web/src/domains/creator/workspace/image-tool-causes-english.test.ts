// @vitest-environment jsdom

/** 작가가 고칠 수 있는 실패의 까닭을 영어 화면에서도 말하는지 지킨다. */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { showStudioIn } from "../__fixtures__/studio-english-screen.test-support";
import { vectorizeStudioRasterImage } from "../render/raster-vectorize-product";
import { emptyPixelSelection, type PixelSelection } from "../studio-selection-tools";
import { upscaleImageOnDevice } from "../wasm64/onnx-upscale";

import { causeText } from "./cause-text";
import { traceStudioRasterImageViaWorker } from "./image-trace-browser";
import { EMPTY_STUDIO_SAVED_SELECTION_LIBRARY, upsertStudioSavedSelection } from "./saved-selections";

import type { El } from "../studio-element-model";
import type { StudioImageTracePresetId } from "../studio-image-trace";

type Picture = Extract<El, { type: "image" }>;
const path = vi.hoisted(() => ({ verbs: [] as unknown[] }));
vi.mock("../studio-opencv-selection", () => ({ maskToPathIR: async () => ({ path: { verbs: path.verbs }, fillRule: "evenodd", contourCount: 1, holeCount: 0 }) }));

const BOX = [{ v: "M", x: 1, y: 1 }, { v: "L", x: 7, y: 1 }, { v: "L", x: 7, y: 7 }, { v: "L", x: 1, y: 7 }, { v: "Z" }];
const picture = (name?: string) => ({ id: "photo", type: "image", src: "data:image/png;base64,AA==", x: 0, y: 0, width: 8, height: 8, rotation: 0, name }) as unknown as Picture;
let size = 8;
/** 왼쪽 반은 검고 오른쪽 반은 흰 그림. `ink`가 없으면 온통 희다. */
let ink = true;

beforeEach(() => {
  size = 8; ink = true; path.verbs = BOX;
  vi.stubGlobal("Image", class {
    naturalWidth = size; naturalHeight = size; onload: (() => void) | null = null; onerror: (() => void) | null = null;
    set src(_value: string) { queueMicrotask(() => this.onload?.()); }
  });
  const context = { clearRect: vi.fn(), drawImage: vi.fn(), getImageData: () => ({ data: Uint8ClampedArray.from({ length: 256 }, (_, index) => (index % 4 === 3 ? 255 : ink && (index >> 2) % 8 < 4 ? 0 : 255)) }) };
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(context as unknown as ReturnType<typeof HTMLCanvasElement.prototype.getContext>);
  showStudioIn("en");
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  showStudioIn("ko");
});

const traceNames = (image: Picture, preset: StudioImageTracePresetId = "logo") => traceStudioRasterImageViaWorker("a.png", image, preset, { executionMode: "direct" });

/** 화면은 실패를 이 자리에서 글로 바꾼다. 까닭이 한국어뿐이면 «실패했어요»만 남는다. */
const shown = async (work: () => unknown): Promise<string> => {
  try { await work(); } catch (error) { return causeText(error, "It failed."); }
  return "it worked";
};

describe("영어 화면에서도 남는 실패의 까닭", () => {
  it("큰 그림의 확대, 흐린 그림의 벡터 변환, 가득 찬 저장 선택은 무엇을 바꿔야 하는지 말한다", async () => {
    size = 4000;
    expect(await shown(() => upscaleImageOnDevice("data:image/png;base64,AA=="))).toMatch(/up to 2048 px per side/u);
    size = 8;
    path.verbs = [];
    expect(await shown(() => vectorizeStudioRasterImage("a.png", picture()))).toMatch(/higher-contrast original/u);
    expect(await shown(() => traceNames(picture()))).toMatch(/higher-contrast original/u);
    ink = false;
    expect(await shown(() => traceNames(picture(), "lineart"))).toMatch(/higher-contrast original/u);
    const huge: PixelSelection = { ...emptyPixelSelection(), subpaths: [{ mode: "add", points: Array.from({ length: 40_000 }, (_, index) => ({ x: Math.cos(index) / 3 + 0.5, y: Math.sin(index) / 3 + 0.5 })) }] };
    expect(await shown(() => {
      let library = EMPTY_STUDIO_SAVED_SELECTION_LIBRARY;
      for (let index = 0; index < 20; index += 1) library = upsertStudioSavedSelection(library, { id: `s${index}`, name: `S${index}`, selection: huge, now: index });
    })).toMatch(/Delete some older ones/u);
  });
});
