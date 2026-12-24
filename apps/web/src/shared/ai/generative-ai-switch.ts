// «생성형 AI 쓰기» 설정. AI를 쓰지 않기로 계약했거나 공모전에 내는 작가가 끈다.
//
// 쓰는 법
// - 화면 안: `const on = useGenerativeAiOn()`. 화면 밖: `isGenerativeAiOn()`.
// - 돈이 들거나 기록을 남기는 일은 기록하기 전에 `assertGenerativeAiOn()`을 부른다.
//   요청은 `generative-ai-request-gate.ts`가 막지만, 기록까지 되돌려 주지는 않는다.
// - 실패를 받은 쪽은 `isGenerativeAiOffError(error)`로 «꺼 두어서»인지 확인한다. 이때 요청은 나가지 않았다.
// - 답을 기다리거나 모델을 돌리는 일은 `generativeAiOffSignal(원래 신호)`를 넘기면 끄는 순간 멈춘다.
// - AI 대신 규칙으로 답했으면 `generativeAiOffRuleNotice()`로 이유를 알린다.
// - 메뉴와 목록의 입구는 `generative-ai-entrances.ts`의 `mayShowEntrance(명령 id 또는 주소)`로 거른다.
// - 단추나 구역 하나는 `data-generative-ai-part` 속성을 붙이면 꺼져 있을 때 CSS(globals.css)가 감춘다.
//
// 이 파일은 첫 묶음에 없다. 머리말처럼 처음부터 있는 화면은 이 파일을 부르지 말고 위의 속성을 붙인다.
//
// 앱 설정이나 AI 키 저장소에 넣지 않는다. 그쪽에는 초기화와 가져오기가 있어 꺼 둔 AI가 말없이 켜질 수 있다.

import { useSyncExternalStore } from "react";

import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";

import { GENERATIVE_AI_STORAGE_KEY, readStoredGenerativeAi } from "./generative-ai-stored-choice";

export const GENERATIVE_AI_OFF_CODE = "GENERATIVE_AI_OFF";

export function generativeAiOffMessage(): string {
  return translateBilingualPair(
    "generativeAiSwitch",
    "생성형 AI를 꺼 두었어요. 다시 쓰려면 AI 설정에서 켜 주세요.",
    "Generative AI is turned off. Turn it on in AI settings to use it again.",
  );
}

/** AI 대신 정해진 규칙으로 답했을 때, 연결이 안 돼서가 아니라 꺼 두어서라고 알리는 말. */
export function generativeAiOffRuleNotice(): string {
  return translateBilingualPair(
    "generativeAiSwitch",
    "생성형 AI를 꺼 두어서 규칙으로 정리했어요.",
    "Generative AI is turned off, so this was made with fixed rules.",
  );
}

/** 작가가 꺼 두어서 하지 않은 일. 네트워크나 키의 실패가 아니다. */
export class GenerativeAiOffError extends Error {
  readonly code = GENERATIVE_AI_OFF_CODE;

  constructor() {
    super(generativeAiOffMessage());
    this.name = "GenerativeAiOffError";
  }
}

/** 다른 오류로 감싸였거나 서버 응답 모양으로 돌아온 거절도 알아본다. */
export function isGenerativeAiOffError(error: unknown): boolean {
  let current = error;
  for (let depth = 0; depth < 6 && typeof current === "object" && current !== null; depth += 1) {
    if ("code" in current && current.code === GENERATIVE_AI_OFF_CODE) return true;
    current = "cause" in current ? current.cause : null;
  }
  return false;
}

function store(next: boolean): boolean {
  const value = next ? "on" : "off";
  try {
    localStorage.setItem(GENERATIVE_AI_STORAGE_KEY, value);
    return localStorage.getItem(GENERATIVE_AI_STORAGE_KEY) === value;
  } catch {
    return next && forgetStored();
  }
}

/** 공간이 없어 켠 값을 적지 못했을 때 옛 «꺼짐»을 지운다. 값이 없으면 켜짐이다. */
function forgetStored(): boolean {
  try {
    localStorage.removeItem(GENERATIVE_AI_STORAGE_KEY);
    return true;
  } catch {
    return false;
  }
}

const listeners = new Set<() => void>();
let on = readStoredGenerativeAi() ?? true;
let offController = new AbortController();

function markDocument(): void {
  if (typeof document === "undefined") return;
  if (on) document.documentElement.removeAttribute("data-generative-ai");
  else document.documentElement.setAttribute("data-generative-ai", "off");
}

function apply(next: boolean): void {
  if (next === on) return;
  on = next;
  markDocument();
  if (on) offController = new AbortController();
  else offController.abort(new GenerativeAiOffError());
  for (const listener of [...listeners]) listener();
}

export function isGenerativeAiOn(): boolean {
  return on;
}

/** 이 탭에는 바로 적용한다. 이 브라우저에 저장하지 못했으면 false를 돌려준다. */
export function setGenerativeAiOn(next: boolean): boolean {
  const saved = store(next);
  apply(next);
  return saved;
}

export function subscribeGenerativeAi(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function useGenerativeAiOn(): boolean {
  return useSyncExternalStore(subscribeGenerativeAi, isGenerativeAiOn, isGenerativeAiOn);
}

/**
 * 끄는 순간 `GenerativeAiOffError`를 이유로 울린다. 다시 켜면 새 신호가 되므로 쓸 때마다 받아 간다.
 * 부른 쪽의 신호를 주면 둘 중 먼저 울린 쪽의 이유로 울린다. `AbortSignal.any`가 없는 브라우저에서도 그렇다.
 */
export function generativeAiOffSignal(caller?: AbortSignal | null): AbortSignal {
  const off = offController.signal;
  if (!caller) return off;
  if (typeof AbortSignal.any === "function") return AbortSignal.any([caller, off]);
  const controller = new AbortController();
  for (const signal of [caller, off]) {
    if (signal.aborted) controller.abort(signal.reason);
    else signal.addEventListener("abort", () => { controller.abort(signal.reason); }, { once: true });
  }
  return controller.signal;
}

export function assertGenerativeAiOn(): void {
  if (!on) throw new GenerativeAiOffError();
}

markDocument();
if (!on) offController.abort(new GenerativeAiOffError());

if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
  window.addEventListener("storage", (event) => {
    if (event.key === GENERATIVE_AI_STORAGE_KEY && event.newValue !== null) apply(event.newValue === "on");
  });
  // 뒤로 가기로 되살아난 화면은 멈춰 있던 동안 다른 탭에서 끈 것을 듣지 못했다. 저장소를 비운 것은 켜라는 뜻이 아니다.
  window.addEventListener("pageshow", (event) => { if (event.persisted) apply(readStoredGenerativeAi() ?? on); });
}
