/**
 * 듀얼 지하철 타임라인 서사선 장기 결장(`>= 3화` 연속 미등장 · "잊혀진 서사선") 감사기 &
 * 연대기 보존 중간 회차 체크인 재결속기(`.track-heatmap.svg`).
 *
 * - 선할당 `Uint8Array(trackCount * epCount)` 노선×회차 등장 비트맵 행렬로
 *   3개 회차 이상 독자 시야에서 사라져 서사 존재감이 증발하는 노선을 탐지하고,
 *   작중 시간순(`chronologicalOrder`)은 보존한 채 결장 중간 회차 역에 노선 체크인을 재연결한다.
 */
import type { DualSubwayTimelineDocument } from "../studio-dual-subway-timeline";

export interface TrackColdGapFinding {
  readonly trackId: string;
  readonly trackLabel: string;
  readonly gapStartEpisode: number;
  readonly gapEndEpisode: number;
  readonly missingEpisodeSpan: number;
  readonly recommendedBridgeEpisode: number;
}

export interface SubwayTrackAbsenceReport {
  readonly episodeNumbers: readonly number[];
  readonly findings: readonly TrackColdGapFinding[];
  readonly continuityPresenceScore: number;
  readonly hasColdTrackGap: boolean;
  readonly summaryKo: string;
}

function escapeXml(raw: string): string {
  return raw
    .replace(/&/gu, "&amp;")
    .replace(/</gu, "&lt;")
    .replace(/>/gu, "&gt;")
    .replace(/"/gu, "&quot;");
}

export function auditSubwayTrackColdAbsenceGaps(
  doc: DualSubwayTimelineDocument,
): SubwayTrackAbsenceReport {
  const trackCount = doc.tracks.length;
  if (trackCount === 0 || doc.events.length === 0) {
    return {
      episodeNumbers: [],
      findings: [],
      continuityPresenceScore: 100,
      hasColdTrackGap: false,
      summaryKo: "노선 등장 밀도 대기 중",
    };
  }

  const epSet = new Set<number>();
  for (const ev of doc.events) {
    epSet.add(Math.max(1, ev.narrativeEpisodeOrder));
  }
  const episodeNumbers = [...epSet].sort((a, b) => a - b);
  const epCount = episodeNumbers.length;
  const epIndexByNum = new Map(episodeNumbers.map((ep, idx) => [ep, idx]));
  const trackIndexById = new Map(doc.tracks.map((t, idx) => [t.id, idx]));

  // 선할당 Uint8Array(trackCount * epCount): [t * epCount + e] = 0 | 1
  const presence = new Uint8Array(trackCount * epCount);
  for (const ev of doc.events) {
    const eIdx = epIndexByNum.get(Math.max(1, ev.narrativeEpisodeOrder));
    if (eIdx === undefined) continue;
    for (const tid of ev.participantTrackIds) {
      const tIdx = trackIndexById.get(tid);
      if (tIdx !== undefined) {
        presence[tIdx * epCount + eIdx] = 1;
      }
    }
  }

  const findings: TrackColdGapFinding[] = [];
  for (let t = 0; t < trackCount; t += 1) {
    const track = doc.tracks[t]!;
    let runZeroStart = -1;
    for (let e = 0; e < epCount; e += 1) {
      const active = (presence[t * epCount + e] ?? 0) === 1;
      if (!active && runZeroStart < 0) {
        runZeroStart = e;
      } else if (active && runZeroStart >= 0) {
        const span = e - runZeroStart;
        if (span >= 3) {
          const midIdx = runZeroStart + Math.floor(span * 0.5);
          findings.push({
            trackId: track.id,
            trackLabel: track.label,
            gapStartEpisode: episodeNumbers[runZeroStart]!,
            gapEndEpisode: episodeNumbers[e - 1]!,
            missingEpisodeSpan: span,
            recommendedBridgeEpisode: episodeNumbers[midIdx]!,
          });
        }
        runZeroStart = -1;
      }
    }
    if (runZeroStart >= 0) {
      const span = epCount - runZeroStart;
      if (span >= 3) {
        const midIdx = runZeroStart + Math.floor(span * 0.5);
        findings.push({
          trackId: track.id,
          trackLabel: track.label,
          gapStartEpisode: episodeNumbers[runZeroStart]!,
          gapEndEpisode: episodeNumbers[epCount - 1]!,
          missingEpisodeSpan: span,
          recommendedBridgeEpisode: episodeNumbers[midIdx]!,
        });
      }
    }
  }

  const continuityPresenceScore = Math.max(30, 100 - findings.length * 20);
  const hasColdTrackGap = findings.length > 0;
  const summaryKo = hasColdTrackGap
    ? `장기 결장 노선 ${findings.length}건 (3화+ 공백 재결속 가능)`
    : `전 노선 회차 등장 연속성 ${continuityPresenceScore}점`;

  return {
    episodeNumbers,
    findings,
    continuityPresenceScore,
    hasColdTrackGap,
    summaryKo,
  };
}

export function bridgeSubwayTrackColdGaps(
  doc: DualSubwayTimelineDocument,
): {
  readonly nextDocument: DualSubwayTimelineDocument;
  readonly bridgedCount: number;
  readonly afterReport: SubwayTrackAbsenceReport;
} {
  const before = auditSubwayTrackColdAbsenceGaps(doc);
  if (!before.hasColdTrackGap) {
    return {
      nextDocument: doc,
      bridgedCount: 0,
      afterReport: before,
    };
  }

  const injectTracksByEventId = new Map<string, Set<string>>();
  for (const finding of before.findings) {
    const candidate = doc.events.find(
      (ev) => ev.narrativeEpisodeOrder === finding.recommendedBridgeEpisode,
    );
    if (!candidate) continue;
    const set = injectTracksByEventId.get(candidate.id) ?? new Set<string>();
    set.add(finding.trackId);
    injectTracksByEventId.set(candidate.id, set);
  }

  let bridgedCount = 0;
  const nextEvents = doc.events.map((ev) => {
    const additions = injectTracksByEventId.get(ev.id);
    if (!additions || additions.size === 0) return ev;
    const merged = [...new Set([...ev.participantTrackIds, ...additions])];
    if (merged.length === ev.participantTrackIds.length) return ev;
    bridgedCount += merged.length - ev.participantTrackIds.length;
    return {
      ...ev,
      participantTrackIds: merged,
    };
  });

  const nextDocument: DualSubwayTimelineDocument = {
    ...doc,
    events: nextEvents,
  };

  return {
    nextDocument,
    bridgedCount,
    afterReport: auditSubwayTrackColdAbsenceGaps(nextDocument),
  };
}

export function exportSubwayTrackPresenceHeatmapSvg(
  doc: DualSubwayTimelineDocument,
): string {
  const report = auditSubwayTrackColdAbsenceGaps(doc);
  const eps = report.episodeNumbers;
  const w = Math.max(360, 130 + eps.length * 42);
  const h = Math.max(120, 46 + doc.tracks.length * 28);

  const cells: string[] = [];
  doc.tracks.forEach((trk, rIdx) => {
    const y = 38 + rIdx * 26;
    cells.push(
      `  <text x="12" y="${y + 13}" font-size="10.5" font-weight="700" fill="oklch(0.92 0.02 255)">${escapeXml(trk.label.slice(0, 10))}</text>`,
    );
    eps.forEach((ep, cIdx) => {
      const x = 116 + cIdx * 40;
      const present = doc.events.some(
        (ev) =>
          ev.narrativeEpisodeOrder === ep && ev.participantTrackIds.includes(trk.id),
      );
      const fill = present ? trk.toneToken : "oklch(0.26 0.02 255)";
      cells.push(
        `  <rect x="${x}" y="${y}" width="32" height="18" rx="4" fill="${fill}" opacity="${present ? "0.92" : "0.45"}" />`,
      );
    });
  });

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" data-generator="toonstudio-subway-track-heatmap-svg">`,
    `  <rect width="${w}" height="${h}" rx="10" fill="oklch(0.17 0.02 255)" />`,
    `  <text x="12" y="22" font-size="11" font-weight="800" fill="oklch(0.96 0.01 95)">${escapeXml(doc.title || "노선도")} · ${escapeXml(report.summaryKo)}</text>`,
    ...cells,
    `</svg>`,
  ].join("\n");
}
