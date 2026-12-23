import { describe, expect, it } from "vitest";
import type { ClipLayer } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-document-types";
import type { ClipTimelineTransform } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-keyframe";
import { clipEdgeEffects, clipLayer } from "./clip-convert-test-kit";
import { createClipCoverage, isClipLayerShown, type ClipCoverage, type ClipCoverageSource } from "./clip-coverage";
import { createClipPictures } from "./clip-layer-picture";
import type { ClipPlane } from "./clip-plane";
import type { ClipArtPiece } from "./clip-vector-convert";

/** 가로 8, 세로 1인 캔버스. 칸 하나가 캔버스 1px이다. */
const WIDTH = 8;
const EXTENT = { x: 0, y: 0, width: WIDTH, height: 1 };

/** `from`부터 `to` 앞까지 불투명한 래스터. */
const bar = (index: number, from: number, to: number, partial: Partial<ClipLayer> = {}): ClipLayer => {
  const pixels = Uint8Array.from({ length: WIDTH * 4 }, (_value, at) => (at % 4 === 3 && at >> 2 >= from && at >> 2 < to ? 255 : 0));
  return clipLayer({ index, kind: "raster", extent: EXTENT, pixels, storedBlocks: 1, ...partial });
};
/** `from`부터 `to` 앞까지만 보이는 마스크. */
const maskOf = (from: number, to: number): NonNullable<ClipLayer["mask"]> =>
  ({ extent: { x: from, y: 0, width: to - from, height: 1 }, defaultValue: 0, values: new Uint8Array(to - from).fill(255), storedBlocks: 1, enabled: true });
const still: ClipTimelineTransform = { center: { x: 0, y: 0 }, position: { x: 0, y: 0 }, scaleX: 1, scaleY: 1, rotationDegrees: 0 };

const coverageOf = (layers: readonly ClipLayer[], source: Partial<ClipCoverageSource> = {}): ClipCoverage => {
  const shared = { layers, canvas: { width: WIDTH, height: 1 }, mediaByLayerIndex: new Map(), needsCanvas: () => false, pace: async () => {}, ...source };
  return createClipCoverage({ scale: 1, artOf: () => undefined, frameOf: () => undefined, inkShareOf: () => 1, isOverlay: () => false, isJoined: () => false, homeOf: () => undefined, hasPaper: true, pictures: createClipPictures(shared), ...shared });
};

/** 칸마다의 값을 0~9로 줄인 글자(9가 255). 가리는 것이 없으면 "없음". */
const drawn = (plane: ClipPlane | null): string => (plane === null ? "없음" : Array.from(plane, (value) => Math.round(value / 28.4)).join(""));
/** 첫 레이어를 밖에서 가리는 모양. */
const around = async (layers: readonly ClipLayer[], source: Partial<ClipCoverageSource> = {}, clipped = true): Promise<string> =>
  drawn(await coverageOf(layers, source).surroundings(layers[0]!, clipped));

const clipped = (partial: Partial<ClipLayer> = {}): ClipLayer => bar(0, 0, 8, { clipToBelow: true, clipBase: 1, ...partial });

describe("클리핑의 기준이 덮는 모양", () => {
  it("래스터의 알파에 기준 자신의 마스크와 불투명도를 곱한다", async () => {
    expect(await around([clipped(), bar(1, 2, 6)])).toBe("00999900");
    expect(await around([clipped(), bar(1, 2, 6, { mask: maskOf(3, 8) })])).toBe("00099900");
    expect(await around([clipped(), bar(1, 2, 6, { opacity: 0.5 })])).toBe("00555500");
    // 자신의 클리핑을 묻지 않으면 가리는 것이 없다.
    expect(await around([clipped(), bar(1, 2, 6)], {}, false)).toBe("없음");
  });

  it("싱크로 받은 그림과 키프레임으로 옮긴 자리를 쓴다", async () => {
    const pixels = new Uint8Array(2 * 4).fill(255);
    const media = new Map([[1, { pixels: { extent: { x: 1, y: 0, width: 2, height: 1 }, data: pixels } }]]);
    const base = clipLayer({ index: 1, kind: "raster", extent: { x: 1, y: 0, width: 2, height: 1 }, storedBlocks: 1 });
    expect(await around([clipped(), base], { mediaByLayerIndex: media })).toBe("09900000");
    expect(await around([clipped(), { ...base, transform: { ...still, position: { x: 3, y: 0 } } }], { mediaByLayerIndex: media })).toBe("00009900");
  });

  it("폴더는 안에 보이는 레이어를 모두 합친 모양이다", async () => {
    const folder = clipLayer({ index: 1, kind: "folder", opacity: 0.5, mask: maskOf(0, 7) });
    const inside = { parentIndex: 1 };
    expect(await around([
      clipped(),
      folder,
      bar(2, 0, 2, inside),
      bar(3, 1, 4, { ...inside, opacity: 0.5 }),
      // 숨었거나, 현재 프레임에 없거나, 폴더 안에서 다른 레이어에 클리핑된 레이어는 넣지 않는다.
      bar(4, 4, 5, { ...inside, visible: false }),
      bar(5, 4, 5, { ...inside, timelineHidden: true }),
      bar(6, 4, 5, { ...inside, clipToBelow: true, clipBase: 7 }),
      bar(7, 6, 8, inside),
      clipLayer({ index: 8, kind: "adjustment", parentIndex: 1 }),
    ])).toBe("55220050");
  });

  it("빈 기준은 모든 곳을 가리고, 용지와 마스크 없는 채움은 아무 곳도 가리지 않는다", async () => {
    expect(await around([clipped(), clipLayer({ index: 1, kind: "folder" })])).toBe("00000000");
    expect(await around([clipped(), clipLayer({ index: 1, kind: "raster", storedBlocks: 0 })])).toBe("00000000");
    expect(await around([clipped(), clipLayer({ index: 1, kind: "paper" })])).toBe("없음");
    expect(await around([clipped(), clipLayer({ index: 1, kind: "paper", mask: maskOf(2, 4), opacity: 0.5 })])).toBe("00550000");
    expect(await around([clipped(), clipLayer({ index: 1, kind: "fill" })])).toBe("없음");
    expect(await around([clipped(), clipLayer({ index: 1, kind: "fill", mask: maskOf(2, 4) })])).toBe("00990000");
    expect(await around([clipped(), clipLayer({ index: 1, kind: "folder" }), clipLayer({ index: 2, kind: "fill", parentIndex: 1 })])).toBe("99999999");
  });

  it("벡터는 옮긴 도형과 선을 칠하고, 옮긴 그림이 없으면 저장된 그림을 쓴다", async () => {
    const art: readonly ClipArtPiece[] = [
      { kind: "shape", shape: { points: [0, 0, 2, 0, 2, 1, 0, 1], color: "#000000", opacity: 0.5 } },
      { kind: "ink", ink: { x: [5], y: [0.5], radius: [2] }, color: "#000000", opacity: 1 },
    ];
    const picture: ClipArtPiece = { kind: "picture", picture: { x: 6, y: 0, pixel: 1, width: 2, height: 1, data: Uint8Array.of(9, 9, 9, 255, 9, 9, 9, 128) }, opacity: 0.5 };
    const vector = bar(1, 7, 8, { kind: "vector", mask: maskOf(0, 6) });
    expect(await around([clipped(), { ...vector, mask: null }], { artOf: (index) => (index === 1 ? [picture] : undefined) })).toBe("00000052");
    expect(await around([clipped(), vector], { artOf: (index) => (index === 1 ? art : undefined) })).toBe("55099900");
    expect(await around([clipped(), { ...vector, mask: null }])).toBe("00000009");
  });

  it("컷 틀 폴더는 틀 안쪽의 내용과 테두리다. 저장된 틀 마스크는 다시 곱하지 않는다", async () => {
    const frame = clipLayer({ index: 1, kind: "frame-folder", mask: maskOf(0, 1) });
    const border: ClipArtPiece = { kind: "ink", ink: { x: [6.5], y: [0.5], radius: [0.5] }, color: "#000000", opacity: 1 };
    const frameOf = (index: number) => (index === 1 ? { ring: [1, 0, 4, 0, 4, 1, 1, 1], borders: [border] } : undefined);
    expect(await around([clipped(), frame, bar(2, 0, 3, { parentIndex: 1 })], { frameOf })).toBe("09900090");
    // 컷으로 옮기지 못한 틀은 저장된 마스크로 자른다.
    expect(await around([clipped(), frame, bar(2, 0, 3, { parentIndex: 1 })])).toBe("90000000");
  });

  it("모양을 알 수 없는 기준은 가리지 않는다", async () => {
    const text = clipLayer({ index: 1, kind: "text" });
    expect(await around([clipped(), text])).toBe("없음");
    const coverage = coverageOf([clipped(), text]);
    expect(coverage.isShapeUnknown(text)).toBe(true);
    for (const known of [clipLayer({ index: 1, kind: "folder" }), clipLayer({ index: 1, kind: "raster", storedBlocks: 0 }), bar(1, 0, 1), clipLayer({ index: 1, kind: "adjustment" })]) {
      expect(coverage.isShapeUnknown(known)).toBe(false);
    }
  });
});

describe("톤을 건 기준", () => {
  /** 순번이 1인 레이어의 점이 넓이의 절반을 차지한다. */
  const half: Partial<ClipCoverageSource> = { inkShareOf: ({ index }) => (index === 1 ? 0.5 : 1) };

  it("점이 차지하는 넓이만큼 옅게 덮는 것으로 본다", async () => {
    expect(await around([clipped(), bar(1, 2, 6)], half)).toBe("00555500");
    // 모든 곳을 덮던 기준도 옅어지고, 마스크 밖은 비어 있다.
    const solid = clipLayer({ index: 1, kind: "paper" });
    expect(await around([clipped(), solid], half)).toBe("55555555");
    expect(await around([clipped(), { ...solid, mask: maskOf(0, 3) }], half)).toBe("55500000");
  });

  it("테두리는 톤을 걸기 전의 모양에 두르고 옅게 하지 않는다", async () => {
    const edged = bar(1, 3, 5, clipEdgeEffects({ width: 1 }));
    expect(await around([clipped(), edged], half)).toBe(await around([clipped(), edged]));
    const layers = [bar(0, 3, 5, clipEdgeEffects({ width: 1 }))];
    const [plain, toned] = [await coverageOf(layers).edgeBeneath(layers[0]!, false), await coverageOf(layers, { inkShareOf: () => 0.5 }).edgeBeneath(layers[0]!, false)];
    expect([drawn(toned!.edge), drawn(toned!.content)]).toEqual([drawn(plain!.edge), "00055000"]);
  });
});

describe("바깥 폴더가 가리는 모양", () => {
  it("폴더마다 마스크와 클리핑을 곱한다", async () => {
    const layers = [
      bar(0, 0, 8, { parentIndex: 1, clipToBelow: true, clipBase: 4 }),
      clipLayer({ index: 1, kind: "folder", parentIndex: 2, mask: maskOf(0, 6) }),
      clipLayer({ index: 2, kind: "folder", clipToBelow: true, clipBase: 5, mask: maskOf(1, 8) }),
      clipLayer({ index: 3, kind: "folder", mask: maskOf(0, 1) }),
      bar(4, 0, 4, { parentIndex: 1 }),
      bar(5, 2, 8),
    ];
    const coverage = coverageOf(layers);
    expect(drawn(await coverage.surroundings(layers[0]!, true))).toBe("00990000");
    expect(drawn(await coverage.surroundings(layers[0]!, false))).toBe("00999900");
    // 가린 폴더만 센다.
    expect([...coverage.hidingFolders].sort()).toEqual([1, 2]);
  });

  it("꺼진 마스크와 아무것도 가리지 않는 마스크는 없는 것으로 본다", async () => {
    const inside = bar(0, 0, 8, { parentIndex: 1 });
    const mask = maskOf(0, 1);
    expect(await around([inside, clipLayer({ index: 1, kind: "folder", mask: { ...mask, enabled: false } })])).toBe("없음");
    expect(await around([inside, clipLayer({ index: 1, kind: "folder", mask: { ...mask, defaultValue: 255 } })])).toBe("없음");
    expect(await around([inside, clipLayer({ index: 1, kind: "folder", mask: { ...mask, defaultValue: 0, values: null } })])).toBe("없음");
    // 값을 싱크로 받은 마스크.
    const media = new Map([[1, { mask: { extent: { x: 0, y: 0, width: 1, height: 1 }, data: Uint8Array.of(0) } }]]);
    expect(await around([inside, clipLayer({ index: 1, kind: "folder", mask: { ...mask, defaultValue: 255, values: null } })], { mediaByLayerIndex: media })).toBe("09999999");
  });

  it("폴더의 마스크는 마스크의 변환과 바깥 폴더의 변환을 따라 옮긴다", async () => {
    const move = (x: number): ClipTimelineTransform => ({ ...still, position: { x, y: 0 } });
    const inside = bar(0, 0, 8, { parentIndex: 1 });
    // 폴더 자신의 변환은 내용에만 걸린다.
    expect(await around([inside, clipLayer({ index: 1, kind: "folder", mask: maskOf(0, 2), transform: move(5), maskTransform: move(1) })])).toBe("09900000");
    expect(await around([inside, clipLayer({ index: 1, kind: "folder", parentIndex: 2, mask: maskOf(0, 2) }), clipLayer({ index: 2, kind: "folder", transform: move(3) })])).toBe("00099000");
  });

  it("오래 쓰지 않은 모양은 버리고 다시 만든다", async () => {
    const folders = Array.from({ length: 12 }, (_value, at) => clipLayer({ index: at, kind: "folder", mask: maskOf(at % 8, 8) }));
    const inner = folders.map((folder, at) => bar(12 + at, 0, 8, { parentIndex: folder.index }));
    let made = 0;
    const layers = [...folders, ...inner];
    const coverage = coverageOf(layers, { pace: async () => { made += 1; } });
    const first = await coverage.surroundings(inner[0]!, false);
    expect(await coverage.surroundings(inner[0]!, false)).toBe(first);
    expect(made).toBe(1);
    for (const layer of inner.slice(1)) await coverage.surroundings(layer, false);
    expect(made).toBe(12);
    const again = await coverage.surroundings(inner[0]!, false);
    expect(again).not.toBe(first);
    expect(again).toEqual(first);
  });
});

describe("레이어 효과의 테두리", () => {
  /** 굵기 1인 테두리. 이웃한 칸은 꽉 차고 그다음 칸은 절반이다. */
  const edged = clipEdgeEffects({ width: 1 });

  it("기준이 덮는 모양에 테두리도 든다. 폴더의 테두리는 안의 것을 모두 합친 모양에 두른다", async () => {
    expect(await around([clipped(), bar(1, 3, 5, edged)])).toBe("04999940");
    const folder = clipLayer({ index: 1, kind: "folder", ...edged });
    expect(await around([clipped(), folder, bar(2, 2, 3, { parentIndex: 1 }), bar(3, 3, 4, { parentIndex: 1 })])).toBe("49999400");
    // 안에 든 레이어의 테두리도 폴더의 모양에 든다.
    expect(await around([clipped(), { ...folder, ...clipLayer({ index: 1, kind: "folder" }) }, bar(2, 0, 1, { parentIndex: 1, ...edged })])).toBe("99400000");
    // 절반만 덮은 그림에 두른 테두리는 그림 자리에서 191, 이웃에서 159, 그다음에서 63이다. 그림 자리는 그림을 더해 223이 된다.
    const faint = bar(1, 3, 5, { ...edged, pixels: Uint8Array.from({ length: WIDTH * 4 }, (_value, at) => (at % 4 === 3 && (at >> 2 === 3 || at >> 2 === 4) ? 128 : 0)) });
    expect(await around([clipped(), faint])).toBe("02688620");
  });

  it("레이어의 마스크는 테두리까지 가리고, 마스크를 먼저 거는 설정이면 자른 모양에 두른다", async () => {
    const base = bar(1, 3, 5, { ...edged, mask: maskOf(4, 8) });
    expect(await around([clipped(), base])).toBe("00009940");
    expect(await around([clipped(), { ...base, masksBeforeEffects: true }])).toBe("00499940");
  });

  it("컷 틀 폴더의 테두리는 컷의 틀 안에만 있고, 컷의 테두리는 그 위에 온다", async () => {
    const border: ClipArtPiece = { kind: "ink", ink: { x: [7.5], y: [0.5], radius: [0.5] }, color: "#000000", opacity: 1 };
    const frameOf = (index: number) => (index === 1 ? { ring: [2, 0, 6, 0, 6, 1, 2, 1], borders: [border] } : undefined);
    expect(await around([clipped(), clipLayer({ index: 1, kind: "frame-folder", ...edged }), bar(2, 3, 4, { parentIndex: 1 })], { frameOf })).toBe("00999409");
  });

  /** 첫 레이어 아래에 따로 놓을 테두리와 그 위에 올 그림. */
  const beneath = async (layers: readonly ClipLayer[], source: Partial<ClipCoverageSource> = {}, pieces?: readonly ClipArtPiece[], clip = true): Promise<readonly string[] | null> => {
    const found = await coverageOf(layers, source).edgeBeneath(layers[0]!, clip, pieces);
    return found === null ? null : [drawn(found.edge), drawn(found.content)];
  };

  it("따로 놓을 테두리와 그림은 레이어의 마스크와 바깥에서 가리는 것으로 자른다", async () => {
    const layer = bar(0, 3, 5, edged);
    expect(await beneath([layer])).toEqual(["04999940", "00099000"]);
    expect(await beneath([{ ...layer, mask: maskOf(4, 8) }])).toEqual(["00009940", "00009000"]);
    expect(await beneath([{ ...layer, mask: maskOf(4, 8), masksBeforeEffects: true }])).toEqual(["00499940", "00009000"]);
    const inside = [{ ...layer, parentIndex: 1 }, clipLayer({ index: 1, kind: "folder", mask: maskOf(0, 4) })];
    expect(await beneath(inside)).toEqual(["04990000", "00090000"]);
    // 레이어 자신의 클리핑은 묻는 대로 건다.
    const onBase = [{ ...layer, clipToBelow: true, clipBase: 1 }, bar(1, 0, 3)];
    expect(await beneath(onBase)).toEqual(["04900000", "00000000"]);
    expect(await beneath(onBase, {}, undefined, false)).toEqual(["04999940", "00099000"]);
  });

  it("조각을 주면 레이어 전체가 아니라 그것들에만 두른다", async () => {
    const pieces: readonly ClipArtPiece[] = [{ kind: "shape", shape: { points: [0, 0, 2, 0, 2, 1, 0, 1], color: "#000000", opacity: 1 } }];
    expect(await beneath([bar(0, 6, 8, { ...edged, mask: maskOf(0, 3) })], {}, pieces)).toEqual(["99900000", "99000000"]);
  });

  it("테두리가 꺼졌거나 두를 그림이 없거나 모든 곳을 덮으면 놓을 것이 없다", async () => {
    expect(await beneath([bar(0, 3, 5)])).toBeNull();
    expect(await beneath([bar(0, 0, 0, edged)])).toBeNull();
    expect(await beneath([clipLayer({ index: 0, kind: "fill", ...edged })])).toBeNull();
    expect(await beneath([clipLayer({ index: 0, kind: "fill", ...edged, mask: maskOf(2, 4) })])).toBeNull();
    // 마스크를 먼저 거는 채움은 마스크의 모양에 두른다.
    expect(await beneath([clipLayer({ index: 0, kind: "fill", ...edged, mask: maskOf(2, 4), masksBeforeEffects: true })])).toEqual(["49999400", "00990000"]);
  });
});

describe("한 장으로 합치는 폴더 안의 모양", () => {
  /** 폴더 0을 한 장으로 합친다. */
  const home = clipLayer({ index: 0, kind: "folder", mask: maskOf(0, 4), opacity: 0.5 });
  const passed = clipLayer({ index: 1, kind: "folder", passThrough: true });
  const inside = { parentIndex: 0 };
  const homeOf = (layers: readonly ClipLayer[]) => (layer: ClipLayer): ClipLayer | undefined => (layer.index === 0 || layer.parentIndex === null ? undefined : layers[0]);
  const groundOf = async (layers: readonly ClipLayer[], index: number, source: Partial<ClipCoverageSource> = {}): Promise<string> =>
    drawn(await coverageOf(layers, { homeOf: homeOf(layers), ...source }).groundOf(layers[index]!));

  it("레이어와 섞일 것은 폴더에서 먼저 그려진 것뿐이다. 폴더의 마스크와 불투명도는 합친 뒤에 걸린다", async () => {
    const layers = [home, bar(1, 0, 1, inside), bar(2, 0, 8, inside), bar(3, 2, 5, inside), bar(4, 4, 7, { ...inside, opacity: 0.5 }), bar(5, 7, 8, { ...inside, visible: false }), bar(6, 0, 8)];
    expect(await groundOf(layers, 2)).toBe("00999550");
    expect(await groundOf(layers, 4)).toBe("00000000");
  });

  it("사이에 낀 폴더에서는 레이어보다 아래에 있는 것만, 그 폴더의 마스크와 불투명도를 걸어 센다", async () => {
    const middle = clipLayer({ index: 1, kind: "folder", ...inside, opacity: 0.5, mask: maskOf(2, 8) });
    const layers = [home, middle, bar(2, 0, 8, { parentIndex: 1 }), bar(3, 0, 4, { parentIndex: 1 }), bar(4, 6, 8, inside)];
    expect(await groundOf(layers, 2)).toBe("00550099");
  });

  it("페이지나 기준에 바로 얹는 레이어의 바탕은 다 차 있다", async () => {
    const layers = [home, bar(1, 0, 8, inside), bar(2, 2, 5, inside), bar(3, 0, 1)];
    expect(await groundOf(layers, 3)).toBe("없음");
    expect(await groundOf(layers, 1, { isJoined: ({ index }) => index === 1 })).toBe("없음");
  });

  it("용지가 없으면 페이지에서도 먼저 그려진 것하고만 섞인다", async () => {
    const layers = [bar(0, 0, 1), passed, bar(2, 0, 8, { parentIndex: 1 }), bar(3, 1, 3, { parentIndex: 1 }), bar(4, 5, 7, { opacity: 0.5 }), bar(5, 7, 8, { visible: false })];
    expect(await groundOf(layers, 2, { hasPaper: false, homeOf: () => undefined })).toBe("09900550");
    expect(await groundOf(layers, 4, { hasPaper: false, homeOf: () => undefined })).toBe("00000000");
    // 기준에 이은 레이어의 바탕은 기준이고, 합성 폴더의 바탕은 그 폴더의 내용이다.
    expect(await groundOf(layers, 2, { hasPaper: false, homeOf: () => undefined, isJoined: ({ index }) => index === 2 })).toBe("없음");
    expect(await groundOf(layers, 2, { hasPaper: false, homeOf: ({ parentIndex }) => (parentIndex === 1 ? layers[1] : undefined) })).toBe("09900000");
  });

  it("폴더 안의 보정은 사이에 낀 폴더의 마스크와 클리핑만 따른다. 폴더의 마스크는 내용에 이미 걸려 있다", async () => {
    const within = async (middle: Partial<ClipLayer>, source: Partial<ClipCoverageSource> = {}, clipBase: number | null = null): Promise<string> => {
      const layers = [home, clipLayer({ index: 1, kind: "folder", ...inside, ...middle }), clipLayer({ index: 2, kind: "adjustment", parentIndex: 1, clipBase }), bar(3, 5, 8, { parentIndex: 1 }), bar(4, 0, 3, inside)];
      return drawn(await coverageOf(layers, source).adjustedWithin(layers[2]!, layers[0]!, clipBase !== null));
    };
    expect(await within({})).toBe("없음");
    expect(await within({ mask: maskOf(2, 6) })).toBe("00999900");
    expect(await within({ mask: maskOf(2, 6), clipToBelow: true, clipBase: 4 })).toBe("00900000");
    // 폴더를 통째로 이었으면 기준의 모양은 Studio가 자른다.
    expect(await within({ mask: maskOf(2, 6), clipToBelow: true, clipBase: 4 }, { isJoined: ({ index }) => index === 1 })).toBe("00999900");
    expect(await within({ mask: maskOf(2, 6) }, {}, 3)).toBe("00000900");
    // 컷으로 옮긴 폴더는 컷의 틀이 마스크다.
    const frame = { ring: [1, 0, 3, 0, 3, 1, 1, 1], borders: [] };
    expect(await within({ mask: maskOf(2, 6) }, { frameOf: (index) => (index === 1 ? frame : undefined) })).toBe("09900000");
    expect(await within({}, { frameOf: (index) => (index === 0 ? frame : undefined) })).toBe("없음");
  });
});

describe("레이어를 고르는 물음", () => {
  it("클리핑된 레이어는 기준이 숨으면 함께 숨는다", () => {
    const shown = (base: Partial<ClipLayer>, own: Partial<ClipLayer> = {}): boolean => {
      const layers = [clipped(own), bar(1, 0, 1, base)];
      return isClipLayerShown(layers, layers[0]!);
    };
    expect(shown({})).toBe(true);
    expect(shown({ visible: false })).toBe(false);
    expect(shown({ timelineHidden: true })).toBe(false);
    expect(shown({}, { visible: false })).toBe(false);
    expect(shown({}, { timelineHidden: true })).toBe(false);
    // 기준이 없으면 자신의 숨김만 본다.
    expect(shown({ visible: false }, { clipBase: null })).toBe(true);
  });

  it("클리핑의 기준과 기준 폴더에 든 레이어를 가려낸다", () => {
    const layers = [clipped(), clipLayer({ index: 1, kind: "folder" }), bar(2, 0, 1, { parentIndex: 1 }), bar(3, 0, 1)];
    expect(layers.map(coverageOf(layers).isWithinBase)).toEqual([false, true, true, false]);
  });

  it("합성 폴더에 든 레이어는 그 폴더 안에서만 기준인지 본다. 폴더가 합친 모양은 바탕을 보고 알파를 색에 넣어 지킨다", () => {
    const layers = [
      clipped(),
      clipLayer({ index: 1, kind: "folder" }),
      bar(2, 0, 1, { parentIndex: 1, clipToBelow: true, clipBase: 3 }),
      bar(3, 0, 1, { parentIndex: 1 }),
      clipLayer({ index: 4, kind: "folder", parentIndex: 1 }),
      bar(5, 0, 1, { parentIndex: 4 }),
    ];
    const homeOf = ({ parentIndex }: ClipLayer) => (parentIndex === null ? undefined : layers[1]);
    expect(layers.map(coverageOf(layers, { homeOf }).isWithinBase)).toEqual([false, true, false, true, false, false]);
    // 모양은 묻는 쪽이 있으면 남긴다.
    expect(layers.map(coverageOf(layers, { homeOf }).isShapeUsed)).toEqual([false, true, true, true, true, true]);
  });

  it("알파를 색에 넣어 얹는 레이어가 있는 합성 폴더에서는 든 레이어의 모양을 모두 다시 쓴다", () => {
    const shapes = (compositeMode: string, isComposed = true, hasPaper = true): readonly boolean[] => {
      const layers = [clipLayer({ index: 0, kind: "folder" }), bar(1, 0, 1, { parentIndex: 0, compositeMode }), bar(2, 0, 1, { parentIndex: 0 }), bar(3, 0, 1)];
      const homeOf = ({ parentIndex }: ClipLayer) => (parentIndex === null || !isComposed ? undefined : layers[0]);
      return layers.map(coverageOf(layers, { homeOf, hasPaper }).isShapeUsed);
    };
    expect(shapes("glow-dodge")).toEqual([false, true, true, false]);
    expect(shapes("glow-add")).toEqual([false, false, false, false]);
    // 합치지 않는 폴더에서는 바탕이 페이지라 모양을 묻지 않는다.
    expect(shapes("glow-dodge", false)).toEqual([false, false, false, false]);
    // 용지가 없으면 페이지에 먼저 그린 것의 모양을 묻는다.
    expect(shapes("glow-dodge", false, false)).toEqual([true, true, true, true]);
    expect(shapes("glow-dodge", true, false)).toEqual([false, true, true, false]);
    expect(shapes("glow-add", false, false)).toEqual([false, false, false, false]);
  });

  it("다른 레이어를 자르거나 테두리를 두른 폴더에 든 레이어의 모양은 다시 쓴다", () => {
    const layers = [
      clipped(),
      bar(1, 0, 1),
      clipLayer({ index: 2, kind: "folder", ...clipEdgeEffects() }),
      clipLayer({ index: 3, kind: "folder", parentIndex: 2 }),
      bar(4, 0, 1, { parentIndex: 3 }),
      bar(5, 0, 1, clipEdgeEffects()),
      clipLayer({ index: 6, kind: "folder" }),
      bar(7, 0, 1, { parentIndex: 6 }),
    ];
    expect(layers.map(coverageOf(layers).isShapeUsed)).toEqual([false, true, false, true, true, false, false, false]);
  });
});
