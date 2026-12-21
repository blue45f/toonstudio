/**
 * 회차 샷 스케일 변주(Shot-Scale Shannon Entropy) &
 * 연속 토킹헤드(`3컷+` 동일 바스트·동일 앵글 고착) 타파 디렉터(`.shot-variety.tsv`).
 *
 * - 선할당 `Int32Array(n * 3)` `[framingCode, sideCode, runLength]` 버퍼로
 *   3컷 이상 동일 프레이밍이 반복되는 시각 단조 구간을 탐지하고,
 *   대사·이미지는 100% 보존한 채 텐션 점수에 맞춘 시네마틱 샷 변주(`full` / `bust` / `closeup` / `high-angle`)를 배치한다.
 */
import type {
  PlotrCameraFramingId,
  PlotrCutCard,
  PlotrDocumentState,
} from "./story-beat-types";
import {
  PLOTR_CAMERA_FRAMING_PRESETS,
  inferCutCameraFraming,
} from "./story-beat-visual-cut-renderer";

export interface MonotonousShotRun {
  readonly startCutNumber: number;
  readonly endCutNumber: number;
  readonly runLength: number;
  readonly repeatedFraming: PlotrCameraFramingId;
}

export interface EpisodeShotVarietyReport {
  readonly framingCounts: Readonly<Record<PlotrCameraFramingId, number>>;
  readonly monotonousRuns: readonly MonotonousShotRun[];
  readonly varietyEntropyScore: number;
  readonly hasTalkingHeadMonotony: boolean;
  readonly summaryKo: string;
}

const FRAMING_BY_CODE: readonly PlotrCameraFramingId[] = [
  "closeup",
  "bust",
  "full",
  "high-angle",
];

function encodeFraming(f: PlotrCameraFramingId): number {
  if (f === "closeup") return 0;
  if (f === "bust") return 1;
  if (f === "full") return 2;
  return 3;
}

function encodeSide(side: PlotrCutCard["cameraSide"]): number {
  if (side === "left") return 0;
  if (side === "center") return 1;
  return 2;
}

export function auditEpisodeShotScaleVariety(
  doc: PlotrDocumentState,
): EpisodeShotVarietyReport {
  const n = doc.cuts.length;
  const counts: Record<PlotrCameraFramingId, number> = {
    closeup: 0,
    bust: 0,
    full: 0,
    "high-angle": 0,
  };

  if (n === 0) {
    return {
      framingCounts: counts,
      monotonousRuns: [],
      varietyEntropyScore: 100,
      hasTalkingHeadMonotony: false,
      summaryKo: "샷 스케일 변주 대기 중",
    };
  }

  // 선할당 Int32Array(n * 3): [framingCode, sideCode, runLength]
  const buf = new Int32Array(n * 3);
  const monotonousRuns: MonotonousShotRun[] = [];
  let runStart = 0;

  for (let i = 0; i < n; i += 1) {
    const cut = doc.cuts[i]!;
    const framing = inferCutCameraFraming(cut);
    counts[framing] += 1;
    const fCode = encodeFraming(framing);
    const sCode = encodeSide(cut.cameraSide);
    const base = i * 3;
    buf[base] = fCode;
    buf[base + 1] = sCode;

    if (i > 0 && buf[(i - 1) * 3] === fCode) {
      buf[base + 2] = (buf[(i - 1) * 3 + 2] ?? 1) + 1;
    } else {
      if (i - runStart >= 3) {
        const repCode = buf[runStart * 3] ?? 1;
        monotonousRuns.push({
          startCutNumber: runStart + 1,
          endCutNumber: i,
          runLength: i - runStart,
          repeatedFraming: FRAMING_BY_CODE[repCode] ?? "bust",
        });
      }
      runStart = i;
      buf[base + 2] = 1;
    }
  }

  if (n - runStart >= 3) {
    const repCode = buf[runStart * 3] ?? 1;
    monotonousRuns.push({
      startCutNumber: runStart + 1,
      endCutNumber: n,
      runLength: n - runStart,
      repeatedFraming: FRAMING_BY_CODE[repCode] ?? "bust",
    });
  }

  let entropy = 0;
  for (const f of FRAMING_BY_CODE) {
    const p = counts[f] / n;
    if (p > 0) entropy -= p * Math.log2(p);
  }
  const normalizedEntropy = Math.min(1, entropy / Math.max(1, Math.min(2, Math.log2(Math.max(2, n)))));
  const penalty = monotonousRuns.reduce((acc, r) => acc + (r.runLength - 2) * 14, 0);
  const varietyEntropyScore = Math.max(
    25,
    Math.min(100, Math.round(normalizedEntropy * 100 - penalty)),
  );
  const hasTalkingHeadMonotony = monotonousRuns.length > 0;

  const summaryKo = hasTalkingHeadMonotony
    ? `동일 샷 연속 고착 ${monotonousRuns.length}구간 (변주 ${varietyEntropyScore}점)`
    : `샷 스케일 변주 균형 ${varietyEntropyScore}점`;

  return {
    framingCounts: counts,
    monotonousRuns,
    varietyEntropyScore,
    hasTalkingHeadMonotony,
    summaryKo,
  };
}

export function diversifyMonotonousShotRuns(doc: PlotrDocumentState): {
  readonly nextDocument: PlotrDocumentState;
  readonly diversifiedCutCount: number;
  readonly afterReport: EpisodeShotVarietyReport;
} {
  const before = auditEpisodeShotScaleVariety(doc);
  if (!before.hasTalkingHeadMonotony) {
    return {
      nextDocument: doc,
      diversifiedCutCount: 0,
      afterReport: before,
    };
  }

  const targetIndices = new Set<number>();
  for (const run of before.monotonousRuns) {
    for (let idx = run.startCutNumber - 1; idx < run.endCutNumber; idx += 1) {
      if ((idx - (run.startCutNumber - 1)) % 2 === 1) {
        targetIndices.add(idx);
      }
    }
  }

  let diversifiedCutCount = 0;
  const nextCuts = doc.cuts.map((cut, idx) => {
    if (!targetIndices.has(idx)) return cut;
    const current = inferCutCameraFraming(cut);
    let nextFraming: PlotrCameraFramingId =
      cut.tensionScore >= 76
        ? "closeup"
        : idx === 0
          ? "full"
          : cut.tensionScore >= 62
            ? "high-angle"
            : "full";
    if (nextFraming === current) {
      nextFraming = current === "closeup" ? "bust" : "closeup";
    }
    const meta = PLOTR_CAMERA_FRAMING_PRESETS[nextFraming];
    diversifiedCutCount += 1;
    return {
      ...cut,
      framingPreset: nextFraming,
      cameraShot: meta.cameraShotKo,
    };
  });

  const nextDocument: PlotrDocumentState = {
    ...doc,
    cuts: nextCuts,
  };

  return {
    nextDocument,
    diversifiedCutCount,
    afterReport: auditEpisodeShotScaleVariety(nextDocument),
  };
}

export function exportEpisodeShotVarietyMatrixTsv(doc: PlotrDocumentState): string {
  const header = "cut_no\tscene_title\tframing\tcamera_side\ttension";
  const rows = doc.cuts.map((cut, idx) => {
    const f = inferCutCameraFraming(cut);
    return `${idx + 1}\t${cut.sceneTitle.replace(/\t+/gu, " ")}\t${f}\t${cut.cameraSide}\t${cut.tensionScore}`;
  });
  return [header, ...rows].join("\n");
}
