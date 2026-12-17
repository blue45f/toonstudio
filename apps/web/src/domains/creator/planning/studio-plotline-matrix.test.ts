import { describe, expect, it } from "vitest";
import type { SeasonPlan } from "@toonstudio/contracts/production";
import type { EpisodePlanWithSynopsis } from "./studio-episode-synopsis";
import type { ForeshadowSeed } from "./studio-foreshadow-ledger";
import { defaultPlotlineTracks, MAIN_PLOTLINE_ID } from "./studio-plotline-timeline";
import { buildPlotlineMatrix, plotlineMatrixHints } from "./studio-plotline-matrix";

const CHARACTERS = [
  { id: "char-mina", name: "미나", aliases: [], defaultCostumeId: null, defaultAppearanceId: null },
  { id: "char-jun", name: "준", aliases: [], defaultCostumeId: null, defaultAppearanceId: null },
] as const;

function season(): SeasonPlan {
  return {
    id: "season-plan-1", projectId: "project-1", seasonId: "season-1", revision: 1,
    status: "draft", title: "시즌 1", goal: "", plotArc: [], characterArcRefs: [],
    episodeOrder: ["ep-1", "ep-2", "ep-3"], targetEpisodeCount: 3,
    releaseStartsAt: null, releaseCadenceDays: null, budgetCapMinor: null,
    currency: null, approvedByAssignmentIds: [], createdAt: "2026-12-17T00:00:00.000Z",
  };
}

function plan(n: number, overrides: Partial<EpisodePlanWithSynopsis> = {}): EpisodePlanWithSynopsis {
  return {
    id: `plan-${n}`, projectId: "project-1", seasonId: "season-1", episodeId: `ep-${n}`,
    episodeNumber: n, revision: 1, status: "draft", title: `${n}화`, logline: "",
    openingHook: "", coreConflict: "", turningPoints: [], cliffhanger: "",
    characterRefs: [], locationRefs: [], targetCutCount: 40, targetScrollHeightPx: 12000,
    dialogueDensity: "medium", difficulty: 2, riskIds: [], narrativeRevisionRef: null,
    approvedByAssignmentIds: [], createdAt: "2026-12-17T00:00:00.000Z", ...overrides,
  };
}

function seed(overrides: Partial<ForeshadowSeed> = {}): ForeshadowSeed {
  return {
    id: "seed-1", projectId: "project-1", title: "숨긴 편지", note: "",
    plantedIn: { episodeId: "ep-1" },
    expectedPayoff: { fromEpisodeId: "ep-2", toEpisodeId: "ep-2" },
    status: "planted", linkedFactIds: [], linkedCharacterIds: [],
    visibility: "team", createdAt: "2026-12-17T00:00:00.000Z",
    updatedAt: "2026-12-17T00:00:00.000Z", ...overrides,
  };
}

function matrix() {
  return buildPlotlineMatrix({
    season: season(),
    plans: [
      plan(1, { status: "locked", characterRefs: ["char-mina"] }),
      plan(2, { status: "approved", characterRefs: ["char-mina", "char-jun"] }),
      plan(3),
    ],
    tracks: defaultPlotlineTracks(CHARACTERS),
    cards: [{
      id: "card-1", plotlineId: MAIN_PLOTLINE_ID, episodeId: "ep-1", title: "편지를 숨긴다",
      summary: "", characterIds: ["char-mina"], locationId: null, order: 0, templateBeatKey: null,
    }],
    foreshadowSeeds: [seed(), seed({ id: "seed-2", status: "paidOff" })],
    characters: CHARACTERS,
    appearances: [
      { episodeId: "ep-1", characterId: "char-mina", costumeId: null, appearanceId: null, expression: null, cutCount: 12 },
      { episodeId: "ep-2", characterId: "char-mina", costumeId: null, appearanceId: null, expression: null, cutCount: 8 },
      { episodeId: "ep-2", characterId: "char-jun", costumeId: null, appearanceId: null, expression: null, cutCount: 3 },
    ],
  });
}

describe("플롯라인×회차 매트릭스", () => {
  it("열 머리에 원고 상태를 싣고 승인·잠금 회차의 빈 메인 플롯을 짚는다", () => {
    const result = matrix();
    expect(result.episodes.map((e) => e.manuscriptStatusLabel)).toEqual(["잠금", "승인됨", "초안"]);
    expect(result.settledMainGapCount).toBe(1);
    const main = result.rows.find((row) => row.track.kind === "main");
    expect(main?.cells.map((cell) => cell.settledGap)).toEqual([false, true, false]);
    expect(plotlineMatrixHints(result)[0]).toContain("1개");
  });

  it("복선 심은 회차·회수 예정·경과를 원고 열에 붙이고 상태는 바꾸지 않는다", () => {
    const result = matrix();
    expect(result.episodes[0]?.foreshadow.planted.map((s) => s.id)).toEqual(["seed-1", "seed-2"]);
    expect(result.episodes[1]?.foreshadow.payoffPlanned.map((s) => s.id)).toEqual(["seed-1"]);
    expect(result.overdueForeshadow.map((s) => s.id)).toEqual(["seed-1"]);
    expect(result.foreshadowCounts).toMatchObject({ planted: 1, paidOff: 1 });
  });

  it("캐릭터 등장 빈도와 미기록 회차를 구분한다", () => {
    const result = matrix();
    expect(result.characters[0]).toMatchObject({
      name: "미나", appearedEpisodeCount: 2, totalEpisodeCount: 3, totalCuts: 20,
    });
    expect(result.characters[0]?.appearanceRatio).toBeCloseTo(2 / 3);
    expect(result.episodes[2]?.hasAppearanceRecord).toBe(false);
    expect(result.episodes[1]?.appearingCharacterIds).toEqual(["char-mina", "char-jun"]);
  });
});
