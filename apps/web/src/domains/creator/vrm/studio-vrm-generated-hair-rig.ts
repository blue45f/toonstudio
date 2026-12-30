import { fitStudioVrmGeneratedHairLock, seatGeneratedHairKnot, shapeGeneratedLock, type StudioVrmGeneratedHairFit } from "./studio-vrm-generated-hair-lock-fit";
import { fitStudioVrmBraidLinks } from "./studio-vrm-hair-braid";
import {
  hasStudioVrmHairSwayBones,
  resolveStudioVrmHairSwayBones,
  sanitizeStudioVrmHairSwayAuthoring,
  studioVrmHairSwayGroupForRole,
} from "./studio-vrm-generate-hair-sway";
import { fitGeneratedPonytail } from "./studio-vrm-generated-ponytail";
import {
  buildStudioVrmHairRig, shapeStudioVrmHairRig, type StudioVrmHairPartInput,
  type StudioVrmHairPartTransform as HairTransform, type StudioVrmHairRig,
} from "./studio-vrm-hair-rig";
import { eulerXyzMatrix, meshClamp, type MeshVec3 } from "./studio-vrm-humanoid-mesh-geometry";

import type { AvatarForgeHairPart, AvatarForgeState } from "./studio-vrm-avatar-forge";
import type { StudioVrmGeneratedMeshVersion } from "./studio-vrm-humanoid-head";
import type { StudioVrmRig, StudioVrmRigHeadFit } from "./studio-vrm-humanoid-rig";

/** 두상 중심과 반경을 기준으로 단위 좌표를 생성 캐릭터의 월드 좌표로 바꾼다. 정면은 +Z다. */
function hairPartTransform(part: AvatarForgeHairPart, head: StudioVrmRigHeadFit): HairTransform {
  const scaleX = head.radiusX / 0.56;
  const scaleY = head.radiusY / 0.46;
  const scaleZ = head.radiusZ / 0.54;
  return {
    translation: [
      head.center[0] + part.position[0] * scaleX,
      head.center[1] + (part.position[1] - 0.18) * scaleY,
      head.center[2] + (part.position[2] - 0.015) * scaleZ,
    ],
    rotation: eulerXyzMatrix(part.rotation[0], part.rotation[1], part.rotation[2]),
    scale: [part.scale[0] * scaleX, part.scale[1] * scaleY, part.scale[2] * scaleZ],
  };
}

/** 앞머리 끝은 이마 높이에 맞추고, 옆과 뒤에 늘어진 가닥은 두개골에 뿌리를 묻는다. */
function fitHairPartToSkull(
  part: AvatarForgeHairPart,
  transform: HairTransform,
  head: StudioVrmRigHeadFit,
  fringe: number,
): HairTransform {
  if (part.role === "cap") return fitHairCapToSkull(transform, head);

  if (part.role === "bang") {
    const hairlineY = head.center[1] + 0.62 * head.radiusY;
    const tipY = head.center[1] + head.radiusY * (0.3 - 0.8 * meshClamp(fringe, 0, 1.4));
    const halfY = Math.max(0.04 * head.radiusY, (hairlineY - tipY) / 2);
    return {
      ...transform,
      translation: [transform.translation[0], (hairlineY + tipY) / 2, transform.translation[2]],
      scale: [transform.scale[0], halfY, transform.scale[2]],
    };
  }

  // 먼저 머리 밖으로 밀고, 그 자리에서 다시 뿌리를 내린다. 순서가 중요하다 — 미는 만큼
  // 두개골 표면이 낮아지므로 천장도 같이 내려가야 뿌리가 캡 밑으로 들어간다.
  const pushed = pushOutsideSkull(transform.translation, head);
  // 회전이 작은 파츠들이라 |scale.y| 를 세로 반경으로 봐도 오차가 실루엣에 드러나지 않는다.
  const topY = pushed[1] + Math.abs(transform.scale[1]);
  const ceiling = skullTuckCeiling(pushed, head);
  const translation: MeshVec3 =
    topY <= ceiling ? pushed : [pushed[0], pushed[1] - (topY - ceiling), pushed[2]];

  return { ...transform, translation };
}

/** 캡 껍질의 최소 두께(두개골 반경 대비). 0 이면 두개골 표면과 정확히 겹쳐 z-fighting 이 난다. */
const HAIR_CAP_MIN_SHELL = 0.05;

/** 부피가 작아져도 캡이 두개골 안에 묻히지 않도록 반경과 중심 편차를 함께 계산한다. */
function fitHairCapToSkull(transform: HairTransform, head: StudioVrmRigHeadFit): HairTransform {
  const radii: MeshVec3 = [head.radiusX, head.radiusY, head.radiusZ];
  const fitted = radii.map((radius, axis) => {
    const planned = Math.abs(transform.scale[axis]) / radius;
    const shell =
      planned >= 1
        ? HAIR_CAP_MIN_SHELL + (planned - 1)
        : HAIR_CAP_MIN_SHELL * meshClamp(planned, 0.5, 1);
    const offset = Math.abs(transform.translation[axis] - head.center[axis]);
    return radius * (1 + shell) + offset;
  });
  return { ...transform, scale: [fitted[0], fitted[1], fitted[2]] };
}

/** 옆으로 멀어질수록 낮아지는 두개골의 표면 높이로 뿌리 위치를 제한한다. */
function skullTuckCeiling(translation: MeshVec3, head: StudioVrmRigHeadFit): number {
  const dx = (translation[0] - head.center[0]) / head.radiusX;
  const dz = (translation[2] - head.center[2]) / head.radiusZ;
  const horizontal = Math.min(1, Math.hypot(dx, dz));
  const surfaceY = head.center[1] + head.radiusY * Math.sqrt(Math.max(0, 1 - horizontal ** 2));
  return surfaceY + 0.12 * head.radiusY;
}

/** 가닥 높이를 유지하며 옆·뒷머리를 타원체의 바깥으로 보낸다. */
function pushOutsideSkull(
  translation: MeshVec3,
  head: StudioVrmRigHeadFit,
  minNormalized = 0.9,
): MeshVec3 {
  const dx = translation[0] - head.center[0];
  const dz = translation[2] - head.center[2];
  const normalized = Math.hypot(dx / head.radiusX, dz / head.radiusZ);
  // 정수리 한가운데 파츠(번·삐침머리)는 밀 방향이 없다 — 그대로 둔다.
  if (normalized >= minNormalized || normalized < 0.05) return translation;
  const gain = minNormalized / normalized;
  return [head.center[0] + dx * gain, translation[1], head.center[2] + dz * gain];
}

type GeneratedHairInput = StudioVrmHairPartInput & { readonly lock?: StudioVrmGeneratedHairFit };

/** 메시와 스프링 편집기가 같은 머리 모양을 쓴다. 본 수를 따로 지정할 때만 조정한 리그를 만든다. */
export function planHairRig(
  rig: StudioVrmRig,
  state: AvatarForgeState,
  parts: readonly AvatarForgeHairPart[],
  meshVersion: StudioVrmGeneratedMeshVersion, scalpFit: boolean, portrait = false,
): { readonly inputs: readonly GeneratedHairInput[]; readonly hairRig: StudioVrmHairRig | null; readonly hairAutoRig: StudioVrmHairRig | null } {
  // 조형 배율을 입히기 전에 메시와 체인 조인트가 같은 중심선을 공유하게 한다.
  const cap = scalpFit && meshVersion === 2 && parts.some(part => part.role === "braid") && parts.find(part => part.role === "cap");
  const braids = cap ? fitStudioVrmBraidLinks(parts, rig.head, fitHairCapToSkull(hairPartTransform(cap, rig.head), rig.head).scale, 1) : undefined;
  const inputs: GeneratedHairInput[] = parts.map((source) => {
    const part = scalpFit ? shapeGeneratedLock(source, state.hair.wave) : source;
    const planned = hairPartTransform(part, rig.head);
    const knot = scalpFit ? seatGeneratedHairKnot(part, planned, rig.head) : undefined;
    const transform = braids?.get(part.id) ?? knot ?? fitHairPartToSkull(part, planned, rig.head, state.hair.fringe);
    const lock = meshVersion === 2 ? fitStudioVrmGeneratedHairLock(part, transform, rig.head, scalpFit, portrait) : undefined;
    return lock ? { part, transform, lock, spine: lock.spineAt } : { part, transform };
  });
  if (meshVersion === 2) {
    const knot = inputs.find(({ part }) => part.id === "pony-root");
    const tail = inputs.findIndex(({ part }) => part.id === "pony-tail");
    if (knot && tail >= 0) inputs[tail] = fitGeneratedPonytail(inputs[tail], knot.transform, scalpFit ? rig.head : undefined);
  }
  const head = rig.worldRest.head;
  const shape = (built: StudioVrmHairRig | null) => shapeStudioVrmHairRig(built, head, rig.nodeScale.head ?? [1, 1, 1], rig.heightScale);
  const hairAutoRig = shape(buildStudioVrmHairRig(inputs, head, rig.heightScale));
  const sway = sanitizeStudioVrmHairSwayAuthoring(state.authoring?.hairSway);
  const hairRig = hasStudioVrmHairSwayBones(sway)
    ? shape(buildStudioVrmHairRig(inputs, head, rig.heightScale, (part) =>
      resolveStudioVrmHairSwayBones(sway, studioVrmHairSwayGroupForRole(part.role), part.id)))
    : hairAutoRig;
  return { inputs, hairRig, hairAutoRig };
}
