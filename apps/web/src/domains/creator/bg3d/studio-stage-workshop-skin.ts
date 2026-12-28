import type { SkinnedMesh } from "three";

import { GALLERY_CURATOR, POTTERY_MENTOR, STAR_ATLAS_KEEPER } from "../contracts/studio-bg3d-attributed-props";

// 같은 53관절 이름을 쓰는 외부 모델도 있다. 검증된 해시와 원본별 정점 수가 모두 맞아야 한다.
const workshopVerticesByHash = new Map<string, number>([
  [POTTERY_MENTOR.sha256, 38_004], [GALLERY_CURATOR.sha256, 35_618], [STAR_ATLAS_KEEPER.sha256, 35_377],
]);

export function workshopVertexCount(hash: string | undefined) {
  return hash ? workshopVerticesByHash.get(hash) : undefined;
}

export function matchesWorkshopLegs(mesh: SkinnedMesh, vertices: number) {
  const { bones } = mesh.skeleton;
  if (bones.length !== 53 || mesh.geometry.getAttribute("position")?.count !== vertices) return false;
  const named = new Map(bones.map(bone => [bone.name, bone]));
  const root = named.get("Root"), hips = named.get("Hips");
  if (named.size !== bones.length || !root || !hips || hips.parent !== root) return false;
  for (const side of ["Left", "Right"]) {
    let parent = hips;
    for (const part of ["UpLeg", "Leg", "Foot", "ToeBase"]) {
      const bone = named.get(side + part);
      if (!bone || bone.parent !== parent) return false;
      parent = bone;
    }
  }
  return true;
}
