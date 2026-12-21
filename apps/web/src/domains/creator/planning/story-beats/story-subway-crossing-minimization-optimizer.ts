/**
 * 이중 지하철 타임라인 노선 교차 최소화(Metro-Map Crossing & Vertical Detour Minimization:
 * Heap 비재귀 순열 탐색 + Sugiyama 무게중심 2-opt 인접 전치) 솔버 및
 * 제라르 주네트(Gérard Genette) 서사 시간 착시(Anachrony: 회상 Analepsis / 선취 Prolepsis) ·
 * Kendall 순위 상관계수(tau) 브레이드 다이어그램(`.svg`) 익스포터.
 */
import {
  sortEventsByAxis,
  type DualSubwayTimelineDocument,
  type TimelineAxisMode,
} from "../studio-dual-subway-timeline";

export interface SubwayCrossingAuditResult {
  readonly beforeCrossings: number;
  readonly afterCrossings: number;
  readonly beforeDetourScore: number;
  readonly afterDetourScore: number;
  readonly kendallTauRankCorrelation: number;
  readonly analepsisJumpCount: number;
  readonly prolepsisJumpCount: number;
  readonly maxTemporalReach: number;
  readonly nextDocument: DualSubwayTimelineDocument;
  readonly summaryKo: string;
}

function escapeXml(raw: string): string {
  return raw
    .replace(/&/gu, "&amp;")
    .replace(/</gu, "&lt;")
    .replace(/>/gu, "&gt;")
    .replace(/"/gu, "&quot;");
}

/**
 * 주어진 트랙 행 순열(`perm`: row r에 배치된 원본 트랙 인덱스 `perm[r]`)에 대해
 * 슬래브 간 노선 세그먼트 교차 횟수와 총 수직 우회 거리를 선할당 TypedArray로 무할당 평가한다.
 */
function evaluatePermutationCrossingsAndDetour(
  perm: Int32Array,
  trackCount: number,
  stationCount: number,
  participationMask: Uint8Array,
  trackRowLookup: Int32Array,
  stationYBuf: Float64Array,
  trackYAtColBuf: Float64Array,
): { readonly crossings: number; readonly detour: number } {
  for (let r = 0; r < trackCount; r += 1) {
    trackRowLookup[perm[r]!] = r;
  }

  // 1) 각 역(Station s)의 평균 레인 Y 좌표 계산 (홈 레인 간격 56px 정규화: row index 그대로 사용)
  let detour = 0;
  for (let s = 0; s < stationCount; s += 1) {
    let sumRow = 0;
    let cnt = 0;
    const base = s * trackCount;
    for (let t = 0; t < trackCount; t += 1) {
      if (participationMask[base + t] === 1) {
        sumRow += trackRowLookup[t]!;
        cnt += 1;
      }
    }
    const sy = cnt > 0 ? sumRow / cnt : 0;
    stationYBuf[s] = sy;

    for (let t = 0; t < trackCount; t += 1) {
      const homeRow = trackRowLookup[t]!;
      if (participationMask[base + t] === 1) {
        trackYAtColBuf[base + t] = sy;
        detour += Math.abs(sy - homeRow);
      } else {
        trackYAtColBuf[base + t] = homeRow;
      }
    }
  }

  // 2) 인접 슬래브 [s, s+1]에서 모든 트랙 쌍 (tA, tB)의 부호 반전 교차 및 공용 역 분기 교차 집계
  let crossings = 0;
  const eps = 1e-6;
  for (let s = 0; s < stationCount - 1; s += 1) {
    const b0 = s * trackCount;
    const b1 = (s + 1) * trackCount;
    for (let a = 0; a < trackCount; a += 1) {
      const ya0 = trackYAtColBuf[b0 + a]!;
      const ya1 = trackYAtColBuf[b1 + a]!;
      for (let b = a + 1; b < trackCount; b += 1) {
        const yb0 = trackYAtColBuf[b0 + b]!;
        const yb1 = trackYAtColBuf[b1 + b]!;
        const d0 = ya0 - yb0;
        const d1 = ya1 - yb1;
        if ((d0 > eps && d1 < -eps) || (d0 < -eps && d1 > eps)) {
          crossings += 1;
        }
      }
    }
  }

  // 3) 한 역에 합류하지 않는 통과 트랙이 합류 역의 평균 Y를 가로지르는 관통 페널티 반영
  for (let s = 0; s < stationCount; s += 1) {
    const base = s * trackCount;
    let minParticipantRow = trackCount;
    let maxParticipantRow = -1;
    let pCount = 0;
    for (let t = 0; t < trackCount; t += 1) {
      if (participationMask[base + t] === 1) {
        const r = trackRowLookup[t]!;
        if (r < minParticipantRow) minParticipantRow = r;
        if (r > maxParticipantRow) maxParticipantRow = r;
        pCount += 1;
      }
    }
    if (pCount >= 2) {
      for (let t = 0; t < trackCount; t += 1) {
        if (participationMask[base + t] === 0) {
          const r = trackRowLookup[t]!;
          if (r > minParticipantRow && r < maxParticipantRow) {
            crossings += 1;
          }
        }
      }
    }
  }

  return { crossings, detour: Number(detour.toFixed(3)) };
}

/**
 * 작중 연대기 순서(Fabula)와 연재 서사 순서(Syuzhet) 사이의 Kendall 순위 상관계수 tau [-1, 1] 및
 * 주네트 회상(Analepsis)·선취(Prolepsis) 점프를 선할당 버퍼로 계산한다.
 */
export function computeKendallTauAndAnachrony(doc: DualSubwayTimelineDocument): {
  readonly kendallTau: number;
  readonly analepsisCount: number;
  readonly prolepsisCount: number;
  readonly maxTemporalReach: number;
} {
  const byNarrative = sortEventsByAxis(doc.events, "narrative");
  const n = byNarrative.length;
  if (n <= 1) {
    return { kendallTau: 1, analepsisCount: 0, prolepsisCount: 0, maxTemporalReach: 0 };
  }

  const chronoSeq = new Float64Array(n);
  for (let i = 0; i < n; i += 1) {
    chronoSeq[i] = byNarrative[i]!.chronologicalOrder;
  }

  let concordant = 0;
  let discordant = 0;
  for (let i = 0; i < n; i += 1) {
    const ci = chronoSeq[i]!;
    for (let j = i + 1; j < n; j += 1) {
      const cj = chronoSeq[j]!;
      if (cj > ci) concordant += 1;
      else if (cj < ci) discordant += 1;
    }
  }
  const pairs = (n * (n - 1)) / 2;
  const kendallTau = Number(((concordant - discordant) / Math.max(1, pairs)).toFixed(3));

  let analepsisCount = 0;
  let prolepsisCount = 0;
  let maxTemporalReach = 0;
  let runningBaseline = chronoSeq[0]!;

  for (let i = 1; i < n; i += 1) {
    const curr = chronoSeq[i]!;
    const prev = chronoSeq[i - 1]!;
    const jump = Math.abs(curr - prev);
    if (jump > maxTemporalReach) maxTemporalReach = jump;

    if (curr < prev) {
      analepsisCount += 1;
    } else if (i + 1 < n && curr > runningBaseline + 6 && chronoSeq[i + 1]! < curr) {
      prolepsisCount += 1;
    }
    if (curr > runningBaseline) runningBaseline = curr;
  }

  return {
    kendallTau,
    analepsisCount,
    prolepsisCount,
    maxTemporalReach: Number(maxTemporalReach.toFixed(1)),
  };
}

/**
 * 지하철 노선도의 트랙 레인 행 배치를 비재귀 Heap 순열 탐색(K<=7) 또는 무게중심 2-opt로 최적화해
 * 선로 교차와 합류 관통을 최소화한다.
 */
export function optimizeSubwayTrackLaneOrdering(
  doc: DualSubwayTimelineDocument,
  axisMode: TimelineAxisMode = "narrative",
): SubwayCrossingAuditResult {
  const orderedEvents = sortEventsByAxis(doc.events, axisMode);
  const k = doc.tracks.length;
  const m = orderedEvents.length;
  const anachrony = computeKendallTauAndAnachrony(doc);

  if (k <= 1 || m === 0) {
    return {
      beforeCrossings: 0,
      afterCrossings: 0,
      beforeDetourScore: 0,
      afterDetourScore: 0,
      kendallTauRankCorrelation: anachrony.kendallTau,
      analepsisJumpCount: anachrony.analepsisCount,
      prolepsisJumpCount: anachrony.prolepsisCount,
      maxTemporalReach: anachrony.maxTemporalReach,
      nextDocument: doc,
      summaryKo: `선로 교차 0건 · 연대기-서사 정합 τ=${anachrony.kendallTau}`,
    };
  }

  const trackIndexById = new Map<string, number>();
  doc.tracks.forEach((t, idx) => trackIndexById.set(t.id, idx));

  const participationMask = new Uint8Array(m * k);
  for (let s = 0; s < m; s += 1) {
    const ev = orderedEvents[s]!;
    for (const tid of ev.participantTrackIds) {
      const tIdx = trackIndexById.get(tid);
      if (tIdx !== undefined) participationMask[s * k + tIdx] = 1;
    }
  }

  const perm = new Int32Array(k);
  const bestPerm = new Int32Array(k);
  for (let i = 0; i < k; i += 1) {
    perm[i] = i;
    bestPerm[i] = i;
  }

  const lookupBuf = new Int32Array(k);
  const stationYBuf = new Float64Array(m);
  const trackYBuf = new Float64Array(m * k);

  const initial = evaluatePermutationCrossingsAndDetour(
    perm,
    k,
    m,
    participationMask,
    lookupBuf,
    stationYBuf,
    trackYBuf,
  );
  let bestCrossings = initial.crossings;
  let bestDetour = initial.detour;

  if (k <= 7) {
    // 비재귀 Heap 순열 알고리즘: K! 전수 탐색, 루프 내 힙 할당 0B
    const cStack = new Int32Array(k);
    let depth = 0;
    while (depth < k && bestCrossings >= 0) {
      if (cStack[depth]! < depth) {
        const swapIdx = (depth & 1) === 0 ? 0 : cStack[depth]!;
        const tmp = perm[swapIdx]!;
        perm[swapIdx] = perm[depth]!;
        perm[depth] = tmp;

        const score = evaluatePermutationCrossingsAndDetour(
          perm,
          k,
          m,
          participationMask,
          lookupBuf,
          stationYBuf,
          trackYBuf,
        );
        if (
          score.crossings < bestCrossings ||
          (score.crossings === bestCrossings && score.detour < bestDetour - 1e-4)
        ) {
          bestCrossings = score.crossings;
          bestDetour = score.detour;
          bestPerm.set(perm);
        }

        cStack[depth] = cStack[depth]! + 1;
        depth = 0;
      } else {
        cStack[depth] = 0;
        depth += 1;
      }
    }
  } else {
    // K > 7 대규모 노선: 인접 전치(Adjacent 2-Opt) 강하
    let improved = true;
    let pass = 0;
    while (improved && pass < 16) {
      improved = false;
      pass += 1;
      for (let r = 0; r < k - 1; r += 1) {
        const a = bestPerm[r]!;
        bestPerm[r] = bestPerm[r + 1]!;
        bestPerm[r + 1] = a;
        const score = evaluatePermutationCrossingsAndDetour(
          bestPerm,
          k,
          m,
          participationMask,
          lookupBuf,
          stationYBuf,
          trackYBuf,
        );
        if (
          score.crossings < bestCrossings ||
          (score.crossings === bestCrossings && score.detour < bestDetour - 1e-4)
        ) {
          bestCrossings = score.crossings;
          bestDetour = score.detour;
          improved = true;
        } else {
          bestPerm[r + 1] = bestPerm[r]!;
          bestPerm[r] = a;
        }
      }
    }
  }

  let orderChanged = false;
  for (let i = 0; i < k; i += 1) {
    if (bestPerm[i] !== i) orderChanged = true;
  }

  const nextTracks = orderChanged
    ? Object.freeze(Array.from({ length: k }, (_, r) => doc.tracks[bestPerm[r]!]!))
    : doc.tracks;

  return {
    beforeCrossings: initial.crossings,
    afterCrossings: bestCrossings,
    beforeDetourScore: initial.detour,
    afterDetourScore: bestDetour,
    kendallTauRankCorrelation: anachrony.kendallTau,
    analepsisJumpCount: anachrony.analepsisCount,
    prolepsisJumpCount: anachrony.prolepsisCount,
    maxTemporalReach: anachrony.maxTemporalReach,
    nextDocument: orderChanged ? Object.freeze({ ...doc, tracks: nextTracks }) : doc,
    summaryKo: `선로 교차 ${initial.crossings}→${bestCrossings}건 · 시간 정합 τ=${anachrony.kendallTau} · 회상 ${anachrony.analepsisCount}회`,
  };
}

/**
 * 작중 시간순(Fabula, 상단 레일)과 독자 연재순(Syuzhet, 하단 레일) 사이의
 * 주네트 시간 착시(Anachrony) 대응 코드를 순수 OKLCH 이분 브레이드 다이어그램(`.svg`)으로 출고한다.
 */
export function exportGenetteAnachronyBraidSvg(
  doc: DualSubwayTimelineDocument,
): string {
  const audit = optimizeSubwayTrackLaneOrdering(doc, "narrative");
  const byChrono = sortEventsByAxis(doc.events, "chronological");
  const byNarrative = sortEventsByAxis(doc.events, "narrative");
  const n = Math.max(1, byNarrative.length);

  const width = 780;
  const height = 276;
  const padX = 64;
  const spanW = width - padX * 2;
  const topY = 86;
  const botY = 206;
  const stepX = n > 1 ? spanW / (n - 1) : 0;

  const chronoIdxById = new Map<string, number>();
  byChrono.forEach((ev, idx) => chronoIdxById.set(ev.id, idx));

  const chords: string[] = [];
  const nodes: string[] = [];

  byNarrative.forEach((ev, narIdx) => {
    const chrIdx = chronoIdxById.get(ev.id) ?? narIdx;
    const xTop = Number((n > 1 ? padX + chrIdx * stepX : padX + spanW * 0.5).toFixed(1));
    const xBot = Number((n > 1 ? padX + narIdx * stepX : padX + spanW * 0.5).toFixed(1));
    const displaced = chrIdx !== narIdx;
    const isFlashback = chrIdx < narIdx;
    const stroke = !displaced
      ? "oklch(0.62 0.13 160)"
      : isFlashback
        ? "oklch(0.58 0.19 258)"
        : "oklch(0.60 0.20 32)";

    chords.push(
      `<path d="M ${xTop} ${topY} C ${xTop} 146, ${xBot} 146, ${xBot} ${botY}" fill="none" stroke="${stroke}" stroke-width="${displaced ? "2.4" : "1.6"}" opacity="0.86" />`,
    );
    nodes.push(
      `<circle cx="${xTop}" cy="${topY}" r="4.5" fill="oklch(0.99 0 0)" stroke="${stroke}" stroke-width="2" />`,
      `<text x="${xTop}" y="${topY - 12}" text-anchor="middle" font-size="9.5" fill="oklch(0.32 0.02 255)">T${ev.chronologicalOrder}</text>`,
      `<circle cx="${xBot}" cy="${botY}" r="5" fill="${stroke}" />`,
      `<text x="${xBot}" y="${botY + 18}" text-anchor="middle" font-size="9.5" fill="oklch(0.28 0.02 255)">${ev.narrativeEpisodeOrder}화 ${escapeXml(ev.title.slice(0, 6))}</text>`,
    );
  });

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" data-generator="toonstudio-subway-anachrony-svg">`,
    `<rect width="${width}" height="${height}" rx="14" fill="oklch(0.98 0.005 255)" />`,
    `<text x="${padX}" y="28" font-size="14" font-weight="700" fill="oklch(0.20 0.02 255)">${escapeXml(doc.title || "타임라인")} · 주네트 서사 시간 착시(Fabula ↔ Syuzhet) 브레이드</text>`,
    `<text x="${padX}" y="46" font-size="11" fill="oklch(0.44 0.02 255)">Kendall 순위 상관 τ=${audit.kendallTauRankCorrelation} · 회상(Analepsis) ${audit.analepsisJumpCount}회 · 최대 시점 도약 ${audit.maxTemporalReach}</text>`,
    `<line x1="${padX}" y1="${topY}" x2="${width - padX}" y2="${topY}" stroke="oklch(0.82 0.01 255)" stroke-width="1.5" />`,
    `<line x1="${padX}" y1="${botY}" x2="${width - padX}" y2="${botY}" stroke="oklch(0.82 0.01 255)" stroke-width="1.5" />`,
    `<text x="16" y="${topY + 4}" font-size="10" font-weight="700" fill="oklch(0.38 0.02 255)">연대기</text>`,
    `<text x="16" y="${botY + 4}" font-size="10" font-weight="700" fill="oklch(0.38 0.02 255)">연재순</text>`,
    ...chords,
    ...nodes,
    `</svg>`,
  ].join("\n");
}
