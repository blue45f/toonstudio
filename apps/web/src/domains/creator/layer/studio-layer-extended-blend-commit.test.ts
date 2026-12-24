import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  createStudioTestCanvas, readStudioTestCanvas, studioRandomBytes, studioTestPaint, studioTestPicture, type StudioTestPictures,
} from "../__fixtures__/studio-page-pixels.test-support";
import { EXTENDED_BLEND_MODES, blendExtended, type StudioExtendedBlendModeId } from "../studio-extended-blend";
import { layerOperationsContext } from "./__fixtures__/layer-operations-context";
import { createLayerGroup } from "./layers";
import { planStudioLayerMergeDown } from "./studio-layer-merge";
import { createStudioLayerOperations, type StudioLayerOperationsContext } from "./studio-layer-operations";

import type { StudioPixel } from "../__fixtures__/studio-konva-pixels.test-support";
import type { El, ImageEl } from "../studio-element-model";

const { pictures, encoded } = vi.hoisted(() => ({ pictures: new Map<string, HTMLCanvasElement>(), encoded: [] as HTMLCanvasElement[] }));
vi.mock("../studio-legacy-editor-runtime-helpers", () => ({
  loadStudioPixelEditImage: async (src: string) => pictures.get(src) ?? Promise.reject(new Error(src)),
  encodeStudioPixelEditResultPng: async (canvas: HTMLCanvasElement) => { encoded.push(canvas); return "data:image/png;base64,bWVyZ2Vk"; },
}));

const [WIDTH, HEIGHT] = [24, 16];
beforeEach(() => {
  const byte = studioRandomBytes(5);
  const color = (): StudioPixel => [byte(), byte(), byte(), [255, 0, byte(), byte()][byte() & 3] ?? 0];
  for (const id of ["base", "top"]) (pictures as StudioTestPictures).set(id, studioTestPicture(WIDTH, HEIGHT, color));
  encoded.length = 0;
  // Node에는 캔버스가 없어 Konva가 쓰는 캔버스를 깐다.
  vi.stubGlobal("document", { createElement: () => createStudioTestCanvas(1, 1) });
});
afterEach(() => vi.unstubAllGlobals());

const image = (id: string, extra: Partial<ImageEl> = {}): ImageEl =>
  ({ id, type: "image", src: id, x: 0, y: 0, width: WIDTH, height: HEIGHT, rotation: 0, opacity: 1, ...extra });

function context(overrides: Partial<StudioLayerOperationsContext> = {}, elements: El[] = [image("base"), image("top")]) {
  const ctx = layerOperationsContext({
    elements, groups: [], elementById: new Map(elements.map((element) => [element.id, element])), selected: elements.at(-1)!, selectedId: elements.at(-1)!.id, ...overrides,
  });
  return { ...ctx, commit: vi.mocked(ctx.commit), markStudioDocumentChanged: vi.mocked(ctx.markStudioDocumentChanged) };
}

/** 두 가지 병합. 확장 블렌드는 패널의 모드로, 아래로 병합은 레이어의 모드로 얹는다. */
const MERGES = [
  {
    name: "확장 블렌드 병합", failure: /^확장 블렌드를 적용하지 못했어요/u,
    run: (ctx: StudioLayerOperationsContext) => createStudioLayerOperations(ctx).applyExtendedBlendMergeDown(),
  },
  {
    name: "아래로 병합", failure: /^(이미지 소스를 불러오지|병합 이미지를 인코딩하지) 못했어요\.$/u,
    run: async (ctx: StudioLayerOperationsContext) => {
      createStudioLayerOperations(ctx).handleLayerNavigatorAction({ type: "merge-down", id: ctx.selectedId! });
      await vi.waitFor(() => expect(ctx.endLiveResourceEdit).toHaveBeenCalled());
    },
  },
] as const;

describe.each(MERGES)("$name의 저장과 선택", ({ run, failure }) => {
  it("그림을 다 만든 뒤 원고를 바뀐 것으로 표시하고 한 번만 확정한다", async () => {
    const ctx = context();
    await run(ctx);
    expect(ctx.markStudioDocumentChanged).toHaveBeenCalledOnce();
    expect(ctx.commit).toHaveBeenCalledOnce();
    // 표시한 뒤 그림을 만들면, 그사이 돈 자동 저장이 병합하기 전 원고를 저장하고 표시를 지운다.
    expect(encoded).toHaveLength(1);
    expect(ctx.markStudioDocumentChanged.mock.invocationCallOrder[0]).toBeLessThan(ctx.commit.mock.invocationCallOrder[0]!);
    const next = ctx.commit.mock.calls[0]?.[0];
    expect(next).toHaveLength(1);
    expect(ctx.setSelectedId).toHaveBeenCalledWith(next?.[0]?.id);
    expect(ctx.setMarqueeIds).toHaveBeenCalledWith([]);
    expect(ctx.setError).toHaveBeenLastCalledWith(null);
    expect(ctx.endLiveResourceEdit).toHaveBeenCalledOnce();
    expect(ctx.setLayerMergeBusy).toHaveBeenLastCalledWith(false);
  });

  it("원고를 바꿀 수 없으면 확정하지도 선택을 바꾸지도 않는다", async () => {
    const ctx = context();
    ctx.markStudioDocumentChanged.mockReturnValue(false);
    await run(ctx);
    expect(ctx.commit).not.toHaveBeenCalled();
    expect(ctx.setSelectedId).not.toHaveBeenCalled();
    expect(ctx.setMarqueeIds).not.toHaveBeenCalled();
    expect(ctx.endLiveResourceEdit).toHaveBeenCalledOnce();
    expect(ctx.setLayerMergeBusy).toHaveBeenLastCalledWith(false);
  });

  it("기록이 거절한 그림은 고르지 않고, 거절한 까닭도 지우지 않는다", async () => {
    const ctx = context();
    ctx.commit.mockReturnValue(false);
    await run(ctx);
    expect(ctx.commit).toHaveBeenCalledOnce();
    expect(ctx.setSelectedId).not.toHaveBeenCalled();
    expect(ctx.setMarqueeIds).not.toHaveBeenCalled();
    expect(ctx.setError).not.toHaveBeenCalledWith(null);
    expect(ctx.endLiveResourceEdit).toHaveBeenCalledOnce();
    expect(ctx.setLayerMergeBusy).toHaveBeenLastCalledWith(false);
  });

  it("그림을 읽거나 섞지 못하면 원고를 건드리지 않고 알린다", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    // 휴대전화는 큰 캔버스를 더 만들지 못할 때가 있다. 그때 모드를 빼고 합치면 다른 그림이 된다.
    const canvases = [createStudioTestCanvas(1, 1), Object.assign(createStudioTestCanvas(1, 1), { getContext: () => null })];
    for (const breakIt of [() => pictures.delete("top"), () => vi.stubGlobal("document", { createElement: () => canvases.shift() })]) {
      breakIt();
      const ctx = context({}, [image("base"), image(pictures.has("top") ? "top" : "missing", { blendMode: "linear-burn" })]);
      await run(ctx);
      expect(ctx.markStudioDocumentChanged).not.toHaveBeenCalled();
      expect(ctx.commit).not.toHaveBeenCalled();
      expect(ctx.setError).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(failure));
      expect(ctx.setLayerMergeBusy).toHaveBeenLastCalledWith(false);
      pictures.set("top", studioTestPicture(WIDTH, HEIGHT, () => [1, 2, 3, 255]));
    }
    expect(canvases).toHaveLength(0);
  });
});

describe("확장 블렌드 병합의 그림", () => {
  const placed = [image("base", { x: 2, y: 5, opacity: 0.7 }), image("top", { x: 7, y: 1, opacity: 0.8, flipped: true, blendMode: "multiply" })] as const;

  /** 두 장을 저마다 그려 화소를 한 번에 섞은 값. 불투명도를 그림에 미리 곱하면 8비트로 반올림되어 달라진다. */
  function blendedAtOnce(mode: StudioExtendedBlendModeId, opacity: number): Uint8ClampedArray {
    const [left, top, width, height] = [2, 1, 29, 20];
    const [lower, upper] = placed.map(({ src, x, y, opacity: strength = 1, flipped }) => {
      const paint = studioTestPaint(createStudioTestCanvas(width, height));
      paint.globalAlpha = strength;
      paint.translate(x - left + WIDTH / 2, y - top + HEIGHT / 2);
      paint.scale(flipped ? -1 : 1, 1);
      paint.drawImage(pictures.get(src)!, -WIDTH / 2, -HEIGHT / 2, WIDTH, HEIGHT);
      return paint.getImageData(0, 0, width, height);
    });
    const result = studioTestPaint(createStudioTestCanvas(width, height));
    const blended = result.createImageData(width, height);
    blended.data.set(blendExtended(lower!, upper!, mode, opacity).data);
    result.putImageData(blended, 0, 0);
    return readStudioTestCanvas(result.canvas);
  }

  it.each(EXTENDED_BLEND_MODES)("$label: 레이어의 모드 대신 패널의 모드와 불투명도로 얹는다", async ({ id, label }) => {
    for (const opacity of [1, 0.35]) {
      const ctx = context({ extendedBlendMode: id, extendedBlendOpacity: opacity }, [...placed]);
      await createStudioLayerOperations(ctx).applyExtendedBlendMergeDown();
      expect(readStudioTestCanvas(encoded.at(-1)!)).toEqual(blendedAtOnce(id, opacity));
      expect(ctx.commit.mock.calls[0]?.[0]).toEqual([
        { id: expect.any(String), type: "image", src: expect.stringMatching(/^data:/u), x: 2, y: 1, width: 29, height: 20, rotation: 0, opacity: 1, name: `확장 블렌드 ${label}` },
      ]);
    }
  });

  it("아래 레이어의 모드는 합친 레이어가 이어받는다", async () => {
    const ctx = context({}, [image("base", { blendMode: "screen" }), image("top")]);
    await createStudioLayerOperations(ctx).applyExtendedBlendMergeDown();
    expect(ctx.commit.mock.calls[0]?.[0]?.[0]).toMatchObject({ blendMode: "screen" });
  });

  it("그림이 아닌 레이어가 섞여 있으면 묶지 않고 그림만 합칠 수 있다고 알린다", async () => {
    const line = { id: "line", type: "draw", points: [0, 0, 4, 4], stroke: "#000000", strokeWidth: 1 } as El;
    const ctx = context({}, [line, image("top")]);
    await createStudioLayerOperations(ctx).applyExtendedBlendMergeDown();
    expect(ctx.updateActivePage).not.toHaveBeenCalled();
    expect(ctx.markStudioDocumentChanged).not.toHaveBeenCalled();
    expect(ctx.setError).toHaveBeenCalledExactlyOnceWith("이미지 레이어끼리만 확장 블렌드로 합칠 수 있어요.");
    const picked = context({ selected: line, selectedId: "line" }, [image("base"), line]);
    await createStudioLayerOperations(picked).applyExtendedBlendMergeDown();
    expect(picked.setError).not.toHaveBeenCalled();
  });
});

describe("레이어 패널의 병합", () => {
  const solid = (id: string, color: StudioPixel) => (pictures as StudioTestPictures).set(id, studioTestPicture(WIDTH, HEIGHT, () => color));
  const corner = () => [...readStudioTestCanvas(encoded.at(-1)!).slice(0, 4)];
  async function merge(elements: El[], overrides: Partial<StudioLayerOperationsContext>, action: "merge-down" | "merge-selected" | "flatten-visible") {
    const ctx = context(overrides, elements);
    createStudioLayerOperations(ctx).handleLayerNavigatorAction(action === "merge-down" ? { type: action, id: elements.at(-1)!.id }
      : action === "merge-selected" ? { type: action, ids: elements.map(({ id }) => id) } : { type: action });
    await vi.waitFor(() => expect(ctx.commit).toHaveBeenCalled());
    return ctx.commit.mock.calls[0]?.[0]?.[0];
  }

  it.each(["merge-down", "merge-selected", "flatten-visible"] as const)("%s: 위 레이어를 자기 모드로 얹고 아래 레이어의 모드를 남긴다", async (action) => {
    solid("base", [200, 100, 50, 255]);
    solid("top", [100, 200, 255, 255]);
    const merged = await merge([image("base", { blendMode: "screen" }), image("top", { blendMode: "linear-burn" })], {}, action);
    expect(corner()).toEqual([45, 45, 50, 255]);
    expect(merged).toMatchObject({ blendMode: "screen", name: "이미지 병합" });
  });

  it("반전은 페이지의 종이까지 뒤집고, 폴더 안에서는 빈 자리가 흰색이 된다", async () => {
    solid("base", [0, 0, 0, 0]);
    solid("top", [9, 9, 9, 255]);
    const elements = [image("base", { y: 30 }), image("top", { y: 30, blendMode: "invert" })];
    const page = (extra: object) => ({ activePage: { id: "page", elements, bg: "#ffcc00", bgGrad: null, canvasH: 60, ...extra } });
    await merge(elements, page({}), "merge-down");
    expect(corner()).toEqual([0, 51, 255, 255]);
    await merge(elements, page({ bgGrad: ["#000000", "#ffffff"] }), "merge-down");
    // 위에서 아래로 번지는 종이의 딱 가운데다.
    expect(Math.abs(corner()[0]! - 126)).toBeLessThanOrEqual(2);
    const groups = [{ ...createLayerGroup("folder", "폴더"), compositePath: [{ id: "sheet" }] }];
    await merge(elements.map((element) => ({ ...element, groupId: "folder" })), { ...page({}), groups }, "merge-down");
    expect(corner()).toEqual([255, 255, 255, 255]);
  });
  it.each(["tone", "main-line"] as const)("%s: refuses a valid bound six-pass merge before any mutation", async (role) => {
    const source = role === "tone" ? `bg3d-lt-artifact://sha256/${"b".repeat(64)}` : `studio-opfs-cas:sha256:${"b".repeat(64)}`;
    const reference = { kind: "bg3d-sixpass-bundle" as const, bundleId: "bundle", renderRevisionId: "revision", manifestHash: `sha256:${"a".repeat(64)}` as const, role, elementId: "native" };
    const pair = [image("base"), image("native", { src: source, blendMode: "destination-out", groupId: "native-group", bg3dLtBundleReference: reference,
      bg3dLtBundleId: reference.bundleId, bg3dLtRole: role, bg3dLtRenderMode: "separated" })];
    const groups = [createLayerGroup("native-group", "native")];
    const ctx = context({ groups }, pair);
    await createStudioLayerOperations(ctx).commitLayerMergePlan(planStudioLayerMergeDown({ items: pair, groups, selectedId: "native" }));
    expect(ctx.commit).not.toHaveBeenCalled();
    expect(ctx.markStudioDocumentChanged).not.toHaveBeenCalled();
    expect(ctx.beginLiveResourceEditAsync).not.toHaveBeenCalled();
    expect(encoded).toHaveLength(0);
    expect(ctx.setError).toHaveBeenCalledWith(expect.stringContaining("정적 복사본"));
    expect(pair[1]).toMatchObject({ src: source, blendMode: "destination-out", bg3dLtBundleReference: reference });
  });

  it("merges an ordinary imported destination-out image as live source-over and leaves input unchanged", async () => {
    solid("base", [255, 0, 0, 255]);
    solid("top", [0, 0, 255, 255]);
    const pair = [image("base"), image("top", { blendMode: "destination-out" })];
    const merged = await merge(pair, {}, "merge-down");
    expect(corner()).toEqual([0, 0, 255, 255]);
    expect(merged?.blendMode).toBeUndefined();
    expect(pair[1]).toMatchObject({ src: "top", blendMode: "destination-out" });
  });

});

describe("합친 레이어의 밑그림 표시", () => {
  const draft = { layerRole: "rough" as const };
  const merged = async (patches: readonly Partial<ImageEl>[], extended: boolean) => {
    const base = context();
    const elements = base.elements.map((element, index) => ({ ...element, ...patches[index] }));
    const ctx = { ...base, elements, groups: [{ id: "folder", name: "밑그림 (인쇄 제외)" }], elementById: new Map(elements.map((element) => [element.id, element])), selected: elements[1]! };
    const operations = createStudioLayerOperations(ctx);
    if (extended) await operations.applyExtendedBlendMergeDown();
    else await operations.commitLayerMergePlan(planStudioLayerMergeDown({ items: elements, groups: ctx.groups, selectedId: "top" }));
    const next = ctx.commit.mock.calls[0]?.[0];
    expect(next).toHaveLength(1);
    return next![0]!.layerRole;
  };

  it.each([["합치기", false], ["확장 블렌드 합치기", true]])("%s: 밑그림끼리 합친 그림은 밑그림으로 남고, 섞이면 역할을 정하지 않는다", async (_name, extended) => {
    expect(await merged([draft, draft], extended)).toBe("rough");
    expect(await merged([draft, { layerRole: "storyboard" }], extended)).toBe("storyboard");
    expect(await merged([{ groupId: "folder" }, { groupId: "folder" }], extended)).toBe("rough");
    expect(await merged([draft, {}], extended)).toBeUndefined();
    expect(await merged([draft, { layerRole: "lineart" }], extended)).toBeUndefined();
  });

  it("획처럼 폴더로 묶어 합치는 것도, 밑그림 폴더에서 나오면서 밑그림 표시를 잃지 않는다", async () => {
    const stroke = (id: string, extra: object = {}) => ({ id, type: "draw", kind: "freehand", mode: "pen", points: [0, 0, 9, 9], stroke: "#111111", strokeWidth: 2, groupId: "folder", ...extra }) as unknown as ImageEl;
    const elements = [stroke("one"), stroke("two", { layerRole: "lineart" })];
    const ctx = { ...context(), elements, groups: [{ id: "folder", name: "Rough (not printed)" }], elementById: new Map(elements.map((element) => [element.id, element])), selected: elements[1]!, selectedId: "two" };
    await createStudioLayerOperations(ctx).commitLayerMergePlan(planStudioLayerMergeDown({ items: elements, groups: ctx.groups, selectedId: "two" }));
    const next = ctx.updateActivePage.mock.calls[0]?.[0] as { elements: ImageEl[] };
    expect(next.elements.map(({ groupId, layerRole }) => [groupId === "folder", layerRole])).toEqual([[false, "rough"], [false, "lineart"]]);
  });
});
