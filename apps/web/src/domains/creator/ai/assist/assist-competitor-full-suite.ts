/**
 * 작화 지시 9가지를 AI에 부탁하고 답을 정리한다. 답 형식과 기본 템플릿은 assist-competitor-full-suite-schemas.ts에 있다.
 * AI는 대본 글만 받으므로 모든 요청에 SCRIPT_ONLY_RULE을 붙이고, 비어 있는 답은 템플릿으로 메우지 않고 실패로 돌린다.
 */

import type Anthropic from "@anthropic-ai/sdk";
import type { z } from "zod";

import {
  ASSIST_DEFAULT_MODEL_ID,
  assistModelInfo,
  assistModelSupportsEffort,
  EMPTY_ASSIST_TOKEN_USAGE,
  estimateAssistCostUsd,
} from "@/shared/ai/assist/assist-models";
import { resolveAssistRequestModel } from "@/shared/ai/assist/assist-protocol";
import { resolveAssistRoute, type AssistRoute } from "@/shared/ai/assist/assist-route";
import { cleanSingleLineText } from "@/shared/ai/assist/assist-text";
import { assistParse } from "@/shared/ai/assist/assist-transport";
import { toAssistTokenUsage } from "@/shared/ai/assist/assist-usage-meter";

import {
  buildLocal3dHandHeadPoseAndLtRig,
  buildLocalActionWeaponMotionArcSmearLock,
  buildLocalBackgroundPerspectivePropScaleLock,
  buildLocalFoodTablewareBanquetLock,
  buildLocalMagicAuraElementalSigilLock,
  buildLocalMirrorWaterWindowReflectionLock,
  buildLocalSakugaMotionAndFacialMatrix,
  buildLocalScreenplayBeatAndLoraLock,
  buildLocalSketchToLineartLayerSplit,
  buildLocalSpeechBubbleTailOcclusionLock,
  buildLocalStyleTransferAndRelighting,
  buildLocalTurnaroundOrthographicSheetLock,
  buildLocalVehicleSteedCarriageHarnessLock,
  Assist3dHandHeadRigReportSchema,
  AssistActionWeaponMotionArcReportSchema,
  AssistBackgroundPerspectiveReportSchema,
  AssistFoodTablewareBanquetReportSchema,
  AssistMagicAuraElementalSigilReportSchema,
  AssistMirrorWaterWindowReflectionReportSchema,
  AssistSakugaMotionReportSchema,
  AssistScreenplayLoraBridgeReportSchema,
  AssistSketchToLineartReportSchema,
  AssistSpeechBubbleTailOcclusionReportSchema,
  AssistStyleTransferReportSchema,
  AssistTurnaroundOrthographicReportSchema,
  AssistVehicleSteedHarnessReportSchema,
  WEBTOON_STYLE_PRESETS,
  type Assist3dHandHeadRigReport,
  type AssistActionWeaponMotionArcReport,
  type AssistBackgroundPerspectiveReport,
  type AssistFoodTablewareBanquetReport,
  type AssistMagicAuraElementalSigilReport,
  type AssistMirrorWaterWindowReflectionReport,
  type AssistSakugaMotionReport,
  type AssistScreenplayLoraBridgeReport,
  type AssistSketchToLineartReport,
  type AssistSpeechBubbleTailOcclusionReport,
  type AssistStyleTransferReport,
  type AssistTurnaroundOrthographicReport,
  type AssistVehicleSteedHarnessReport,
  type CompetitorEngineExecutionMeta,
  type WebtoonStyleTransferPresetId,
} from "./assist-competitor-full-suite-schemas";
import {
  resolveCreatorTaskModelRoute,
  type AssistCreatorTaskId,
} from "./assist-creator-model-router";
import { estimateStructuredCostCapUsd } from "./assist-feature-cost-cap";
import { describeAssistScript, describeAssistStory, readCutNumber, SCRIPT_ONLY_RULE } from "./assist-script-context";
import {
  clampInt,
  type RunWebtoonProductionAssistOptions,
  type WebtoonProductionAssistInput,
} from "./assist-webtoon-production-schemas";

export {
  Assist3dHandHeadRigReportSchema, AssistActionWeaponMotionArcReportSchema,
  AssistBackgroundPerspectiveReportSchema, AssistFoodTablewareBanquetReportSchema,
  AssistMagicAuraElementalSigilReportSchema, AssistMirrorWaterWindowReflectionReportSchema,
  AssistSakugaMotionReportSchema, AssistScreenplayLoraBridgeReportSchema, AssistSketchToLineartReportSchema,
  AssistSpeechBubbleTailOcclusionReportSchema, AssistStyleTransferReportSchema,
  AssistTurnaroundOrthographicReportSchema, AssistVehicleSteedHarnessReportSchema, WEBTOON_STYLE_PRESETS,
  buildLocal3dHandHeadPoseAndLtRig, buildLocalActionWeaponMotionArcSmearLock,
  buildLocalBackgroundPerspectivePropScaleLock, buildLocalFoodTablewareBanquetLock,
  buildLocalMagicAuraElementalSigilLock, buildLocalMirrorWaterWindowReflectionLock,
  buildLocalSakugaMotionAndFacialMatrix, buildLocalScreenplayBeatAndLoraLock,
  buildLocalSketchToLineartLayerSplit, buildLocalSpeechBubbleTailOcclusionLock,
  buildLocalStyleTransferAndRelighting, buildLocalTurnaroundOrthographicSheetLock,
  buildLocalVehicleSteedCarriageHarnessLock,
} from "./assist-competitor-full-suite-schemas";
export type {
  Assist3dHandHeadRigReport, AssistActionWeaponMotionArcReport, AssistBackgroundPerspectiveReport,
  AssistFoodTablewareBanquetReport, AssistMagicAuraElementalSigilReport,
  AssistMirrorWaterWindowReflectionReport, AssistSakugaMotionReport, AssistScreenplayLoraBridgeReport,
  AssistSketchToLineartReport, AssistSpeechBubbleTailOcclusionReport, AssistStyleTransferReport,
  AssistTurnaroundOrthographicReport, AssistVehicleSteedHarnessReport, CompetitorEngineExecutionMeta,
  WebtoonStylePreset, WebtoonStyleTransferPresetId,
} from "./assist-competitor-full-suite-schemas";

const MAX_OUTPUT_TOKENS = 4_096;
/** 콘티 지시문에 한 줄로 들어가는 요약과, 컷 카드에 들어가는 안내의 글자 수. */
const MAX_SUMMARY_CHARS = 340;
const MAX_TIP_CHARS = 220;
const MAX_ANSWER_CUTS = 6;

function resolveActiveAssistRoute(
  explicit?: Pick<AssistRoute, "apiKey" | "revision" | "model"> | null,
): Pick<AssistRoute, "apiKey" | "revision" | "model"> | null {
  // 등록한 키가 없으면 관리형 경로(ToonStudio AI)가 돌아오므로 항상 실행할 경로가 있다.
  return explicit ?? resolveAssistRoute();
}

function clampPercent(value: number, fallback = 85): number {
  if (!Number.isFinite(value)) return fallback;
  if (value > 0 && value <= 1) return Math.round(value * 100);
  return Math.max(0, Math.min(100, Math.round(value)));
}

/** 소수점 한 자리까지 남기고 범위 안으로 맞춘다. */
function clampTenths(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.round(Math.max(min, Math.min(max, value)) * 10) / 10;
}

function summaryText(raw: string): string {
  return cleanSingleLineText(raw, MAX_SUMMARY_CHARS);
}

function tipText(raw: string): string {
  return cleanSingleLineText(raw, MAX_TIP_CHARS);
}

/** 컷 번호를 대본 번호 그대로 읽고, 한 화면에 보여 줄 만큼만 남긴다. */
function readCuts<TRaw extends { readonly cutNumber: number }, TCut extends object>(
  rawCuts: readonly TRaw[],
  read: (cut: TRaw) => TCut,
): (TCut & { cutNumber: number })[] {
  return rawCuts.slice(0, MAX_ANSWER_CUTS).map((cut, index) => ({
    cutNumber: readCutNumber(cut.cutNumber, index + 1),
    ...read(cut),
  }));
}

/** 같은 것을 두 번 답하면 처음 것만 남긴다. */
function uniqueBy<TItem>(items: readonly TItem[], keyOf: (item: TItem) => string): TItem[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    const key = keyOf(item);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function buildCompetitorPromptContext(
  input: WebtoonProductionAssistInput,
  directiveKo: string,
): string {
  return [
    ...describeAssistStory(input),
    ...describeAssistScript(input.scriptText),
    "",
    directiveKo,
  ].join("\n");
}

async function executeCompetitorEngine<T>(params: {
  readonly taskId: AssistCreatorTaskId;
  readonly input: WebtoonProductionAssistInput;
  readonly options: RunWebtoonProductionAssistOptions;
  readonly fallback: T;
  readonly systemPromptKo: string;
  readonly userDirectiveKo: string;
  readonly schema: z.ZodType<T>;
  /** 답에 쓸 내용이 없으면 null. 빈 곳을 템플릿으로 메우면 템플릿이 AI 결과로 보인다. */
  readonly normalize: (parsed: T, fallback: T) => T | null;
}): Promise<CompetitorEngineExecutionMeta<T>> {
  const templateResult = (modelUsed: string, fallbackReason: string): CompetitorEngineExecutionMeta<T> => ({
    report: params.fallback,
    source: "local-fallback",
    modelUsed,
    usage: EMPTY_ASSIST_TOKEN_USAGE,
    estimatedCostUsd: 0,
    fallbackReason,
  });

  const activeRoute = resolveActiveAssistRoute(params.options.route);
  if (!activeRoute) return templateResult("local-deterministic", "사용할 수 있는 AI가 없어요.");

  const taskRoute = resolveCreatorTaskModelRoute(params.taskId, {
    model: params.options.model as never,
  });
  const requestedModel = resolveAssistRequestModel(
    params.options.model ?? taskRoute.model,
    activeRoute.model || ASSIST_DEFAULT_MODEL_ID,
  );
  const request: Anthropic.MessageCreateParamsNonStreaming = {
    model: requestedModel,
    max_tokens: MAX_OUTPUT_TOKENS,
    system: [
      {
        type: "text",
        text: `${params.systemPromptKo}\n\n${SCRIPT_ONLY_RULE}`,
        cache_control: { type: "ephemeral" },
      },
    ],
    messages: [
      {
        role: "user",
        content: buildCompetitorPromptContext(params.input, params.userDirectiveKo),
      },
    ],
    ...(assistModelSupportsEffort(requestedModel) ? { output_config: { effort: "low" as const } } : {}),
  };

  try {
    const { message, parsed } = await assistParse(activeRoute, request, params.schema, {
      signal: params.options.signal,
      capUsd: estimateStructuredCostCapUsd({
        model: requestedModel,
        request,
        schema: params.schema,
      }),
      budgetOverride: params.options.budgetOverride,
    });
    const report = params.normalize(parsed, params.fallback);
    if (!report) return templateResult(requestedModel, "AI 답에 쓸 내용이 없어요. 다시 실행해 주세요.");
    const actualModel =
      assistModelInfo(message.model || requestedModel)?.id ?? (message.model || requestedModel);
    const usage = toAssistTokenUsage(message.usage);
    return {
      report,
      source: "claude-live",
      modelUsed: actualModel,
      usage,
      estimatedCostUsd: estimateAssistCostUsd(actualModel, usage)?.usd ?? 0,
    };
  } catch (err) {
    return templateResult(requestedModel, err instanceof Error ? err.message : "AI 호출 실패");
  }
}

export async function runAssistSketchToLineartLayerSplitter(
  input: WebtoonProductionAssistInput = {},
  options: RunWebtoonProductionAssistOptions = {},
): Promise<CompetitorEngineExecutionMeta<AssistSketchToLineartReport>> {
  return executeCompetitorEngine({
    taskId: "competitor:beluga-clipstudio-production",
    input,
    options,
    fallback: buildLocalSketchToLineartLayerSplit(input),
    systemPromptKo:
      "당신은 웹툰 선화를 맡은 작화 감독입니다. 폭 800px 캔버스를 기준으로 컷마다 바깥선과 안쪽 선의 굵기(px)를 정하고, " +
      "선화·그림자·밑색·배경 네 레이어를 어떻게 쌓을지 알려 주세요.",
    userDirectiveKo:
      "대본에서 선을 그리기 까다로운 컷을 최대 4개 골라 선 굵기와 선 정리 방법을 적고, " +
      "네 레이어(lineart, shadow, flat-color, background)의 혼합 모드와 불투명도를 한 번씩 적어 주세요.",
    schema: AssistSketchToLineartReportSchema,
    normalize: (parsed) => {
      const lineArtSummaryKo = summaryText(parsed.lineArtSummaryKo);
      const cutSpecs = readCuts(parsed.cutSpecs, (cut) => ({
        outerStrokePx: clampTenths(cut.outerStrokePx, 1, 20, 4),
        innerStrokePx: clampTenths(cut.innerStrokePx, 0.5, 12, 1.5),
        lineTipKo: tipText(cut.lineTipKo),
      }));
      if (!lineArtSummaryKo || cutSpecs.length === 0) return null;
      return {
        lineArtSummaryKo,
        layers: uniqueBy(parsed.layers, (layer) => layer.layerCode).map((layer) => ({
          ...layer,
          opacityPct: clampPercent(layer.opacityPct, 100),
          guideKo: tipText(layer.guideKo),
        })),
        cutSpecs,
      };
    },
  });
}

export async function runAssistStyleTransferAndRelightingDirector(
  input: WebtoonProductionAssistInput = {},
  options: RunWebtoonProductionAssistOptions & {
    readonly preferredPreset?: WebtoonStyleTransferPresetId;
  } = {},
): Promise<CompetitorEngineExecutionMeta<AssistStyleTransferReport>> {
  const presetId = options.preferredPreset ?? "rofan-watercolor-glow";
  const preset = WEBTOON_STYLE_PRESETS[presetId];
  return executeCompetitorEngine({
    taskId: "competitor:llamagen-manga-ai",
    input,
    options,
    fallback: buildLocalStyleTransferAndRelighting(input, presetId),
    systemPromptKo:
      "당신은 웹툰 채색 감독입니다. 작가가 고른 화풍에 맞춰 컷마다 빛 방향과 색을 정해 주세요. " +
      "같은 장소와 시간의 컷은 빛 방향을 똑같이 두세요. 색 없는 화풍이면 colorTemperatureKelvin은 null로 두고 " +
      "paletteHexes는 회색으로만 적으세요.",
    userDirectiveKo:
      `고른 화풍: ${preset.labelKo}. ${preset.guideKo}\n` +
      "대본에서 분위기가 서로 다른 컷을 최대 4개 골라 빛이 오는 쪽(lightSide), 빛 높이(lightHeight), 색온도(K), " +
      "대표 색(#RRGGBB 3~5개), 칠할 때 할 일을 적어 주세요.",
    schema: AssistStyleTransferReportSchema,
    normalize: (parsed) => {
      const styleSummaryKo = summaryText(parsed.styleSummaryKo);
      const cutDirectives = readCuts(parsed.cutDirectives, (cut) => ({
        lightSide: cut.lightSide,
        lightHeight: cut.lightHeight,
        colorTemperatureKelvin:
          preset.monochrome || cut.colorTemperatureKelvin === null
            ? null
            : clampInt(cut.colorTemperatureKelvin, 1800, 12000, 5600),
        paletteHexes: uniqueBy(
          cut.paletteHexes
            .map((hex) => hex.trim().toUpperCase())
            .filter((hex) => /^#[0-9A-F]{6}$/u.test(hex)),
          (hex) => hex,
        ).slice(0, 5),
        paintTipKo: tipText(cut.paintTipKo),
      }));
      if (!styleSummaryKo || cutDirectives.length === 0) return null;
      return { styleSummaryKo, characterKeepRuleKo: tipText(parsed.characterKeepRuleKo), cutDirectives };
    },
  });
}

export async function runAssistSakugaMotionAndFacialMatrixDirector(
  input: WebtoonProductionAssistInput = {},
  options: RunWebtoonProductionAssistOptions = {},
): Promise<CompetitorEngineExecutionMeta<AssistSakugaMotionReport>> {
  return executeCompetitorEngine({
    taskId: "competitor:llamagen-manga-ai",
    input,
    options,
    fallback: buildLocalSakugaMotionAndFacialMatrix(input),
    systemPromptKo:
      "당신은 웹툰 컷을 짧은 세로 영상으로 옮기는 연출가입니다. 표정은 눈썹·눈·입 모양으로 풀어 쓰고, " +
      "한 컷에는 카메라 움직임을 하나만 쓰세요.",
    userDirectiveKo:
      "대본에서 움직임을 넣기 좋은 컷을 최대 4개 골라 표정, 카메라 움직임(cameraMove), 길이(초), " +
      "9:16으로 자를 때 주의할 점을 적어 주세요. 대사가 있는 컷은 읽을 시간을 주세요.",
    schema: AssistSakugaMotionReportSchema,
    normalize: (parsed) => {
      const motionSummaryKo = summaryText(parsed.motionSummaryKo);
      const keyframes = readCuts(parsed.keyframes, (cut) => ({
        expressionTipKo: tipText(cut.expressionTipKo),
        cameraMove: cut.cameraMove,
        durationSec: clampTenths(cut.durationSec, 0.5, 15, 2.5),
        verticalCropTipKo: tipText(cut.verticalCropTipKo),
      }));
      return motionSummaryKo && keyframes.length > 0 ? { motionSummaryKo, keyframes } : null;
    },
  });
}

export async function runAssist3dHandHeadPoseAndLtRigDirector(
  input: WebtoonProductionAssistInput = {},
  options: RunWebtoonProductionAssistOptions = {},
): Promise<CompetitorEngineExecutionMeta<Assist3dHandHeadRigReport>> {
  return executeCompetitorEngine({
    taskId: "competitor:beluga-clipstudio-production",
    input,
    options,
    fallback: buildLocal3dHandHeadPoseAndLtRig(input),
    systemPromptKo:
      "당신은 인체 데생을 가르치는 작화 감독입니다. 3D 데생 인형의 각도를 정해 주세요. headPitchDeg는 위가 +, headYawDeg는 화면 오른쪽이 +, " +
      "headRollDeg는 시계 방향이 +입니다. foreshorteningRatio는 카메라에 가까운 손발을 몇 배로 크게 그릴지이고, 그대로 두려면 1입니다.",
    userDirectiveKo:
      "대본에서 손이나 고개를 그리기 어려운 컷을 최대 4개 골라 손 모양, 고개 각도, 앞으로 나온 손발의 크기, 그릴 때 주의할 점을 적어 주세요.",
    schema: Assist3dHandHeadRigReportSchema,
    normalize: (parsed) => {
      const poseSummaryKo = summaryText(parsed.poseSummaryKo);
      const cutRigs = readCuts(parsed.cutRigs, (cut) => ({
        handTipKo: tipText(cut.handTipKo),
        headPitchDeg: clampInt(cut.headPitchDeg, -75, 75, 0),
        headYawDeg: clampInt(cut.headYawDeg, -90, 90, 0),
        headRollDeg: clampInt(cut.headRollDeg, -45, 45, 0),
        foreshorteningRatio: clampTenths(cut.foreshorteningRatio, 1, 2.5, 1),
        drawingTipKo: tipText(cut.drawingTipKo),
      }));
      return poseSummaryKo && cutRigs.length > 0 ? { poseSummaryKo, cutRigs } : null;
    },
  });
}

export async function runAssistScreenplayBeatAndLoraLockBridge(
  input: WebtoonProductionAssistInput = {},
  options: RunWebtoonProductionAssistOptions = {},
): Promise<CompetitorEngineExecutionMeta<AssistScreenplayLoraBridgeReport>> {
  return executeCompetitorEngine({
    taskId: "competitor:onoma-kakaopage-ip",
    input,
    options,
    fallback: buildLocalScreenplayBeatAndLoraLock(input),
    systemPromptKo:
      "당신은 세로 스크롤 웹툰의 칸 연출가입니다. 컷마다 칸 모양을 정하고, 앞 컷과 똑같이 그려야 할 머리 모양·옷·소품을 짚어 주세요.",
    userDirectiveKo:
      "대본에서 흐름이 바뀌는 컷을 최대 4개 골라 칸 모양(panelLayout), 그 컷에서 일어나는 일, 앞 컷과 똑같이 그려야 할 것을 적어 주세요.",
    schema: AssistScreenplayLoraBridgeReportSchema,
    normalize: (parsed) => {
      const panelSummaryKo = summaryText(parsed.panelSummaryKo);
      const actionBeats = readCuts(parsed.actionBeats, (cut) => ({
        panelLayout: cut.panelLayout,
        beatSummaryKo: tipText(cut.beatSummaryKo),
        keepSameTipKo: tipText(cut.keepSameTipKo),
      }));
      return panelSummaryKo && actionBeats.length > 0 ? { panelSummaryKo, actionBeats } : null;
    },
  });
}

export async function runAssistTurnaroundOrthographicSheetDirector(
  input: WebtoonProductionAssistInput = {},
  options: RunWebtoonProductionAssistOptions = {},
): Promise<CompetitorEngineExecutionMeta<AssistTurnaroundOrthographicReport>> {
  return executeCompetitorEngine({
    taskId: "competitor:turnaround-orthographic-sheet-lock",
    input,
    options,
    fallback: buildLocalTurnaroundOrthographicSheetLock(input),
    systemPromptKo:
      "당신은 캐릭터 시트를 만드는 작화 감독입니다. 왼쪽과 오른쪽은 인물 기준입니다. 정면에서는 인물의 왼쪽이 화면 오른쪽에, " +
      "뒷모습에서는 화면 왼쪽에 옵니다. eyeLineYRatioPct와 pelvisLineYRatioPct는 정수리가 0, 발끝이 100입니다. " +
      "headToBodyRatio, eyeLineYRatioPct, pelvisLineYRatioPct는 다섯 방향에서 같게 두세요. " +
      "shoulderWidthHeadUnits는 머리 높이를 1로 잰 어깨너비이고, 옆모습에서는 몸통 두께입니다.",
    userDirectiveKo:
      "대본에서 가장 자주 나오는 인물 한 명을 골라 다섯 방향(front, three-quarter, left-side, right-side, back)마다 " +
      "몸 비율, 보이는 특징, 가려지는 특징, 그릴 때 주의할 점을 적어 주세요. 대본에 없는 외모는 '작가가 정할 항목'이라고 적으세요.",
    schema: AssistTurnaroundOrthographicReportSchema,
    normalize: (parsed) => {
      const characterName = cleanSingleLineText(parsed.characterName, 40);
      const turnaroundSummaryKo = summaryText(parsed.turnaroundSummaryKo);
      const views = uniqueBy(parsed.views, (view) => view.viewAngle).map((view) => ({
        viewAngle: view.viewAngle,
        headToBodyRatio: clampTenths(view.headToBodyRatio, 2, 9.5, 7.5),
        eyeLineYRatioPct: clampTenths(view.eyeLineYRatioPct, 3, 30, 6.7),
        shoulderWidthHeadUnits: clampTenths(view.shoulderWidthHeadUnits, 0.5, 3.2, 2),
        pelvisLineYRatioPct: clampTenths(view.pelvisLineYRatioPct, 38, 75, 50),
        visibleFeaturesKo: tipText(view.visibleFeaturesKo),
        hiddenFeaturesKo: tipText(view.hiddenFeaturesKo),
        drawingTipKo: tipText(view.drawingTipKo),
      }));
      return characterName && turnaroundSummaryKo && views.length > 0
        ? { characterName, turnaroundSummaryKo, views }
        : null;
    },
  });
}

export async function runAssistBackgroundPerspectivePropScaleDirector(
  input: WebtoonProductionAssistInput = {},
  options: RunWebtoonProductionAssistOptions = {},
): Promise<CompetitorEngineExecutionMeta<AssistBackgroundPerspectiveReport>> {
  return executeCompetitorEngine({
    taskId: "competitor:background-perspective-prop-scale-lock",
    input,
    options,
    fallback: buildLocalBackgroundPerspectivePropScaleLock(input),
    systemPromptKo:
      "당신은 웹툰 배경 감독입니다. 인물이 바닥에서 떠 보이지 않게 배경 원근을 정해 주세요. " +
      "horizonLineYRatioPct는 화면 맨 위가 0, 맨 아래가 100입니다.",
    userDirectiveKo:
      "대본에서 배경이 중요한 컷을 최대 4개 골라 소실점 수(vanishingPoints), 지평선 높이, 렌즈(mm), 인물이 바닥에 붙어 보이게 하는 법, " +
      "문·가구와 인물의 크기를 비교하는 법을 적어 주세요.",
    schema: AssistBackgroundPerspectiveReportSchema,
    normalize: (parsed) => {
      const perspectiveSummaryKo = summaryText(parsed.perspectiveSummaryKo);
      const cutLocks = readCuts(parsed.cutLocks, (cut) => ({
        vanishingPoints: cut.vanishingPoints,
        horizonLineYRatioPct: clampPercent(cut.horizonLineYRatioPct, 46),
        lensMm: clampInt(cut.lensMm, 14, 200, 35),
        groundTipKo: tipText(cut.groundTipKo),
        scaleTipKo: tipText(cut.scaleTipKo),
      }));
      return perspectiveSummaryKo && cutLocks.length > 0 ? { perspectiveSummaryKo, cutLocks } : null;
    },
  });
}

export async function runAssistSpeechBubbleTailOcclusionDirector(
  input: WebtoonProductionAssistInput = {},
  options: RunWebtoonProductionAssistOptions = {},
): Promise<CompetitorEngineExecutionMeta<AssistSpeechBubbleTailOcclusionReport>> {
  return executeCompetitorEngine({
    taskId: "competitor:speech-bubble-tail-occlusion-lock",
    input,
    options,
    fallback: buildLocalSpeechBubbleTailOcclusionLock(input),
    systemPromptKo:
      "당신은 웹툰 식자 감독입니다. 말풍선과 효과음이 얼굴과 손을 가리지 않을 자리를 정하고, 꼬리는 말하는 사람의 입 쪽으로 향하게 하세요. " +
      "말하는 사람이 없는 컷은 speakerName을 빈 글자로 두세요.",
    userDirectiveKo:
      "대본에서 말풍선 자리를 잡기 어려운 컷을 최대 4개 골라 말하는 사람, 말풍선 자리(bubblePlace), 효과음 자리(sfxPlace), " +
      "배치할 때 주의할 점을 적어 주세요.",
    schema: AssistSpeechBubbleTailOcclusionReportSchema,
    normalize: (parsed) => {
      const letteringSummaryKo = summaryText(parsed.letteringSummaryKo);
      const cutBubbleLocks = readCuts(parsed.cutBubbleLocks, (cut) => ({
        speakerName: cleanSingleLineText(cut.speakerName, 40),
        bubblePlace: cut.bubblePlace,
        sfxPlace: cut.sfxPlace,
        placementTipKo: tipText(cut.placementTipKo),
      }));
      return letteringSummaryKo && cutBubbleLocks.length > 0 ? { letteringSummaryKo, cutBubbleLocks } : null;
    },
  });
}

export async function runAssistActionWeaponMotionArcDirector(
  input: WebtoonProductionAssistInput = {},
  options: RunWebtoonProductionAssistOptions = {},
): Promise<CompetitorEngineExecutionMeta<AssistActionWeaponMotionArcReport>> {
  return executeCompetitorEngine({
    taskId: "competitor:action-weapon-motion-arc-smear-lock",
    input,
    options,
    fallback: buildLocalActionWeaponMotionArcSmearLock(),
    systemPromptKo:
      "당신은 웹툰 액션 연출가입니다. 힘의 방향이 컷 사이에서 뒤집히지 않게 이어 주세요. " +
      "directionKo는 '왼쪽 위에서 오른쪽 아래로'처럼 화면 기준으로 쓰고, smearStretchRatio는 잔상을 몇 배로 늘일지이며 잔상이 없으면 1입니다.",
    userDirectiveKo:
      "대본의 액션 장면을 준비(windup), 휘두르기(swing), 맞는 순간(impact), 여운(follow-through)으로 나눠 컷마다 힘의 방향, 잔상 길이, " +
      "그릴 때 할 일을 적어 주세요. 액션 장면이 없으면 cutArcs를 빈 배열로 두고, 요약에 액션 장면이 없다고 적으세요.",
    schema: AssistActionWeaponMotionArcReportSchema,
    normalize: (parsed) => {
      const actionSummaryKo = summaryText(parsed.actionSummaryKo);
      return actionSummaryKo
        ? {
            actionSummaryKo,
            cutArcs: readCuts(parsed.cutArcs, (cut) => ({
              actionPhase: cut.actionPhase,
              directionKo: cleanSingleLineText(cut.directionKo, 80),
              smearStretchRatio: clampTenths(cut.smearStretchRatio, 1, 3, 1),
              motionTipKo: tipText(cut.motionTipKo),
            })),
          }
        : null;
    },
  });
}

export async function runAssistVehicleSteedCarriageHarnessDirector(
  input: WebtoonProductionAssistInput = {},
  options: RunWebtoonProductionAssistOptions = {},
): Promise<CompetitorEngineExecutionMeta<AssistVehicleSteedHarnessReport>> {
  return executeCompetitorEngine({
    taskId: "production:vehicle-steed-carriage-harness-lock",
    input,
    options,
    fallback: buildLocalVehicleSteedCarriageHarnessLock(input),
    systemPromptKo:
      "당신은 웹툰 말(마필)·마차·차량 탑승 씬에서 기수와 탑승물의 인체 비례, 등자(Stirrup)·고삐(Reins)·운전석 핸들 방향 연속성을 감독하는 3D 에셋·작화 감독입니다.",
    userDirectiveKo:
      "위 에피소드에 등장하는 탑승물 명칭, 조향/고삐 방식, 등자·안장 접점 및 마구 증발 방지 규칙을 JSON으로 출력하세요.",
    schema: AssistVehicleSteedHarnessReportSchema,
    normalize: (parsed, fallback) => ({
      mountOrVehicleNameKo: cleanSingleLineText(parsed.mountOrVehicleNameKo, 120) || fallback.mountOrVehicleNameKo,
      steeringOrReinSide: parsed.steeringOrReinSide,
      stirrupAndSeatHeightAnchorKo: cleanSingleLineText(parsed.stirrupAndSeatHeightAnchorKo, 240) || fallback.stirrupAndSeatHeightAnchorKo,
      harnessContinuityRuleKo: cleanSingleLineText(parsed.harnessContinuityRuleKo, 240) || fallback.harnessContinuityRuleKo,
    }),
  });
}

export async function runAssistMagicAuraElementalSigilDirector(
  input: WebtoonProductionAssistInput = {},
  options: RunWebtoonProductionAssistOptions = {},
): Promise<CompetitorEngineExecutionMeta<AssistMagicAuraElementalSigilReport>> {
  return executeCompetitorEngine({
    taskId: "production:magic-aura-elemental-sigil-geometry-lock",
    input,
    options,
    fallback: buildLocalMagicAuraElementalSigilLock(input),
    systemPromptKo:
      "당신은 판타지·무협 웹툰의 마법진(Sigil) 다각형 기하 구조·룬 문자 링 수·오러/검기 코어 및 외곽 글로우 HEX 색온도를 고정하는 이펙트(VFX) 감독입니다.",
    userDirectiveKo:
      "시전자 이름, 마법진 다각형 꼭짓점 수, 내부 룬 링 수, 코어/외곽 HEX, 블렌드 모드 및 3D 평면 투영 일관성 규칙을 JSON으로 출력하세요.",
    schema: AssistMagicAuraElementalSigilReportSchema,
    normalize: (parsed, fallback) => ({
      casterName: cleanSingleLineText(parsed.casterName, 60) || fallback.casterName,
      sigilPolygonVertices: clampInt(parsed.sigilPolygonVertices, 3, 24, 8),
      innerRuneRingCount: clampInt(parsed.innerRuneRingCount, 1, 8, 3),
      coreGlowHex: cleanSingleLineText(parsed.coreGlowHex, 16) || fallback.coreGlowHex,
      outerRimAuraHex: cleanSingleLineText(parsed.outerRimAuraHex, 16) || fallback.outerRimAuraHex,
      blendLayerMode: parsed.blendLayerMode,
      sigilGeometryLockRuleKo: cleanSingleLineText(parsed.sigilGeometryLockRuleKo, 260) || fallback.sigilGeometryLockRuleKo,
    }),
  });
}

export async function runAssistFoodTablewareBanquetPropDirector(
  input: WebtoonProductionAssistInput = {},
  options: RunWebtoonProductionAssistOptions = {},
): Promise<CompetitorEngineExecutionMeta<AssistFoodTablewareBanquetReport>> {
  return executeCompetitorEngine({
    taskId: "production:food-tableware-banquet-prop-continuity",
    input,
    options,
    fallback: buildLocalFoodTablewareBanquetLock(),
    systemPromptKo:
      "당신은 로맨스판타지 다과회·현대 카페·만찬 씬에서 찻잔/와인잔의 음료 수위 단조 감소(Monotonic Decrease)와 커틀러리 좌우 파지 일관성을 감수하는 소품 감독입니다.",
    userDirectiveKo:
      "장소명, 테이블 식기 배치 규칙, 컷 진행에 따른 음료 수위 변화 규칙, 커틀러리 파지 규칙을 JSON으로 출력하세요.",
    schema: AssistFoodTablewareBanquetReportSchema,
    normalize: (parsed, fallback) => ({
      sceneLocationKo: cleanSingleLineText(parsed.sceneLocationKo, 100) || fallback.sceneLocationKo,
      tablewareLayoutRuleKo: cleanSingleLineText(parsed.tablewareLayoutRuleKo, 240) || fallback.tablewareLayoutRuleKo,
      liquidLevelProgressionKo: cleanSingleLineText(parsed.liquidLevelProgressionKo, 240) || fallback.liquidLevelProgressionKo,
      cutleryHandRuleKo: cleanSingleLineText(parsed.cutleryHandRuleKo, 220) || fallback.cutleryHandRuleKo,
    }),
  });
}

export async function runAssistMirrorWaterWindowReflectionDirector(
  input: WebtoonProductionAssistInput = {},
  options: RunWebtoonProductionAssistOptions = {},
): Promise<CompetitorEngineExecutionMeta<AssistMirrorWaterWindowReflectionReport>> {
  return executeCompetitorEngine({
    taskId: "production:mirror-water-window-reflection-axis-lock",
    input,
    options,
    fallback: buildLocalMirrorWaterWindowReflectionLock(input),
    systemPromptKo:
      "당신은 웹툰 거울·유리창·수면 반사 컷에서 입사각/반사각 법선 벡터와 비대칭 흉터·가르마의 평면 대칭(Plane Symmetry), 프레넬 반투명도를 감수하는 광학 연출 감독입니다.",
    userDirectiveKo:
      "반사 표면 종류, 법선 벡터 규칙, 비대칭 특징 반사 규칙, 프레넬 불투명도(%)를 JSON으로 출력하세요.",
    schema: AssistMirrorWaterWindowReflectionReportSchema,
    normalize: (parsed, fallback) => ({
      reflectiveSurfaceType: parsed.reflectiveSurfaceType,
      normalVectorLawRuleKo: cleanSingleLineText(parsed.normalVectorLawRuleKo, 240) || fallback.normalVectorLawRuleKo,
      asymmetricFeatureReflectionKo: cleanSingleLineText(parsed.asymmetricFeatureReflectionKo, 240) || fallback.asymmetricFeatureReflectionKo,
      fresnelOpacityPct: clampPercent(parsed.fresnelOpacityPct, 78),
    }),
  });
}
