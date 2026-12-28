import type { AvatarForgeHairParams } from "./studio-vrm-avatar-forge";

/** 그라데이션의 위치와 부드러움은 정점색만 바꾼다. 실제 색칠·썸네일·저장에는 전체 헤어를 쓴다. */
export function studioVrmHairMaterialInputs(hair: AvatarForgeHairParams) {
  const { gradientPosition: _position, gradientSoftness: _softness, ...inputs } = hair;
  return inputs;
}
