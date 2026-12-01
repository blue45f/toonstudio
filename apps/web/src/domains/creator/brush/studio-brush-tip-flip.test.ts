/**
 * 브러시 팁 뒤집기(Procreate Brush Studio › Shape › Flip X / Flip Y, Photoshop Shape Dynamics › Flip X/Y Jitter) 시험.
 *
 * 공개 문구: Procreate 는 모양을 가로·세로로 뒤집고, Photoshop 의 Flip Jitter 는 도장마다 무작위로 뒤집는다. 이 구현은 도장마다
 * 뒤집을 확률(1 = 항상, 0.5 = 무작위)을 두고, 팁 알파 맵을 거울처럼 뒤집어 표본 팁·R8 팁·SVG 내보내기가 같은 맵을 그린다.
 * 보조 팁은 합성 전체를 함께 뒤집는다(오프셋 거울, 한쪽만 뒤집으면 상대 회전 반대). 끄면(기본) 키가 없고 dab 도 그대로다.
 */
import { describe, expect, it } from "vitest";

import { planStudioCausalDynamicBrushDepositsV2 } from "../studio-causal-dynamic-brush-deposit-v2";
import { planStudioDynamicBrushCoverageMarks } from "../studio-dynamic-brush-coverage-renderer";
import { exportPageToSvg, type SvgExportEl } from "../export/studio-svg-export";
import {
  normalizeStudioBrushDynamicsSettings,
  planStudioDynamicBrush,
  serializeStudioBrushDynamicsSettingsCanonical,
  studioBrushDynamicsPresetSettings,
  type StudioDynamicBrushDab,
} from "./studio-brush-dynamics";
import { updateStudioBrushDynamicsScatterCount } from "./studio-brush-dynamics-editor";
import { studioBrushTipFlipFor } from "./studio-brush-dynamics-scatter-count";
import { flipStudioBrushTipAlphaMap } from "./studio-brush-tip-flip";
import { composeNormalizedStudioBrushTipLayerDab } from "./studio-brush-tip-composition";
import { encodeStudioBrushTipAlphaMapBase64, type StudioBrushTipAlphaMap } from "./studio-brush-tip-stamp";

const preset = studioBrushDynamicsPresetSettings("ink-particle");

function map(size: number, paint: (x: number, y: number) => number, revision?: string): StudioBrushTipAlphaMap {
  const alphas = new Float32Array(size * size);
  for (let y = 0; y < size; y += 1) for (let x = 0; x < size; x += 1) alphas[y * size + x] = paint(x, y);
  return { size, alphas, shape: "hard", softness: 0, custom: true, ...(revision === undefined ? {} : { revision }) };
}

describe("팁 뒤집기 · 알파 맵", () => {
  const source = map(4, (x, y) => x * 10 + y, "tip-7");

  it("뒤집기가 없으면 같은 맵, 가로는 열·세로는 행을 거울처럼, 둘 다면 180° 회전이다", () => {
    expect(flipStudioBrushTipAlphaMap(source, {})).toBe(source);
    expect(flipStudioBrushTipAlphaMap(null, { flipX: true })).toBeNull();
    const at = (m: StudioBrushTipAlphaMap, x: number, y: number) => m.alphas[y * m.size + x];
    const fx = flipStudioBrushTipAlphaMap(source, { flipX: true });
    const fy = flipStudioBrushTipAlphaMap(source, { flipY: true });
    const fxy = flipStudioBrushTipAlphaMap(source, { flipX: true, flipY: true });
    for (let y = 0; y < 4; y += 1) {
      for (let x = 0; x < 4; x += 1) {
        expect(at(fx, x, y)).toBe(at(source, 3 - x, y));
        expect(at(fy, x, y)).toBe(at(source, x, 3 - y));
        expect(at(fxy, x, y)).toBe(at(source, 3 - x, 3 - y));
      }
    }
  });

  it("뒤집힌 맵은 캐시되고, 내용 revision 은 원본과 달라 내보내기 캐시가 원본 그림을 다시 쓰지 않는다", () => {
    const first = flipStudioBrushTipAlphaMap(source, { flipX: true });
    expect(flipStudioBrushTipAlphaMap(source, { flipX: true })).toBe(first);
    expect(first.revision).toBe("tip-7#flip-1");
    expect(flipStudioBrushTipAlphaMap(source, { flipY: true }).revision).toBe("tip-7#flip-2");
    expect(flipStudioBrushTipAlphaMap(map(2, () => 1), { flipX: true })).not.toHaveProperty("revision");
  });
});

describe("팁 뒤집기 · 설정과 dab 결정", () => {
  it("0·숫자가 아니면 키가 없고 1 을 넘으면 1 이며, 예전 정규 JSON 은 그대로다", () => {
    expect(serializeStudioBrushDynamicsSettingsCanonical(preset)).not.toMatch(/tipFlip/);
    const settings = normalizeStudioBrushDynamicsSettings({ ...preset, tipFlipX: 2, tipFlipY: Number.NaN });
    expect(settings.tipFlipX).toBe(1);
    expect(settings).not.toHaveProperty("tipFlipY");
    expect(normalizeStudioBrushDynamicsSettings(settings)).toEqual(settings);
    const edited = updateStudioBrushDynamicsScatterCount(preset, { flipY: 0.5 });
    expect(edited.tipFlipY).toBe(0.5);
    expect(updateStudioBrushDynamicsScatterCount(edited, { flipY: 0 })).not.toHaveProperty("tipFlipY");
  });

  it("확률 1 은 항상, 0.5 는 도장마다 약 절반을 시드·순번으로 정하고 가로·세로는 서로 따로다", () => {
    expect(studioBrushTipFlipFor({ seed: 3 }, 5)).toEqual({});
    expect(studioBrushTipFlipFor({ seed: 3, tipFlipX: 1 }, 5)).toEqual({ flipX: true });
    const draws = Array.from({ length: 4000 }, (_, index) => studioBrushTipFlipFor({ seed: 11, tipFlipX: 0.5, tipFlipY: 0.5 }, index));
    const share = (predicate: (flags: { flipX?: true; flipY?: true }) => boolean) => draws.filter(predicate).length / draws.length;
    expect(share((flags) => flags.flipX === true)).toBeGreaterThan(0.46);
    expect(share((flags) => flags.flipX === true)).toBeLessThan(0.54);
    expect(share((flags) => flags.flipX === true && flags.flipY === true)).toBeGreaterThan(0.21);
    expect(share((flags) => flags.flipX === true && flags.flipY === true)).toBeLessThan(0.29);
    expect(studioBrushTipFlipFor({ seed: 11, tipFlipX: 0.5 }, 17)).toEqual(studioBrushTipFlipFor({ seed: 11, tipFlipX: 0.5 }, 17));
  });

  it("기본 프리셋 인과 적층 계획과 일반 계획이 dab 에 뒤집기를 싣고, 끄면 키가 없다", () => {
    const points = [0, 0, 120, 0, 240, 0], pressures = [1, 1, 1];
    const causal = (extra: object) => {
      const planned = planStudioCausalDynamicBrushDepositsV2({
        points, pressures, settings: normalizeStudioBrushDynamicsSettings({ ...preset, seed: 4, ...extra }), maximumDabs: 8192,
      });
      if (!planned.ok) throw new Error("expected a causal plan");
      return planned.dabs;
    };
    expect(causal({ tipFlipX: 1 }).every((dab) => dab.flipX === true && dab.flipY === undefined)).toBe(true);
    expect(causal({}).every((dab) => !("flipX" in dab) && !("flipY" in dab))).toBe(true);
    const { depositPipeline: _pipeline, ...generic } = preset;
    const plan = (extra: object) => planStudioDynamicBrush({
      points, pressures, baseWidth: 8, baseOpacity: 1, seed: 4, settings: { ...generic, ...extra },
    }).dabs;
    const plain = plan({}), flipped = plan({ tipFlipY: 1 });
    expect(flipped.map(({ x, y, size }) => [x, y, size])).toEqual(plain.map(({ x, y, size }) => [x, y, size]));
    expect(flipped.every((dab) => dab.flipY === true)).toBe(true);
  });
});

describe("팁 뒤집기 · 보조 팁 합성과 렌더", () => {
  const layer = normalizeStudioBrushDynamicsSettings({
    ...preset, tipLayers: [{ tip: { shape: "hard" }, offsetX: 0.5, offsetY: 0.25, angle: 30, scale: 0.5 }],
  }).tipLayers[0]!;
  const dab = { x: 100, y: 50, size: 40, angle: 0, roundness: 1, opacity: 1, flow: 1 };

  it("가로로 뒤집으면 보조 팁 오프셋의 가로가 반대, 상대 각도도 반대이고 뒤집기를 물려받는다", () => {
    const plain = composeNormalizedStudioBrushTipLayerDab(dab, layer)!;
    const mirrored = composeNormalizedStudioBrushTipLayerDab({ ...dab, flipX: true }, layer)!;
    expect(mirrored.x - dab.x).toBeCloseTo(-(plain.x - dab.x), 9);
    expect(mirrored.y).toBeCloseTo(plain.y, 9);
    expect(mirrored.angle).toBeCloseTo(-plain.angle, 9);
    expect(mirrored.flipX).toBe(true);
    // 둘 다 뒤집으면 180° 회전이라 상대 각도는 그대로다.
    expect(composeNormalizedStudioBrushTipLayerDab({ ...dab, flipX: true, flipY: true }, layer)!.angle).toBeCloseTo(plain.angle, 9);
  });

  it("커버리지 렌더러는 비대칭 팁(왼쪽 절반만 칠함)을 뒤집힌 dab 에서 거울 맵으로 그리고, 자리·크기·각도는 같다", () => {
    const size = 16;
    const bytes = new Uint8Array(size * size);
    for (let y = 0; y < size; y += 1) for (let x = 0; x < size / 2; x += 1) bytes[y * size + x] = 255;
    const dynamics = normalizeStudioBrushDynamicsSettings({
      ...preset,
      tip: { shape: "hard", softness: 0, alphaMapBase64: encodeStudioBrushTipAlphaMapBase64(bytes), alphaMapSize: size },
      tipLayers: [],
      grain: { amount: 0 },
    });
    const one: StudioDynamicBrushDab = {
      index: 0, progress: 0, sourceX: 200, sourceY: 100, x: 200, y: 100, size: 40, opacity: 1, flow: 1,
      spacing: 1, scatter: 0, angle: 0, roundness: 1,
    };
    const texturedMark = (sample: StudioDynamicBrushDab) => {
      const plan = planStudioDynamicBrushCoverageMarks({
        dabVariations: [[sample]], dynamics, dynamicSeed: 1, stroke: "#000000", stampGrid: 7, markBudget: 10_000,
      });
      if (!plan.ok) throw new Error(`unexpected coverage rejection: ${plan.reason}`);
      const mark = plan.marks.find((candidate) => candidate.texture?.kind === "alpha-map");
      if (!mark || mark.texture?.kind !== "alpha-map") throw new Error("expected a textured tip mark");
      return mark;
    };
    const plain = texturedMark(one), flipped = texturedMark({ ...one, flipX: true });
    if (plain.texture?.kind !== "alpha-map" || flipped.texture?.kind !== "alpha-map") throw new Error("expected alpha-map textures");
    const plainMap = plain.texture.alphaMap, flippedMap = flipped.texture.alphaMap;
    // 첫 행: 원래는 왼쪽 끝이 칠해지고 오른쪽 끝이 비며, 뒤집으면 반대다.
    expect([plainMap.alphas[0], plainMap.alphas[size - 1]]).toEqual([1, 0]);
    expect([flippedMap.alphas[0], flippedMap.alphas[size - 1]]).toEqual([0, 1]);
    expect([flipped.x, flipped.y, flipped.radiusX, flipped.radiusY, flipped.angleRadians])
      .toEqual([plain.x, plain.y, plain.radiusX, plain.radiusY, plain.angleRadians]);
  });

  it("SVG 내보내기도 비대칭 팁은 뒤집으면 달라지고, 둥근 팁은 뒤집어도 같다", () => {
    const size = 16;
    const bytes = new Uint8Array(size * size);
    for (let y = 0; y < size; y += 1) for (let x = 0; x < size / 2; x += 1) bytes[y * size + x] = 255;
    const asymmetricTip = { shape: "hard", softness: 0, alphaMapBase64: encodeStudioBrushTipAlphaMapBase64(bytes), alphaMapSize: size };
    const svg = (extra: object) => {
      const element: SvgExportEl = {
        id: "flip", type: "draw", kind: "freehand", brush: "ink-particle", points: [20, 30, 180, 34], pressures: [1, 1],
        stroke: "#203040", strokeWidth: 24, brushDynamics: normalizeStudioBrushDynamicsSettings({ ...preset, grain: { amount: 0 }, ...extra }),
      };
      return exportPageToSvg({ width: 200, height: 60, bg: "#ffffff", elements: [element] }).svg;
    };
    expect(svg({ tip: asymmetricTip, tipFlipX: 1 })).not.toBe(svg({ tip: asymmetricTip }));
    expect(svg({ tipFlipX: 1, tipFlipY: 1 })).toBe(svg({}));
  });
});
