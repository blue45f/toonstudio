import { Float32BufferAttribute, FrontSide, Mesh, MeshPhysicalMaterial, type BufferGeometry, type Object3D } from "three";
import { dressDisplayCan } from "./studio-vending-can-print";

type Point = readonly [number, number, number];

function ring(x0: number, y0: number, x1: number, y1: number, z: number): readonly Point[] {
  return [[x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]];
}

/** 외함 앞면 두 삼각형만 창틀과 안쪽 벽으로 교체한다. 모서리, 재질, 바깥 치수와 그리기 횟수는 유지한다. */
function recessDoor(geometry: BufferGeometry) {
  const { position, normal, uv } = geometry.attributes;
  const index = geometry.index;
  if (!index || !position || !normal || !uv || geometry.groups.length || position.count !== 384 || index.count !== 564) return false;
  // 외함 중심은 바닥에서 94cm 위에 있다. 정면의 넓은 판만 열고 경사진 가장자리는 유지한다.
  const flat = (i: number) => Math.abs(position.getZ(i) - 0.35) < 1e-5
    && Math.abs(Math.abs(position.getX(i)) - 0.43) < 1e-5
    && Math.abs(Math.abs(position.getY(i)) - 0.865) < 1e-5;
  const faces: number[] = [];
  for (let i = 0; i < index.count; i += 3) {
    const a = index.getX(i), b = index.getX(i + 1), c = index.getX(i + 2);
    if (!flat(a) || !flat(b) || !flat(c)) faces.push(a, b, c);
  }
  if (faces.length !== index.count - 6) return false;
  const points = Array.from(position.array), normals = Array.from(normal.array), uvs = Array.from(uv.array);
  const border = ring(-0.43, -0.865, 0.43, 0.865, 0.35);
  const edge = ring(-0.408, -0.167, 0.198, 0.847, 0.35);
  const inset = ring(-0.408, -0.167, 0.198, 0.847, 0.23);
  const inward: readonly Point[] = [[0, 1, 0], [-1, 0, 0], [0, -1, 0], [1, 0, 0]];
  function panel(a: Point, b: Point, c: Point, d: Point, direction: Point) {
    const k = points.length / 3;
    points.push(...a, ...b, ...c, ...d);
    normals.push(...direction, ...direction, ...direction, ...direction);
    uvs.push(0, 0, 1, 0, 1, 1, 0, 1);
    faces.push(k, k + 1, k + 2, k, k + 2, k + 3);
  }
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    panel(border[i], border[j], edge[j], edge[i], [0, 0, 1]);
    panel(edge[i], edge[j], inset[j], inset[i], inward[i]);
  }
  geometry.setAttribute("position", new Float32BufferAttribute(points, 3));
  geometry.setAttribute("normal", new Float32BufferAttribute(normals, 3));
  geometry.setAttribute("uv", new Float32BufferAttribute(uvs, 2));
  geometry.setIndex(faces);
  return true;
}

/** 원본의 조명판과 외함은 음료보다 앞에 있다. 파싱 직후, 복제와 정적 메시 결합 전에 한 번만 정리한다. */
export function openProductBay(root: Object3D) {
  const cabinet = root.getObjectByName("Cabinet_Main");
  const light = root.getObjectByName("ProductBay_Backlight");
  const glass = root.getObjectByName("ProductBay_Glass");
  const trims = ["Left", "Right", "Top"].map(side => root.getObjectByName("ProductBay_" + side + "Trim"));
  if (!(cabinet instanceof Mesh) || !light || !glass || trims.some(part => !part)) return;
  const rows = [];
  for (let row = 1; row <= 4; row++) {
    const shelf = root.getObjectByName("ProductShelf_" + row);
    if (!shelf) return;
    const cans = [];
    for (let col = 1; col <= 4; col++) {
      const cell = "R" + row + "_C" + col;
      const can = root.getObjectByName("Product_" + cell);
      const label = root.getObjectByName("SelectionLabel_" + cell);
      if (!can || !label) return;
      cans.push({ can, label });
    }
    rows.push({ shelf, cans });
  }
  if (!recessDoor(cabinet.geometry)) return;
  light.position.z = 0.215;
  glass.position.z = 0.3975;
  // 평평한 진열창의 반사광만 남긴다. 굴절을 위해 장면 전체를 다시 그리지 않는다.
  if (glass instanceof Mesh && glass.material instanceof MeshPhysicalMaterial) {
    Object.assign(glass.material, { transmission: 0, transparent: true, opacity: 0.16, side: FrontSide, depthWrite: false });
    glass.material.needsUpdate = true;
  }
  for (const trim of trims) {
    if (!trim) continue;
    trim.position.z = 0.379;
    trim.scale.z = 0.062 / 0.045;
  }
  rows.forEach(({ shelf, cans }, i) => {
    // 원본 선반 두께는 22mm, 캔 높이는 150mm다.
    const y = 0.836 + i * 0.244;
    shelf.position.set(-0.105, y, 0.295);
    shelf.scale.z = 0.5;
    for (const { can, label } of cans) {
      can.position.set(can.position.x, y + 0.011 + 0.075, 0.304);
      dressDisplayCan(can);
      label.position.set(label.position.x, y, 0.362);
    }
  });
  root.updateMatrixWorld(true);
}
