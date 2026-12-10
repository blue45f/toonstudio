/**
 * 혼색 브러시(Studio Wet Mix)의 "섞는 방식" 계약과 현재 선택.
 *
 * - 방식 id 와 검증은 순수 상수다. Worker 프로토콜 검증·혼색 코어·패널·호스트가 같은 목록을 쓴다.
 * - 현재 선택은 탭 안 메모리 상태 하나다(문서·브러시 스냅샷에 저장하지 않는다). 패널이 바꾸고, 호스트는
 *   획을 Worker 로 보낼 때 이 값을 읽어 `WetMixSettings.mixModel` 에 담는다.
 * - 선택은 브라우저에 기억한다(`studio-wet-mix-preference-storage`). 값을 처음 읽을 때 저장된 선택을 한 번 불러와 검증을
 *   통과한 것만 받아들이고, 바뀔 때 저장한다. 모듈을 평가할 때는 저장소에 닿지 않는다. 저장소가 없는 곳(Worker·막힌
 *   브라우저)에서는 메모리 상태만 쓴다 — Worker 는 이 선택을 읽지 않고 요청에 담겨 온 값만 쓴다.
 * - React 를 가져오지 않으므로 Worker 번들에 섞여도 가볍다.
 * - 기본값은 기존 동작인 `lerp` 이다.
 */
import { readStudioWetMixStoredModel, writeStudioWetMixStoredModel } from "./studio-wet-mix-preference-storage";

/** 패널 표시 순서이기도 하다. */
export const STUDIO_WET_MIX_MODELS = Object.freeze(["lerp", "spectral-wgm", "latent-pigment", "ryb"] as const);

export type StudioWetMixModel = (typeof STUDIO_WET_MIX_MODELS)[number];

export const STUDIO_WET_MIX_MODEL_DEFAULT: StudioWetMixModel = "lerp";

export function isStudioWetMixModel(value: unknown): value is StudioWetMixModel {
  return typeof value === "string" && (STUDIO_WET_MIX_MODELS as readonly string[]).includes(value);
}

let currentModel: StudioWetMixModel = STUDIO_WET_MIX_MODEL_DEFAULT;
let hydrated = false;
const listeners = new Set<() => void>();

/**
 * 저장된 선택을 한 번만 불러온다. 알 수 없는 값은 버리고 기본값을 둔다. 첫 읽기 안에서 일어나므로 구독자에게는 알리지
 * 않는다(그 전에 다른 값을 본 구독자가 없다).
 */
function ensureHydrated(): void {
  if (hydrated) return;
  hydrated = true;
  const stored = readStudioWetMixStoredModel();
  if (isStudioWetMixModel(stored)) currentModel = stored;
}

/** 지금 선택된 섞는 방식(안정 스냅샷 — useSyncExternalStore 의 getSnapshot 으로 쓴다). */
export function getStudioWetMixModelPreference(): StudioWetMixModel {
  ensureHydrated();
  return currentModel;
}

/** 섞는 방식을 바꾼다. 알 수 없는 값은 거부하고 현재 값을 그대로 둔다. 바뀐 경우에만 저장하고 구독자에게 알린다. */
export function setStudioWetMixModelPreference(value: unknown): StudioWetMixModel {
  if (!isStudioWetMixModel(value)) {
    throw new TypeError(`알 수 없는 혼색 방식이에요(받은 값: ${String(value)}).`);
  }
  ensureHydrated();
  if (value === currentModel) return currentModel;
  currentModel = value;
  try {
    writeStudioWetMixStoredModel(value);
  } finally {
    // 저장이 어떻게 끝나든 알림은 간다 — 구독하는 화면이 메모리 선택과 어긋나지 않는다.
    for (const listener of listeners) listener();
  }
  return currentModel;
}

export function subscribeStudioWetMixModelPreference(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** 시험·세션 초기화용: 기본값으로 되돌린다(저장된 선택도 기본값이 된다). */
export function resetStudioWetMixModelPreference(): void {
  setStudioWetMixModelPreference(STUDIO_WET_MIX_MODEL_DEFAULT);
}
