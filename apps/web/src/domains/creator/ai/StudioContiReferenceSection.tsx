/**
 * 예시와 참고 자료. 말투별 예시 대사, 이야기 단계별 장면, 시작 안내, 컷 구도 미리보기, 이야기 틀, 포즈, 학습 그림 구성을 보여 준다.
 *
 * AI를 부르지 않는다. 미리 써 둔 글과 대본에서 규칙으로 고른 구도뿐이라, 점수나 절약 시간처럼 잰 적 없는 값을 붙이지 않는다.
 * 예시 글은 한국어로만 있어서 `lang="ko"`로 알린다.
 */
import {
  Camera,
  ChevronRight,
  Database,
  GitBranch,
  Layers,
  Map as MapIcon,
  MessageSquareQuote,
  Pencil,
  type LucideIcon,
} from "lucide-react";
import { useId, useMemo, useState, type ReactElement, type ReactNode } from "react";

import {
  CUT_CAMERA_ANGLE_LABELS,
  CUT_SHOT_SCALE_LABELS,
} from "../assistant/webtoon-cut-vocabulary";
import {
  recommendCharacterVoiceDialogueExchange,
  type CharacterVoiceArchetype,
} from "../lettering/studio-dialogue-suggest";
import {
  compileStorylinePackageToScript,
  PLOT_DEVELOPMENT_STAGES,
  recommendStorylineAndDialogues,
  type PlotDevelopmentStageId,
} from "../planning/studio-plot-development";
import { STUDIO_EASE, STUDIO_FOCUS_RING } from "../studio-panel-ui";

import { readScriptCuts, writeScriptCut } from "./assist/script-cut-lines";
import {
  analyzeArtistDatasetSamples,
  ARTIST_DATASET_COACHING_TIP_COPY,
  type ArtistTrainingSampleShotType,
} from "./studio-artist-style-dna";
import {
  buildFabulatorNarrativeChain,
  runWebtoonStoryboardMasterPipeline,
  type CharacterRelationshipDynamicId,
  type FabulatorNarrativeChainResult,
  type GenvasPosePresetId,
} from "./studio-webtoon-storyboard-pipeline";

import type { BubbleShapePreset } from "./studio-ai-emotion-bubble-matcher";
import type { StoryboardArtistStyleBinding } from "./studio-ai-storyboard-director";

import { useT } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

import "./studio-lora-style-i18n";

type Copy = readonly [ko: string, en: string];

interface Choice<Id extends string> {
  readonly id: Id;
  readonly label: Copy;
}

const VOICES: readonly (Choice<CharacterVoiceArchetype> & { readonly tip: Copy })[] = [
  {
    id: "cold-strategist",
    label: ["냉철한 지략가 (반말)", "Cool strategist (casual)"],
    tip: ["짧게 끊어 말하고, 바로 다음 컷에 상대의 놀란 표정을 두면 잘 어울려요.", "Keep the lines short, then cut to the other person’s surprised face."],
  },
  {
    id: "passionate-hero",
    label: ["열혈 주인공 (반말)", "Fiery hero (casual)"],
    tip: ["외치는 말풍선과 큰 효과음을 한 컷에 두면 잘 어울려요.", "Put a shouting bubble and a big sound effect in the same cut."],
  },
  {
    id: "warm-healer",
    label: ["다정한 조력자 (해요체)", "Kind helper (polite)"],
    tip: ["대사 사이를 넉넉히 비우고 표정을 가까이 보여 주면 잘 어울려요.", "Leave space between lines and show the face up close."],
  },
  {
    id: "cynical-rival",
    label: ["냉소적인 라이벌 (반말)", "Sardonic rival (casual)"],
    tip: ["두 사람을 한 컷에 두고 말풍선을 좌우로 엇갈려 놓으면 잘 어울려요.", "Frame both people together and stagger the bubbles left and right."],
  },
  {
    id: "noble-formal",
    label: ["로판·사극 귀족 (격식체)", "Noble (formal)"],
    tip: ["문장이 길어지기 쉬우니 말풍선을 둘로 나누면 읽기 편해요.", "Sentences run long, so split them across two bubbles."],
  },
];

const STAGE_LABELS_EN: Readonly<Record<PlotDevelopmentStageId, string>> = {
  opening: "Opening",
  inciting: "Inciting event",
  escalation: "Rising conflict",
  midpoint: "Midpoint discovery",
  complication: "Complication",
  crisis: "Crisis",
  climax: "Choice and showdown",
  hook: "Closing hook",
};
const STAGES: readonly Choice<PlotDevelopmentStageId>[] = PLOT_DEVELOPMENT_STAGES.map(({ id, label }) => ({ id, label: [label, STAGE_LABELS_EN[id]] }));

const RELATIONSHIPS: readonly Choice<CharacterRelationshipDynamicId>[] = [
  { id: "fated-rivals", label: ["숙명의 라이벌", "Fated rivals"] },
  { id: "contract-allies", label: ["비밀 계약 동맹", "Secret contract allies"] },
  { id: "mentor-disciple", label: ["스승과 제자", "Mentor and student"] },
  { id: "enemies-to-lovers", label: ["앙숙에서 연인으로", "Enemies to lovers"] },
];

const STORY_STEPS: Readonly<Record<FabulatorNarrativeChainResult["stages"][number]["stageCode"], Copy>> = {
  logline: ["한 줄 이야기", "Logline"],
  worldview: ["세계관 규칙", "World rules"],
  synopsis: ["줄거리", "Synopsis"],
  treatment: ["한 화의 흐름", "Episode outline"],
  "cut-script": ["컷 대본", "Cut script"],
};

const POSES: readonly (Choice<GenvasPosePresetId> & { readonly guide: Copy })[] = [
  {
    id: "pose-dynamic-slash",
    label: ["뛰어오르며 베기", "Leaping slash"],
    guide: ["앞으로 나온 손과 무기를 크게 그리고, 몸이 움직이는 방향을 대각선으로 잡아요.", "Draw the leading hand and weapon larger, and run the body along a diagonal."],
  },
  {
    id: "pose-over-shoulder-confront",
    label: ["어깨 너머로 마주 보기", "Over-the-shoulder face-off"],
    guide: ["가까운 사람의 어깨를 화면 아래 구석에 걸치고, 마주 선 사람의 눈에 초점을 맞춰요.", "Let the near person’s shoulder fill a lower corner and focus on the other person’s eyes."],
  },
  {
    id: "pose-lookback-closeup",
    label: ["뒤돌아보는 얼굴", "Looking back, close-up"],
    guide: ["어깨선을 먼저 그리고 고개만 돌려요. 뒤에서 오는 빛을 머리카락 가장자리에 넣으면 얼굴이 도드라져요.", "Draw the shoulder line first, then turn only the head. Light from behind along the hair makes the face stand out."],
  },
  {
    id: "pose-kneel-awakening",
    label: ["무릎 꿇고 일어서기 직전", "On one knee, about to rise"],
    guide: ["지평선을 살짝 기울이고, 주먹과 무릎에 힘이 실린 모습을 보여 줘요.", "Tilt the horizon a little and show the weight on the fist and knee."],
  },
  {
    id: "pose-aerial-landing",
    label: ["높은 곳에서 착지하기", "Landing from a height"],
    guide: ["떨어지는 길을 위아래로 길게 비워 두고, 발밑에 먼지와 집중선을 넣어요.", "Leave a long empty drop and add dust and focus lines at the feet."],
  },
];

const LAYERS: readonly { readonly name: Copy; readonly mode: Copy; readonly note: Copy }[] = [
  {
    name: ["선화", "Line art"],
    mode: ["표준", "Normal"],
    note: ["맨 위에 두고, 말풍선과 효과음이 들어갈 자리를 비워 둬요.", "Keep it on top and leave room for bubbles and sound effects."],
  },
  {
    name: ["명암", "Shading"],
    mode: ["곱하기", "Multiply"],
    note: ["그림자는 여기에 겹치고, 빛은 스크린 레이어를 따로 만들어 밝혀요.", "Stack shadows here and brighten light on a separate Screen layer."],
  },
  {
    name: ["밑색", "Flat colors"],
    mode: ["표준", "Normal"],
    note: ["피부, 머리, 옷을 나눠 칠하면 나중에 골라 고치기 쉬워요.", "Keep skin, hair and clothes apart so each is easy to select and fix later."],
  },
  {
    name: ["배경", "Background"],
    mode: ["표준", "Normal"],
    note: ["3D 배경이나 원근선을 먼저 놓고 인물 크기를 맞춰요.", "Place a 3D background or perspective lines first, then match the size of people to it."],
  },
];

const BUBBLE_SHAPES: Readonly<Record<BubbleShapePreset, Copy>> = {
  "shout-spiky": ["가시 외침", "Spiky shout"],
  "wobbly-distress": ["떨리는 테두리", "Wobbly outline"],
  "whisper-dashed": ["점선", "Dashed"],
  "cloud-thought": ["생각 구름", "Thought cloud"],
  "soft-blush": ["부드러운 테두리", "Soft outline"],
  "standard-oval": ["기본 타원", "Standard oval"],
};

const FIRST_STEPS: readonly Copy[] = [
  ["구도: 동그라미와 선만으로 인물 크기와 카메라 높이를 정해요.", "Composition: use only circles and lines to set how large people are and how high the camera sits."],
  ["흐름: 한 화를 시작, 전개, 위기, 마무리로 나누고, 마지막 컷 앞을 넉넉히 비워요.", "Flow: split the episode into opening, build-up, crisis and ending, and leave plenty of space before the last cut."],
  ["대사: 말풍선 하나에 짧은 문장 하나만 넣고, 외침과 속삭임은 말풍선 모양을 다르게 그려요.", "Dialogue: put one short sentence in each bubble, and give shouts and whispers different shapes."],
  ["번역: 영어나 스페인어로 옮기면 글이 길어지니 말풍선 안을 넉넉히 비워요.", "Translation: text grows in English or Spanish, so leave extra room inside each bubble."],
];

const TRAINING_SHOTS: readonly Choice<ArtistTrainingSampleShotType>[] = [
  { id: "close-up", label: ["표정 클로즈업", "Face close-up"] },
  { id: "bust", label: ["반신", "Half body"] },
  { id: "full-body", label: ["전신", "Full body"] },
  { id: "action", label: ["액션", "Action"] },
  { id: "background", label: ["배경", "Background"] },
];

const PLATFORM_SIZES: readonly { readonly name: string; readonly size: string; readonly tip: Copy }[] = [
  {
    name: "NAVER WEBTOON Global (KO/EN/ES)",
    size: "800×1280px",
    tip: ["영어와 스페인어는 한국어보다 길어서 말풍선을 넉넉히 그려요.", "English and Spanish run longer than Korean, so draw roomy bubbles."],
  },
  {
    name: "LINE Manga & Piccoma (JA)",
    size: "800×1280px",
    tip: ["일본어는 세로로도 쓰니 세로로 긴 말풍선이 잘 맞아요.", "Japanese can run vertically, so tall bubbles fit well."],
  },
  {
    name: "Tapas & Manta (EN)",
    size: "940×1280px",
    tip: ["휴대폰에서 읽기 쉽게 말풍선 하나에 짧은 문장 하나만 넣어요.", "Keep one short sentence in each bubble so it reads well on a phone."],
  },
];

const PREVIEW_CUTS = 4;
const CARD_CLASS = "flex flex-col gap-2 rounded-lg border border-line bg-card p-3";
const ITEM_CLASS = "rounded bg-raised px-2 py-1.5";
const ADD_BUTTON = cn(
  "inline-flex min-h-11 items-center self-start rounded-lg border border-accent bg-accent-soft px-3 font-bold text-accent hover:bg-raised",
  STUDIO_EASE,
  STUDIO_FOCUS_RING,
);

/** 여러 개 가운데 고르는 단추. 한국어로만 써 둔 예시 이름이면 lang을 넘긴다. */
function Choices<Id extends string>({ label, choices, lang, isChosen, onChoose }: {
  readonly label: string;
  readonly choices: readonly Choice<Id>[];
  readonly lang?: "ko";
  readonly isChosen: (id: Id) => boolean;
  readonly onChoose: (id: Id) => void;
}): ReactElement {
  const bt = useBilingual("StudioContiReferenceSection");
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-1.5">
      {choices.map((choice) => (
        <button
          key={choice.id}
          type="button"
          lang={lang}
          aria-pressed={isChosen(choice.id)}
          onClick={() => onChoose(choice.id)}
          className={cn(
            "inline-flex min-h-11 items-center rounded-lg border px-3 text-left font-semibold",
            isChosen(choice.id) ? "border-accent bg-accent-soft text-accent" : "border-line bg-raised text-fg-2 hover:bg-card",
            STUDIO_EASE,
            STUDIO_FOCUS_RING,
          )}
        >
          {lang ? choice.label[0] : bt(...choice.label)}
        </button>
      ))}
    </div>
  );
}

/** 한 번에 하나만 펴지는 참고 자료 칸. */
function Reference({ group, icon: Icon, title, testId, children }: {
  readonly group: string;
  readonly icon: LucideIcon;
  readonly title: string;
  readonly testId?: string;
  readonly children: ReactNode;
}): ReactElement {
  return (
    <details name={group} data-testid={testId} className="group rounded-lg border border-line bg-card px-3">
      <summary className={cn("flex min-h-11 cursor-pointer list-none items-center gap-1.5 rounded py-2 font-bold text-fg-2 [&::-webkit-details-marker]:hidden", STUDIO_FOCUS_RING)}>
        <ChevronRight size={14} className="shrink-0 group-open:rotate-90" aria-hidden />
        <Icon size={13} className="shrink-0 text-accent" aria-hidden />
        <span className="min-w-0">{title}</span>
      </summary>
      <div className="flex flex-col gap-2 pb-3 leading-relaxed">{children}</div>
    </details>
  );
}

export interface StudioContiReferenceSectionProps {
  readonly scriptInput: string;
  readonly storyGenre: string;
  readonly coreConflict: string;
  readonly creatorLevel: "aspiring" | "pro";
  readonly targetLocale: "ko" | "en" | "ja" | "es";
  readonly activeArtistStyle: StoryboardArtistStyleBinding | null;
  /** 작가가 직접 고른 관계와 포즈. 고르기 전에는 비어 있고, 화면에는 첫 예시를 보여 준다. */
  readonly relationship?: CharacterRelationshipDynamicId;
  readonly onRelationshipChange: (id: CharacterRelationshipDynamicId) => void;
  readonly pose?: GenvasPosePresetId;
  readonly onPoseChange: (id: GenvasPosePresetId) => void;
  /** 대본 끝에 여러 줄을 붙인다. */
  readonly onAppendLines: (lines: string) => void;
}

export function StudioContiReferenceSection({
  scriptInput,
  storyGenre,
  coreConflict,
  creatorLevel,
  targetLocale,
  activeArtistStyle,
  relationship: chosenRelationship,
  onRelationshipChange,
  pose: chosenPose,
  onPoseChange,
  onAppendLines,
}: StudioContiReferenceSectionProps): ReactElement {
  const t = useT();
  const bt = useBilingual("StudioContiReferenceSection");
  const titleId = useId();
  const group = useId();
  const [voiceId, setVoiceId] = useState<CharacterVoiceArchetype>("cold-strategist");
  const [stageId, setStageId] = useState<PlotDevelopmentStageId>("opening");
  const [beatId, setBeatId] = useState("");
  const [shots, setShots] = useState<readonly ArtistTrainingSampleShotType[]>(["close-up", "bust", "full-body", "action"]);

  const relationship = chosenRelationship ?? "fated-rivals";
  const pose = POSES.find(({ id }) => id === chosenPose) ?? POSES[0]!;
  const voice = VOICES.find(({ id }) => id === voiceId)!;
  const voiceSample = useMemo(
    () => recommendCharacterVoiceDialogueExchange({ situationText: coreConflict, archetype: voiceId }),
    [coreConflict, voiceId],
  );
  const voiceLines = voiceSample.beats
    .map(({ kind, speaker, text }) => writeScriptCut({ scene: "", speaker: kind === "narration" ? "" : speaker, line: text }))
    .join("\n");
  const beats = useMemo(
    () => recommendStorylineAndDialogues({ genre: storyGenre, coreConflict, turningPoints: [] }, { stage: stageId, limit: Infinity }),
    [storyGenre, coreConflict, stageId],
  );
  // 단계나 장르를 바꾸면 고른 전개가 목록에서 빠질 수 있다. 그때는 첫 전개를 보여 준다.
  const beat = beats.find(({ id }) => id === beatId) ?? beats[0]!;
  const stageScene = compileStorylinePackageToScript(beat);
  const storySample = useMemo(
    () => buildFabulatorNarrativeChain({ genre: storyGenre, coreConflict: coreConflict.trim() || undefined, relationshipDynamic: relationship }),
    [storyGenre, coreConflict, relationship],
  );
  // 대본이 비면 규칙이 예시 이야기로 컷을 지어낸다. 내 대본의 미리보기로 보이지 않게 아예 그리지 않는다.
  const cuts = useMemo(
    () => readScriptCuts(scriptInput).length === 0
      ? []
      : runWebtoonStoryboardMasterPipeline({ scriptText: scriptInput, artistStyle: activeArtistStyle, creatorLevel, targetLocale }).enrichedCuts,
    [scriptInput, activeArtistStyle, creatorLevel, targetLocale],
  );
  const dataset = useMemo(() => analyzeTrainingMix(shots, activeArtistStyle), [shots, activeArtistStyle]);
  const datasetTip = ARTIST_DATASET_COACHING_TIP_COPY[dataset.coachingTipIds[0] ?? "checklistDone"];

  const toggleShot = (id: ArtistTrainingSampleShotType) => setShots((current) => {
    if (!current.includes(id)) return [...current, id];
    return current.length > 1 ? current.filter((shot) => shot !== id) : current;
  });

  return (
    <section
      aria-labelledby={titleId}
      data-testid="studio-conti-reference"
      className="flex flex-col gap-2 text-xs [overflow-wrap:anywhere] [word-break:keep-all]"
    >
      <h4 id={titleId} className="font-bold text-fg">{bt("예시와 참고 자료", "Samples and references")}</h4>
      <p className="leading-relaxed text-fg-2">
        {bt(
          "고른 항목에 맞춰 미리 써 둔 예시를 보여 줘요. AI가 쓴 글이 아니에요. 내 대본에 맞춘 제안은 아래 ‘연재 점검’에서 받을 수 있어요.",
          "Shows ready-made samples for what you pick. None of this is written by AI. For suggestions based on your own script, use “Episode check” below.",
        )}
      </p>

      <div className={CARD_CLASS}>
        <p className="flex items-center gap-1.5 font-bold text-fg-2">
          <MessageSquareQuote size={14} className="shrink-0 text-accent" aria-hidden />
          {bt("말투별 예시 대사", "Sample lines by speaking style")}
        </p>
        <p className="text-fg-2">
          {bt("위에 적은 핵심 갈등을 넣어 보여 줘요.", "Uses the core conflict you wrote above. The lines are in Korean.")}
        </p>
        <Choices label={bt("예시 대사 말투", "Speaking style")} choices={VOICES} isChosen={(id) => id === voiceId} onChoose={setVoiceId} />
        <ul className="flex flex-col gap-1">
          {voiceSample.beats.map((beat) => (
            <li key={beat.turnOrder} className={cn(ITEM_CLASS, "flex flex-wrap items-center justify-between gap-1")}>
              <span lang="ko" className="text-fg">
                <strong className="text-accent">{beat.kind === "narration" ? "나레이션" : beat.speaker}</strong>: {beat.text}
              </span>
              <span className="text-fg-2">{bt("효과음", "Sound effect")}: <span lang="ko">{beat.suggestedSfx}</span></span>
            </li>
          ))}
        </ul>
        <p className="text-fg-2">{bt(...voice.tip)}</p>
        <button type="button" onClick={() => onAppendLines(voiceLines)} className={ADD_BUTTON}>
          {bt("예시 대사를 대본 끝에 추가", "Add these lines to the script")}
        </button>
      </div>

      {creatorLevel === "aspiring" ? (
        <Reference group={group} icon={Pencil} title={bt("처음 그린다면 이렇게 시작해요", "New to webtoons? Start here")}>
          <ol className="flex list-decimal flex-col gap-1 pl-4 text-fg-2">
            {FIRST_STEPS.map((step) => <li key={step[0]}>{bt(...step)}</li>)}
          </ol>
        </Reference>
      ) : null}

      {cuts.length > 0 ? (
        <Reference group={group} icon={Layers} title={bt("내 대본의 컷 구도 미리보기", "Layout preview from your script")} testId="conti-cut-preview">
          <p className="text-fg-2">
            {bt(
              "대본에 적힌 낱말로 정한 구도라 장면과 다를 수 있어요. 그 줄에 [클로즈업]처럼 적으면 그대로 따라요.",
              "Layouts are picked from words in your script, so they may not match the scene. Add a direction such as [CU] for close-up to a line to set it yourself.",
            )}
          </p>
          {cuts.length > PREVIEW_CUTS ? (
            <p className="text-fg-2">
              {bt("전체 {total}컷 가운데 앞의 {shown}컷이에요.", "Showing the first {shown} of {total} cuts.")
                .replace("{total}", String(cuts.length))
                .replace("{shown}", String(PREVIEW_CUTS))}
            </p>
          ) : null}
          <ul className="grid gap-2 sm:grid-cols-2">
            {cuts.slice(0, PREVIEW_CUTS).map(({ cutPlan, cutWireframeDataUrl, emotionBubble, productionLayers }) => {
              const shot = CUT_SHOT_SCALE_LABELS[cutPlan.shotScale];
              const angle = CUT_CAMERA_ANGLE_LABELS[cutPlan.cameraAngle];
              const cut = bt("컷 {cut}", "Cut {cut}").replace("{cut}", String(cutPlan.cutNumber));
              return (
                <li key={cutPlan.cutNumber} className="flex items-center gap-2 rounded border border-line bg-raised p-1.5">
                  <img
                    src={cutWireframeDataUrl}
                    alt={bt("{cut} 구도 그림", "Layout sketch of {cut}").replace("{cut}", cut)}
                    className="h-14 w-20 shrink-0 rounded border border-line object-cover"
                  />
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <strong className="text-fg">{`${cut} · ${bt(shot.ko, shot.en)} · ${bt(angle.ko, angle.en)}`}</strong>
                    <span className="text-fg-2">{`${bt("말풍선", "Bubble")}: ${bt(...BUBBLE_SHAPES[emotionBubble.recommendedBubbleShape])}`}</span>
                    <span className="text-fg-2">{`${bt("어울리는 렌즈", "Lens to try")}: ${productionLayers.lensFocalLengthMm}mm`}</span>
                  </div>
                </li>
              );
            })}
          </ul>
        </Reference>
      ) : null}

      <Reference group={group} icon={MapIcon} title={bt("이야기 단계별 예시 장면", "Sample scene for each story stage")}>
        <p className="text-fg-2">
          {bt(
            "단계와 전개를 고르면 대본에 들어갈 글을 그대로 보여 줘요. 장면과 대사는 단계마다 하나씩 써 둔 예시라 내 이야기로 바꿔 쓰세요. ※ 줄은 어떤 전개인지 적은 메모라 컷이 되지 않아요.",
            "Pick a stage and a plot idea to see exactly what goes into the script. Each stage has one ready-made scene in Korean, so replace it with your own story. The line that starts with ※ is a note about the idea and does not become a cut.",
          )}
        </p>
        <Choices label={bt("이야기 단계", "Story stage")} choices={STAGES} isChosen={(id) => id === stageId} onChoose={setStageId} />
        <Choices label={bt("전개", "Plot idea")} choices={beats.map(({ id, title }) => ({ id, label: [title, title] }))} lang="ko" isChosen={(id) => id === beat.id} onChoose={setBeatId} />
        <p lang="ko" data-testid="conti-stage-scene" className={cn(ITEM_CLASS, "whitespace-pre-line text-fg")}>{stageScene}</p>
        <button type="button" onClick={() => onAppendLines(stageScene)} className={ADD_BUTTON}>
          {bt("이 장면을 대본 끝에 추가", "Add this scene to the end of the script")}
        </button>
      </Reference>

      <Reference group={group} icon={GitBranch} title={bt("다섯 단계 이야기 틀 (예시)", "Five-step story outline (sample)")}>
        <p className="text-fg-2">
          {bt(
            "핵심 갈등과 인물 관계를 넣어 미리 써 둔 예시예요. 뼈대만 참고하고 내 이야기로 바꿔 쓰세요. 관계를 직접 고르면 AI 점검에도 함께 보내요.",
            "A ready-made sample in Korean with your core conflict and relationship filled in. Use only the structure and write your own story. If you pick a relationship, it is also sent to the AI checks.",
          )}
        </p>
        <Choices label={bt("인물 관계", "Relationship")} choices={RELATIONSHIPS} isChosen={(id) => id === relationship} onChoose={onRelationshipChange} />
        <p lang="ko" className="text-fg-2">{storySample.relationshipSubtextGuide}</p>
        <ol className="flex flex-col gap-1">
          {storySample.stages.map((stage) => (
            <li key={stage.stageCode} className={cn(ITEM_CLASS, "text-fg-2")}>
              <strong className="text-accent">{stage.stageNumber}. {bt(...STORY_STEPS[stage.stageCode])}</strong>: <span lang="ko" className="whitespace-pre-line">{stage.content}</span>
            </li>
          ))}
        </ol>
        <button type="button" onClick={() => onAppendLines(storySample.readyToDirectScript)} className={ADD_BUTTON}>
          {bt("예시 대본을 끝에 추가", "Add the sample script to the end")}
        </button>
      </Reference>

      <Reference group={group} icon={Camera} title={bt("포즈와 레이어 나누기", "Poses and layers")}>
        <Choices label={bt("포즈", "Pose")} choices={POSES} isChosen={(id) => id === pose.id} onChoose={onPoseChange} />
        <p data-testid="conti-pose-guide" className="text-fg-2">{bt(...pose.guide)}</p>
        <ul className="grid gap-1 border-t border-line pt-2 sm:grid-cols-2">
          {LAYERS.map((layer) => (
            <li key={layer.name[0]} className={cn(ITEM_CLASS, "text-fg-2")}>
              <strong className="text-accent">{bt(...layer.name)}</strong> ({bt(...layer.mode)}): {bt(...layer.note)}
            </li>
          ))}
        </ul>
      </Reference>

      <Reference
        group={group}
        icon={Database}
        title={t("studio.loraStyle.master.datasetSummary", { score: dataset.readinessScore, diversity: Math.round(dataset.shotCoverage.diversityRatio * 100) }, "학습 데이터셋 점검 예시 ({score}점 · 샷 다양성 {diversity}%) & 글로벌 플랫폼 규격")}
      >
        <Choices label={bt("학습 그림 구성", "Training picture mix")} choices={TRAINING_SHOTS} isChosen={(id) => shots.includes(id)} onChoose={toggleShot} />
        <p className="text-fg-2">
          {t("studio.loraStyle.master.datasetExample", "이 점검의 점수와 캡션은 고른 샷 구성으로 만든 예시예요. 실제 원고를 분석한 결과가 아니며, 실제 학습은 fal.ai 키를 등록한 뒤 LoRA 학습 패널에서 내 원고로 해요.")}
        </p>
        <p className="text-fg-2">
          {bt("자동 캡션 예시", "Sample auto caption")}: <span data-testid="dataset-dna-auto-caption" className="font-mono">{dataset.autoCaptions[0]?.caption}</span>
        </p>
        <p data-testid="dataset-coaching-tip" className="text-fg-2">{t(datasetTip[0], { count: dataset.sampleCount }, datasetTip[1])}</p>
        <p className="text-fg-2">
          {t("studio.loraStyle.master.rightsNote", "학습·참조에 쓰는 원고의 권리는 작가가 직접 확인해 주세요. ToonStudio가 권리를 인증하지는 않아요.")}
        </p>
        <p className="border-t border-line pt-2 text-fg-2">
          {bt("연재처별 이미지 크기예요. 바뀔 수 있으니 올리기 전에 그곳의 안내를 확인하세요.", "Image sizes by platform. They can change, so check each platform’s guide before you upload.")}
        </p>
        <ul className="grid gap-1 sm:grid-cols-3">
          {PLATFORM_SIZES.map((platform) => (
            <li key={platform.name} className={cn(ITEM_CLASS, "text-fg-2")}>
              <strong className="text-accent">{platform.name}</strong> {platform.size}: {bt(...platform.tip)}
            </li>
          ))}
        </ul>
      </Reference>
    </section>
  );
}

/** 고른 구성으로 만든 가상의 학습 그림을 점검한다. 실제 원고는 보지 않는다. */
function analyzeTrainingMix(shots: readonly ArtistTrainingSampleShotType[], style: StoryboardArtistStyleBinding | null) {
  const samples = shots.map((shotType, index) => ({
    id: `sample-${index + 1}`,
    width: 1024,
    height: 1280,
    shotType,
    lineDensity: style?.lineWeight === "bold" ? 0.82 : style?.lineWeight === "fine" ? 0.28 : 0.52,
    shadingContrast: style?.shadingMode === "hatching" ? 0.78 : style?.shadingMode === "soft-gradient" ? 0.36 : 0.66,
    colorSaturation: style?.paletteMood === "noir" ? 0.38 : style?.paletteMood === "pastel" ? 0.45 : 0.75,
  }));
  return analyzeArtistDatasetSamples(samples, {
    artistLabel: style?.artistLabel ?? "작가 커스텀 화풍",
    triggerWord: style?.triggerWord ?? "custom_artist_style",
  });
}
