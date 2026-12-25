/**
 * C1 연속 Catmull-Rom 텐션 스플라인 곡선 · 4종 서사 페이싱 리듬 프리셋 ·
 * 회차 컬러 스크립트(Color Script) 조명 단조로움 탐지 및 1클릭 감정 조명 배분 엔진.
 */
import {
  PLOTR_CAMERA_FRAMING_PRESETS,
  PLOTR_LIGHTING_MOOD_PRESETS,
  inferCutLightingMood,
} from "./story-beat-visual-cut-renderer";
import type {
  PlotrCameraFramingId,
  PlotrCutCard,
  PlotrDocumentState,
  PlotrEffectLineKind,
  PlotrLightingMoodId,
} from "./story-beat-types";

export type StoryPacingRhythmPresetId =
  | "classic-arc"
  | "early-hook"
  | "escalating"
  | "cliffhanger";

export interface StoryPacingRhythmPreset {
  readonly id: StoryPacingRhythmPresetId;
  readonly labelKo: string;
  readonly descriptionKo: string;
}

export const STORY_PACING_RHYTHM_PRESETS: readonly StoryPacingRhythmPreset[] = Object.freeze([
  {
    id: "classic-arc",
    labelKo: "기승전결 표준",
    descriptionKo: "도입 호흡 후 후반 75% 지점에서 정점을 찍고 여운으로 마무리해요.",
  },
  {
    id: "early-hook",
    labelKo: "초반 3컷 강렬 훅",
    descriptionKo: "첫 컷부터 높은 몰입도로 시선을 붙잡고 중반 정리 뒤 반전으로 닫아요.",
  },
  {
    id: "escalating",
    labelKo: "점층 상승 클라이맥스",
    descriptionKo: "컷이 진행될수록 긴장도를 단조 상승시켜 후반 몰입감을 끌어올려요.",
  },
  {
    id: "cliffhanger",
    labelKo: "엔딩 서스펜스 훅",
    descriptionKo: "마지막 두 컷의 텐션을 최고조로 끌어올려 다음 화 열람을 유도해요.",
  },
]);

export interface TensionCurveNodePoint {
  readonly cutId: string;
  readonly cutIndex: number;
  readonly sceneTitle: string;
  readonly tensionScore: number;
  readonly x: number;
  readonly y: number;
}

export interface SmoothTensionChartGeometry {
  readonly width: number;
  readonly height: number;
  readonly linePathD: string;
  readonly areaPathD: string;
  readonly points: readonly TensionCurveNodePoint[];
  readonly averageTension: number;
  readonly peakTension: number;
  readonly dynamicRange: number;
}

function clampScore(score: number): number {
  if (!Number.isFinite(score)) return 50;
  return Math.max(5, Math.min(100, Math.round(score)));
}

function clampY(y: number, minY: number, maxY: number): number {
  return Math.max(minY, Math.min(maxY, Math.round(y * 10) / 10));
}

/**
 * 컷별 `tensionScore` 배열을 오버슈트 없는 C1 Catmull-Rom 3차 베지어 SVG 경로로 변환한다.
 */
export function buildSmoothTensionChartGeometry(
  cuts: readonly PlotrCutCard[],
  width = 320,
  height = 84,
): SmoothTensionChartGeometry {
  if (cuts.length === 0) {
    return {
      width,
      height,
      linePathD: "",
      areaPathD: "",
      points: [],
      averageTension: 0,
      peakTension: 0,
      dynamicRange: 0,
    };
  }

  const padTop = 10;
  const padBottom = 12;
  const innerH = Math.max(20, height - padTop - padBottom);
  const minY = padTop;
  const maxY = height - padBottom;
  const stepX = cuts.length > 1 ? width / (cuts.length - 1) : 0;

  let sum = 0;
  let minScore = 100;
  let maxScore = 0;
  const points: TensionCurveNodePoint[] = cuts.map((cut, idx) => {
    const score = clampScore(cut.tensionScore);
    sum += score;
    if (score < minScore) minScore = score;
    if (score > maxScore) maxScore = score;
    const x = cuts.length > 1 ? Math.round(idx * stepX * 10) / 10 : Math.round(width * 0.5);
    const y = clampY(maxY - (score / 100) * innerH, minY, maxY);
    return {
      cutId: cut.id,
      cutIndex: idx,
      sceneTitle: cut.sceneTitle,
      tensionScore: score,
      x,
      y,
    };
  });

  if (points.length === 1) {
    const p = points[0]!;
    const line = `M 0 ${p.y} L ${width} ${p.y}`;
    return {
      width,
      height,
      linePathD: line,
      areaPathD: `${line} L ${width} ${maxY} L 0 ${maxY} Z`,
      points,
      averageTension: p.tensionScore,
      peakTension: p.tensionScore,
      dynamicRange: 0,
    };
  }

  const segs: string[] = [`M ${points[0]!.x} ${points[0]!.y}`];
  for (let i = 0; i < points.length - 1; i += 1) {
    const p0 = points[Math.max(0, i - 1)]!;
    const p1 = points[i]!;
    const p2 = points[i + 1]!;
    const p3 = points[Math.min(points.length - 1, i + 2)]!;

    const cp1x = Math.round((p1.x + (p2.x - p0.x) / 6) * 10) / 10;
    const cp1y = clampY(p1.y + (p2.y - p0.y) / 6, minY, maxY);
    const cp2x = Math.round((p2.x - (p3.x - p1.x) / 6) * 10) / 10;
    const cp2y = clampY(p2.y - (p3.y - p1.y) / 6, minY, maxY);
    segs.push(`C ${cp1x} ${cp1y} ${cp2x} ${cp2y} ${p2.x} ${p2.y}`);
  }

  const linePathD = segs.join(" ");
  const last = points[points.length - 1]!;
  const first = points[0]!;
  const areaPathD = `${linePathD} L ${last.x} ${maxY} L ${first.x} ${maxY} Z`;

  return {
    width,
    height,
    linePathD,
    areaPathD,
    points,
    averageTension: Math.round(sum / points.length),
    peakTension: maxScore,
    dynamicRange: Math.max(0, maxScore - minScore),
  };
}

function evaluateRhythmScoreAtProgress(presetId: StoryPacingRhythmPresetId, u: number): number {
  const t = Math.max(0, Math.min(1, u));
  if (presetId === "early-hook") {
    if (t <= 0.28) return clampScore(88 - t * 42);
    if (t <= 0.68) return clampScore(52 + (t - 0.28) * 35);
    return clampScore(66 + ((t - 0.68) / 0.32) * 24);
  }
  if (presetId === "escalating") {
    return clampScore(28 + 66 * Math.pow(t, 0.92));
  }
  if (presetId === "cliffhanger") {
    if (t < 0.72) return clampScore(34 + (t / 0.72) * 32);
    return clampScore(66 + ((t - 0.72) / 0.28) * 30);
  }
  // classic-arc: 도입(34) -> 전개(58) -> 절정(90 at 0.76) -> 여운(46)
  if (t <= 0.76) {
    const phase = t / 0.76;
    return clampScore(32 + 58 * Math.sin(phase * Math.PI * 0.5));
  }
  const cool = (t - 0.76) / 0.24;
  return clampScore(90 - 44 * cool);
}

function deriveStagingFromTension(
  cut: PlotrCutCard,
  score: number,
): Pick<PlotrCutCard, "tensionScore" | "framingPreset" | "cameraShot" | "effectLine" | "durationSec"> {
  const clamped = clampScore(score);
  const framingPreset: PlotrCameraFramingId =
    clamped >= 82
      ? "closeup"
      : clamped <= 38
        ? "full"
        : cut.framingPreset ?? "bust";
  const effectLine: PlotrEffectLineKind =
    clamped >= 86
      ? cut.effectLine === "none"
        ? "focus"
        : cut.effectLine
      : clamped <= 45
        ? "none"
        : cut.effectLine;
  const durationSec = clamped >= 82 ? 2.5 : clamped <= 40 ? 4.5 : 3.5;
  return {
    tensionScore: clamped,
    framingPreset,
    cameraShot: PLOTR_CAMERA_FRAMING_PRESETS[framingPreset].cameraShotKo,
    effectLine,
    durationSec,
  };
}

/**
 * 선택한 서사 페이싱 리듬 프리셋에 맞춰 모든 컷의 텐션 점수·구도·호흡 길이를 동기 조율한다.
 */
export function applyPacingRhythmPreset(
  doc: PlotrDocumentState,
  presetId: StoryPacingRhythmPresetId,
): PlotrDocumentState {
  if (doc.cuts.length === 0) return doc;
  const denom = Math.max(1, doc.cuts.length - 1);
  const nextCuts = doc.cuts.map((cut, idx) => {
    const u = doc.cuts.length === 1 ? 0.75 : idx / denom;
    const score = evaluateRhythmScoreAtProgress(presetId, u);
    return { ...cut, ...deriveStagingFromTension(cut, score) };
  });
  return { ...doc, cuts: nextCuts };
}

/**
 * 개별 컷의 텐션 노드를 직접 조정하고 카메라 프레이밍·효과선 밀도를 함께 정돈한다.
 */
export function updateCutTensionScoreWithStaging(
  doc: PlotrDocumentState,
  cutId: string,
  nextScore: number,
): PlotrDocumentState {
  const clamped = clampScore(nextScore);
  return {
    ...doc,
    cuts: doc.cuts.map((cut) =>
      cut.id === cutId ? { ...cut, ...deriveStagingFromTension(cut, clamped) } : cut,
    ),
  };
}

export interface ColorScriptCutSwatch {
  readonly cutId: string;
  readonly cutIndex: number;
  readonly sceneTitle: string;
  readonly moodId: PlotrLightingMoodId;
  readonly moodLabelKo: string;
  readonly skyTopOklch: string;
  readonly accentOklch: string;
  readonly rimLightOklch: string;
  readonly isMonotonySpan: boolean;
}

export interface EpisodeColorScriptReport {
  readonly swatches: readonly ColorScriptCutSwatch[];
  readonly distinctMoodCount: number;
  readonly monotonyWarningCount: number;
  readonly summaryKo: string;
}

/**
 * 회차 전체 컷의 조명 컬러 스크립트(Color Script) 스워치 흐름과 단조로운 연속 조명 구간을 진단한다.
 */
export function analyzeEpisodeColorScript(doc: PlotrDocumentState): EpisodeColorScriptReport {
  if (doc.cuts.length === 0) {
    return {
      swatches: [],
      distinctMoodCount: 0,
      monotonyWarningCount: 0,
      summaryKo: "컷을 만들면 회차 전체 조명 컬러 스크립트가 표시돼요.",
    };
  }

  const moods: PlotrLightingMoodId[] = doc.cuts.map((cut) =>
    inferCutLightingMood(cut, doc.helper.worldSettingNote, doc.helper.mood),
  );
  const monotonyFlags = new Uint8Array(doc.cuts.length);
  let monotonyWarningCount = 0;

  let runStart = 0;
  for (let i = 1; i <= moods.length; i += 1) {
    const same = i < moods.length && moods[i] === moods[runStart];
    if (!same) {
      const runLen = i - runStart;
      let minT = 100;
      let maxT = 0;
      for (let k = runStart; k < i; k += 1) {
        const sc = doc.cuts[k]?.tensionScore ?? 50;
        if (sc < minT) minT = sc;
        if (sc > maxT) maxT = sc;
      }
      if (runLen >= 4 || (runLen >= 3 && maxT - minT >= 20)) {
        monotonyWarningCount += 1;
        for (let k = runStart; k < i; k += 1) monotonyFlags[k] = 1;
      }
      runStart = i;
    }
  }

  const distinctMoods = new Set(moods);
  const swatches: ColorScriptCutSwatch[] = doc.cuts.map((cut, idx) => {
    const moodId = moods[idx] ?? "sunny";
    const preset = PLOTR_LIGHTING_MOOD_PRESETS[moodId];
    return {
      cutId: cut.id,
      cutIndex: idx,
      sceneTitle: cut.sceneTitle,
      moodId,
      moodLabelKo: preset.labelKo,
      skyTopOklch: preset.skyTopOklch,
      accentOklch: preset.accentOklch,
      rimLightOklch: preset.rimLightOklch,
      isMonotonySpan: (monotonyFlags[idx] ?? 0) === 1,
    };
  });

  const summaryKo =
    monotonyWarningCount > 0
      ? `연속 동일 조명 단조 구간 ${monotonyWarningCount}곳이 감지됐어요. 감정 곡선에 맞춰 조명 변화를 주면 몰입감이 살아나요.`
      : `총 ${distinctMoods.size}가지 조명 톤이 회차 감정 흐름에 맞춰 조화롭게 배분되어 있어요.`;

  return {
    swatches,
    distinctMoodCount: distinctMoods.size,
    monotonyWarningCount,
    summaryKo,
  };
}

/**
 * 텐션 흐름·회상 여부·서사 위치에 맞춰 단조로움 없는 회차 컬러 스크립트 조명 아크를 자동 배분한다.
 */
export function applyColorScriptMoodArc(doc: PlotrDocumentState): PlotrDocumentState {
  if (doc.cuts.length === 0) return doc;
  const moodCycle: readonly PlotrLightingMoodId[] = ["sunny", "sunset", "rain", "neon-night"];
  let prevMood: PlotrLightingMoodId | null = null;
  let sameRun = 0;

  const nextCuts = doc.cuts.map((cut, idx) => {
    const progress = doc.cuts.length > 1 ? idx / (doc.cuts.length - 1) : 0.5;
    let target: PlotrLightingMoodId;
    if (cut.isFlashback) {
      target = "rain";
    } else if (cut.tensionScore >= 82) {
      target = "neon-night";
    } else if (cut.tensionScore >= 64 || (progress >= 0.45 && progress <= 0.78)) {
      target = "sunset";
    } else if (cut.tensionScore >= 50 && idx % 2 === 1) {
      target = "rain";
    } else {
      target = "sunny";
    }

    if (prevMood === target) {
      sameRun += 1;
      if (sameRun >= 2) {
        const altIdx = (moodCycle.indexOf(target) + 1) % moodCycle.length;
        target = moodCycle[altIdx] ?? "sunset";
        sameRun = 0;
      }
    } else {
      sameRun = 0;
    }
    prevMood = target;

    return {
      ...cut,
      lightingMood: target,
    };
  });

  return { ...doc, cuts: nextCuts };
}
