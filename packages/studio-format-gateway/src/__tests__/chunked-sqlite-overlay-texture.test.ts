/** 레이어 효과 '오버레이 텍스처'의 설정과, 그림의 짙은 정도로 아래 색을 바꾸는 식. */
import { describe, expect, it } from "vitest";

import { clipLayerOverlayTexture, clipTextureDensity } from "../chunked-sqlite-overlay-texture";

import type { ClipLayerEffects } from "../chunked-sqlite-effect-types";

type TextureMap = NonNullable<ClipLayerEffects["textureMap"]>;

const source = (textureMap: Partial<TextureMap> = {}, enabled: ClipLayerEffects["enabled"] = ["texture-map"], followsOpacity = false) => ({
  effects: {
    version: 2,
    enabled,
    edge: { enabled: enabled.includes("edge"), width: 1, color: { r: 0, g: 0, b: 0 }, antiAlias: true, followsOpacity, followsPreviewColor: false },
    tone: null,
    textureMap: { enabled: true, effectRate: 50, averageDensity: 128, ...textureMap },
    waterEdge: null,
    line: null,
  } satisfies ClipLayerEffects,
  expressionColor: null,
  previewColor: null,
});
const shiftsOf = (textureMap: Partial<TextureMap> = {}): Int16Array => clipLayerOverlayTexture(source(textureMap))!.shifts;

describe("clipLayerOverlayTexture", () => {
  it("평균보다 짙은 곳은 더하고 옅은 곳은 뺀다. 강도 50%면 차이의 절반이다", () => {
    const shifts = shiftsOf();
    expect(shifts).toHaveLength(256);
    expect([shifts[128], shifts[255], shifts[0], shifts[130]]).toEqual([0, 63, -64, 1]);
    // 소수는 늘 작은 쪽으로 버린다: ±1의 절반은 0과 −1이다.
    expect([shifts[129], shifts[127]]).toEqual([0, -1]);
  });

  it("강도는 256분의 몇으로 반올림한다", () => {
    // 30% → 76.8 → 77. (255 − 128) × 77 ÷ 256 = 38.2, −128 × 77 ÷ 256 = −38.5.
    const shifts = shiftsOf({ effectRate: 30 });
    expect([shifts[255], shifts[0]]).toEqual([38, -39]);
    expect(new Set(shiftsOf({ effectRate: 0 }))).toEqual(new Set([0]));
    expect([shiftsOf({ effectRate: 100, averageDensity: 0 })[255], shiftsOf({ effectRate: 100, averageDensity: 255 })[0]]).toEqual([255, -255]);
  });

  it("더하고 빼는 값은 채널의 범위를 넘지 않는다", () => {
    const shifts = shiftsOf({ effectRate: 100_000, averageDensity: 100 });
    expect([shifts[101], shifts[100], shifts[99]]).toEqual([255, 0, -255]);
  });

  it("꺼져 있거나 값을 읽지 못했으면 null이다", () => {
    expect(clipLayerOverlayTexture({ ...source(), effects: null })).toBeNull();
    expect(clipLayerOverlayTexture(source({}, []))).toBeNull();
    expect(clipLayerOverlayTexture(source({ effectRate: null }))).toBeNull();
    expect(clipLayerOverlayTexture(source({ averageDensity: null }))).toBeNull();
    expect(clipLayerOverlayTexture({ ...source(), effects: { ...source().effects, textureMap: null } })).toBeNull();
  });

  it("선 추출, 수채 경계, 불투명도를 따르는 테두리를 켠 레이어에는 걸지 않는다. 둘레를 두르는 테두리는 상관없다", () => {
    for (const kind of ["line", "water-edge"] as const) expect(clipLayerOverlayTexture(source({}, [kind, "texture-map"]))).toBeNull();
    expect(clipLayerOverlayTexture(source({}, ["edge", "texture-map"], true))).toBeNull();
    expect(clipLayerOverlayTexture(source({}, ["edge", "texture-map"]))).not.toBeNull();
  });

  it("톤을 켠 레이어에는 톤을 건 그림으로 건다. 선 추출이나 수채 경계를 함께 켜도 그렇다", () => {
    for (const kinds of [["tone"], ["tone", "line"], ["water-edge", "tone"]] as const) expect(clipLayerOverlayTexture(source({}, [...kinds, "texture-map"]))).not.toBeNull();
  });
});

describe("clipTextureDensity", () => {
  it("어두울수록 짙고, 투명한 만큼 옅다", () => {
    expect([clipTextureDensity(0, 0, 0, 255), clipTextureDensity(255, 255, 255, 255), clipTextureDensity(0, 0, 0, 0)]).toEqual([255, 0, 0]);
    // 세 채널의 평균 (10 + 20 + 31) ÷ 3 = 20.3은 20이다.
    expect(clipTextureDensity(10, 20, 31, 255)).toBe(235);
    expect(clipTextureDensity(10, 20, 31, 100)).toBe(Math.floor((235 * 100) / 255));
  });
});
