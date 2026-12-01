/**
 * 대사 말풍선·인물 얼굴 보호 구간을 침범하지 않는 결정론적 안전 세로 슬라이스 절단 알고리즘.
 */

export type ProtectedBandKind = "character-face" | "speech-bubble" | "sfx-text" | "key-panel";

export interface ProtectedVerticalBand {
  readonly id: string;
  readonly kind: ProtectedBandKind;
  readonly topPx: number;
  readonly bottomPx: number;
}

export interface SafeVerticalSliceWarning {
  readonly code: "forced-protected-band-split";
  readonly cutYPx: number;
  readonly intrudedBandIds: readonly string[];
  readonly messageKo: string;
}

export interface ComputedVerticalSlice {
  readonly index: number;
  readonly startYPx: number;
  readonly endYPx: number;
  readonly heightPx: number;
  readonly avoidedBandIds: readonly string[];
  readonly intrudedBandIds: readonly string[];
}

export interface SafeVerticalSlicePlan {
  readonly totalHeightPx: number;
  readonly maxSliceHeightPx: number;
  readonly slices: readonly ComputedVerticalSlice[];
  readonly avoidedCutCount: number;
  readonly warnings: readonly SafeVerticalSliceWarning[];
}

const BAND_INTRUSION_WEIGHT: Readonly<Record<ProtectedBandKind, number>> = Object.freeze({
  "character-face": 100,
  "speech-bubble": 75,
  "sfx-text": 35,
  "key-panel": 15,
});

function bandsIntersectingY(
  bands: readonly ProtectedVerticalBand[],
  y: number,
): readonly ProtectedVerticalBand[] {
  return bands.filter((band) => band.topPx < y && y < band.bottomPx);
}

function scoreCutIntrusion(bands: readonly ProtectedVerticalBand[], y: number): number {
  let score = 0;
  for (const band of bands) {
    if (band.topPx < y && y < band.bottomPx) {
      const span = Math.max(1, band.bottomPx - band.topPx);
      const distFromEdge = Math.min(y - band.topPx, band.bottomPx - y);
      const centerFactor = 1 + distFromEdge / (span * 0.5);
      score += BAND_INTRUSION_WEIGHT[band.kind] * centerFactor;
    }
  }
  return score;
}

/**
 * 말풍선·인물 얼굴(`protectedBands`)을 반으로 자르지 않도록 절단선을 여백 구간으로 이동시킨다.
 * 보호 구간이 최대 슬라이스 허용 폭을 가득 채워 우회가 불가능하면 최소 침범 지점을 고르고 경고를 반환한다.
 */
export function computeSafeVerticalSlices(input: {
  readonly totalHeightPx: number;
  readonly maxSliceHeightPx: number;
  readonly minSliceHeightPx?: number;
  readonly protectedBands: readonly ProtectedVerticalBand[];
}): SafeVerticalSlicePlan {
  const totalHeightPx = Math.max(1, Math.round(input.totalHeightPx));
  const maxSliceHeightPx = Math.max(64, Math.round(input.maxSliceHeightPx));
  const minSliceHeightPx = Math.max(
    1,
    Math.min(
      maxSliceHeightPx - 1,
      Math.round(input.minSliceHeightPx ?? Math.min(240, maxSliceHeightPx * 0.25)),
    ),
  );

  const normalizedBands = input.protectedBands
    .map((band) => ({
      id: band.id,
      kind: band.kind,
      topPx: Math.max(0, Math.min(totalHeightPx, Math.round(band.topPx))),
      bottomPx: Math.max(0, Math.min(totalHeightPx, Math.round(band.bottomPx))),
    }))
    .filter((band) => band.bottomPx > band.topPx)
    .sort((a, b) => a.topPx - b.topPx || a.bottomPx - b.bottomPx);

  const slices: ComputedVerticalSlice[] = [];
  const warnings: SafeVerticalSliceWarning[] = [];
  let avoidedCutCount = 0;
  let cursor = 0;

  while (cursor < totalHeightPx) {
    const remaining = totalHeightPx - cursor;
    if (remaining <= maxSliceHeightPx) {
      slices.push(
        Object.freeze({
          index: slices.length,
          startYPx: cursor,
          endYPx: totalHeightPx,
          heightPx: remaining,
          avoidedBandIds: Object.freeze([]),
          intrudedBandIds: Object.freeze([]),
        }),
      );
      break;
    }

    const idealCut = cursor + maxSliceHeightPx;
    const minCut = cursor + minSliceHeightPx;
    const idealHits = bandsIntersectingY(normalizedBands, idealCut);

    let chosenCut = idealCut;
    let avoidedBandIds: string[] = [];
    let intrudedBandIds: string[] = [];

    if (idealHits.length > 0) {
      const mergedOccupied: Array<{ top: number; bottom: number }> = [];
      for (const band of normalizedBands) {
        if (band.bottomPx <= minCut || band.topPx >= idealCut) continue;
        const clampedTop = Math.max(minCut, band.topPx);
        const clampedBottom = Math.min(idealCut, band.bottomPx);
        const prev = mergedOccupied[mergedOccupied.length - 1];
        if (prev && clampedTop <= prev.bottom) {
          prev.bottom = Math.max(prev.bottom, clampedBottom);
        } else {
          mergedOccupied.push({ top: clampedTop, bottom: clampedBottom });
        }
      }

      const safeGaps: Array<{ start: number; end: number }> = [];
      let scan = minCut;
      for (const occ of mergedOccupied) {
        if (occ.top >= scan) {
          safeGaps.push({ start: scan, end: occ.top });
        }
        scan = Math.max(scan, occ.bottom);
      }
      if (scan <= idealCut) {
        safeGaps.push({ start: scan, end: idealCut });
      }

      const bestGap = safeGaps
        .filter((gap) => gap.end >= gap.start && bandsIntersectingY(normalizedBands, gap.end).length === 0)
        .pop();

      if (bestGap) {
        const breath = Math.min(8, Math.floor((bestGap.end - bestGap.start) / 2));
        chosenCut = Math.max(bestGap.start, bestGap.end - breath);
        avoidedBandIds = idealHits.map((band) => band.id);
        avoidedCutCount += 1;
      } else {
        const candidates = new Set<number>([minCut, idealCut]);
        for (const band of normalizedBands) {
          if (band.topPx >= minCut && band.topPx <= idealCut) candidates.add(band.topPx);
          if (band.bottomPx >= minCut && band.bottomPx <= idealCut) candidates.add(band.bottomPx);
        }
        const step = Math.max(8, Math.floor((idealCut - minCut) / 16));
        for (let probe = minCut; probe <= idealCut; probe += step) {
          candidates.add(probe);
        }

        let bestY = idealCut;
        let bestScore = Number.POSITIVE_INFINITY;
        for (const y of [...candidates].sort((a, b) => b - a)) {
          const score = scoreCutIntrusion(normalizedBands, y);
          if (score < bestScore) {
            bestScore = score;
            bestY = y;
          }
        }
        chosenCut = bestY;
        intrudedBandIds = bandsIntersectingY(normalizedBands, chosenCut).map((band) => band.id);
        warnings.push(
          Object.freeze({
            code: "forced-protected-band-split",
            cutYPx: chosenCut,
            intrudedBandIds: Object.freeze(intrudedBandIds),
            messageKo: `y=${chosenCut}px 절단 구간에 여유 여백이 없어 최소 침범 위치로 분할했습니다(${intrudedBandIds.join(", ")}).`,
          }),
        );
      }
    }

    slices.push(
      Object.freeze({
        index: slices.length,
        startYPx: cursor,
        endYPx: chosenCut,
        heightPx: chosenCut - cursor,
        avoidedBandIds: Object.freeze(avoidedBandIds),
        intrudedBandIds: Object.freeze(intrudedBandIds),
      }),
    );
    cursor = chosenCut;
  }

  return Object.freeze({
    totalHeightPx,
    maxSliceHeightPx,
    slices: Object.freeze(slices),
    avoidedCutCount,
    warnings: Object.freeze(warnings),
  });
}
