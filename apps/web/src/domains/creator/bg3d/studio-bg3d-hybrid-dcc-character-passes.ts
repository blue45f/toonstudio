import type { CharacterApplyExtendedPassId } from "../character-platform/apply/character-purpose-apply-plan";

/**
 * 하이브리드 DCC 패널이 목적별 적용 계획을 진단할 때 쓸 수 있다고 보는 캐릭터 패스.
 * 캐릭터 셰이퍼 PSD 캡처가 만드는 패스(선은 외곽선 · 내부선 · 3D 펜선으로 나뉜다)에
 * 3D 쪽에서만 나오는 깊이 · 법선 · 부위 ID 를 더한 목록이다.
 */
export const BG3D_HYBRID_DCC_CHARACTER_PASSES: readonly CharacterApplyExtendedPassId[] = Object.freeze([
  "beauty",
  "flat",
  "line-outer",
  "line-inner",
  "line-ink",
  "shadow",
  "highlight",
  "mask-face",
  "mask-hair",
  "mask-top",
  "mask-bottom",
  "depth",
  "normal",
  "part-id",
  "surface-paint",
]);
