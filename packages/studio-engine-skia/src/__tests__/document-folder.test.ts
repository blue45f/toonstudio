// @vitest-environment jsdom
/** 합성 폴더를 한 장으로 합쳐 얹는지, 실제 CanvasKit이 그린 픽셀로 본다. GPU 대신 메모리에 그리는 화면을 쓴다. */
import { beforeAll, describe, expect, it, vi } from "vitest";

import { addedSkiaDocumentItems, everySkiaDocumentItem } from "../document-folder";
import { createSkiaDocumentRenderer } from "../document-renderer";
import { loadCanvasKitNode } from "../node/index";

import type { SkiaDocumentFolder, SkiaDocumentItem } from "../document-contract";
import type { CanvasKit, Surface } from "canvaskit-wasm";

const SIZE = 40;
let ck: CanvasKit;
beforeAll(async () => { ck = await loadCanvasKitNode(); });

const RED = { r: 1, g: 0, b: 0, a: 1 };
const BLUE = { r: 0, g: 0, b: 1, a: 1 };
const GRAY = { r: 0.5, g: 0.5, b: 0.5, a: 1 };
/** 가운데에 큰 점 하나를 찍는다. */
const dot = (id: string, color = RED, { x = 20, radius = 30, erase = false, opacity = 1 } = {}): SkiaDocumentItem =>
  ({ id, revision: {}, ink: { dabs: new Float32Array([x, 20, radius]), color, opacity, union: true, erase } });
const folder = (id: string, items: readonly SkiaDocumentItem[], extra: Partial<SkiaDocumentFolder> = {}): SkiaDocumentItem =>
  ({ id, revision: {}, folder: { items, blendMode: "source-over", opacity: 1, ...extra } });

function open() {
  let surface: Surface | null = null;
  const context = { setResourceCacheLimitBytes: vi.fn(), getResourceCacheUsageBytes: () => 0, delete: vi.fn(), releaseResourcesAndAbandonContext: vi.fn() };
  const memory = Object.assign(Object.create(ck) as CanvasKit, {
    GetWebGLContext: () => 1, MakeWebGLContext: () => context, deleteContext: vi.fn(), setCurrentContext: () => true,
    MakeOnScreenGLSurface: (_context: unknown, width: number, height: number) => { surface = ck.MakeSurface(width, height); return surface; },
  });
  const renderer = createSkiaDocumentRenderer(document.createElement("canvas"), { loadCanvasKit: async () => memory });
  const show = async (items: readonly SkiaDocumentItem[]) => {
    const receipt = await renderer.present({
      revision: {}, items, width: SIZE, height: SIZE, dpr: 1, documentWidth: SIZE, documentHeight: SIZE,
      camera: { scaleX: 1, scaleY: 1, rotation: 0, offsetX: 0, offsetY: 0 },
    });
    if (receipt.status !== "presented") throw new Error("reason" in receipt ? receipt.reason : receipt.status);
    return receipt.stats;
  };
  const pixel = (x = 20, y = 20): number[] => {
    const shot = surface!.makeImageSnapshot();
    const read = shot.readPixels(x, y, { width: 1, height: 1, colorType: ck.ColorType.RGBA_8888, alphaType: ck.AlphaType.Unpremul, colorSpace: ck.ColorSpace.SRGB })!;
    shot.delete();
    return [...read] as number[];
  };
  return { renderer, show, pixel };
}

describe("GPU 화면의 합성 폴더", () => {
  it("폴더 안에서 지우면 폴더의 그림만 지워지고 아래 그림이 보인다", async () => {
    const page = open();
    await page.show([dot("채색", BLUE), folder("선화", [dot("선"), dot("지우개", RED, { radius: 5, erase: true })])]);
    expect(page.pixel()).toEqual([0, 0, 255, 255]);
    expect(page.pixel(34)).toEqual([255, 0, 0, 255]);
    // 폴더로 묶지 않으면 아래까지 지워진다.
    await page.show([dot("채색", BLUE), dot("선"), dot("지우개", RED, { radius: 5, erase: true })]);
    expect(page.pixel()[3]).toBe(0);
    page.renderer.dispose();
  });

  it("폴더의 혼합 모드와 불투명도는 완성한 한 장에 한 번만 걸린다", async () => {
    const page = open();
    // 폴더 안에서 겹친 회색 둘은 회색 한 장이고, 그 한 장이 파랑에 곱해진다.
    await page.show([dot("아래", BLUE), folder("그림자", [dot("하나", GRAY), dot("둘", GRAY)], { blendMode: "multiply" })]);
    expect(page.pixel()[2]).toBeGreaterThan(120);
    expect(page.pixel()[2]).toBeLessThan(135);
    await page.show([dot("아래", BLUE), folder("반투명", [dot("셋"), dot("넷")], { opacity: 0.5 })]);
    expect(Math.abs(page.pixel()[0]! - 128)).toBeLessThanOrEqual(2);
    page.renderer.dispose();
  });

  it("겹친 폴더는 안쪽부터 합친다", async () => {
    const page = open();
    await page.show([dot("아래", BLUE), folder("바깥", [dot("바탕", GRAY), folder("안", [dot("선"), dot("지우개", RED, { radius: 5, erase: true })])])]);
    expect(page.pixel()[0]).toBeGreaterThan(120);
    expect(page.pixel()[0]).toBeLessThan(135);
    page.renderer.dispose();
  });

  it("맨 위 폴더에 덧칠한 획만 새로 그려도, 처음부터 다시 그린 것과 같다", async () => {
    const [below, line, erased] = [dot("채색", BLUE), dot("선"), dot("지우개", RED, { radius: 8, erase: true })];
    const more = dot("덧칠", GRAY, { x: 22, radius: 6, opacity: 0.6 });
    const quick = open();
    await quick.show([below, folder("선화", [line, erased])]);
    const stats = await quick.show([below, folder("선화", [line, erased, more])]);
    expect(stats).toMatchObject({ presentation: "append", paintedItems: 1 });
    const full = open();
    expect(await full.show([below, folder("선화", [line, erased, more])])).toMatchObject({ presentation: "full", paintedItems: 4 });
    for (const x of [16, 20, 22, 26, 34]) quick.pixel(x).forEach((value, channel) => expect(Math.abs(value - full.pixel(x)[channel]!)).toBeLessThanOrEqual(1));
    quick.renderer.dispose();
    full.renderer.dispose();
  });

  it("되돌리면 폴더를 새로 묶었어도 앞서 그린 화면을 다시 쓴다", async () => {
    const page = open();
    const [below, line, more] = [dot("채색", BLUE), dot("선"), dot("지우개", RED, { radius: 5, erase: true })];
    await page.show([below, folder("선화", [line])]);
    expect(await page.show([below, folder("선화", [line, more])])).toMatchObject({ presentation: "full" });
    expect(await page.show([below, folder("선화", [line])])).toMatchObject({ presentation: "restored" });
    expect(page.pixel()).toEqual([255, 0, 0, 255]);
    page.renderer.dispose();
  });

  it("폴더 밖의 획을 보태도 폴더 안의 그림을 다시 만들지 않고, 쓰지 않는 그림은 버린다", async () => {
    const page = open();
    const kept = folder("선화", [dot("선"), dot("다른 선")]);
    await page.show([kept, dot("위")]);
    expect(await page.show([dot("아래"), kept, dot("위")])).toMatchObject({ compiledItems: 2 });
    expect(await page.show([kept])).toMatchObject({ compiledItems: 0, cachedItems: 3 });
    page.renderer.dispose();
  });

  it("같은 이름이 폴더 안팎에 있거나 설정이 잘못된 폴더는 그리지 않는다", async () => {
    const reject = async (items: readonly SkiaDocumentItem[], reason: string) => {
      const page = open();
      await expect(page.show(items)).rejects.toThrow(reason);
      page.renderer.dispose();
    };
    await reject([dot("선"), folder("선화", [dot("선")])], "Invalid GPU document item");
    await reject([folder("선화", [], { opacity: 2 })], "Invalid GPU document folder");
    await reject([folder("선화", [], { blendMode: "darker" as never })], "Invalid GPU document folder");
  });
});

describe("덧그릴 수 있는 항목", () => {
  const line = dot("선");
  const added = (items: readonly SkiaDocumentItem[], painted: readonly SkiaDocumentItem[]) => addedSkiaDocumentItems(items, painted)?.map(({ id }) => id) ?? null;

  it("맨 위에 보탠 것과, 맨 위의 평범한 폴더에 칠한 것만 덧그린다", () => {
    expect(added([line, dot("새 획")], [line])).toEqual(["새 획"]);
    expect(added([folder("폴더", [line, dot("새 획")])], [folder("폴더", [line])])).toEqual(["새 획"]);
    expect(added([folder("바깥", [folder("안", [line, dot("새 획")])])], [folder("바깥", [folder("안", [line])])])).toEqual(["새 획"]);
  });

  it("지우거나, 섞이거나, 위에 다른 것이 있으면 처음부터 다시 그린다", () => {
    const eraser = dot("지우개", RED, { erase: true });
    const over = dot("위");
    expect(added([folder("폴더", [line, eraser])], [folder("폴더", [line])])).toBeNull();
    expect(added([folder("폴더", [line, dot("새 획")], { blendMode: "multiply" })], [folder("폴더", [line], { blendMode: "multiply" })])).toBeNull();
    expect(added([folder("폴더", [line, dot("새 획")], { opacity: 0.5 })], [folder("폴더", [line], { opacity: 0.5 })])).toBeNull();
    expect(added([folder("폴더", [line, dot("새 획")]), over], [folder("폴더", [line]), over])).toBeNull();
    expect(added([folder("다른 폴더", [line, dot("새 획")])], [folder("폴더", [line])])).toBeNull();
    expect(added([folder("폴더", [dot("고친 선"), dot("새 획")])], [folder("폴더", [line])])).toBeNull();
  });

  it("폴더 안의 항목까지 차례대로 늘어놓는다", () => {
    expect(everySkiaDocumentItem([line, folder("바깥", [folder("안", [dot("속")]), dot("곁")])]).map(({ id }) => id)).toEqual(["선", "바깥", "안", "속", "곁"]);
  });
});
