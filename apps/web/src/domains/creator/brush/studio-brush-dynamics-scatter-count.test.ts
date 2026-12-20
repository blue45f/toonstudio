import { createHash } from "node:crypto";

import { describe, expect, it } from "vitest";

import identityBaseline from "../__fixtures__/scatter-count/identity-baseline.json";
import retunedMedia from "../__fixtures__/scatter-count/retuned-media.json";
import {
  appendStudioCausalDynamicBrushDepositsV3,
  beginStudioCausalDynamicBrushDepositV3,
  planStudioCausalDynamicBrushDepositsV2,
  planStudioCausalDynamicBrushDepositsV3,
  STUDIO_CAUSAL_DYNAMIC_BRUSH_MAX_DABS,
  studioCausalDynamicBrushBeginDabs,
  type StudioCausalDynamicBrushSampleV2,
} from "../workspace/causal-dynamic-brush-deposit";
import { planStudioDynamicBrushRender } from "../studio-dynamic-brush-render-plan";
import {
  isStudioDynamicBrushCausalDepositPipeline,
  normalizeStudioBrushDynamicsSettings,
  planStudioDynamicBrush,
  serializeStudioBrushDynamicsSettingsCanonical,
  STUDIO_BRUSH_DYNAMICS_PRESETS,
  STUDIO_DYNAMIC_BRUSH_DEPOSIT_PIPELINE_CAUSAL_V4,
  studioBrushDynamicsSettingsForBrushId,
  studioDynamicBrushDepositPipelineUsesContinuation,
  type NormalizedStudioBrushDynamicsSettings,
  type StudioDynamicBrushDab,
} from "./studio-brush-dynamics";
import { updateStudioBrushDynamicsScatterCount } from "./studio-brush-dynamics-editor";
import {
  STUDIO_BRUSH_SCATTER_COUNT_I18N_EN,
  STUDIO_BRUSH_SCATTER_COUNT_I18N_KO,
} from "./studio-brush-scatter-count-i18n";
import { STUDIO_BRUSH_DYNAMICS_VARIANTS } from "./studio-brush-dynamics-variants";
import { mergeStudioBrushMixTraitSection } from "./studio-brush-engine-mix";
import { materializeAllStudioBrushPackSelections } from "./studio-brush-pack-runtime";
import {
  normalizeStudioBrushScatterCountFields,
  resolveStudioBrushScatterStampCount,
} from "./studio-brush-dynamics-scatter-count";

import type { DrawEl } from "../studio-element-model";

// 변경 전 지문과 같은 입력 획(origin/main 1052c5c21에서 같은 계산으로 고정했다).
const COUNT = 24;
const q = (value: number): number => Math.round(value * 1000) / 1000;
const points = Array.from({ length: COUNT }, (_, i) => [20 + i * 9, q(60 + Math.sin(i * 0.7) * 18)]).flat();
const pressures = Array.from({ length: COUNT }, (_, i) => q(0.2 + 0.7 * (0.5 + 0.5 * Math.sin(i * 0.45))));
const speeds = Array.from({ length: COUNT }, (_, i) => q(0.2 + i * 0.05));
const tiltXs = Array.from({ length: COUNT }, (_, i) => (i % 7) * 5 - 15);
const tiltYs = Array.from({ length: COUNT }, (_, i) => (i % 5) * 4 - 8);
const twists = Array.from({ length: COUNT }, (_, i) => (i * 23) % 360);
const tangentialPressures = Array.from({ length: COUNT }, (_, i) => q(Math.sin(i * 0.3) * 0.5));
const stroke = { points, pressures, tangentialPressures, speeds, tiltXs, tiltYs, twists };

function digest(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex").slice(0, 16);
}

/** `설정 지문.계획 지문` — the fixture's format (see its `format` field). */
function fingerprint(brushId: string, settings: NormalizedStudioBrushDynamicsSettings): string {
  const legacy = planStudioDynamicBrush({
    ...stroke, baseWidth: 12, baseOpacity: settings.opacity.base, settings, maxDabs: 512,
  });
  const sized = normalizeStudioBrushDynamicsSettings({ ...settings, width: { ...settings.width, base: 12 } });
  const causal = isStudioDynamicBrushCausalDepositPipeline(sized.depositPipeline)
    ? studioDynamicBrushDepositPipelineUsesContinuation(sized.depositPipeline)
      ? planStudioCausalDynamicBrushDepositsV3({ ...stroke, settings: sized })
      : planStudioCausalDynamicBrushDepositsV2({
        ...stroke, settings: sized, maximumDabs: STUDIO_CAUSAL_DYNAMIC_BRUSH_MAX_DABS,
      })
    : null;
  const element = {
    id: `scatter-count-baseline:${brushId}`,
    type: "draw",
    kind: "freehand",
    mode: "pen",
    points: [...points],
    stroke: "#1d3f8f",
    strokeWidth: 12,
    opacity: 1,
    brush: brushId,
    pressures: [...pressures],
    tangentialPressures: [...tangentialPressures],
    speeds: [...speeds],
    tiltXs: [...tiltXs],
    tiltYs: [...tiltYs],
    twists: [...twists],
    brushDynamics: settings,
  } as DrawEl;
  const render = planStudioDynamicBrushRender(element, brushId, false);
  const plan = digest({
    legacy: digest({ dabs: legacy.dabs, capped: legacy.capped, totalLength: legacy.totalLength }),
    causal: causal ? digest(causal) : null,
    render: digest(render.status === "ready"
      ? {
        variations: render.plan.dabVariations,
        budget: render.plan.renderBudget,
        causal: render.plan.usesCausalDepositPlan,
      }
      : render),
  });
  return `${digest(serializeStudioBrushDynamicsSettingsCanonical(settings))}.${plan}`;
}

function catalogue(): Array<readonly [string, string, NormalizedStudioBrushDynamicsSettings]> {
  const entries: Array<readonly [string, string, NormalizedStudioBrushDynamicsSettings]> = [];
  for (const preset of STUDIO_BRUSH_DYNAMICS_PRESETS) {
    const settings = studioBrushDynamicsSettingsForBrushId(preset.id);
    if (settings) entries.push([`preset:${preset.id}`, preset.id, settings]);
  }
  for (const id of Object.keys(STUDIO_BRUSH_DYNAMICS_VARIANTS).sort()) {
    const settings = studioBrushDynamicsSettingsForBrushId(id);
    if (settings) entries.push([`variant:${id}`, id, settings]);
  }
  for (const selection of materializeAllStudioBrushPackSelections()) {
    entries.push([`pack:${selection.catalogId}`, selection.runtimeBrushId, selection.brushDynamics]);
  }
  return entries;
}

/** Spray-like test brush: no stamp-index-seeded spacing so station placement is count-independent. */
function sprayDynamics(overrides: Record<string, unknown> = {}): NormalizedStudioBrushDynamicsSettings {
  return normalizeStudioBrushDynamicsSettings({
    depositPipeline: STUDIO_DYNAMIC_BRUSH_DEPOSIT_PIPELINE_CAUSAL_V4,
    seed: 4242,
    width: { base: 10, mappings: [] },
    opacity: { base: 0.8, mappings: [] },
    flow: { base: 0.7, mappings: [] },
    spacingRatio: 0.5,
    spacing: { mappings: [], jitter: null },
    scatterRatio: 0.6,
    scatter: { mappings: [], jitter: null },
    angle: { base: 0, mappings: [], jitter: { mode: "add", amount: 90 } },
    roundness: { base: 1, mappings: [] },
    taper: { enabled: false },
    ...overrides,
  });
}

const LINE = Object.freeze([10, 40, 70, 40, 130, 40, 190, 40]);
const LINE_PRESSURES = Object.freeze([0.5, 0.5, 0.5, 0.5]);

function causalPlan(settings: NormalizedStudioBrushDynamicsSettings): readonly StudioDynamicBrushDab[] {
  const planned = planStudioCausalDynamicBrushDepositsV3({ points: LINE, pressures: LINE_PRESSURES, settings });
  if (!planned.ok) throw new Error(planned.reason);
  return planned.dabs;
}

function groupsBySource(dabs: readonly StudioDynamicBrushDab[]): number[] {
  const sizes: number[] = [];
  let previous: string | null = null;
  for (const dab of dabs) {
    const key = `${dab.sourceX}:${dab.sourceY}`;
    if (key === previous) sizes[sizes.length - 1]! += 1;
    else sizes.push(1);
    previous = key;
  }
  return sizes;
}

describe("scatter count identity (pre-change golden fingerprints)", () => {
  const v8Major = process.versions.v8.split(".")[0];
  const runtime = `${v8Major}/${process.platform}/${process.arch}`;
  const media = new Map(Object.entries(retunedMedia.entries));

  // 매체 설정이 바뀐 열 종도 원래 입력으로 다시 그려 모든 플랫폼의 기존 지문을 그대로 검증한다.
  it("keeps every preset, variant and pack brush byte-identical across settings, planners and render plans", () => {
    const expected: Readonly<Record<string, string>> = identityBaseline.entries;
    // The same V8 version rounds Math results differently on Darwin arm64 and Linux x64.
    // Preserve each raw fingerprint; do not quantize planner output or replace an existing column.
    const capturedColumns: Readonly<Record<string, number>> = identityBaseline.runtimePlanColumns;
    const planColumn = v8Major === "12" ? 1 : capturedColumns[runtime] ?? null;
    expect(planColumn, `no captured baseline for V8 ${process.versions.v8} on ${process.platform}/${process.arch}`).not.toBeNull();
    const compared = new Map<string, number>();
    const changed: Record<string, string> = {};
    const brushes = catalogue();
    expect(brushes.map(([key]) => key).sort()).toEqual(Object.keys(expected).sort());
    for (const [key, brushId, current] of brushes) {
      const original = key.startsWith("variant:") ? media.get(brushId)?.originalSettings : undefined;
      const settings = original ? normalizeStudioBrushDynamicsSettings(original) : current;
      const recorded = expected[key]!.split(".");
      const actual = fingerprint(brushId, settings);
      if (actual !== `${recorded[0]}.${recorded[planColumn ?? 0]}`) changed[key] = actual;
      const category = key.split(":")[0] ?? key;
      compared.set(category, (compared.get(category) ?? 0) + 1);
    }
    expect(changed).toEqual({});
    // Non-vacuous: at capture time all 3 presets, 66 variants and 207 pack brushes are compared.
    expect(Object.fromEntries([...compared].sort())).toEqual({ pack: 207, preset: 3, variant: 66 });
  }, 120_000);

  it("조정한 매체 열 종도 현재 설정과 한 번 찍는 기본 동작을 유지한다", () => {
    expect(media.size).toBe(10);
    for (const [id, { currentFingerprint }] of media) {
      const settings = studioBrushDynamicsSettingsForBrushId(id);
      if (!settings) throw new Error(`매체 설정 누락: ${id}`);
      const actual = fingerprint(id, settings);
      const explicit = normalizeStudioBrushDynamicsSettings({ ...settings, stampsPerPosition: 1, stampsPerPositionJitter: 0 });
      expect(actual.split(".")[0], id).toBe(currentFingerprint.split(".")[0]);
      expect(fingerprint(id, explicit), id).toBe(actual);
      // 플랫폼별 반올림 차이가 있어 추가 계획 지문은 변경 전 엔진으로 직접 확인한 환경에서만 비교한다.
      if (runtime === retunedMedia.runtime) expect(actual, id).toBe(currentFingerprint);
    }
  });

  it("adds no keys at the one-stamp identity, so explicit defaults serialize like older snapshots", () => {
    for (const [, , settings] of catalogue().slice(0, 12)) {
      const explicit = normalizeStudioBrushDynamicsSettings({ ...settings, stampsPerPosition: 1, stampsPerPositionJitter: 0 });
      expect(serializeStudioBrushDynamicsSettingsCanonical(explicit))
        .toBe(serializeStudioBrushDynamicsSettingsCanonical(settings));
      expect(explicit).not.toHaveProperty("stampsPerPosition");
      expect(explicit).not.toHaveProperty("stampsPerPositionJitter");
    }
  });
});

describe("scatter count i18n", () => {
  it("registers exactly the same non-empty keys in ko and en", () => {
    expect(Object.keys(STUDIO_BRUSH_SCATTER_COUNT_I18N_EN).sort())
      .toEqual(Object.keys(STUDIO_BRUSH_SCATTER_COUNT_I18N_KO).sort());
    for (const text of [
      ...Object.values(STUDIO_BRUSH_SCATTER_COUNT_I18N_KO),
      ...Object.values(STUDIO_BRUSH_SCATTER_COUNT_I18N_EN),
    ]) expect(text.trim()).not.toBe("");
  });
});

describe("scatter count normalization", () => {
  it("clamps to 1..16 integers and 0..1 jitter, dropping identity values", () => {
    expect(normalizeStudioBrushScatterCountFields({})).toEqual({});
    expect(normalizeStudioBrushScatterCountFields({ stampsPerPosition: 1, stampsPerPositionJitter: 0 })).toEqual({});
    expect(normalizeStudioBrushScatterCountFields({ stampsPerPosition: 40, stampsPerPositionJitter: 3 }))
      .toEqual({ stampsPerPosition: 16, stampsPerPositionJitter: 1 });
    expect(normalizeStudioBrushScatterCountFields({ stampsPerPosition: 3.6, stampsPerPositionJitter: -1 }))
      .toEqual({ stampsPerPosition: 4 });
    expect(normalizeStudioBrushScatterCountFields({ stampsPerPosition: "5", stampsPerPositionJitter: Number.NaN })).toEqual({});
    // Jitter survives a one-stamp count so the editor can set jitter before count.
    expect(normalizeStudioBrushScatterCountFields({ stampsPerPosition: 1, stampsPerPositionJitter: 0.25 }))
      .toEqual({ stampsPerPositionJitter: 0.25 });
  });

  it("is a canonical fixpoint and round-trips through the editor helper", () => {
    const edited = updateStudioBrushDynamicsScatterCount(sprayDynamics(), { count: 6, jitter: 0.4 });
    expect(edited.stampsPerPosition).toBe(6);
    expect(edited.stampsPerPositionJitter).toBe(0.4);
    expect(serializeStudioBrushDynamicsSettingsCanonical(edited))
      .toBe(serializeStudioBrushDynamicsSettingsCanonical(normalizeStudioBrushDynamicsSettings(edited)));
    const reset = updateStudioBrushDynamicsScatterCount(edited, { count: 1, jitter: 0 });
    expect(serializeStudioBrushDynamicsSettingsCanonical(reset))
      .toBe(serializeStudioBrushDynamicsSettingsCanonical(sprayDynamics()));
  });

  it("travels with the engine-mix scatter section and is cleared by a count-free source", () => {
    const counted = updateStudioBrushDynamicsScatterCount(sprayDynamics(), { count: 5, jitter: 0.5 });
    const plain = sprayDynamics({ seed: 7 });
    const mixedIn = mergeStudioBrushMixTraitSection("scatter-orientation", plain, counted);
    expect(mixedIn.stampsPerPosition).toBe(5);
    expect(mixedIn.stampsPerPositionJitter).toBe(0.5);
    const cleared = mergeStudioBrushMixTraitSection("scatter-orientation", counted, plain);
    expect(cleared).not.toHaveProperty("stampsPerPosition");
    expect(cleared).not.toHaveProperty("stampsPerPositionJitter");
  });
});

describe("scatter count multiplies stamps per spacing position", () => {
  it("emits count stamps at every causal position, each with its own seeded scatter offset and index", () => {
    const single = causalPlan(sprayDynamics());
    const counted = causalPlan(sprayDynamics({ stampsPerPosition: 4 }));
    expect(counted).toHaveLength(single.length * 4);
    expect(groupsBySource(counted)).toEqual(single.map(() => 4));
    expect(counted.map((dab) => dab.index)).toEqual(counted.map((_, index) => index));
    for (let position = 0; position < single.length; position += 1) {
      const group = counted.slice(position * 4, position * 4 + 4);
      expect(group[0]!.sourceX).toBeCloseTo(single[position]!.sourceX, 9);
      expect(group.slice(1).every((dab) => dab.distanceFromPrevious === 0)).toBe(true);
      // Distinct seeds: the four stamps land at four different scattered points with own angles.
      expect(new Set(group.map((dab) => `${dab.x}:${dab.y}`)).size).toBe(4);
      expect(new Set(group.map((dab) => dab.angle)).size).toBe(4);
      for (const dab of group) {
        expect(Math.hypot(dab.x - dab.sourceX, dab.y - dab.sourceY)).toBeLessThanOrEqual(dab.scatter + 1e-9);
      }
    }
  });

  it("emits count stamps at every legacy station and keeps the total inside maxDabs", () => {
    const settings = sprayDynamics({ depositPipeline: undefined });
    const input = { points: LINE, pressures: LINE_PRESSURES, baseWidth: 10, baseOpacity: 0.8 };
    const single = planStudioDynamicBrush({ ...input, settings }).dabs;
    const counted = planStudioDynamicBrush({
      ...input, settings: normalizeStudioBrushDynamicsSettings({ ...settings, stampsPerPosition: 3 }),
    }).dabs;
    expect(groupsBySource(counted)).toEqual(single.map(() => 3));
    expect(counted.map((dab) => dab.index)).toEqual(counted.map((_, index) => index));
    const capped = planStudioDynamicBrush({
      ...input, settings: normalizeStudioBrushDynamicsSettings({ ...settings, stampsPerPosition: 4 }), maxDabs: 10,
    });
    expect(capped.dabs.length).toBeLessThanOrEqual(10);
    expect(capped.dabs.at(-1)!.sourceX).toBeCloseTo(190, 6);
  });

  it("keeps spreading the legacy stroke when maxDabs is below twice the count", () => {
    const settings = normalizeStudioBrushDynamicsSettings({
      ...sprayDynamics({ depositPipeline: undefined }), stampsPerPosition: 16,
    });
    const input = { points: LINE, pressures: LINE_PRESSURES, baseWidth: 10, baseOpacity: 0.8 };
    const { dabs } = planStudioDynamicBrush({ ...input, settings, maxDabs: 20 });
    expect(dabs.length).toBeLessThanOrEqual(20);
    expect(Math.min(...dabs.map((dab) => dab.sourceX))).toBeCloseTo(10, 6);
    expect(Math.max(...dabs.map((dab) => dab.sourceX))).toBeCloseTo(190, 6);
  });

  it("stamps the full group on a stationary tap and re-emits it under the same indices once the stroke moves", () => {
    const settings = sprayDynamics({ stampsPerPosition: 3 });
    const first: StudioCausalDynamicBrushSampleV2 = {
      x: 10, y: 40, pressure: 0.5, tangentialPressure: 0, speed: 0, tiltX: 0, tiltY: 0, twist: 0,
    };
    const begun = beginStudioCausalDynamicBrushDepositV3(first, settings);
    if (!begun.ok) throw new Error(begun.reason);
    const tapGroup = studioCausalDynamicBrushBeginDabs(begun);
    expect(tapGroup.map((dab) => dab.index)).toEqual([0, 1, 2]);
    expect(begun.state.nextDabIndex).toBe(3);
    const tapOnly = planStudioCausalDynamicBrushDepositsV3({ points: [10, 40, 10, 40], pressures: [0.5, 0.5], settings });
    expect(tapOnly.ok && tapOnly.dabs.map((dab) => dab.index)).toEqual([0, 1, 2]);
    const moved = appendStudioCausalDynamicBrushDepositsV3(begun.state, [{ ...first, x: 70 }], settings);
    if (!moved.ok) throw new Error(moved.reason);
    expect(moved.replaceInitialTap).toBe(true);
    expect(moved.dabs.slice(0, 3).map((dab) => [dab.index, dab.sourceX])).toEqual([[0, 10], [1, 10], [2, 10]]);
    expect(moved.state.nextDabIndex).toBe(moved.dabs.length);
  });

  it("keeps incremental live appends identical to the one-shot causal plan", () => {
    const settings = sprayDynamics({ stampsPerPosition: 5, stampsPerPositionJitter: 0.7 });
    const samples = Array.from({ length: 12 }, (_, i): StudioCausalDynamicBrushSampleV2 => ({
      x: 10 + i * 17, y: 40 + Math.round(Math.sin(i) * 9), pressure: 0.5, tangentialPressure: 0,
      speed: 0, tiltX: 0, tiltY: 0, twist: 0,
    }));
    const oneShot = planStudioCausalDynamicBrushDepositsV3({
      points: samples.flatMap((sample) => [sample.x, sample.y]),
      pressures: samples.map((sample) => sample.pressure),
      settings,
    });
    if (!oneShot.ok) throw new Error(oneShot.reason);
    const begun = beginStudioCausalDynamicBrushDepositV3(samples[0]!, settings);
    if (!begun.ok) throw new Error(begun.reason);
    let state = begun.state;
    let live: StudioDynamicBrushDab[] = [...studioCausalDynamicBrushBeginDabs(begun)];
    for (const chunk of [samples.slice(1, 4), samples.slice(4, 5), samples.slice(5)]) {
      const appended = appendStudioCausalDynamicBrushDepositsV3(state, chunk, settings);
      if (!appended.ok) throw new Error(appended.reason);
      live = appended.replaceInitialTap ? [...appended.dabs] : [...live, ...appended.dabs];
      state = appended.state;
    }
    expect(live).toEqual(oneShot.dabs);
    expect(state.nextDabIndex).toBe(live.length);
  });

  it("caps the accepted prefix at the stroke ceiling and reports it", () => {
    const settings = sprayDynamics({ stampsPerPosition: 16 });
    const first: StudioCausalDynamicBrushSampleV2 = {
      x: 10, y: 40, pressure: 0.5, tangentialPressure: 0, speed: 0, tiltX: 0, tiltY: 0, twist: 0,
    };
    const begun = beginStudioCausalDynamicBrushDepositV3(first, settings, 20);
    if (!begun.ok) throw new Error(begun.reason);
    const appended = appendStudioCausalDynamicBrushDepositsV3(begun.state, [{ ...first, x: 190 }], settings);
    if (!appended.ok) throw new Error(appended.reason);
    expect(appended.dabs).toHaveLength(20);
    expect(appended.dabCapped).toBe(true);
    expect(appended.state.nextDabIndex).toBe(20);
  });
});

describe("scatter count jitter", () => {
  it("varies a position between 1 and count at full jitter and never at zero jitter", () => {
    const full = Array.from({ length: 4000 }, (_, position) =>
      resolveStudioBrushScatterStampCount({ seed: 99, stampsPerPosition: 6, stampsPerPositionJitter: 1 }, position));
    expect(Math.min(...full)).toBe(1);
    expect(Math.max(...full)).toBe(6);
    expect(new Set(full).size).toBe(6);
    const mean = full.reduce((sum, value) => sum + value, 0) / full.length;
    expect(mean).toBeGreaterThan(3.2);
    expect(mean).toBeLessThan(3.8);
    const half = Array.from({ length: 4000 }, (_, position) =>
      resolveStudioBrushScatterStampCount({ seed: 99, stampsPerPosition: 16, stampsPerPositionJitter: 0.5 }, position));
    expect(Math.min(...half)).toBeGreaterThanOrEqual(9);
    expect(Array.from({ length: 50 }, (_, position) =>
      resolveStudioBrushScatterStampCount({ seed: 5, stampsPerPosition: 7 }, position))).toEqual(Array(50).fill(7));
  });

  it("is a pure function of the stroke seed, so replays agree and other seeds differ", () => {
    const sizes = (seed: number) => groupsBySource(causalPlan(sprayDynamics({ seed, stampsPerPosition: 8, stampsPerPositionJitter: 1 })));
    expect(sizes(11)).toEqual(sizes(11));
    expect(sizes(11)).not.toEqual(sizes(12));
    expect(sizes(11).every((size) => size >= 1 && size <= 8)).toBe(true);
    expect(causalPlan(sprayDynamics({ seed: 11, stampsPerPosition: 8, stampsPerPositionJitter: 1 })))
      .toEqual(causalPlan(sprayDynamics({ seed: 11, stampsPerPosition: 8, stampsPerPositionJitter: 1 })));
  });
});
