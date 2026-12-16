/**
 * 모듈 온보딩 표준 모델.
 *
 * 규칙
 * - 모듈 첫 진입에만 짧은 단계(최대 4개)를 보여 준다. 단계는 "무엇을 누르면
 *   무엇이 되는지" 한 줄씩만 적고, 설명 문단을 늘리지 않는다.
 * - 건너뛰기와 다시 보지 않기를 구분한다. 건너뛰기는 이번만 닫고,
 *   다시 보지 않기와 끝까지 보기는 기기에 기억한다.
 * - 안내 내용이 바뀌면 version을 올려 다시 한 번만 보여 준다.
 * - 답이 화면을 바꾸지 않는 질문은 묻지 않는다. 안내는 읽기 전용이다.
 */

export interface ModuleOnboardingStep {
  readonly id: string;
  readonly title: { readonly ko: string; readonly en: string };
  readonly body: { readonly ko: string; readonly en: string };
}

export interface ModuleOnboardingGuide {
  readonly moduleId: string;
  /** 안내 내용이 바뀔 때만 올린다. */
  readonly version: number;
  readonly title: { readonly ko: string; readonly en: string };
  readonly steps: readonly ModuleOnboardingStep[];
}

export const MODULE_ONBOARDING_MAX_STEPS = 4;

export type ModuleOnboardingState = "unseen" | "skipped" | "done" | "dismissed";

export function moduleOnboardingStorageKey(guide: Pick<ModuleOnboardingGuide, "moduleId" | "version">): string {
  return `toonstudio:module-onboarding:${guide.moduleId}:v${guide.version}`;
}

export interface ModuleOnboardingStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function defaultStorage(): ModuleOnboardingStorage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

export function readModuleOnboardingState(
  guide: Pick<ModuleOnboardingGuide, "moduleId" | "version">,
  storage: ModuleOnboardingStorage | null = defaultStorage(),
): ModuleOnboardingState {
  if (!storage) return "unseen";
  try {
    const value = storage.getItem(moduleOnboardingStorageKey(guide));
    return value === "done" || value === "dismissed" ? value : "unseen";
  } catch {
    return "unseen";
  }
}

/** done/dismissed만 기억한다. skipped는 저장하지 않아 다음 진입에 다시 보여 준다. */
export function rememberModuleOnboardingState(
  guide: Pick<ModuleOnboardingGuide, "moduleId" | "version">,
  state: Exclude<ModuleOnboardingState, "unseen">,
  storage: ModuleOnboardingStorage | null = defaultStorage(),
): void {
  if (state === "skipped" || !storage) return;
  try {
    storage.setItem(moduleOnboardingStorageKey(guide), state);
  } catch {
    // 저장할 수 없어도 이번 화면에서는 닫는다.
  }
}

export function shouldShowModuleOnboarding(
  guide: ModuleOnboardingGuide,
  storage: ModuleOnboardingStorage | null = defaultStorage(),
): boolean {
  return guide.steps.length > 0 && readModuleOnboardingState(guide, storage) === "unseen";
}

/** 단계 수가 표준을 넘으면 앞 단계만 쓴다. 안내는 짧을수록 읽힌다. */
export function visibleModuleOnboardingSteps(
  guide: ModuleOnboardingGuide,
): readonly ModuleOnboardingStep[] {
  return guide.steps.slice(0, MODULE_ONBOARDING_MAX_STEPS);
}

export function clampModuleOnboardingIndex(index: number, stepCount: number): number {
  if (!Number.isFinite(index) || stepCount <= 0) return 0;
  return Math.min(Math.max(0, Math.trunc(index)), stepCount - 1);
}
