import { useSyncExternalStore } from "react";

/**
 * 마지막 입력이 키보드였는지 포인터였는지를 `<html data-input-modality>`에 적는다.
 * 키보드로 연 창·패널·시트는 애니메이션 없이 바로 뜨고(0ms), 포인터로 연 것만
 * 출발점에서 짧게 들어온다. CSS 규칙(`:root[data-input-modality="keyboard"] …`)과
 * 프레이머 모션 패널이 이 값을 함께 읽는다.
 */
export type InputModality = "keyboard" | "pointer";

const ATTRIBUTE_KEY = "inputModality";
const listeners = new Set<() => void>();
let installCount = 0;

function root(): HTMLElement | null {
  return typeof document === "undefined" ? null : document.documentElement;
}

export function readInputModality(): InputModality {
  return root()?.dataset[ATTRIBUTE_KEY] === "keyboard" ? "keyboard" : "pointer";
}

/** 키보드 규칙이 길이를 0으로 줄여 바로 끝낸 CSS 진입 애니메이션들. */
function collapsedEntryAnimations(): Animation[] {
  if (typeof document.getAnimations !== "function") return [];
  return document
    .getAnimations()
    .filter((animation) => "animationName" in animation && animation.effect?.getTiming().duration === 0);
}

function write(next: InputModality) {
  const element = root();
  if (!element || element.dataset[ATTRIBUTE_KEY] === next) return;
  // 키보드로 연 창은 길이 0으로 이미 끝나 있다. pointer로 바뀌어 길이가 돌아오면 연 지 얼마 안 된 창은
  // 남은 구간을 다시 그리므로, 바뀐 길이를 읽게 한 뒤 끝 상태로 붙잡아 둔다.
  const collapsed = next === "pointer" ? collapsedEntryAnimations() : [];
  element.dataset[ATTRIBUTE_KEY] = next;
  if (collapsed.length > 0) {
    void getComputedStyle(element).animationDuration;
    for (const animation of collapsed) {
      if ((animation.effect?.getComputedTiming().progress ?? 1) < 1) animation.finish();
    }
  }
  for (const listener of listeners) listener();
}

const markKeyboard = () => write("keyboard");
const markPointer = () => write("pointer");

/** 앱 셸에서 한 번 건다. 여러 번 걸어도 리스너는 하나이며, 반환 함수로 푼다. */
export function installInputModalityTracking(): () => void {
  if (typeof document === "undefined") return () => {};
  installCount += 1;
  if (installCount === 1) {
    document.addEventListener("keydown", markKeyboard, true);
    document.addEventListener("pointerdown", markPointer, true);
  }
  return () => {
    installCount = Math.max(0, installCount - 1);
    if (installCount > 0) return;
    document.removeEventListener("keydown", markKeyboard, true);
    document.removeEventListener("pointerdown", markPointer, true);
  };
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useInputModality(): InputModality {
  return useSyncExternalStore(subscribe, readInputModality, () => "pointer");
}

/* ── 온디바이스 로컬 Web Speech (`processLocally`) 전용 감지·실행 ───────────── */

interface LocalSpeechRecognitionAlternative {
  readonly transcript: string;
}

interface LocalSpeechRecognitionResult {
  readonly isFinal: boolean;
  readonly 0?: LocalSpeechRecognitionAlternative;
}

interface LocalSpeechRecognitionEvent {
  readonly results: ArrayLike<LocalSpeechRecognitionResult>;
}

interface LocalSpeechRecognitionInstance {
  processLocally?: boolean;
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: LocalSpeechRecognitionEvent) => void) | null;
  onerror: ((event: { readonly error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

interface LocalSpeechRecognitionConstructor {
  new (): LocalSpeechRecognitionInstance;
  readonly prototype: { readonly processLocally?: boolean };
  readonly available?: (options: {
    readonly langs: readonly string[];
    readonly processLocally: true;
  }) => Promise<unknown>;
}

interface LocalVoiceSessionOptions {
  readonly locale: string;
  readonly host?: unknown;
  readonly onTranscript: (transcript: string, isFinal: boolean) => void;
  readonly onEnd?: () => void;
  readonly onError?: (code: string) => void;
}

export interface LocalVoiceSessionController {
  readonly stop: () => void;
  readonly abort: () => void;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function speechLanguageTag(locale: string): string {
  return locale.toLowerCase().startsWith("ko") ? "ko-KR" : "en-US";
}

function resolveLocalSpeechConstructor(host: unknown): LocalSpeechRecognitionConstructor | null {
  try {
    if (!isRecord(host)) return null;
    const candidate = host.SpeechRecognition ?? host.webkitSpeechRecognition;
    if (typeof candidate !== "function" || !isRecord(candidate.prototype)) return null;
    // fail-closed: `processLocally`를 지원하지 않는 클라우드 전용 Web Speech는 거부한다.
    if (!("processLocally" in candidate.prototype)) return null;
    return candidate as LocalSpeechRecognitionConstructor;
  } catch {
    return null;
  }
}

function isLocalAvailabilityReady(raw: unknown): boolean {
  const token = (
    isRecord(raw) && typeof raw.available === "string"
      ? raw.available
      : typeof raw === "string"
        ? raw
        : ""
  ).toLowerCase();
  return token === "available" || token === "readily";
}

function isUnsafeSpeechProbeEnvironment(host: unknown): boolean {
  if (!isRecord(host)) return true;
  if (host.isSecureContext === false) return true;
  const nav = host.navigator;
  if (!isRecord(nav)) return false;
  if (nav.webdriver === true) return true;
  const ua = typeof nav.userAgent === "string" ? nav.userAgent : "";
  return /HeadlessChrome/iu.test(ua);
}

/**
 * 브라우저가 클라우드 전송 없는 온디바이스 음성 인식(`processLocally`)을 지원하는지 확인한다.
 * 미지원이거나 클라우드 전용이면 `false`를 반환해 마이크 버튼을 완전히 숨긴다.
 * HeadlessChrome·WebDriver·비보안 컨텍스트에서는 Blink `available()` 렌더러 크래시를 막기 위해
 * 호출 없이 즉시 `false`로 닫는다.
 */
export async function probeLocalOnDeviceSpeechSupport(
  locale: string,
  host: unknown = globalThis,
): Promise<boolean> {
  if (isUnsafeSpeechProbeEnvironment(host)) return false;
  const Ctor = resolveLocalSpeechConstructor(host);
  if (!Ctor) return false;

  try {
    if (typeof Ctor.available === "function") {
      const status = await Ctor.available({
        langs: [speechLanguageTag(locale)],
        processLocally: true,
      });
      return isLocalAvailabilityReady(status);
    }

    const probe = new Ctor();
    probe.processLocally = true;
    const confirmed = probe.processLocally === true;
    try {
      probe.abort?.();
    } catch {
      /* 프로브 정리 오류 무시 */
    }
    return confirmed;
  } catch {
    return false;
  }
}

/**
 * `processLocally = true`를 강제한 뒤 온디바이스 로컬 음성 인식 세션을 시작한다.
 * 로컬 강제 설정이 유지되지 않으면 오디오 전송을 막기 위해 시작하지 않고 `null`을 반환한다.
 */
export function startLocalOnDeviceVoiceInput(
  options: LocalVoiceSessionOptions,
): LocalVoiceSessionController | null {
  const Ctor = resolveLocalSpeechConstructor(options.host ?? globalThis);
  if (!Ctor) return null;

  try {
    const recognition = new Ctor();
    recognition.processLocally = true;
    if (recognition.processLocally !== true) {
      return null;
    }

    recognition.lang = speechLanguageTag(options.locale);
    recognition.continuous = false;
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;

    recognition.onresult = (event) => {
      const parts: string[] = [];
      let isFinal = false;
      for (let i = 0; i < event.results.length; i += 1) {
        const result = event.results[i];
        const piece = result?.[0]?.transcript?.trim();
        if (piece) parts.push(piece);
        if (result?.isFinal) isFinal = true;
      }
      const transcript = parts.join(" ").trim();
      if (transcript) options.onTranscript(transcript, isFinal);
    };

    recognition.onerror = (event) => {
      options.onError?.(typeof event?.error === "string" ? event.error : "unknown");
    };

    recognition.onend = () => {
      options.onEnd?.();
    };

    recognition.start();

    return {
      stop: () => {
        try {
          recognition.stop();
        } catch {
          /* 중지 예외 무시 */
        }
      },
      abort: () => {
        try {
          recognition.abort();
        } catch {
          /* 중단 예외 무시 */
        }
      },
    };
  } catch {
    return null;
  }
}
