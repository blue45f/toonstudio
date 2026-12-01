/**
 * 혼색 브러시의 물감 흐림·흐림 무작위·바닥색 섞기 무작위 선택(Procreate Brush Studio › Wet Mix › Blur·Blur Jitter·
 * Wetness Jitter 의 공개 설명).
 *
 * "섞는 방식"(`studio-wet-mix-model`)처럼 탭 안 메모리 상태 하나이고 문서·브러시 스냅샷에 저장하지 않는다. 패널이 바꾸고,
 * 호스트는 획을 Worker 로 보낼 때 이 값을 읽어 `WetMixSettings` 에 담는다. 기본값 0 은 기존 혼색과 바이트가 같다.
 * React 를 가져오지 않으므로 Worker 번들에 섞여도 가볍다.
 */

export interface StudioWetMixTexture {
  /** 0..1 — 도장 발자국 안 물감을 흐리는 양. */
  readonly blur: number;
  /** 0..1 — 도장마다 흐림 양을 무작위로 줄이는 폭. */
  readonly blurJitter: number;
  /** 0..1 — 도장마다 바닥색 섞기(혼색율)를 무작위로 흔드는 폭. */
  readonly wetnessJitter: number;
}

export const STUDIO_WET_MIX_TEXTURE_DEFAULT: StudioWetMixTexture = Object.freeze({ blur: 0, blurJitter: 0, wetnessJitter: 0 });

const unit = (value: unknown, fallback: number): number =>
  typeof value === "number" && Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : fallback;

let current: StudioWetMixTexture = STUDIO_WET_MIX_TEXTURE_DEFAULT;
const listeners = new Set<() => void>();

/** 지금 선택(안정 스냅샷 — useSyncExternalStore 의 getSnapshot 으로 쓴다). */
export function getStudioWetMixTexturePreference(): StudioWetMixTexture {
  return current;
}

/** 일부만 바꾼다. 값은 0..1 로 자르고, 숫자가 아니면 그 항목은 그대로 둔다. 바뀐 경우에만 구독자에게 알린다. */
export function setStudioWetMixTexturePreference(patch: Partial<StudioWetMixTexture>): StudioWetMixTexture {
  const next = Object.freeze({
    blur: unit(patch.blur, current.blur),
    blurJitter: unit(patch.blurJitter, current.blurJitter),
    wetnessJitter: unit(patch.wetnessJitter, current.wetnessJitter),
  });
  if (next.blur === current.blur && next.blurJitter === current.blurJitter && next.wetnessJitter === current.wetnessJitter) {
    return current;
  }
  current = next;
  for (const listener of listeners) listener();
  return current;
}

export function subscribeStudioWetMixTexturePreference(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** 시험·세션 초기화용: 기본값으로 되돌린다. */
export function resetStudioWetMixTexturePreference(): void {
  if (current === STUDIO_WET_MIX_TEXTURE_DEFAULT) return;
  current = STUDIO_WET_MIX_TEXTURE_DEFAULT;
  for (const listener of listeners) listener();
}
