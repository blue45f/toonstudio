import { Color } from "three";

import type { StudioStageScenery } from "../contracts/studio-bg3d-scene-document-constants";
import { STAGE_SKY_BY_ID, type StudioStageSkyId } from "./studio-stage-sky";
import { drawStudioStageWaterfront, isStudioStageWaterfront } from "./studio-stage-waterfront";

export type StudioStageLandscape = Exclude<StudioStageScenery, "plain">;

/** 가장 가까운 산기슭이 6.16m에 있다. 배치 중심과 회전 방향이 달라도 세트 바깥에 80cm를 남긴다. */
export function studioStageMountainScale(
  bounds: readonly [number, number, number],
  model: { readonly position: readonly number[]; readonly scale: readonly number[] },
  normalization: number,
): number {
  if (!Number.isFinite(normalization) || normalization <= 0) return 1;
  const offset = Math.hypot(model.position[0], model.position[2]);
  const reach = Math.hypot(bounds[0] * model.scale[0], bounds[2] * model.scale[2]) * normalization / 2;
  const factor = (offset + reach + 0.8) / 6.16;
  return Number.isFinite(factor) ? Math.max(1, Math.min(4, factor)) : 1;
}
type Point = readonly [x: number, y: number, z: number];
type Tint = Color | string;
const TAU = Math.PI * 2;

/**
 * 같은 도형을 앞·옆·뒷면에 복제하지 않는다. 안쪽을 향하는 면만 그려
 * 카메라가 건물 바깥으로 빠져도 가까운 외벽이 인물을 가리지 않게 한다.
 * 꼭짓점과 색을 하나의 버퍼 쌍으로 모아 풍경 하나에 그리기 호출 한 번만 쓴다.
 */
export class Scenery {
  readonly positions: number[] = [];
  readonly colors: number[] = [];
  readonly indices: number[] = [];
  readonly haze: Color;
  readonly dusk: boolean;
  readonly twilight: boolean;
  readonly light: Color;
  private readonly palette = new Map<string, Color>();
  private cos = 1;
  private sin = 0;
  private seed = 453;

  constructor(sky: StudioStageSkyId) {
    this.haze = new Color(STAGE_SKY_BY_ID[sky].clearColor);
    this.twilight = sky === "lilac";
    this.dusk = this.twilight || sky === "apricot";
    this.light = new Color(this.dusk ? "#ffe4bd" : "#fff7df");
  }

  random() {
    this.seed = (1664525 * this.seed + 1013904223) >>> 0;
    return this.seed / 4294967296;
  }

  turn(radians: number) {
    this.cos = Math.cos(radians);
    this.sin = Math.sin(radians);
  }

  private ink(tint: Tint): Color {
    if (typeof tint !== "string") return tint;
    const cached = this.palette.get(tint);
    if (cached) return cached;
    const swatch = new Color(tint);
    if (this.twilight) swatch.multiply(new Color("#7773a5"));
    this.palette.set(tint, swatch);
    return swatch;
  }

  tint(pigment: Tint, mist: number) {
    return this.ink(pigment).clone().lerp(this.haze, mist);
  }

  private point([x, y, z]: Point, ink: Color) {
    this.positions.push(this.cos * x - this.sin * z, y, this.sin * x + this.cos * z);
    this.colors.push(ink.r, ink.g, ink.b);
    return this.positions.length / 3 - 1;
  }

  // 각 세로 단면을 다음 단면과 연결한다. 마지막 단면에서 첫 정점을 재사용해 회전 이음매를 닫는다.
  contour(radius: number, count: number, section: (angle: number) => readonly [height: number, tint: Tint, radius?: number][]) {
    const start = this.positions.length / 3;
    for (let i = 0; i < count; i++) {
      const angle = TAU * i / count;
      const profile = section(angle);
      const x = Math.sin(angle);
      const z = -Math.cos(angle);
      for (const [j, [height, tint, r = radius]] of profile.entries()) {
        const a = this.point([x * r, height, z * r], this.ink(tint));
        if (j + 1 === profile.length) continue;
        const b = i + 1 === count ? start + j : a + profile.length;
        this.indices.push(a, b, b + 1, b + 1, a + 1, a);
      }
    }
  }

  quad(a: Point, b: Point, c: Point, d: Point, base: Tint, top = base) {
    const low = this.ink(base);
    const high = this.ink(top);
    const start = this.point(a, low);
    this.point(b, low); this.point(c, high); this.point(d, high);
    this.indices.push(start, start + 1, start + 2, start + 2, start + 3, start);
  }

  face(x: number, y: number, z: number, w: number, h: number, base: Tint, top = base) {
    this.quad([x, y, z], [x + w, y, z], [x + w, y + h, z], [x, y + h, z], base, top);
  }

  stroke(a: Point, b: Point, width: number, color: Tint) {
    const rotation = Math.atan2(b[1] - a[1], b[0] - a[0]);
    const u = width * Math.sin(rotation) / 2;
    const v = width * Math.cos(rotation) / 2;
    this.quad([a[0] + u, a[1] - v, a[2]], [b[0] + u, b[1] - v, b[2]],
      [b[0] - u, b[1] + v, b[2]], [a[0] - u, a[1] + v, a[2]], color);
  }

  oval(x: number, y: number, z: number, rx: number, ry: number, tint: Tint, roughness = 0, sides = 12, rim = tint) {
    const color = this.ink(tint);
    const vertex = (angle: number): Point => {
      const r = 1 - this.random() * roughness;
      return [x + rx * r * Math.cos(angle), y + ry * r * Math.sin(angle), z];
    };
    const center = this.point([x, y, z], color);
    const edge = this.ink(rim);
    const first = this.point(vertex(0), edge);
    let previous = first;
    for (let i = 1; i <= sides; i++) {
      const next = i === sides ? first : this.point(vertex(i * TAU / sides), edge);
      this.indices.push(center, previous, next);
      previous = next;
    }
  }
}

// 옥탑과 안테나는 유리를 덮지 않도록 건물과 깊이를 살짝 달리한다.
function skyline(p: Scenery, kind: StudioStageLandscape) {
  const high = kind === "skyline";
  const grove = kind === "park";
  for (const layer of [0, 1]) {
    const count = layer ? 26 : 33;
    const radius = (layer ? 13.6 : 17.9) - (high ? 2.4 : 0);
    const w = radius * Math.tan(Math.PI / count);
    for (let i = 0; i < count; i++) {
      p.turn((i + 0.3 * layer) * TAU / count);
      const z = -radius;
      const shadow = p.random() * 0.16 + (layer ? 0.17 : 0.36) + (grove ? 0.18 : 0);
      const wall = p.tint(p.random() < 0.6 ? "#61799a" : "#988699", shadow);
      const edge = p.tint("#3b4d6a", shadow * 0.8);
      const rim = p.tint(wall, 0.58);
      const lit = p.tint(wall, 0.33);
      const height = (i % 6 === 2 ? 1.55 : (layer ? 2.1 : 3.1) + p.random() * (layer ? 3.25 : 4.8));
      const h = height * (grove ? 0.64 : 1) - (high ? 0.83 : 0);
      p.face(-w, -0.1, z, 2.004 * w, h + 0.1, p.tint(wall, 0.48), wall);
      p.face(-w, 0, z + 0.01, w * 0.43, h, p.tint(edge, 0.44), edge);
      p.face(-w, h - 0.09, z + 0.02, 2 * w, 0.09, rim);
      p.face(-w, h - 0.155, z + 0.034, 2 * w, 0.057, edge);
      const penthouse = 0.2 + p.random() * 0.39;
      p.face(-w * 0.83, h, z, w * 0.67, penthouse, wall);
      p.face(-w * 0.83, h, z + 0.02, w * 0.19, penthouse, edge);
      p.face(-w * 0.87, h + penthouse, z + 0.02, w * 0.78, 0.047, rim);
      if (i % 3 === 0) {
        p.face(0.37 * w, h, z + 0.02, 0.048, 0.52 + p.random(), edge);
        p.face(0.51 * w, h, z + 0.02, 0.036, 0.87, edge);
        p.face(0.2 * w, h + 0.47, z + 0.03, 0.53, 0.038, edge);
      }
      if (grove && !layer) continue;
      // 같은 층의 창도 불이 켜진 곳과 하늘을 반사하는 곳을 섞는다.
      for (let y = h - 0.65; y > 0.24; y -= 0.65) {
        const glass = i % 3 === 1;
        if (glass) p.face(-w * 0.54, y, z + 0.022, w * 1.51, 0.38, wall, edge);
        if (!glass) p.face(-w * 0.53, y - 0.04, z + 0.018, w * 1.49, 0.044, lit);
        for (let j = 0; j < 4; j++) {
          const value = p.random();
          const x = (-0.52 + j * 0.37) * w;
          const on = value > (p.dusk ? 0.71 : 0.96);
          const pane = on ? p.light : p.tint(edge, value * 0.31);
          p.face(x, y, z + 0.038, w * 0.29, glass ? 0.37 : 0.31, on ? p.light : lit, pane);
          if (j % 2 && layer) p.face(x, y + 0.306, z + 0.048, w * 0.29, 0.025, edge);
        }
      }
    }
  }
}

function tree(p: Scenery, x: number, z: number, scale: number, blossom: boolean) {
  const bark = p.tint("#644a52", 0.21);
  const mid = p.tint(blossom ? "#d8898c" : "#729e8b", 0.27);
  const shade = p.tint(blossom ? "#a45e78" : "#455d67", 0.2);
  const leaf = p.tint(blossom ? "#ffa6ab" : "#acc382", 0.21);
  const tip = p.tint(blossom ? "#ffe4dc" : "#e2e7a3", 0.06);
  const trunk: Point = [x, 1.44 * scale, z];
  p.quad([x - 0.16 * scale, 0, z], [x + 0.13 * scale, 0, z], [x + 0.04 * scale, 2.55 * scale, z],
    [x - 0.07 * scale, 2.55 * scale, z], bark, shade);
  p.stroke([x - 0.069 * scale, 0.02, z + 0.01], [x - 0.04 * scale, 1.8 * scale, z + 0.01], scale * 0.055, p.tint(bark, 0.27));
  for (let branch = -2; branch <= 2; branch++) {
    const end: Point = [x + 0.52 * branch * scale, (2.74 + p.random() * 0.46) * scale, z];
    const elbow: Point = [x + 0.14 * branch * scale, (1.92 + 0.07 * branch) * scale, z];
    p.stroke(trunk, elbow, 0.075 * scale, bark);
    p.stroke(elbow, end, 0.054 * scale, bark);
    p.oval(end[0], end[1], z + 0.04, 0.95 * scale, 0.87 * scale, shade, 0.32);
  }
  for (let i = 0; i < 27; i++) {
    const t = p.random() * TAU;
    const r = Math.sqrt(p.random());
    const u = r * Math.cos(t);
    const v = r * Math.sin(t);
    const cx = x + (1.57 * u) * scale;
    const cy = (3.23 + v * 0.93) * scale;
    const size = (0.26 + 0.43 * p.random()) * scale;
    const depth = z + 0.09 + 0.012 * i;
    p.oval(cx, cy, depth, size * 1.28, size, u - v > 0.94 ? shade : mid, 0.33, 11);
    p.oval(cx - size * 0.21, cy + size * 0.2, depth + 0.003, size, 0.72 * size, u - v < 0.35 ? leaf : mid, 0.44, 10);
    // 나무의 바깥 윤곽이 단순한 구처럼 보이지 않게 잎 무리를 경계 밖으로 빼 준다.
    p.oval(cx + size * u, cy + 0.91 * size * v, depth + 0.004, size * 0.56, size * 0.36,
      v - u > 0.03 ? leaf : mid, 0.49, 9);
    for (let j = 0; j < 4; j++) {
      const light = v + p.random() > 0.4;
      p.oval(cx + size * (p.random() * 2.2 - 1.38), cy + size * p.random() * 1.02, depth + 0.007,
        size * 0.146, size * 0.097, light ? tip : leaf, 0.31, 5);
    }
  }
}

function avenue(p: Scenery, park: boolean) {
  // 낮은 울타리와 화단은 가로수, 건물과 거리를 달리 둔다.
  const rail = p.tint("#384955", 0.24);
  const count = 12;
  const width = Math.tan(Math.PI / count) * 5.8;
  for (let i = 0; i < count; i++) {
    p.turn(TAU * i / count);
    if (park || i % 3 !== 0) {
      const x = (p.random() - 0.5) * 2.2;
      tree(p, x, -8.3 - p.random() * 1.4, 0.8 + p.random() * 0.48, park && i % 3 !== 0);
    }
    p.face(-width, 0, -5.8, 2 * width, 0.32, p.tint("#ad837d", 0.18), p.tint("#d4afa0", 0.1));
    p.face(-width, 0.285, -5.79, 2 * width, 0.048, p.tint("#fce1c2", 0.1));
    p.face(-width, 0.241, -5.79, 2 * width, 0.042, p.tint("#855357", 0.19));
    for (let brick = 0; brick < 6; brick++) {
      p.face(-width + brick * width / 3, 0, -5.795, 0.012, 0.243, p.tint("#81565a", 0.17));
    }
    for (let n = 0; n < 26; n++) {
      const x = (p.random() * 2 - 1) * width;
      const y = 0.45 + p.random() * 0.41;
      p.oval(x, y - 0.16, -6.18 + 0.006 * n, 0.24 + p.random() * 0.42, y * 0.56,
        p.tint(n % 3 ? "#627b70" : "#a2aa6c", 0.16 + 0.26 * p.random()), 0.34, 10);
      const bud = -5.92 + 0.003 * n;
      p.oval(x - 0.063, y + 0.046, bud, 0.091, 0.039, "#b5bf73", 0.31, 5);
      if (park) {
        p.oval(x, y, bud + 0.011, 0.087, 0.081, n % 3 ? "#ea9291" : p.light, 0.45, 9);
        p.oval(x, y + 0.02, bud + 0.018, 0.045, 0.035, n % 3 ? "#ffd6cd" : "#fadb90", 0.31, 6);
      }
    }
    p.face(-width, 0.335, -5.785, 0.066, 0.78, rail);
    p.face(-width, 0.99, -5.78, width * 2, 0.049, rail);
    if (i % 3 === 1) {
      const x = -0.8;
      p.face(x - 0.062, 0, -5.38, 0.12, 2.82, rail);
      p.face(x - 0.11, 0, -5.37, 0.22, 0.5, rail);
      p.face(x - 0.155, 2.73, -5.37, 0.31, 0.089, rail);
      p.quad([x - 0.12, 2.82, -5.37], [x + 0.12, 2.82, -5.37], [x + 0.24, 3.25, -5.37], [x - 0.24, 3.25, -5.37], p.light, "#ffffff");
      p.face(x - 0.29, 3.25, -5.36, 0.58, 0.074, rail);
      p.oval(x, 3.325, -5.36, 0.21, 0.14, rail);
      for (const sign of [-1, 1]) {
        p.stroke([x + sign * 0.12, 2.8, -5.34], [x + sign * 0.24, 3.25, -5.34], 0.036, rail);
      }
    }
  }
}


// 창문은 뚫린 채로 두어, 창가에서 카메라를 옮기면 바깥의 나무와 원경이 따로 움직인다.
function room(p: Scenery) {
  const trim = p.tint("#966b5e", 0.32);
  const casing = p.tint("#f5dfb6", 0.32);
  const shade = p.tint("#986764", 0.16);
  const w = 4.25;
  const unit = 1.38;
  for (let side = 0; side < 4; side++) {
    p.turn(side * Math.PI / 2);
    tree(p, -0.14 + side, -9.6, 1.24, side % 2 === 0);
    const z = -w;
    p.face(-w, 0, z, w * 2, 0.86, p.tint("#926453", 0.25), trim);
    p.face(-w, 3.41, z, w * 2, 2.1, p.tint("#d7a58a", 0.57), casing);
    for (let i = -3; i < 3; i++) {
      const x = unit * i;
      const frame = (cx: number, y: number, width: number, height: number) => {
        p.face(cx, y, z + 0.02, width, height, trim);
        p.face(cx, y + 0.016, z + 0.036, width - 0.016, height - 0.016, casing, p.twilight ? trim : p.light);
      };
      p.face(x + 0.06, 0.11, z + 0.016, unit - 0.12, 0.62, casing);
      p.face(x + 0.075, 0.13, z + 0.027, unit - 0.15, 0.59, trim, shade);
      p.face(x + 0.11, 0.145, z + 0.04, unit - 0.21, 0.54, trim, p.tint(trim, 0.19));
      frame(x, 0.86, 0.095, 2.56);
      frame(x + 0.694, 0.86, 0.044, 2.56);
      frame(x, 2.68, unit, 0.085);
      frame(x, 1.78, unit, 0.039);
      if (i % 2 === 0) {
        // 커튼 주름마다 빛을 받는 면을 다르게 한다.
        const curtain = p.tint("#8894a1", 0.4);
        for (let j = 0; j < 5; j++) {
          const x0 = x - 0.13 + 0.087 * j;
          const x1 = x - 0.16 + 0.092 * j;
          const depth = z + 0.18 + 0.004 * j;
          const base = 0.18 + 0.028 * (j % 3);
          const top = j % 2 ? p.tint(curtain, 0.2) : curtain;
          p.quad([x0, base, depth], [x0 + 0.09, base, depth], [x1 + 0.095, 3.56, depth], [x1, 3.56, depth],
            j % 2 ? p.tint(curtain, 0.68) : p.tint(curtain, 0.35), top);
        }
      }
    }
    p.face(unit * 3, 0.85, z + 0.01, w - unit * 3, 2.61, casing);
    p.face(-w, 0.85, z + 0.01, w - unit * 3, 2.61, casing);
    for (const y of [0, 0.78, 3.37, 3.71]) {
      p.face(-w, y, z + 0.08, 2 * w, 0.096, shade, trim);
      p.face(-w, y + 0.083, z + 0.09, 2 * w, 0.038, casing, p.twilight ? trim : p.light);
    }
    p.face(-w, 3.56, z + 0.26, 2 * w, 0.047, trim);
  }
}

// 한 바퀴가 정수 개의 파장으로 이어져 시점이나 원경 회전에 따라 능선이 끊기지 않는다.
function ridgeline(angle: number, layer: number) {
  const a = angle + layer * 1.38;
  const swell = 0.43 * Math.sin(3 * a - 1.7) + 0.33 * Math.sin(5 * a)
    + 0.26 * Math.cos(9 * a + 1.4) + 0.17 * Math.cos(17 * a - 1.8);
  const rock = 0.16 * (0.55 - Math.abs(Math.sin(14 * a + 0.2)))
    + 0.068 * Math.sin(39 * a) + 0.031 * Math.cos(73 * a) + 0.018 * Math.sin(141 * a);
  return swell + rock;
}

function mountainSky(p: Scenery, sky: StudioStageSkyId) {
  const radius = 10.84;
  const zenith = new Color(`rgb(${STAGE_SKY_BY_ID[sky].zenith.join(",")})`);
  const high = p.twilight ? new Color("#00064a") : zenith;
  const glow = p.twilight ? new Color("#223578") : p.haze;
  p.contour(radius, 80, () => [[0, p.haze], [1.68, glow], [4.56, high], [12, high], [28, zenith]]);
  // 별 주위의 번짐도 꼭짓점 색으로 그린다. 낮에는 같은 높이의 하늘색에 맞춘다.
  const count = 660;
  for (let i = 0; i < count; i++) {
    p.turn((i + p.random()) * TAU / count);
    const y = 2.45 + 8.1 * p.random() ** 1.37;
    const intensity = p.random();
    const r = 0.016 + intensity ** 3 * 0.042;
    const base = glow.clone().lerp(high, Math.min(1, (y - 1.68) / (4.56 - 1.68)));
    const light = i % 3 ? new Color("#c6edff") : p.light;
    const glint = p.twilight ? base.clone().lerp(light, 0.53 + intensity * 0.47) : base;
    p.oval(0, y, -radius + 0.035, r, r, glint, 0, 6, base);
    if (i % 12 === 1) {
      p.oval(0, y, -radius + 0.037, r * 1.94, r * 0.28, glint, 0, 4, base);
      p.oval(0, y, -radius + 0.038, r * 0.29, r * 2.46, glint, 0, 4, base);
    }
  }
}

const RIDGES = [
  { radius: 10.21, height: 3.26, relief: 1.28, stone: "#7385b6", dusk: "#ad737f", night: "#293975" },
  { radius: 9.42, height: 2.32, relief: 0.91, stone: "#4a7a8d", dusk: "#7f5d73", night: "#172551" },
  { radius: 8.39, height: 1.49, relief: 0.68, stone: "#346059", dusk: "#675461", night: "#0b1542" },
  { radius: 7.21, height: 0.72, relief: 0.31, stone: "#425f4d", dusk: "#72533b", night: "#090e36" },
] as const;

function mountainRange(p: Scenery) {
  for (const [layer, ridge] of RIDGES.entries()) {
    const ink = new Color(p.twilight ? ridge.night : p.dusk ? ridge.dusk : ridge.stone);
    const forest = layer >= 2;
    p.turn(0);
    p.contour(ridge.radius, forest ? 689 : 380, angle => {
      // 공중에 남은 옅은 안개는 낮은 곳에 가로로 모이고, 먹이 번지는 가장자리는 봉우리를 따라간다.
      const shade = Math.sin(13 * angle + layer) * 0.028 + Math.cos(39 * angle) * 0.012;
      const canopy = forest ? (0.069 + 0.038 * Math.cos(23 * angle)) * p.random() : 0.026 * p.random();
      const height = ridge.height + ridge.relief * ridgeline(angle, layer);
      const slope = Math.sin(9 * angle + layer) + Math.cos(5 * angle);
      const skyLight = p.twilight ? 0.57 : 1;
      const peak = p.tint(ink, skyLight * (0.21 - 0.044 * layer + shade));
      const lip = p.tint(ink, skyLight * (0.32 - 0.047 * layer - shade * 0.52));
      const band = p.tint(ink, skyLight * (0.88 - 0.14 * layer + slope * 0.056));
      const low = p.tint(ink, skyLight * (0.99 - 0.28 * layer));
      return [
        [-0.08, low],
        [Math.min(height * 0.69, ridge.height * (0.48 + 0.14 * slope)), band],
        [height * (0.84 + 0.083 * Math.cos(angle * 15)), lip],
        [height + canopy, peak],
      ];
    });
  }
}

function pine(p: Scenery, z: number, scale: number, lean: number) {
  const autumn = p.dusk && !p.twilight;
  const bark = p.tint("#463541", 0.063);
  const core = p.tint("#163739", 0.057);
  const leaf = p.tint(autumn ? "#4e614a" : "#395f4b", 0.058);
  const tip = p.tint(autumn ? "#ae9a6a" : "#93ac73", 0.046);
  const bend = 0.048 + 0.064 * p.random();
  const mirror = lean > 0 ? -1 : 1;
  const trunk = (t: number): Point => [
    (t * lean + Math.sin(8 * t) * bend * mirror) * scale, t * scale, z,
  ];
  for (let i = 0; i < 7; i++) {
    const start = trunk(i / 7);
    const end = trunk((i + 1) / 7);
    const width = (0.054 - 0.0064 * i) * scale;
    p.stroke(start, end, width, bark);
    p.oval(end[0], end[1], z + 0.004, 0.56 * width, 0.59 * width, bark, 0.1, 7);
    if (i < 2) continue;
    const side = (i % 2 ? 1 : -1) * mirror;
    const length = (0.51 + p.random() * 0.22 - 0.071 * i) * scale;
    const elbow: Point = [start[0] + side * length * 0.44, end[1] - 0.08 * scale, z];
    const bough: Point = [i === 6 ? end[0] : start[0] + side * length, end[1] + 0.024 * scale, z];
    p.stroke(start, elbow, 0.022 * scale, bark);
    const limb: Point = [bough[0], bough[1] + 0.055 * scale, z];
    p.stroke(elbow, limb, 0.014 * scale, bark);
    p.stroke(elbow, [limb[0] - side * 0.12 * scale, limb[1], z], 0.009 * scale, bark);
    // 옆으로 퍼지는 소나무 가지 끝에 짙은 솔잎과 볕을 받는 잎을 따로 얹는다.
    for (let tuft = 0; tuft < 4; tuft++) {
      const size = (0.093 + p.random() * 0.078) * scale;
      const x = bough[0] + (tuft - 1.5) * scale * 0.096;
      const y = bough[1] + size * (0.24 + 0.34 * p.random() - 0.24 * Math.abs(tuft - 1.5));
      const depth = z + 0.008 + (4 * i + tuft) * 0.002;
      p.oval(x, y, depth, size * 1.32, size * 0.73, core, 0.37, 11, leaf);
      p.oval(x - size * 0.072, y + size * 0.26, depth + 0.0007, size * 1.19, size * 0.61, leaf, 0.48, 11, core);
      for (const offset of [-0.64, 0, 0.66]) {
        p.oval(x + size * offset, y + size * (0.71 - 0.28 * Math.abs(offset)), depth + 0.0014,
          size * 0.62, size * 0.36, tip, 0.56, 7, leaf);
      }
    }
  }
}

function foothills(p: Scenery) {
  const autumn = p.dusk && !p.twilight;
  const dark = p.tint("#354d44", 0.046);
  const leaf = p.tint(autumn ? "#8f6144" : "#557455", 0.048);
  const tip = p.tint(autumn ? "#e8a25b" : "#a6b96f", 0.054);
  p.turn(0);
  for (let layer = 0; layer < 3; layer++) {
    p.contour(6.59 - layer * 0.21, 340, angle => {
      const a = angle + layer * 0.86;
      const size = 0.41 - 0.13 * layer + 0.095 * Math.sin(12 * a) + 0.058 * Math.cos(22 * a);
      const leafage = p.random();
      return [
        [-0.095, dark],
        [size * 0.71 + 0.066 * leafage, leaf],
        [size + 0.087 * leafage, leaf.clone().lerp(tip, leafage * 0.91)],
      ];
    });
  }
}

function mountains(p: Scenery, sky: StudioStageSkyId) {
  mountainSky(p, sky);
  mountainRange(p);
  // 정면에는 골짜기를 두고 가까운 소나무는 비대칭으로 배치한다.
  for (const angle of [0.61, 1.25, 1.62, 2.97, 3.89, 4.79, 5.76]) {
    p.turn(angle);
    pine(p, -6.97 + 0.16 * p.random(), 1.64 + 1.28 * p.random(), (p.random() - 0.5) * 0.74);
  }
  foothills(p);
}

export function createStudioStageScenery(kind: StudioStageLandscape, sky: StudioStageSkyId) {
  const p = new Scenery(sky);
  if (isStudioStageWaterfront(kind)) {
    drawStudioStageWaterfront(p, kind, sky);
  } else if (kind === "mountains") {
    mountains(p, sky);
  } else {
    skyline(p, kind);
    if (kind === "room") room(p);
    else if (kind !== "skyline") avenue(p, kind === "park");
  }
  return {
    positions: new Float32Array(p.positions),
    colors: new Float32Array(p.colors),
    indices: new Uint16Array(p.indices),
  };
}
