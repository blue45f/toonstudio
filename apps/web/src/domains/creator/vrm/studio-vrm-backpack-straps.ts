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
const SIDE_VERTICES = (ROWS + 1) * SECTION.length + 2;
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
  geometry.setAttribute("position", new Float32BufferAttribute(new Float32Array(2 * SIDE_VERTICES * 3), 3));
  geometry.setIndex(indices.concat(indices.map(i => i + SIDE_VERTICES)));
  return geometry;
}

function updateStrap(geometry: BufferGeometry, guides: NonNullable<ReturnType<typeof strapPath>>, adjuster: Object3D, offset: number) {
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
      positions.setXYZ(offset + row * SECTION.length + j, p.x, p.y, p.z);
    }
    if (row === 0 || row === ROWS) positions.setXYZ(offset + SIDE_VERTICES - (row ? 1 : 2), point.x, point.y, point.z);
  }
}

function bindOutline(mesh: Mesh) {
  const original = mesh.geometry;
  const layers = [mesh, ...mesh.children.filter((o): o is Mesh => o instanceof Mesh && o.name === mesh.name + ":outline")];
  return (geometry = original) => {
    for (const layer of layers) layer.geometry = geometry;
  };
}

/** 본체와 묶어 그리는 버클 정점만 조절구의 움직임에 맞춰 옮긴다. 기준점은 GLB 로컬이다. */
function strapAssembly(object: Object3D) {
  const strap = object.getObjectByName("Backpack_LeftShoulderStrap");
  const zipper = object.getObjectByName("Backpack_MainZipper");
  const left = object.getObjectByName("Backpack_LeftAdjuster");
  const right = object.getObjectByName("Backpack_RightAdjuster");
  const parent = strap?.parent;
  if (!parent || !left || !right || !(strap instanceof Mesh) || !(zipper instanceof Mesh)
    || [zipper, left, right].some(node => node.parent !== parent)
    || !strap.visible || !zipper.visible || !strap.matrix.equals(new Matrix4()) || !zipper.matrix.equals(new Matrix4())) return null;

  const { position, normal, _adjuster: side } = zipper.geometry.attributes;
  if (!side || !position || !normal || position.count !== side.count || normal.count !== side.count) return null;
  const moving = [left, right].map(node => ({
    node, position: node.position.clone(), rotation: node.quaternion.clone(),
    fromRest: node.matrix.clone().invert(), indices: [] as number[],
  }));
  for (let i = 0; i < side.count; i++) {
    const id = side.getX(i);
    if (id !== 0 && id !== 1 && id !== 2) return null;
    if (id) moving[id - 1].indices.push(i);
  }
  if (moving.some(part => !part.indices.length)) return null;
  const webbing = strapGeometry(), metal = zipper.geometry.clone();
  const applyStrap = bindOutline(strap), applyMetal = bindOutline(zipper);
  const point = new Vector3(), transform = new Matrix4();
  type Path = NonNullable<ReturnType<typeof strapPath>>;
  return {
    parent,
    apply(a: Path, b: Path) {
      updateStrap(webbing, a, left, 0);
      updateStrap(webbing, b, right, SIDE_VERTICES);
      webbing.attributes.position.needsUpdate = true;
      webbing.computeVertexNormals();
      webbing.computeBoundingSphere();
      const vertices = metal.attributes.position, normals = metal.attributes.normal;
      for (const { node, fromRest, indices } of moving) {
        node.updateMatrix();
        transform.multiplyMatrices(node.matrix, fromRest);
        for (const i of indices) {
          point.fromBufferAttribute(position, i).applyMatrix4(transform);
          vertices.setXYZ(i, point.x, point.y, point.z);
          point.fromBufferAttribute(normal, i).transformDirection(transform);
          normals.setXYZ(i, point.x, point.y, point.z);
        }
      }
      vertices.needsUpdate = normals.needsUpdate = true;
      metal.computeBoundingSphere();
      applyStrap(webbing);
      applyMetal(metal);
    },
    restore() {
      applyStrap();
      applyMetal();
      for (const { node, position, rotation } of moving) {
        node.position.copy(position);
        node.quaternion.copy(rotation);
        node.updateMatrix();
      }
    },
    dispose() {
      webbing.dispose();
      metal.dispose();
    },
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
  const straps = strapAssembly(object);
  if (!straps) return null;
  const inverse = new Matrix4(), relative = new Matrix4(), previous = bones.map(() => new Matrix4());
  let jacket: SkinnedMesh | undefined, active = false, disposed = false;
  function restore() {
    if (active) {
      straps?.restore();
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
      inverse.copy(straps.parent.matrixWorld).invert();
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
        straps.apply(a, b);
      } catch {
        // 표집 도중 외부 골격이 바뀌어도 한쪽 끈만 남기지 않는다.
        straps.restore();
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
      straps.dispose();
    },
  };
}
