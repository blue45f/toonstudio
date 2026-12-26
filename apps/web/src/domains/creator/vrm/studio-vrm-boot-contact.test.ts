import { VRMUtils, type VRM } from "@pixiv/three-vrm";
import { Box3, Ray, SkinnedMesh, Triangle, Vector3, type BufferGeometry } from "three";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { studioVrmAuthoringPositionRows } from "./studio-vrm-authoring-positions";
import { prepareStudioVrmBootContact } from "./studio-vrm-boot-contact";
import { loadBundledCharacter } from "./studio-vrm-bundled-character.test-fixture";
import { prepareStudioVrmPortraitSurface } from "./studio-vrm-portrait-surface";

const FILE = "toonstudio-hero-v1/rofan-duke.vrm";
const SOURCE = { bundledUrl: "/vrm/" + FILE };
let vrm: VRM;
beforeEach(async () => { vrm = await loadBundledCharacter(FILE); });
afterEach(() => { VRMUtils.deepDispose(vrm.scene); });

function part(name: string) {
  const mesh = vrm.scene.getObjectByName(name);
  if (!(mesh instanceof SkinnedMesh)) throw new Error(name);
  return mesh;
}

function faces(geometry: BufferGeometry) {
  const positions = geometry.getAttribute("position");
  const indices = geometry.index;
  if (!indices) throw new Error("부츠의 삼각형이 필요합니다.");
  const found: Triangle[] = [];
  for (let i = 0; i < indices.count; i += 3) {
    const face = new Triangle();
    face.a.fromBufferAttribute(positions, indices.getX(i));
    face.b.fromBufferAttribute(positions, indices.getX(i + 1));
    face.c.fromBufferAttribute(positions, indices.getX(i + 2));
    found.push(face);
  }
  return found;
}

// 각 발의 발등 아래 정점마다 같은 높이와 깊이에 있는 부츠의 안팎 경계를 찾는다.
// 양쪽 발을 따로 재야 반대 발의 면까지 길이를 재서 안쪽 돌출을 놓치지 않는다.
function clearance(side: number) {
  const boot = ["main", "sole"].flatMap(piece => faces(part("TS_HeroGar_combat-boots_" + piece).geometry))
    .filter(({ a }) => a.x * side > 0)
    .map(face => ({ face, bounds: new Box3().setFromPoints([face.a, face.b, face.c]) }));
  const foot = part("TS_Body").geometry.getAttribute("position");
  const ray = new Ray(new Vector3(), new Vector3(1, 0, 0));
  const hit = new Vector3();
  let minimum = Infinity;
  for (let i = 0; i < foot.count; i++) {
    const x = foot.getX(i), y = foot.getY(i), z = foot.getZ(i);
    if (x * side <= 0 || y > 0.075) continue;
    ray.origin.set(-1, y, z);
    let left = Infinity, right = -Infinity;
    for (const { face, bounds: { min, max } } of boot) {
      if (y < min.y || y > max.y || z < min.z || z > max.z) continue;
      if (!ray.intersectTriangle(face.a, face.b, face.c, false, hit)) continue;
      left = Math.min(left, hit.x);
      right = Math.max(right, hit.x);
    }
    minimum = Math.min(minimum, x - left, right - x);
  }
  return minimum;
}

describe("카시안 부츠 안쪽", () => {
  it("양쪽 발가락과 뒤꿈치가 부츠 안에 남고 밑창 높이·끈·발은 그대로다", () => {
    const upper = part("TS_HeroGar_combat-boots_main");
    const sole = part("TS_HeroGar_combat-boots_sole");
    const lace = part("TS_HeroGar_combat-boots_lace");
    const before = [upper.geometry, sole.geometry] as const;
    const laceBefore = lace.geometry;
    const foot = part("TS_Body").geometry.getAttribute("position");
    for (const side of [-1, 1]) expect(clearance(side)).toBeLessThan(-0.005);

    prepareStudioVrmPortraitSurface(vrm.scene, SOURCE);
    for (const side of [-1, 1]) expect(clearance(side)).toBeGreaterThan(0.001);
    expect(lace.geometry).toBe(laceBefore);
    const now = part("TS_Body").geometry.getAttribute("position");
    // 손목 등 별도 보정이 적용되는 부위는 제외한다.
    for (let i = 0; i < foot.count; i++) {
      if (foot.getY(i) < 0.20 && (foot.getX(i) !== now.getX(i) || foot.getY(i) !== now.getY(i)
        || foot.getZ(i) !== now.getZ(i))) throw new Error("발이 달라졌습니다.");
    }
    for (const [old, mesh] of [[before[0], upper], [before[1], sole]] as const) {
      const current = mesh.geometry;
      expect(current).not.toBe(old);
      expect(studioVrmAuthoringPositionRows(current)?.length).toBeGreaterThan(0);
      expect(current.index?.array).toEqual(old.index?.array);
      for (const attr of ["skinIndex", "skinWeight", "uv", "normal"]) {
        expect(current.getAttribute(attr).array).toEqual(old.getAttribute(attr).array);
      }
      const p = current.getAttribute("position"), q = old.getAttribute("position");
      let maxShift = 0;
      for (let i = 0; i < p.count; i++) {
        if (p.getY(i) !== q.getY(i)) throw new Error("바닥 높이가 달라졌습니다.");
        maxShift = Math.max(maxShift, Math.hypot(p.getX(i) - q.getX(i), p.getZ(i) - q.getZ(i)));
      }
      expect(maxShift).toBeLessThan(0.00751);
      const original = faces(old);
      const n = new Vector3(), m = new Vector3();
      expect(faces(current).some((face, i) => {
        const prev = original[i];
        return !prev || face.getNormal(n).dot(prev.getNormal(m)) <= 0;
      })).toBe(false);
    }
    const current = sole.geometry;
    prepareStudioVrmBootContact(vrm.scene, SOURCE);
    expect(sole.geometry).toBe(current);
  });

  it("비슷한 신발을 신은 사용자 모델과 갑피 한 점만 바뀐 모델은 양쪽 부품을 모두 보존한다", () => {
    const upper = part("TS_HeroGar_combat-boots_main");
    const sole = part("TS_HeroGar_combat-boots_sole");
    const top = upper.geometry, bottom = sole.geometry;
    prepareStudioVrmBootContact(vrm.scene, { bundledUrl: "blob:custom" });
    expect(upper.geometry).toBe(top);
    expect(sole.geometry).toBe(bottom);
    const p = top.getAttribute("position");
    p.setX(0, p.getX(0) + 0.0001);
    prepareStudioVrmBootContact(vrm.scene, SOURCE);
    expect(upper.geometry).toBe(top);
    expect(sole.geometry).toBe(bottom);
  });
});
