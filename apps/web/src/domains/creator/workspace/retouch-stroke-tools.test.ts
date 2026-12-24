import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { DEFAULT_STUDIO_BRUSH_SNAPSHOT } from "../brush/studio-brush-library";
import { materializeStudioBrushCatalogSelection } from "../brush/studio-brush-selection";
import { studioBrushCatalogSelectionSnapshot } from "../brush/studio-brush-selection-snapshot";
import { DEFAULT_STUDIO_SMUDGE_MIX_SETTINGS, setStudioSmudgeMixSettings } from "../brush/studio-smudge-mix-settings";
import { getStudioWetMixModelPreference, setStudioWetMixModelPreference } from "../brush/studio-wet-mix-model";
import { DEFAULT_RETOUCH_PRESSURE, setRetouchPressure } from "./retouch-pressure";
import { holdRetouchTool, type RetouchStrokeSettings } from "./retouch-stroke-tools";
import { cropRetouchTip, type RetouchTip } from "./retouch-tip";
import { RETOUCH_TIP_TOOLS, retouchTips, type KeptBrush, type RetouchTipTool } from "./retouch-tip-choice";

import type { RetouchLiveTool } from "./retouch-live-protocol";

const mocks = vi.hoisted(() => ({
  database: vi.fn(async () => { throw new Error("저장소를 열 수 없음"); }), load: vi.fn(), encode: vi.fn(async () => "새 그림"), dodge: vi.fn(), wet: vi.fn(), smudge: vi.fn(async () => "문지른 그림"),
}));
vi.mock("./retouch-browser", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./retouch-browser")>()),
  loadStudioRetouchSourceImage: mocks.load,
  encodeStudioRetouchCanvasPng: mocks.encode,
  runStudioDodgeBurnRetouch: mocks.dodge,
  runStudioWetMixRetouch: mocks.wet,
}));
vi.mock("./local-database-runtime", () => ({
  acquireStudioLocalDatabase: mocks.database, resetFailedStudioLocalDatabaseOwnership: async () => false,
}));
vi.mock("./smudge-browser", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./smudge-browser")>()), smudgeStrokeImage: mocks.smudge,
}));

const target = { src: "앞 그림", x: 30, y: 40, width: 200, height: 100, flipped: true, flippedY: false };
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
  for (const tool of RETOUCH_TIP_TOOLS) retouchTips.setShaped(tool, false);
});

/** 브러시 목록에서 고른 분필과 빗. 분필은 종이 결을 읽고, 빗은 획을 따라 돈다. */
const brushes: Record<"chalk" | "comb", KeptBrush> = { chalk: { name: "", brush: DEFAULT_STUDIO_BRUSH_SNAPSHOT }, comb: { name: "", brush: DEFAULT_STUDIO_BRUSH_SNAPSHOT } };
beforeAll(async () => {
  for (const [key, id] of [["chalk", "chalk"], ["comb", "dry-rake"]] as const) {
    const selection = (await materializeStudioBrushCatalogSelection(id))!;
    brushes[key] = { name: selection.catalogName, brush: studioBrushCatalogSelectionSnapshot(DEFAULT_STUDIO_BRUSH_SNAPSHOT, selection, {
      brushId: selection.runtimeBrushId, strokeWidth: 20, brushOpacity: 1, color: "#16100c",
    }) };
  }
  await retouchTips.load();
});
const smudge: RetouchStrokeSettings = { tool: "smudge", radius: 28, strength: 45 };
const tipOf = (live: RetouchLiveTool): RetouchTip | undefined => (live.kind === "smudge" ? live.options.tip : live.settings.tip);

describe("리터치 도구 설정 굳히기", () => {
  it.each([["혼색", wetMix, mocks.wet], ["닷지/번", dodge, mocks.dodge]] as const)("%s: 긋는 동안과 저장할 때 같은 설정을 쓴다", async (_name, settings, run) => {
    const held = holdRetouchTool(settings);
    expect(await held.render(target, points, signal)).toBe("새 그림");
    const live = held.live(target, 800, 400);
    expect(live.kind === "smudge" ? null : live.settings).toEqual(run.mock.calls[0]![4]);
    expect(run.mock.calls[0]![4]).toMatchObject({ radiusPx: 80 });
    expect(run.mock.calls[0]![5]).toEqual({ signal });
  });

  it("문지르기도 긋는 동안과 저장할 때 같은 설정을 쓴다", async () => {
    setStudioSmudgeMixSettings({ mixModel: "pigment", hardnessPercent: 40 });
    const held = holdRetouchTool({ tool: "smudge", radius: 28, strength: 45 });
    expect(held.live(target, 800, 400)).toStrictEqual({ kind: "smudge", radiusPx: expect.closeTo(112), strength: 0.45, options: { hardness: 0.4, mixModel: "pigment" } });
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
    expect(held.live(target, 800, 400)).toMatchObject({ settings: { mixModel: "latent-pigment", paintColor: { r: 255, g: 211, b: 0 }, strength: 0.6, wetness: 0.55, pickup: 0.45 } });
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

describe("그리기 브러시의 모양으로 긋기", () => {
  it.each([["혼색", wetMix, mocks.wet], ["닷지/번", dodge, mocks.dodge]] as const)(
    "%s: 긋는 동안과 저장할 때 같은 붓끝을 쓴다. 저장할 때는 떼어 낸 네모에 맞춘다",
    async (_name, settings, run) => {
      expect(retouchTips.take(settings.tool, brushes.chalk)).toBe(true);
      const held = holdRetouchTool(settings), live = held.live(target, 800, 400), tip = tipOf(live)!;
      expect(tip.layers).toHaveLength(1); // 문서의 종이
      await held.render(target, points, signal);
      const [left, top] = context.getImageData.mock.calls[0] as [number, number];
      expect(live.kind === "smudge" ? null : { ...live.settings, tip: cropRetouchTip(tip, left, top) }).toStrictEqual(run.mock.calls[0]![4]);
    },
  );

  it("문지르기: 긋는 동안과 저장할 때 같은 붓끝을 쓴다", async () => {
    retouchTips.take("smudge", brushes.comb);
    const held = holdRetouchTool(smudge), tip = tipOf(held.live(target, 800, 400))!;
    expect(tip.follows).toBe(true);
    await held.render(target, points, signal);
    const { tip: place } = (mocks.smudge.mock.calls as unknown[][])[0]![4] as { tip: (width: number, height: number) => RetouchTip };
    expect(place(800, 400)).toStrictEqual(tip);
  });

  it("붓마다 따로 고르고, 둥근 붓에는 붓끝 항목이 없다", async () => {
    retouchTips.take("smudge", brushes.comb);
    retouchTips.take("dodge-burn", brushes.chalk);
    retouchTips.setShaped("dodge-burn", false);
    const live = (settings: RetouchStrokeSettings) => holdRetouchTool(settings).live(target, 800, 400);
    expect([smudge, dodge, wetMix].map((settings) => tipOf(live(settings)) !== undefined)).toEqual([true, false, false]);
    for (const settings of [dodge, wetMix]) {
      const tool = live(settings);
      expect(tool.kind !== "smudge" && "tip" in tool.settings).toBe(false);
      await holdRetouchTool(settings).render(target, points, signal);
    }
    expect([mocks.dodge, mocks.wet].map((run) => "tip" in run.mock.calls[0]![4])).toEqual([false, false]);
  });

  it("획을 시작한 뒤 모양을 바꿔도 그 획은 그대로다", async () => {
    retouchTips.take("smudge", brushes.comb);
    const held = holdRetouchTool(smudge), before = tipOf(held.live(target, 800, 400));
    retouchTips.take("smudge", brushes.chalk);
    expect(tipOf(held.live(target, 800, 400))).toStrictEqual(before);
    retouchTips.setShaped("smudge", false);
    await held.render(target, points, signal);
    expect((mocks.smudge.mock.calls as unknown[][])[0]![4]).toHaveProperty("tip");
    expect(tipOf(holdRetouchTool(smudge).live(target, 800, 400))).toBeUndefined();
  });

  it("고른 모양을 아직 불러오는 중에 뗀 획은, 다 불러온 뒤 그 모양으로 그린다", async () => {
    const rows = new Map<string, string>(), closed = mocks.database.getMockImplementation()!;
    let open!: () => void;
    const opened = new Promise<void>((resolve) => { open = resolve; });
    const store = { get: async (key: string) => rows.get(key) ?? null, set: async () => undefined, delete: async () => undefined };
    mocks.database.mockImplementation((async () => { await opened; return { asAsyncKeyValueStore: () => store }; }) as never);
    vi.resetModules();
    const [fresh, choices] = await Promise.all([import("./retouch-stroke-tools"), import("./retouch-tip-choice")]);
    const tool: RetouchTipTool = "dodge-burn";
    const row = JSON.stringify({ version: 1, shaped: true, name: brushes.comb.name, brush: brushes.comb.brush });
    rows.set(tool, row);
    const drawn = fresh.holdRetouchTool(dodge).render(target, points, signal);
    await new Promise((resolve) => { setTimeout(resolve, 50); });
    expect(mocks.dodge).not.toHaveBeenCalled();
    open();
    expect(await drawn).toBe("새 그림");
    mocks.database.mockImplementation(closed);
    expect(choices.retouchTips.get(tool).shaped).toBe(true);
    expect(mocks.dodge.mock.calls[0]![4]).toMatchObject({ tip: { follows: true } });
  });
});
