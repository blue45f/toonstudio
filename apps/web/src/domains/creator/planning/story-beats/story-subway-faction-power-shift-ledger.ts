/**
 * 이중 지하철 타임라인 세력·노선 주도권 역전(Lead-Dominance Reversal) & 언더독 반격 균형 원장(`.power-shift.svg`).
 *
 * - 선할당 `Float64Array(tCount * eCount)` 노선 영향력 누적 행렬 위에서
 *   초반부터 결말까지 단일 노선이 주도권을 100% 독점해 긴장감이 평탄해지는 일방 독주(`leadReversalCount === 0`)와
 *   사건 참여율 `28%` 미만 소외 노선(`underrepresentedTrackIds`)을 진단·보강한다.
 */
import {
  sortEventsByAxis,
  type DualSubwayTimelineDocument,
} from "../studio-dual-subway-timeline";

export interface SubwayPowerShiftReport {
  readonly leadReversalCount: number;
  readonly underrepresentedTrackIds: readonly string[];
  readonly dominanceBalanceScore: number;
  readonly needsUnderdogCounterbeat: boolean;
  readonly summaryKo: string;
}

function escapeXml(raw: string): string {
  return raw
    .replace(/&/gu, "&amp;")
    .replace(/</gu, "&lt;")
    .replace(/>/gu, "&gt;")
    .replace(/"/gu, "&quot;");
}

export function analyzeSubwayTrackPowerShifts(
  doc: DualSubwayTimelineDocument,
): SubwayPowerShiftReport {
  const tracks = doc.tracks;
  const events = sortEventsByAxis(doc.events, "narrative");
  const tCount = tracks.length;
  const eCount = events.length;

  if (tCount <= 1 || eCount <= 1) {
    return {
      leadReversalCount: 0,
      underrepresentedTrackIds: [],
      dominanceBalanceScore: 100,
      needsUnderdogCounterbeat: false,
      summaryKo: "노선 주도권 역전 진단 대기 중",
    };
  }

  // 선할당 Float64Array(tCount * eCount): 시점별 지수 감쇠 주도권 모멘텀
  const momentum = new Float64Array(tCount * eCount);
  const participationCounts = new Int32Array(tCount);
  let prevLeader = -1;
  let leadReversalCount = 0;

  for (let e = 0; e < eCount; e += 1) {
    const ev = events[e]!;
    let stepLeader = 0;
    let stepMax = -1;

    for (let t = 0; t < tCount; t += 1) {
      const prevM = e > 0 ? (momentum[t * eCount + (e - 1)] ?? 0) : 0;
      const active = ev.participantTrackIds.includes(tracks[t]!.id);
      if (active) {
        participationCounts[t] = (participationCounts[t] ?? 0) + 1;
      }
      // 사건 주동 트랙(0번 슬롯)에 주도권 가중치 1.9, 동석 보조 트랙에 0.45 부여
      const leadBonus =
        ev.participantTrackIds[0] === tracks[t]!.id ? 1.9 : active ? 0.45 : 0;
      const nextM = prevM * 0.42 + leadBonus;
      momentum[t * eCount + e] = nextM;
      if (nextM > stepMax) {
        stepMax = nextM;
        stepLeader = t;
      }
    }

    if (prevLeader >= 0 && stepLeader !== prevLeader && stepMax > 0.2) {
      leadReversalCount += 1;
    }
    if (stepMax > 0.2) prevLeader = stepLeader;
  }

  const minTargetCount = Math.max(1, Math.ceil(eCount * 0.28));
  const underrepresentedTrackIds: string[] = [];
  for (let t = 0; t < tCount; t += 1) {
    if ((participationCounts[t] ?? 0) < minTargetCount) {
      underrepresentedTrackIds.push(tracks[t]!.id);
    }
  }

  const needsUnderdogCounterbeat =
    underrepresentedTrackIds.length > 0 || leadReversalCount === 0;
  const dominanceBalanceScore = Math.max(
    30,
    Math.min(
      100,
      Math.round(
        64 +
          Math.min(3, leadReversalCount) * 14 -
          underrepresentedTrackIds.length * 16,
      ),
    ),
  );

  const summaryKo = needsUnderdogCounterbeat
    ? `주도권 역전 ${leadReversalCount}회 · 소외 노선 ${underrepresentedTrackIds.length}개 (균형 ${dominanceBalanceScore}점)`
    : `세력 주도권 역전 ${leadReversalCount}회 · 노선 균형 ${dominanceBalanceScore}점`;

  return {
    leadReversalCount,
    underrepresentedTrackIds,
    dominanceBalanceScore,
    needsUnderdogCounterbeat,
    summaryKo,
  };
}

/**
 * 소외된 서브 노선·대립 세력을 중반 전환 역의 주동 트랙(`participantTrackIds[0]`)으로 배치해
 * 주도권 역전(반격 모멘텀)과 최소 참여 비율(`>= 28%`)을 동시에 확보한다.
 */
export function balanceSubwayUnderdogCounterbeat(
  doc: DualSubwayTimelineDocument,
): {
  readonly nextDocument: DualSubwayTimelineDocument;
  readonly updatedEventCount: number;
  readonly afterReport: SubwayPowerShiftReport;
} {
  const before = analyzeSubwayTrackPowerShifts(doc);
  if (!before.needsUnderdogCounterbeat || doc.tracks.length <= 1 || doc.events.length <= 1) {
    return {
      nextDocument: doc,
      updatedEventCount: 0,
      afterReport: before,
    };
  }

  const ordered = sortEventsByAxis(doc.events, "narrative");
  const eCount = ordered.length;
  const minTargetCount = Math.max(1, Math.ceil(eCount * 0.28));
  const challengerIds =
    before.underrepresentedTrackIds.length > 0
      ? before.underrepresentedTrackIds
      : [doc.tracks[1]!.id];

  const leadByEventId = new Map<string, string>();
  const coJoinByEventId = new Map<string, Set<string>>();

  challengerIds.forEach((tid, idx) => {
    const leadSlot = Math.min(
      eCount - 1,
      Math.max(1, Math.floor(((idx + 1) * eCount) / (challengerIds.length + 1))),
    );
    leadByEventId.set(ordered[leadSlot]!.id, tid);

    let assigned = 1;
    for (let step = 0; step < eCount && assigned < minTargetCount; step += 1) {
      const candidateIdx = (leadSlot + 1 + step) % eCount;
      if (candidateIdx === leadSlot) continue;
      const evId = ordered[candidateIdx]!.id;
      const set = coJoinByEventId.get(evId) ?? new Set<string>();
      set.add(tid);
      coJoinByEventId.set(evId, set);
      assigned += 1;
    }
  });

  let updatedEventCount = 0;
  const nextEvents = doc.events.map((ev) => {
    const leadTid = leadByEventId.get(ev.id);
    const coSet = coJoinByEventId.get(ev.id);
    if (!leadTid && !coSet) return ev;

    updatedEventCount += 1;
    const merged = [...ev.participantTrackIds];
    if (coSet) {
      for (const tid of coSet) {
        if (!merged.includes(tid)) merged.push(tid);
      }
    }
    if (leadTid) {
      const rest = merged.filter((id) => id !== leadTid);
      return {
        ...ev,
        participantTrackIds: [leadTid, ...rest],
      };
    }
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
    updatedEventCount,
    afterReport: analyzeSubwayTrackPowerShifts(nextDocument),
  };
}

export function exportSubwayPowerShiftSvg(doc: DualSubwayTimelineDocument): string {
  const report = analyzeSubwayTrackPowerShifts(doc);
  const events = sortEventsByAxis(doc.events, "narrative");
  const width = 540;
  const height = 196;
  const eCount = Math.max(1, events.length);
  const stepX = eCount > 1 ? 440 / (eCount - 1) : 0;

  const lines = doc.tracks
    .map((track) => {
      let m = 0;
      const pts: string[] = [];
      events.forEach((ev, idx) => {
        const bonus =
          ev.participantTrackIds[0] === track.id
            ? 1.9
            : ev.participantTrackIds.includes(track.id)
              ? 0.45
              : 0;
        m = m * 0.42 + bonus;
        const x = (48 + idx * stepX).toFixed(1);
        const y = (164 - Math.min(1, m / 3.2) * 96).toFixed(1);
        pts.push(`${x},${y}`);
      });
      return pts.length >= 2
        ? `<polyline data-track-id="${escapeXml(track.id)}" points="${pts.join(" ")}" fill="none" stroke="${escapeXml(track.toneToken || "oklch(0.68 0.17 245)")}" stroke-width="2.4" stroke-linecap="round" />`
        : "";
    })
    .join("\n");

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" data-generator="toonstudio-subway-powershift-svg">`,
    `  <rect width="${width}" height="${height}" rx="12" fill="oklch(0.16 0.015 255)" />`,
    `  <text x="18" y="25" font-size="13" font-weight="800" fill="oklch(0.96 0.01 255)">${escapeXml(doc.title || "노선도")} · 다중 세력·노선 주도권 역전 모멘텀</text>`,
    `  <text x="18" y="42" font-size="10.5" fill="oklch(0.76 0.03 255)">${escapeXml(report.summaryKo)}</text>`,
    `  <line x1="36" y1="164" x2="504" y2="164" stroke="oklch(0.32 0.02 255)" />`,
    lines,
    `</svg>`,
  ].join("\n");
}
