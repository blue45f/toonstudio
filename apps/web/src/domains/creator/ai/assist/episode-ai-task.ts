/**
 * 콘티 대본을 AI에 보내 정해진 모양의 답을 받는 틀. 연재 점검과 이 화로 만들기가 함께 쓴다.
 *
 * AI가 답하기 전에 보여 줄 예시를 두지 않는다. 예시는 작가의 인물을 두고 내린 판정처럼 읽히고 대본에도 들어간다.
 */
import {
  ASSIST_DEFAULT_MODEL_ID,
  assistModelInfo,
  assistModelSupportsEffort,
  estimateAssistCostUsd,
  type AssistTokenUsage,
} from "@/shared/ai/assist/assist-models";
import { resolveAssistRequestModel } from "@/shared/ai/assist/assist-protocol";
import { resolveAssistRoute } from "@/shared/ai/assist/assist-route";
import { cleanSingleLineText } from "@/shared/ai/assist/assist-text";
import { AssistBudgetError, assistParse } from "@/shared/ai/assist/assist-transport";
import { toAssistTokenUsage } from "@/shared/ai/assist/assist-usage-meter";
import { UserAiTransportError } from "@/shared/ai/user-ai-transport-error";

import { resolveCreatorTaskModelRoute, type AssistCreatorTaskId } from "./assist-creator-model-router";
import { estimateStructuredCostCapUsd } from "./assist-feature-cost-cap";
import { describeAssistScript, describeAssistStory } from "./assist-script-context";
import { cutSceneId, type CutDirection } from "./script-cut-directions";
import { readScriptCuts, unwrapQuotes, writeScriptCut } from "./script-cut-lines";

import type { WebtoonProductionAssistInput } from "./assist-webtoon-production-schemas";
import type { AiRecoveryCode } from "@/shared/ai/ai-recovery-code";
import type Anthropic from "@anthropic-ai/sdk";
import type { z } from "zod";

export type EpisodeCopy = readonly [ko: string, en: string];

export interface EpisodeDetail {
  readonly label: EpisodeCopy;
  readonly text: string;
}

/** 색 이름표와 `#RRGGBB` 색 코드. */
export interface EpisodeColor {
  readonly label: EpisodeCopy;
  readonly hex: string;
}

export interface EpisodeCard {
  /** 컷과 상관없는 글이면 비운다. */
  readonly cutNumber?: number;
  /** 두 컷을 견준 카드면 앞 컷 번호. */
  readonly previousCutNumber?: number;
  /** 카드가 다루는 인물이나 물건의 이름. */
  readonly name?: string;
  readonly tag?: EpisodeCopy;
  /** 그대로 복사해 쓸 글. */
  readonly text?: string;
  /** 대본 끝에 이어 붙일 한 줄. 붙이면 새 마지막 컷이 된다. */
  readonly newCut?: string;
  readonly details: readonly EpisodeDetail[];
  readonly colors?: readonly EpisodeColor[];
  /** 그 컷에 적어 콘티에 반영할 샷이나 효과음. */
  readonly direction?: CutDirection;
  /** AI가 읽은 그 컷의 글. 답을 받은 뒤 앞에 컷이 늘어도 같은 컷에 연출을 넣는다. */
  readonly sceneId?: string;
  /** 대본에 적힌 대사. 고쳐 쓴 대사를 넣을 컷을 찾는 데 쓴다. */
  readonly originalLine?: string;
  readonly rewrites?: readonly EpisodeDetail[];
  /** 대본에 메모로 넣을 할 일. 컷 번호는 화면이 붙인다. */
  readonly stageLine?: string;
}

export interface EpisodeReport {
  readonly summary: string;
  readonly details: readonly EpisodeDetail[];
  readonly cards: readonly EpisodeCard[];
}

export interface EpisodeTaskResult {
  readonly ok: true;
  readonly report: EpisodeReport;
  readonly modelUsed: string;
  readonly usage: AssistTokenUsage;
  readonly estimatedCostUsd: number;
}

/** `message`는 앱이 쓴 설명일 때만 담는다. */
export interface EpisodeTaskFailure {
  readonly ok: false;
  readonly code: AiRecoveryCode;
  readonly message?: string;
}

export interface EpisodeTask<Id extends string = string> {
  readonly id: Id;
  readonly label: EpisodeCopy;
  readonly note: EpisodeCopy;
  readonly about: EpisodeCopy;
  readonly run: (input: WebtoonProductionAssistInput, signal?: AbortSignal) => Promise<EpisodeTaskResult | EpisodeTaskFailure>;
}

/** 화면에서 이름을 붙여 묶어 보여 주는 항목들. */
export interface EpisodeTaskGroup<Id extends string = string> {
  readonly label: EpisodeCopy;
  readonly tasks: readonly EpisodeTask<Id>[];
}

interface EpisodeTaskDefinition<Id extends string, T> extends Omit<EpisodeTask<Id>, "run"> {
  readonly task: AssistCreatorTaskId;
  readonly role: string;
  readonly ask: readonly string[];
  readonly schema: z.ZodType<T>;
  readonly read: (reply: T) => EpisodeReport;
}

const MAX_OUTPUT_TOKENS = 4_000;
const MAX_CARDS = 4;
const MAX_NAME_CHARS = 40;
export const MAX_EPISODE_TEXT_CHARS = 400;

export const detail = (ko: string, en: string, text: string): EpisodeDetail => ({ label: [ko, en], text });

/** 숫자에 단위를 붙인다. 범위를 벗어난 값은 고쳐 쓰지 않고 뺀다. */
export function measure(value: number, min: number, max: number, unit = ""): string {
  return value >= min && value <= max ? `${Math.round(value * 100) / 100}${unit}` : "";
}

/** 대사만 남긴다. AI가 이름이나 따옴표를 붙여 보내기도 한다. */
export function readSpokenText(line: string, speaker: string): string {
  const text = cleanSingleLineText(line, MAX_EPISODE_TEXT_CHARS);
  const isNamed = speaker && [":", "："].some((colon) => text.startsWith(speaker + colon));
  return unwrapQuotes(isNamed ? text.slice(speaker.length + 1) : text);
}

/** AI가 나눠 보낸 장면, 말한 사람, 대사를 대본의 한 컷으로 적는다. 셋 다 비었으면 빈 글이다. */
export function writeReplyCut(reply: Readonly<Record<"scene" | "speaker" | "line", string>>): string {
  const speaker = cleanSingleLineText(reply.speaker, MAX_NAME_CHARS);
  return writeScriptCut({ scene: cleanSingleLineText(reply.scene, 200), speaker, line: readSpokenText(reply.line, speaker) });
}

const tidyText = (text: string) => cleanSingleLineText(text, MAX_EPISODE_TEXT_CHARS);

function tidyDetails(details: readonly EpisodeDetail[]): EpisodeDetail[] {
  return details.map(({ label, text }) => ({ label, text: tidyText(text) })).filter(({ text }) => text);
}

/** 색 코드가 아닌 값은 다른 색으로 채우지 않고 뺀다. */
const tidyColors = (colors: readonly EpisodeColor[]) =>
  colors.map(({ label, hex }) => ({ label, hex: hex.trim().toUpperCase() })).filter(({ hex }) => /^#[\dA-F]{6}$/u.test(hex));

function tidyCard({ previousCutNumber, ...card }: EpisodeCard, cuts: readonly string[]): EpisodeCard {
  const { cutNumber = 0, name, text, colors, direction, rewrites, stageLine } = card;
  return {
    ...card,
    ...(previousCutNumber && cuts[previousCutNumber - 1] !== undefined && previousCutNumber < cutNumber ? { previousCutNumber } : {}),
    ...(name === undefined ? {} : { name: cleanSingleLineText(name, MAX_NAME_CHARS) }),
    // 퀴즈의 보기처럼 줄을 나눈 글은 나눈 채로 둔다.
    ...(text === undefined ? {} : { text: text.split("\n").map(tidyText).filter(Boolean).join("\n") }),
    details: tidyDetails(card.details),
    ...(colors ? { colors: tidyColors(colors) } : {}),
    ...(direction ? { sceneId: cutSceneId(cuts[cutNumber - 1]!) } : {}),
    ...(rewrites ? { rewrites: tidyDetails(rewrites) } : {}),
    ...(stageLine === undefined ? {} : { stageLine: tidyText(stageLine) }),
  };
}

/** 화면에 쓸 만큼만 남긴다. 대본에 없는 컷을 가리킨 카드는 엉뚱한 컷에 메모를 붙이므로 뺀다. */
function tidyReport(report: EpisodeReport, cuts: readonly string[]): EpisodeReport {
  return {
    summary: tidyText(report.summary),
    details: tidyDetails(report.details),
    cards: report.cards
      .filter((card) => card.cutNumber === undefined || cuts[card.cutNumber - 1] !== undefined)
      .map((card) => tidyCard(card, cuts))
      .filter((card) => card.text !== "" && card.newCut !== "")
      .slice(0, MAX_CARDS),
  };
}

function describeFailure(error: unknown, isManaged: boolean): EpisodeTaskFailure {
  if (error instanceof AssistBudgetError) return { ok: false, code: "not_configured", message: error.message };
  if (!(error instanceof UserAiTransportError)) return { ok: false, code: "network_error" };
  // authentication은 ToonStudio AI에 로그인하지 않았을 때도, 내 키가 거절당했을 때도 온다.
  const code = error.code === "authentication" ? (isManaged ? "login_required" : "not_configured")
    : error.code === "all-free-exhausted" ? "free_exhausted"
      : error.code === "not-configured" ? "not_configured" : "http_error";
  return { ok: false, code, message: error.message };
}

async function requestTask<Id extends string, T>(
  definition: EpisodeTaskDefinition<Id, T>,
  rules: string,
  input: WebtoonProductionAssistInput,
  signal?: AbortSignal,
): Promise<EpisodeTaskResult | EpisodeTaskFailure> {
  const { task, role, ask, schema, read } = definition;
  const route = resolveAssistRoute();
  const model = resolveAssistRequestModel(resolveCreatorTaskModelRoute(task).model, route.model || ASSIST_DEFAULT_MODEL_ID);
  const request: Anthropic.MessageCreateParamsNonStreaming = {
    model,
    max_tokens: MAX_OUTPUT_TOKENS,
    system: [{ type: "text", text: `${role}\n${rules}`, cache_control: { type: "ephemeral" } }],
    messages: [{ role: "user", content: [...describeAssistStory(input), ...describeAssistScript(input.scriptText), "", ...ask].join("\n") }],
    ...(assistModelSupportsEffort(model) ? { output_config: { effort: "low" as const } } : {}),
  };
  try {
    const { message, parsed } = await assistParse(route, request, schema, {
      signal,
      capUsd: estimateStructuredCostCapUsd({ model, request, schema }),
    });
    const report = tidyReport(read(parsed), readScriptCuts(input.scriptText ?? ""));
    if (!report.summary && report.cards.length === 0) return { ok: false, code: "parse_error" };
    const actualModel = message.model || model;
    const usage = toAssistTokenUsage(message.usage);
    return {
      ok: true,
      report,
      modelUsed: assistModelInfo(actualModel)?.id ?? actualModel,
      usage,
      estimatedCostUsd: estimateAssistCostUsd(actualModel, usage)?.usd ?? 0,
    };
  } catch (error) {
    return describeFailure(error, route.managed === true);
  }
}

/** 같은 규칙을 함께 쓰는 항목을 만드는 함수를 돌려준다. */
export function episodeTaskFactory<Id extends string>(rules: string) {
  return <T>(definition: EpisodeTaskDefinition<Id, T>): EpisodeTask<Id> => {
    const { id, label, note, about } = definition;
    return { id, label, note, about, run: (input, signal) => requestTask(definition, rules, input, signal) };
  };
}
