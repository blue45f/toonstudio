/**
 * 문지르기 도구의 "색 섞기" 방식과 "가장자리 단단함" 선택(탭 단위 설정).
 *
 * - 상태는 `{ mixModel, hardnessPercent }`, 기본값은 `{ "rgb", 0 }` 이다. 기본값이면 획 옵션이 빈 객체라
 *   (`getStudioSmudgeStrokeMixOptions`) 문지르기 요청과 결과가 이 설정이 생기기 전과 같다.
 * - 패널(`StudioSmudgePanel`)이 `useSyncExternalStore` 로 읽고 쓰고, 획을 반영하는 호스트는 획이 끝날 때
 *   `getStudioSmudgeStrokeMixOptions()` 로 값을 받아 `smudgeStrokeImage` 옵션에 펼쳐 담는다.
 * - 선택은 버전이 붙은 localStorage 키 하나에 JSON(`{ version, mixModel, hardnessPercent }`)으로 기억한다. 모듈을 평가할
 *   때는 저장소에 닿지 않고, 값을 처음 읽거나 쓸 때 한 번 읽어 검증한다. 저장소가 없거나 막혔거나, 내용이 깨졌거나 버전이
 *   다르면 기본값으로 시작한다(`shared/lib/browser-preferences` 의 읽기·쓰기를 그대로 쓴다).
 * - 메인 스레드 전용이다. Worker 는 이 모듈을 불러오지 않고 요청에 담겨 온 값만 쓴다.
 */
import { readBrowserPreference, writeBrowserPreference, type StorageResolver } from "@/shared/lib/browser-preferences";

import type { SmudgeMixModel, SmudgeStrokeOptions } from "../workspace/smudge";

export const STUDIO_SMUDGE_MIX_SETTINGS_VERSION = 1 as const;
export const STUDIO_SMUDGE_MIX_SETTINGS_STORAGE_KEY = "toonstudio:smudge-mix-settings:v1";

/** 패널에 보이는 순서 그대로의 색 섞기 방식 목록. */
export const STUDIO_SMUDGE_MIX_MODELS = ["rgb", "pigment"] as const satisfies readonly SmudgeMixModel[];
/** 가장자리 단단함 슬라이더 범위(%). 코어에는 100 으로 나눈 0..1 로 넘긴다. */
export const STUDIO_SMUDGE_HARDNESS_PERCENT_RANGE = { min: 0, max: 100, step: 1 } as const;

export interface StudioSmudgeMixSettings {
  readonly mixModel: SmudgeMixModel;
  /** 가장자리 단단함(0..100 정수 %). 0 이면 기존의 부드러운 가장자리 그대로다. */
  readonly hardnessPercent: number;
}

export const DEFAULT_STUDIO_SMUDGE_MIX_SETTINGS: StudioSmudgeMixSettings = Object.freeze({
  mixModel: "rgb",
  hardnessPercent: 0,
});

export interface StudioSmudgeMixSettingsStore {
  /** 지금 설정. 값이 바뀌기 전까지 같은 객체를 돌려준다(`useSyncExternalStore` 스냅샷). */
  readonly get: () => StudioSmudgeMixSettings;
  /** 일부 항목만 바꾼다. 알 수 없는 방식·숫자가 아닌 단단함은 무시하고, 단단함은 0..100 정수로 맞춘다. */
  readonly set: (patch: Partial<StudioSmudgeMixSettings>) => StudioSmudgeMixSettings;
  readonly subscribe: (listener: () => void) => () => void;
}

type UnknownRecord = Readonly<Record<string, unknown>>;

const browserStorage: StorageResolver = () => (typeof window === "undefined" ? undefined : window.localStorage);

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isStudioSmudgeMixModel(value: unknown): value is SmudgeMixModel {
  return STUDIO_SMUDGE_MIX_MODELS.some((model) => model === value);
}

/**
 * 아무 값이나 받아 설정으로 고친다. 방식이 목록에 없거나 단단함이 유한한 숫자가 아니면 그 항목은 `fallback` 값을 쓰고,
 * 단단함은 반올림한 뒤 0..100 으로 자른다.
 */
export function normalizeStudioSmudgeMixSettings(
  value: unknown,
  fallback: StudioSmudgeMixSettings = DEFAULT_STUDIO_SMUDGE_MIX_SETTINGS,
): StudioSmudgeMixSettings {
  const record: UnknownRecord = isRecord(value) ? value : {};
  const { mixModel, hardnessPercent } = record;
  return {
    mixModel: isStudioSmudgeMixModel(mixModel) ? mixModel : fallback.mixModel,
    hardnessPercent: typeof hardnessPercent === "number" && Number.isFinite(hardnessPercent)
      ? Math.min(
          STUDIO_SMUDGE_HARDNESS_PERCENT_RANGE.max,
          Math.max(STUDIO_SMUDGE_HARDNESS_PERCENT_RANGE.min, Math.round(hardnessPercent)),
        )
      : fallback.hardnessPercent,
  };
}

/** 저장된 설정. 없거나 읽을 수 없거나 JSON 이 깨졌거나 버전이 다르면 undefined. */
function readStoredSettings(resolveStorage: StorageResolver): StudioSmudgeMixSettings | undefined {
  const raw = readBrowserPreference(resolveStorage, STUDIO_SMUDGE_MIX_SETTINGS_STORAGE_KEY);
  if (raw === null) return undefined;
  try {
    const parsed: unknown = JSON.parse(raw);
    return isRecord(parsed) && parsed.version === STUDIO_SMUDGE_MIX_SETTINGS_VERSION
      ? normalizeStudioSmudgeMixSettings(parsed)
      : undefined;
  } catch {
    return undefined;
  }
}

/** 설정 저장소를 만든다. `resolveStorage` 는 시험이 가짜 저장소를 끼우는 자리이고, 기본은 브라우저 localStorage 다. */
export function createStudioSmudgeMixSettingsStore(
  resolveStorage: StorageResolver = browserStorage,
): StudioSmudgeMixSettingsStore {
  let current = DEFAULT_STUDIO_SMUDGE_MIX_SETTINGS;
  let hydrated = false;
  const listeners = new Set<() => void>();

  const hydrate = (): void => {
    if (hydrated) return;
    hydrated = true;
    const stored = readStoredSettings(resolveStorage);
    if (stored) current = Object.freeze(stored);
  };

  return {
    get() {
      hydrate();
      return current;
    },
    set(patch) {
      hydrate();
      const next = normalizeStudioSmudgeMixSettings({ ...current, ...patch }, current);
      if (next.mixModel === current.mixModel && next.hardnessPercent === current.hardnessPercent) return current;
      current = Object.freeze(next);
      // 저장하지 못해도(저장소 없음·차단·용량 초과) 이 탭의 메모리 상태로 계속 쓴다.
      writeBrowserPreference(
        resolveStorage,
        STUDIO_SMUDGE_MIX_SETTINGS_STORAGE_KEY,
        JSON.stringify({ version: STUDIO_SMUDGE_MIX_SETTINGS_VERSION, ...current }),
      );
      for (const listener of listeners) listener();
      return current;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

const sharedStore = createStudioSmudgeMixSettingsStore();

export const getStudioSmudgeMixSettings = sharedStore.get;
export const setStudioSmudgeMixSettings = sharedStore.set;
export const subscribeStudioSmudgeMixSettings = sharedStore.subscribe;

/**
 * 지금 설정을 `smudgeStrokeImage`·`smudgeStroke` 옵션으로 옮긴다. 기본값인 항목은 싣지 않는다 — 단단함 0 % 는
 * `hardness` 를 생략해야 WASM 빠른 경로가 설정이 없던 때와 같은 감쇠 분기를 타고, "rgb" 는 생략이 곧 기존 경로다.
 */
export function getStudioSmudgeStrokeMixOptions(): Pick<SmudgeStrokeOptions, "hardness" | "mixModel"> {
  const { mixModel, hardnessPercent } = sharedStore.get();
  return {
    ...(hardnessPercent > 0 ? { hardness: hardnessPercent / 100 } : {}),
    ...(mixModel === "rgb" ? {} : { mixModel }),
  };
}
