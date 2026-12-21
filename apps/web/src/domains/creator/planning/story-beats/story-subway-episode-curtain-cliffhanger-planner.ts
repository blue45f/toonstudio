/**
 * 듀얼 지하철 타임라인 회차별 엔딩 커튼드롭(절단신공 · Episode Curtain-Drop Cliffhanger) 감사기 &
 * 연대기 시점(`chronologicalOrder`) 보존 회차 내 클라이맥스 배치 최적화기(`.curtain-drops.svg`).
 *
 * - 선할당 `Float64Array(epCount * 4)` `[stationCount, midPeakScore, finalCurtainScore, deficit]` 위에서
 *   다중 노선이 충돌하는 고충격 사건이 회차 중반에 소모되고 정작 회차 마지막 역이 단선 저긴장으로 끝나는
 *   엔딩 김빠짐 구간을 탐지해, 작중 시간순(`chronologicalOrder`)은 보존한 채 회차 내 서사 배치(`narrativeSceneIndex`)를
 *   절단신공 정점으로 승격한다.
 */
import type {
  DualAxisTimelineEvent,
  DualSubwayTimelineDocument,
} from "../studio-dual-subway-timeline";

export interface EpisodeCurtainDropMetric {
  readonly episodeNumber: number;
  readonly stationCount: number;
  readonly peakEventId: string;
  readonly curtainEventId: string;
  readonly peakImpactScore: number;
  readonly curtainImpactScore: number;
  readonly deficitScore: number;
}

export interface SubwayCurtainDropReport {
  readonly episodes: readonly EpisodeCurtainDropMetric[];
  readonly weakCurtainEpisodeNumbers: readonly number[];
  readonly averageCurtainScore: number;
  readonly needsCurtainPromotion: boolean;
  readonly summaryKo: string;
}

const HIGH_STAKES_RE = /폭로|붕괴|배신|각성|대면|추락|진실|반격|포위|결전|충돌|비밀/u;

function escapeXml(raw: string): string {
  return raw
    .replace(/&/gu, "&amp;")
    .replace(/</gu, "&lt;")
    .replace(/>/gu, "&gt;")
    .replace(/"/gu, "&quot;");
}

function scoreStationCurtainImpact(ev: DualAxisTimelineEvent): number {
  const trackScore = Math.min(3, Math.max(1, ev.participantTrackIds.length)) * 24;
  const keywordBonus = HIGH_STAKES_RE.test(ev.title) ? 22 : 0;
  return Math.min(100, trackScore + keywordBonus + 6);
}

export function auditSubwayEpisodeCurtainDrops(
  doc: DualSubwayTimelineDocument,
): SubwayCurtainDropReport {
  if (doc.events.length === 0) {
    return {
      episodes: [],
      weakCurtainEpisodeNumbers: [],
      averageCurtainScore: 100,
      needsCurtainPromotion: false,
      summaryKo: "회차 커튼드롭 대기 중",
    };
  }

  const byEpisode = new Map<number, DualAxisTimelineEvent[]>();
  for (const ev of doc.events) {
    const ep = Math.max(1, ev.narrativeEpisodeOrder);
    const list = byEpisode.get(ep);
    if (list) list.push(ev);
    else byEpisode.set(ep, [ev]);
  }

  const sortedEpNums = [...byEpisode.keys()].sort((a, b) => a - b);
  const epCount = sortedEpNums.length;
  // 선할당 Float64Array(epCount * 4): [stationCount, peakScore, curtainScore, deficit]
  const buf = new Float64Array(epCount * 4);
  const episodes: EpisodeCurtainDropMetric[] = [];
  const weakCurtainEpisodeNumbers: number[] = [];
  let curtainSum = 0;

  for (let i = 0; i < epCount; i += 1) {
    const epNum = sortedEpNums[i]!;
    const stations = [...(byEpisode.get(epNum) ?? [])].sort(
      (a, b) => a.narrativeSceneIndex - b.narrativeSceneIndex,
    );
    let peakEv = stations[0]!;
    let peakScore = -1;
    for (const st of stations) {
      const sc = scoreStationCurtainImpact(st);
      if (sc > peakScore) {
        peakScore = sc;
        peakEv = st;
      }
    }
    const curtainEv = stations[stations.length - 1]!;
    const curtainScore = scoreStationCurtainImpact(curtainEv);
    const deficit = Math.max(0, peakScore - curtainScore);

    const base = i * 4;
    buf[base] = stations.length;
    buf[base + 1] = peakScore;
    buf[base + 2] = curtainScore;
    buf[base + 3] = deficit;
    curtainSum += curtainScore;

    if (stations.length >= 2 && deficit >= 18) {
      weakCurtainEpisodeNumbers.push(epNum);
    }

    episodes.push({
      episodeNumber: epNum,
      stationCount: stations.length,
      peakEventId: peakEv.id,
      curtainEventId: curtainEv.id,
      peakImpactScore: peakScore,
      curtainImpactScore: curtainScore,
      deficitScore: deficit,
    });
  }

  const averageCurtainScore = Math.round(curtainSum / Math.max(1, epCount));
  const needsCurtainPromotion = weakCurtainEpisodeNumbers.length > 0;
  const summaryKo = needsCurtainPromotion
    ? `회차 엔딩 약세 ${weakCurtainEpisodeNumbers.length}개 화 (${weakCurtainEpisodeNumbers.join("·")}화 절단신공 승격 가능)`
    : `회차 커튼드롭 평균 ${averageCurtainScore}점 (${epCount}개 화 정점 마감)`;

  return {
    episodes,
    weakCurtainEpisodeNumbers,
    averageCurtainScore,
    needsCurtainPromotion,
    summaryKo,
  };
}

export function optimizeSubwayEpisodeCurtainDrops(
  doc: DualSubwayTimelineDocument,
): {
  readonly nextDocument: DualSubwayTimelineDocument;
  readonly promotedEpisodeCount: number;
  readonly afterReport: SubwayCurtainDropReport;
} {
  const before = auditSubwayEpisodeCurtainDrops(doc);
  if (!before.needsCurtainPromotion) {
    return {
      nextDocument: doc,
      promotedEpisodeCount: 0,
      afterReport: before,
    };
  }

  const promoteByEp = new Map<number, string>();
  for (const ep of before.episodes) {
    if (ep.deficitScore >= 18 && ep.peakEventId !== ep.curtainEventId) {
      promoteByEp.set(ep.episodeNumber, ep.peakEventId);
    }
  }

  const maxSceneIdxByEp = new Map<number, number>();
  for (const ev of doc.events) {
    const curMax = maxSceneIdxByEp.get(ev.narrativeEpisodeOrder) ?? 0;
    if (ev.narrativeSceneIndex > curMax) {
      maxSceneIdxByEp.set(ev.narrativeEpisodeOrder, ev.narrativeSceneIndex);
    }
  }

  const nextEvents = doc.events.map((ev) => {
    const targetPeakId = promoteByEp.get(ev.narrativeEpisodeOrder);
    if (!targetPeakId || ev.id !== targetPeakId) return ev;
    const epMax = maxSceneIdxByEp.get(ev.narrativeEpisodeOrder) ?? ev.narrativeSceneIndex;
    return {
      ...ev,
      narrativeSceneIndex: epMax + 1,
    };
  });

  const nextDocument: DualSubwayTimelineDocument = {
    ...doc,
    events: nextEvents,
  };

  return {
    nextDocument,
    promotedEpisodeCount: promoteByEp.size,
    afterReport: auditSubwayEpisodeCurtainDrops(nextDocument),
  };
}

export function exportSubwayEpisodeCurtainDropsSvg(
  doc: DualSubwayTimelineDocument,
): string {
  const report = auditSubwayEpisodeCurtainDrops(doc);
  const w = 440;
  const h = 180;
  const count = Math.max(1, report.episodes.length);
  const slotW = Math.floor((w - 48) / count);

  const bars = report.episodes
    .map((ep, idx) => {
      const x = 28 + idx * slotW;
      const bw = Math.max(16, Math.min(48, slotW - 14));
      const bh = Math.max(10, Math.round((ep.curtainImpactScore / 100) * 108));
      const y = 142 - bh;
      const fill =
        ep.deficitScore >= 18 ? "oklch(0.72 0.16 55)" : "oklch(0.68 0.16 250)";
      return `<g data-episode="${ep.episodeNumber}">
  <rect x="${x}" y="${y}" width="${bw}" height="${bh}" rx="4" fill="${fill}" />
  <text x="${x + Math.round(bw * 0.5)}" y="158" text-anchor="middle" font-size="10" fill="oklch(0.86 0.02 255)">${ep.episodeNumber}화 (${ep.curtainImpactScore})</text>
</g>`;
    })
    .join("\n");

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" data-generator="toonstudio-subway-curtain-drops-svg">`,
    `  <rect width="${w}" height="${h}" rx="10" fill="oklch(0.18 0.02 255)" />`,
    `  <text x="16" y="22" font-size="11" font-weight="800" fill="oklch(0.95 0.01 95)">${escapeXml(doc.title || "노선도")} · ${escapeXml(report.summaryKo)}</text>`,
    bars,
    `</svg>`,
  ].join("\n");
}
