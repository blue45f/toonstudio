/** 원고의 페이지·컷 출처를 모델 출력과 분리해 보존한다. */
export interface StudioComicScriptSource {
  readonly version: 1;
  readonly page: number;
  readonly panel: number;
  readonly text: string;
}

export function hydrateStudioComicScriptSource(value: unknown): StudioComicScriptSource | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const raw = value as Record<string, unknown>;
  const ordinal = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value > 0 && value <= 9_999;
  return raw.version === 1 && ordinal(raw.page) && ordinal(raw.panel) && typeof raw.text === "string" && raw.text.length <= 12_000
    ? { version: 1, page: raw.page, panel: raw.panel, text: raw.text } : undefined;
}

