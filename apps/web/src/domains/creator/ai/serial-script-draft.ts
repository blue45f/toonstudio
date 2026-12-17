/**
 * 연재 스위트 대본 초안 — 줄거리를 콘티 디렉터가 읽는 "한 줄 = 한 컷" 대본 줄로 바꾸는 순수 로직.
 *
 * 이 모듈은 AI 호출 경로를 모른다. 호출은 주입받은 completer(기본: serial-script-draft-client가 감싼 무료 우선 서버 텍스트
 * AI 경로)로만 나가고, 사용자가 버튼을 눌렀을 때만 호출된다. 프롬프트와 응답 해석은 시나리오 장면 코덱
 * (workspace/scenario-scenes)을 그대로 쓴다(새 프롬프트·스키마를 만들지 않는다. 개인 정보 가리기도 코덱이 한다).
 * 코덱은 다른 AI 경로(studio-ai-client·studio-comic-draft-planning)처럼 요청할 때 loadOptionalStudioAiCodec으로 불러온다.
 * 값을 정적으로 import 하면 코덱이 스위트 청크에 묶여 지연 로딩 경계가 깨지므로 타입만 `import type`으로 가져온다.
 *
 * 안전 규칙
 * - 결과는 미리보기용 초안이다. 대본에 넣는 일은 화면이 사용자의 "붙이기" 클릭으로만 하고, 항상 기존 대본 끝에 붙인다.
 * - 어떤 실패(입력 없음·코덱 불러오기·네트워크·로그인·한도·형식 오류·취소)도 throw 하지 않고 값으로 돌려준다.
 */
import type { AiRecoveryCode } from "@/shared/ai/ai-recovery-code";

import type { ScenarioScenesPlan } from "../workspace/scenario-scenes";

import { loadOptionalStudioAiCodec } from "./studio-ai-optional-codec";

export interface SerialScriptDraftRequest {
  readonly system: string;
  readonly user: string;
  /** 서버 멱등 키 규격(영숫자로 시작, 16~128자, 영숫자·._:-)을 만족하는 요청 식별자. */
  readonly operationId: string;
}

export type SerialScriptDraftCompletion =
  | { readonly ok: true; readonly data: { readonly content: string; readonly provider: string; readonly model: string } }
  | { readonly ok: false; readonly code: AiRecoveryCode; readonly error: string };

/** 무료 우선 서버 텍스트 AI 경로를 감싼 호출자. 시험에서는 가짜를 주입한다. */
export type SerialScriptDraftCompleter = (
  request: SerialScriptDraftRequest,
  signal?: AbortSignal,
) => Promise<SerialScriptDraftCompletion>;

/** 실패 `error`는 호출자가 이미 현지화한 문구일 때만 담긴다(없으면 화면이 자기 문구를 쓴다). */
export type SerialScriptDraftOutcome =
  | { readonly ok: true; readonly lines: readonly string[]; readonly provider: string; readonly model: string }
  | { readonly ok: false; readonly code: AiRecoveryCode | "cancelled"; readonly error?: string };

export const SERIAL_SCRIPT_DRAFT_MAX_LINES = 12;
export const SERIAL_SCRIPT_DRAFT_MAX_LINE_LENGTH = 160;
const SPEECH_MAX_LENGTH = 80;

/** 콘티 디렉터(studio-ai-storyboard-director)의 화자 줄 규칙과 같다: 이름 1~20자 + 콜론 + 대사. */
const SPEAKER_LINE_PATTERN = /^\s*([^:：\n(["“]{1,20})[:：]\s*(.+)$/u;

function cleanScriptText(value: string): string {
  return value
    .replace(/`+/gu, " ")
    .replace(/\*\*/gu, "")
    .replace(/^\s*(?:#{1,6}\s+|[-*•]\s+|\d{1,3}[.)]\s+)/u, "")
    .replace(/\s+/gu, " ")
    .trim();
}

function clip(value: string, maxLength: number): string {
  const chars = Array.from(value);
  return chars.length > maxLength ? `${chars.slice(0, maxLength - 1).join("").trimEnd()}…` : value;
}

function firstSpeakerLine(dialogue: string): { readonly name: string; readonly speech: string } | null {
  for (const raw of dialogue.split(/\n+/u)) {
    const match = SPEAKER_LINE_PATTERN.exec(cleanScriptText(raw));
    const name = match?.[1]?.trim() ?? "";
    const speech = (match?.[2] ?? "").replace(/["“”]/gu, "").trim();
    if (name && speech) return { name, speech };
  }
  return null;
}

/**
 * 장면마다 한 줄. 화자 대사가 있으면 `이름: "대사" (장면 요약)`, 없으면 장면 요약(없으면 그림 묘사·첫 지문 줄).
 * 이름을 줄 맨 앞에 두는 것은 콘티 디렉터가 줄 머리의 `이름:`을 화자로, 따옴표 안을 말풍선으로, 나머지를 그림 묘사로
 * 읽기 때문이다. 줄당 160자·최대 12줄로 자르고 마크다운 기호와 번호 머리를 뺀다.
 */
export function scenarioScenesToScriptLines(plan: ScenarioScenesPlan): string[] {
  const lines: string[] = [];
  for (const scene of plan.scenes) {
    if (lines.length >= SERIAL_SCRIPT_DRAFT_MAX_LINES) break;
    const base = cleanScriptText(scene.summary ?? "") || cleanScriptText(scene.imagePrompt);
    const speaker = firstSpeakerLine(scene.dialogue);
    let line: string;
    if (speaker) {
      const head = `${speaker.name}: "${clip(speaker.speech, SPEECH_MAX_LENGTH)}"`;
      const room = SERIAL_SCRIPT_DRAFT_MAX_LINE_LENGTH - Array.from(head).length - 3;
      line = base && room > 1 ? `${head} (${clip(base, room)})` : head;
    } else {
      const fallback = scene.dialogue.split(/\n+/u).map(cleanScriptText).find(Boolean) ?? "";
      line = clip(base || fallback, SERIAL_SCRIPT_DRAFT_MAX_LINE_LENGTH);
    }
    if (line) lines.push(line);
  }
  return lines;
}

/** 기존 대본 뒤에 줄을 붙인다. 기존 글자는 끝 공백만 정리하고 그대로 앞에 둔다. */
export function appendScriptDraft(current: string, lines: readonly string[]): string {
  const addition = lines.join("\n");
  const kept = current.trimEnd();
  return kept ? `${kept}\n${addition}` : addition;
}

/** 서버 멱등 키 규격(영숫자로 시작, 16~128자)을 만족하는 요청 식별자. */
export function createSerialScriptDraftOperationId(): string {
  const entropy = globalThis.crypto?.randomUUID?.()
    ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
  return `serial-script-${entropy}`.slice(0, 120);
}

export interface RequestSerialScriptDraftOptions {
  readonly complete: SerialScriptDraftCompleter;
  readonly signal?: AbortSignal;
  readonly createOperationId?: () => string;
  /** 시험 주입용. 없으면 요청할 때 장면 코덱(workspace/scenario-scenes)을 동적으로 불러온다. */
  readonly importScenarioCodec?: () => Promise<typeof import("../workspace/scenario-scenes")>;
}

const importScenarioScenesCodec = (): Promise<typeof import("../workspace/scenario-scenes")> => import("../workspace/scenario-scenes");

/** 버튼을 눌렀을 때 한 번 호출한다. 실패해도 예외 없이 결과 값으로 돌려준다. */
export async function requestSerialScriptDraft(
  plot: string,
  options: RequestSerialScriptDraftOptions,
): Promise<SerialScriptDraftOutcome> {
  const story = plot.trim();
  if (!story) return { ok: false, code: "invalid_input" };
  if (options.signal?.aborted) return { ok: false, code: "cancelled" };
  // 입력 확인을 마친 뒤에만 장면 코덱을 불러온다. 코덱 내려받기만 한 번 다시 시도하고, 그동안 AI는 부르지 않는다.
  let scenarioCodec: typeof import("../workspace/scenario-scenes");
  try {
    scenarioCodec = await loadOptionalStudioAiCodec(options.importScenarioCodec ?? importScenarioScenesCodec, options.signal);
  } catch (error) {
    if (options.signal?.aborted) return { ok: false, code: "cancelled" };
    // 시간 초과는 불러오기 도구가 이미 현지화한 문구를 그대로 보여 준다(AI 연결 실패로 안내하지 않는다).
    // 그 밖의 청크 실패 원문은 현지화되지 않은 영어라 넘기지 않고 화면 문구를 쓴다.
    if (error instanceof Error && error.name === "TimeoutError" && error.message) {
      return { ok: false, code: "network_error", error: error.message };
    }
    return { ok: false, code: "network_error" };
  }
  const { buildScenarioScenesPrompt, parseScenarioScenesResponse } = scenarioCodec;
  const prompt = buildScenarioScenesPrompt(story);
  let result: SerialScriptDraftCompletion;
  try {
    result = await options.complete(
      {
        system: prompt.system,
        user: prompt.user,
        operationId: (options.createOperationId ?? createSerialScriptDraftOperationId)(),
      },
      options.signal,
    );
  } catch {
    return { ok: false, code: options.signal?.aborted ? "cancelled" : "network_error" };
  }
  if (options.signal?.aborted) return { ok: false, code: "cancelled" };
  if (!result.ok) return { ok: false, code: result.code, error: result.error };
  const parsed = parseScenarioScenesResponse(result.data.content);
  const lines = parsed.ok ? scenarioScenesToScriptLines(parsed.data) : [];
  if (lines.length === 0) return { ok: false, code: "parse_error" };
  return { ok: true, lines, provider: result.data.provider, model: result.data.model };
}
