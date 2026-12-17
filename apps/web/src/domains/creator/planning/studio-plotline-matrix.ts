/**
 * 플롯라인×회차 매트릭스 — 장기 연재 구조를 원고 상태와 한 표에서 본다.
 *
 * 행은 플롯라인, 열은 회차다. 열 머리에는 회차 원고 상태(기획 문서 상태)를
 * 그대로 실어, 승인·잠금된 회차의 빈 플롯라인과 회수 예정이 지난 복선이
 * 어느 원고 상태에서 걸리는지 바로 보이게 한다.
 *
 * 원칙:
 * - 새 저장 형식을 만들지 않는다. 플롯라인 카드, 복선 장부, 캐릭터 등장
 *   기록, 회차 플랜을 읽어 도출만 한다.
 * - 복선 회수 판정은 하지 않는다. 상태는 장부 값을 그대로 옮기고, 예정
 *   구간 경과만 계산한다(장부 모듈과 같은 규칙).
 * - 등장 기록이 없는 회차는 "등장 없음"이 아니라 미기록으로 구분한다.
 */
import type { PlanningDocumentStatus, SeasonPlan } from "@toonstudio/contracts/production";
import type { EpisodePlanWithSynopsis } from "./studio-episode-synopsis";
import {
  deriveEpisodeForeshadowLinks,
  deriveForeshadowDigest,
  type ForeshadowSeed,
  type ForeshadowStatus,
} from "./studio-foreshadow-ledger";
import {
  buildPlotlineTimeline,
  orderedEpisodePlans,
  type PlotlineCard,
  type PlotlineTrack,
} from "./studio-plotline-timeline";
import {
  buildCharacterCoverage,
  type CharacterAppearanceRecord,
} from "./studio-character-coverage";
import type { StudioStoryCharacter } from "./story-bible";

export const EPISODE_MANUSCRIPT_STATUS_LABELS: Readonly<
  Record<PlanningDocumentStatus, string>
> = {
  draft: "초안",
  review: "검토 중",
  approved: "승인됨",
  locked: "잠금",
  superseded: "대체됨",
  archived: "보관됨",
};

export interface PlotlineMatrixEpisode {
  readonly episodeId: string;
  readonly episodeNumber: number;
  readonly title: string;
  /** 회차 원고 상태 — 회차 플랜의 문서 상태를 그대로 옮긴다. */
  readonly manuscriptStatus: PlanningDocumentStatus;
  readonly manuscriptStatusLabel: string;
  /** 승인·잠금 상태라 구조 변경이 원고에 바로 닿는 회차인가. */
  readonly settled: boolean;
  readonly foreshadow: {
    readonly planted: readonly ForeshadowSeed[];
    readonly payoffPlanned: readonly ForeshadowSeed[];
    /** 이 회차까지 예정 구간이 지났는데 아직 살아 있는 복선. */
    readonly overdue: readonly ForeshadowSeed[];
  };
  /** 등장 기록이 있는 회차인가. 없으면 등장 여부는 미기록이다. */
  readonly hasAppearanceRecord: boolean;
  readonly appearingCharacterIds: readonly string[];
}

export interface PlotlineMatrixCell {
  readonly episodeId: string;
  readonly cards: readonly PlotlineCard[];
  /** 승인·잠금 회차인데 이 플롯라인이 비어 있으면 true. */
  readonly settledGap: boolean;
}

export interface PlotlineMatrixRow {
  readonly track: PlotlineTrack;
  readonly cells: readonly PlotlineMatrixCell[];
  readonly cardCount: number;
  /** 카드가 있는 회차 수 / 전체 회차 수. */
  readonly coveredEpisodeCount: number;
}

export interface CharacterFrequencyRow {
  readonly characterId: string;
  readonly name: string;
  readonly appearedEpisodeCount: number;
  readonly totalEpisodeCount: number;
  /** 등장 회차 비율 0~1. 회차가 없으면 0. */
  readonly appearanceRatio: number;
  readonly totalCuts: number;
  readonly lastEpisodeNumber: number | null;
  /** 마지막 등장 뒤 기록 있는 회차 중 빠진 수. 미등장이면 null. */
  readonly currentGap: number | null;
}

export interface PlotlineMatrix {
  readonly episodes: readonly PlotlineMatrixEpisode[];
  readonly rows: readonly PlotlineMatrixRow[];
  readonly characters: readonly CharacterFrequencyRow[];
  readonly foreshadowCounts: Readonly<Record<ForeshadowStatus, number>>;
  readonly overdueForeshadow: readonly ForeshadowSeed[];
  /** 승인·잠금 회차에서 비어 있는 메인 플롯 셀 수. */
  readonly settledMainGapCount: number;
}

export interface PlotlineMatrixInput {
  readonly season: SeasonPlan;
  readonly plans: readonly EpisodePlanWithSynopsis[];
  readonly tracks: readonly PlotlineTrack[];
  readonly cards: readonly PlotlineCard[];
  readonly foreshadowSeeds: readonly ForeshadowSeed[];
  readonly characters: readonly StudioStoryCharacter[];
  readonly appearances: readonly CharacterAppearanceRecord[];
  /** 복선 경과 판정 기준 회차. 없으면 마지막 회차를 기준으로 한다. */
  readonly currentEpisodeId?: string | null;
}

function isSettled(status: PlanningDocumentStatus): boolean {
  return status === "approved" || status === "locked";
}

export function buildPlotlineMatrix(input: PlotlineMatrixInput): PlotlineMatrix {
  const ordered = orderedEpisodePlans(input.season, input.plans);
  const episodeOrder = ordered.map((plan) => plan.episodeId);
  const currentEpisodeId =
    input.currentEpisodeId && episodeOrder.includes(input.currentEpisodeId)
      ? input.currentEpisodeId
      : (episodeOrder[episodeOrder.length - 1] ?? "");
  const digest = deriveForeshadowDigest({
    seeds: input.foreshadowSeeds,
    episodeOrder,
    currentEpisodeId,
  });
  const overdueIds = new Set(digest.overdue.map((seed) => seed.id));
  const coverage = buildCharacterCoverage(
    input.characters,
    ordered.map((plan) => ({
      episodeId: plan.episodeId,
      episodeNumber: plan.episodeNumber,
      title: plan.title,
    })),
    input.appearances,
  );
  const coverageEpisodeById = new Map(
    coverage.episodes.map((episode) => [episode.episodeId, episode]),
  );
  const appearingByEpisode = new Map<string, string[]>();
  for (const row of coverage.rows) {
    for (const cell of row.cells) {
      if (cell.state !== "present") continue;
      const list = appearingByEpisode.get(cell.episodeId) ?? [];
      list.push(row.characterId);
      appearingByEpisode.set(cell.episodeId, list);
    }
  }

  const episodes: PlotlineMatrixEpisode[] = ordered.map((plan) => {
    const links = deriveEpisodeForeshadowLinks(
      input.foreshadowSeeds,
      plan.episodeId,
      episodeOrder,
    );
    return Object.freeze({
      episodeId: plan.episodeId,
      episodeNumber: plan.episodeNumber,
      title: plan.title,
      manuscriptStatus: plan.status,
      manuscriptStatusLabel: EPISODE_MANUSCRIPT_STATUS_LABELS[plan.status],
      settled: isSettled(plan.status),
      foreshadow: Object.freeze({
        planted: links.plantedHere,
        payoffPlanned: links.payoffPlannedHere,
        overdue: Object.freeze(
          links.payoffPlannedHere.filter((seed) => overdueIds.has(seed.id)),
        ),
      }),
      hasAppearanceRecord:
        coverageEpisodeById.get(plan.episodeId)?.hasAnyRecord ?? false,
      appearingCharacterIds: Object.freeze(
        appearingByEpisode.get(plan.episodeId) ?? [],
      ),
    });
  });
  const settledByEpisode = new Map(
    episodes.map((episode) => [episode.episodeId, episode.settled]),
  );

  const timeline = buildPlotlineTimeline({
    season: input.season,
    plans: input.plans,
    tracks: input.tracks,
    cards: input.cards,
  });
  const rows: PlotlineMatrixRow[] = timeline.rows.map((row) =>
    Object.freeze({
      track: row.track,
      cardCount: row.cardCount,
      coveredEpisodeCount: row.cells.filter((cell) => cell.cards.length > 0)
        .length,
      cells: Object.freeze(
        row.cells.map((cell) =>
          Object.freeze({
            episodeId: cell.episodeId,
            cards: cell.cards,
            settledGap:
              cell.cards.length === 0 &&
              (settledByEpisode.get(cell.episodeId) ?? false),
          }),
        ),
      ),
    }),
  );

  const characters: CharacterFrequencyRow[] = coverage.rows
    .map((row) =>
      Object.freeze({
        characterId: row.characterId,
        name: row.name,
        appearedEpisodeCount: row.appearedEpisodeCount,
        totalEpisodeCount: ordered.length,
        appearanceRatio:
          ordered.length === 0
            ? 0
            : row.appearedEpisodeCount / ordered.length,
        totalCuts: row.totalCuts,
        lastEpisodeNumber: row.lastEpisodeNumber,
        currentGap: row.currentGap,
      }),
    )
    .sort(
      (a, b) =>
        b.appearedEpisodeCount - a.appearedEpisodeCount ||
        a.name.localeCompare(b.name),
    );

  const mainRow = rows.find((row) => row.track.kind === "main");
  return Object.freeze({
    episodes: Object.freeze(episodes),
    rows: Object.freeze(rows),
    characters: Object.freeze(characters),
    foreshadowCounts: digest.counts,
    overdueForeshadow: digest.overdue,
    settledMainGapCount:
      mainRow?.cells.filter((cell) => cell.settledGap).length ?? 0,
  });
}

/** 표 아래 점검 문장 — 실측 개수만 적고 없는 위험을 만들지 않는다. */
export function plotlineMatrixHints(
  matrix: PlotlineMatrix,
): readonly string[] {
  const hints: string[] = [];
  if (matrix.settledMainGapCount > 0) {
    hints.push(
      `승인·잠금 회차 중 메인 플롯이 비어 있는 회차가 ${matrix.settledMainGapCount}개 있어요.`,
    );
  }
  if (matrix.overdueForeshadow.length > 0) {
    hints.push(
      `회수 예정이 지난 복선이 ${matrix.overdueForeshadow.length}개 있어요. 회수했으면 복선 장부에서 상태를 바꿔 주세요.`,
    );
  }
  const unrecorded = matrix.episodes.filter(
    (episode) => !episode.hasAppearanceRecord,
  ).length;
  if (unrecorded > 0 && matrix.characters.length > 0) {
    hints.push(
      `등장 기록이 없는 회차가 ${unrecorded}개예요. 그 회차의 등장 여부는 미기록으로 보여요.`,
    );
  }
  return Object.freeze(hints);
}
