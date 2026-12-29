import {
  DataTexture, Group, LinearMipmapLinearFilter, Mesh, MeshBasicMaterial, MeshStandardMaterial, NearestFilter, SRGBColorSpace,
  type BufferGeometry, type Object3D,
} from "three";

import { rememberArcadeLights } from "./studio-arcade-lights";

const width = 128, height = 96;
const glass = { left: 16, top: 0, w: 96, h: 68 };
const sign = { left: 3, top: 72, w: 122, h: 24 };
type Rect = (x: number, y: number, w: number, h: number, color: number) => void;
const gold = 0xffee9b, mint = 0x96fffa, cream = 0xfff7c9, night = 0x110f30;

function sparkle(rect: Rect, x: number, y: number, radius: number, color: number) {
  for (let dy = -radius; dy <= radius; dy++) {
    const dx = Math.floor((radius - Math.abs(dy)) ** 3 / radius ** 2);
    rect(x - dx, y + dy, 2 * dx + 1, 1, color);
  }
}

function rooftop(rect: Rect) {
  const sky = [0x151552, 0x272584, 0x3e3baf, 0x534ac7, 0x7955cf, 0x9c60cf, 0xd774b6, 0xfa929e];
  sky.forEach((color, i) => rect(0, i * 6, 96, 6, color));
  for (const [x, y, r, color] of [[57, 25, 21, 0xffad95], [57, 25, 20, 0xffd889], [56, 23, 18, cream]]) {
    for (let dy = -r; dy <= r; dy++) {
      const dx = Math.floor(Math.sqrt(r * r - dy * dy));
      rect(x - dx, y + dy, dx * 2 + 1, 1, color);
    }
  }
  for (const [x, y, r] of [[9, 8, 1], [27, 14, 4], [35, 5, 1], [85, 9, 3], [81, 21, 1], [5, 21, 1], [32, 28, 2]]) {
    sparkle(rect, x, y, r, r === 1 ? mint : cream);
  }
  // 지붕 뒤로 보이는 거리의 창마다 불빛을 엇갈려 켠다.
  rect(12, 17, 1, 10, night);
  rect(11, 16, 3, 2, 0xff809f);
  rect(9, 24, 7, 4, night);
  for (const [x, y, w] of [[0, 38, 8], [6, 27, 13], [19, 44, 7], [25, 35, 10], [35, 42, 8], [43, 46, 8], [82, 32, 14]]) {
    rect(x, y, w, 68 - y, y % 2 ? 0x1b205e : 0x322e81);
    rect(x, y, w, 1, 0x9196ff);
    for (let j = y + 3; j < 66; j += 5) for (let i = x + 2; i < x + w - 2; i += 4) {
      if ((i + j) % 7 < 5) rect(i, j, 2, 2, (i + j) % 3 ? gold : mint);
    }
  }
  rect(32, 50, 64, 18, night);
  rect(30, 49, 66, 3, 0x413894);
  rect(30, 49, 66, 1, 0xf8a6c5);
  for (const x of [38, 43, 58, 63, 78, 83]) rect(x, 56, 4, 7, x < 50 ? 0xffac61 : 0x44419c);
  // 달 앞에 두 귀와 목의 잘록한 부분을 남기고 꼬리 끝은 오른쪽으로 말아 올린다.
  for (let i = 0; i < 6; i++) {
    rect(50, 23 + i, 1 + i, 1, night);
    rect(64 - i, 23 + i, 1 + i, 1, night);
  }
  [7, 7, 7, 7, 7, 6, 5, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 8, 8, 8]
    .forEach((half, i) => rect(57 - half, 29 + i, 2 * half + 1, 1, night));
  for (const [x, y] of [[64, 45], [67, 45], [70, 44], [72, 42], [73, 39], [74, 36], [76, 35], [78, 36], [79, 38]]) {
    rect(x, y, 4, 4, night);
  }
}

function marquee(rect: Rect) {
  rect(0, 0, 122, 24, 0x281353);
  for (const x of [0, 92]) {
    rect(x, 1, 30, 2, 0xee5494);
    rect(x, 21, 30, 2, 0x705cde);
  }
  sparkle(rect, 18, 12, 8, mint);
  sparkle(rect, 103, 12, 8, gold);
  sparkle(rect, 6, 8, 2, cream);
  sparkle(rect, 115, 16, 2, cream);
  // ‘별밤’을 줄여도 두 ㅂ이 받침과 붙지 않게 간격을 둔다.
  for (const x of [34, 64]) {
    const color = x === 34 ? gold : mint;
    rect(x, 2, 3, 9, color);
    rect(x + 10, 2, 3, 9, color);
    rect(x, 5, 13, 2, color);
    rect(x, 9, 13, 2, color);
  }
  rect(54, 2, 3, 9, gold);
  for (const y of [3, 7]) rect(49, y, 5, 2, gold);
  for (const y of [12, 16, 20]) rect(36, y, 21, 2, gold);
  rect(54, 14, 3, 2, gold);
  rect(36, 18, 3, 2, gold);
  rect(80, 2, 3, 9, mint);
  rect(83, 5, 5, 3, mint);
  rect(65, 12, 18, 10, mint);
  rect(68, 14, 12, 6, 0x281353);
}

function nightLights() {
  const pixels = new Uint8Array(width * height * 4);
  const paint = (left: number, top: number): Rect => (x, y, w, h, color) => {
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const k = ((top + y + j) * width + left + x + i) * 4;
      pixels[k] = color >> 16;
      pixels[k + 1] = color >> 8;
      pixels[k + 2] = color;
      pixels[k + 3] = 255;
    }
  };
  paint(0, 0)(0, 0, width, height, night);
  rooftop(paint(glass.left, glass.top));
  marquee(paint(sign.left, sign.top));
  const atlas = new DataTexture(pixels, width, height);
  atlas.colorSpace = SRGBColorSpace;
  atlas.generateMipmaps = true;
  atlas.minFilter = LinearMipmapLinearFilter;
  atlas.magFilter = NearestFilter;
  atlas.needsUpdate = true;
  rememberArcadeLights(atlas);
  return atlas;
}

function panel(root: Object3D, name: string) {
  const mesh = root.getObjectByName(name);
  if (!(mesh instanceof Mesh) || !(mesh.material instanceof MeshStandardMaterial)
    || mesh.material.map || mesh.material.emissiveMap) return;
  const geometry: BufferGeometry = mesh.geometry;
  const { position, normal, uv } = geometry.attributes;
  if (position?.count !== 384 || normal?.count !== position.count || uv?.count !== position.count) return;
  const front: number[] = [];
  for (let i = 0; i < normal.count; i++) {
    if (normal.getZ(i) < -0.999 && position.getZ(i) < 0) front.push(i);
  }
  if (front.length !== 4) return;
  return { mesh, geometry, front, material: mesh.material };
}

function project({ geometry, front }: NonNullable<ReturnType<typeof panel>>, area: typeof glass) {
  const copy = geometry.clone();
  const { position, uv } = copy.attributes;
  // -Z 정면에서 화면 오른쪽은 로컬 -X다. 굽은 테두리에는 그림이 번지지 않게 빈 칸을 쓴다.
  for (let i = 0; i < uv.count; i++) uv.setXY(i, 0.05, 0.25);
  for (const i of front) {
    const x = area.left + (position.getX(i) > 0 ? 0.5 : area.w - 0.5);
    const y = area.top + (position.getY(i) > 0 ? 0.5 : area.h - 0.5);
    uv.setXY(i, x / width, y / height);
  }
  uv.needsUpdate = true;
  return copy;
}

/** 합쳐서 그릴 때에도 원본 형상과 재질 슬롯은 건드리지 않는다. 묶음에 넘길 두 면만 복제한다. */
export function lightArcadeBatch(meshes: Mesh[]) {
  const panels = new Group();
  for (const part of meshes) {
    if (part.name === "Arcade_CRTGlass" || part.name === "Arcade_LitMarquee") panels.add(part.clone(false));
  }
  if (panels.children.length !== 2) return;
  const release = lightArcadeDisplay(panels);
  if (!release) return;
  for (const part of panels.children) {
    if (!(part instanceof Mesh)) continue;
    const index = meshes.findIndex(mesh => mesh.name === part.name);
    meshes[index] = part;
  }
  return release;
}

function displayMaterial(source: MeshStandardMaterial, atlas: DataTexture, forGlb: boolean) {
  const diffuse = 0.045, glow = 0.82;
  if (forGlb) {
    // GLB를 새 원고에서 칠할 때 교체 전 그림이 발광 맵에 남지 않도록 한 장의 무조명 재질로 쓴다.
    const flat = new MeshBasicMaterial({ map: atlas, side: source.side });
    flat.color.setScalar(diffuse + glow);
    return flat;
  }
  const light = source.clone();
  light.map = light.emissiveMap = atlas;
  light.color.setScalar(diffuse);
  light.emissive.set(0xffffff);
  light.emissiveIntensity = glow;
  light.metalness = light.envMapIntensity = 0;
  light.roughness = 1;
  return light;
}

/** 검증한 게임기의 표시용 복제본에만 붙인다. 원본과 버튼·동전 투입구의 공유 자원은 건드리지 않는다. */
export function lightArcadeDisplay(root: Object3D, target: "viewport" | "glb" = "viewport"): (() => void) | undefined {
  const screen = panel(root, "Arcade_CRTGlass"), title = panel(root, "Arcade_LitMarquee");
  if (!screen || !title) return;
  const screenGeometry = project(screen, glass), titleGeometry = project(title, sign);
  const atlas = nightLights();
  const light = displayMaterial(screen.material, atlas, target === "glb");
  light.name = "별밤 화면과 간판";
  screen.mesh.geometry = screenGeometry;
  title.mesh.geometry = titleGeometry;
  screen.mesh.material = title.mesh.material = light;
  let disposed = false;
  return () => {
    if (disposed) return;
    disposed = true;
    // 장식이 붙어 있는 동안 별도로 교체된 재질이나 기하는 그 소유자에게 남긴다.
    if (screen.mesh.geometry === screenGeometry) screen.mesh.geometry = screen.geometry;
    if (title.mesh.geometry === titleGeometry) title.mesh.geometry = title.geometry;
    if (screen.mesh.material === light) screen.mesh.material = screen.material;
    if (title.mesh.material === light) title.mesh.material = title.material;
    screenGeometry.dispose();
    titleGeometry.dispose();
    light.dispose();
    atlas.dispose();
  };
}
