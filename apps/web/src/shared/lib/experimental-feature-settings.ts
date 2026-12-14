// 실험 기능(최신 웹 기술) 사용자 설정 — localStorage 정본 + 구독.
//
// 기본값은 전부 켜짐이다: 실험 기능은 능력 감지를 통과한 환경에서만 동작하므로,
// 감지 자체가 1차 게이트이고 이 설정은 사용자가 끌 수 있는 2차 게이트다.
// 서버 동기화는 없다(기기·브라우저 단위 성질이 강하고, 계정 설정과 섞을 이유가 없다).

export interface ExperimentalFeatureSettings {
  /** 작품 리더에서 화면 꺼짐 방지(Wake Lock)를 쓴다. */
  readonly readerWakeLock: boolean;
  /** 공개 페이지에서 스튜디오 문서를 미리 렌더링(Speculation Rules)한다. */
  readonly studioPrerender: boolean;
  /** 작품 상세 → 리더 이동에 View Transitions를 입힌다. */
  readonly viewTransitions: boolean;
}

export const EXPERIMENTAL_FEATURE_DEFAULTS: ExperimentalFeatureSettings = {
  readerWakeLock: true,
  studioPrerender: true,
  viewTransitions: true,
};

export const EXPERIMENTAL_FEATURE_STORAGE_KEY = "toonstudio.nextgen-lab.settings.v1";

const listeners = new Set<() => void>();
let snapshot: ExperimentalFeatureSettings = readFromStorage();

function readFromStorage(): ExperimentalFeatureSettings {
  try {
    if (typeof localStorage === "undefined") return EXPERIMENTAL_FEATURE_DEFAULTS;
    const raw = localStorage.getItem(EXPERIMENTAL_FEATURE_STORAGE_KEY);
    if (!raw) return EXPERIMENTAL_FEATURE_DEFAULTS;
    const parsed = JSON.parse(raw) as Partial<Record<keyof ExperimentalFeatureSettings, unknown>>;
    return {
      readerWakeLock: typeof parsed.readerWakeLock === "boolean"
        ? parsed.readerWakeLock
        : EXPERIMENTAL_FEATURE_DEFAULTS.readerWakeLock,
      studioPrerender: typeof parsed.studioPrerender === "boolean"
        ? parsed.studioPrerender
        : EXPERIMENTAL_FEATURE_DEFAULTS.studioPrerender,
      viewTransitions: typeof parsed.viewTransitions === "boolean"
        ? parsed.viewTransitions
        : EXPERIMENTAL_FEATURE_DEFAULTS.viewTransitions,
    };
  } catch {
    return EXPERIMENTAL_FEATURE_DEFAULTS;
  }
}

function notify(): void {
  for (const listener of [...listeners]) listener();
}

/** useSyncExternalStore용 스냅샷 — 쓰기가 있을 때만 참조가 바뀐다. */
export function getExperimentalFeatureSettingsSnapshot(): ExperimentalFeatureSettings {
  return snapshot;
}

export function updateExperimentalFeatureSettings(patch: Partial<ExperimentalFeatureSettings>): ExperimentalFeatureSettings {
  snapshot = { ...snapshot, ...patch };
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(EXPERIMENTAL_FEATURE_STORAGE_KEY, JSON.stringify(snapshot));
    }
  } catch {
    // 저장 실패(프라이빗 모드·용량)는 세션 내 상태만으로 계속 동작한다.
  }
  notify();
  return snapshot;
}

export function subscribeExperimentalFeatureSettings(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

// 다른 탭에서 바꾼 설정을 이 탭에도 반영한다.
if (typeof window !== "undefined") {
  try {
    window.addEventListener("storage", (event) => {
      if (event.key !== EXPERIMENTAL_FEATURE_STORAGE_KEY) return;
      snapshot = readFromStorage();
      notify();
    });
  } catch {
    // 리스너 등록 실패는 치명적이지 않다 — 이 탭의 설정만으로 동작한다.
  }
}
