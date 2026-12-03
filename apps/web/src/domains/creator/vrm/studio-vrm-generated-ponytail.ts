import { studioVrmHairStrandSpine } from "./studio-vrm-hair-rig";
import { applyTrs, eulerXyzMatrix, meshLerp, type MeshSkinBinding, type MeshUvRect, type MeshVec3, type SurfaceBuilder } from "./studio-vrm-humanoid-mesh-geometry";

import type { StudioVrmHairPartInput, StudioVrmHairPartTransform } from "./studio-vrm-hair-rig";

/** 셰이퍼 오버레이와 같은 매듭 내부 앵커에 꼬리를 심고, 모발을 목 뒤로 내린다. */
export function fitGeneratedPonytail(tail: StudioVrmHairPartInput, knot: StudioVrmHairPartTransform): StudioVrmHairPartInput {
  const root = applyTrs([0, 0, -0.35], knot.translation, knot.rotation, knot.scale);
  const { scale } = tail.transform;
  const rotation = eulerXyzMatrix(Math.abs(tail.part.rotation[0]), 0, 0);
  const travel = applyTrs([0, -1, 0], [0, 0, 0], rotation, scale);
  const translation: MeshVec3 = [root[0] + travel[0], root[1] + travel[1], root[2] + travel[2]];
  const transform = { translation, rotation, scale };
  const spine = (t: number): MeshVec3 => {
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
): void {
  const sides = 16;
  const sections = 22;
  const { rotation, scale } = input.transform;
  const cap = builder.vertex(spine(0), [(u0 + u1) / 2, v1], skin(0));
  let previous: number[] = [];
  for (let row = 0; row < sections; row += 1) {
    const t = row / sections;
    const offset = spine(t);
    const swell = 0.48 + 0.68 * Math.sin(Math.min(t / 0.29, 1) * Math.PI * 0.5);
    const width = swell * (1 - t) ** (0.64 + 0.18 * input.part.taper);
    const thickness = width * (0.76 + 0.14 * Math.sin(Math.PI * t));
    const ring: number[] = [];
    const binding = skin(t);
    for (let side = 0; side <= sides; side += 1) {
      const u = side / sides;
      const angle = u * Math.PI * 2;
      // 둘레에 얕은 모발 다발의 능선을 둔다. 축과 실루엣은 스프링이 사용하는 중심선을 따른다.
      const clump = 1 + 0.052 * Math.cos(5 * angle + 1.3 * t);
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
