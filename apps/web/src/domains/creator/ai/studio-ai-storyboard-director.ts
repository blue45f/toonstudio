/**
 * studio-ai-storyboard-director.ts
 *
 * 지문(대본·연출 지시) + 간단한 스케치(구도 프리셋·바운딩 박스·초점·동세선) + 작가 그림체 모델(LoRA·화풍 특성)을
 * 결합해 의도한 웹툰 스토리보드와 작화 프롬프트를 생성하는 디렉터 엔진.
 *
 * 핵심 설계 원칙:
 * 1. 대본만 받으면(`direct(scriptText)`) 컷의 감정·샷·앵글·높이를 `script-cut-acting`의 낱말 규칙으로 정한다.
 *    같은 대본은 늘 같은 결과라 텐션 맵(`webtoon-tension-map`)과 에피소드 프로덕션 디렉터가 그대로 이어 쓴다.
 * 2. 지문에 명시적 연출 지시어(`[클로즈업]`, `[버즈아이]`, `[더치앵글]` 등)나 나레이션(`(독백)`), 또는
 *    간단한 스케치 입력(`StoryboardRoughSketchInput`)이 주어지면 작가의 의도를 최우선으로 반영한다.
 * 3. 작가 그림체 모델(`StoryboardArtistStyleBinding` / `StudioLoraTrainingJob`)이 연결되면 트리거 워드와
 *    선화·채색·색감 특성 토큰을 각 컷의 작화 프롬프트에 일관되게 주입한다.
 * 4. 전문 웹툰 작가뿐 아니라 미래 웹툰 작가 지망생도 연출 원리를 이해할 수 있도록 컷별 코칭 팁과
 *    글로벌 K-웹툰 세로 스크롤·번역 말풍선 여유율 지표를 함께 산출한다.
 */

import { CUT_CAMERA_ANGLE_LABELS, CUT_EMOTION_LABELS, CUT_SHOT_SCALE_LABELS } from "../assistant/webtoon-cut-vocabulary";
import {
  planStudioStoryboard,
  studioCutGapPx,
  type StudioStoryboardPlan,
  type StudioStoryBeat,
  type StudioStoryBeatKind,
} from "../planning/storyboard-planner";
import { readCutActing, type CutActing } from "./assist/script-cut-acting";
import { readShotDirection } from "./assist/script-cut-directions";
import { readScriptCuts, readScriptNotes, stripNoteMark } from "./assist/script-cut-lines";
import { readScriptCut } from "./assist/script-cut-notation";
import {
  describeStudioArtistStyleTraits,
  type StudioArtistLineWeight,
  type StudioArtistPaletteMood,
  type StudioArtistShadingMode,
  type StudioLoraTrainingJob,
} from "./studio-lora-training";

export type StoryboardShotScale =
  | "extreme-close-up"
  | "close-up"
  | "medium-shot"
  | "full-shot"
  | "long-shot"
  | "birds-eye"
  | "worms-eye";

export type StoryboardCameraAngle = "eye-level" | "low-angle" | "high-angle" | "dutch-tilt";

export type CharacterEmotionalTone =
  | "determination"
  | "shock"
  | "joy"
  | "rage"
  | "sorrow"
  | "calm";

/** 간단한 스케치 구도 프리셋 — 지망생·전문 작가가 러프 스케치 의도를 빠르게 지정할 때 쓴다. */
export type StoryboardRoughSketchPresetId =
  | "center-focus"
  | "diagonal-action"
  | "low-horizon-hero"
  | "high-angle-isolation"
  | "two-shot-dialogue"
  | "split-reaction";

export interface StoryboardRoughSketchPresetMeta {
  readonly id: StoryboardRoughSketchPresetId;
  readonly label: string;
  readonly summary: string;
  readonly shotScale: StoryboardShotScale;
  readonly cameraAngle: StoryboardCameraAngle;
  readonly compositionGuide: string;
}

export const STORYBOARD_ROUGH_SKETCH_PRESETS: readonly StoryboardRoughSketchPresetMeta[] =
  Object.freeze([
    {
      id: "center-focus",
      label: "중앙 시선 집중",
      summary: "인물 얼굴·눈빛을 캔버스 중앙 상단에 배치해 감정 몰입을 유도",
      shotScale: "close-up",
      cameraAngle: "eye-level",
      compositionGuide: "center-weighted emotional focal subject with upper speech safe zone",
    },
    {
      id: "diagonal-action",
      label: "대각선 액션 동세",
      summary: "좌하단→우상단 대각선 운동선으로 타격감과 속도감을 끌어올림",
      shotScale: "full-shot",
      cameraAngle: "dutch-tilt",
      compositionGuide: "dynamic diagonal action line with motion blur and foreground impact",
    },
    {
      id: "low-horizon-hero",
      label: "로우앵글 히어로 구도",
      summary: "지평선을 낮추고 인물을 올려다보아 위압감·결의를 강조",
      shotScale: "worms-eye",
      cameraAngle: "low-angle",
      compositionGuide: "low-horizon heroic silhouette looking up with dramatic vertical headroom",
    },
    {
      id: "high-angle-isolation",
      label: "하이앵글 고립·배경",
      summary: "위에서 내려다보는 부감 구도로 공간감과 인물의 고독·위기를 부각",
      shotScale: "birds-eye",
      cameraAngle: "high-angle",
      compositionGuide: "overhead environmental staging emphasizing spatial scale and isolation",
    },
    {
      id: "two-shot-dialogue",
      label: "2인 대치·대화 역샷",
      summary: "좌우 시선 교차와 중앙 말풍선 통로를 확보한 대화 구도",
      shotScale: "medium-shot",
      cameraAngle: "eye-level",
      compositionGuide: "balanced two-character over-the-shoulder staging with center bubble corridor",
    },
    {
      id: "split-reaction",
      label: "익스트림 리액션 컷",
      summary: "동공·손끝·입술 등 결정적 디테일만 좁게 잘라 서스펜스를 압축",
      shotScale: "extreme-close-up",
      cameraAngle: "eye-level",
      compositionGuide: "tight macro crop on eyes or hands with high-contrast rim light",
    },
  ]);

/** 간단한 스케치 안의 영역 박스(정규화 0..1 또는 캔버스 좌표). */
export interface StoryboardRoughSketchStrokeBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly role?: "subject" | "prop" | "background" | "speech-zone" | "motion-line";
  readonly label?: string;
}

/** 지문과 함께(또는 단독으로) 전달하는 간단한 스케치 입력. */
export interface StoryboardRoughSketchInput {
  readonly presetId?: StoryboardRoughSketchPresetId;
  /** 주요 피사체 초점 위치 (0..1 정규화 좌표). */
  readonly focalPoint?: { readonly x: number; readonly y: number };
  readonly focalX?: number;
  readonly focalY?: number;
  readonly horizonRatio?: number;
  readonly subjectScale?: number;
  readonly motionVector?: "none" | "diagonal-slash" | "upward-rise" | "downward-drop" | "inward-zoom";
  readonly speechZoneHint?: "top" | "bottom" | "split";
  /** 주요 동세선 각도 (0~90도, 25도 이상이면 역동적 대각 구도로 해석). */
  readonly dominantDiagonalDeg?: number;
  /** 스케치 선 밀도 (0..1). */
  readonly strokeDensity?: number;
  /** 스케치에서 감지된 피사체·말풍선·동세선 영역 목록. */
  readonly boxes?: readonly StoryboardRoughSketchStrokeBox[];
  /** 작가가 스케치 옆에 짧게 적은 연출 메모. */
  readonly sketchNote?: string;
}

/** 작가 그림체 모델(학습된 style LoRA 또는 작가 화풍 프로필) 연결 정보. */
export interface StoryboardArtistStyleBinding {
  readonly modelId?: string;
  readonly artistLabel: string;
  readonly triggerWord: string;
  readonly loraFileUrl?: string | null;
  readonly lineWeight?: StudioArtistLineWeight;
  readonly shadingMode?: StudioArtistShadingMode;
  readonly paletteMood?: StudioArtistPaletteMood;
}

export interface StoryboardDirectingOptions {
  /** 컷 순서에 대응하는 간단한 스케치 배열. */
  readonly sketches?: readonly (StoryboardRoughSketchInput | null | undefined)[];
  /** 스케치를 따로 정하지 않았고 대본에 샷이나 앵글도 적지 않은 컷에 함께 쓸 구도. */
  readonly defaultSketch?: StoryboardRoughSketchInput | null;
  /** 작가 그림체 모델 바인딩. */
  readonly artistStyle?: StoryboardArtistStyleBinding | null;
  /** 사용자 숙련도 모드 — 지망생(`aspiring`)이면 더 구체적인 카메라·호흡 원리 코칭을 제공한다. */
  readonly creatorLevel?: "pro" | "aspiring";
  /** 글로벌 K-웹툰 연재 타깃 언어 — 다국어 번역 시 말풍선 확장 여유율을 보정한다. */
  readonly targetLocale?: "ko" | "en" | "ja" | "es";
}

export interface AnalyzedRoughSketchIntent {
  readonly shotScale: StoryboardShotScale;
  readonly cameraAngle: StoryboardCameraAngle;
  readonly compositionGuide: string;
  readonly reserveSpeechRatioBoost: number;
  readonly panelHeightMultiplier: number;
  readonly summaryHint: string;
}

export interface StoryboardCutPlan {
  readonly cutNumber: number;
  readonly summary: string;
  readonly dialogue?: string;
  readonly narration?: string;
  readonly speaker?: string;
  /** 같은 컷에서 이어 말한 다른 인물의 대사. */
  readonly replies?: readonly { readonly speaker: string; readonly dialogue: string }[];
  /** 그림으로 그릴 글. 대사, 나레이션, 효과음은 들어가지 않는다. */
  readonly stageDirection?: string;
  readonly shotScale: StoryboardShotScale;
  readonly cameraAngle: StoryboardCameraAngle;
  readonly emotion: CharacterEmotionalTone;
  readonly beatKind?: StudioStoryBeatKind;
  readonly suggestedSfx?: string;
  /** 장면만 적은 배경 설명. 샷과 앵글은 넣지 않아 회차 제작처럼 따로 적는 곳에서 겹치지 않는다. */
  readonly backgroundPrompt: string;
  /** 그림 모델에 그대로 보내는 글. 카드에 보이는 샷·앵글·감정과 고른 화풍까지 들어 있다. */
  readonly imagePrompt: string;
  readonly artistLoraFileUrl?: string | null;
  readonly compositionGuide?: string;
  readonly sketchIntentApplied?: boolean;
  readonly reserveDialogueAreaRatio?: number;
  readonly scrollGapAfterPx: number;
  readonly creatorCoachingTip?: string;
  readonly panelHeightRatio: number;
}

export interface StoryboardCutLine {
  readonly kind: "dialogue" | "narration";
  readonly text: string;
  /** 누가 하는 말인지 헷갈릴 때만 있다. 한 컷에서 둘 이상이 말하거나, 나레이션이 인물의 속마음일 때다. */
  readonly speaker?: string;
}

/** 컷에 들어갈 대사와 나레이션을 순서대로. */
export function readCutLines(cut: StoryboardCutPlan): readonly StoryboardCutLine[] {
  const { speaker, dialogue, replies, narration } = cut;
  return [
    ...(dialogue ? [{ kind: "dialogue" as const, text: dialogue, speaker: replies && speaker }] : []),
    ...(replies ?? []).map((reply) => ({ kind: "dialogue" as const, text: reply.dialogue, speaker: reply.speaker })),
    ...(narration ? [{ kind: "narration" as const, text: narration, speaker: dialogue ? undefined : speaker }] : []),
  ];
}

/** 컷에서 말하거나 생각하는 인물. */
export function readCutSpeakers(cut: StoryboardCutPlan): readonly string[] {
  return [cut.speaker, ...(cut.replies ?? []).map((reply) => reply.speaker)].filter((name): name is string => Boolean(name?.trim()));
}

export interface StoryboardDirectingResult {
  readonly rawText: string;
  readonly cuts: readonly StoryboardCutPlan[];
  /** 대본에 적은 작업 메모. 컷으로 세지 않는다. */
  readonly notes: readonly string[];
  readonly totalCuts: number;
  /** 대사와 나레이션의 글자 수. 읽는 데 걸릴 시간은 잴 수 없어 적지 않는다. */
  readonly dialogueCharCount: number;
  readonly appliedArtistStyle?: StoryboardArtistStyleBinding | null;
  readonly sketchMatchedCutCount?: number;
}

/** 높이 비율이 1인 컷을 800px 폭 원고에 그릴 때의 높이. 텐션 맵이 대본을 읽을 때 쓰는 값과 같다. */
const REFERENCE_CUT_HEIGHT_PX = 700;

/** 학습이 완료된 `StudioLoraTrainingJob`을 스토리보드 작가 그림체 바인딩으로 변환한다. */
export function bindLoraJobAsArtistStyle(
  job: Pick<
    StudioLoraTrainingJob,
    "id" | "characterLabel" | "triggerWord" | "loraFileUrl" | "styleTraits"
  >,
): StoryboardArtistStyleBinding {
  return Object.freeze({
    modelId: job.id,
    artistLabel: job.characterLabel,
    triggerWord: job.triggerWord,
    loraFileUrl: job.loraFileUrl,
    lineWeight: job.styleTraits?.lineWeight ?? "balanced",
    shadingMode: job.styleTraits?.shadingMode ?? "cel",
    paletteMood: job.styleTraits?.paletteMood ?? "vibrant",
  });
}

/** 간단한 스케치 입력에서 샷 스케일·카메라 앵글·구도 가이드를 결정적으로 추론한다. */
export function analyzeRoughSketchIntent(
  sketch: StoryboardRoughSketchInput,
): AnalyzedRoughSketchIntent {
  const preset = sketch.presetId
    ? STORYBOARD_ROUGH_SKETCH_PRESETS.find((item) => item.id === sketch.presetId) ?? null
    : null;

  let shotScale: StoryboardShotScale = preset?.shotScale ?? "medium-shot";
  let cameraAngle: StoryboardCameraAngle = preset?.cameraAngle ?? "eye-level";
  const guides: string[] = preset ? [preset.compositionGuide] : [];
  let reserveSpeechRatioBoost = 0;
  let panelHeightMultiplier = 1.0;

  const boxes = sketch.boxes ?? [];
  const subjectBoxes = boxes.filter((box) => !box.role || box.role === "subject");
  const speechBoxes = boxes.filter((box) => box.role === "speech-zone");
  const motionBoxes = boxes.filter((box) => box.role === "motion-line");

  if (!preset && subjectBoxes.length > 0) {
    const primary = subjectBoxes[0]!;
    const area = Math.max(0.01, Math.min(1, primary.width * primary.height));
    if (area >= 0.55) shotScale = "extreme-close-up";
    else if (area >= 0.32) shotScale = "close-up";
    else if (area >= 0.16) shotScale = "medium-shot";
    else if (area >= 0.07) shotScale = "full-shot";
    else shotScale = "long-shot";

    if (subjectBoxes.length >= 2) {
      guides.push("two-subject conversational balance");
    }
  }

  if (sketch.focalPoint) {
    const fy = Math.max(0, Math.min(1, sketch.focalPoint.y));
    const fx = Math.max(0, Math.min(1, sketch.focalPoint.x));
    if (!preset) {
      if (fy <= 0.3) cameraAngle = "low-angle";
      else if (fy >= 0.72) cameraAngle = "high-angle";
    }
    const horizontalZone = fx < 0.38 ? "left-third" : fx > 0.62 ? "right-third" : "center";
    const verticalZone = fy < 0.38 ? "upper-frame" : fy > 0.62 ? "lower-frame" : "mid-frame";
    guides.push(`focal anchor at ${horizontalZone} ${verticalZone}`);
  }

  const diagonal = sketch.dominantDiagonalDeg ?? (motionBoxes.length > 0 ? 35 : 0);
  if (diagonal >= 25) {
    cameraAngle = "dutch-tilt";
    panelHeightMultiplier = Math.max(panelHeightMultiplier, 1.25);
    guides.push(`dynamic diagonal flow (${Math.round(diagonal)}deg)`);
  }

  if (speechBoxes.length > 0) {
    reserveSpeechRatioBoost = Math.min(0.12, speechBoxes.length * 0.05);
    guides.push("dedicated upper speech bubble safe zone from sketch");
  }

  if (typeof sketch.strokeDensity === "number" && sketch.strokeDensity >= 0.7) {
    guides.push("high-density detailed background staging");
  }

  const note = sketch.sketchNote?.trim() ?? "";
  if (note) {
    guides.push(`sketch note: ${note.slice(0, 60)}`);
  }

  return Object.freeze({
    shotScale,
    cameraAngle,
    compositionGuide:
      guides.length > 0 ? guides.join(", ") : "sketch-guided single focal subject staging",
    reserveSpeechRatioBoost,
    panelHeightMultiplier,
    summaryHint: note || preset?.summary || "스케치 구도 기반 연출 컷",
  });
}

function inferBeatKind(
  cutNum: number,
  isLast: boolean,
  acting: CutActing,
  shotScale: StoryboardShotScale,
  hasDialogue: boolean,
): StudioStoryBeatKind {
  if (acting.isShift) return "transition";
  if (acting.isAction) return "action";
  if (isLast) return "reveal";
  if (acting.emotion === "shock" || acting.emotion === "rage" || shotScale === "extreme-close-up") return "reaction";
  if (hasDialogue) return "dialogue";
  if (cutNum === 1) return "setup";
  return "dialogue";
}

function buildCoachingTip(params: {
  readonly isLast: boolean;
  readonly shotScale: StoryboardShotScale;
  readonly cameraAngle: StoryboardCameraAngle;
  readonly acting: CutActing;
  readonly creatorLevel: "pro" | "aspiring";
}): string {
  const { isLast, shotScale, cameraAngle, acting, creatorLevel } = params;
  const shot = CUT_SHOT_SCALE_LABELS[shotScale].ko;
  const angle = CUT_CAMERA_ANGLE_LABELS[cameraAngle].ko;
  if (acting.isAction) {
    return `${shot} · ${angle} 구도로 움직임을 크게 보여 주고, 이어지는 동작 컷은 가까이 붙여 속도를 살리세요.`;
  }
  if (acting.emotion === "shock") {
    return "눈과 표정이 먼저 보이게 배경을 덜어 내고, 말풍선은 컷 위쪽 가장자리에 놓으세요.";
  }
  if (isLast) {
    return `마지막 컷이에요. ${angle} 구도의 세로로 긴 컷으로 여운을 남기세요.`;
  }
  if (acting.isEstablishing && shotScale === "long-shot") {
    return "장소를 먼저 보여 주는 컷이에요. 인물은 작게 두고, 어디인지 알 수 있는 배경을 넓게 그리세요.";
  }
  if (creatorLevel === "aspiring") {
    return `입문 팁: ${shot}에서는 인물 머리 위에 말풍선 자리를 비워 두세요. 그러면 그림과 대사가 겹치지 않아요.`;
  }
  return `${shot} · ${angle} 구도예요. 인물의 시선이 다음 컷 쪽으로 흐르게 이어 보세요.`;
}

/** 위나 아래에서 보는 샷은 앵글도 이미 정해져 있다. '버즈아이 · 아이레벨'은 앞뒤가 맞지 않는다. */
const ANGLE_OF_VIEW: Partial<Record<StoryboardShotScale, StoryboardCameraAngle>> = { "birds-eye": "high-angle", "worms-eye": "low-angle" };

/** 그림 프롬프트에 넣는 장면 글의 길이. 무료 이미지 모델의 2,000자 한도 안에 화풍 설명까지 들어간다. */
const STAGING_MAX_CHARS = 400;

/** 샷·앵글·감정을 그림 모델이 읽는 영어로 적는다. 평온한 컷에는 감정을 적지 않는다. */
function describeFraming(shotScale: StoryboardShotScale, cameraAngle: StoryboardCameraAngle, emotion: CharacterEmotionalTone): string {
  const [shot, angle, mood] = [CUT_SHOT_SCALE_LABELS[shotScale], CUT_CAMERA_ANGLE_LABELS[cameraAngle], CUT_EMOTION_LABELS[emotion]]
    .map(({ en }) => en.toLowerCase());
  return [`${shot}${ANGLE_OF_VIEW[shotScale] ? " view" : ""}`, angle, ...(emotion === "calm" ? [] : [`mood of ${mood}`])].join(", ");
}

function buildCutImagePrompt(
  framing: string,
  baseBackgroundPrompt: string,
  artistStyle: StoryboardArtistStyleBinding | null | undefined,
  compositionGuide: string,
): string {
  if (!artistStyle) return [framing, baseBackgroundPrompt, compositionGuide].join(", ");
  const trigger = artistStyle.triggerWord.trim();
  const traitTokens = describeStudioArtistStyleTraits({
    lineWeight: artistStyle.lineWeight ?? "balanced",
    shadingMode: artistStyle.shadingMode ?? "cel",
    paletteMood: artistStyle.paletteMood ?? "vibrant",
  });
  return [
    trigger,
    `artist style (${artistStyle.artistLabel})`,
    traitTokens,
    framing,
    compositionGuide,
    baseBackgroundPrompt,
  ]
    .filter(Boolean)
    .join(", ");
}

export class StudioAiStoryboardDirector {
  public direct(
    scriptText: string,
    options: StoryboardDirectingOptions = {},
  ): StoryboardDirectingResult {
    const lines = readScriptCuts(scriptText);
    const notes = readScriptNotes(scriptText);

    if (lines.length === 0) {
      if (options.defaultSketch) {
        return { ...this.directFromSketchOnly(options.defaultSketch, options), notes };
      }
      return {
        rawText: scriptText,
        cuts: [],
        notes,
        totalCuts: 0,
        dialogueCharCount: 0,
        appliedArtistStyle: options.artistStyle ?? null,
        sketchMatchedCutCount: 0,
      };
    }

    let sketchMatchedCutCount = 0;
    const analyzed = lines.map((line, index) => {
      const { shotScale, cameraAngle } = readShotDirection(line);
      const cutSketch = options.sketches?.[index] ?? (shotScale || cameraAngle ? null : options.defaultSketch) ?? null;
      if (cutSketch) sketchMatchedCutCount += 1;
      return this.analyzeLineDirectives(line, index + 1, lines.length, cutSketch, options);
    });
    // 시간이나 장소는 '다음 날' 같은 말이 적힌 컷에서 이미 바뀌어 있으므로, 넓은 여백은 그 앞에 둔다.
    const cuts = analyzed.map((cut, index): StoryboardCutPlan => ({
      ...cut,
      scrollGapAfterPx: studioCutGapPx(cut.beatKind, analyzed[index + 1]?.beatKind === "transition"),
    }));

    return {
      rawText: scriptText,
      cuts,
      notes,
      totalCuts: cuts.length,
      dialogueCharCount: cuts.flatMap(readCutLines).reduce((sum, { text }) => sum + text.length, 0),
      appliedArtistStyle: options.artistStyle ?? null,
      sketchMatchedCutCount,
    };
  }

  /** 지문 없이 간단한 스케치만 주어졌을 때 스케치 구도와 메모에서 스토리보드를 생성한다. */
  public directFromSketchOnly(
    sketch: StoryboardRoughSketchInput,
    options: StoryboardDirectingOptions = {},
  ): StoryboardDirectingResult {
    const analyzed = analyzeRoughSketchIntent(sketch);
    // 스케치 메모가 메모 표시로 시작해도 컷 한 줄이 되어야 한다. 그러지 않으면 direct와 서로 끝없이 부른다.
    const syntheticLine = stripNoteMark(sketch.sketchNote ?? "") || analyzed.summaryHint;
    return this.direct(syntheticLine, {
      ...options,
      defaultSketch: sketch,
    });
  }

  /** 디렉팅 결과를 `planStudioStoryboard` 및 작화 인계(F-3)와 호환되는 `StudioStoryBeat[]`로 변환한다. */
  public toStudioStoryBeats(
    result: StoryboardDirectingResult,
    options: { readonly episodeId?: string | null; readonly sceneId?: string } = {},
  ): readonly StudioStoryBeat[] {
    const sceneId = options.sceneId?.trim() || "directed-scene-1";
    const episodeId = options.episodeId?.trim() || null;
    return Object.freeze(
      result.cuts.map((cut, index): StudioStoryBeat => {
        const lines = readCutLines(cut);
        const spoken = lines.filter(({ kind }) => kind === "dialogue");
        const speakers = readCutSpeakers(cut);
        return Object.freeze({
          id: `directed-beat-${cut.cutNumber}`,
          sceneId,
          order: index,
          kind: cut.beatKind ?? "dialogue",
          summary: cut.stageDirection || cut.summary,
          dialogue: (spoken.length > 0 ? spoken : lines).map(({ text }) => text).join(" "),
          characterIds: Object.freeze(speakers.length > 0 ? speakers : ["protagonist"]),
          locationId: null,
          ...(episodeId ? { episodeId } : {}),
        });
      }),
    );
  }

  /** 디렉팅 결과에서 즉시 `StudioStoryboardPlan`을 생성한다. 컷 높이는 콘티가 정한 값을 쓴다. */
  public toStudioStoryboardPlan(
    result: StoryboardDirectingResult,
    options: { readonly episodeId?: string | null; readonly sceneId?: string } = {},
  ): StudioStoryboardPlan {
    const plan = planStudioStoryboard(this.toStudioStoryBeats(result, options));
    const shots = plan.shots.map((shot, index) =>
      Object.freeze({ ...shot, estimatedHeightPx: Math.round(result.cuts[index]!.panelHeightRatio * REFERENCE_CUT_HEIGHT_PX) }));
    return Object.freeze({
      ...plan,
      shots: Object.freeze(shots),
      estimatedCanvasHeightPx: shots.reduce((sum, shot) => sum + shot.estimatedHeightPx + shot.scrollGapAfterPx, 0),
    });
  }

  private analyzeLineDirectives(
    line: string,
    cutNum: number,
    totalCuts: number,
    sketch: StoryboardRoughSketchInput | null,
    options: StoryboardDirectingOptions,
  ): Omit<StoryboardCutPlan, "scrollGapAfterPx"> & { readonly beatKind: StudioStoryBeatKind } {
    const { speaker, dialogue, replies, narration, sound, scene } = readScriptCut(line);
    const isLast = cutNum === totalCuts && totalCuts > 1;
    const acting = readCutActing(line, cutNum === 1);
    let { shotScale, cameraAngle } = acting;
    // 마지막 컷은 다음 화까지 여운이 남게 길게 잡는다.
    let heightRatio = acting.heightRatio ?? (isLast ? 1.8 : 1);

    // 지문 내 명시적 연출 지시어([버즈아이], [하이앵글] 등)가 있으면 우선 적용
    const directiveOverrides = readShotDirection(line);
    if (directiveOverrides.shotScale) {
      shotScale = directiveOverrides.shotScale;
      cameraAngle = ANGLE_OF_VIEW[shotScale] ?? cameraAngle;
    }
    if (directiveOverrides.cameraAngle) cameraAngle = directiveOverrides.cameraAngle;

    // 간단한 스케치(rough sketch)가 전달된 경우 스케치 구도 의도를 결합
    const sketchIntent = sketch ? analyzeRoughSketchIntent(sketch) : null;
    if (sketchIntent) {
      if (!directiveOverrides.shotScale) shotScale = sketchIntent.shotScale;
      if (!directiveOverrides.cameraAngle) cameraAngle = sketchIntent.cameraAngle;
      heightRatio = Number(
        Math.min(2.2, heightRatio * sketchIntent.panelHeightMultiplier).toFixed(2),
      );
    }

    // 작가가 적은 효과음이 있으면 낱말로 고른 효과음보다 먼저 쓴다.
    const suggestedSfx = sound ?? acting.sound;
    const beatKind = inferBeatKind(cutNum, isLast, acting, shotScale, Boolean(dialogue));
    const compositionGuide =
      sketchIntent?.compositionGuide ??
      (speaker ? "character-focused readable framing with upper bubble headroom"
        : acting.isEstablishing ? "wide view of the place with small figures" : "one clear focal point");

    const localeBoost =
      options.targetLocale && options.targetLocale !== "ko" ? 0.04 : 0;
    const textLength = [dialogue, narration, ...replies.map((reply) => reply.dialogue)]
      .reduce((sum, text) => sum + (text?.length ?? 0), 0);
    const reserveDialogueAreaRatio = Number(
      Math.min(
        0.42,
        0.12 +
          (textLength > 0 ? 0.04 + textLength / 240 : 0) +
          (sketchIntent?.reserveSpeechRatioBoost ?? 0) +
          localeBoost,
      ).toFixed(2),
    );

    const staging = [...(scene ?? "")].slice(0, STAGING_MAX_CHARS).join("").replace(/[\s.,]+$/u, "") || "character reaction and visual acting";
    const backgroundPrompt = `Webtoon panel staging for ${staging}, cinematic lighting, clean manhwa cel aesthetic, no speech bubbles, no readable text`;
    const imagePrompt = buildCutImagePrompt(
      describeFraming(shotScale, cameraAngle, acting.emotion),
      backgroundPrompt,
      options.artistStyle,
      compositionGuide,
    );
    const creatorCoachingTip = buildCoachingTip({
      isLast,
      shotScale,
      cameraAngle,
      acting,
      creatorLevel: options.creatorLevel ?? "aspiring",
    });

    return {
      cutNumber: cutNum,
      summary: line,
      dialogue,
      ...(narration ? { narration } : {}),
      ...(speaker ? { speaker } : {}),
      ...(replies.length > 0 ? { replies } : {}),
      ...(scene ? { stageDirection: scene } : {}),
      shotScale,
      cameraAngle,
      emotion: acting.emotion,
      beatKind,
      suggestedSfx,
      backgroundPrompt,
      imagePrompt,
      artistLoraFileUrl: options.artistStyle?.loraFileUrl ?? null,
      compositionGuide,
      sketchIntentApplied: Boolean(sketchIntent),
      reserveDialogueAreaRatio,
      creatorCoachingTip,
      panelHeightRatio: heightRatio,
    };
  }
}

