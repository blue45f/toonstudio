import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DEFAULT_STUDIO_SMUDGE_MIX_SETTINGS, setStudioSmudgeMixSettings } from "../brush/studio-smudge-mix-settings";
import { getStudioWetMixModelPreference, setStudioWetMixModelPreference } from "../brush/studio-wet-mix-model";
import { DEFAULT_RETOUCH_PRESSURE, setRetouchPressure } from "./retouch-pressure";
import { holdRetouchTool, type RetouchStrokeSettings } from "./retouch-stroke-tools";

const mocks = vi.hoisted(() => ({
  load: vi.fn(), encode: vi.fn(async () => "새 그림"), dodge: vi.fn(), wet: vi.fn(), smudge: vi.fn(async () => "문지른 그림"),
}));
vi.mock("./retouch-browser", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./retouch-browser")>()),
  loadStudioRetouchSourceImage: mocks.load,
  encodeStudioRetouchCanvasPng: mocks.encode,
  runStudioDodgeBurnRetouch: mocks.dodge,
  runStudioWetMixRetouch: mocks.wet,
}));
vi.mock("./smudge-browser", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./smudge-browser")>()), smudgeStrokeImage: mocks.smudge,
}));

const target = { src: "앞 그림", width: 200, flipped: true, flippedY: false };
const points = [{ x: 0.2, y: 0.5 }, { x: 0.3, y: 0.5 }];
const wetMix: RetouchStrokeSettings = { tool: "wet-mix", radius: 20, hardness: 0.5, strength: 60, wetness: 55, pickup: 45, color: "#ffd300" };
const dodge: RetouchStrokeSettings = { tool: "dodge-burn", radius: 20, hardness: 0.4, exposure: 30, mode: "burn", range: "shadows", sponge: "saturate" };
const signal = new AbortController().signal;
const model = getStudioWetMixModelPreference();
let context: { drawImage: ReturnType<typeof vi.fn>; getImageData: ReturnType<typeof vi.fn>; createImageData: ReturnType<typeof vi.fn>; putImageData: ReturnType<typeof vi.fn> };

beforeEach(() => {
  const picture = (_x: number, _y: number, width: number, height: number) => ({ data: new Uint8ClampedArray(width * height * 4), width, height });
  context = {
    drawImage: vi.fn(), putImageData: vi.fn(), getImageData: vi.fn(picture),
    createImageData: vi.fn((width: number, height: number) => picture(0, 0, width, height)),
  };
  vi.stubGlobal("document", { createElement: () => ({ width: 0, height: 0, getContext: () => context }) });
  mocks.load.mockResolvedValue({ naturalWidth: 800, naturalHeight: 400 });
  for (const run of [mocks.dodge, mocks.wet]) run.mockImplementation(async (data: Uint8ClampedArray) => data);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  setStudioWetMixModelPreference(model);
  setStudioSmudgeMixSettings(DEFAULT_STUDIO_SMUDGE_MIX_SETTINGS);
  for (const tool of ["smudge", "wet-mix", "dodge-burn"] as const) setRetouchPressure(tool, DEFAULT_RETOUCH_PRESSURE);
});

describe("리터치 도구 설정 굳히기", () => {
  it.each([["혼색", wetMix, mocks.wet], ["닷지/번", dodge, mocks.dodge]] as const)("%s: 긋는 동안과 저장할 때 같은 설정을 쓴다", async (_name, settings, run) => {
    const held = holdRetouchTool(settings);
    expect(await held.render(target, points, signal)).toBe("새 그림");
    const live = held.live(target.width, 800);
    expect(live.kind === "smudge" ? null : live.settings).toEqual(run.mock.calls[0]![4]);
    expect(run.mock.calls[0]![4]).toMatchObject({ radiusPx: 80 });
    expect(run.mock.calls[0]![5]).toEqual({ signal });
  });

  it("문지르기도 긋는 동안과 저장할 때 같은 설정을 쓴다", async () => {
    setStudioSmudgeMixSettings({ mixModel: "pigment", hardnessPercent: 40 });
    const held = holdRetouchTool({ tool: "smudge", radius: 28, strength: 45 });
    expect(held.live(200, 800)).toEqual({ kind: "smudge", radiusPx: expect.closeTo(112), strength: 0.45, options: { hardness: 0.4, mixModel: "pigment" } });
    await held.render(target, points, signal);
    expect(mocks.smudge).toHaveBeenCalledExactlyOnceWith("앞 그림", points, 28 / 200, 0.45, { flipX: true, flipY: false, signal, hardness: 0.4, mixModel: "pigment" });
  });

  it("펜 필압도 긋는 동안과 저장할 때 같은 크기와 세기가 되고, 시작한 뒤 설정을 바꿔도 그 획은 그대로다", async () => {
    const pressed = [{ x: 0.2, y: 0.5, pressure: 0 }, { x: 0.3, y: 0.5, pressure: 1 }, { x: 0.4, y: 0.5 }];
    for (const [settings, run] of [[wetMix, mocks.wet], [dodge, mocks.dodge], [{ tool: "smudge", radius: 28, strength: 45 }, mocks.smudge]] as const) {
      setRetouchPressure(settings.tool, { size: true, strength: true, minimumPercent: 40 });
      const held = holdRetouchTool(settings);
      setRetouchPressure(settings.tool, { size: false, strength: false });
      expect([held.weigh(0), held.weigh(1), held.weigh(undefined)]).toEqual([{ size: 0.4, strength: 0.4 }, { size: 1, strength: 1 }, {}]);
      await held.render(target, pressed, signal);
      const drawn = (run.mock.calls as unknown[][])[0]!.find((value): value is Record<string, number>[] => Array.isArray(value))!;
      expect(drawn.map(({ size, strength }) => [size, strength]), settings.tool).toEqual([[0.4, 0.4], [1, 1], [undefined, undefined]]);
      expect(drawn.every((point) => !("pressure" in point))).toBe(true);
    }
  });

  it("작가가 고른 필압 곡선을 함께 굳힌다", () => {
    const weight = (pressureCurve?: number) => holdRetouchTool({ ...wetMix, pressureCurve }).weigh(0.3).strength!;
    expect(weight(0.65)).toBeGreaterThan(weight(1));
    expect(weight()).toBe(weight(1));
  });

  it("획을 시작한 뒤 패널에서 섞는 방식을 바꿔도 그 획은 그대로다", () => {
    setStudioWetMixModelPreference("latent-pigment");
    const held = holdRetouchTool(wetMix);
    setStudioWetMixModelPreference("ryb");
    expect(held.live(200, 800)).toMatchObject({ settings: { mixModel: "latent-pigment", paintColor: { r: 255, g: 211, b: 0 }, strength: 0.6, wetness: 0.55, pickup: 0.45 } });
  });

  it("뒤집힌 그림은 보이는 자리의 원래 픽셀을, 획이 닿는 네모만 읽고 쓴다", async () => {
    await holdRetouchTool({ ...wetMix, radius: 5 }).render(target, points, signal);
    const [x, y, width, height] = context.getImageData.mock.calls[0]!;
    expect(x).toBeGreaterThan(500); // 왼쪽 0.2~0.3 은 뒤집기 전의 0.7~0.8
    expect(width * height).toBeLessThan(800 * 400 / 20);
    expect(context.putImageData).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ width, height }), x, y);
  });

  it("점이 없거나 그림을 벗어난 획은 앞 그림을 그대로 돌려준다", async () => {
    expect(await holdRetouchTool(wetMix).render(target, [], signal)).toBe("앞 그림");
    expect(await holdRetouchTool(wetMix).render(target, [{ x: 9, y: 9 }], signal)).toBe("앞 그림");
    expect(mocks.encode).not.toHaveBeenCalled();
  });
});
