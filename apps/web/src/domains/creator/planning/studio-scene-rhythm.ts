/**
 * 씬 리듬 시각화 모델 — 장면별 길이·대사량·감정 강도를 실측 신호로 잰다.
 *
 * - 길이: 장면 텍스트 글자 수(공백 제외)와 컷 수.
 * - 대사량: 대사 줄 수와 전체 글자 중 대사 글자 비율.
 * - 감정 강도: studio-scene-tagging의 감정 신호 점수(키워드·느낌표·
 *   물음표·말줄임표)를 장면 길이로 나눈 밀도를, 가장 센 장면을 1로
 *   정규화한 상대값이다. 절대 등급이 아니므로 화면에도 상대값으로 적는다.
 * - 강조점은 강도가 가장 높은 장면, 늘어지는 구간은 강도가 낮은 장면이
 *   세 장면 이상 이어지는 구간이다. 둘 다 실측에서만 뽑는다.
 */
import type { ScriptEditAssistReport } from "./studio-script-edit-assist";
import type { StructureSceneCard } from "./studio-structure-scene-cards";
import { countEmotionSignals } from "./studio-scene-tagging";

export interface SceneRhythmInput {
  readonly key: string;
  readonly sceneNumber: number;
  readonly title: string;
  /** 장면 전체 텍스트(지문+대사). 길이·강도 측정에 쓴다. */
  readonly text: string;
  readonly cutCount: number | null;
  readonly dialogueCount: number;
  readonly dialogueChars: number;
}

export interface SceneRhythmPoint {
  readonly key: string;
  readonly sceneNumber: number;
  readonly title: string;
  readonly cutCount: number | null;
  /** 공백을 뺀 글자 수. */
  readonly charCount: number;
  readonly dialogueCount: number;
  /** 0~1. 글자가 없으면 0. */
  readonly dialogueRatio: number;
  /** 감정 신호 원점수(밀도 보정 전). */
  readonly intensityRaw: number;
  /** 0~1 상대 강도. 가장 센 장면이 1, 전부 0이면 전부 0. */
  readonly intensity: number;
  readonly isPeak: boolean;
}

export interface SceneRhythmSummary {
  readonly sceneCount: number;
  /** 컷 수를 아는 장면만 합산한다. 전부 모르면 null. */
  readonly totalCuts: number | null;
  readonly totalChars: number;
  readonly totalDialogues: number;
  /** 강도 최고 장면 번호. 강도가 전부 0이면 null. */
  readonly peakSceneNumber: number | null;
  readonly longestSceneNumber: number | null;
  readonly dialogueHeaviestSceneNumber: number | null;
  /** 강도 0.25 미만 장면이 3개 이상 이어지는 구간. */
  readonly flatStretches: readonly {
    readonly fromSceneNumber: number;
    readonly toSceneNumber: number;
    readonly length: number;
  }[];
  /** 상대 강도 평균 0~1. */
  readonly averageIntensity: number;
}

function compactLength(text: string): number {
  return text.replace(/\s/gu, "").length;
}

export function buildSceneRhythm(
  inputs: readonly SceneRhythmInput[],
): readonly SceneRhythmPoint[] {
  const measured = inputs.map((input) => {
    const charCount = compactLength(input.text);
    const raw = countEmotionSignals(input.text).score;
    // 긴 장면이 신호 총량만으로 이기지 않게 100자당 밀도로 바꾼다.
    const density = charCount === 0 ? 0 : (raw / charCount) * 100;
    return { input, charCount, raw, density };
  });
  const maxDensity = Math.max(0, ...measured.map((entry) => entry.density));
  return Object.freeze(
    measured.map(({ input, charCount, raw, density }) => {
      const intensity = maxDensity === 0 ? 0 : density / maxDensity;
      return Object.freeze({
        key: input.key,
        sceneNumber: input.sceneNumber,
        title: input.title,
        cutCount: input.cutCount,
        charCount,
        dialogueCount: input.dialogueCount,
        dialogueRatio:
          charCount === 0
            ? 0
            : Math.min(1, input.dialogueChars / charCount),
        intensityRaw: raw,
        intensity,
        isPeak: maxDensity > 0 && density === maxDensity,
      });
    }),
  );
}

export function summarizeSceneRhythm(
  points: readonly SceneRhythmPoint[],
): SceneRhythmSummary {
  const knownCuts = points.filter((point) => point.cutCount !== null);
  const peak = points.find((point) => point.isPeak) ?? null;
  const longest =
    points.length === 0
      ? null
      : points.reduce((best, point) =>
          point.charCount > best.charCount ? point : best,
        );
  const dialogueHeaviest =
    points.length === 0
      ? null
      : points.reduce((best, point) =>
          point.dialogueCount > best.dialogueCount ? point : best,
        );

  const flatStretches: {
    fromSceneNumber: number;
    toSceneNumber: number;
    length: number;
  }[] = [];
  let runStart: number | null = null;
  const closeRun = (endIndex: number) => {
    if (runStart === null) return;
    const length = endIndex - runStart;
    if (length >= 3) {
      flatStretches.push({
        fromSceneNumber: (points[runStart] as SceneRhythmPoint).sceneNumber,
        toSceneNumber: (points[endIndex - 1] as SceneRhythmPoint).sceneNumber,
        length,
      });
    }
    runStart = null;
  };
  points.forEach((point, index) => {
    if (point.intensity < 0.25) {
      if (runStart === null) runStart = index;
    } else {
      closeRun(index);
    }
  });
  closeRun(points.length);

  return Object.freeze({
    sceneCount: points.length,
    totalCuts:
      knownCuts.length === 0
        ? null
        : knownCuts.reduce((sum, point) => sum + (point.cutCount ?? 0), 0),
    totalChars: points.reduce((sum, point) => sum + point.charCount, 0),
    totalDialogues: points.reduce(
      (sum, point) => sum + point.dialogueCount,
      0,
    ),
    peakSceneNumber: peak?.sceneNumber ?? null,
    longestSceneNumber: longest?.sceneNumber ?? null,
    dialogueHeaviestSceneNumber: dialogueHeaviest?.sceneNumber ?? null,
    flatStretches: Object.freeze(
      flatStretches.map((stretch) => Object.freeze(stretch)),
    ),
    averageIntensity:
      points.length === 0
        ? 0
        : points.reduce((sum, point) => sum + point.intensity, 0) /
          points.length,
  });
}

/** 대본 보고서에서 장면별 리듬 입력을 만든다. */
export function rhythmFromScript(
  report: ScriptEditAssistReport,
): readonly SceneRhythmPoint[] {
  const byScene = new Map<
    number,
    {
      key: string;
      sceneNumber: number;
      title: string;
      texts: string[];
      cutCount: number;
      dialogueCount: number;
      dialogueChars: number;
    }
  >();
  for (const cut of report.cuts) {
    const entry = byScene.get(cut.sceneNumber) ?? {
      key: `script-scene-${cut.sceneNumber}`,
      sceneNumber: cut.sceneNumber,
      title: cut.sceneHeading?.trim() || `장면 ${cut.sceneNumber}`,
      texts: [],
      cutCount: 0,
      dialogueCount: 0,
      dialogueChars: 0,
    };
    if (cut.actionText.trim()) entry.texts.push(cut.actionText);
    for (const dialogue of cut.dialogues) {
      entry.texts.push(dialogue.text);
      entry.dialogueChars += compactLength(dialogue.text);
    }
    entry.dialogueCount += cut.dialogues.length;
    entry.cutCount += 1;
    byScene.set(cut.sceneNumber, entry);
  }
  return buildSceneRhythm(
    [...byScene.values()]
      .sort((a, b) => a.sceneNumber - b.sceneNumber)
      .map((entry) => ({ ...entry, text: entry.texts.join("\n") })),
  );
}

/**
 * 장면 카드에서 리듬 입력을 만든다. 카드에는 대사·컷 정보가 없으므로
 * 목표·갈등·전환 글자 수와 감정 신호만으로 잰다. 안내 문장은 뺀다.
 */
export function rhythmFromSceneCards(
  cards: readonly StructureSceneCard[],
): readonly SceneRhythmPoint[] {
  return buildSceneRhythm(
    cards.map((card) => ({
      key: card.id,
      sceneNumber: card.sceneNumber,
      title: card.title,
      text: [card.title, card.goal, card.conflict, card.turn]
        .filter((value) => value.trim().length > 0)
        .join("\n"),
      cutCount: null,
      dialogueCount: 0,
      dialogueChars: 0,
    })),
  );
}
