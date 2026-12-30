import { studioVrmHairStrandSpine } from "./studio-vrm-hair-rig";
import { applyTrs, eulerXyzMatrix, meshLerp, type MeshSkinBinding, type MeshUvRect, type MeshVec3, type SurfaceBuilder } from "./studio-vrm-humanoid-mesh-geometry";

import type { StudioVrmHairPartInput, StudioVrmHairPartTransform } from "./studio-vrm-hair-rig";
import type { StudioVrmRigHeadFit } from "./studio-vrm-humanoid-rig";

/** 셰이퍼 오버레이와 같은 매듭 내부 앵커에 꼬리를 심고, 모발을 목 뒤로 내린다. */
export function fitGeneratedPonytail(
  tail: StudioVrmHairPartInput, knot: StudioVrmHairPartTransform, head?: StudioVrmRigHeadFit,
): StudioVrmHairPartInput {
  const root = applyTrs([0, 0, -0.35], knot.translation, knot.rotation, knot.scale);
  const { scale } = tail.transform;
  const rotation = eulerXyzMatrix(Math.abs(tail.part.rotation[0]), 0, 0);
  const travel = applyTrs([0, -1, 0], [0, 0, 0], rotation, scale);
  const translation: MeshVec3 = [root[0] + travel[0], root[1] + travel[1], root[2] + travel[2]];
  const transform = { translation, rotation, scale };
  const spine = (t: number): MeshVec3 => {
    if (head) {
      // 머리끈에서 어깨까지 부드럽게 뒤로 보내고 끝은 등판 앞까지 되돌아오지 않게 한다.
      const y = root[1] + 2 * travel[1] * t;
      const fall = Math.min(1, (root[1] - y) / Math.max(0.45 * head.radiusY, root[1] - head.center[1] + 1.22 * head.radiusY));
      const endZ = Math.min(root[2] + 2 * travel[2], head.center[2] - 1.54 * head.radiusZ);
      const lift = Math.sin(t * Math.PI);
      const { curl, wave = 0, waveFrequency = 2.4 } = tail.part;
      const span = 2 * scale[1] * lift ** 2;
      const side = 0.12 * curl * lift + 0.09 * wave * Math.sin(Math.PI * waveFrequency * t);
      const depth = meshLerp(root[2], endZ, fall ** 2 * (3 - 2 * fall)) - span * (0.18 * curl + 0.05 * wave);
      return [root[0] + span * side, y, depth];
    }
    const [x, y, z] = studioVrmHairStrandSpine(tail.part, t);
    // 매듭 바로 뒤에서 부풀고, 꼬리 끝이 어깨 뒤로 자연스럽게 되돌아온다.
    const bend = -Math.sin(t * Math.PI) * 1.05 + t * t * 0.72;
    return applyTrs([x, y, z + bend], translation, rotation, scale);
  };
  return { ...tail, transform, spine };
}

/** 묶은 모발은 폭과 두께가 함께 가늘어지는 덩어리다. 뿌리의 마감 면은 매듭 안에 숨긴다. */
export function addGeneratedPonytail(
  builder: SurfaceBuilder,
  input: StudioVrmHairPartInput,
  spine: (t: number) => MeshVec3,
  skin: (t: number) => MeshSkinBinding,
  [u0, v0, u1, v1]: MeshUvRect,
  rounded = false,
  compact = false,
): void {
  const sides = compact ? 10 : rounded ? 14 : 16;
  const sections = compact ? 14 : 22;
  const { rotation, scale } = input.transform;
  const cap = builder.vertex(spine(0), [(u0 + u1) / 2, v1], skin(0));
  let previous: number[] = [];
  for (let row = 0; row < sections; row += 1) {
    const t = row / sections;
    const offset = spine(t);
    const swell = 0.48 + 0.68 * Math.sin(Math.min(t / 0.29, 1) * Math.PI * 0.5);
    const width = swell * (1 - (rounded ? t ** 1.7 : t)) ** (0.64 + 0.18 * input.part.taper);
    const thickness = width * (0.76 + 0.14 * Math.sin(Math.PI * t));
    const ring: number[] = [];
    const binding = skin(t);
    for (let side = 0; side <= sides; side += 1) {
      const u = side / sides;
      const angle = u * Math.PI * 2;
      // 둘레에 얕은 모발 다발의 능선을 둔다. 축과 실루엣은 스프링이 사용하는 중심선을 따른다.
      const phase = input.part.id === "twin-left" ? Math.PI - angle : angle;
      const clump = 1 + 0.052 * Math.cos(5 * phase + 1.3 * t);
      const radial: MeshVec3 = [Math.cos(angle) * width * clump, 0, Math.sin(angle) * thickness * clump];
      ring.push(builder.vertex(applyTrs(radial, offset, rotation, scale), [meshLerp(u0, u1, u), meshLerp(v1, v0, t)], binding));
    }
    for (let side = 0; side < sides; side += 1) {
      if (row === 0) builder.triangle(cap, ring[side + 1], ring[side]);
      else builder.quad(previous[side], previous[side + 1], ring[side + 1], ring[side]);
    }
    previous = ring;
  }
  const tip = builder.vertex(spine(1), [(u0 + u1) / 2, v0], skin(1));
  for (let side = 0; side < sides; side += 1) builder.triangle(previous[side], previous[side + 1], tip);
}
