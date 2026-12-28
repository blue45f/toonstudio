import { useSyncExternalStore } from "react";

import type { StudioProjectFormat } from "../project/project-definition";
import { studioExportPreset, type StudioExportPreset } from "../save-first/studio-export-presets";

export type StudioWorkflowDeskStageId = "conti" | "draw" | "lettering" | "export";

export interface StudioWorkflowDeskStageSpec {
  readonly id: StudioWorkflowDeskStageId;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly hintKo: string;
  readonly hintEn: string;
}

export interface StudioWorkflowDeskExportRecommendation {
  readonly presetId: string;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly specLabel: string | null;
}

export interface StudioWorkflowDeskFoldedSummary {
  readonly otherStages: readonly StudioWorkflowDeskStageSpec[];
  readonly hintKo: string;
  readonly hintEn: string;
}

export interface StudioFormatStarterBundle {
  readonly formatId: StudioProjectFormat;
  readonly canvasWidth: number;
  readonly canvasHeight: number;
  readonly penWidth: number;
  readonly balloonFontSize: number;
  readonly exportPresetId: string;
  readonly summaryKo: string;
  readonly summaryEn: string;
  readonly penApplied: boolean;
}

type FormatStarterBase = Omit<StudioFormatStarterBundle, "penApplied">;

const FORMAT_STARTER_STORAGE_KEY = "toonstudio-format-starter-bundle";
const WORKFLOW_STAGE_STORAGE_KEY = "toonstudio-workflow-desk-stage";
const DEFAULT_WORKFLOW_DESK_STAGE: StudioWorkflowDeskStageId = "draw";

/**
 * 전체 도구 모드 인스펙터의 4단계 책상 순서(고정).
 * 집중 캔버스 모드에서는 노출하지 않는다.
 */
export const STUDIO_WORKFLOW_DESK_STAGES: readonly StudioWorkflowDeskStageSpec[] = Object.freeze([
  {
    id: "conti",
    labelKo: "콘티",
    labelEn: "Storyboard",
    hintKo: "컷 배치와 안내선을 잡아요",
    hintEn: "Plan panel flow and guides",
  },
  {
    id: "draw",
    labelKo: "그리기",
    labelEn: "Draw",
    hintKo: "펜·지우개·도형으로 그려요",
    hintEn: "Sketch and ink with core tools",
  },
  {
    id: "lettering",
    labelKo: "식자",
    labelEn: "Lettering",
    hintKo: "말풍선과 글자를 다듬어요",
    hintEn: "Place balloons and clean dialogue",
  },
  {
    id: "export",
    labelKo: "내보내기",
    labelEn: "Export",
    hintKo: "원고 정보와 출고 규격을 확인해요",
    hintEn: "Review metadata and delivery specs",
  },
]);

const FORMAT_STARTER_BUNDLES: Readonly<Record<StudioProjectFormat, FormatStarterBase>> = Object.freeze({
  "vertical-webtoon": {
    formatId: "vertical-webtoon",
    canvasWidth: 1080,
    canvasHeight: 8000,
    penWidth: 4,
    balloonFontSize: 28,
    exportPresetId: "generic-webtoon",
    summaryKo: "세로 웹툰에 맞춰 펜·말풍선·분할 규격을 바로 준비해요",
    summaryEn: "Pen, balloon, and slicing settings are ready for vertical webtoons.",
  },
  cuttoon: {
    formatId: "cuttoon",
    canvasWidth: 1080,
    canvasHeight: 1080,
    penWidth: 5,
    balloonFontSize: 36,
    exportPresetId: "sns-card",
    summaryKo: "4컷 SNS 규격에 맞춰 펜·말풍선·카드 크기를 바로 준비해요",
    summaryEn: "Pen, balloon, and card size settings are ready for 4-panel social strips.",
  },
  "page-comic": {
    formatId: "page-comic",
    canvasWidth: 1600,
    canvasHeight: 2400,
    penWidth: 3,
    balloonFontSize: 24,
    exportPresetId: "print-edition",
    summaryKo: "출판 페이지에 맞춰 펜·말풍선·인쇄 규격을 바로 준비해요",
    summaryEn: "Pen, balloon, and print settings are ready for comic pages.",
  },
  "motion-toon": {
    formatId: "motion-toon",
    canvasWidth: 1080,
    canvasHeight: 1920,
    penWidth: 4,
    balloonFontSize: 32,
    exportPresetId: "generic-webtoon",
    summaryKo: "모션툰 세로 화면에 맞춰 펜·자막·출력 규격을 바로 준비해요",
    summaryEn: "Pen, caption, and export settings are ready for vertical motion toons.",
  },
  illustration: {
    formatId: "illustration",
    canvasWidth: 2048,
    canvasHeight: 2560,
    penWidth: 3,
    balloonFontSize: 26,
    exportPresetId: "globalcomix",
    summaryKo: "일러스트 원고에 맞춰 펜·해상도·출력 규격을 바로 준비해요",
    summaryEn: "Pen, resolution, and export settings are ready for illustration canvases.",
  },
});

const VALID_STAGE_IDS: ReadonlySet<string> = new Set(
  STUDIO_WORKFLOW_DESK_STAGES.map((stage) => stage.id),
);

function isWorkflowDeskStageId(value: unknown): value is StudioWorkflowDeskStageId {
  return typeof value === "string" && VALID_STAGE_IDS.has(value);
}

function isProjectFormat(value: unknown): value is StudioProjectFormat {
  return typeof value === "string" && Object.hasOwn(FORMAT_STARTER_BUNDLES, value);
}

function browserLocalStorage(): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function resolveStudioFormatStarterBundle(
  formatId: StudioProjectFormat | null | undefined,
): StudioFormatStarterBundle {
  const safeId: StudioProjectFormat = isProjectFormat(formatId) ? formatId : "vertical-webtoon";
  const base = FORMAT_STARTER_BUNDLES[safeId];
  return { ...base, penApplied: false };
}

const EXPORT_PRESET_LABEL_EN: Readonly<Record<string, string>> = Object.freeze({
  "generic-webtoon": "Vertical Webtoon",
  "sns-card": "SNS Card",
  "print-edition": "Print Edition",
  globalcomix: "GlobalComix",
  "naver-challenge": "Naver Challenge",
  "tapas-comic": "Tapas Episode",
});

export function resolveNextStudioWorkflowDeskStage(
  current: StudioWorkflowDeskStageId,
  key: string,
): StudioWorkflowDeskStageId | null {
  const index = STUDIO_WORKFLOW_DESK_STAGES.findIndex((stage) => stage.id === current);
  if (index < 0) return null;
  if (key === "ArrowRight" || key === "ArrowDown") {
    return STUDIO_WORKFLOW_DESK_STAGES[(index + 1) % STUDIO_WORKFLOW_DESK_STAGES.length]?.id ?? null;
  }
  if (key === "ArrowLeft" || key === "ArrowUp") {
    return (
      STUDIO_WORKFLOW_DESK_STAGES[
        (index - 1 + STUDIO_WORKFLOW_DESK_STAGES.length) % STUDIO_WORKFLOW_DESK_STAGES.length
      ]?.id ?? null
    );
  }
  if (key === "Home") return STUDIO_WORKFLOW_DESK_STAGES[0]?.id ?? null;
  if (key === "End") return STUDIO_WORKFLOW_DESK_STAGES[STUDIO_WORKFLOW_DESK_STAGES.length - 1]?.id ?? null;
  return null;
}

export function resolveStudioWorkflowDeskFoldedSummary(
  activeStage: StudioWorkflowDeskStageId,
): StudioWorkflowDeskFoldedSummary {
  const otherStages = STUDIO_WORKFLOW_DESK_STAGES.filter((stage) => stage.id !== activeStage);
  return {
    otherStages,
    hintKo: otherStages.map((stage) => stage.labelKo).join(" · "),
    hintEn: otherStages.map((stage) => stage.labelEn).join(" · "),
  };
}

export function resolveRecommendedExportPreset(
  formatId: StudioProjectFormat | null | undefined,
): StudioExportPreset | null {
  const bundle = resolveStudioFormatStarterBundle(formatId);
  return studioExportPreset(bundle.exportPresetId);
}

export function formatStudioWorkflowDeskExportSummary(
  preset: StudioExportPreset | null,
  fallbackPresetId = "generic-webtoon",
): StudioWorkflowDeskExportRecommendation {
  const specParts: string[] = [];
  if (preset?.exactWidth) {
    specParts.push(`${preset.exactWidth}px`);
  }
  if (preset?.recommendedDpi) {
    specParts.push(`${preset.recommendedDpi} DPI`);
  }
  return {
    presetId: preset?.id ?? fallbackPresetId,
    labelKo: preset?.labelKo ?? "범용 세로 웹툰",
    labelEn: (preset ? EXPORT_PRESET_LABEL_EN[preset.id] : undefined) ?? "Vertical Webtoon",
    specLabel: specParts.length > 0 ? specParts.join(" · ") : null,
  };
}

function writeStarterRecord(record: StudioFormatStarterBundle): boolean {
  const storage = browserLocalStorage();
  if (!storage) return false;
  try {
    storage.setItem(
      FORMAT_STARTER_STORAGE_KEY,
      JSON.stringify({
        formatId: record.formatId,
        penApplied: record.penApplied,
      }),
    );
    return true;
  } catch {
    return false;
  }
}

export function persistStudioFormatStarterBundle(
  formatId: StudioProjectFormat,
): StudioFormatStarterBundle {
  const bundle = resolveStudioFormatStarterBundle(formatId);
  writeStarterRecord(bundle);
  return bundle;
}

export function readStudioFormatStarterBundle(): StudioFormatStarterBundle | null {
  const storage = browserLocalStorage();
  if (!storage) return null;
  try {
    const raw = storage.getItem(FORMAT_STARTER_STORAGE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return null;
    const record = parsed as { readonly formatId?: unknown; readonly penApplied?: unknown };
    if (!isProjectFormat(record.formatId)) return null;
    const base = FORMAT_STARTER_BUNDLES[record.formatId];
    return {
      ...base,
      penApplied: record.penApplied === true,
    };
  } catch {
    return null;
  }
}

/**
 * 첫 선택 1회 자동 프리셋: 새 원고에서 고른 형식의 기본 펜 굵기를 한 번만 돌려준다.
 * 이미 적용했으면 null을 돌려줘 이후 사용자가 바꾼 펜 굵기를 덮어쓰지 않는다.
 */
export function consumeStudioFormatStarterPenWidth(): number | null {
  const current = readStudioFormatStarterBundle();
  if (!current || current.penApplied) return null;
  writeStarterRecord({ ...current, penApplied: true });
  return current.penWidth;
}

const stageListeners = new Set<() => void>();
let memoryFallbackStage: StudioWorkflowDeskStageId = DEFAULT_WORKFLOW_DESK_STAGE;
let storageEventAttached = false;

function readWorkflowDeskStageFromStorage(storage: Storage | null): StudioWorkflowDeskStageId {
  if (!storage) return memoryFallbackStage;
  try {
    const raw = storage.getItem(WORKFLOW_STAGE_STORAGE_KEY);
    if (!raw) return DEFAULT_WORKFLOW_DESK_STAGE;
    if (isWorkflowDeskStageId(raw)) return raw;
    const parsed: unknown = JSON.parse(raw);
    return isWorkflowDeskStageId(parsed) ? parsed : DEFAULT_WORKFLOW_DESK_STAGE;
  } catch {
    return memoryFallbackStage;
  }
}

function emitStageChange(): void {
  for (const listener of stageListeners) {
    try {
      listener();
    } catch {
      // 구독자 오류를 격리해 다른 패널 갱신을 막지 않는다.
    }
  }
}

function handleCrossTabStageStorage(event: StorageEvent): void {
  if (event.key !== null && event.key !== WORKFLOW_STAGE_STORAGE_KEY) return;
  memoryFallbackStage = readWorkflowDeskStageFromStorage(browserLocalStorage());
  emitStageChange();
}

function ensureStageStorageListener(): void {
  if (storageEventAttached || typeof window === "undefined") return;
  window.addEventListener("storage", handleCrossTabStageStorage);
  storageEventAttached = true;
}

function releaseStageStorageListenerIfIdle(): void {
  if (!storageEventAttached || stageListeners.size > 0 || typeof window === "undefined") return;
  window.removeEventListener("storage", handleCrossTabStageStorage);
  storageEventAttached = false;
}

function getStageSnapshot(): StudioWorkflowDeskStageId {
  return readWorkflowDeskStageFromStorage(browserLocalStorage());
}

function subscribeWorkflowDeskStage(listener: () => void): () => void {
  stageListeners.add(listener);
  ensureStageStorageListener();
  return () => {
    stageListeners.delete(listener);
    releaseStageStorageListenerIfIdle();
  };
}

export function setStudioWorkflowDeskStage(
  stage: StudioWorkflowDeskStageId,
): StudioWorkflowDeskStageId {
  const next = isWorkflowDeskStageId(stage) ? stage : DEFAULT_WORKFLOW_DESK_STAGE;
  memoryFallbackStage = next;
  const storage = browserLocalStorage();
  if (storage) {
    try {
      storage.setItem(WORKFLOW_STAGE_STORAGE_KEY, next);
    } catch {
      // 저장소가 차단된 환경에서는 메모리 상태를 유지한다.
    }
  }
  emitStageChange();
  return next;
}

export function useStudioWorkflowDeskStage() {
  const stage = useSyncExternalStore(
    subscribeWorkflowDeskStage,
    getStageSnapshot,
    () => DEFAULT_WORKFLOW_DESK_STAGE,
  );
  return {
    stage,
    setStage: setStudioWorkflowDeskStage,
  } as const;
}
