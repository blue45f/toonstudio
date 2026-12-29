import { BufferGeometry, Float32BufferAttribute, Matrix4, Mesh, Vector3, type Object3D } from "three";

// 가방 로컬 mm 단위의 단면 중심(X, Y, Z), 반폭, 반두께. 오른쪽을 기준으로 좌우를 대칭으로 놓는다.
// 어깨 꼭대기(+150.9)와 패드 앞면(-265.28)은 착용 피팅과 장면 배치에 쓰이는 원래 외곽이다.
const STRAP = [
  [66, 134, 34, 18, 4],
  [66, 141, -49, 18, 5],
  [68, 144.9, -103, 19, 6],
  [73, 141, -156, 21, 7],
  [81, 127, -201, 22, 8],
  [88, 103, -233, 23, 9],
  [92, 70, -251, 23, 9],
  [92, 33, -256.28, 23, 9],
  [92, -14, -251, 22, 8],
  [92, -46, -245, 18, 6],
  [92, -61, -242, 13, 4],
  // 폭 24mm의 띠가 금속 조절구 안을 통과한 뒤 옆주머니 안쪽으로 돌아온다.
  [92, -75, -241, 12, 3],
  [92, -105, -241, 12, 3],
  [95, -122, -235, 12, 3],
  [105, -135, -218, 12, 3],
  [115, -139, -186, 12, 3],
  [122, -134, -135, 12, 3],
  [126, -120, -70, 12, 3],
  [129, -99, 20, 12, 3],
] as const;

const SECTION = [
  [-0.8, -1], [0.8, -1], [1, -0.5], [1, 0.5], [0.8, 1], [-0.8, 1], [-1, 0.5], [-1, -0.5],
] as const;

function strapGeometry() {
  const positions: number[] = [], faces: number[] = [];
  const tangent = new Vector3(), outward = new Vector3(), across = new Vector3(), point = new Vector3();
  const size = SECTION.length, last = STRAP.length - 1;
  const centers = STRAP.map(([x, y, z]) => new Vector3(x, y, z));
  const end = last * size, cap = end + size;
  for (const [i, center] of centers.entries()) {
    const [, , , width, depth] = STRAP[i];
    tangent.subVectors(centers[i + 1] ?? center, centers[i - 1] ?? center);
    outward.set(0, -tangent.z, tangent.y).normalize();
    across.crossVectors(outward, tangent).normalize();
    for (const [x, y] of SECTION) {
      point.copy(center).addScaledVector(across, x * width).addScaledVector(outward, y * depth);
      positions.push(point.x / 1000, point.y / 1000, point.z / 1000);
    }
  }
  for (const center of [centers[0], centers[last]]) positions.push(center.x / 1000, center.y / 1000, center.z / 1000);
  for (let j = 0; j < size; j++) {
    const next = (j + 1) % size;
    faces.push(cap, next, j, cap + 1, end + j, end + next);
    for (let row = 0; row < end; row += size) {
      const a = row + j, b = row + next;
      faces.push(a, b, a + size, b, b + size, a + size);
    }
  }
  // 왼쪽은 반사하면서 삼각형의 감는 순서도 뒤집어 양쪽 모두 바깥에 빛이 닿게 한다.
  const count = positions.length / 3, indices = faces.length;
  for (let i = 0; i < count * 3; i += 3) positions.push(-positions[i], positions[i + 1], positions[i + 2]);
  for (let i = 0; i < indices; i += 3) faces.push(count + faces[i], count + faces[i + 2], count + faces[i + 1]);
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setIndex(faces);
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

/** 파싱한 가방의 양쪽 끈과 패드는 한 메시다. 후드집업 착용 시 이 끈을 교체했다가 벗으면 복원한다. */
export function joinBackpackStraps(root: Object3D): void {
  const strap = root.getObjectByName("Backpack_LeftShoulderStrap");
  const zipper = root.getObjectByName("Backpack_MainZipper");
  const shell = root.getObjectByName("Backpack_MainShell");
  if (!(strap instanceof Mesh) || !(zipper instanceof Mesh) || !(shell instanceof Mesh) || !strap.parent) return;
  const identity = new Matrix4();
  if ([strap, zipper, shell].some(mesh => mesh.parent !== strap.parent || !mesh.matrix.equals(identity))) return;
  const original = strap.geometry;
  if (original.attributes.position?.count !== 928 || original.attributes.normal?.count !== 928
    || original.index?.count !== 1_824 || original.groups.length || Object.keys(original.attributes).length !== 2
    || Object.keys(original.morphAttributes).length || zipper.geometry.attributes._adjuster?.count !== 3_752) return;
  for (const [side, x] of [["Left", -0.092], ["Right", 0.092]] as const) {
    const marker = root.getObjectByName("Backpack_" + side + "Adjuster");
    if (!marker || marker.parent !== strap.parent || marker.position.distanceTo(new Vector3(x, -0.09, -0.245)) > 1e-6) return;
  }
  // 원본 지오메트리는 다른 복제본이 공유할 수 있다. 경로·재질·조절구와 원본 버퍼는 그대로 둔다.
  strap.geometry = strapGeometry();
  strap.geometry.name = original.name;
}
