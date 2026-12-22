/**
 * 작화 지시 9가지(선 굵기, 화풍, 표정, 손과 고개, 칸 나누기, 인물 시트, 배경 원근, 말풍선 자리, 액션)의 답 형식과 기본 템플릿.
 * 템플릿은 대본 앞 네 컷을 정해진 규칙으로 읽어 만든다. 그림은 보지 않으므로 점수나 검사 결과를 담지 않는다.
 */

import { z } from "zod";

import type { AssistTokenUsage } from "@/shared/ai/assist/assist-models";

import type { CharacterEmotionalTone, StoryboardCutPlan } from "../studio-ai-storyboard-director";
import { runWebtoonStoryboardMasterPipeline } from "../studio-webtoon-storyboard-pipeline";
import { listAssistCast } from "./assist-script-context";
import type { WebtoonProductionAssistInput } from "./assist-webtoon-production-schemas";

export interface CompetitorEngineExecutionMeta<T> {
  readonly report: T;
  readonly source: "claude-live" | "local-fallback";
  readonly modelUsed: string;
  readonly usage: AssistTokenUsage;
  readonly estimatedCostUsd: number;
  readonly fallbackReason?: string;
}

const TEMPLATE_CUT_COUNT = 4;

/** 템플릿을 만들 대본 앞부분. 대본이 비었으면 예시 이야기의 컷이 온다. */
function templateCuts(input: WebtoonProductionAssistInput): readonly StoryboardCutPlan[] {
  return runWebtoonStoryboardMasterPipeline(input).directingResult.cuts.slice(0, TEMPLATE_CUT_COUNT);
}

function isCloseUp(cut: StoryboardCutPlan): boolean {
  return cut.shotScale === "close-up" || cut.shotScale === "extreme-close-up";
}

/** 인물이 작게 나오고 발까지 보이는 컷. */
function isWideShot(cut: StoryboardCutPlan): boolean {
  return !isCloseUp(cut) && cut.shotScale !== "medium-shot";
}

/** 컷에서 말하는 사람이 바뀔 때 자리를 나누려고 처음 말한 사람을 찾는다. */
function firstSpeaker(cuts: readonly StoryboardCutPlan[]): string | undefined {
  return cuts.find((cut) => cut.speaker)?.speaker;
}

// ---------------------------------------------------------------------------
// 1. 선 굵기 · 레이어 나누기
// ---------------------------------------------------------------------------

export const AssistSketchToLineartReportSchema = z.object({
  lineArtSummaryKo: z.string(),
  layers: z.array(
    z.object({
      layerCode: z.enum(["lineart", "shadow", "flat-color", "background"]),
      blendMode: z.enum(["normal", "multiply"]),
      opacityPct: z.number(),
      guideKo: z.string(),
    }),
  ),
  cutSpecs: z.array(
    z.object({
      cutNumber: z.number(),
      outerStrokePx: z.number(),
      innerStrokePx: z.number(),
      lineTipKo: z.string(),
    }),
  ),
});

export type AssistSketchToLineartReport = z.infer<typeof AssistSketchToLineartReportSchema>;

function lineTip(cut: StoryboardCutPlan): string {
  if (isCloseUp(cut)) return "속눈썹과 입술 선만 조금 굵게 하고, 콧대 선은 중간에 끊어 주세요.";
  if (cut.emotion === "rage") return "움직이는 쪽 선은 끝을 가늘게 날려 속도를 살려 주세요.";
  if (isWideShot(cut)) return "인물이 작게 나와요. 안쪽 선을 줄이고 바깥선만 또렷하게 그려 주세요.";
  return "머리카락과 옷 주름이 만나는 곳에서 삐져나온 선을 지워 주세요.";
}

export function buildLocalSketchToLineartLayerSplit(
  input: WebtoonProductionAssistInput = {},
): AssistSketchToLineartReport {
  const style = input.artistLabel?.trim();
  return {
    lineArtSummaryKo:
      "바깥선은 굵게, 안쪽 선은 가늘게 그리고 선화·그림자·밑색·배경을 네 레이어로 나눠 주세요."
      + (style ? ` 선 느낌은 '${style}'에 맞춰 주세요.` : ""),
    layers: [
      { layerCode: "lineart", blendMode: "normal", opacityPct: 100, guideKo: "맨 위에 두고, 색을 칠할 때 건드리지 않게 잠가 두세요." },
      { layerCode: "shadow", blendMode: "multiply", opacityPct: 65, guideKo: "밑색 위에 한 단계 그림자만 먼저 넣어 보세요." },
      { layerCode: "flat-color", blendMode: "normal", opacityPct: 100, guideKo: "선이 끊긴 곳을 먼저 막고, 피부·머리·옷을 한 가지 색씩 채우세요." },
      { layerCode: "background", blendMode: "normal", opacityPct: 100, guideKo: "인물과 따로 두면 나중에 위치나 흐림을 바꾸기 쉬워요." },
    ],
    cutSpecs: templateCuts(input).map((cut) => ({
      cutNumber: cut.cutNumber,
      outerStrokePx: isCloseUp(cut) ? 5 : isWideShot(cut) ? 3 : 4,
      innerStrokePx: isCloseUp(cut) ? 2 : isWideShot(cut) ? 1 : 1.5,
      lineTipKo: lineTip(cut),
    })),
  };
}

// ---------------------------------------------------------------------------
// 2. 화풍 · 빛 방향
// ---------------------------------------------------------------------------

export type WebtoonStyleTransferPresetId =
  | "webtoon-pop-cel"
  | "rofan-watercolor-glow"
  | "noir-high-contrast-ink"
  | "classic-bw-screentone"
  | "cyberpunk-neon-rim"
  | "martial-arts-brush-wash";

export interface WebtoonStylePreset {
  readonly labelKo: string;
  readonly guideKo: string;
  readonly paletteHexes: readonly string[];
  /** 색 없이 그리는 화풍. 색온도를 말하지 않는다. */
  readonly monochrome: boolean;
}

export const WEBTOON_STYLE_PRESETS: Readonly<Record<WebtoonStyleTransferPresetId, WebtoonStylePreset>> = {
  "rofan-watercolor-glow": {
    labelKo: "로맨스 판타지 수채화",
    guideKo: "가는 선에 번지는 물감 느낌으로 칠하고, 밝은 곳 둘레에 은은한 빛을 넣어 주세요.",
    paletteHexes: ["#FFF6EE", "#F6CFCB", "#C8B8E6", "#8FB3D9"],
    monochrome: false,
  },
  "webtoon-pop-cel": {
    labelKo: "선명한 셀 채색",
    guideKo: "또렷한 선에 채도 높은 밑색을 깔고, 그림자는 한 단계로 딱 끊어 주세요.",
    paletteHexes: ["#FFE27A", "#FF8A7A", "#4DB6E2", "#3A3F5C"],
    monochrome: false,
  },
  "noir-high-contrast-ink": {
    labelKo: "누아르 잉크",
    guideKo: "검은 면을 크게 쓰고 중간 톤을 줄여, 인물 가장자리에만 밝은 빛을 남겨 주세요.",
    paletteHexes: ["#101014", "#3A3D45", "#9A9FA8", "#F2F2F2"],
    monochrome: false,
  },
  "classic-bw-screentone": {
    labelKo: "흑백 만화 톤",
    guideKo: "색 없이 선과 망점 톤으로만 명암을 나눠 주세요. 톤은 서너 단계면 충분해요.",
    paletteHexes: ["#000000", "#555555", "#AAAAAA", "#FFFFFF"],
    monochrome: true,
  },
  "cyberpunk-neon-rim": {
    labelKo: "네온 도시",
    guideKo: "어두운 배경에 분홍색과 하늘색 빛을 양쪽에서 비춰 인물 윤곽을 살려 주세요.",
    paletteHexes: ["#0F1026", "#2B2D6E", "#FF4FA3", "#38E1FF"],
    monochrome: false,
  },
  "martial-arts-brush-wash": {
    labelKo: "무협 수묵",
    guideKo: "붓의 굵고 가는 변화를 살리고, 먹을 옅게 풀어 배경에 여백을 두세요.",
    paletteHexes: ["#1E1B18", "#6B5F52", "#C9BBA3", "#F5EFE2"],
    monochrome: false,
  },
};

export const AssistStyleTransferReportSchema = z.object({
  styleSummaryKo: z.string(),
  characterKeepRuleKo: z.string(),
  cutDirectives: z.array(
    z.object({
      cutNumber: z.number(),
      lightSide: z.enum(["front", "front-right", "right", "back-right", "back", "back-left", "left", "front-left"]),
      lightHeight: z.enum(["above", "eye-level", "below"]),
      colorTemperatureKelvin: z.number().nullable(),
      paletteHexes: z.array(z.string()),
      paintTipKo: z.string(),
    }),
  ),
});

export type AssistStyleTransferReport = z.infer<typeof AssistStyleTransferReportSchema>;

const EMOTION_LIGHT: Readonly<Record<CharacterEmotionalTone, { readonly kelvin: number; readonly tipKo: string }>> = {
  calm: { kelvin: 5600, tipKo: "얼굴을 고르게 밝히고 그림자는 옅게 두세요." },
  joy: { kelvin: 4800, tipKo: "얼굴을 밝게 하고 그림자 끝을 부드럽게 풀어 주세요." },
  shock: { kelvin: 6500, tipKo: "눈 아래와 코 옆에 또렷한 그림자를 넣어 주세요." },
  rage: { kelvin: 3400, tipKo: "밝은 곳과 어두운 곳의 차이를 크게 벌려 주세요." },
  sorrow: { kelvin: 7000, tipKo: "얼굴 반쪽을 그림자에 두고 화면 전체를 조금 어둡게 낮춰 주세요." },
  determination: { kelvin: 5200, tipKo: "눈동자에 작은 빛을 넣고 한쪽 뺨에 그림자를 두세요." },
};

export function buildLocalStyleTransferAndRelighting(
  input: WebtoonProductionAssistInput = {},
  preferredPreset: WebtoonStyleTransferPresetId = "rofan-watercolor-glow",
): AssistStyleTransferReport {
  const preset = WEBTOON_STYLE_PRESETS[preferredPreset];
  const cast = listAssistCast(input);
  return {
    styleSummaryKo: `${preset.labelKo}: ${preset.guideKo} 같은 장소에서는 빛 방향을 바꾸지 마세요.`,
    characterKeepRuleKo: `${cast.length > 0 ? cast.join("·") : "인물"}의 머리 모양, 눈매, 옷 무늬는 화풍을 바꿔도 그대로 두세요.`,
    cutDirectives: templateCuts(input).map((cut) => ({
      cutNumber: cut.cutNumber,
      lightSide: "front-left",
      lightHeight: "above",
      colorTemperatureKelvin: preset.monochrome ? null : EMOTION_LIGHT[cut.emotion].kelvin,
      paletteHexes: [...preset.paletteHexes],
      paintTipKo: EMOTION_LIGHT[cut.emotion].tipKo,
    })),
  };
}

// ---------------------------------------------------------------------------
// 3. 표정 · 카메라 움직임
// ---------------------------------------------------------------------------

export const AssistSakugaMotionReportSchema = z.object({
  motionSummaryKo: z.string(),
  keyframes: z.array(
    z.object({
      cutNumber: z.number(),
      expressionTipKo: z.string(),
      cameraMove: z.enum(["push-in", "whip-pan", "layer-drift", "short-shake", "tilt-up"]),
      durationSec: z.number(),
      verticalCropTipKo: z.string(),
    }),
  ),
});

export type AssistSakugaMotionReport = z.infer<typeof AssistSakugaMotionReportSchema>;
type CameraMove = AssistSakugaMotionReport["keyframes"][number]["cameraMove"];

const EMOTION_ACTING: Readonly<Record<CharacterEmotionalTone, { readonly tipKo: string; readonly cameraMove: CameraMove }>> = {
  calm: { tipKo: "눈과 입에 힘을 빼고, 시선만 또렷하게 그려 주세요.", cameraMove: "layer-drift" },
  joy: { tipKo: "눈을 가늘게 접고 입꼬리와 볼을 함께 올려 주세요.", cameraMove: "layer-drift" },
  shock: { tipKo: "눈을 크게 뜨고 눈동자는 작게, 입은 살짝 벌려 주세요.", cameraMove: "push-in" },
  rage: { tipKo: "눈썹을 안쪽으로 모으고 콧등에 주름을 넣어 주세요.", cameraMove: "short-shake" },
  sorrow: { tipKo: "눈썹 안쪽을 올리고 시선을 아래로 떨어뜨려 주세요.", cameraMove: "push-in" },
  determination: { tipKo: "눈썹을 낮추고 입을 다문 채 눈에 힘을 주세요.", cameraMove: "tilt-up" },
};

/** 대사를 읽을 시간. 한 글자에 0.12초쯤 잡고 2.5~6초 사이로 둔다. */
function readingSeconds(cut: StoryboardCutPlan): number {
  const letters = [...(cut.dialogue ?? cut.narration ?? "")].length;
  return Math.min(6, Math.max(2.5, Math.round(letters * 0.12 * 2) / 2));
}

export function buildLocalSakugaMotionAndFacialMatrix(
  input: WebtoonProductionAssistInput = {},
): AssistSakugaMotionReport {
  return {
    motionSummaryKo:
      "한 컷에 카메라 움직임은 하나만 쓰고, 대사가 있는 컷은 다 읽을 때까지 멈춰 주세요. 표정은 눈썹과 눈부터 정하면 쉬워요.",
    keyframes: templateCuts(input).map((cut) => ({
      cutNumber: cut.cutNumber,
      expressionTipKo:
        !cut.speaker && cut.emotion === "calm"
          ? "말하는 사람이 없는 컷이에요. 표정보다 장소가 먼저 보이게 해 주세요."
          : EMOTION_ACTING[cut.emotion].tipKo,
      cameraMove: EMOTION_ACTING[cut.emotion].cameraMove,
      durationSec: readingSeconds(cut),
      verticalCropTipKo: isWideShot(cut)
        ? "인물이 작게 나와요. 세로로 자를 때 인물 쪽으로 당겨 주세요."
        : "얼굴은 가운데보다 조금 위에 두고, 버튼과 설명이 덮는 아래쪽은 비워 주세요.",
    })),
  };
}

// ---------------------------------------------------------------------------
// 4. 손 모양 · 고개 각도
// ---------------------------------------------------------------------------

export const Assist3dHandHeadRigReportSchema = z.object({
  poseSummaryKo: z.string(),
  cutRigs: z.array(
    z.object({
      cutNumber: z.number(),
      handTipKo: z.string(),
      headPitchDeg: z.number(),
      headYawDeg: z.number(),
      headRollDeg: z.number(),
      foreshorteningRatio: z.number(),
      drawingTipKo: z.string(),
    }),
  ),
});

export type Assist3dHandHeadRigReport = z.infer<typeof Assist3dHandHeadRigReportSchema>;

function handTip(cut: StoryboardCutPlan): string {
  if (cut.emotion === "rage") return "주먹을 쥘 때 엄지는 다른 손가락 바깥에 두세요.";
  if (cut.emotion === "shock") return "손가락을 벌리고 끝마디만 살짝 굽혀 주세요.";
  if (cut.emotion === "sorrow") return "손목과 손끝에 힘을 빼고 아래로 떨어뜨려 주세요.";
  if (isCloseUp(cut)) return "얼굴 컷이라 손은 빼거나 턱에 가볍게 대 주세요.";
  if (isWideShot(cut)) return "손이 작게 나와요. 엄지와 나머지 손가락 덩어리로 단순하게 그려 주세요.";
  return "가운데 두 손가락은 붙이고 검지와 새끼손가락만 살짝 벌리면 자연스러워요.";
}

export function buildLocal3dHandHeadPoseAndLtRig(
  input: WebtoonProductionAssistInput = {},
): Assist3dHandHeadRigReport {
  const cuts = templateCuts(input);
  const first = firstSpeaker(cuts);
  return {
    poseSummaryKo:
      "3D 데생 인형의 고개를 먼저 맞추고 손을 그려 주세요. 두 사람이 이야기할 때는 고개를 서로 마주 보는 쪽으로 돌려 주세요.",
    cutRigs: cuts.map((cut) => {
      const fromBelow = cut.cameraAngle === "low-angle";
      const fromAbove = cut.cameraAngle === "high-angle";
      return {
        cutNumber: cut.cutNumber,
        handTipKo: handTip(cut),
        headPitchDeg: fromBelow ? 18 : fromAbove ? -22 : 0,
        headYawDeg: cut.speaker ? (cut.speaker === first ? 28 : -28) : 0,
        headRollDeg: cut.cameraAngle === "dutch-tilt" ? 14 : 0,
        foreshorteningRatio: fromBelow ? 1.4 : fromAbove ? 1.2 : 1,
        drawingTipKo: fromBelow
          ? "아래에서 올려다본 컷이에요. 턱 밑이 보이게 하고 눈·코·입 줄을 위로 휘게 그려 주세요."
          : fromAbove
            ? "위에서 내려다본 컷이에요. 정수리를 넓게 하고 눈·코·입 줄을 아래로 휘게 그려 주세요."
            : "눈높이 컷이에요. 귀 위쪽을 눈썹 높이에, 귀 아래쪽을 코밑 높이에 맞춰 주세요.",
      };
    }),
  };
}

// ---------------------------------------------------------------------------
// 5. 칸 나누기 · 같은 인물 유지
// ---------------------------------------------------------------------------

export const AssistScreenplayLoraBridgeReportSchema = z.object({
  panelSummaryKo: z.string(),
  actionBeats: z.array(
    z.object({
      cutNumber: z.number(),
      panelLayout: z.enum(["tall-single", "diagonal-split", "staggered-two", "small-inset"]),
      beatSummaryKo: z.string(),
      keepSameTipKo: z.string(),
    }),
  ),
});

export type AssistScreenplayLoraBridgeReport = z.infer<typeof AssistScreenplayLoraBridgeReportSchema>;

export function buildLocalScreenplayBeatAndLoraLock(
  input: WebtoonProductionAssistInput = {},
): AssistScreenplayLoraBridgeReport {
  return {
    panelSummaryKo:
      "장소를 보여 주는 컷은 세로로 길게, 놀라는 표정은 작은 칸으로 얹어 주세요. 인물의 머리 모양·옷·소품은 앞 컷과 똑같이 그려 주세요.",
    actionBeats: templateCuts(input).map((cut, index) => ({
      cutNumber: cut.cutNumber,
      panelLayout:
        cut.emotion === "rage"
          ? "diagonal-split"
          : isCloseUp(cut)
            ? "small-inset"
            : index === 0 || cut.panelHeightRatio >= 1.5
              ? "tall-single"
              : "staggered-two",
      beatSummaryKo: cut.summary,
      keepSameTipKo:
        index === 0
          ? "이 컷의 머리 모양·옷·소품을 뒤 컷의 기준으로 삼아 주세요."
          : "앞 컷을 옆에 띄워 놓고 머리 모양·옷·소품을 맞춰 주세요.",
    })),
  };
}

// ---------------------------------------------------------------------------
// 6. 인물 시트 5방향
// ---------------------------------------------------------------------------

export const AssistTurnaroundOrthographicReportSchema = z.object({
  characterName: z.string(),
  turnaroundSummaryKo: z.string(),
  views: z.array(
    z.object({
      viewAngle: z.enum(["front", "three-quarter", "left-side", "right-side", "back"]),
      headToBodyRatio: z.number(),
      eyeLineYRatioPct: z.number(),
      shoulderWidthHeadUnits: z.number(),
      pelvisLineYRatioPct: z.number(),
      visibleFeaturesKo: z.string(),
      hiddenFeaturesKo: z.string(),
      drawingTipKo: z.string(),
    }),
  ),
});

export type AssistTurnaroundOrthographicReport = z.infer<typeof AssistTurnaroundOrthographicReportSchema>;

export function buildLocalTurnaroundOrthographicSheetLock(
  input: WebtoonProductionAssistInput = {},
): AssistTurnaroundOrthographicReport {
  const characterName = listAssistCast(input)[0] ?? "주인공";
  // 다섯 방향의 키와 가로선은 같다. 너비는 머리 높이를 1로 잰 값이고, 옆모습에서는 몸통 두께다.
  const body = { headToBodyRatio: 7.5, eyeLineYRatioPct: 6.7, pelvisLineYRatioPct: 50 };
  return {
    characterName,
    turnaroundSummaryKo: `${characterName} 인물 시트: 다섯 방향을 같은 키로 세우고 눈·어깨·골반·발끝을 가로선으로 맞춰 주세요. 한쪽에만 있는 특징은 방향이 바뀌어도 인물의 같은 쪽에 두세요.`,
    views: [
      {
        ...body,
        viewAngle: "front",
        shoulderWidthHeadUnits: 2.1,
        visibleFeaturesKo: "얼굴, 옷 앞면, 두 손",
        hiddenFeaturesKo: "뒷머리, 등",
        drawingTipKo: "인물의 왼쪽은 화면 오른쪽에 와요. 한쪽에만 있는 것을 여기서 먼저 정해 주세요.",
      },
      {
        ...body,
        viewAngle: "three-quarter",
        shoulderWidthHeadUnits: 1.85,
        visibleFeaturesKo: "얼굴, 가까운 쪽 옆머리",
        hiddenFeaturesKo: "먼 쪽 귀, 등",
        drawingTipKo: "먼 쪽 눈과 어깨를 조금 좁게 그려 주세요.",
      },
      {
        ...body,
        viewAngle: "left-side",
        shoulderWidthHeadUnits: 1.15,
        visibleFeaturesKo: "인물의 왼쪽 귀, 어깨, 허리",
        hiddenFeaturesKo: "인물의 오른쪽",
        drawingTipKo: "얼굴이 화면 왼쪽을 봐요. 귀·어깨·복사뼈가 세로 한 줄에 오게 세워 주세요.",
      },
      {
        ...body,
        viewAngle: "right-side",
        shoulderWidthHeadUnits: 1.15,
        visibleFeaturesKo: "인물의 오른쪽 귀, 어깨, 허리",
        hiddenFeaturesKo: "인물의 왼쪽",
        drawingTipKo: "왼쪽 옆모습을 뒤집어 쓰지 마세요. 왼쪽에만 있던 것이 오른쪽으로 옮겨 가요.",
      },
      {
        ...body,
        viewAngle: "back",
        shoulderWidthHeadUnits: 2.1,
        visibleFeaturesKo: "뒷머리, 옷 뒷면, 발뒤꿈치",
        hiddenFeaturesKo: "얼굴, 옷 앞면",
        drawingTipKo: "정면과 반대로 인물의 왼쪽이 화면에서도 왼쪽에 와요.",
      },
    ],
  };
}

// ---------------------------------------------------------------------------
// 7. 배경 원근 · 발 위치
// ---------------------------------------------------------------------------

export const AssistBackgroundPerspectiveReportSchema = z.object({
  perspectiveSummaryKo: z.string(),
  cutLocks: z.array(
    z.object({
      cutNumber: z.number(),
      vanishingPoints: z.enum(["one", "two", "three"]),
      horizonLineYRatioPct: z.number(),
      lensMm: z.number(),
      groundTipKo: z.string(),
      scaleTipKo: z.string(),
    }),
  ),
});

export type AssistBackgroundPerspectiveReport = z.infer<typeof AssistBackgroundPerspectiveReportSchema>;

function groundTip(cut: StoryboardCutPlan): string {
  if (isWideShot(cut)) return "발바닥이 닿는 곳에 짙고 좁은 그림자를 넣고, 발끝을 바닥 격자 방향에 맞춰 주세요.";
  if (cut.cameraAngle === "eye-level") return "발이 안 보이는 컷이에요. 서 있는 인물의 눈을 지평선에 맞추면 떠 보이지 않아요.";
  return "발이 안 보이는 컷이에요. 어깨와 허리 기울기를 배경의 소실점 쪽으로 맞춰 주세요.";
}

export function buildLocalBackgroundPerspectivePropScaleLock(
  input: WebtoonProductionAssistInput = {},
): AssistBackgroundPerspectiveReport {
  return {
    perspectiveSummaryKo:
      "배경의 지평선을 먼저 긋고 인물을 세워 주세요. 발이 닿는 곳에 그림자를 넣고, 문이나 책상과 인물의 키를 비교해 주세요.",
    cutLocks: templateCuts(input).map((cut, index) => {
      const tilted = cut.cameraAngle === "low-angle" || cut.cameraAngle === "high-angle";
      return {
        cutNumber: cut.cutNumber,
        vanishingPoints: tilted ? "three" : isCloseUp(cut) ? "one" : "two",
        horizonLineYRatioPct: cut.cameraAngle === "low-angle" ? 74 : cut.cameraAngle === "high-angle" ? 24 : 46,
        lensMm: tilted ? 24 : isCloseUp(cut) ? 70 : 35,
        groundTipKo: groundTip(cut),
        scaleTipKo: index === 0 ? "문은 2m 남짓, 책상은 72cm쯤이에요. 인물의 키와 비교해 보세요." : "",
      };
    }),
  };
}

// ---------------------------------------------------------------------------
// 8. 말풍선 · 효과음 자리
// ---------------------------------------------------------------------------

export const AssistSpeechBubbleTailOcclusionReportSchema = z.object({
  letteringSummaryKo: z.string(),
  cutBubbleLocks: z.array(
    z.object({
      cutNumber: z.number(),
      speakerName: z.string(),
      bubblePlace: z.enum(["top-left", "top-right", "bottom-left", "bottom-right"]),
      sfxPlace: z.enum(["behind-character", "front-corner"]),
      placementTipKo: z.string(),
    }),
  ),
});

export type AssistSpeechBubbleTailOcclusionReport = z.infer<typeof AssistSpeechBubbleTailOcclusionReportSchema>;

export function buildLocalSpeechBubbleTailOcclusionLock(
  input: WebtoonProductionAssistInput = {},
): AssistSpeechBubbleTailOcclusionReport {
  const cuts = templateCuts(input);
  const first = firstSpeaker(cuts);
  return {
    letteringSummaryKo:
      "말풍선은 얼굴과 손을 피해 빈 곳에 두고, 꼬리는 말하는 사람의 입 쪽으로 향하게 해 주세요. 큰 효과음은 인물 뒤에 깔아 주세요.",
    cutBubbleLocks: cuts.map((cut) => ({
      cutNumber: cut.cutNumber,
      speakerName: cut.speaker ?? "",
      bubblePlace: !cut.speaker || cut.speaker === first ? "top-left" : "top-right",
      sfxPlace: "behind-character",
      placementTipKo: cut.speaker
        ? "꼬리는 짧게 빼고, 입에 닿기 전에 멈춰 주세요."
        : cut.narration
          ? "나레이션 상자는 위쪽 가장자리에 붙여 말풍선과 구별되게 해 주세요."
          : "말풍선이 없는 컷이에요. 글자 없이 그림만으로 쉬어 가도 좋아요.",
    })),
  };
}

// ---------------------------------------------------------------------------
// 9. 액션 동작 4단계
// ---------------------------------------------------------------------------

export const AssistActionWeaponMotionArcReportSchema = z.object({
  actionSummaryKo: z.string(),
  /** 대본에 액션 장면이 없으면 빈 배열. */
  cutArcs: z.array(
    z.object({
      cutNumber: z.number(),
      actionPhase: z.enum(["windup", "swing", "impact", "follow-through"]),
      directionKo: z.string(),
      smearStretchRatio: z.number(),
      motionTipKo: z.string(),
    }),
  ),
});

export type AssistActionWeaponMotionArcReport = z.infer<typeof AssistActionWeaponMotionArcReportSchema>;

/** 액션 장면을 네 컷으로 나눌 때의 기본값. 작가의 컷과 짝지은 것이 아니라 단계의 순서다. */
export function buildLocalActionWeaponMotionArcSmearLock(): AssistActionWeaponMotionArcReport {
  return {
    actionSummaryKo:
      "액션은 준비, 휘두르기, 맞는 순간, 여운으로 나누고 힘의 방향을 네 컷 내내 이어 주세요.",
    cutArcs: [
      {
        cutNumber: 1,
        actionPhase: "windup",
        directionKo: "힘을 줄 곳의 반대쪽으로",
        smearStretchRatio: 1,
        motionTipKo: "몸을 반대로 틀고 무게를 뒷발에 실어 주세요.",
      },
      {
        cutNumber: 2,
        actionPhase: "swing",
        directionKo: "왼쪽 위에서 오른쪽 아래로",
        smearStretchRatio: 1.8,
        motionTipKo: "움직이는 손이나 물건을 길게 늘이고, 배경 선도 같은 방향으로 그어 주세요.",
      },
      {
        cutNumber: 3,
        actionPhase: "impact",
        directionKo: "부딪힌 한 점으로",
        smearStretchRatio: 1.3,
        motionTipKo: "집중선을 부딪힌 곳으로 모으고, 이 컷만 배경을 비워 주세요.",
      },
      {
        cutNumber: 4,
        actionPhase: "follow-through",
        directionKo: "오른쪽 아래에서 멈추며",
        smearStretchRatio: 1,
        motionTipKo: "머리카락과 옷자락이 한 박자 늦게 따라오게 그려 주세요.",
      },
    ],
  };
}

// ---------------------------------------------------------------------------
// 10~13. 아직 화면에 연결하지 않은 지시 4종 (탈것 · 마법진 · 식기 · 거울과 수면)
// ---------------------------------------------------------------------------

export const AssistVehicleSteedHarnessReportSchema = z.object({
  mountOrVehicleNameKo: z.string(),
  steeringOrReinSide: z.enum(["left-hand-driver-lhd", "right-hand-driver-rhd", "dual-rein-stirrup"]),
  stirrupAndSeatHeightAnchorKo: z.string(),
  harnessContinuityRuleKo: z.string(),
});

export type AssistVehicleSteedHarnessReport = z.infer<
  typeof AssistVehicleSteedHarnessReportSchema
>;

export function buildLocalVehicleSteedCarriageHarnessLock(
  input: WebtoonProductionAssistInput = {},
): AssistVehicleSteedHarnessReport {
  const protagonist = (input.protagonistName ?? "서진").trim() || "서진";
  return {
    mountOrVehicleNameKo: "황실 흑마(와이즈 스탤리온) & 4두 마차",
    steeringOrReinSide: "dual-rein-stirrup",
    stirrupAndSeatHeightAnchorKo: `${protagonist} 기승 시 말 어깨높이(Withers 165cm) 대비 기수 앉은키 비율을 0.54로 고정하고, 발볼이 등자(Stirrup) 고리에 정확히 결착되도록 잠금`,
    harnessContinuityRuleKo:
      "컷 전환 시 재갈(Bit)·고삐(Reins)·안장 흉걸이 가죽끈이 증발하거나 말의 크기가 조랑말처럼 축소되는 스케일 붕괴를 원천 차단해요.",
  };
}

export const AssistMagicAuraElementalSigilReportSchema = z.object({
  casterName: z.string(),
  sigilPolygonVertices: z.number(),
  innerRuneRingCount: z.number(),
  coreGlowHex: z.string(),
  outerRimAuraHex: z.string(),
  blendLayerMode: z.enum(["Linear Dodge (Add)", "Color Dodge", "Screen"]),
  sigilGeometryLockRuleKo: z.string(),
});

export type AssistMagicAuraElementalSigilReport = z.infer<
  typeof AssistMagicAuraElementalSigilReportSchema
>;

export function buildLocalMagicAuraElementalSigilLock(
  input: WebtoonProductionAssistInput = {},
): AssistMagicAuraElementalSigilReport {
  const protagonist = (input.protagonistName ?? "서진").trim() || "서진";
  return {
    casterName: protagonist,
    sigilPolygonVertices: 8,
    innerRuneRingCount: 3,
    coreGlowHex: "#E0F2FE",
    outerRimAuraHex: "#2563EB",
    blendLayerMode: "Linear Dodge (Add)",
    sigilGeometryLockRuleKo: `${protagonist} 고유 8각 성좌 마법진(외곽 3중 고대 룬 링) 기하 도면을 3D 평면 투영으로 고정해, 비스듬한 카메라 앵글에서도 꼭짓점 수(8개)와 회전 방향(시계방향)이 변형되지 않도록 유지해요.`,
  };
}

export const AssistFoodTablewareBanquetReportSchema = z.object({
  sceneLocationKo: z.string(),
  tablewareLayoutRuleKo: z.string(),
  liquidLevelProgressionKo: z.string(),
  cutleryHandRuleKo: z.string(),
});

export type AssistFoodTablewareBanquetReport = z.infer<
  typeof AssistFoodTablewareBanquetReportSchema
>;

export function buildLocalFoodTablewareBanquetLock(): AssistFoodTablewareBanquetReport {
  return {
    sceneLocationKo: "황궁 온실 다과회 테이블",
    tablewareLayoutRuleKo:
      "3단 실버 트레이는 테이블 중앙 축(X: 50%)에 고정하고, 찻잔 받침(Saucer)과 티스푼(우측 4시 방향) 위치를 전 컷 유지",
    liquidLevelProgressionKo:
      "1컷(만수위 85%) → 3컷(한 모금 음용 후 55%) → 5컷(잔 내려놓음 30%)으로 홍차 수위가 단조 감소(Monotonic Decrease)하도록 고정해 다음 컷에서 잔이 다시 가득 차는 역전 오류를 차단",
    cutleryHandRuleKo:
      "서양식 커틀러리 기준 오른손 나이프·왼손 포크 파지 규칙을 유지하며 찻잔 손잡이 방향(우측 3시)이 컷마다 뒤집히지 않도록 고정",
  };
}

export const AssistMirrorWaterWindowReflectionReportSchema = z.object({
  reflectiveSurfaceType: z.enum(["vanity-mirror", "rain-puddle-water", "night-window-glass"]),
  normalVectorLawRuleKo: z.string(),
  asymmetricFeatureReflectionKo: z.string(),
  fresnelOpacityPct: z.number(),
});

export type AssistMirrorWaterWindowReflectionReport = z.infer<
  typeof AssistMirrorWaterWindowReflectionReportSchema
>;

export function buildLocalMirrorWaterWindowReflectionLock(
  input: WebtoonProductionAssistInput = {},
): AssistMirrorWaterWindowReflectionReport {
  const protagonist = (input.protagonistName ?? "서진").trim() || "서진";
  return {
    reflectiveSurfaceType: "vanity-mirror",
    normalVectorLawRuleKo:
      "입사각과 반사각 일치 법칙에 따라 카메라가 피사체 등 뒤 대각선(35°)에 위치할 때 거울 속 시선이 정면 카메라가 아닌 실제 광학 반사 축을 향하도록 고정",
    asymmetricFeatureReflectionKo: `${protagonist}의 실제 해부학적 왼눈 흉터와 왼쪽 7:3 가르마가 거울 평면 대칭 변환(Plane Symmetry)에 의해 거울상 내부에서도 거울면 기준 동일 깊이·동일 측면에 맺히도록 검증`,
    fresnelOpacityPct: 78,
  };
}
