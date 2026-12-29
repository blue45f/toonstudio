import { Box3, BufferAttribute, BufferGeometry, Float32BufferAttribute, Mesh, MeshStandardMaterial, type Object3D, Vector3 } from "three";

type Part = Mesh<BufferGeometry, MeshStandardMaterial>;
type Ring = readonly [x: number, y: number, radius: number, angle?: number];
type Fitting = { z: number; rings: readonly Ring[]; leg?: boolean };

const parts = [
  ["FaucetBase", 180, 96, 0.36, 0.57],
  ["FaucetSpout", 156, 84, 0.29, 0.6],
  ["Foot_03", 14592, 2864, 0.3, 0.035],
  ["Foot_-03", 14592, 2866, -0.3, 0.035],
  ["Shell", 1908, 365, 0, 0],
  ["WaterSurface", 36, 24, 0, 0.42],
] as const;
const waterLevel = 0.365;

function finish(geometry: BufferGeometry) {
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
}

// 재질 슬롯과 하위 메시 경로, 원본의 부품별 좌표계는 그대로 둔다.
function shape(part: Part, vertices: number[], uv: number[], faces: number[]) {
  const geometry = part.geometry;
  geometry.setAttribute("position", new Float32BufferAttribute(vertices, 3));
  geometry.setAttribute("uv", new Float32BufferAttribute(uv, 2));
  geometry.setIndex(faces);
  geometry.deleteAttribute("normal");
  geometry.applyMatrix4(part.matrix.clone().invert());
  finish(geometry);
}

/** 원본 도기의 UV와 삼각형을 유지하며 입구를 낮추고, 마지막 네 겹을 수전이 올라갈 둥근 테두리로 편다. */
function porcelain(shell: Part, span: Vector3) {
  const { geometry } = shell;
  const points = geometry.getAttribute("position"), normals = geometry.getAttribute("normal");
  const edge: Vector3[] = [];
  // 바깥쪽과 안쪽의 높이, 가로·세로 실측 반경에 대한 배율. 가장 넓은 둘레로 원본 치수를 지킨다.
  const profile = [
    [[0.348, 0.378 / 0.403202, 0.204 / 0.222028], [0.347, 0.343 / 0.387667, 0.180 / 0.206532]],
    [[0.380, 0.382 / 0.403996, 0.208 / 0.22186], [waterLevel, 0.347 / 0.391596, 0.183 / 0.209491]],
    [[0.390, span.x / 2 / 0.401397, span.z / 2 / 0.219267], [0.397, 0.348 / 0.394531, 0.184 / 0.212419]],
    [[0.412, 0.400 / 0.398744, 0.218 / 0.216619], [0.412, 0.351 / 0.397224, 0.189 / 0.215106]],
  ] as const;
  for (let i = 0; i < points.count; i++) {
    const x = points.getX(i), y = points.getY(i), z = points.getZ(i);
    if (y < 0.37) {
      const t = Math.max(0, (y - 0.029) / 0.35);
      points.setXYZ(i, x * 0.935, 0.054 + 0.295 * t ** 1.4, z * 0.935);
      continue;
    }
    const outside = x * normals.getX(i) + z * normals.getZ(i) > 0;
    const band = y < 0.4 ? 0 : y < 0.5 ? 1 : y < 0.53 ? 2 : 3;
    const [height, sx, sz] = profile[band][outside ? 0 : 1];
    points.setXYZ(i, x * sx, height, z * sz);
    if (height === waterLevel) {
      const point = new Vector3().fromBufferAttribute(points, i);
      if (!edge.some(other => other.distanceToSquared(point) < 1e-12)) edge.push(point);
    }
  }
  points.needsUpdate = true;
  finish(geometry);
  // 같은 위치에서 UV만 갈라진 곳은 원본처럼 하나의 법선을 써서 유약의 반사가 끊기지 않게 한다.
  const seam = new Map<string, number[]>();
  for (let i = 0; i < points.count; i++) {
    const key = [points.getX(i), points.getY(i), points.getZ(i)].join();
    const group = seam.get(key);
    if (group) group.push(i);
    else seam.set(key, [i]);
  }
  const normal = new Vector3(), next = new Vector3();
  for (const group of seam.values()) {
    if (group.length < 2) continue;
    normal.set(0, 0, 0);
    for (const i of group) normal.add(next.fromBufferAttribute(normals, i));
    normal.normalize();
    for (const i of group) normals.setXYZ(i, normal.x, normal.y, normal.z);
  }
  return edge.sort((a, b) => Math.atan2(b.z, b.x) - Math.atan2(a.z, a.x));
}

function fillBath(water: Part, edge: readonly Vector3[]) {
  const vertices = [0, waterLevel, 0], uv = [0.75, 0.375], faces: number[] = [];
  for (const [i, point] of edge.entries()) {
    // 내벽 안으로 1mm 정도 겹쳐 틈을 막고 윗면의 기존 UV 영역만 사용한다.
    const x = point.x * 1.004, z = point.z * 1.004;
    vertices.push(x, point.y, z);
    uv.push(0.75 - point.x / 0.347 * 0.125, 0.375 - point.z / 0.183 * 0.125);
    faces.push(0, i + 1, (i + 1) % edge.length + 1);
  }
  shape(water, vertices, uv, faces);
  water.material.color.setHex(0x54bdce);
  water.material.roughness = 0.21;
  water.material.opacity = 0.74;
}

/** 수전의 굽은 관과 받침의 곡면을 단면으로 잇는다. 양 끝은 반지름 0인 한 점으로 닫는다. */
function fittings(part: Part, pieces: readonly Fitting[]) {
  const vertices: number[] = [], uv: number[] = [], faces: number[] = [];
  const sides = 16;
  for (const [piece, { z, rings, leg }] of pieces.entries()) {
    let previous = 0;
    for (const [row, [x, y, radius, angle = 0]] of rings.entries()) {
      const start = vertices.length / 3;
      for (let i = 0; i < (radius ? sides : 1); i++) {
        const t = i * 2 * Math.PI / sides;
        const r = radius * Math.cos(t), px = x + r * Math.cos(angle), pz = z + radius * Math.sin(t);
        // 넓은 받침 윗면을 실제 도기 바닥의 기울기에 맞춰 안쪽까지 뚫고 나오지 않게 한다.
        const slope = leg ? Math.max(0, (y - 0.058) / 0.036) * (0.265 * (Math.abs(px) - 0.205) + 0.5 * (Math.abs(pz) - 0.08)) : 0;
        vertices.push(px, y + r * Math.sin(angle) + slope, pz);
        uv.push(i / sides, (piece + row / (rings.length - 1)) / pieces.length);
      }
      if (row) {
        for (let i = 0; i < sides; i++) {
          const next = (i + 1) % sides;
          if (row === 1) faces.push(previous, start + i, start + next);
          else if (!radius) faces.push(previous + i, start, previous + next);
          else faces.push(previous + i, start + i, previous + next, previous + next, start + i, start + next);
        }
      }
      previous = start;
    }
  }
  shape(part, vertices, uv, faces);
}

function feet(foot: Part, floor: number, side: number) {
  const rings: Ring[] = [
    [side * 0.247, floor, 0], [side * 0.247, floor, 0.024], [side * 0.245, 0.005, 0.029],
    [side * 0.241, 0.015, 0.028], [side * 0.235, 0.026, 0.021], [side * 0.224, 0.044, 0.014],
    [side * 0.215, 0.058, 0.016], [side * 0.205, 0.074, 0.025], [side * 0.205, 0.094, 0.026],
    [side * 0.205, 0.094, 0],
  ];
  fittings(foot, [-0.08, 0.08].map(z => ({ z, rings, leg: true })));
}

function faucet(base: Part, spout: Part, top: number) {
  const handle: Ring[] = [
    [0.355, 0.408, 0], [0.355, 0.408, 0.016], [0.355, 0.419, 0.016],
    [0.355, 0.425, 0.009], [0.355, 0.442, 0.009], [0.355, 0.445, 0.021],
    [0.355, 0.456, 0.021], [0.355, 0.460, 0.017], [0.355, 0.460, 0],
  ];
  fittings(base, [
    { z: 0, rings: [[0.374, 0.408, 0], [0.374, 0.408, 0.022], [0.374, 0.421, 0.022],
      [0.374, 0.425, 0.017], [0.374, 0.451, 0.017], [0.374, 0.455, 0.015], [0.374, 0.455, 0]] },
    { z: -0.063, rings: handle }, { z: 0.063, rings: handle },
  ]);
  const arch = Array.from({ length: 17 }, (_, i): Ring => {
    const angle = Math.PI * i / 16;
    return [0.296 + 0.078 * Math.cos(angle), top - 0.091 + 0.078 * Math.sin(angle), 0.013, angle];
  });
  fittings(spout, [{ z: 0, rings: [
    [0.374, 0.448, 0], [0.374, 0.448, 0.013], ...arch,
    [0.218, 0.508, 0.013, Math.PI], [0.218, 0.505, 0.017, Math.PI], [0.218, 0.492, 0.017, Math.PI],
    [0.218, 0.492, 0.010, Math.PI], [0.218, 0.505, 0.010, Math.PI], [0.218, 0.505, 0, Math.PI],
  ] }]);
  base.material.color.setHex(0x7890a6);
  base.material.metalness = 0.38;
  base.material.roughness = 0.27;
}

/** 내장 원본을 검증한 파서에서 한 번만 호출한다. 변경된 구조나 재질은 조립하지 않는다. */
export function assembleBathtub(root: Object3D): void {
  if (root.children.length !== parts.length || root.parent || root.position.lengthSq() || root.quaternion.w !== 1
    || !root.scale.equals(new Vector3(1, 1, 1))) return;
  const meshes: Part[] = [];
  for (const [i, [name, indices, vertices, x, y]] of parts.entries()) {
    const node = root.children[i];
    const material = i < 4 ? "FaucetChrome" : i === 4 ? "PorcelainWhite" : "BathWater";
    if (!(node instanceof Mesh) || node.name !== "Bathtub_" + name || node.children.length || !node.visible
      || !(node.geometry instanceof BufferGeometry) || node.geometry.index?.count !== indices
      || !["position", "normal", "uv"].every(key => {
        const attribute = node.geometry.attributes[key];
        return attribute instanceof BufferAttribute && attribute.count === vertices && !attribute.version;
      })
      || !(node.material instanceof MeshStandardMaterial) || node.material.name !== material || node.material.map
      || Math.abs(node.material.roughness - (i < 4 ? 0.1 : i === 4 ? 0.08 : 0.05)) > 1e-6
      || Math.abs(node.material.metalness - (i < 4 ? 0.95 : 0)) > 1e-6
      || Math.abs(node.material.opacity - (i === 5 ? 0.6 : 1)) > 1e-6
      || node.material.color.getHex() !== (i < 4 ? 0xedf0f3 : i === 4 ? 0xfafcfd : 0xc4e7f9)
      || (i < 4 && i > 0 && node.material !== meshes[0].material)
      || node.position.distanceToSquared(new Vector3(x, y, 0)) > 1e-12
      || node.scale.distanceToSquared(i === 5 ? new Vector3(0.74, 0.01, 0.36) : new Vector3(1, 1, 1)) > 1e-12
      || node.quaternion.x || node.quaternion.y || Math.abs(node.quaternion.z - (i === 1 ? -0.624897 : 0)) > 1e-6) return;
    meshes.push(node);
  }
  const [base, spout, front, back, shell, water] = meshes;
  const bounds = new Box3().setFromObject(root, true);
  fillBath(water, porcelain(shell, bounds.getSize(new Vector3())));
  feet(front, bounds.min.y, 1);
  feet(back, bounds.min.y, -1);
  faucet(base, spout, bounds.max.y);
  root.updateMatrixWorld(true);
}
