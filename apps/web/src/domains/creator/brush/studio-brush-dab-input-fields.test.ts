/**
 * 도장이 자기 위치의 펜 입력에서 받아 적는 값 시험. 그리는 중과 확정에 쓰는 인과 적층 계획과 전체 획 계획이 같은 규칙으로 적고,
 * 그 값을 쓰지 않는 브러시의 도장에는 키가 생기지 않아야 한다.
 */
import { describe, expect, it } from "vitest";

import { planStudioCausalDynamicBrushDepositsV2 } from "../workspace/causal-dynamic-brush-deposit";
import { studioBrushDabInputFields, studioBrushDabInputFieldsAreActive } from "./studio-brush-dab-input-fields";
import {
  normalizeStudioBrushDynamicsSettings,
  planStudioDynamicBrush,
  studioBrushDynamicsPresetSettings,
  type StudioBrushDynamicsSettings,
  type StudioDynamicBrushDab,
} from "./studio-brush-dynamics";
import {
  bridgeStudioDynamicDabsToDryMediaV1,
  createStudioDryMediaMutableDabScratch,
  resolveStudioDynamicBrushMaterialIdentity,
  streamStudioDryMediaVariationDabsV1,
} from "./studio-dry-media-dynamic-bridge";

import type { StudioBrushTextureDepthControlSettingsV1 } from "./studio-brush-texture-combine";

const PRESET = studioBrushDynamicsPresetSettings("ink-particle");
const LIVE: StudioBrushTextureDepthControlSettingsV1 = { source: "pressure", perDab: true };

function brush(depthControl: StudioBrushTextureDepthControlSettingsV1 | null, extra: StudioBrushDynamicsSettings = {}) {
  return normalizeStudioBrushDynamicsSettings({
    ...PRESET,
    seed: 77,
    taper: { enabled: false },
    grain: { amount: 0.8, scale: 6, texture: { mode: "multiply", depth: 0.8, depthControl } },
    ...extra,
  });
}

const POINTS = [0, 0, 40, 0, 80, 0, 120, 0], PRESSURES = [0.1, 0.4, 0.7, 1];

function causal(settings: ReturnType<typeof brush>, count = 4, input: Record<string, unknown> = {}): readonly StudioDynamicBrushDab[] {
  const planned = planStudioCausalDynamicBrushDepositsV2({
    points: POINTS.slice(0, count * 2), pressures: PRESSURES.slice(0, count), settings, maximumDabs: 4_096, ...input,
  });
  if (!planned.ok) throw new Error(planned.reason);
  return planned.dabs;
}

function wholeStroke(settings: ReturnType<typeof brush>, input: Record<string, unknown> = {}): readonly StudioDynamicBrushDab[] {
  const { depositPipeline: _pipeline, ...legacy } = settings;
  return planStudioDynamicBrush({
    points: POINTS, pressures: PRESSURES, baseWidth: 8, baseOpacity: 1, seed: 77, settings: legacy, ...input,
  }).dabs;
}

const scalesOf = (dabs: readonly StudioDynamicBrushDab[]) => dabs.map(({ textureDepthScale }) => textureDepthScale);

describe("도장이 펜 입력에서 받아 적는 값", () => {
  const sample = { pressure: 0.25, tangentialPressure: 0, speed: 0, tiltX: 0, tiltY: 0, twist: 0 };

  it("질감 깊이 배율만 켠 브러시는 그 값만, 색 변주도 켠 브러시는 둘 다 적는다", () => {
    expect(studioBrushDabInputFieldsAreActive(brush(LIVE))).toBe(true);
    expect(studioBrushDabInputFields(brush(LIVE), sample, 0)).toEqual({ textureDepthScale: 0.25 });
    const both = brush(LIVE, { colorDynamics: { strokeSecondaryJitter: 1 } });
    expect(studioBrushDabInputFieldsAreActive(both)).toBe(true);
    expect(Object.keys(studioBrushDabInputFields(both, sample, 0)).sort()).toEqual(["subColorMix", "textureDepthScale"]);
  });

  it("받아 적을 것이 없는 브러시는 빈 값이고 켜짐도 아니다", () => {
    for (const settings of [brush(null), brush({ source: "pressure" }), brush({ ...LIVE, strength: 0 }), normalizeStudioBrushDynamicsSettings(PRESET)]) {
      expect(studioBrushDabInputFieldsAreActive(settings)).toBe(false);
      expect(studioBrushDabInputFields(settings, sample, 0)).toEqual({});
    }
  });
});

describe.each([
  ["인과 적층 계획(그리는 중·확정)", causal],
  ["전체 획 계획", wholeStroke],
] as const)("%s", (_name, plan) => {
  it("도장마다 그 자리의 필압으로 질감 깊이 배율을 적는다", () => {
    const dabs = plan(brush(LIVE));
    expect(dabs.length).toBeGreaterThan(10);
    const scales = scalesOf(dabs);
    expect(scales[0]!).toBeCloseTo(0.1, 1);
    expect(scales.at(-1)!).toBeCloseTo(1, 1);
    for (let index = 1; index < scales.length; index += 1) expect(scales[index]!).toBeGreaterThanOrEqual(scales[index - 1]! - 1e-9);
  });

  it("반대로를 켜면 가볍게 누른 도장이 더 깊다", () => {
    const scales = scalesOf(plan(brush({ ...LIVE, invert: true })));
    expect(scales[0]!).toBeCloseTo(0.9, 1);
    expect(scales.at(-1)!).toBeCloseTo(0, 1);
  });

  it("표시가 없는 예전 설정은 도장에 키가 생기지 않고 나머지 값도 그대로다", () => {
    const legacy = plan(brush({ source: "pressure" }));
    expect(legacy.some((dab) => "textureDepthScale" in dab)).toBe(false);
    expect(legacy).toEqual(plan(brush(null)));
    const live = plan(brush(LIVE)).map(({ textureDepthScale: _scale, ...dab }) => dab);
    expect(live).toEqual(legacy);
  });
});

describe("전체 획 계획의 다른 입력", () => {
  it("기울기·속도·배럴 압력·회전·방향도 그 도장의 값으로 적는다", () => {
    const dabs = (source: string, input: Record<string, unknown>) => scalesOf(wholeStroke(brush({ ...LIVE, source }), input));
    const rising = (values: readonly (number | undefined)[], first: number, last: number) => {
      expect(values[0]!).toBeCloseTo(first, 1);
      expect(values.at(-1)!).toBeCloseTo(last, 1);
    };
    rising(dabs("tilt", { tiltXs: [0, 30, 60, 90], tiltYs: [0, 0, 0, 0] }), 0, 1);
    rising(dabs("speed", { speeds: [0, 0.5, 1, 2] }), 0, 1);
    rising(dabs("tangential-pressure", { tangentialPressures: [-1, -0.4, 0.4, 1] }), 0, 1);
    rising(dabs("twist", { twists: [0, 60, 120, 180] }), 0, 0.5);
    // 오른쪽으로 곧게 그은 획의 진행 방향은 0도다.
    expect(new Set(dabs("direction", {}))).toEqual(new Set([0]));
    // 기울이지 않은 펜에는 기울기 방향이 없어 값도 적지 않는다.
    expect(wholeStroke(brush({ ...LIVE, source: "tilt-azimuth" })).some((dab) => "textureDepthScale" in dab)).toBe(false);
  });
});

describe("인과 적층 계획의 도장들", () => {
  it("앞부분만 계획해도 같은 도장의 값이 같다", () => {
    const full = causal(brush(LIVE)), prefix = causal(brush(LIVE), 3);
    expect(prefix.length).toBeGreaterThan(5);
    for (const dab of prefix) {
      expect(dab.textureDepthScale).toBe(full.find(({ index }) => index === dab.index)!.textureDepthScale);
    }
  });

  it("같은 자리에 흩뿌린 나머지 도장도 같은 필압 값을 적는다", () => {
    const dabs = causal(brush(LIVE, { stampsPerPosition: 3 }));
    const groups = new Map<number, Set<number | undefined>>();
    for (const dab of dabs) {
      const station = dab.distanceFromStrokeStart ?? -1;
      groups.set(station, (groups.get(station) ?? new Set()).add(dab.textureDepthScale));
    }
    expect(dabs.length).toBeGreaterThan(groups.size);
    for (const values of groups.values()) {
      expect(values.size).toBe(1);
      expect(values.has(undefined)).toBe(false);
    }
  });
});

describe("마른 재료 다리", () => {
  it("갈래로 나눈 도장이 원래 도장의 질감 깊이 배율을 이어받는다", () => {
    const source = causal(brush(LIVE));
    const bridged = bridgeStudioDynamicDabsToDryMediaV1({ brushId: "charcoal", seed: 77, dabs: source });
    if (!bridged.ok) throw new Error(bridged.reason);
    const { adjustedDabs, laneCount } = bridged.receipt;
    expect(scalesOf(adjustedDabs)).toEqual(source.flatMap(({ textureDepthScale }) => Array(laneCount).fill(textureDepthScale)));

    const identity = resolveStudioDynamicBrushMaterialIdentity("charcoal");
    if (!identity) throw new Error("목탄의 재료 정체성을 찾지 못했습니다.");
    const streamed: (number | undefined)[] = [];
    const mixed = source.map((dab, index) => (index % 4 === 3 ? { ...dab, textureDepthScale: undefined } : dab));
    const result = streamStudioDryMediaVariationDabsV1(identity, 77, mixed, createStudioDryMediaMutableDabScratch(), (dab) => {
      streamed.push(dab.textureDepthScale);
      return "ok";
    });
    expect(result.ok).toBe(true);
    // 앞 도장의 값이 배율 없는 다음 도장에 남지 않는다.
    expect(streamed).toEqual(mixed.flatMap(({ textureDepthScale }) => Array(laneCount).fill(textureDepthScale)));
  });
});
