import { describe, expect, it } from "vitest";
import type { ClipExtent, ClipLayer } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-document-types";
import { applyClipTimelineTransform, type ClipTimelineTransform } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-keyframe";
import { clipBlendMode } from "./clip-blend-mode";
import { convertClipDocumentToStudioElements } from "./clip-convert";
import { clipDocument, clipEdgeEffects, clipIds, clipLayer, stubEncoder } from "./clip-convert-test-kit";
import { clipImageBox, clipLayerImage, clipLayerMaskSrc, clipLayerTransforms, clipMaskAlpha, type ClipImageBox, type ClipImageContext, type ClipImagePlan } from "./clip-image-convert";
import { createClipPictures } from "./clip-layer-picture";
import type { ClipCover } from "./clip-plane";
import { skewDegToKonva } from "./skew";

const still: ClipTimelineTransform = { center: { x: 0, y: 0 }, position: { x: 0, y: 0 }, scaleX: 1, scaleY: 1, rotationDegrees: 0 };
const EXTENT: ClipExtent = { x: 10, y: 20, width: 40, height: 30 };

/** 화면이 이미지 요소의 칸을 놓는 식(왼쪽 위 기준의 회전·기울기, 칸 안의 뒤집기)으로 그림의 한 점(0~1)이 놓이는 자리. */
function placed({ x, y, width, height, rotation, skewX = 0, flipped, flippedY }: ClipImageBox, u: number, v: number): readonly [number, number] {
  const radians = (rotation * Math.PI) / 180;
  const across = (flipped ? 1 - u : u) * width;
  const down = (flippedY ? 1 - v : v) * height;
  const slanted = across + skewDegToKonva(skewX) * down;
  return [x + Math.cos(radians) * slanted - Math.sin(radians) * down, y + Math.sin(radians) * slanted + Math.cos(radians) * down];
}

/** 칸이 놓은 자리와 변환을 차례로 건 자리의 가장 먼 거리. */
function farthest(box: ClipImageBox, transforms: readonly ClipTimelineTransform[], scale: number): number {
  const corners = [[0, 0], [1, 0], [0, 1], [1, 1]] as const;
  return Math.max(...corners.map(([u, v]) => {
    const start = { x: EXTENT.x + u * EXTENT.width, y: EXTENT.y + v * EXTENT.height };
    const moved = transforms.reduce((point, transform) => applyClipTimelineTransform(transform, point), start);
    const [x, y] = placed(box, u, v);
    return Math.hypot(x - moved.x * scale, y - moved.y * scale);
  }));
}

const boxOf = (transforms: readonly ClipTimelineTransform[], scale = 1): ClipImageBox => clipImageBox(EXTENT, transforms, scale, new Set());

describe("clipImageBox", () => {
  it("변환이 없으면 캔버스의 자리를 0.001px 단위로 줄인다", () => {
    expect(boxOf([])).toEqual({ x: 10, y: 20, width: 40, height: 30, rotation: 0 });
    expect(boxOf([], 1 / 3)).toEqual({ x: 3.333, y: 6.667, width: 13.333, height: 10, rotation: 0 });
  });

  const cases: readonly { readonly name: string; readonly transforms: readonly ClipTimelineTransform[]; readonly expected: Partial<ClipImageBox> }[] = [
    { name: "이동과 크기", transforms: [{ ...still, center: { x: 10, y: 20 }, position: { x: 100, y: 50 }, scaleX: 2, scaleY: 0.5 }], expected: { x: 100, y: 50, width: 80, height: 15, rotation: 0 } },
    { name: "회전", transforms: [{ ...still, center: { x: 10, y: 20 }, position: { x: 10, y: 20 }, rotationDegrees: 90 }], expected: { x: 10, y: 20, width: 40, height: 30, rotation: 90 } },
    { name: "가로 뒤집기", transforms: [{ ...still, scaleX: -1 }], expected: { x: -50, y: 20, width: 40, height: 30, rotation: 0, flipped: true } },
    { name: "세로 뒤집기", transforms: [{ ...still, scaleY: -2 }], expected: { x: 10, y: -100, width: 40, height: 60, rotation: 0, flippedY: true } },
    { name: "두 축 뒤집기", transforms: [{ ...still, scaleX: -1, scaleY: -1 }], expected: { x: -10, y: -20, rotation: 180 } },
    { name: "돌린 그림의 뒤집기", transforms: [{ ...still, scaleX: -1, rotationDegrees: 30 }], expected: { flipped: true, rotation: 30 } },
    { name: "폴더의 변환", transforms: [{ ...still, rotationDegrees: 20 }, { ...still, center: { x: 5, y: 5 }, position: { x: -40, y: 9 }, scaleX: 1.5, scaleY: 1.5 }], expected: { rotation: 20, width: 60, height: 45 } },
  ];
  it.each(cases)("$name: 화면이 놓는 자리가 변환한 자리와 같다", ({ transforms, expected }) => {
    const box = boxOf(transforms);
    expect(box).toMatchObject(expected);
    expect(box.skewX).toBeUndefined();
    expect(farthest(box, transforms, 1)).toBeLessThan(0.003);
    expect(farthest(boxOf(transforms, 0.4), transforms, 0.4)).toBeLessThan(0.003);
  });

  it("축마다 다르게 키운 폴더 안에서 돌아간 그림은 기울기로 푼다", () => {
    const transforms = [{ ...still, rotationDegrees: 30 }, { ...still, scaleX: 2, scaleY: 1 }];
    const notes = new Set<string>();
    const box = clipImageBox(EXTENT, transforms, 1, notes);
    expect(box.skewX).toBeLessThan(0);
    // 기울기는 0.1° 단위로 저장된다.
    expect(farthest(box, transforms, 1)).toBeLessThan(0.05);
    expect(notes.size).toBe(0);
  });

  it("Studio가 담지 못하는 기울기는 한계에 맞추고 알린다", () => {
    const notes = new Set<string>();
    const box = clipImageBox(EXTENT, [{ ...still, rotationDegrees: 45 }, { ...still, scaleX: 10, scaleY: 1 }], 1, notes);
    expect(box.skewX).toBe(-60);
    expect([...notes]).toEqual(["키프레임 변환의 기울기가 Studio 범위(±60°)를 넘어 60°로 맞췄어요."]);
  });

  it("크기가 0인 변환도 가장 작은 칸으로 남긴다", () => {
    expect(boxOf([{ ...still, scaleX: 0, scaleY: 0, position: { x: 7, y: 8 } }])).toEqual({ x: 7, y: 8, width: 0.001, height: 0.001, rotation: 0 });
    expect(boxOf([{ ...still, scaleX: 0 }])).toEqual({ x: 0, y: 20, width: 0.001, height: 30, rotation: 0 });
  });
});

describe("clipLayerTransforms", () => {
  it("레이어의 변환 다음에 바깥 폴더의 변환을 건다", () => {
    const at = (x: number): ClipTimelineTransform => ({ ...still, position: { x, y: 0 } });
    const layers = [clipLayer({ index: 0, kind: "folder", transform: at(3) }), clipLayer({ index: 1, kind: "folder", parentIndex: 0 }), clipLayer({ index: 2, kind: "folder", parentIndex: 1, transform: at(2) }), clipLayer({ index: 3, kind: "keyframe", parentIndex: 2, transform: at(1) })];
    expect(clipLayerTransforms(layers, layers[3]!).map(({ position }) => position.x)).toEqual([1, 2, 3]);
    expect(clipLayerTransforms(layers, layers[1]!).map(({ position }) => position.x)).toEqual([3]);
  });
});

describe("clipMaskAlpha", () => {
  const extent: ClipExtent = { x: 10, y: 10, width: 4, height: 3 };
  const mask = { extent: { x: 11, y: 11, width: 2, height: 4 }, data: new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]) };
  const alphaOf = (transform: ClipTimelineTransform | null, maskTransform: ClipTimelineTransform | null): readonly (readonly number[])[] => {
    const alpha = [...clipMaskAlpha(extent, mask, { transforms: transform === null ? [] : [transform], maskTransform, defaultValue: 200 })];
    return [alpha.slice(0, 4), alpha.slice(4, 8), alpha.slice(8)];
  };
  const PLAIN = [[200, 200, 200, 200], [200, 1, 2, 200], [200, 3, 4, 200]];

  it("마스크가 덮는 곳은 그 값이고 나머지는 기본값이다", () => {
    expect(alphaOf(null, null)).toEqual(PLAIN);
  });

  it("그림과 마스크를 똑같이 옮기면 값이 그대로다", () => {
    const moved = { ...still, center: { x: 3, y: 4 }, position: { x: -50, y: 91 }, scaleX: 1.7, scaleY: 0.3, rotationDegrees: 71 };
    expect(alphaOf(moved, { ...moved })).toEqual(PLAIN);
  });

  it("그림만 옮기면 옮겨진 자리의 값을 뽑는다", () => {
    // 그림이 오른쪽으로 1 가므로, 화소마다 한 칸 오른쪽의 값이다.
    expect(alphaOf({ ...still, position: { x: 1, y: 0 } }, null)).toEqual([[200, 200, 200, 200], [1, 2, 200, 200], [3, 4, 200, 200]]);
    // (10, 10)을 중심으로 절반이 되면 화소 둘이 같은 값을 갖는다.
    expect(alphaOf({ ...still, center: { x: 10, y: 10 }, position: { x: 11, y: 11 }, scaleX: 0.5, scaleY: 0.5 }, null)).toEqual([[1, 1, 2, 2], [1, 1, 2, 2], [3, 3, 4, 4]]);
  });

  it("그림에 변환이 여럿이면 차례로 건 자리의 값을 뽑는다", () => {
    const right: ClipTimelineTransform = { ...still, position: { x: 1, y: 0 } };
    const half: ClipTimelineTransform = { ...still, center: { x: 11, y: 10 }, position: { x: 11, y: 11 }, scaleX: 0.5, scaleY: 0.5 };
    expect([...clipMaskAlpha(extent, mask, { transforms: [right, half], maskTransform: null, defaultValue: 200 })]).toEqual([1, 1, 2, 2, 1, 1, 2, 2, 3, 3, 4, 4]);
  });

  it("마스크만 옮기면 옮겨지기 전 자리의 값을 뽑는다", () => {
    expect(alphaOf(null, { ...still, position: { x: 1, y: 0 } })).toEqual([[200, 200, 200, 200], [200, 200, 1, 2], [200, 200, 3, 4]]);
    // 크기가 0이 된 마스크는 아무 곳도 덮지 않는다.
    expect(alphaOf(null, { ...still, scaleX: 0 }).flat()).toEqual(new Array(12).fill(200));
  });
});

/** 가리는 것 없이, 다 찬 바탕에 일반 합성으로 얹는다. */
const PLAIN: ClipImagePlan = { coverOf: async () => null, blend: clipBlendMode(null), groundOf: async () => null };

describe("clipLayerImage", () => {
  const encoded: { readonly rgba: Uint8Array; readonly width: number; readonly height: number }[] = [];
  const context = (layers: readonly ClipLayer[], mediaByLayerIndex: ClipImageContext["mediaByLayerIndex"] = new Map()): ClipImageContext => ({
    layers,
    scale: 0.5,
    pictures: createClipPictures({ layers, canvas: { width: 100, height: 100 }, mediaByLayerIndex, needsCanvas: () => false, pace: async () => {} }),
    canvas: { width: 1000, height: 800 },
    toneOf: () => null,
    mediaByLayerIndex,
    encodeRgba: async (rgba, width, height) => {
      encoded.push({ rgba, width, height });
      return `${width}x${height}:${rgba[0]}`;
    },
    pace: async () => {},
  });
  const extent: ClipExtent = { x: 2, y: 4, width: 2, height: 1 };
  const pixels = new Uint8Array(8).fill(7);
  const mask = { extent, defaultValue: 0, values: new Uint8Array([9, 8]), storedBlocks: 1, enabled: true };

  it("레이어에 든 그림과 마스크를 같은 크기의 PNG로 만들고, 싱크로 받은 것이 있으면 그것을 쓴다", async () => {
    encoded.length = 0;
    const layer = clipLayer({ index: 0, kind: "raster", extent, pixels, mask });
    expect(await clipLayerImage(layer, context([layer]), new Set(), PLAIN)).toEqual({ src: "2x1:7", maskSrc: "2x1:255", box: { x: 1, y: 2, width: 1, height: 0.5, rotation: 0 }, blend: clipBlendMode(null), opacity: 1, isEdged: false, isWaterEdged: false });
    expect(encoded.map(({ rgba }) => [...rgba])).toEqual([[...pixels], [255, 255, 255, 9, 255, 255, 255, 8]]);

    encoded.length = 0;
    const streamed = clipLayer({ index: 0, kind: "raster", extent, mask: { ...mask, values: null } });
    const media = new Map([[0, { pixels: { extent, data: new Uint8Array(8).fill(3) }, mask: { extent, data: new Uint8Array([1, 2]) } }]]);
    expect((await clipLayerImage(streamed, context([streamed], media), new Set(), PLAIN))?.src).toBe("2x1:3");
    expect([...encoded[1]!.rgba]).toEqual([255, 255, 255, 1, 255, 255, 255, 2]);
  });

  it("테두리를 두를 곳이 없는 그림은 불투명도를 요소에 남긴다", async () => {
    const layer = clipLayer({ index: 0, kind: "raster", extent, pixels: new Uint8Array(8), opacity: 0.5, ...clipEdgeEffects() });
    expect(await clipLayerImage(layer, context([layer]), new Set(), PLAIN)).toMatchObject({ opacity: 0.5, isEdged: false, isWaterEdged: false });
    const drawn = { ...layer, pixels: new Uint8Array(8).fill(255) };
    expect(await clipLayerImage(drawn, context([drawn]), new Set(), PLAIN)).toMatchObject({ opacity: 1, isEdged: true });
  });

  describe("알파를 색에 넣어 얹는 그림", () => {
    /** 가로 4, 세로 2인 흰 그림. 왼쪽 위는 (2, 4)이다. */
    const wide = clipLayer({ index: 0, kind: "raster", extent: { x: 2, y: 4, width: 4, height: 2 }, pixels: new Uint8Array(32).fill(255), opacity: 0.4 });
    /** 캔버스 2px마다 한 칸인 바탕. (2, 4)의 칸만 차 있다. */
    const ground: ClipCover = { grid: { step: 2, width: 4, height: 4, density: 1 }, plane: Uint8Array.from({ length: 16 }, (_value, cell) => (cell === 2 * 4 + 1 ? 255 : 0)) };
    const glow = (asked: string[] = []): ClipImagePlan => ({
      ...PLAIN,
      blend: clipBlendMode("glow-dodge", true),
      groundOf: async () => {
        asked.push("바탕");
        return ground;
      },
    });
    /** 그림의 화소마다 색과 알파. */
    const drawnWith = async (layer: ClipLayer, plan: ClipImagePlan): Promise<readonly (readonly [number, number])[]> => {
      encoded.length = 0;
      await clipLayerImage(layer, context([layer]), new Set(), plan);
      const { rgba } = encoded[0]!;
      return Array.from({ length: rgba.length / 4 }, (_value, pixel) => [rgba[pixel * 4]!, rgba[pixel * 4 + 3]!] as const);
    };
    const [full, empty] = [[102, 255], [255, 102]] as const;

    it("화소마다 놓일 자리의 바탕이 차 있는지 보고 바꾼다", async () => {
      expect(await drawnWith(wide, glow())).toEqual([full, full, empty, empty, full, full, empty, empty]);
      expect(await drawnWith(wide, { ...glow(), groundOf: async () => null })).toEqual(new Array(8).fill(full));
      // 가로 2, 세로 4인 그림은 아래쪽 두 줄이 비어 있는 칸에 놓인다.
      expect(await drawnWith({ ...wide, extent: { x: 2, y: 4, width: 2, height: 4 } }, glow())).toEqual([full, full, full, full, empty, empty, empty, empty]);
    });

    it("키프레임으로 옮긴 그림은 옮긴 자리의 바탕을 본다", async () => {
      const moved = { ...wide, transform: { ...still, center: { x: 2, y: 4 }, position: { x: 0, y: 4 } } };
      expect(await drawnWith(moved, glow())).toEqual([empty, empty, full, full, empty, empty, full, full]);
      const flipped = { ...wide, transform: { ...still, center: { x: 4, y: 4 }, position: { x: 4, y: 4 }, scaleX: -1 } };
      expect(await drawnWith(flipped, glow())).toEqual([empty, empty, full, full, empty, empty, full, full]);
    });

    it("색을 그대로 두면 바탕을 묻지 않는다", async () => {
      const asked: string[] = [];
      expect(await drawnWith(wide, { ...glow(asked), blend: clipBlendMode("multiply", true) })).toEqual(new Array(8).fill([255, 255]));
      expect(asked).toEqual([]);
      await drawnWith(wide, glow(asked));
      expect(asked).toEqual(["바탕"]);
    });
  });

  it("저장된 그림에는 표현색이 이미 걸려 있어 다시 걸지 않는다. 새로 칠한 그림에는 건다", async () => {
    const pixels = Uint8Array.from({ length: extent.width * extent.height * 4 }, (_value, at) => [200, 100, 50, 255][at % 4]!);
    const layer = clipLayer({ index: 0, kind: "raster", extent, pixels, expressionColor: { mode: "gray", index: 1, black: true, white: true } });
    const encoded: Uint8Array[] = [];
    const encodeRgba = async (rgba: Uint8Array): Promise<string> => `#${encoded.push(rgba.slice())}`;
    await clipLayerImage(layer, { ...context([layer]), encodeRgba }, new Set(), PLAIN);
    await clipLayerImage(layer, { ...context([layer]), encodeRgba }, new Set(), { ...PLAIN, painted: { extent, data: pixels } });
    expect(encoded.map((rgba) => [...rgba.subarray(0, 4)])).toEqual([[200, 100, 50, 255], [124, 124, 124, 255]]);
  });

  it("그림이나 마스크를 읽지 못했으면 만들지 않는다", async () => {
    const empty = clipLayer({ index: 0, kind: "raster" });
    const undecoded = clipLayer({ index: 0, kind: "raster", extent, mask: { ...mask, values: null } });
    expect(await clipLayerImage(empty, context([empty]), new Set(), PLAIN)).toBeNull();
    expect(await clipLayerImage(undecoded, context([undecoded]), new Set(), PLAIN)).toBeNull();
    const picture = { extent, transforms: [] };
    expect(await clipLayerMaskSrc(undecoded, picture, context([undecoded]))).toBeUndefined();
    expect(await clipLayerMaskSrc(empty, picture, context([]))).toBeUndefined();
    expect(await clipLayerMaskSrc(clipLayer({ index: 0, kind: "raster", mask }), { ...picture, extent: { ...extent, width: 0 } }, context([]))).toBeUndefined();
  });
});

describe("키프레임이 걸린 레이어의 변환", () => {
  const PIXELS = { extent: { x: 100, y: 0, width: 10, height: 10 }, pixels: new Uint8Array(400), storedBlocks: 1 };
  const moved: ClipTimelineTransform = { ...still, position: { x: 50, y: 20 }, scaleX: 2, scaleY: 2 };
  const convert = (layers: readonly ClipLayer[]) =>
    convertClipDocumentToStudioElements(clipDocument(layers), { canvasWidth: 500, createId: clipIds(), mediaByLayerIndex: new Map(), encodeRgba: stubEncoder });

  it("폴더의 변환까지 이미지의 자리에 건다", async () => {
    const { elements } = await convert([
      clipLayer({ index: 0, kind: "folder", transform: moved }),
      clipLayer({ index: 1, kind: "keyframe", parentIndex: 0, transform: { ...still, rotationDegrees: 90 }, ...PIXELS }),
      clipLayer({ index: 2, kind: "raster", parentIndex: 0, ...PIXELS }),
    ]);
    // 캔버스 (100, 0) → 90° 돌아 (0, 100) → 두 배와 이동으로 (50, 220) → 절반 크기의 페이지에서 (25, 110).
    expect(elements.map((element) => ({ ...element }))).toMatchObject([
      { type: "image", x: 125, y: 10, width: 10, height: 10, rotation: 0 },
      { type: "image", x: 25, y: 110, width: 10, height: 10, rotation: 90 },
    ]);
  });

  it("이미지가 아닌 내용은 변환 전 자리에 두고 알린다", async () => {
    const note = "키프레임의 이동·크기·회전은 이미지로 가져온 레이어에만 적용돼서, 이 레이어는 변환 전 자리에 놓았어요.";
    for (const kind of ["vector", "text", "fill", "frame-folder"] as const) {
      const reasons = async (transform: ClipTimelineTransform | null) => (await convert([clipLayer({ index: 0, kind, transform })])).skipped.map(({ reason }) => reason);
      expect(await reasons(moved)).toContain(note);
      expect(await reasons(null)).not.toContain(note);
    }
    expect((await convert([clipLayer({ index: 0, kind: "keyframe", transform: moved, ...PIXELS })])).skipped.map(({ reason }) => reason)).not.toContain(note);
  });
});
