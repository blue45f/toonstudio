/**
 * 대사 말풍선·인물 얼굴 보호 구간을 침범하지 않는 결정론적 안전 세로 슬라이스 절단 알고리즘.
 *
 * - 비유한 입력(`NaN`/`Infinity`/음수/과대 높이) 및 슬라이스 수 상한 엄격 검증
 * - 인접 대역 경계(`A.bottom == B.top`)처럼 침범 점수 0인 경계는 오경고 없이 `avoided` 처리
 * - 모든 후보가 동일한 대역 집합을 침범하면 최소 높이 난도질 대신 `idealCut`에서 절단
 * - 그 외에는 침범 가중치 합 최소 + 동점 시 가장 큰 `y` 선택
 */

export const MAX_SLICE_CANVAS_HEIGHT_PX = 500_000;
export const MAX_VERTICAL_SLICE_COUNT = 2_000;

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

function assertFiniteDimension(value: number, fieldName: string, minValue: number, maxValue: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new RangeError(`${fieldName} 값은 유한한 숫자여야 합니다.`);
  }
  const rounded = Math.round(value);
  if (rounded < minValue || rounded > maxValue) {
    throw new RangeError(`${fieldName} 값은 ${minValue}..${maxValue} 범위여야 합니다.`);
  }
  return rounded;
}

function bandsIntersectingY(
  bands: readonly ProtectedVerticalBand[],
  y: number,
): readonly ProtectedVerticalBand[] {
  return bands.filter((band) => band.topPx < y && y < band.bottomPx);
}

function sumBandIntrusionWeight(bands: readonly ProtectedVerticalBand[]): number {
  let score = 0;
  for (const band of bands) {
    score += BAND_INTRUSION_WEIGHT[band.kind];
  }
  return score;
}

function bandSetKey(bands: readonly ProtectedVerticalBand[]): string {
  return bands.map((band) => band.id).sort().join("\u001f");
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
  const totalHeightPx = assertFiniteDimension(
    input.totalHeightPx,
    "totalHeightPx",
    1,
    MAX_SLICE_CANVAS_HEIGHT_PX,
  );
  const maxSliceHeightPx = assertFiniteDimension(
    input.maxSliceHeightPx,
    "maxSliceHeightPx",
    64,
    MAX_SLICE_CANVAS_HEIGHT_PX,
  );
  const minSliceHeightPx =
    input.minSliceHeightPx === undefined
      ? Math.max(1, Math.min(maxSliceHeightPx - 1, Math.round(Math.min(240, maxSliceHeightPx * 0.25))))
      : assertFiniteDimension(input.minSliceHeightPx, "minSliceHeightPx", 1, maxSliceHeightPx - 1);

  const normalizedBands = input.protectedBands
    .map((band) => {
      if (!Number.isFinite(band.topPx) || !Number.isFinite(band.bottomPx)) {
        throw new RangeError(`보호 구간(${band.id})의 topPx/bottomPx는 유한한 숫자여야 합니다.`);
      }
      return {
        id: band.id,
        kind: band.kind,
        topPx: Math.max(0, Math.min(totalHeightPx, Math.round(band.topPx))),
        bottomPx: Math.max(0, Math.min(totalHeightPx, Math.round(band.bottomPx))),
      };
    })
    .filter((band) => band.bottomPx > band.topPx)
    .sort((a, b) => a.topPx - b.topPx || a.bottomPx - b.bottomPx);

  const slices: ComputedVerticalSlice[] = [];
  const warnings: SafeVerticalSliceWarning[] = [];
  let avoidedCutCount = 0;
  let cursor = 0;

  while (cursor < totalHeightPx) {
    if (slices.length >= MAX_VERTICAL_SLICE_COUNT) {
      throw new RangeError(`최대 허용 슬라이스 수(${MAX_VERTICAL_SLICE_COUNT})를 초과했습니다.`);
    }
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
        if (prev && clampedTop < prev.bottom) {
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
        const candidateSet = new Set<number>([minCut, idealCut]);
        for (const band of normalizedBands) {
          if (band.topPx >= minCut && band.topPx <= idealCut) candidateSet.add(band.topPx);
          if (band.bottomPx >= minCut && band.bottomPx <= idealCut) candidateSet.add(band.bottomPx);
        }
        const step = Math.max(8, Math.floor((idealCut - minCut) / 16));
        for (let probe = minCut; probe <= idealCut; probe += step) {
          candidateSet.add(probe);
        }

        const sortedCandidates = [...candidateSet].sort((a, b) => b - a);
        const evaluated = sortedCandidates.map((y) => {
          const hits = bandsIntersectingY(normalizedBands, y);
          return {
            y,
            hits,
            score: sumBandIntrusionWeight(hits),
            key: bandSetKey(hits),
          };
        });

        // 침범 점수 0인 정확한 경계(예: A.bottom == B.top)가 있으면 오경고 없이 회피 처리
        const zeroIntrusion = evaluated.find((entry) => entry.score === 0);
        if (zeroIntrusion) {
          chosenCut = zeroIntrusion.y;
          avoidedBandIds = idealHits.map((band) => band.id);
          avoidedCutCount += 1;
        } else {
          const firstKey = evaluated[0]?.key ?? "";
          const allSameBandSet = evaluated.every((entry) => entry.key === firstKey);
          let bestEntry = evaluated[0];
          if (allSameBandSet) {
            bestEntry = evaluated.find((entry) => entry.y === idealCut) ?? evaluated[0];
          } else {
            for (const entry of evaluated) {
              if (entry.score < bestEntry.score || (entry.score === bestEntry.score && entry.y > bestEntry.y)) {
                bestEntry = entry;
              }
            }
          }
          chosenCut = bestEntry.y;
          intrudedBandIds = bestEntry.hits.map((band) => band.id);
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
    }

    if (chosenCut <= cursor || chosenCut > idealCut) {
      throw new Error(`슬라이스 진행 불변식 위반: cursor=${cursor}, chosenCut=${chosenCut}, idealCut=${idealCut}`);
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
