/** 실시간 변형을 그대로 보여 줄 수 있는 화면 크기의 한도. 다른 조건은 `live-transform-exact-draft-admission.ts`가 가린다. */

export const STUDIO_LIVE_TRANSFORM_EXACT_MAX_CAUSAL_DAB_AREA = 4_000_000;
/** Reuse the established 4M backing-pixel paint ceiling rather than introducing a new tuning cap. */
export const STUDIO_LIVE_TRANSFORM_EXACT_MAX_BACKING_PIXELS =
  STUDIO_LIVE_TRANSFORM_EXACT_MAX_CAUSAL_DAB_AREA;
