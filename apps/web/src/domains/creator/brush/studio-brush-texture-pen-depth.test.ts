/**
 * 도장마다 다른 질감 깊이 시험. 도장이 받아 적는 값은 입력이 정한 깊이 배율 하나이고, 렌더러는 그 배율로 도장의 그레인을
 * 고른다. 살아 있는 깊이 컨트롤이 없는 브러시(예전 저장본 포함)는 배율도 새 그레인 객체도 생기지 않아야 한다.
 */
import { describe, expect, it } from "vitest";

import { normalizeStudioBrushDynamicsSample } from "./studio-brush-dynamics-evaluate";
import {
  createStudioBrushFootprintGrainKernel,
  evaluateStudioBrushFootprintGrainKernel,
  evaluateStudioBrushPointGrainAtAnchor,
  resolveStudioBrushGrainKernelDabAnchorInto,
  retargetStudioBrushFootprintGrainKernel,
} from "./studio-brush-footprint-grain-kernel";
import {
  normalizeStudioBrushGrainSettings,
  resolveNormalizedStudioBrushFootprintGrainAlphaMultiplierAt,
  type NormalizedStudioBrushGrainSettings,
  type StudioBrushGrainSettings,
} from "./studio-brush-material-dynamics";
import {
  resolveStudioBrushTextureControlledDabDepthV1,
  studioBrushTextureIsPlainMultiplyV1,
  type StudioBrushTextureDepthControlSettingsV1,
  type StudioBrushTextureDepthControlSourceV1,
} from "./studio-brush-texture-combine";
import {
  createStudioBrushDabGrainResolver,
  studioBrushDabTextureDepthScale,
} from "./studio-brush-texture-pen-depth";

const LIVE: StudioBrushTextureDepthControlSettingsV1 = { source: "pressure", perDab: true };

function grain(input: StudioBrushGrainSettings): NormalizedStudioBrushGrainSettings {
  return normalizeStudioBrushGrainSettings({ amount: 0.8, scale: 6, contrast: 0.4, seed: 3, ...input });
}

function textureOf(settings: NormalizedStudioBrushGrainSettings) {
  if (!settings.texture) throw new Error("질감 섹션이 없습니다.");
  return settings.texture;
}

describe("도장의 깊이 배율", () => {
  it("살아 있는 필압 컨트롤이면 세게 누를수록 크고, 배율은 설정의 세기·곡선·반대로를 따른다", () => {
    const scale = (control: Partial<StudioBrushTextureDepthControlSettingsV1>, pressure: number) =>
      studioBrushDabTextureDepthScale(
        textureOf(grain({ texture: { depth: 0.8, depthControl: { ...LIVE, ...control } } })),
        normalizeStudioBrushDynamicsSample({ pressure }),
      );
    expect(scale({}, 0.25)).toBeCloseTo(0.25);
    expect(scale({}, 1)).toBe(1);
    expect(scale({ strength: 0.5 }, 0)).toBe(0.5);
    expect(scale({ curve: 2 }, 0.5)).toBeCloseTo(0.25);
    expect(scale({ invert: true }, 0.25)).toBeCloseTo(0.75);
  });

  it("입력원마다 브러시의 다른 입력 반응과 같은 0~1 값을 읽는다", () => {
    const sample = normalizeStudioBrushDynamicsSample(
      { pressure: 0.3, tangentialPressure: -0.2, speed: 0.8, tiltX: 0, tiltY: 45, twist: 180, direction: -90 },
      { maxSpeed: 1.6 },
    );
    const expected: Readonly<Record<StudioBrushTextureDepthControlSourceV1, number>> = {
      pressure: 0.3,
      "tangential-pressure": 0.4,
      speed: 0.5,
      tilt: 0.5,
      "tilt-magnitude": 0.5,
      "tilt-azimuth": 0.25,
      twist: 0.5,
      direction: 0.75,
    };
    for (const [source, value] of Object.entries(expected)) {
      const texture = textureOf(grain({ texture: { depth: 1, depthControl: { ...LIVE, source } } }));
      expect([source, studioBrushDabTextureDepthScale(texture, sample)]).toEqual([source, expect.closeTo(value, 10)]);
    }
  });

  it("질감이 없거나 표시가 없는 컨트롤이거나 그 입력이 비어 있으면 배율이 없다", () => {
    const sample = normalizeStudioBrushDynamicsSample({ pressure: 0.2 });
    expect(studioBrushDabTextureDepthScale(grain({}).texture, sample)).toBeUndefined();
    expect(studioBrushDabTextureDepthScale(grain({ texture: { depth: 0.5 } }).texture, sample)).toBeUndefined();
    expect(studioBrushDabTextureDepthScale(
      grain({ texture: { depth: 0.5, depthControl: { source: "pressure" } } }).texture, sample,
    )).toBeUndefined();
    expect(studioBrushDabTextureDepthScale(
      grain({ texture: { depth: 0.5, depthControl: { ...LIVE, strength: 0 } } }).texture, sample,
    )).toBeUndefined();
    // 기울이지 않은 펜에는 기울기 방향이 없다.
    expect(studioBrushDabTextureDepthScale(
      grain({ texture: { depth: 0.5, depthControl: { ...LIVE, source: "tilt-azimuth" } } }).texture, sample,
    )).toBeUndefined();
  });
});

describe("도장마다 그레인 고르기", () => {
  const settings = grain({
    movement: 0.3,
    texture: {
      mode: "height", depth: 0.8, depthJitter: 0.5, minimumDepth: 0.2, brightness: 0.1, contrast: 0.2,
      invert: true, soft: true, invertForEraser: true, depthControl: { ...LIVE, strength: 0.9 },
    },
  });

  it("배율이 없는 도장에는 원래 그레인을 그대로 쓴다", () => {
    const resolve = createStudioBrushDabGrainResolver(settings, 11);
    expect(resolve({})).toBe(settings);
    expect(resolve(undefined)).toBe(settings);
    const plain = grain({});
    expect(createStudioBrushDabGrainResolver(plain, 11)({ textureDepthScale: 0.2 })).toBe(plain);
  });

  it("배율이 있으면 흔들림·최소 깊이까지 합친 깊이로 바꾸고, 다른 질감 값은 그대로 둔다", () => {
    const resolve = createStudioBrushDabGrainResolver(settings, 11);
    const texture = textureOf(settings);
    for (const pressure of [0, 0.35, 1]) {
      const scale = studioBrushDabTextureDepthScale(texture, normalizeStudioBrushDynamicsSample({ pressure }));
      const resolved = resolve({ textureDepthScale: scale });
      expect(resolved).toEqual({
        ...settings,
        texture: {
          ...texture,
          // 렌더러는 흔들림을 획마다 한 번(도장 0번) 뽑으므로 합친 깊이도 같은 값을 쓴다.
          depth: resolveStudioBrushTextureControlledDabDepthV1(texture, 11, 0, { pressure }),
          depthJitter: 0,
          minimumDepth: 0,
          depthControl: null,
        },
      });
    }
    // 원래 설정은 바뀌지 않는다.
    expect(texture).toMatchObject({ depth: 0.8, depthJitter: 0.5, minimumDepth: 0.2 });
  });

  it("같은 배율이 이어지면 같은 그레인을 다시 쓴다", () => {
    const resolve = createStudioBrushDabGrainResolver(settings, 11);
    const first = resolve({ textureDepthScale: 0.4 });
    expect(resolve({ textureDepthScale: 0.4 })).toBe(first);
    expect(resolve({ textureDepthScale: 0.5 })).not.toBe(first);
  });

  it("값을 더 고르지 않은 곱하기는 도장마다 곱하기 빠른 길을 그대로 쓴다", () => {
    const multiply = grain({ texture: { mode: "multiply", depth: 0.8, depthControl: LIVE } });
    expect(studioBrushTextureIsPlainMultiplyV1(textureOf(multiply))).toBe(false);
    const resolved = createStudioBrushDabGrainResolver(multiply, 11)({ textureDepthScale: 0.25 });
    expect(studioBrushTextureIsPlainMultiplyV1(textureOf(resolved))).toBe(true);
    expect(textureOf(resolved).depth).toBeCloseTo(0.2);
  });
});

describe("도장마다 발자국 결 커널 바꾸기", () => {
  const points = Array.from({ length: 24 }, (_, index) => ({
    x: 3.7 * index, y: 40 + 5.1 * (index % 7), radius: 1.5 + (index % 5), angle: index * 0.3,
  }));

  it("다시 겨눈 커널은 그 그레인으로 새로 만든 커널과 같은 값을 낸다", () => {
    for (const texture of [
      { mode: "multiply", depth: 0.8, depthControl: LIVE },
      { mode: "height", depth: 0.8, depthJitter: 0.4, depthControl: LIVE },
      { mode: "subtract", depth: 0.6, soft: true, depthControl: { ...LIVE, invert: true } },
    ]) {
      for (const movement of [0, 0.6]) {
        const settings = grain({ movement, texture });
        const resolve = createStudioBrushDabGrainResolver(settings, 91);
        const shared = createStudioBrushFootprintGrainKernel(12, 8, 91, settings);
        const anchor = new Float64Array(2), freshAnchor = new Float64Array(2);
        points.forEach(({ x, y, radius, angle }, index) => {
          const dabGrain = resolve(index % 6 === 5 ? {} : { textureDepthScale: (index % 9) / 8 });
          retargetStudioBrushFootprintGrainKernel(shared, dabGrain);
          const fresh = createStudioBrushFootprintGrainKernel(12, 8, 91, dabGrain);
          const footprint = evaluateStudioBrushFootprintGrainKernel(shared, x, y, radius, radius * 0.6, angle);
          expect(footprint).toBe(evaluateStudioBrushFootprintGrainKernel(fresh, x, y, radius, radius * 0.6, angle));
          expect(footprint).toBe(resolveNormalizedStudioBrushFootprintGrainAlphaMultiplierAt(
            x, y, radius, radius * 0.6, angle, 12, 8, 91, dabGrain,
          ));
          // 아주 작은 도장(반지름 0)은 한 점 표본으로 간다.
          expect(evaluateStudioBrushFootprintGrainKernel(shared, x, y, 0, 0, angle))
            .toBe(evaluateStudioBrushFootprintGrainKernel(fresh, x, y, 0, 0, angle));
          resolveStudioBrushGrainKernelDabAnchorInto(shared, x, y, anchor);
          resolveStudioBrushGrainKernelDabAnchorInto(fresh, x, y, freshAnchor);
          expect([...anchor]).toEqual([...freshAnchor]);
          expect(evaluateStudioBrushPointGrainAtAnchor(shared, x + 1, y - 2, anchor[0]!, anchor[1]!))
            .toBe(evaluateStudioBrushPointGrainAtAnchor(fresh, x + 1, y - 2, anchor[0]!, anchor[1]!));
        });
      }
    }
  });
});
