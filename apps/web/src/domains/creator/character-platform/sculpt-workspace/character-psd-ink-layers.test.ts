/**
 * PSD 「3D 펜선」 레이어별 래스터(G03): 잘린 펜선 레이어의 계약, 작업자 프로토콜(버전 · 바이트 예산 · 저장소 · 이름 상한),
 * 조립(「선화」 안 「3D 펜선」 묶음에 레이어마다 자식 하나, 위가 먼저)과 레이어가 없을 때의 오늘 한 장 래스터.
 */
import { initializeCanvas, readPsd, type Layer } from "ag-psd";
import { describe, expect, it } from "vitest";

import { CHARACTER_SURFACE_INK_MAX_LAYERS } from "../../contracts/character-document/character-surface-ink-schema";

import { CHARACTER_PSD_CHILD_NAMES, CHARACTER_PSD_GROUP_NAMES, buildCharacterSemanticPsd } from "./character-sculpt-psd-assembly";
import {
  CHARACTER_PSD_INK_LAYER_NAME_MAX_LENGTH, CHARACTER_PSD_MAX_INK_LAYERS, characterPsdInkLayerName, isCharacterPsdInkLayerList,
} from "./character-psd-ink-layers";
import {
  CHARACTER_PSD_MAX_INPUT_BYTES, CHARACTER_PSD_MAX_LAYER_NAMES, CHARACTER_PSD_MAX_PASSES, CHARACTER_PSD_WORKER_VERSION,
  isCharacterPsdWorkerRequest, isCharacterPsdWorkerResponse, validateCharacterPsdPasses,
} from "./character-sculpt-psd-worker-protocol";

import type { CharacterPsdInkLayer } from "./character-psd-ink-layers";
import type { CharacterSemanticPass, CharacterSemanticPassId } from "./character-sculpt-contract";

initializeCanvas(
  (): HTMLCanvasElement => { throw new Error("PSD 검증에서는 캔버스를 만들지 않습니다."); },
  (width: number, height: number): ImageData => ({ colorSpace: "srgb", data: new Uint8ClampedArray(width * height * 4), height, width }),
);

const WIDTH = 6;
const HEIGHT = 4;

function frame(fill: (x: number, y: number) => readonly [number, number, number, number] | null): Uint8ClampedArray {
  const rgba = new Uint8ClampedArray(WIDTH * HEIGHT * 4);
  for (let y = 0; y < HEIGHT; y += 1) for (let x = 0; x < WIDTH; x += 1) {
    const value = fill(x, y);
    if (value) rgba.set(value, (y * WIDTH + x) * 4);
  }
  return rgba;
}

const pass = (id: CharacterSemanticPassId, rgba: Uint8ClampedArray): CharacterSemanticPass => ({ id, width: WIDTH, height: HEIGHT, rgba });
const OPAQUE = frame(() => [150, 120, 110, 255]);
const OUTLINE = frame((x, y) => (y === 0 && x === 0 ? [20, 20, 20, 255] : null));
const INK = frame((x, y) => (y === 2 && x === 4 ? [200, 40, 40, 255] : null));

/** 위 레이어: 50% 불투명도, (1,1)–(2,1) 두 픽셀. */
function upper(overrides: Partial<CharacterPsdInkLayer> = {}): CharacterPsdInkLayer {
  return {
    left: 1, top: 1, width: 2, height: 1, rgba: new Uint8ClampedArray([200, 40, 40, 255, 200, 40, 40, 128]),
    name: "얼굴 선", opacity: 0.5, hidden: false, ...overrides,
  };
}

/** 아래 레이어: 숨김, (0,3) 한 픽셀. */
function lower(overrides: Partial<CharacterPsdInkLayer> = {}): CharacterPsdInkLayer {
  return {
    left: 0, top: 3, width: 1, height: 1, rgba: new Uint8ClampedArray([10, 20, 30, 255]),
    name: "숨긴 선", opacity: 1, hidden: true, ...overrides,
  };
}

function withoutKey(layer: CharacterPsdInkLayer, key: keyof CharacterPsdInkLayer): Record<string, unknown> {
  return Object.fromEntries(Object.entries(layer).filter(([entry]) => entry !== key));
}

function walk(layers: readonly Layer[] | undefined): Layer[] {
  return (layers ?? []).flatMap((layer) => [layer, ...walk(layer.children)]);
}

function named(layers: readonly Layer[] | undefined, name: string): Layer | undefined {
  return (layers ?? []).find((layer) => layer.name === name);
}

async function parse(blob: Blob) {
  return readPsd(new Uint8Array(await blob.arrayBuffer()), { skipCompositeImageData: true, skipThumbnail: true, useImageData: true });
}

describe("PSD 3D 펜선 레이어 — 잘린 레이어 계약", () => {
  it("이름 · 불투명도 · 숨김이 붙은 잘린 레이어 목록만 받고, 레이어 수 상한은 펜선 문서와 같다", () => {
    expect(CHARACTER_PSD_MAX_INK_LAYERS).toBe(CHARACTER_SURFACE_INK_MAX_LAYERS);
    expect(isCharacterPsdInkLayerList([upper(), lower()], WIDTH, HEIGHT)).toBe(true);
    expect(isCharacterPsdInkLayerList([], WIDTH, HEIGHT)).toBe(true);
    const malformed: readonly unknown[] = [
      "layers",
      [upper({ name: "" })],
      [upper({ name: "가".repeat(CHARACTER_PSD_INK_LAYER_NAME_MAX_LENGTH + 1) })],
      [upper({ opacity: Number.NaN })],
      [upper({ opacity: 1.5 })],
      [upper({ opacity: -0.1 })],
      [{ ...upper(), hidden: "yes" }],
      [{ ...upper(), blendMode: "multiply" }],
      [withoutKey(upper(), "hidden")],
      [upper({ left: WIDTH - 1 })],
      [upper({ top: HEIGHT })],
      [upper({ rgba: new Uint8ClampedArray(4) })],
      Array.from({ length: CHARACTER_PSD_MAX_INK_LAYERS + 1 }, () => lower()),
    ];
    for (const value of malformed) expect(isCharacterPsdInkLayerList(value, WIDTH, HEIGHT)).toBe(false);
  });

  it("PSD 레이어 이름은 앞뒤 공백을 덜고, 128자를 넘지 않게 서로게이트 짝을 자르지 않고 줄이며, 비면 기본 이름을 쓴다", () => {
    expect(characterPsdInkLayerName("  얼굴 선  ")).toBe("얼굴 선");
    expect(characterPsdInkLayerName("가".repeat(200))).toBe("가".repeat(CHARACTER_PSD_INK_LAYER_NAME_MAX_LENGTH));
    expect(characterPsdInkLayerName(`${"a".repeat(CHARACTER_PSD_INK_LAYER_NAME_MAX_LENGTH - 1)}😀`))
      .toBe("a".repeat(CHARACTER_PSD_INK_LAYER_NAME_MAX_LENGTH - 1));
    expect(characterPsdInkLayerName("   ")).toBe("펜선 레이어");
  });
});

describe("PSD 3D 펜선 레이어 — 작업자 프로토콜", () => {
  const request = (inkLayers: unknown, passes = [pass("beauty", OPAQUE.slice())]) => ({
    version: CHARACTER_PSD_WORKER_VERSION, kind: "assemble", requestId: 1, title: "펜선", skipped: [], passes, inkLayers,
  });

  it("작업자 버전을 올리고, 영수증 레이어 이름 상한을 펜선 레이어 32개만큼 늘린다", () => {
    expect(CHARACTER_PSD_WORKER_VERSION).toBe(5);
    expect(CHARACTER_PSD_MAX_LAYER_NAMES).toBe(64 + CHARACTER_PSD_MAX_INK_LAYERS);
    const blob = new Blob([new Uint8Array(64)], { type: "image/vnd.adobe.photoshop" });
    const response = (count: number) => ({
      version: CHARACTER_PSD_WORKER_VERSION, kind: "result", requestId: 1, blob,
      receipt: { width: WIDTH, height: HEIGHT, layerNames: Array.from({ length: count }, (_, index) => `레이어 ${index}`), skipped: [], byteLength: 64 },
    });
    expect(isCharacterPsdWorkerResponse(response(CHARACTER_PSD_MAX_LAYER_NAMES))).toBe(true);
    expect(isCharacterPsdWorkerResponse(response(CHARACTER_PSD_MAX_LAYER_NAMES + 1))).toBe(false);
    expect(isCharacterPsdWorkerResponse({ ...response(1), version: 3 })).toBe(false);
    expect(isCharacterPsdWorkerResponse({ ...response(1), version: 4 })).toBe(false);
  });

  it("잘린 펜선 레이어 목록을 따로 받고, 모양이 틀린 목록은 거절한다", () => {
    expect(isCharacterPsdWorkerRequest(request([upper(), lower()]))).toBe(true);
    expect(isCharacterPsdWorkerRequest(request(undefined))).toBe(true);
    expect(isCharacterPsdWorkerRequest({ ...request([upper()]), version: 3 })).toBe(false);
    expect(isCharacterPsdWorkerRequest({ ...request([upper()]), version: 4 })).toBe(false);
    const malformed: readonly unknown[] = ["x", {}, [upper({ name: "" })], [{ ...upper(), extra: 1 }], [upper({ width: 9 })],
      Array.from({ length: CHARACTER_PSD_MAX_INK_LAYERS + 1 }, () => lower())];
    for (const value of malformed) {
      expect(isCharacterPsdWorkerRequest(request(value))).toBe(false);
      expect(() => validateCharacterPsdPasses([pass("beauty", OPAQUE.slice())], [], "펜선", undefined, value as readonly CharacterPsdInkLayer[]))
        .toThrow(TypeError);
    }
  });

  it("합친 펜선 패스와 펜선 레이어가 함께 오면(같은 펜선이 두 번) 거절한다", () => {
    const passes = [pass("beauty", OPAQUE.slice()), pass("line-ink", INK.slice())];
    expect(() => validateCharacterPsdPasses(passes, [], "펜선", undefined, [upper()])).toThrow(TypeError);
    expect(isCharacterPsdWorkerRequest(request([upper()], passes))).toBe(false);
    // 빈 목록은 레이어가 없는 것과 같다.
    expect(() => validateCharacterPsdPasses(passes, [], "펜선", undefined, [])).not.toThrow();
  });

  it("펜선 레이어 저장소가 패스나 다른 레이어와 겹치면 거절한다", () => {
    const shared = OPAQUE.slice();
    const aliased = upper({ left: 0, top: 0, width: WIDTH, height: HEIGHT, rgba: shared });
    expect(isCharacterPsdWorkerRequest(request([aliased], [pass("beauty", shared)]))).toBe(false);
    const twin = upper();
    expect(isCharacterPsdWorkerRequest(request([twin, { ...twin, name: "쌍둥이" }]))).toBe(false);
  });

  it("펜선 레이어 바이트도 패스와 같은 입력 예산에서 센다", () => {
    // 2048² 한 장을 패스와 레이어가 함께 가리킨다(이 검사는 저장소 겹침을 보지 않는다): 바이트만 센다.
    const edge = 2048;
    const storage = new Uint8ClampedArray(edge * edge * 4);
    const beauty: CharacterSemanticPass = { id: "beauty", width: edge, height: edge, rgba: storage };
    const full: CharacterPsdInkLayer = { left: 0, top: 0, width: edge, height: edge, rgba: storage, name: "전체", opacity: 1, hidden: false };
    const fits = Array.from({ length: CHARACTER_PSD_MAX_PASSES - 1 }, () => full);
    expect((fits.length + 1) * storage.byteLength).toBe(CHARACTER_PSD_MAX_INPUT_BYTES);
    expect(() => validateCharacterPsdPasses([beauty], [], "예산", undefined, fits)).not.toThrow();
    expect(() => validateCharacterPsdPasses([beauty], [], "예산", undefined, [...fits, full])).toThrow(RangeError);
    // 눈 하이라이트도 같은 예산이다: 예산을 꼭 채운 레이어에 한 픽셀짜리 눈 하이라이트가 더해져도 넘는다.
    const eye = { left: 0, top: 0, width: 1, height: 1, rgba: new Uint8ClampedArray(4) };
    expect(() => validateCharacterPsdPasses([beauty], [], "예산", eye, fits)).toThrow(RangeError);
    expect(() => validateCharacterPsdPasses([beauty], [], "예산", eye, fits.slice(1))).not.toThrow();
  });
});

describe("PSD 3D 펜선 레이어 — 조립", () => {
  const passes = () => [pass("beauty", OPAQUE.slice()), pass("flat", OPAQUE.slice()), pass("line-outer", OUTLINE.slice())];

  it("「선화」 안 「3D 펜선」 묶음에 펜선 레이어마다 자식 하나(위가 먼저)를 두고, 숨김 · 불투명도를 PSD 레이어에 쓴다", async () => {
    const top = upper();
    const bottom = lower();
    const result = buildCharacterSemanticPsd(passes(), [], { title: "펜선", inkLayers: [top, bottom] });
    expect(result.receipt.layerNames.slice(0, 5)).toEqual([
      CHARACTER_PSD_GROUP_NAMES.line, CHARACTER_PSD_CHILD_NAMES.lineInk, "얼굴 선", "숨긴 선", CHARACTER_PSD_CHILD_NAMES.lineOuter,
    ]);
    expect(result.receipt.layerNames.filter((name) => name === CHARACTER_PSD_CHILD_NAMES.lineInk)).toHaveLength(1);

    const parsed = await parse(result.blob);
    const line = named(parsed.children, CHARACTER_PSD_GROUP_NAMES.line);
    // ag-psd 는 children[0] 이 맨 아래다.
    expect(line?.children?.map((layer) => layer.name)).toEqual([CHARACTER_PSD_CHILD_NAMES.lineOuter, CHARACTER_PSD_CHILD_NAMES.lineInk]);
    const ink = named(line?.children, CHARACTER_PSD_CHILD_NAMES.lineInk);
    expect(ink?.imageData).toBeUndefined();
    expect(ink?.children?.map((layer) => layer.name)).toEqual(["숨긴 선", "얼굴 선"]);
    const face = named(ink?.children, "얼굴 선");
    expect(face?.hidden ?? false).toBe(false);
    expect(face?.opacity).toBeCloseTo(0.5, 2);
    expect(face?.blendMode).toBe("normal");
    expect([face?.left, face?.top, face?.right, face?.bottom]).toEqual([1, 1, 3, 2]);
    expect([...(face?.imageData?.data ?? [])]).toEqual([...top.rgba]);
    const hidden = named(ink?.children, "숨긴 선");
    expect(hidden?.hidden).toBe(true);
    expect(hidden?.opacity).toBeCloseTo(1, 5);
    expect([hidden?.left, hidden?.top, hidden?.right, hidden?.bottom]).toEqual([0, 3, 1, 4]);
    expect([...(hidden?.imageData?.data ?? [])]).toEqual([...bottom.rgba]);
    // 같은 펜선이 한 장 래스터로 한 번 더 들어가지 않는다.
    expect(walk(parsed.children).filter((layer) => layer.name === CHARACTER_PSD_CHILD_NAMES.lineInk && layer.imageData)).toEqual([]);
  });

  it("펜선 레이어가 없거나 비면 오늘처럼 「3D 펜선」 한 장 래스터를 둔다", async () => {
    for (const inkLayers of [undefined, []]) {
      const result = buildCharacterSemanticPsd([...passes(), pass("line-ink", INK.slice())], [], { title: "펜선", inkLayers });
      const parsed = await parse(result.blob);
      const ink = named(named(parsed.children, CHARACTER_PSD_GROUP_NAMES.line)?.children, CHARACTER_PSD_CHILD_NAMES.lineInk);
      expect(ink?.children).toBeUndefined();
      expect(ink?.imageData?.data.length).toBe(WIDTH * HEIGHT * 4);
      expect(result.receipt.layerNames.slice(0, 3)).toEqual([
        CHARACTER_PSD_GROUP_NAMES.line, CHARACTER_PSD_CHILD_NAMES.lineInk, CHARACTER_PSD_CHILD_NAMES.lineOuter,
      ]);
    }
  });

  it("합친 펜선 패스와 펜선 레이어를 함께 주면 조립하지 않는다", () => {
    expect(() => buildCharacterSemanticPsd([...passes(), pass("line-ink", INK.slice())], [], { title: "펜선", inkLayers: [upper()] }))
      .toThrow(TypeError);
  });

  it("미리보기도 밑색도 없으면 합성 이미지는 잘린 펜선 레이어가 아니라 프레임 크기의 다음 래스터로 쓴다", async () => {
    const result = buildCharacterSemanticPsd([pass("line-outer", OUTLINE.slice())], [], { title: "펜선", inkLayers: [upper()] });
    const parsed = readPsd(new Uint8Array(await result.blob.arrayBuffer()), { skipThumbnail: true, useImageData: true });
    expect([parsed.imageData?.width, parsed.imageData?.height]).toEqual([WIDTH, HEIGHT]);
    expect([...(parsed.imageData?.data.slice(0, 4) ?? [])]).toEqual([20, 20, 20, 255]);
  });
});
