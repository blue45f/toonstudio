import type { ScenarioFrameRect } from "../workspace/scenario-layout";

export const COMIC_SCRIPT_PAGE_WIDTH = 800;
export const COMIC_SCRIPT_PAGE_HEIGHT = 1000;

/** 원고의 페이지·컷 출처를 모델 출력과 분리해 보존한다. */
export interface StudioComicScriptSource {
  readonly version: 1;
  readonly page: number;
  readonly panel: number;
  readonly text: string;
  /** 편집기 위치와 별도로 보존하는 수동 배치 원본의 페이지 내 좌표. */
  readonly manualFrame?: Readonly<ScenarioFrameRect>;
}

export function isComicScriptFrame(value: unknown): value is ScenarioFrameRect {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const { x, y, width, height } = value as Record<string, unknown>;
  return typeof x === "number" && typeof y === "number" && typeof width === "number" && typeof height === "number"
    && x >= 0 && y >= 0 && width >= 1 && height >= 1
    && x + width <= COMIC_SCRIPT_PAGE_WIDTH && y + height <= COMIC_SCRIPT_PAGE_HEIGHT;
}

export function comicScriptFramesOverlap(a: ScenarioFrameRect, b: ScenarioFrameRect): boolean {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}

export function hydrateStudioComicScriptSource(value: unknown): StudioComicScriptSource | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const raw = value as Record<string, unknown>;
  const manualFrame = raw.manualFrame;
  if (manualFrame !== undefined && !isComicScriptFrame(manualFrame)) return undefined;
  const ordinal = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value > 0 && value <= 9_999;
  return raw.version === 1 && ordinal(raw.page) && ordinal(raw.panel) && typeof raw.text === "string" && raw.text.length <= 12_000
    ? { version: 1, page: raw.page, panel: raw.panel, text: raw.text, ...(manualFrame ? { manualFrame } : {}) } : undefined;
}

