/** 레이어를 옮기면서 남지 않는 것 가운데 설정만 보고 아는 것을 알리는 말. */
import { describe, expect, it } from "vitest";
import type { ClipLayer } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-document-types";
import { clipEdgeEffects, clipLayer, clipToneEffects } from "./clip-convert-test-kit";
import { clipLayerNotes, type ClipLayerFate } from "./clip-layer-notes";

const PLAIN: ClipLayerFate = { isHiding: false, isSpread: false, baked: null };
const STILL = { center: { x: 0, y: 0 }, position: { x: 0, y: 0 }, scaleX: 1, scaleY: 1, rotationDegrees: 0 };
/** 알린 말의 종류. */
const kindsOf = (partial: Partial<ClipLayer> & Pick<ClipLayer, "kind">, fate: Partial<ClipLayerFate> = {}): readonly string[] => {
  const layer = clipLayer({ index: 0, ...partial });
  return clipLayerNotes([layer], layer, { ...PLAIN, ...fate }).map(({ kind }) => kind);
};

describe("clipLayerNotes", () => {
  it("알릴 것이 없으면 비어 있고, 여럿이면 정해진 차례로 온다", () => {
    expect(kindsOf({ kind: "raster" })).toEqual([]);
    const all: Partial<ClipLayer> = { transform: STILL, drawColorEnabled: true, outputAttribute: 1, ...clipToneEffects() };
    expect(kindsOf({ kind: "vector", ...all }, { isHiding: true, isSpread: true })).toEqual(["타임라인", "폴더", "폴더", "레이어 컬러", "밑그림", "레이어 효과"]);
  });

  it("키프레임의 변환은 이미지로 옮기지 않는 종류에서만 알린다", () => {
    expect((["vector", "text", "fill", "frame-folder", "raster", "folder"] as const).map((kind) => kindsOf({ kind, transform: STILL }).length)).toEqual([1, 1, 1, 1, 0, 0]);
  });

  it("숨긴 레이어에는 겹침과 색과 밑그림을 알리지 않는다", () => {
    const hidden: Partial<ClipLayer> = { effectiveVisible: false, drawColorEnabled: true, outputAttribute: 1 };
    expect(kindsOf({ kind: "folder", ...hidden }, { isHiding: true, isSpread: true })).toEqual(["폴더"]);
  });

  it("레이어 컬러는 폴더와 레이어를 나눠 말하고, 용지의 색은 레이어 컬러가 아니다", () => {
    const reasonOf = (kind: ClipLayer["kind"]): string | undefined => {
      const layer = clipLayer({ index: 0, kind, drawColorEnabled: true });
      return clipLayerNotes([layer], layer, PLAIN)[0]?.reason;
    };
    expect(reasonOf("folder")).toContain("폴더 안의 레이어에 입혀");
    expect(reasonOf("raster")).toContain("레이어 컬러는 레이어에 입혀");
    expect(reasonOf("paper")).toBeUndefined();
    // 결로 쓰는 레이어의 색은 보이지 않는다.
    expect(kindsOf({ kind: "raster", drawColorEnabled: true }, { baked: "texture" })).toEqual([]);
  });

  it("요소로 옮기지 않는 종류에는 효과가 빠졌다고 알리지 않는다", () => {
    expect((["raster", "text", "story-info", "audio"] as const).map((kind) => kindsOf({ kind, ...clipToneEffects() }))).toEqual([["레이어 효과"], ["레이어 효과"], [], []]);
    expect(kindsOf({ kind: "raster", ...clipToneEffects() }, { baked: "merged" })).toEqual([]);
    expect(kindsOf({ kind: "raster", ...clipEdgeEffects() })).toEqual([]);
  });
});
