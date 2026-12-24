// @vitest-environment jsdom
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { STUDIO_BLEND_MODE_IDS } from "@toonstudio/contracts/studio-blend-mode";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { drawStudioTestPage, studioPixelDifferences, studioRandomBytes, studioTestImage, studioTestPicture, type StudioTestPictures } from "../__fixtures__/studio-dom-page-pixels.test-support";
import { blendExtended, isStudioExtendedBlendModeId } from "../studio-extended-blend";
import { studioKonvaRuntime } from "../render/studio-konva-runtime";
import { rememberStudioDecodedPicture, clearStudioRasterPictureStore } from "../render/studio-raster-picture-store";
import type { El, ImageEl } from "../studio-element-model";
import type { StudioPixel } from "../__fixtures__/studio-konva-pixels.test-support";

import { readStudioExportedPage } from "../__fixtures__/studio-exported-page-pixels.test-support";

import type { LayerGroup } from "../layer/layers";
import type { ThumbElement } from "../studio-page-thumbs";
import type { StudioCompositeFolder } from "@toonstudio/contracts/studio-composite-folder";

const SIZE = 100;
const stroke = (id: string, groupId: string, color: string, points: number[], mode: "pen" | "eraser" = "pen"): ThumbElement =>
  ({ id, type: "draw", kind: "freehand", mode, groupId, points, stroke: color, strokeWidth: 20, x: 0, y: 0, opacity: 1 }) as ThumbElement;
const color = stroke("채색", "color", "#0000ff", [10, 50, 90, 50]);
const line = stroke("선화", "line", "#ff0000", [10, 50, 90, 50]);
const eraser = stroke("지우개", "line", "#000000", [50, 40, 50, 60], "eraser");

/** 미리보기를 그리고, 자리마다 색을 읽는다. */
async function preview(folder: Omit<StudioCompositeFolder, "id"> | null, elements: ThumbElement[]) {
  const groups: LayerGroup[] = [{ id: "color", name: "채색" }, { id: "line", name: "선화", ...(folder ? { compositePath: [{ id: "folder", ...folder }] } : {}) }];
  const { at } = await readStudioExportedPage({ id: "page", bg: "#ffffff", canvasH: SIZE, elements, groups }, { width: SIZE, height: SIZE });
  return (x: number) => at(x, 50).slice(0, 3);
}

describe("내보내기 창의 미리보기", () => {
  it("지우개를 쓴 레이어는 실제 결과처럼 그 레이어만 지워 보인다", async () => {
    const at = await preview({}, [color, line, eraser]);
    expect(at(50)).toEqual([0, 0, 255]);
    expect(at(25)).toEqual([255, 0, 0]);
  });

  it("폴더로 합치지 않은 레이어의 지우개는 아래까지 지운다", async () => {
    expect((await preview(null, [color, line, eraser]))(50)).toEqual([255, 255, 255]);
  });

  it("폴더의 혼합 모드와 불투명도를 완성한 한 장에 건다", async () => {
    expect((await preview({ blendMode: "multiply" }, [color, line]))(25)).toEqual([0, 0, 0]);
    const [red = 0, , blue = 0] = (await preview({ opacity: 0.5 }, [color, line]))(25);
    expect(Math.abs(red - 128)).toBeLessThanOrEqual(2);
    expect(Math.abs(blue - 128)).toBeLessThanOrEqual(2);
  });
});

describe("내보내기 창의 미리보기에서 글과 컷", () => {
  /** 원고 100×100을 그대로 그려, 네모 안에서 가장 어두운 자리의 테두리를 잰다. */
  const drawn = async (elements: readonly Record<string, unknown>[]) => {
    const page = { id: "page", bg: "#ffffff", canvasH: SIZE, elements: elements as unknown as ThumbElement[] };
    const { data } = await readStudioExportedPage(page, { width: SIZE, height: SIZE });
    let [left, top, right, bottom] = [SIZE, SIZE, -1, -1];
    for (let y = 0; y < SIZE; y += 1) for (let x = 0; x < SIZE; x += 1) {
      if (data[(y * SIZE + x) * 4]! > 128) continue;
      [left, top, right, bottom] = [Math.min(left, x), Math.min(top, y), Math.max(right, x), Math.max(bottom, y)];
    }
    return { left, top, right, bottom };
  };
  // jsdom's optional native canvas does not provide a guaranteed Korean system font on CI.
  // The repository's actual bundled subset includes 글; retain real Korean glyph geometry.
  const font = "StudioPreviewKoreanFixture";
  const canvas = createRequire(createRequire(import.meta.url).resolve("jsdom"))("@napi-rs/canvas") as {
    GlobalFonts: { registerFromPath(path:string,family:string): unknown };
  };
  expect(canvas.GlobalFonts.registerFromPath(resolve("apps/web/public/fonts/business-plan-noto-sans-kr-bold-subset.ttf"),font)).toBeTruthy();
  const words = { id: "t", type: "text", text: "글글글글", x: 10, y: 10, width: 400, fontSize: 16, fill: "#000000", rotation: 0, font };

  it("세로쓰기는 열로 세우고, 장평을 준 글자는 좁히고, 돌린 글자는 돌려 그린다", async () => {
    const flat = await drawn([words]);
    expect(flat.right - flat.left).toBeGreaterThan(flat.bottom - flat.top);
    const upright = await drawn([{ ...words, vertical: true, width: 80 }]);
    expect(upright.bottom - upright.top).toBeGreaterThan(upright.right - upright.left);
    const narrow = await drawn([{ ...words, textHorizontalRatio: 50 }]);
    expect((narrow.right - 10) / (flat.right - 10)).toBeCloseTo(0.5, 1);
    const turned = await drawn([{ ...words, x: 60, rotation: 90 }]);
    expect(turned.bottom - turned.top).toBeGreaterThan(turned.right - turned.left);
  });

  it("컷 안의 그림을 컷 모양대로 자른다", async () => {
    const panel = { id: "f", type: "frame", x: 20, y: 20, width: 40, height: 40, strokeWidth: 0 };
    // 캔버스는 획을 1px보다 가늘게 긋지 않는다. 자른 자리만 보도록 테두리를 비운다.
    const ink = { id: "d", type: "draw", kind: "rect", points: [25, 30, 75, 50], fill: "#000000", stroke: "transparent", strokeWidth: 0 };
    expect(await drawn([panel, ink])).toEqual({ left: 25, top: 30, right: 59, bottom: 49 });
  });
});

describe("내보내기 창의 미리보기에 보이는 혼합 모드", () => {
  /** 반전은 캔버스가 아직 그리지 못해, 화면 대신 식과 견준다. */
  const CANVAS_MODES = STUDIO_BLEND_MODE_IDS.filter((mode) => mode !== "invert");
  const SIDE = 100;
  const PAPER: StudioPixel = [240, 200, 120, 255];
  const paper = `rgb(${PAPER.slice(0, 3).join()})`;
  const byte = studioRandomBytes(17);
  /** 넷에 하나는 불투명하고, 넷에 하나는 비어 있다. */
  const mixed = (): StudioPixel => [byte(), byte(), byte(), [255, 0, byte(), byte()][byte() & 3] ?? 0];
  const pictures: StudioTestPictures = new Map(["base", "top", "light"].map((id) => [id, studioTestPicture(SIDE, SIDE, mixed)]));
  const srcOf = (id: string) => "data:image/png;base64," + btoa(id);
  beforeEach(() => {
    for (const [id, canvas] of pictures) {
      rememberStudioDecodedPicture(srcOf(id), Object.assign(canvas, { complete: true, naturalWidth: SIDE, naturalHeight: SIDE }) as unknown as HTMLImageElement);
    }
    vi.stubGlobal("Image", class { complete = true; naturalWidth = SIDE; naturalHeight = SIDE; src = ""; });
  });
  afterEach(() => { vi.unstubAllGlobals(); clearStudioRasterPictureStore(); });
  const image = (id: string, extra: Partial<ImageEl> = {}): El => studioTestImage(id, { src: srcOf(id), width: SIDE, height: SIDE, ...extra });
  const folder = (id: string, ...compositePath: readonly StudioCompositeFolder[]): LayerGroup => ({ id, name: id, compositePath });

  async function previewOf(elements: readonly unknown[], { groups = [], transparent = false }: { readonly groups?: LayerGroup[]; readonly transparent?: boolean } = {}) {
    return (await readStudioExportedPage({ id:"page",bg:paper,canvasH:SIDE,elements:elements as readonly ThumbElement[],groups },{width:SIDE,height:SIDE,exportTransparent:transparent})).data;
  }
  /** 문서 레이어의 그림을 종이에 얹은 색. */
  const overPaper = (page: ArrayLike<number>) => Array.from({ length: page.length }, (_, index) => {
    const alpha = (page[index - (index % 4) + 3] ?? 0) / 255;
    return index % 4 === 3 ? 255 : (page[index] ?? 0) * alpha + PAPER[(index % 4) as 0 | 1 | 2] * (1 - alpha);
  });
  function expectClose(actual: ArrayLike<number>, wanted: ArrayLike<number>) {
    const differences = studioPixelDifferences(actual, wanted);
    expect(differences.reduce((sum, difference) => sum + difference, 0) / differences.length).toBeLessThan(1.2);
    // 반투명한 색은 캔버스가 알파를 곱해 8비트로 쥐므로 식의 문턱에 걸린 화소 몇 개는 갈린다.
    expect(differences.filter((difference) => difference > 4).length / differences.length).toBeLessThan(0.015);
  }
  const onScreen = (elements: readonly El[], groups: readonly LayerGroup[] = []) => drawStudioTestPage(elements, new Map([...pictures].map(([id, canvas]) => [srcOf(id), canvas])), { width: SIDE, height: SIDE, groups });

  it.each(CANVAS_MODES)("%s: 요소를 화면처럼 아래 그림과만 섞고, 종이와는 섞지 않는다", async (mode) => {
    const elements = [image("base", { opacity: 0.8 }), image("top", { opacity: 0.9, blendMode: mode })];
    expectClose(await previewOf(elements), overPaper(onScreen(elements)));
    expectClose(await previewOf(elements, { transparent: true }), onScreen(elements));
  });

  it.each(CANVAS_MODES)("%s: 폴더는 안에서 먼저 섞은 한 장을 자기 모드로 얹는다", async (mode) => {
    const elements = [image("base"), image("top", { groupId: "color" }), image("light", { groupId: "color", blendMode: "divide" })];
    const groups = [folder("color", { id: "sheet", blendMode: mode, opacity: 0.7 })];
    expectClose(await previewOf(elements, { groups }), overPaper(onScreen(elements, groups)));
  });

  it("화면이 보통으로 그리는 이름이 적혀 있으면 보통으로 그린다", async () => {
    for (const blendMode of ["destination-out", "marker", "normal", "no-such-mode", ""]) {
      const single = [image("base"), image("top", { opacity: 0.6, blendMode })];
      expectClose(await previewOf(single), overPaper(onScreen(single)));
      expectClose(await previewOf(single), overPaper(onScreen(single.map((element) => ({ ...element, blendMode: undefined })))));
      // 한 장으로 합친 묶음과 폴더에는 지우기도 그대로 걸린다.
      const run = [image("base"), image("top", { blendMode }), image("light", { clipBelow: true, blendMode })];
      expectClose(await previewOf(run), overPaper(onScreen(run)));
      const inside = [image("base"), image("top", { groupId: "color" })];
      const groups = [folder("color", { id: "sheet", blendMode: blendMode || "normal" })];
      expectClose(await previewOf(inside, { groups }), overPaper(onScreen(inside, groups)));
    }
  });

  it.each(CANVAS_MODES)("%s: 클리핑한 레이어와 폴더는 기준의 모양 안에만 섞이고, 묶음은 기준의 모드로 얹힌다", async (mode) => {
    const shaded = [image("base"), image("light"), image("top", { clipBelow: true, blendMode: mode, opacity: 0.8 })];
    expectClose(await previewOf(shaded), overPaper(onScreen(shaded)));
    const based = [image("base"), image("light", { blendMode: mode }), image("top", { clipBelow: true })];
    expectClose(await previewOf(based), overPaper(onScreen(based)));
    const elements = [image("base"), image("light"), image("top", { groupId: "color" })];
    const groups = [folder("color", { id: "sheet", clipBelow: true, blendMode: mode, opacity: 0.7 })];
    expectClose(await previewOf(elements, { groups }), overPaper(onScreen(elements, groups)));
  });

  it("클리핑은 보통 모드에서도, 폴더 안에서도, 폴더를 기준으로도 화면과 같다", async () => {
    const top = image("top", { clipBelow: true });
    for (const [elements, groups] of [
      [[image("base"), top], []],
      [[image("base", { groupId: "color" }), { ...top, groupId: "color" }, image("light")], [folder("color", { id: "sheet", opacity: 0.6 })]],
      [[image("base", { groupId: "color" }), top], [folder("color", { id: "sheet", blendMode: "screen" })]],
      // 다른 그룹의 클리핑한 레이어가 기준이면 묶음이 끊기고, 그 레이어의 모양으로 잘린다.
      [[image("base", { groupId: "a" }), image("light", { groupId: "a", clipBelow: true }), { ...top, groupId: "b" }], [{ id: "a", name: "가" }, { id: "b", name: "나" }]],
      // 기준을 숨겼거나 기준이 없으면 자르지 않는다.
      [[image("light"), image("base", { hidden: true }), top], []],
      [[top], []],
    ] as readonly [El[], LayerGroup[]][]) {
      const shown = elements.filter(({ hidden }) => !hidden);
      const wanted = elements.length === shown.length ? onScreen(elements, groups) : onScreen(shown.map((element) => ({ ...element, clipBelow: undefined })), groups);
      expectClose(await previewOf(elements, { groups }), overPaper(wanted));
    }
  });

  /** 붉고 굵은 선. */
  const line = (id: string, points: number[], extra: object = {}) =>
    ({ id, type: "draw", kind: "freehand", mode: "pen", points, stroke: "#ff0000", strokeWidth: 20, opacity: 1, ...extra });

  it("지우개 바로 위에 클리핑한 레이어는 화면처럼 보이지 않는다. 지우개 획에는 자를 모양이 없다", async () => {
    const drawn = await previewOf([line("ink", [4, 24, 44, 24]), line("eraser", [24, 4, 24, 44], { mode: "eraser", strokeWidth: 10 }), line("shade", [4, 24, 44, 24], { stroke: "#0000ff", strokeWidth: 40, clipBelow: true })]);
    const at = (x: number, y: number) => [...drawn.slice((y * SIDE + x) * 4, (y * SIDE + x) * 4 + 3)];
    expect([at(10, 40), at(10, 24), at(24, 24)]).toEqual([PAPER.slice(0, 3), [255, 0, 0], PAPER.slice(0, 3)]);
  });

  it("클리핑한 지우개 획은 화면처럼 아무것도 지우지 않는다. 자를 기준을 숨기면 보통 지우개다", async () => {
    const pageWith = (extra: object) => [line("ink", [4, 24, 44, 24], extra), line("eraser", [24, 4, 24, 44], { mode: "eraser", strokeWidth: 10, clipBelow: true })];
    const middleOf = async (elements: readonly object[]) => [...(await previewOf(elements as never)).slice((24 * SIDE + 24) * 4, (24 * SIDE + 24) * 4 + 3)];
    expect(await middleOf(pageWith({}))).toEqual([255, 0, 0]);
    expect(await middleOf([line("floor", [4, 24, 44, 24]), ...pageWith({ hidden: true })])).toEqual(PAPER.slice(0, 3));
  });

  it("보통만 있으면 종이에 바로 그리고, 숨긴 것의 모드 때문에 그림이 달라지지 않는다", async () => {
    const elements = [image("base"), image("top")];
    const stages = studioKonvaRuntime.stages.length;
    const create = vi.spyOn(document,"createElement");
    const count = () => create.mock.calls.filter(([tag]) => tag === "canvas").length;
    try {
      const plain = await previewOf(elements);
      const baseline = count();
      expect(await previewOf([...elements, image("light", { hidden: true, blendMode: "multiply" })])).toEqual(plain);
      expect(count()-baseline).toBe(baseline);
      expect(studioKonvaRuntime.stages.length).toBe(stages);
    } finally { create.mockRestore(); }
  });

  /** 화면을 다시 그리지 않고, 획만 그린 그림을 바탕과 섞어 견준다. */
  const strokes = {
    "굵은 획": { points: [6, 40, 30, 8, 47, 30], strokeWidth: 9 },
    "종이 밖으로 나간 획": { points: [-20, 10, 70, 30], strokeWidth: 12 },
    "한 점": { points: [20, 20], strokeWidth: 15 },
    "뾰족한 도형": { kind: "star", points: [8, 6, 40, 42], strokeWidth: 4, fill: "#30a0ff" },
    "필압이 있는 획": { points: [6, 6, 20, 30, 40, 12], strokeWidth: 10, pressures: [0.2, 1, 0.4], outlineStroke: { engine: "croquis-capsule-outline" } },
  };
  it.each(Object.entries(strokes))("%s: 획이 닿는 자리를 빠짐없이 섞는다", async (_name, shape) => {
    const drawn = { id: "line", type: "draw", kind: "freehand", mode: "pen", stroke: "#c04080", opacity: 0.8, ...shape };
    const [below, alone] = [await previewOf([image("base")], { transparent: true }), await previewOf([drawn], { transparent: true })];
    const sheet = (data: Uint8ClampedArray) => ({ data, width: SIDE, height: SIDE });
    for (const mode of ["linear-burn", "subtract"].filter(isStudioExtendedBlendModeId)) {
      const wanted = blendExtended(sheet(below), sheet(alone), mode, 1).data;
      // 둥근 가장자리의 옅은 화소는 장의 어디에 그리느냐에 따라 조금 다르다. 잘린 획이면 수십 단계가 다르다.
      expect(Math.max(...studioPixelDifferences(await previewOf([image("base"), { ...drawn, blendMode: mode }], { transparent: true }), wanted))).toBeLessThanOrEqual(12);
    }
  });

  it("종이 밖에만 있는 획은 다른 획의 결과를 바꾸지 않는다", async () => {
    const line = (index: number) => ({ id: `line-${index}`, type: "draw", kind: "freehand", mode: "pen", points: [index, 4, index + 8, 30], stroke: "#c04080", strokeWidth: 3, blendMode: index % 2 ? "divide" : "screen" });
    const elements = [image("base"), ...Array.from({ length: 30 }, (_, index) => line(index))];
    const stages = studioKonvaRuntime.stages.length;
    const plain = await previewOf(elements);
    expect(studioKonvaRuntime.stages.length).toBe(stages);
    expect(await previewOf([elements[0], { ...line(31), points: [-90, -90, -80, -80] }, ...elements.slice(1)])).toEqual(plain);
    expect(studioKonvaRuntime.stages.length).toBe(stages);
  });

  it("모드가 걸린 레이어를 지우개로 지우면 그 자리에는 종이가 보인다", async () => {
    const line = (id: string, points: number[], extra: object = {}) => ({ id, type: "draw", kind: "freehand", mode: "pen", points, stroke: "#ff0000", strokeWidth: 10, opacity: 1, ...extra });
    const elements = [line("ink", [4, 24, 44, 24], { blendMode: "multiply" }), line("eraser", [24, 4, 24, 44], { mode: "eraser", blendMode: "multiply" })];
    const drawn = await previewOf(elements);
    const at = (x: number, y: number) => [...drawn.slice((y * SIDE + x) * 4, (y * SIDE + x) * 4 + 4)];
    expect(at(24, 24)).toEqual(PAPER);
    expect(at(10, 24)).toEqual([255, 0, 0, 255]);
  });

  // Reserved invert is readable, but the actual editor/preview renderer displays source-over.
  it.each(CANVAS_MODES.filter(mode=>mode!=="source-over"))("%s: 실제 미리보기 레이어와 폴더 모두 보통 합성과 다른 그림을 남긴다", async mode => {
    const layer=[image("base"),image("top",{blendMode:mode})];
    const group=[image("base"),image("top",{groupId:"color"})];
    const layerPlain=await previewOf(layer.map(el=>({...el,blendMode:undefined})));
    expect((await previewOf(layer)).some((value,index)=>value!==layerPlain[index])).toBe(true);
    const folderPlain=await previewOf(group,{groups:[folder("color",{id:"sheet"})]});
    expect((await previewOf(group,{groups:[folder("color",{id:"sheet",blendMode:mode})]})).some((value,index)=>value!==folderPlain[index])).toBe(true);
  });
  it("예약된 반전은 저장된 원고를 바꾸지 않고 화면과 같은 보통 합성으로 보인다", async () => {
    const elements = [image("base"), image("top", { opacity: 0.6, blendMode: "invert" })];
    expectClose(await previewOf(elements), await previewOf(elements.map(el => ({ ...el, blendMode: undefined }))));
    const grouped = [image("base"), image("top", { groupId: "flash" })];
    expectClose(await previewOf(grouped, { groups: [folder("flash", { id: "sheet", blendMode: "invert", opacity: 0.6 })] }),
      await previewOf(grouped, { groups: [folder("flash", { id: "sheet", opacity: 0.6 })] }));
    expect(elements[1]?.blendMode).toBe("invert");
  });
  it.each(["tone", "main-line", "ordinary"] as const)("%s: actual editor tree and offscreen output agree on destination-out", async (role) => {
    const source = role === "tone" ? `bg3d-lt-artifact://sha256/${"b".repeat(64)}`
      : role === "main-line" ? `studio-opfs-cas:sha256:${"b".repeat(64)}` : srcOf("ordinary-native-lookalike");
    const lowerSrc = srcOf("safe-lower");
    const lower = studioTestPicture(SIDE,SIDE,()=>[255,0,0,255]);
    const upper = studioTestPicture(SIDE,SIDE,()=>[0,0,255,255]);
    const remember = (src:string,canvas:HTMLCanvasElement) => rememberStudioDecodedPicture(src,Object.assign(canvas,{complete:true,naturalWidth:SIDE,naturalHeight:SIDE}) as unknown as HTMLImageElement);
    expect(remember(lowerSrc,lower)).toBe(true);
    if(role==="ordinary") expect(remember(source,upper)).toBe(true);
    const picturesForTest:StudioTestPictures=new Map([[lowerSrc,lower],[source,upper]]);
    // Isolate only the browser decode/lease boundary. Keep the real reserved source on the
    // document element so the editor tree, capture preparation and native provenance run.
    const leases = await import("../render/studio-raster-source-lease");
    const issued: Array<ReturnType<typeof vi.fn>> = [];
    const acquire=vi.spyOn(leases,"acquireStudioRasterSourceLease").mockImplementation(async src=>{
      expect(src).toBe(source);
      const release=vi.fn();issued.push(release);
      return {kind:"linked-3d-cas",src:"blob:studio-native-test",blob:null,receipt:null,release};
    });
    vi.stubGlobal("Image",function FixtureImage(){
      const canvas=studioTestPicture(SIDE,SIDE,()=>[0,0,255,255]);
      Object.assign(canvas,{complete:true,naturalWidth:SIDE,naturalHeight:SIDE,onload:null,onerror:null});
      const image=canvas as unknown as HTMLImageElement;
      let value="";
      Object.defineProperty(image,"src",{get:()=>value,set:(next:string)=>{
        value=next;
        queueMicrotask(()=>{ if(image.onload) image.onload(new Event("load")); });
      }});
      return image;
    });
    try {
      const nativeRole=role==="ordinary"?"tone":role;
      const reference={kind:"bg3d-sixpass-bundle" as const,bundleId:"bundle",renderRevisionId:"revision",manifestHash:`sha256:${"a".repeat(64)}` as const,role:nativeRole,elementId:"native"};
      const top=image("native",{src:source,x:12,y:12,width:24,height:24,blendMode:"destination-out",groupId:"ordinary-folder",
        bg3dLtBundleReference:reference,bg3dLtBundleId:reference.bundleId,bg3dLtRole:nativeRole,bg3dLtRenderMode:"separated"});
      const elements=[image("safe-lower",{src:lowerSrc}),top];
      const groups=[{id:"ordinary-folder",name:"ordinary pass-through folder"}];
      const live=drawStudioTestPage(elements,picturesForTest,{width:SIDE,height:SIDE,groups});
      const preview=await previewOf(elements,{groups,transparent:true});
      const at=(pixels:ArrayLike<number>,x:number,y:number)=>Array.from({length:4},(_,index)=>pixels[(y*SIDE+x)*4+index]);
      expect(at(live,4,4)).toEqual([255,0,0,255]);
      expect(at(live,20,20)).toEqual(role==="ordinary"?[0,0,255,255]:[0,0,0,0]);
      expect(at(preview,20,20)).toEqual(at(live,20,20));
      expectClose(preview,live);
      expect(top.blendMode).toBe("destination-out");
      expect(top).toMatchObject({src:source});
      if(role==="ordinary")expect(acquire).not.toHaveBeenCalled();
      else expect(issued.length).toBeGreaterThanOrEqual(2);
      for(const release of issued)expect(release).toHaveBeenCalledOnce();
    }finally{acquire.mockRestore();}
  });
});
