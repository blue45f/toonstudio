import { VRMUtils, type VRM } from "@pixiv/three-vrm";
import { Box3, Matrix4, Ray, SkinnedMesh, Vector3 } from "three";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { studioVrmAuthoringPositionRows } from "./studio-vrm-authoring-positions";
import { loadBundledCharacter } from "./studio-vrm-bundled-character.test-fixture";
import { prepareStudioVrmPortraitSurface } from "./studio-vrm-portrait-surface";
import { prepareStudioVrmSneakerContact } from "./studio-vrm-sneaker-contact";

const FILE = "toonstudio-hero-v1/academy-male.vrm";
const SOURCE = { bundledUrl: "/vrm/" + FILE };
let vrm: VRM;
beforeEach(async () => { vrm = await loadBundledCharacter(FILE); });
afterEach(() => { VRMUtils.deepDispose(vrm.scene); });

function part(name: string) {
  const mesh = vrm.scene.getObjectByName(name);
  if (!(mesh instanceof SkinnedMesh)) throw new Error(name);
  return mesh;
}

function corners(mesh: SkinnedMesh, frame: Matrix4, sign: number) {
  const vertices = mesh.geometry.getAttribute("position");
  const indices = mesh.geometry.index;
  if (!indices) throw new Error("신발의 삼각형이 필요합니다.");
  const points = Array.from({ length: vertices.count }, (_, i) =>
    mesh.getVertexPosition(i, new Vector3()).applyMatrix4(mesh.matrixWorld).applyMatrix4(frame),
  );
  const faces = [];
  for (let i = 0; i < indices.count; i += 3) {
    if (vertices.getX(indices.getX(i)) * sign <= 0) continue;
    const a = points[indices.getX(i)], b = points[indices.getX(i + 1)], c = points[indices.getX(i + 2)];
    if (!a || !b || !c) throw new Error("신발 삼각형의 꼭짓점이 없습니다.");
    faces.push({ a, b, c, box: new Box3().setFromPoints([a, b, c]) });
  }
  return faces;
}

// 움직인 발등을 기준으로 끈 단면의 위·아래와 발바닥 양쪽의 가죽 경계를 잰다.
function contact(side: "left" | "right") {
  const upper = part("TS_HeroGar_sneakers_main"), lace = part("TS_HeroGar_sneakers_lace");
  const foot = vrm.humanoid.getRawBoneNode(side === "left" ? "leftFoot" : "rightFoot");
  const id = upper.skeleton.bones.findIndex(bone => bone === foot);
  const bind = upper.skeleton.boneInverses[id];
  if (!foot || !bind) throw new Error("신발과 발목 관절을 찾지 못했습니다.");
  const frame = new Matrix4().multiplyMatrices(foot.matrixWorld, bind).invert();
  const sign = side === "left" ? 1 : -1;
  const leather = corners(upper, frame, sign);
  const ray = new Ray(new Vector3(), new Vector3(0, -1, 0));
  const hit = new Vector3();
  const distance = (i: number) => {
    const p = lace.getVertexPosition(i, new Vector3()).applyMatrix4(lace.matrixWorld).applyMatrix4(frame);
    ray.origin.set(p.x, 1, p.z);
    let top = -Infinity;
    for (const { a, b, c, box: { min, max } } of leather) {
      if (p.x < min.x || p.x > max.x || p.z < min.z || p.z > max.z) continue;
      if (ray.intersectTriangle(a, b, c, false, hit)) top = Math.max(top, hit.y);
    }
    return p.y - top;
  };
  let gap = -Infinity, visible = Infinity, tips = -Infinity;
  for (let start = sign > 0 ? 0 : 250; start < (sign > 0 ? 250 : 500); start += 50) {
    for (const [base, step] of [[0, 3], [18, 2], [30, 3]] as const) {
      const ring = Array.from({ length: 6 }, (_, k) => distance(start + base + step * k));
      gap = Math.max(gap, Math.min(...ring));
      visible = Math.min(visible, Math.max(...ring));
    }
    tips = Math.max(tips, distance(start + 48), distance(start + 49));
  }

  const shell = leather.concat(corners(part("TS_HeroGar_sneakers_sole"), frame, sign));
  ray.direction.set(1, 0, 0);
  let clearance = Infinity;
  const body = part("TS_Body"), vertex = body.geometry.getAttribute("position");
  for (let i = 0; i < vertex.count; i++) {
    if (vertex.getX(i) * sign <= 0 || vertex.getY(i) > 0.060) continue;
    const p = body.getVertexPosition(i, new Vector3()).applyMatrix4(body.matrixWorld).applyMatrix4(frame);
    ray.origin.set(-1, p.y, p.z);
    let left = Infinity, right = -Infinity;
    for (const { a, b, c, box: { min, max } } of shell) {
      if (p.y < min.y || p.y > max.y || p.z < min.z || p.z > max.z) continue;
      if (!ray.intersectTriangle(a, b, c, false, hit)) continue;
      left = Math.min(left, hit.x);
      right = Math.max(right, hit.x);
    }
    clearance = Math.min(clearance, p.x - left, right - p.x);
  }
  return { gap, visible, tips, clearance };
}

function move(ankle: number, toes: number) {
  for (const side of ["left", "right"] as const) {
    const foot = vrm.humanoid.getNormalizedBoneNode(`${side}Foot`);
    const tip = vrm.humanoid.getNormalizedBoneNode(`${side}Toes`);
    if (!foot || !tip) throw new Error("발목과 발가락 관절이 필요합니다.");
    foot.rotation.set(ankle * Math.PI / 180, 0, 0);
    tip.rotation.set(toes * Math.PI / 180, 0, 0);
  }
  vrm.scene.position.set(0.4, -0.15, 0.7);
  vrm.scene.rotation.y = 1.3195;
  vrm.update(0);
  vrm.scene.updateMatrixWorld(true);
}

describe("지후의 운동화", () => {
  it.each([false, true])("양발의 끈 양끝이 갑피에 붙고 발끝까지 들어간다. 뼈 통합 %s", combined => {
    if (combined) VRMUtils.combineSkeletons(vrm.scene);
    move(0, 0);
    for (const side of ["left", "right"] as const) {
      const before = contact(side);
      expect(before.gap).toBeGreaterThan(0.02);
      expect(before.clearance).toBeLessThan(-0.001);
    }
    prepareStudioVrmPortraitSurface(vrm.scene, SOURCE);
    for (const [ankle, toes] of [[0, 0], [35, 40], [-35, -40], [-40, 60], [40, -45]] as const) {
      move(ankle, toes);
      for (const side of ["left", "right"] as const) {
        const result = contact(side);
        const pose = [side, ankle, toes].join(" ");
        expect(result.gap, pose).toBeLessThan(0);
        expect(result.tips, pose).toBeLessThan(0);
        expect(result.visible, pose).toBeGreaterThan(0);
        expect(result.clearance, pose).toBeGreaterThan(0.0005);
      }
    }
  });

  it("신발만 복제해 원본 펜선과 재질·바닥 높이를 보존하고 다시 열어도 더 움직이지 않는다", () => {
    const body = part("TS_Body").geometry;
    const shoes = ["main", "lace", "sole"].map(name => {
      const mesh = part("TS_HeroGar_sneakers_" + name);
      return { mesh, geometry: mesh.geometry, material: mesh.material };
    });
    prepareStudioVrmSneakerContact(vrm.scene, SOURCE);
    expect(part("TS_Body").geometry).toBe(body);
    for (const { mesh, geometry, material } of shoes) {
      const current = mesh.geometry;
      expect(current).not.toBe(geometry);
      expect(mesh.material).toBe(material);
      expect(current.index?.array).toEqual(geometry.index?.array);
      expect(current.getAttribute("uv").array).toEqual(geometry.getAttribute("uv").array);
      const original = geometry.getAttribute("position");
      const position = current.getAttribute("position");
      const weight = current.getAttribute("skinWeight");
      const rows = studioVrmAuthoringPositionRows(current);
      if (!rows?.length) throw new Error("원본 펜선 좌표를 보존해야 합니다.");
      let cursor = 0;
      for (let vertex = 0; vertex < original.count; vertex++) {
        const x = original.getX(vertex), y = original.getY(vertex), z = original.getZ(vertex);
        if (mesh.name.endsWith("_sole") && y !== position.getY(vertex)) throw new Error("밑창의 높이가 달라졌습니다.");
        const w = [weight.getX(vertex), weight.getY(vertex), weight.getZ(vertex), weight.getW(vertex)];
        if (w.some(v => v < 0) || Math.abs(w.reduce((a, b) => a + b) - 1) > 1e-6) throw new Error("관절의 가중치가 틀립니다.");
        if (rows[cursor] === vertex) {
          if (x !== rows[cursor + 1] || y !== rows[cursor + 2] || z !== rows[cursor + 3]) throw new Error("원본 좌표가 틀립니다.");
          cursor += 4;
        } else if (x !== position.getX(vertex) || y !== position.getY(vertex) || z !== position.getZ(vertex)) {
          throw new Error("위치가 바뀐 정점의 원본 좌표가 빠졌습니다.");
        }
      }
      expect(cursor).toBe(rows.length);
      prepareStudioVrmSneakerContact(vrm.scene, SOURCE);
      expect(mesh.geometry).toBe(current);
    }
  });

  it("미등록·다른 신발·끈 교체·밑창 편집의 경우 세 부품을 모두 보존한다", () => {
    const upper = part("TS_HeroGar_sneakers_main");
    const lace = part("TS_HeroGar_sneakers_lace");
    const sole = part("TS_HeroGar_sneakers_sole");
    const original = [upper, lace, sole].map(mesh => ({ mesh, geometry: mesh.geometry }));
    const verify = () => {
      for (const { mesh, geometry } of original) expect(mesh.geometry).toBe(geometry);
    };
    for (const bundledUrl of ["blob:user-shoe", "/vrm/toonstudio-hero-v1/chibi-mascot.vrm"]) {
      prepareStudioVrmSneakerContact(vrm.scene, { bundledUrl });
      verify();
    }
    lace.position.z = 0.005;
    prepareStudioVrmSneakerContact(vrm.scene, SOURCE);
    verify();
    lace.position.z = 0;
    const p = sole.geometry.getAttribute("position");
    p.setX(0, p.getX(0) + 0.001);
    prepareStudioVrmSneakerContact(vrm.scene, SOURCE);
    verify();
  });
});
