/**
 * 이중 지하철 타임라인 서브플롯(B-Plot) 클라이맥스 수렴성 감사기 ·
 * 고립 노선(Orphan Subplot) 합류 솔버 및 안전 인용 Mermaid 노선 설계도(`.subway-mermaid.md`) 컴파일러.
 *
 * - 선할당 `Uint8Array` 노선×사건 이분 결합 행렬 $B$와 `Int32Array` 노선 쌍 공유 허브 행렬 $H = B B^\top$으로
 *   메인 노선과 한 번도 합류하지 않는 고립 서브플롯 및 결말 미수렴 노선을 검출한다.
 */
import {
  sortEventsByAxis,
  type DualAxisTimelineEvent,
  type DualSubwayTimelineDocument,
} from "../studio-dual-subway-timeline";

export interface SubplotConvergenceReport {
  readonly disconnectedTrackIds: readonly string[];
  readonly climaxAbsentTrackIds: readonly string[];
  readonly sharedHubCount: number;
  readonly convergenceScore: number;
  readonly needsClimaxConvergence: boolean;
  readonly summaryKo: string;
}

function sanitizeMermaidLabel(raw: string): string {
  return raw.replace(/["\r\n]+/gu, " ").trim() || "사건 역";
}

export function analyzeSubwayBPlotConvergence(
  doc: DualSubwayTimelineDocument,
): SubplotConvergenceReport {
  const tracks = doc.tracks;
  const orderedEvents = sortEventsByAxis(doc.events, "narrative");
  const tCount = tracks.length;
  const eCount = orderedEvents.length;

  if (tCount <= 1 || eCount === 0) {
    return {
      disconnectedTrackIds: [],
      climaxAbsentTrackIds: [],
      sharedHubCount: 0,
      convergenceScore: 100,
      needsClimaxConvergence: false,
      summaryKo: "단일 노선 또는 빈 타임라인 상태예요.",
    };
  }

  const trackIndexById = new Map<string, number>();
  tracks.forEach((t, idx) => trackIndexById.set(t.id, idx));

  // 선할당 Uint8Array 결합 행렬 B (tCount x eCount)
  const incidence = new Uint8Array(tCount * eCount);
  let sharedHubCount = 0;

  for (let e = 0; e < eCount; e += 1) {
    const ev = orderedEvents[e]!;
    let participants = 0;
    for (const tid of ev.participantTrackIds) {
      const tIdx = trackIndexById.get(tid);
      if (tIdx !== undefined) {
        incidence[tIdx * eCount + e] = 1;
        participants += 1;
      }
    }
    if (participants >= 2) sharedHubCount += 1;
  }

  // 선할당 Int32Array 노선 쌍 동석 행렬 H = B * B^T
  const hubMatrix = new Int32Array(tCount * tCount);
  for (let a = 0; a < tCount; a += 1) {
    for (let b = a; b < tCount; b += 1) {
      let count = 0;
      const offA = a * eCount;
      const offB = b * eCount;
      for (let e = 0; e < eCount; e += 1) {
        if (incidence[offA + e] === 1 && incidence[offB + e] === 1) count += 1;
      }
      hubMatrix[a * tCount + b] = count;
      hubMatrix[b * tCount + a] = count;
    }
  }

  // 메인 노선(0번)과 직접 또는 간접 합류점이 0건인 고립 서브플롯 탐지
  const disconnectedTrackIds: string[] = [];
  for (let t = 1; t < tCount; t += 1) {
    if ((hubMatrix[t] ?? 0) === 0) {
      disconnectedTrackIds.push(tracks[t]!.id);
    }
  }

  // 후반 25%(최소 마지막 1개 사건) 클라이맥스 구간에 불참한 활성 노선 탐지
  const climaxStartIdx = Math.max(0, eCount - Math.max(1, Math.ceil(eCount * 0.25)));
  const climaxAbsentTrackIds: string[] = [];
  for (let t = 0; t < tCount; t += 1) {
    let presentInClimax = false;
    for (let e = climaxStartIdx; e < eCount; e += 1) {
      if (incidence[t * eCount + e] === 1) {
        presentInClimax = true;
        break;
      }
    }
    if (!presentInClimax) {
      climaxAbsentTrackIds.push(tracks[t]!.id);
    }
  }

  const penalty =
    disconnectedTrackIds.length * 24 +
    climaxAbsentTrackIds.length * 14 +
    (sharedHubCount === 0 ? 18 : 0);
  const convergenceScore = Math.max(0, Math.min(100, 100 - penalty));
  const needsClimaxConvergence =
    disconnectedTrackIds.length > 0 || climaxAbsentTrackIds.length > 0;

  const summaryKo = needsClimaxConvergence
    ? `고립 서브플롯 ${disconnectedTrackIds.length}개 · 클라이맥스 미합류 ${climaxAbsentTrackIds.length}개 (수렴도 ${convergenceScore}점)`
    : `다중 플롯 수렴도 ${convergenceScore}점 (합류 허브 ${sharedHubCount}곳 · 전 노선 결말 수렴)`;

  return {
    disconnectedTrackIds,
    climaxAbsentTrackIds,
    sharedHubCount,
    convergenceScore,
    needsClimaxConvergence,
    summaryKo,
  };
}

/**
 * 고립된 서브플롯과 후반 미수렴 노선을 서사순 마지막 클라이맥스 합류 역에 결속시켜 모든 떡밥 노선이 결말에서 교차하도록 정합한다.
 */
export function convergeOrphanSubplotsAtClimax(doc: DualSubwayTimelineDocument): {
  readonly nextDocument: DualSubwayTimelineDocument;
  readonly convergedTrackCount: number;
  readonly afterReport: SubplotConvergenceReport;
} {
  const before = analyzeSubwayBPlotConvergence(doc);
  if (!before.needsClimaxConvergence || doc.events.length === 0 || doc.tracks.length <= 1) {
    return {
      nextDocument: doc,
      convergedTrackCount: 0,
      afterReport: before,
    };
  }

  const ordered = sortEventsByAxis(doc.events, "narrative");
  const climaxEvent = ordered[ordered.length - 1]!;
  const allTrackIds = doc.tracks.map((t) => t.id);
  const mergedTrackSet = new Set<string>([
    ...climaxEvent.participantTrackIds,
    ...before.disconnectedTrackIds,
    ...before.climaxAbsentTrackIds,
    allTrackIds[0]!,
  ]);

  const convergedTrackCount =
    mergedTrackSet.size - climaxEvent.participantTrackIds.length;

  const nextEvents: readonly DualAxisTimelineEvent[] = doc.events.map((ev) =>
    ev.id === climaxEvent.id
      ? {
          ...ev,
          participantTrackIds: Array.from(mergedTrackSet),
        }
      : ev,
  );

  const nextDocument: DualSubwayTimelineDocument = {
    ...doc,
    events: nextEvents,
  };

  return {
    nextDocument,
    convergedTrackCount: Math.max(1, convergedTrackCount),
    afterReport: analyzeSubwayBPlotConvergence(nextDocument),
  };
}

export function exportSubwayMermaidTimelineMd(doc: DualSubwayTimelineDocument): string {
  const report = analyzeSubwayBPlotConvergence(doc);
  const ordered = sortEventsByAxis(doc.events, "narrative");
  const nodeLines = ordered.map(
    (ev, idx) =>
      `  S${idx + 1}["${sanitizeMermaidLabel(`${ev.narrativeEpisodeOrder}화 · ${ev.title} (시점 ${ev.chronologicalOrder})`)}"]`,
  );

  const edgeLines: string[] = [];
  for (const track of doc.tracks) {
    const visitedIndices: number[] = [];
    ordered.forEach((ev, idx) => {
      if (ev.participantTrackIds.includes(track.id)) visitedIndices.push(idx + 1);
    });
    for (let i = 1; i < visitedIndices.length; i += 1) {
      edgeLines.push(
        `  S${visitedIndices[i - 1]} -->|"${sanitizeMermaidLabel(track.label)}"| S${visitedIndices[i]}`,
      );
    }
  }

  return [
    `# ${doc.title || "이중 지하철 타임라인"} · 다중 플롯 수렴 설계도`,
    ``,
    `- 진단 요약: ${report.summaryKo}`,
    `- 총 노선: ${doc.tracks.length}개 / 사건 역: ${doc.events.length}개 / 합류 허브: ${report.sharedHubCount}곳`,
    ``,
    "```mermaid",
    `flowchart LR`,
    ...nodeLines,
    ...edgeLines,
    "```",
    ``,
  ].join("\n");
}
