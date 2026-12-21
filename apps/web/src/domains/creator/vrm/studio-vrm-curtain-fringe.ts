import type { AvatarForgeHairPart } from "./studio-vrm-avatar-forge";
import type { StudioVrmHeadFit } from "./studio-vrm-head-fit";

/**
 * 눈 본이 피부 가까이에 있는 두상은 앞머리 끝을 벌려도 넓은 중간 단면이 눈매를 덮는다.
 * 눈 본부터 이마 앞면까지의 여유가 두상 깊이 반경의 1/4 이하일 때만 완전히 걷어 올린다.
 * 커튼 웨이브의 보조 잔머리까지 같은 기준을 쓰고, 원고에 저장된 커트와 색상 순서는 유지한다.
 */
export function fitStudioVrmCurtainFringe(
  parts: readonly AvatarForgeHairPart[],
  fit: StudioVrmHeadFit,
): readonly AvatarForgeHairPart[] {
  if (fit.source !== "mesh") return parts;
  const recess = (fit.faceFront - fit.frontSign * fit.eyeCenter[2]) / fit.radiusZ;
  if (!(recess > 0 && recess < 0.5)
    || !parts.some(part => part.id === "wavy-back")
    || !parts.some(part => part.id === "bang-curtain-left")) return parts;

  const lift = Math.min(1, (0.5 - recess) / 0.25);
  return parts.map((part): AvatarForgeHairPart => {
    if (part.role !== "bang") return part;
    const [x, y, z] = part.position;
    const [width, length, depth] = part.scale;
    // 헤어 단위 공간에서 바깥 가닥은 관자놀이 쪽으로 모으고 가운데 가닥은 눈썹 위로 휜다.
    // 짧은 가운데 가닥은 그대로 두고, 길게 조절한 만큼은 끝선에 계속 반영한다.
    const outer = Math.abs(x) > 0.2;
    const temple = Math.sign(x) * 0.35 + x * 0.36;
    const trim = outer ? length * 0.08 : Math.max(0, length - 0.18) * 0.75;
    return {
      ...part,
      position: [outer ? x + (temple - x) * lift : x, y, z],
      scale: [width * (1 - 0.2 * lift), length - trim * lift, depth],
    };
  });
}
