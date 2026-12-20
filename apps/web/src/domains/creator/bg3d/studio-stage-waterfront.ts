import { Color } from "three";

import { STAGE_SKY_BY_ID, type StudioStageSkyId } from "./studio-stage-sky";
import type { Scenery, StudioStageLandscape } from "./studio-stage-surroundings";

type Waterfront = "river" | "coast";
export const STUDIO_STAGE_DECK_RADIUS = 5.6;
export function isStudioStageWaterfront(kind: StudioStageLandscape): kind is Waterfront {
  return kind === "river" || kind === "coast";
}

const TAU = Math.PI * 2;
const LIGHT_ANGLE = -0.49;
const HORIZON = 62;
const WATER_COLORS = {
  mist: ["#5399ac", "#66b8b9", "#8ebfe1", "#85b9df"],
  sage: ["#609690", "#4faea3", "#a0cbd3", "#8bc9d8"],
  apricot: ["#696b92", "#537f92", "#edac98", "#ae99bf"],
  lilac: ["#293860", "#325075", "#907eab", "#192355"],
  linen: ["#698ca2", "#65a9ab", "#ddbdb3", "#b6c8dd"],
} as const satisfies Record<StudioStageSkyId, readonly [river: string, coast: string, far: string, high: string]>;

function skyBand(p: Scenery, sky: StudioStageSkyId) {
  const high = new Color(WATER_COLORS[sky][3]);
  const edge = p.haze.clone();
  const zenith = new Color(`rgb(${STAGE_SKY_BY_ID[sky].zenith.join(",")})`);
  const light = p.twilight ? new Color("#fff4dd") : new Color("#fffde9");
  // 해 주위의 번짐은 별도 원판 대신 같은 하늘의 정점색에 섞어 경계가 생기지 않게 한다.
  const bands = [-0.12, 0.03, 0.06, 0.1, 0.135, 0.167, 0.2, 0.25, 0.34, 0.51, 0.85, 1.6];
  p.contour(HORIZON, 156, angle => {
    const cosine = Math.cos(angle - LIGHT_ANGLE);
    const warm = p.dusk && !p.twilight ? Math.max(0, cosine) ** 9 : 0;
    const low = edge.clone().lerp(p.light, warm);
    return bands.map(y => {
      const halo = Math.exp(-77 * (2 - 2 * cosine + (y - 0.167) ** 2));
      const ink = low.clone().lerp(high, Math.max(0, Math.min(1, (y - 0.03) * 2.4)));
      return [y * HORIZON, ink.lerp(light, halo * 0.78).lerp(zenith, y > 1 ? 1 : 0)];
    });
  });

  p.turn(LIGHT_ANGLE);
  p.oval(0, 0.167 * HORIZON, -HORIZON + 0.14, 2.1, 2.1, light, 0, 48);
  // 바람에 길게 늘어진 얇은 구름과 그 아래 먹선을 겹친다.
  for (let i = 0; i < 31; i++) {
    p.turn((i + p.random()) * TAU / 31);
    const y = 3.6 + p.random() ** 1.4 * 14;
    const w = 1.2 + p.random() * 3.7;
    const bottom = high.clone().lerp(edge, 0.72);
    const lit = p.twilight ? bottom : edge.clone().lerp(light, 0.8);
    const z = -39.4 + i % 4 * 0.3;
    p.oval(0, y, z, w, w * 0.052, bottom, 0.1);
    for (let j = 0; j < 6; j++) {
      const x = (j - 2.5) * 0.25;
      const h = (0.06 + 0.17 * p.random()) * w * (1 - Math.abs(x));
      p.oval(w * x, y + h * 0.7, z + 0.02 * (j + 1), w * 0.28, h, lit, 0.13, 10, lit);
    }
    p.oval(0, y + 0.02, z + 0.16, w * 0.92, w * 0.024, lit, 0.12, 8);
  }
}

// 부두 안쪽까지 약간 들어가 바닥에 구멍을 내지 않는다. 등대의 실제 수면(반경 22m 이내,
// 높이 0.32m 이상)보다 낮게 두고 원경에서만 완만하게 올려 낮은 카메라에도 물빛이 보인다.
function waterLevel(radius: number) {
  return -0.04 + (radius - STUDIO_STAGE_DECK_RADIUS) * 0.01;
}

function ripple(p: Scenery, distance: number, x: number, width: number, depth: number, color: Color) {
  const y = waterLevel(distance) + 0.012;
  const far = y + depth * 0.01;
  const left = x - width * 0.5;
  const z = -distance;
  p.quad([left, y, z], [left + width, y, z],
    [left + width * 0.78, far, z - depth], [left + width * 0.14, far, z - depth], color);
}

function water(p: Scenery, kind: Waterfront, sky: StudioStageSkyId) {
  const coast = kind === "coast";
  const near = new Color(WATER_COLORS[sky][coast ? 1 : 0]);
  const far = new Color(WATER_COLORS[sky][2]);
  const streak = p.twilight ? new Color("#aebaff") : p.light;
  const radii = [STUDIO_STAGE_DECK_RADIUS - 0.4, 6.2, 8.5, 13.2, 18.4, 26.3, 33, 39, 52, HORIZON + 0.5];
  p.turn(0);
  p.contour(HORIZON, 112, angle => radii.map(r => {
    const reflection = Math.max(0, Math.cos(angle - LIGHT_ANGLE)) ** 80;
    const wind = Math.sin(angle * 24 + 0.2 * r) + Math.sin(angle * 17 - 0.1 * r);
    const color = near.clone().lerp(far, (r - 5) / HORIZON)
      .lerp(streak, reflection * r / HORIZON * 0.37)
      .multiplyScalar(0.94 + 0.027 * wind);
    if (coast) color.lerp(p.haze, 0.19 * Math.exp(-(((r - 18.4) / 5.7) ** 2)));
    return [waterLevel(r), color, r];
  }));

  for (let i = 0; i < 1160; i++) {
    const angle = (i + p.random()) * TAU / 1160;
    p.turn(angle);
    const d = 5.75 + p.random() ** 1.6 * 33;
    const width = (0.004 + p.random() ** 2 * 0.072) * d;
    const value = p.random();
    const tint = near.clone().lerp(far, (d - 5) / HORIZON);
    const shine = value > 0.54 ? tint.lerp(streak, value ** 7 * 0.72) : tint.multiplyScalar(0.84);
    ripple(p, d, 0, width, 0.044 + 0.23 * p.random(), shine);
  }

  p.turn(LIGHT_ANGLE);
  for (let i = 0; i < 175; i++) {
    const d = 6.25 + p.random() * 32;
    const x = (p.random() - 0.5) * 2.9;
    const flash = near.clone().lerp(streak, 0.46 + 0.54 * p.random());
    ripple(p, d, x, 0.1 + p.random() * 1.36, 0.08 + 0.16 * p.random(), flash);
  }
}

function farBank(p: Scenery) {
  const mountains = p.tint("#6578a7", 0.42);
  const hills = p.tint("#47557d", 0.27);
  p.turn(0);
  p.contour(35, 370, a => {
    const ridge = 3.3 + Math.sin(8 * a) + Math.cos(15 * a) * 0.34 + 0.28 * Math.sin(35 * a);
    return [[0, p.haze], [1.17, p.tint(mountains, 0.46)], [ridge + p.random() * 0.18, mountains]];
  });
  p.contour(30, 320, a => {
    const h = 0.9 + Math.abs(Math.cos(4 * a)) ** 3 * 0.9 + 0.13 * p.random();
    return [[0, p.tint(hills, 0.77)], [h, hills]];
  });

  // 두 겹의 빌딩. 눈높이 부근은 옅게 풀고 창가와 옥상에만 대비를 더한다.
  for (const layer of [0, 1]) {
    const count = layer ? 68 : 97;
    const d = layer ? 23.9 : 27.2;
    for (let i = 0; i < count; i++) {
      p.turn((i + layer * 0.41) * TAU / count);
      const w = (0.47 + p.random() * 0.64) * d * TAU / count;
      const h = 0.74 + (layer ? 2.63 : 3.9) * p.random() ** 1.4;
      const wall = p.tint(i % 3 === 0 ? "#577190" : "#857995", (layer ? 0.11 : 0.34) + 0.1 * p.random());
      const edge = wall.clone().multiplyScalar(0.73);
      const rim = p.tint(wall, 0.59);
      p.face(-w / 2, 0, -d, w, h, rim, wall);
      p.face(-w / 2, 0, -d + 0.02, w * 0.26, h, wall, edge);
      p.face(-w / 2, h - 0.05, -d + 0.03, w, 0.06, rim);
      if (i % 3 === 0) p.face(-w * 0.34, h, -d, w * 0.55, 0.14, wall);
      if (!layer) continue;
      for (let j = 0; j < 3; j++) {
        const x = w * (0.21 * j - 0.16);
        p.face(x, 0.16, -d + 0.03, w * 0.14, h - 0.27, wall, edge);
        for (let y = h - 0.25; y > 0.27; y -= 0.29) {
          const lit = p.random() < (p.dusk ? 0.42 : 0.13);
          p.face(x, y, -d + 0.05, w * 0.14, 0.078, lit ? p.light : rim);
        }
      }
      for (let j = 0; j < 6; j++) {
        const dNear = 20.6 - 1.16 * j - p.random();
        const reflected = p.tint(edge, 0.05).lerp(p.tint("#6a99ad", 0.08), 0.11 * j);
        ripple(p, dNear, (p.random() - 0.5) * w * 0.58, w * (0.49 - 0.051 * j), 0.21 + 0.19 * p.random(), reflected);
      }
    }
  }
}

function riverBridge(p: Scenery, azimuth: number) {
  p.turn(azimuth);
  const deck = p.tint("#404f76", 0.08);
  const pillar = p.tint("#5a6180", 0.16);
  const suspension = p.tint("#695573", 0.18);
  const rim = p.dusk ? p.light : p.tint("#e6e4da", 0.16);
  // 현수교 양 끝은 강둑 방향으로 멀어지고 중앙에는 경간을 넓게 남긴다.
  for (let i = -4; i <= 4; i++) {
    const x = i * 3;
    const z = -15 - Math.max(0, Math.abs(i) - 1) * 1.2;
    if (i < 4) {
      const next = -15 - Math.max(0, Math.abs(i + 1) - 1) * 1.2;
      p.quad([x, 0.86, z], [x + 3, 0.86, next], [x + 3, 0.99, next], [x, 0.99, z], deck, pillar);
      p.quad([x, 0.99, z], [x + 3, 0.99, next], [x + 3, 1.018, next], [x, 1.018, z], rim);
    }
    if (Math.abs(i) === 4) {
      const start = i < 0 ? -12.3 : 9.96;
      const end = start + 2.34;
      const a = z + 0.4 * (12 - Math.abs(start)) + 0.1;
      const b = z + 0.4 * (12 - Math.abs(end)) + 0.1;
      p.quad([start, 0, a], [end, 0, b], [end, 0.92, b], [start, 0.92, a], deck, pillar);
    }
    if (i === 0) continue;
    const tower = Math.abs(i) === 1;
    const h = tower ? 2.77 : 0.88;
    p.face(x - 0.13, 0, z + 0.04, 0.26, h, deck, pillar);
    p.face(x + 0.046, 0, z + 0.06, 0.074, h, deck);
    p.face(x - 0.25, 0, z + 0.08, 0.5, 0.32, deck);
    if (tower) {
      p.face(x - 0.11, 2.76, z + 0.025, 0.22, 0.06, rim);
      p.oval(x, 2.86, z + 0.02, 0.041, 0.041, p.light);
    }
    for (let j = 0; j < 9; j++) {
      const reflection = (j === 3 || j === 6) && p.dusk ? p.light : p.tint(deck, 0.02 * j);
      ripple(p, -z - 0.5 * j, x * (1 - j * 0.026), 0.49 - j * 0.026, 0.31, reflection);
    }
  }
  for (let j = -24; j < 24; j++) {
    const cable = (t: number): [number, number, number] => {
      const x = t * 0.25;
      const wing = Math.max(0, Math.abs(x) - 3);
      const y = wing > 0 ? 2.67 - wing * 0.54 : 1.49 + 1.18 * (x / 3) ** 2;
      return [x, y, -14.95 - wing * 0.4];
    };
    const [x, y, z] = cable(j);
    p.stroke([x, y, z], cable(j + 1), 0.036, suspension);
    if (j % 2 === 0) p.face(x - 0.007, 1, z - 0.01, 0.014, y - 1, pillar);
    p.oval(x, 1.045, z + 0.03, 0.024, 0.023, rim, 0, 6);
  }
}

function promenade(p: Scenery) {
  const enamel = p.tint("#23384b", 0.08);
  const rail = p.tint("#8d6453", 0.19);
  const rim = p.tint(rail, 0.36);
  const radius = STUDIO_STAGE_DECK_RADIUS - 0.21;
  const count = 20;
  const w = radius * Math.tan(Math.PI / count);
  for (let i = 0; i < count; i++) {
    p.turn((i + 0.5) * TAU / count);
    p.face(-w - 0.035, 0, -radius, 0.07, 0.89, enamel);
    p.face(-w - 0.057, 0, -radius + 0.02, 0.114, 0.14, enamel);
    if (i === 3 || i === 13) continue;
    p.face(-w, 0.84, -radius + 0.04, 2 * w, 0.072, rail, rim);
    for (let j = 1; j < 4; j++) {
      p.face(-w, 0.21 * j, -radius - 0.025, 2 * w, 0.016, enamel);
    }
  }
}

function river(p: Scenery) {
  farBank(p);
  const facade = p.tint("#627599", 0.14);
  const silver = p.tint(facade, 0.6);
  p.turn(-0.84);
  for (const sign of [-1, 1]) {
    const left = sign === -1;
    const a = left ? -1.1 : 0.022;
    const b = left ? -0.022 : 1.1;
    const c = left ? -0.036 : 0.32;
    const d = left ? -0.32 : 0.036;
    p.quad([a, 0, -21], [b, 0, -21], [c, 5.53, -21], [d, 5.53, -21],
      left ? facade : silver, left ? silver : facade);
    p.stroke([a, 0, -20.97], [d, 5.54, -20.97], 0.044, silver);
  }
  p.turn(-0.18);
  p.face(-0.085, 0, -21.3, 0.17, 5.4, facade);
  p.face(-0.29, 4.85, -21.28, 0.58, 0.49, facade, silver);
  p.face(-0.35, 5.27, -21.24, 0.7, 0.065, facade);
  p.face(-0.031, 5.33, -21.3, 0.062, 1.18, facade);
  p.oval(0, 6.51, -21.27, 0.062, 0.051, p.light);
  p.turn(0);
  p.contour(20.7, 389, a => {
    const hill = 2.55 * Math.max(0, Math.cos(a + 0.18)) ** 91;
    const belt = 0.68 + Math.sin(13 * a) * 0.18 + 0.15 * Math.cos(29 * a);
    const landing = 0.68 * Math.sin(2.3 * Math.sin(a + 0.6)) ** 6;
    const height = belt + hill + landing + p.random() * 0.16;
    return [[0, facade], [height * 0.82, p.tint("#2e565e", 0.19)], [height, p.tint("#497862", 0.22)]];
  });
  riverBridge(p, -0.63);
  riverBridge(p, 2.67);
  promenade(p);
}

function islands(p: Scenery) {
  p.turn(0);
  for (const layer of [0, 1]) {
    const d = layer ? 29 : 35.3;
    const coast = p.tint(layer ? "#436f79" : "#577ca0", layer ? 0.19 : 0.41);
    const waterline = waterLevel(d);
    p.contour(d, 459, a => {
      const angle = a + (layer ? 0.13 : 0.69);
      const profile = Math.sin(6 * angle) + 0.51 * Math.sin(11 * angle) + 0.22 * Math.sin(22 * angle);
      const h = Math.max(0, profile * (layer ? 1.05 : 1.47));
      const cliff = waterline + h * (0.82 + 0.16 * p.random());
      return [
        [waterline - 0.2, p.tint(coast, 0.5)], [waterline - 0.06 + h * 0.24, p.tint(coast, 0.29)],
        [cliff - 0.04, coast], [cliff - 0.015, p.tint(coast, 0.15)],
      ];
    });
  }
  for (let i = 0; i < 9; i++) {
    p.turn((i + 0.63) * TAU / 9);
    const z = -25.8 - p.random() * 2;
    const y = waterLevel(-z);
    for (let j = 0; j < 9; j++) {
      const x = (p.random() - 0.5) * 7;
      const h = 0.08 + 0.69 * p.random();
      const rock = p.tint("#426075", 0.04 * j + 0.08);
      p.oval(x, y, z + j * 0.09, 1.47 * h, h, rock, 0.33, 8);
      ripple(p, -z - 0.89 - p.random(), x, h * 2.9, 0.36, p.tint(rock, 0.62));
    }
  }
}

function sailboat(p: Scenery, angle: number, d: number) {
  p.turn(angle);
  const y = waterLevel(d) + 0.018;
  const z = -d;
  const sail = p.twilight ? p.tint("#f3decb", 0.7) : p.light;
  const shadow = p.tint("#385879", 0.16);
  const shade = p.tint("#929ab2", 0.52);
  p.quad([-0.69, y, z], [0.59, y, z], [0.89, y + 0.24, z], [-0.84, y + 0.21, z], shadow, shade);
  p.face(-0.022, y + 0.16, z + 0.03, 0.044, 1.72, shadow);
  p.quad([-0.68, y + 0.38, z], [-0.06, y + 0.32, z], [-0.06, y + 1.65, z], [-0.15, y + 1.55, z], shade, sail);
  p.quad([0.06, y + 0.32, z], [0.73, y + 0.39, z], [0.13, y + 1.64, z], [0.06, y + 1.79, z], sail);
  for (let i = 0; i < 7; i++) {
    ripple(p, d - 0.52 * i - 0.55, 0, 1.39 - i * 0.16, 0.35, i % 2 ? shade : sail);
  }
}

function coast(p: Scenery) {
  islands(p);
  for (const a of [-0.66, 1.15, 2.8, 4.32]) sailboat(p, a, 23);
  for (let i = 0; i < 26; i++) {
    p.turn(Math.floor(i / 5) * 1.27 - 0.68 + p.random() * 0.6);
    const y = 2.75 + p.random() * 5.3;
    const d = -20 - p.random() * 6;
    const w = 0.13 + p.random() * 0.32;
    const ink = p.tint("#536085", 0.24);
    const rise = (p.random() - 0.5) * w;
    p.stroke([-w, y + w * 0.38 - rise, d], [0, y, d], w * 0.12, ink);
    p.stroke([0, y, d], [w, y + w * 0.38 + rise, d], w * 0.12, ink);
  }
}

export function drawStudioStageWaterfront(p: Scenery, kind: Waterfront, sky: StudioStageSkyId) {
  skyBand(p, sky);
  water(p, kind, sky);
  const rim = p.tint(kind === "coast" ? "#82858e" : "#825d57", 0.17);
  const r = STUDIO_STAGE_DECK_RADIUS;
  // 카메라가 데크 바깥에서 내려다볼 때 수면과 발밑 판재의 경계를 밝은 마감석으로 구분한다.
  p.turn(0);
  p.contour(r, 96, () => [
    [0.003, rim, r - 0.19], [0.035, rim, r - 0.17], [0.051, p.tint(rim, 0.6), r - 0.15],
    [0.052, p.tint(rim, 0.38), r - 0.04], [0.058, rim, r],
  ]);
  if (kind === "river") river(p);
  else coast(p);
}
