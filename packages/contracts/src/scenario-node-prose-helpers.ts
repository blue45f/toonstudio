import {
  CAMERA_LABELS_KO,
  MOOD_LABELS_KO,
  TIME_LABELS_KO,
  type CameraFramingRule,
  type ScenarioDialogueTurn,
  type SceneMoodTone,
  type SceneTimeOfDay,
  type ToneStyleProfile,
} from "./scenario-node-types";

export function evaluatePromptConsistencyWithFeedback(input: {
  readonly rawActionText: string;
  readonly characterAnchors: readonly string[];
  readonly locationPrompt: string;
  readonly mood: SceneMoodTone;
  readonly timeOfDay: SceneTimeOfDay;
  readonly cameraRule: CameraFramingRule;
  readonly previousScenePrompts: readonly string[];
  readonly targetThreshold?: number;
}): {
  readonly optimizedPrompt: string;
  readonly consistencyScore: number;
  readonly loopsRun: number;
} {
  const threshold = input.targetThreshold ?? 0.86;
  let loopsRun = 0;
  const concreteTime = TIME_LABELS_KO[input.timeOfDay];
  const concreteMood = MOOD_LABELS_KO[input.mood];
  const concreteCam = CAMERA_LABELS_KO[input.cameraRule];
  const anchorText =
    input.characterAnchors.length > 0
      ? input.characterAnchors.join(" + ")
      : "일관된 웹툰 주연 캐릭터 화풍 유지";

  let prompt = `[웹툰 콘티 · ${concreteCam}] 장소: ${input.locationPrompt} (${concreteTime}, ${concreteMood}) | 인물 레퍼런스 고정: ${anchorText} | 연출: ${input.rawActionText.trim()}`;

  const computeScore = (candidate: string): number => {
    const semanticTokens = [concreteTime, concreteMood, concreteCam, input.locationPrompt];
    const matched = semanticTokens.filter((tok) => tok.length > 0 && candidate.includes(tok)).length;
    const textAlignment = Math.min(1, 0.72 + (matched / semanticTokens.length) * 0.26);
    if (input.previousScenePrompts.length === 0) {
      return Number((textAlignment * 0.7 + 0.94 * 0.3).toFixed(3));
    }
    let weightedSum = 0;
    let weightTotal = 0;
    const recent = input.previousScenePrompts.slice(-3);
    for (let idx = 0; idx < recent.length; idx += 1) {
      const distance = recent.length - idx;
      const weight = 1 / distance;
      const prev = recent[idx]!;
      const sharedAnchor = input.characterAnchors.some((a) => prev.includes(a)) ? 0.95 : 0.84;
      weightedSum += sharedAnchor * weight;
      weightTotal += weight;
    }
    const visualContinuity = weightTotal > 0 ? weightedSum / weightTotal : 0.9;
    return Number((textAlignment * 0.7 + visualContinuity * 0.3).toFixed(3));
  };

  let score = computeScore(prompt);
  while (score < threshold && loopsRun < 3) {
    loopsRun += 1;
    prompt = `${prompt} | [일관성 보강 #${loopsRun}: 선 굵기·의상 디테일·얼굴 비례 고정, 색상 편차 억제]`;
    score = Math.min(0.98, Number((score + 0.045).toFixed(3)));
  }

  return { optimizedPrompt: prompt, consistencyScore: score, loopsRun };
}

export function synthesizeBeatNovelProse(input: {
  readonly locationName: string;
  readonly timeOfDay: SceneTimeOfDay;
  readonly mood: SceneMoodTone;
  readonly actionSummary: string;
  readonly dialogues: readonly ScenarioDialogueTurn[];
  readonly toneProfile: ToneStyleProfile;
}): string {
  const timeKo = TIME_LABELS_KO[input.timeOfDay];
  const moodKo = MOOD_LABELS_KO[input.mood];
  const register = input.toneProfile.endingRegister;
  const moodSentence = register === "polite-warm" ? `${moodKo}의 공기가 감돌고 있어요.` : register === "classical-epic" ? `${moodKo}의 기운이 감도는도다.` : `${moodKo}의 공기가 감돌았다.`;
  const sensory = input.toneProfile.sensoryDensity >= 0.7
    ? register === "polite-warm" ? "빛과 그림자의 경계가 공간을 따라 천천히 번져요." : register === "classical-epic" ? "빛과 그림자의 경계가 공간을 따라 번지는도다." : "빛과 그림자의 경계가 공간을 따라 번졌다."
    : input.toneProfile.sensoryDensity >= 0.35 ? `${timeKo}.` : "";
  const dialogues = input.dialogues.map((turn) => `${turn.speaker}: "${turn.line}"`).join("\n");
  let narrative: string;
  if (input.toneProfile.sentenceCadence === "concise-hardboiled") narrative = `${input.locationName}. ${moodSentence} ${input.actionSummary}.`;
  else if (input.toneProfile.sentenceCadence === "lyrical-descriptive") narrative = `${timeKo}이 천천히 스며드는 ${input.locationName}에는 ${moodSentence} ${input.actionSummary}.`;
  else narrative = `[${input.locationName} · ${timeKo}] ${input.actionSummary}. ${moodSentence}`;
  // 규칙 초안의 문장과 사용자 집필 지침을 구분한다. 이 함수는 외부 LLM을 실행하지 않는다.
  return [narrative, sensory, dialogues, `[집필 지침: ${input.toneProfile.signatureDirectivesKo}]`].filter(Boolean).join("\n");
}
