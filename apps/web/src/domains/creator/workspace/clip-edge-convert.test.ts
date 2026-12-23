/** `.clip` 레이어 효과 '테두리'를 그림에 합치거나 칸에 그리는 규칙. */
import { describe, expect, it } from "vitest";
import type { ClipLayer } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-document-types";
import { paintClipEdge, type ClipEdge } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-edge-paint";
import { clipEdgeEffects, clipLayer, clipLineEffects } from "./clip-convert-test-kit";
import {
  clipEdgePlane,
  clipEdgeReach,
  clipMissingEffectNote,
  clipShownEdge,
  dimClipEdgeUnder,
  isClipMaskedBeforeEffects,
  joinClipEdge,
  type ClipBakedEffect,
  type ClipEdgeJoin,
} from "./clip-edge-convert";
import type { ClipPlaneGrid } from "./clip-plane";

const pace = async (): Promise<void> => {};
const EDGE: ClipEdge = { width: 1, color: { r: 200, g: 100, b: 0 }, followsOpacity: false, isAliased: false, followsPreviewColor: false };
const layer = (partial: Partial<ClipLayer> = {}): ClipLayer => clipLayer({ index: 0, kind: "raster", ...clipEdgeEffects(), ...partial });

describe("clipMissingEffectNote", () => {
  it("켜진 효과 가운데 옮기지 못한 것만 알린다", () => {
    const { effects } = clipEdgeEffects();
    const noteOf = (partial: Partial<ClipLayer>, baked: ClipBakedEffect = null) => clipMissingEffectNote(layer(partial), baked);
    expect(noteOf({})).toBeNull();
    expect(noteOf({ effects: { ...effects, enabled: [] } })).toBeNull();
    expect(noteOf({ effects: { ...effects, enabled: ["edge", "tone", "line"] } })).toBe("톤·선 추출 효과는 적용하지 않고 원본 그대로 가져왔어요.");
    expect(noteOf({ effects: { ...effects, enabled: ["edge", "tone", "line"] } }, "merged")).toBe("선 추출 효과는 적용하지 않고 원본 그대로 가져왔어요.");
    expect(noteOf({ effects: { ...effects, enabled: ["edge", "tone"] } }, "merged")).toBeNull();
    expect(noteOf({ effects: { ...effects, enabled: ["water-edge", "texture-map"] } }, "merged")).toBe("텍스처 효과는 적용하지 않고 원본 그대로 가져왔어요.");
    // 결로 쓰는 레이어에서는 테두리를 옮기지 않는다.
    expect(noteOf({ effects: { ...effects, enabled: ["edge", "texture-map"] } }, "texture")).toBe("테두리 효과는 적용하지 않고 원본 그대로 가져왔어요.");
    expect(noteOf({ effects: { ...effects, enabled: ["texture-map"] } }, "texture")).toBeNull();
    // 톤을 건 그림이 결이 되므로 톤은 빠지지 않는다.
    expect(noteOf({ effects: { ...effects, enabled: ["tone", "line", "texture-map"] } }, "texture")).toBe("선 추출 효과는 적용하지 않고 원본 그대로 가져왔어요.");
    // 선 추출은 채움에 걸 수 없고, 설정을 읽지 못하면 옮기지 못한다.
    const { effects: lined } = clipLineEffects();
    expect(noteOf({ kind: "raster", effects: lined }, "merged")).toBeNull();
    expect(noteOf({ kind: "raster", effects: { ...lined, line: null } }, "merged")).toBe("선 추출 효과는 적용하지 않고 원본 그대로 가져왔어요.");
    expect(noteOf({ kind: "fill", effects: { ...lined, enabled: ["tone", "line"] } }, "merged")).toBe("선 추출 효과는 적용하지 않고 원본 그대로 가져왔어요.");
    expect(noteOf({ effects: { ...effects, enabled: ["water-edge"] } })).toBe("수채 경계 효과는 적용하지 않고 원본 그대로 가져왔어요.");
    expect(noteOf(clipEdgeEffects({ width: Number.NaN }))).toBe("테두리 효과는 적용하지 않고 원본 그대로 가져왔어요.");
    expect(noteOf({ effects: null })).toBe("레이어 효과의 설정을 읽지 못해 효과 없이 가져왔어요.");
    expect(noteOf({ effects: null, effectsAttached: false })).toBeNull();
  });
});

describe("clipShownEdge", () => {
  const blue = { drawColorEnabled: true, drawColor: { r: 0, g: 0, b: 255 }, drawSubColor: { r: 255, g: 255, b: 0 } };

  it("바깥 폴더의 레이어 컬러는 테두리의 색도 바꾸고, 레이어 자신의 레이어 컬러는 바꾸지 않는다", () => {
    const folder = clipLayer({ index: 0, kind: "folder", ...blue });
    const inside = layer({ index: 1, parentIndex: 0, ...clipEdgeEffects({ color: { r: 0, g: 0, b: 0 } }) });
    expect(clipShownEdge([folder, inside], inside)?.color).toEqual({ r: 0, g: 0, b: 255 });
    const own = layer({ ...clipEdgeEffects({ color: { r: 0, g: 0, b: 0 } }), ...blue });
    expect(clipShownEdge([own], own)?.color).toEqual({ r: 0, g: 0, b: 0 });
    expect(clipShownEdge([folder], folder)).toBeNull();
  });
});

describe("isClipMaskedBeforeEffects", () => {
  const mask = { extent: { x: 0, y: 0, width: 1, height: 1 }, defaultValue: 0, values: Uint8Array.of(255), storedBlocks: 1, enabled: true };

  it("켜진 마스크와, 테두리나 톤이 있고 마스크를 먼저 거는 설정일 때만 참이다", () => {
    const isMasked = (partial: Partial<ClipLayer>, isToned = false) => isClipMaskedBeforeEffects(layer(partial), isToned);
    expect(isMasked({ mask, masksBeforeEffects: true })).toBe(true);
    expect([isMasked({ mask }), isMasked({ mask }, true)]).toEqual([false, false]);
    expect(isMasked({ mask: null, masksBeforeEffects: true }, true)).toBe(false);
    expect(isMasked({ mask: { ...mask, enabled: false }, masksBeforeEffects: true }, true)).toBe(false);
    expect([isMasked({ mask, masksBeforeEffects: true, effects: null }), isMasked({ mask, masksBeforeEffects: true, effects: null }, true)]).toEqual([false, true]);
  });
});

describe("clipEdgeReach", () => {
  it("둘레를 두르면 굵기보다 0.5px 넓고, 불투명도를 따르면 0.5px 좁다", () => {
    expect(clipEdgeReach({ ...EDGE, width: 4 })).toBe(4.5);
    expect(clipEdgeReach({ ...EDGE, width: 4, followsOpacity: true })).toBe(3.5);
    expect(clipEdgeReach({ ...EDGE, width: 0.2, followsOpacity: true })).toBe(0);
  });
});

describe("clipEdgePlane", () => {
  const grid = (step: number): ClipPlaneGrid => ({ step, width: 12, height: 5, density: 1 });
  const dot = (x: number, y: number): Uint8Array => Uint8Array.from({ length: 60 }, (_value, index) => (index === y * 12 + x ? 255 : 0));

  it("칸의 크기에 맞춰 굵기를 줄이고, 캔버스를 벗어난 곳은 버린다", async () => {
    const plane = (await clipEdgePlane(dot(1, 1), grid(4), { ...EDGE, width: 9.5 }, pace))!;
    // 반지름은 (9.5 + 0.5) ÷ 4 = 2.5칸이다.
    const row = [...plane.subarray(12, 24)];
    expect(row).toEqual([255, 255, 255, 255, 127, 0, 0, 0, 0, 0, 0, 0]);
    expect([...plane.subarray(48, 60)].every((value) => value < 255)).toBe(true);
  });

  it("칸이 화소보다 크면 딱 자른 테두리도 덮는 넓이만큼 옅게 남긴다", async () => {
    const values = async (step: number): Promise<readonly number[]> => [...new Set((await clipEdgePlane(dot(5, 2), grid(step), { ...EDGE, width: 2 * step - 0.4, isAliased: true }, pace))!)].sort((a, b) => a - b);
    expect(await values(1)).toEqual([0, 255]);
    expect((await values(2)).length).toBeGreaterThan(2);
  });

  it("오른쪽 끝에 닿은 테두리가 다음 줄로 넘어가지 않는다", async () => {
    const plane = (await clipEdgePlane(dot(11, 1), grid(1), { ...EDGE, width: 2 }, pace))!;
    for (let row = 0; row < 5; row += 1) expect([...plane.subarray(row * 12, row * 12 + 8)]).toEqual(new Array(8).fill(0));
    expect([...plane.subarray(20, 24)]).toEqual([127, 255, 255, 255]);
  });

  it("덮은 곳이 없으면 null이다", async () => {
    expect(await clipEdgePlane(new Uint8Array(60), grid(1), EDGE, pace)).toBeNull();
  });
});

describe("dimClipEdgeUnder", () => {
  it("따로 얹은 테두리와 그림이, 폴더에서 합친 다음 한 번에 얹은 것과 같은 색이 되게 한다", () => {
    const [backdrop, edgeColor, contentColor] = [30, 250, 120];
    const mix = (under: number, over: number, alpha: number): number => under + (over - under) * alpha;
    for (const inner of [1, 0.4]) {
      for (const outer of [1, 0.7, 0.2]) {
        for (const [edge, content] of [[255, 255], [255, 128], [100, 60], [255, 0], [0, 255]] as const) {
          // 폴더의 그림: 알파를 곱해 둔 색과 알파.
          const alpha = 1 - (1 - (edge / 255) * inner) * (1 - (content / 255) * inner);
          const color = (edgeColor * (edge / 255) * inner) * (1 - (content / 255) * inner) + contentColor * (content / 255) * inner;
          const expected = backdrop * (1 - alpha * outer) + color * outer;
          const dimmed = dimClipEdgeUnder(Uint8Array.of(edge), Uint8Array.of(content), { inner, outer })[0]! / 255;
          const shown = mix(mix(backdrop, edgeColor, dimmed * inner * outer), contentColor, (content / 255) * inner * outer);
          expect(Math.abs(shown - expected)).toBeLessThan(0.6);
        }
      }
    }
  });

  it("그림이 모든 곳을 덮는 레이어도 같은 식을 쓴다", () => {
    expect([...dimClipEdgeUnder(Uint8Array.of(255, 80), null, { inner: 1, outer: 0.5 })]).toEqual([0, 0]);
    expect([...dimClipEdgeUnder(Uint8Array.of(255, 80), null, { inner: 1, outer: 1 })]).toEqual([255, 80]);
  });
});

describe("joinClipEdge", () => {
  const still = { center: { x: 0, y: 0 }, position: { x: 0, y: 0 }, scaleX: 1, scaleY: 1, rotationDegrees: 0 };
  /** 가로 3칸: 불투명, 절반, 투명. */
  const data = Uint8Array.of(10, 20, 30, 255, 40, 50, 60, 128, 0, 0, 0, 0);
  const picture: ClipEdgeJoin["picture"] = { extent: { x: 100, y: 50, width: 3, height: 1 }, data, transforms: [] };
  const join = (edge: Partial<ClipEdge> = {}, overrides: Partial<ClipEdgeJoin> = {}) => joinClipEdge({ ...EDGE, ...edge }, { picture, shown: data, mask: undefined, opacity: 1, ...overrides }, pace);
  const pixelAt = (joined: NonNullable<Awaited<ReturnType<typeof join>>>, x: number, y: number): readonly number[] => {
    const at = ((y - joined.extent.y) * joined.extent.width + x - joined.extent.x) * 4;
    return [...joined.data.subarray(at, at + 4)];
  };

  it("칸을 테두리만큼 넓히고, 그림 아래에 테두리의 색을 깐다", async () => {
    const joined = (await join())!;
    expect(joined.extent).toEqual({ x: 98, y: 48, width: 6, height: 5 });
    expect(pixelAt(joined, 100, 50)).toEqual([10, 20, 30, 255]);
    // 절반만 덮은 화소에는 테두리의 색이 절반 비친다.
    expect(pixelAt(joined, 101, 50)).toEqual([Math.round(40 * (128 / 255) + 200 * (127 / 255)), Math.round(50 * (128 / 255) + 100 * (127 / 255)), Math.round(60 * (128 / 255)), 255]);
    expect(pixelAt(joined, 99, 50)).toEqual([200, 100, 0, 255]);
    expect(pixelAt(joined, 98, 48)[3]).toBe(0);
  });

  it("미리 거는 불투명도는 테두리와 그림에 하나씩 건다", async () => {
    const joined = (await join({}, { opacity: 0.5 }))!;
    // 그림 0.5 위에 테두리 0.5 × 0.5가 비친다.
    const [r, , , alpha] = pixelAt(joined, 100, 50);
    expect(alpha).toBe(Math.round(255 * 0.75));
    expect(r).toBe(Math.round((10 * 0.5 + 200 * 0.25) / 0.75));
    expect(pixelAt(joined, 99, 50)).toEqual([200, 100, 0, 128]);
  });

  it("마스크를 먼저 걸면 자른 모양에 두른다", async () => {
    const joined = (await join({}, { mask: Uint8Array.of(0, 255, 255) }))!;
    expect(joined.extent.x).toBe(99);
    expect(pixelAt(joined, 100, 50)[0]).toBe(200);
  });

  it("톤을 건 그림이 있으면 테두리는 톤을 걸기 전의 그림에 두르고, 그 위에 톤을 건 그림을 얹는다", async () => {
    // 톤은 첫 화소를 흰 점 사이로 비우고, 둘째 화소를 검게 찍었다.
    const replaced = Uint8Array.of(0, 0, 0, 0, 0, 0, 0, 255, 0, 0, 0, 0);
    const joined = (await join({}, { replaced, mask: Uint8Array.of(255, 128, 255) }))!;
    expect(joined.extent).toEqual((await join({}, { mask: Uint8Array.of(255, 128, 255) }))!.extent);
    expect(pixelAt(joined, 100, 50)).toEqual([200, 100, 0, 255]);
    // 마스크는 톤을 건 그림에 이미 걸려 있어 다시 곱하지 않는다.
    expect(pixelAt(joined, 101, 50)).toEqual([0, 0, 0, 255]);
  });

  it("원본이 캔버스보다 촘촘하면 그만큼 굵게 두른다. 넓이를 잃는 변환이면 두르지 않는다", async () => {
    const reachOf = async (scaleX: number, scaleY: number): Promise<number | undefined> => {
      const placed = { ...picture, transforms: [{ ...still, scaleX, scaleY }, still] };
      const joined = await join({ width: 3.5 }, { picture: placed });
      return joined === null ? undefined : 100 - joined.extent.x;
    };
    expect(await reachOf(1, 1)).toBe(4);
    expect(await reachOf(0.5, -0.5)).toBe(8);
    expect(await reachOf(2, 2)).toBe(2);
    expect(await reachOf(0, 1)).toBeUndefined();
  });

  it("보통은 표현색 미리보기를 걸기 전의 그림에 두르고, 설정에 따라 건 그림에 두른다", async () => {
    // 미리보기가 옅은 화소를 지운 그림.
    const shown = Uint8Array.of(0, 0, 0, 255, 255, 255, 255, 0, 0, 0, 0, 0);
    const width = async (followsPreviewColor: boolean): Promise<number> => (await join({ followsPreviewColor }, { shown }))!.extent.width;
    expect([await width(false), await width(true)]).toEqual([6, 5]);
  });

  it("칠한 곳이 없으면 null이다", async () => {
    const empty = { ...picture, data: new Uint8Array(12) };
    expect(await join({}, { picture: empty, shown: empty.data })).toBeNull();
  });

  it("두르는 식은 판독기의 것 그대로다", async () => {
    const around = (await paintClipEdge({ width: 3, height: 1, data: Uint8Array.of(255, 128, 0) }, { ...EDGE, width: 2 }, 1, pace))!;
    const joined = (await join({ width: 2 }))!;
    const alphas = joined.data.filter((_value, index) => index % 4 === 3);
    // 그림이 없는 화소의 알파는 테두리의 알파다.
    around.data.forEach((value, index) => {
      const isInside = Math.floor(index / around.width) === -around.y && index % around.width >= -around.x && index % around.width < 3 - around.x;
      if (!isInside) expect(alphas[index]).toBe(value);
    });
  });
});
