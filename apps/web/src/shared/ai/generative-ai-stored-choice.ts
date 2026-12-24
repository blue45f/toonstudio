export const GENERATIVE_AI_STORAGE_KEY = "toonstudio.generative-ai.v1";

/** 저장한 적이 없거나 읽을 수 없으면 null. 망가진 값은 안전한 쪽인 꺼짐으로 본다. */
export function readStoredGenerativeAi(): boolean | null {
  try {
    const raw = typeof localStorage === "undefined" ? null : localStorage.getItem(GENERATIVE_AI_STORAGE_KEY);
    return raw === null ? null : raw === "on";
  } catch {
    return null;
  }
}
