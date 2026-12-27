import { Vector3, type SkinnedMesh } from "three";

type Regions = { knee: number[]; foot: number[] };
const surfaces = new WeakMap<SkinnedMesh, readonly [Regions, Regions]>();

/** 무릎 자세를 쓰는 인물만 스킨에서 가장 강하게 연결된 뼈별로 정점을 한 번 나눈다. */
function legSurfaces(mesh: SkinnedMesh) {
  const cached = surfaces.get(mesh);
  if (cached) return cached;
  const indices = mesh.geometry.getAttribute("skinIndex");
  const weights = mesh.geometry.getAttribute("skinWeight");
  const sides: [Regions, Regions] = [{ knee: [], foot: [] }, { knee: [], foot: [] }];
  const groups = mesh.skeleton.bones.map(bone => {
    const match = /^(?:mixamorig:?)?(Left|Right)(UpLeg|Leg|Foot|ToeBase|Toe_End)$/u.exec(bone.name);
    if (!match) return null;
    return sides[match[1] === "Left" ? 0 : 1][match[2].endsWith("Leg") ? "knee" : "foot"];
  });
  for (let i = 0; i < indices.count; i++) {
    let max = 0;
    let group: number[] | null = null;
    for (let k = 0; k < 4; k++) {
      const weight = weights.getComponent(i, k);
      if (weight > max) {
        max = weight;
        group = groups[indices.getComponent(i, k)];
      }
    }
    group?.push(i);
  }
  surfaces.set(mesh, sides);
  return sides;
}

/** 무릎은 정강이 길이의 3분의 1 안에 있는 표면만 재서 뒷발과 구분한다. */
export function stageLegSupport(mesh: SkinnedMesh, side: number, knee?: { center: Vector3; shin: number }) {
  const points = legSurfaces(mesh)[side === 1 ? 0 : 1];
  const vertex = new Vector3();
  let y = Infinity;
  for (const index of knee ? points.knee : points.foot) {
    mesh.getVertexPosition(index, vertex).applyMatrix4(mesh.matrixWorld);
    if (knee && vertex.distanceToSquared(knee.center) > knee.shin ** 2 / 9) continue;
    y = Math.min(y, vertex.y);
  }
  return y;
}
