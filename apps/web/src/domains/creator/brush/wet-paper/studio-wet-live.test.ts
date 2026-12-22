import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  mapStudioBrushAliasPressureSamples,
  resolveStudioBrushAliasWatercolorPlanSettings,
} from "../studio-brush-alias-profile";
import { STUDIO_BRUSH_ENGINE_PROGRAM_SET_VERSION } from "../studio-brush-engine-program-set";
import { planStudioWetWashLivePipeline, resetStudioWetWashLivePipelineCacheForTests } from "../studio-wet-wash-live-pipeline";

import { resolveStudioWatercolorSettledSurface } from "./studio-watercolor-settled-surface";
import { prewarmStudioWetLive } from "./studio-wet-live";
import { studioWetLiveHostStats } from "./studio-wet-live-host";
import {
  installWetLiveTestCanvas,
  readWetLivePixel,
  WET_LIVE_TEST_BRUSHES,
  WET_LIVE_TEST_SEED,
  wetLiveCommitDabs,
  wetLiveLine,
} from "./studio-wet-live-stroke.test-support";
import {
  releaseStudioWetPaperBakeRequesters,
  resetStudioWetPaperBakeHostForTests,
  studioWetPaperBakeHostStatsForTests,
  studioWetPaperBakesPending,
  waitForStudioWetPaperBakesIdle,
} from "./studio-wet-paper-host";

import type { StudioWatercolorSettledSurfaceInput } from "./studio-watercolor-settled-surface";
import type { WetLiveTestCanvas } from "./studio-wet-live-stroke.test-support";
import type { StudioWetPaperCanvasBake } from "./studio-wet-paper-host";

const BRUSHES = [...WET_LIVE_TEST_BRUSHES.map(({ brush }) => brush), "ink-wash--dry-brush"];
const LINE = wetLiveLine(80, 120, 260, 150);
const WIDTH = 30;

let canvases: WetLiveTestCanvas[] = [];
beforeEach(() => { canvases = installWetLiveTestCanvas(); });
afterEach(() => {
  resetStudioWetPaperBakeHostForTests();
  resetStudioWetWashLivePipelineCacheForTests();
  vi.unstubAllGlobals();
});

/** 그리기 노드가 초안을 그릴 때 넘기는 입력. */
function draftInput(brush: string, points: readonly number[], overrides: Partial<StudioWatercolorSettledSurfaceInput> = {}): StudioWatercolorSettledSurfaceInput {
  const settings = resolveStudioBrushAliasWatercolorPlanSettings(brush, WIDTH);
  if (!settings) throw new Error("레인 설정이 없습니다.");
  const liveWash = planStudioWetWashLivePipeline("stroke#0", {
    brushId: brush, carrierSeed: WET_LIVE_TEST_SEED,
    input: {
      points: [...points], pressures: mapStudioBrushAliasPressureSamples(brush, undefined, points.length / 2, 0.55),
      ...settings, seed: WET_LIVE_TEST_SEED, previewEndpoint: true,
    },
  });
  if (!liveWash) throw new Error("초안 계획이 없습니다.");
  return {
    brush, plannedDabs: liveWash.dabs, liveWash, strokeKey: "stroke#0", copies: 1,
    seed: WET_LIVE_TEST_SEED, activeDraft: true, durableDocumentRender: false, enginePrograms: null, color: "#2b4a7d",
    onBakeReady: () => {}, onBakeFrame: () => {}, bakeGeneration: 0, requester: "draft#0", ...overrides,
  };
}

/** 커밋된 획을 그릴 때 넘기는 입력. 플래너 dab에 재질을 적용하는 것은 리졸버의 몫이다. */
function commitInput(brush: string, points: readonly number[], overrides: Partial<StudioWatercolorSettledSurfaceInput> = {}): StudioWatercolorSettledSurfaceInput {
  return { ...draftInput(brush, points), ...{ liveWash: null, activeDraft: false, durableDocumentRender: true, requester: "commit#0" }, ...overrides };
}

const alphaAt = (bake: StudioWetPaperCanvasBake | null, x: number, y: number): number =>
  readWetLivePixel(bake, canvases, x, y)[3] ?? 0;

describe("그리는 획의 라이브 그림 연결", () => {
  it.each(BRUSHES)("%s: 준비가 끝나면 알려 주고, 그 뒤로는 움직일 때마다 바로 그림을 돌려준다", async (brush) => {
    const ready = vi.fn();
    const cold = resolveStudioWatercolorSettledSurface(draftInput(brush, LINE.slice(0, 20), { onBakeReady: ready }));
    expect(cold.wetPaperBake).toBeNull();
    expect(cold.dabs.length).toBeGreaterThan(0);
    await vi.waitFor(() => expect(ready).toHaveBeenCalledTimes(1));
    for (let count = 20; count <= LINE.length; count += 8) {
      const live = resolveStudioWatercolorSettledSurface(draftInput(brush, LINE.slice(0, count)));
      expect(live.wetPaperBake, `표본 ${count / 2}개`).not.toBeNull();
      expect(alphaAt(live.wetPaperBake, 90, 122)).toBeGreaterThan(20);
    }
    // 그리는 동안에는 정착 굽기를 걸지 않는다.
    expect(studioWetPaperBakeHostStatsForTests()).toMatchObject({ pendingSolves: 0 });
  });

  it("그리던 획이 커밋되면 라이브 그림을 그대로 이어받고, 최종 그림이 준비되면 그것으로 바뀐다", async () => {
    await prewarmStudioWetLive();
    const brush = "ink-wash--dry-brush";
    const live = resolveStudioWatercolorSettledSurface(draftInput(brush, LINE)).wetPaperBake;
    const plannedDabs = wetLiveCommitDabs(brush, WIDTH, LINE);
    const show = () => resolveStudioWatercolorSettledSurface(commitInput(brush, LINE, { plannedDabs, onBakeReady: show })).wetPaperBake;
    expect(show()).toBe(live);
    expect(studioWetPaperBakeHostStatsForTests()).toMatchObject({ pendingSolves: 1 });
    releaseStudioWetPaperBakeRequesters("draft");
    await vi.waitFor(() => {
      expect(show()).not.toBe(live);
      expect(studioWetLiveHostStats()).toMatchObject({ sessions: 0 });
    }, 8_000);
    expect(show()).not.toBeNull();
  });

  it("캡처가 기다리는 동안에는 커밋된 획을 최종 그림으로 바로 바꾼다", async () => {
    await prewarmStudioWetLive();
    const brush = "ink-wash--moxi-bake";
    resolveStudioWatercolorSettledSurface(draftInput(brush, LINE));
    const plannedDabs = wetLiveCommitDabs(brush, WIDTH, LINE);
    let shown: StudioWetPaperCanvasBake | null = null;
    const show = () => { shown = resolveStudioWatercolorSettledSurface(commitInput(brush, LINE, { plannedDabs, onBakeReady: show })).wetPaperBake; };
    show();
    const live = shown;
    expect(live).not.toBeNull();
    expect(studioWetPaperBakesPending()).toBe(true);
    await waitForStudioWetPaperBakesIdle();
    expect(studioWetPaperBakesPending()).toBe(false);
    expect(shown).not.toBeNull();
    expect(shown).not.toBe(live);
    expect(studioWetLiveHostStats()).toMatchObject({ sessions: 0 });
  });

  it("저장된 원고를 열 때는 최종 굽기만 걸고 라이브 작업을 만들지 않는다", async () => {
    await prewarmStudioWetLive();
    for (const [index, brush] of BRUSHES.entries()) {
      resolveStudioWatercolorSettledSurface(commitInput(brush, LINE, { strokeKey: `reopen-${index}#0`, requester: `reopen-${index}#0` }));
    }
    expect(studioWetPaperBakeHostStatsForTests().pendingSolves).toBe(BRUSHES.length);
    expect(studioWetLiveHostStats()).toMatchObject({ sessions: 0 });
  });

  it("렌더가 떠나면 이어받지 않은 라이브 작업을 버린다", async () => {
    await prewarmStudioWetLive();
    resolveStudioWatercolorSettledSurface(draftInput("ink-wash--moxi-bake", LINE));
    expect(studioWetLiveHostStats()).toMatchObject({ sessions: 1 });
    releaseStudioWetPaperBakeRequesters("draft");
    await vi.waitFor(() => expect(studioWetLiveHostStats()).toMatchObject({ sessions: 0 }), 3_000);
  });

  it("다른 웻 텍스처 프로그램을 얹거나 젖은 종이 레인이 아닌 브러시는 번지게 하지 않는다", async () => {
    await prewarmStudioWetLive();
    for (const watercolor of [{ wetEdgeBloomProgramId: "edge-bloom" }, { livingInkBakeProgramId: "sumi-flow-bake" }]) {
      const enginePrograms = { version: STUDIO_BRUSH_ENGINE_PROGRAM_SET_VERSION, watercolor };
      expect(resolveStudioWatercolorSettledSurface(draftInput("ink-wash--moxi-bake", LINE, { enginePrograms, liveWash: null })).wetPaperBake).toBeNull();
    }
    expect(resolveStudioWatercolorSettledSurface(draftInput("ink-wash--moxi-bake", LINE, { brush: "watercolor--granular", liveWash: null })).wetPaperBake).toBeNull();
    expect(studioWetLiveHostStats()).toMatchObject({ sessions: 0 });
  });
});
