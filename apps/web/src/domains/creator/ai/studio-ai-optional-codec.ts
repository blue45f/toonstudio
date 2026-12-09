import { aiErrorText } from "./studio-ai-error-i18n";

export function isAbortError(error: unknown): boolean {
  return Boolean(error && typeof error === "object" && "name" in error && error.name === "AbortError");
}

function createStudioAiAbortError(): Error {
  const error = new Error("The Studio AI operation was aborted.");
  error.name = "AbortError";
  return error;
}

/** 순수 프롬프트 모듈만 한 번 재시도한다. 모델 요청은 반복하지 않으며 취소·시간 제한을 지킨다. */
function importOptionalStudioAiCodec<T>(importCodec: () => Promise<T>, signal?: AbortSignal): Promise<T> {
  if (signal?.aborted) return Promise.reject(createStudioAiAbortError());
  return new Promise<T>((resolve, reject) => {
    const cleanup = () => {
      globalThis.clearTimeout(timer);
      signal?.removeEventListener("abort", abort);
    };
    const abort = () => { cleanup(); reject(createStudioAiAbortError()); };
    const timer = globalThis.setTimeout(() => {
      cleanup();
      const error = new Error(aiErrorText("studio.aiError.client.storyToolsLoadTimeout", "스토리 편집 도구를 불러오는 시간이 초과됐어요. 다시 시도해 주세요."));
      error.name = "TimeoutError";
      reject(error);
    }, 30_000);
    signal?.addEventListener("abort", abort, { once: true });
    if (signal?.aborted) { abort(); return; }
    try {
      // 취소 뒤의 모듈 실패도 처리하며 제공자 요청을 새로 시작하지 않는다.
      importCodec().then(
        (codec) => { cleanup(); resolve(codec); },
        (error: unknown) => { cleanup(); reject(error); },
      );
    } catch (error) { cleanup(); reject(error); }
  });
}

export async function loadOptionalStudioAiCodec<T>(
  importCodec: () => Promise<T>,
  signal?: AbortSignal
): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    if (signal?.aborted) throw createStudioAiAbortError();
    try {
      const codec = await importOptionalStudioAiCodec(importCodec, signal);
      if (signal?.aborted) throw createStudioAiAbortError();
      return codec;
    } catch (error) {
      if (signal?.aborted || isAbortError(error)) throw createStudioAiAbortError();
      if (error instanceof Error && error.name === "TimeoutError") throw error;
      lastError = error;
    }
  }
  throw lastError;
}
