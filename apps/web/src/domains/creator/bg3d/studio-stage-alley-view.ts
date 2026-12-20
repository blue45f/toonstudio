import { Color, Matrix4, Vector3, type Camera, type Mesh, type Object3D } from "three";
import { stageContactFootprint, stageModelSourceMatrix } from "./studio-stage-model-contact";
import { Scenery } from "./studio-stage-surroundings";

// 검수한 골목의 GLB 좌표(m). 막다른 면의 아스팔트 끝과 벽 안쪽만 기준으로 삼는다.
const END = -7;
const GROUND = 0.16;
const SKY = new Color("#162749");
const INK = new Color("#101931");
const MIST = new Color("#555586");
const GLASS = new Color("#324769");
const CYAN = new Color("#6bd7df");
const AMBER = new Color("#ffd59c");
const ROSE = new Color("#ed6892");

/** 분할 뷰·원고 촬영은 각기 다른 카메라를 쓴다. 실제로 그리는 카메라에서만 후면을 감춘다. */
export function stageAlleyFrame() {
  const inverse = new Matrix4();
  const eye = new Vector3();
  const direction = new Vector3();
  return (surface: Mesh, camera: Camera, anchor: Object3D | undefined) => {
    surface.geometry.setDrawRange(0, 0);
    if (!anchor || !stageContactFootprint(anchor)?.root?.visible) return;
    for (let node: Object3D | null = anchor; node; node = node.parent) {
      if (!node.visible) return;
    }
    const placement = stageModelSourceMatrix(anchor);
    const determinant = placement.determinant();
    if (!(determinant > 0)) return;
    inverse.copy(placement).invert();
    eye.setFromMatrixPosition(camera.matrixWorld).applyMatrix4(inverse);
    camera.getWorldDirection(direction).transformDirection(inverse);
    if (!isStudioStageAlleyViewVisible(eye.z, direction.z)) return;
    surface.matrixWorld.copy(placement);
    surface.geometry.setDrawRange(0, Infinity);
  };
}

/** 세트 좌표의 눈과 시선 방향을 받는다. 골목 뒤로 돌아서 배우를 볼 때 연장한 길이 카메라 앞에 남지 않는다. */
export function isStudioStageAlleyViewVisible(eyeZ: number, directionZ: number) {
  return Number.isFinite(eyeZ) && Number.isFinite(directionZ) && (eyeZ >= END || directionZ < 0);
}

/** 하늘 끝은 원고의 단색 배경과 같은 색으로 잇고 먼 건물 사이로만 불빛을 비춘다. */
function nightSky(p: Scenery) {
  const columns = 16, rows = 10;
  const first = p.positions.length / 3;
  const color = new Color();
  for (let row = 0; row <= rows; row++) {
    for (let col = 0; col <= columns; col++) {
      const x = 2 * col / columns - 1, y = row / rows;
      const glow = Math.max(0, 1 - x * x) * Math.max(0, 1 - ((y - 0.28) / 0.72) ** 2);
      color.copy(SKY).lerp(MIST, glow * glow * Math.min(1, y * 4));
      p.positions.push(x * 13, y * 16, -34);
      p.colors.push(color.r, color.g, color.b);
      if (!col || !row) continue;
      const i = first + row * (columns + 1) + col;
      p.indices.push(i - columns - 2, i - columns - 1, i, i, i - 1, i - columns - 2);
    }
  }
}

/** 원경의 앞면만 그린다. 반대편에서 골목을 바라볼 때 가까운 건물이 인물을 가리지 않는다. */
function tower(p: Scenery, x: number, z: number, width: number, height: number, far: boolean) {
  const wall = new Color(far ? "#303e62" : x < 0 ? "#202d50" : "#342c4b");
  const shade = new Color(far ? "#273858" : x < 0 ? "#162344" : "#1c223f");
  const rim = new Color(far ? "#515b83" : "#525379");
  const lit = new Color(far ? "#aaaaaf" : "#ffd4a4");
  const cool = new Color(far ? "#6384a7" : "#789ebf");
  const dark = new Color(far ? "#475679" : "#394665");
  const edge = x > 0 ? x + width * 0.75 : x;
  const start = x > 0 ? x : x + width * 0.25;
  const base = far || Math.abs(x) > 4.3 ? SKY : wall;
  p.face(x, 0, z, width, height, base, shade);
  p.face(edge, 0, z + 0.022, width * 0.25, height, SKY, shade);
  p.face(x, height - 0.07, z + 0.036, width, 0.07, rim);
  p.face(x + width * 0.25, height, z, width * 0.4, 0.22 + p.random() * 0.4, shade);
  if (!far) {
    const side = x > 0 ? x : x + width;
    const from = x > 0 ? z - 1.65 : z, to = x > 0 ? z : z - 1.65;
    p.quad([side, 0, from], [side, 0, to], [side, height, to], [side, height, from], shade, SKY);
  }
  const count = far ? 3 : 4;
  const step = width * 0.7 / count;
  for (let y = height - 0.64; y > 0.45; y -= far ? 0.71 : 0.85) {
    if (y < 1.8 && (far || Math.abs(x) > 4.3)) continue;
    if (!far) {
      p.face(start, y - 0.095, z + 0.02, width * 0.75, 0.055, shade);
      if (x > 0) p.face(start, y + 0.25, z + 0.055, width * 0.75, 0.045, rim);
    }
    for (let j = 0; j < count; j++) {
      const value = p.random();
      if (value < (far ? 0.56 : 0.15)) continue;
      const tone = value > 0.945 ? lit : value > 0.84 ? cool : dark;
      const u = start + step * (j + 0.3);
      p.face(u, y, z + 0.042, step * 0.6, far ? 0.19 : 0.27, tone);
      if (!far && j % 2 === 0) p.face(u + step * 0.26, y, z + 0.058, 0.026, 0.27, shade);
    }
  }
}

function roofDetails(p: Scenery) {
  // 옥탑의 난간, 안테나와 옥외 물탱크. 전선과 등이 있는 화면 중앙은 비워 둔다.
  const edge = new Color("#485275");
  p.face(-4.25, 6.28, -15.55, 2.62, 0.044, edge);
  for (let i = 0; i < 7; i++) p.face(-4.21 + 0.42 * i, 5.93, -15.55, 0.035, 0.35, INK);
  p.face(-2.36, 5.93, -15.6, 0.045, 1.73, INK);
  p.face(-2.83, 7.42, -15.6, 0.93, 0.042, INK);
  p.face(-2.65, 7.18, -15.6, 0.58, 0.036, INK);
  p.oval(-2.337, 7.67, -15.51, 0.048, 0.05, ROSE, 0, 8);
  p.face(2.23, 4.84, -14.87, 0.065, 0.36, INK);
  p.face(2.74, 4.84, -14.87, 0.065, 0.36, INK);
  p.face(2.1, 5.16, -14.8, 0.83, 0.83, INK, GLASS);
  p.face(2.17, 5.16, -14.78, 0.12, 0.83, GLASS, edge);
  for (const y of [5.16, 5.64, 5.98]) p.face(2.06, y, -14.74, 0.91, 0.052, INK);
}

function buildings(p: Scenery) {
  const tops = [5.9, 8.6, 9.35, 7.76, 6.63, 7.46, 6.74, 10.31, 8.16, 7.28, 6.65];
  for (const [i, height] of tops.entries()) {
    tower(p, i * 1.36 - 7.48, -25 - i % 3 * 0.62, 1.46, height, true);
  }
  tower(p, -5.9, -18.2, 2.36, 4.95, false);
  tower(p, -4.28, -15.7, 2.7, 5.98, false);
  tower(p, -1.72, -19.1, 2.52, 3.82, false);
  tower(p, 0.63, -16.3, 1.94, 3.57, false);
  tower(p, 1.98, -15.2, 2.41, 4.88, false);
  tower(p, 4.11, -18.8, 2.46, 6.79, false);
  roofDetails(p);
}

function storefront(p: Scenery, x: number, z: number, width: number, light: Color) {
  const warm = light === AMBER;
  const sign = light.clone().multiplyScalar(0.62);
  const glow = light.clone().multiplyScalar(0.19);
  const frame = new Color("#1d2942");
  const h = light === CYAN ? 2.51 : warm ? 2.13 : 2.26;
  const y = h - 0.52, count = warm ? 2 : 3, step = (width - 0.09) / count;
  p.face(x, 0.1, z, width, h, INK, frame);
  for (let i = 0; i < count; i++) {
    const u = x + i * step + 0.085;
    p.face(u, 0.33, z + 0.026, step - 0.062, y - 0.41, frame, glow);
    p.face(u, y - 0.45, z + 0.04, step - 0.062, 0.035, INK);
    if (i === (warm ? 0 : 1)) {
      p.face(u + 0.076, 0.76, z + 0.062, 0.025, 0.28, light);
      p.face(u + 0.06, 1.08, z + 0.062, step * 0.29, 0.14, GLASS, sign);
    } else {
      p.face(u, 0.69, z + 0.052, step - 0.062, 0.085, INK);
      p.face(u + step * 0.22, 0.76, z + 0.052, step * 0.25, 0.18, GLASS);
      p.face(u + step * 0.59, 0.76, z + 0.052, step * 0.13, 0.26, INK);
      p.oval(u + step * 0.43, y - 0.27, z + 0.06, 0.077, 0.068, AMBER, 0, 8, sign);
    }
  }
  p.face(x - 0.085, y, z + 0.07, width + 0.17, 0.45, frame, glow);
  p.face(x - 0.085, y - 0.02, z + 0.15, width + 0.17, 0.046, light);
  p.face(x - 0.12, h - 0.078, z + 0.15, width + 0.24, 0.072, INK);
  if (warm) {
    for (let i = 0; i < 6; i++) p.face(x + i * width / 6, y + 0.055, z + 0.14, width / 6 - 0.036, 0.26, sign, glow);
  } else {
    const center = x + width * 0.26;
    if (light === CYAN) {
      p.oval(center, y + 0.205, z + 0.13, 0.14, 0.14, sign, 0, 12);
      p.oval(center + 0.045, y + 0.242, z + 0.16, 0.1, 0.1, frame, 0, 12);
    } else {
      p.oval(center, y + 0.2, z + 0.13, 0.145, 0.145, sign, 0, 4);
      p.oval(center + 0.168, y + 0.29, z + 0.13, 0.059, 0.059, light, 0, 4);
    }
    p.face(x + width * 0.39, y + 0.174, z + 0.13, width * 0.39, 0.058, sign);
    if (light === CYAN) p.face(x + width * 0.42, y + 0.086, z + 0.13, width * 0.31, 0.026, sign);
  }
}

/** 좌우 벽은 안쪽을 향한다. 원래 벽과 겹치지 않게 모퉁이에서 깊이를 더한다. */
function corner(p: Scenery, side: number) {
  const left = side < 0;
  const tint = left ? CYAN : ROSE;
  const shade = new Color(left ? "#203552" : "#402441");
  const x = 3.12 * side;
  const face = (z: number, y: number, depth: number, height: number, ink: Color, high = ink, inset = 0) => {
    const u = x - side * inset;
    const a = left ? z : z - depth, b = left ? z - depth : z;
    p.quad([u, y, a], [u, y, b], [u, y + height, b], [u, y + height, a], ink, high);
  };
  const end = END - 0.02;
  face(end, 0.1, 4.38, 4.51, INK, shade);
  face(end, 4.56, 4.38, 0.09, GLASS, GLASS, 0.047);
  const light = tint.clone().multiplyScalar(0.12);
  for (let i = 0; i < 4; i++) {
    const z = end - i * 1.02 - 0.24;
    face(z, 0.44, 0.85, 1.68, INK, light, 0.03);
    face(z, 1.83, 0.85, 0.046, INK, INK, 0.051);
    face(z, 0.74, 0.85, 0.053, shade, shade, 0.05);
    face(z, 3.22, 0.85, 0.77, INK, GLASS, 0.03);
  }
  face(end - 0.13, 2.23, 4.08, 0.19, INK, INK, 0.06);
  face(end - 0.15, 2.39, 4.03, 0.052, tint, tint, 0.082);
  p.face(left ? -3.04 : 2.59, 2.51, -8.57, 0.45, 1.5, shade, light);
  for (const h of [2.57, 3.94]) p.face(left ? -3.14 : 2.59, h, -8.51, 0.55, 0.045, INK);
  for (const h of [2.94, 3.25, 3.56]) p.face(left ? -2.945 : 2.76, h, -8.53, 0.18, 0.12, tint);
  p.face(left ? -2.7 : 2.61, 2.55, -8.54, 0.052, 1.41, tint);
}

// 물기 머금은 아스팔트에 난 반사광은 빛이 강한 간판 아래만 그린다.
function road(p: Scenery) {
  const wet = new Color("#61293f"), deep = new Color("#293452");
  const surface = (x: number, z: number, half: number, depth: number, y: number, tint: Color, high = tint) =>
    p.quad([x - half, y, z], [x + half, y, z], [x + half, y, z - depth], [x - half, y, z - depth], tint, high);
  const y = GROUND - 0.004;
  p.quad([-3.4, y, END], [3.4, y, END], [4.06, y, -13.7], [-4.06, y, -13.7], wet, deep);
  p.quad([-4.06, y, -13.7], [4.06, y, -13.7], [5.5, y, -19.2], [-5.5, y, -19.2], deep, SKY);
  const joint = new Color("#3f2039");
  // 원본 골목 끝을 가로지르는 빗물받이와 낮은 연석
  surface(0, END - 0.01, 3.16, 0.15, y + 0.009, joint, INK);
  for (const center of [-2, 2]) {
    for (let i = 0; i < 10; i++) surface(center - 0.41 + i * 0.092, END - 0.012, 0.018, 0.144, y + 0.017, GLASS);
  }
  for (let i = 0; i < 5; i++) surface(-2.24 + i * 1.12, -7.18, 0.013, 4.62, y + 0.009, joint);
  surface(0, -9.6, 2.51, 0.028, y + 0.014, joint);
  surface(0, -11.78, 3.63, 1.46, y + 0.017, GLASS, SKY);
  surface(0, -11.76, 3.63, 0.048, y + 0.024, MIST);
  for (const side of [-1, 1]) {
    const light = side < 0 ? CYAN : ROSE;
    const pool = deep.clone().lerp(light, 0.13);
    surface(side * 2.79, -7.19, 0.29, 4.57, y + 0.02, INK, pool);
    surface(side * 2.51, -7.19, 0.032, 4.57, y + 0.028, GLASS, light);
    const offset = side < 0 ? 0.32 : 1.14;
    for (let i = 0; i < 4; i++) {
      const x = side * (1.64 + p.random() * 0.43);
      const z = -7.36 - offset - i * 0.78;
      const half = 0.24 + p.random() * 0.26;
      const shade = wet.clone().lerp(pool, 0.26 + p.random() * 0.34);
      const h = y + 0.018;
      p.quad([x - half, h, z], [x + half * 0.7, h, z], [x + half, h, z - 0.35],
        [x - half * 0.6, h, z - 0.37], deep, shade);
      for (let j = 0; j < 3; j++) {
        const ink = shade.clone().lerp(light, 0.065 + p.random() * 0.19);
        surface(x + p.random() * 0.22 - 0.11, z - 0.04 - j * 0.117, half * (0.28 + p.random() * 0.54),
          0.043 + p.random() * 0.046, y + 0.026, ink);
      }
    }
  }
}

/**
 * 골목 GLB 좌표에서 조립한다. 무조명·안개 제외 재질 하나와 정점색으로 원근을 유지한다.
 * 유리의 굴절 사전 패스에서 중복 렌더를 피하려면 투명 패스 첫 순서에 불투명도 1로 깊이를 쓴다.
 */
export function createStudioStageAlleyView() {
  const p = new Scenery("lilac");
  nightSky(p);
  buildings(p);
  storefront(p, -3.63, -13.3, 2.47, CYAN);
  storefront(p, -1.06, -14.6, 1.42, AMBER);
  storefront(p, 0.73, -13.72, 2.87, ROSE);
  corner(p, -1);
  corner(p, 1);
  road(p);
  return {
    positions: new Float32Array(p.positions),
    colors: new Float32Array(p.colors),
    indices: new Uint16Array(p.indices),
  };
}
