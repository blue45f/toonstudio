import { BufferGeometry, CatmullRomCurve3, Float32BufferAttribute, Matrix4, Mesh, SkinnedMesh, Vector3 } from "three";

import type { PropMetricSource } from "./studio-vrm-prop-sockets";
import type { PropInstance } from "./studio-vrm-props";
import type { VRM } from "@pixiv/three-vrm";
import type { Object3D } from "three";

// 후드집업 몸판의 목둘레에서 앞가슴과 옆구리를 지나 가방으로 돌아간다.
// 앞중심에서 잰 각도, 밑단~목 높이, 위로 꺾는 각도, 끈 반폭, 옷과의 간격(가방 로컬 m).
const ROUTE = [
  [2.35, 1, 1.39, 0.017, 0.039],
  [1.42, 1, 1.47, 0.019, 0.025],
  [0.85, 1, 0.94, 0.023, 0.022],
  [0.59, 0.94, 0.47, 0.025, 0.020],
  [0.45, 0.875, 0.29, 0.025, 0.017],
  [0.42, 0.81, 0.16, 0.024, 0.013],
  [0.43, 0.74, 0.07, 0.021, 0.013],
  [0.48, 0.66, 0, 0.016, 0.012],
  [0.59, 0.59, 0, 0.013, 0.013],
  [0.94, 0.49, 0, 0.012, 0.010],
  [1.35, 0.43, 0, 0.012, 0.010],
  [1.77, 0.42, 0, 0.012, 0.010],
  [2.18, 0.45, 0, 0.012, 0.012],
  [2.52, 0.49, 0, 0.012, 0.015],
] as const;
const ADJUSTER = 8;
const STEPS = 4;
const ROWS = (ROUTE.length + 1) * STEPS;
const SECTION = [[-0.8, -1], [0.8, -1], [1, -0.5], [1, 0.5], [0.8, 1], [-0.8, 1], [-1, 0.5], [-1, -0.5]];

/** 몸판의 실제 스키닝 결과를 가방 로컬로 가져온다. 소매나 지퍼의 정점은 읽지 않는다. */
function jacketSurface(mesh: SkinnedMesh, inverse: Matrix4) {
  const { attributes, groups, index } = mesh.geometry;
  const body = groups[0], uv = attributes.uv;
  if (!index || !body || body.materialIndex !== 0 || body.count > 24_576 || body.count < 96
    || !uv || !attributes.position || !attributes.skinIndex || !attributes.skinWeight || !mesh.skeleton) return null;
  // hoodedJacketPanels의 첫 그룹은 밑단~목둘레의 타원 링이다. 다른 재단이 오면 끈을 덧대지 않는다.
  const start = index.getX(body.start);
  if (!Number.isInteger(start) || start < 0 || start >= uv.count || uv.getX(start) !== 0 || uv.getY(start) !== 0) return null;
  let rings = 1;
  while (rings <= 128 && start + rings < uv.count && uv.getX(start + rings) === 0) rings++;
  const segments = body.count / (6 * (rings - 1)), end = start + (segments + 1) * rings - 1;
  if (rings < 8 || !Number.isInteger(segments) || segments < 16 || end >= uv.count || end >= attributes.position.count
    || uv.getY(start + rings - 1) !== 1 || uv.getX(end) !== 1 || uv.getY(end) !== 1) return null;
  const transform = inverse.clone().multiply(mesh.matrixWorld);
  const vertex = (i: number) => mesh.getVertexPosition(i, new Vector3()).applyMatrix4(transform);
  return (side: number, angle: number, height: number) => {
    // 가방은 본체를 등 쪽으로 두기 위해 Y축으로 반 바퀴 돌아 있다.
    const u = (side < 0 ? angle / (Math.PI * 2) : 1 - angle / (Math.PI * 2)) * segments;
    const v = height * (rings - 1);
    const row = Math.min(rings - 2, Math.floor(v));
    const index = start + Math.floor(u) * rings + row;
    const column = (i: number) => vertex(i).lerp(vertex(i + 1), v - row);
    return column(index).lerp(column(index + rings), u - Math.floor(u));
  };
}

type JacketSurface = NonNullable<ReturnType<typeof jacketSurface>>;

function strapPath(surface: JacketSurface, side: number) {
  const guides = ROUTE.map(([angle, height, tilt, width, gap]) => {
    const normal = new Vector3(side * Math.sin(angle) * Math.cos(tilt), Math.sin(tilt), -Math.cos(angle) * Math.cos(tilt));
    const point = surface(side, angle, height).addScaledVector(normal, gap);
    return { point, normal, width: Number(width) };
  });
  // 기존 끈과 같은 어깨 봉제선에서 시작해, 아래 주머니 안쪽에서 끝낸다.
  guides.unshift({ point: new Vector3(side * 0.066, 0.134, 0.034), normal: new Vector3(0, 1, 0), width: 0.018 });
  guides.push({ point: new Vector3(side * 0.129, -0.099, 0.02), normal: new Vector3(side, 0, 0), width: 0.012 });
  // 팔을 들어도 끈이 소매산에 걸리지 않게 목과 팔뿌리 사이를 지난다.
  // 백팩의 배율 자체가 양 팔뿌리 간격을 따르므로 가방 로컬에서 폭을 정한다.
  guides[1].point.x = side * 0.059;
  guides[2].point.x = side * 0.063;
  guides[3].point.x = (guides[2].point.x + guides[4].point.x) / 2;
  const front = guides[ADJUSTER].point;
  if (front.z > -0.27 || front.z < -0.64 || Math.abs(front.y) > 0.175
    || guides[2].point.y < 0.13 || guides[2].point.y > 0.32
    || guides.some(({ point }, i) => !Number.isFinite(point.lengthSq()) || point.lengthSq() > 0.65
      || side * point.x < 0.018 || (i && point.distanceTo(guides[i - 1].point) < 0.003))) return null;
  return guides;
}

/** 단면 여덟 점으로 모서리가 둥근 패딩과 가는 허리끈을 잇는다. 두 끝도 닫는다. */
function strapGeometry() {
  const geometry = new BufferGeometry(), indices: number[] = [];
  const size = SECTION.length, cap = (ROWS + 1) * size;
  for (let j = 0; j < size; j++) {
    const next = (j + 1) % size;
    indices.push(cap, next, j, cap + 1, ROWS * size + j, ROWS * size + next);
    for (let row = 0; row < ROWS; row++) {
      const a = row * size + j, b = row * size + next;
      indices.push(a, b, a + size, b, b + size, a + size);
    }
  }
  geometry.setAttribute("position", new Float32BufferAttribute(new Float32Array((cap + 2) * 3), 3));
  geometry.setIndex(indices);
  return geometry;
}

function updateStrap(geometry: BufferGeometry, guides: NonNullable<ReturnType<typeof strapPath>>, adjuster: Mesh) {
  const curve = new CatmullRomCurve3(guides.map(({ point }) => point));
  const positions = geometry.getAttribute("position");
  const point = new Vector3(), tangent = new Vector3(), normal = new Vector3(), across = new Vector3(), p = new Vector3();
  for (let row = 0; row <= ROWS; row++) {
    const i = Math.min(guides.length - 2, Math.floor(row / STEPS));
    const t = row / STEPS - i, a = guides[i], b = guides[i + 1];
    curve.getPoint(row / ROWS, point);
    curve.getTangent(row / ROWS, tangent);
    normal.lerpVectors(a.normal, b.normal, t).normalize();
    across.crossVectors(normal, tangent).normalize();
    normal.crossVectors(tangent, across).normalize();
    const width = a.width + t * (b.width - a.width);
    if (row === ADJUSTER * STEPS) {
      adjuster.position.copy(point).addScaledVector(normal, 0.005);
      adjuster.quaternion.setFromRotationMatrix(new Matrix4().makeBasis(across, tangent.clone().negate(), normal));
    }
    for (let j = 0; j < SECTION.length; j++) {
      const [x, y] = SECTION[j];
      p.copy(point).addScaledVector(across, x * width).addScaledVector(normal, y * width * 0.245);
      positions.setXYZ(row * SECTION.length + j, p.x, p.y, p.z);
    }
    if (row === 0 || row === ROWS) positions.setXYZ(positions.count - (row ? 1 : 2), point.x, point.y, point.z);
  }
  positions.needsUpdate = true;
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
}

function strapAssembly(object: Object3D, side: number) {
  const prefix = side < 0 ? "Backpack_Left" : "Backpack_Right";
  const strap = object.getObjectByName(prefix + "ShoulderStrap");
  const pad = object.getObjectByName(prefix + "StrapPad");
  const adjuster = object.getObjectByName(prefix + "Adjuster");
  if (!(strap instanceof Mesh) || !(pad instanceof Mesh) || !(adjuster instanceof Mesh)
    || !strap.parent || strap.parent !== pad.parent || strap.parent !== adjuster.parent
    || !strap.visible || !pad.visible || !adjuster.visible || !strap.matrix.equals(new Matrix4())) return null;
  const meshes = [strap, ...strap.children.filter((o): o is Mesh => o instanceof Mesh && o.name === strap.name + ":outline")];
  const originals = meshes.map(m => m.geometry);
  const position = adjuster.position.clone(), quaternion = adjuster.quaternion.clone();
  const geometry = strapGeometry();
  return {
    parent: strap.parent,
    apply(guides: NonNullable<ReturnType<typeof strapPath>>) {
      updateStrap(geometry, guides, adjuster);
      meshes.forEach(m => { m.geometry = geometry; });
      pad.visible = false;
    },
    restore() {
      meshes.forEach((m, i) => { m.geometry = originals[i]; });
      pad.visible = true;
      adjuster.position.copy(position);
      adjuster.quaternion.copy(quaternion);
    },
    dispose() { geometry.dispose(); },
  };
}

/** 원본 GLB의 복제 인스턴스에만 적용한다. 수동 보정 또는 미확인 의상은 원래 끈을 쓴다. */
export function createStudioVrmBackpackStraps(vrm: VRM, object: Object3D, item: PropInstance, source?: PropMetricSource) {
  const rig = item.rig;
  if (item.propId !== "backpack" || item.bone !== "chest" || source !== "measured"
    || rig?.mode !== "auto" || rig.anchorId !== "surface" || !rig.autoScale || rig.deltaScale !== 1
    || rig.deltaPosition.some(v => v !== 0) || rig.deltaRotationDeg.some(v => v !== 0)) return null;
  const bones = (["hips", "spine", "chest"] as const).map(b => vrm.humanoid?.getRawBoneNode?.(b));
  if (!bones[0] || !bones[1] || !bones[2]) return null;
  const left = strapAssembly(object, -1), right = strapAssembly(object, 1);
  if (!left || !right || left.parent !== right.parent) {
    left?.dispose();
    right?.dispose();
    return null;
  }
  const inverse = new Matrix4(), relative = new Matrix4(), previous = bones.map(() => new Matrix4());
  let jacket: SkinnedMesh | undefined, active = false, disposed = false;
  function restore() {
    if (active) {
      left?.restore();
      right?.restore();
      active = false;
    }
    return false;
  }
  return {
    update() {
      if (disposed) return false;
      const current = vrm.scene.children.find(o => o.name === "wardrobe:outer:hoodie" && o.visible);
      if (!(current instanceof SkinnedMesh)) {
        jacket = undefined;
        return restore();
      }
      inverse.copy(left.parent.matrixWorld).invert();
      let changed = current !== jacket;
      for (const [i, bone] of bones.entries()) {
        if (!bone) return restore();
        bone.updateWorldMatrix(true, false);
        relative.multiplyMatrices(inverse, bone.matrixWorld);
        if (!relative.equals(previous[i])) changed = true;
        previous[i].copy(relative);
      }
      if (!changed) return active;
      jacket = current;
      current.updateMatrixWorld(true);
      const surface = jacketSurface(current, inverse);
      if (!surface) return restore();
      try {
        const a = strapPath(surface, -1), b = strapPath(surface, 1);
        if (!a || !b) return restore();
        left.apply(a);
        right.apply(b);
      } catch {
        // 표집 도중 외부 골격이 바뀌어도 한쪽 끈만 남기지 않는다.
        left.restore();
        right.restore();
        active = false;
        return false;
      }
      active = true;
      return true;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      restore();
      left.dispose();
      right.dispose();
    },
  };
}
