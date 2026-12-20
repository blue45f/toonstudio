import { BufferAttribute, BufferGeometry, Color, MathUtils } from "three";

import type { StudioStageSkyId } from "./studio-stage-sky";
import type { Scenery } from "./studio-stage-surroundings";

const TAU = 2 * Math.PI;
const SECTORS = 112;
const EXTENT = 33;
const COURT = [2.1, 3.1, 3.72, 4.17, 4.6, 5.03, 5.47, 5.92, 6.37, 6.83, 7.32, 7.88];
const PATH = 2.79;
const offset = (distance: number) => 0.89 * Math.sin(0.54 * distance - 1.15);
const bank = (a: number) => 9.23 + 1.15 * Math.sin(3 * a + 1.37) + 0.57 * Math.cos(7 * a) + 0.31 * Math.sin(13 * a);

function pigments(sky: StudioStageSkyId) {
  const [stone, moss, grass, shade, canopy] = sky === "lilac"
    ? ["#806570", "#334957", "#738c85", "#17293c", "#293c55"]
    : sky === "apricot"
      ? ["#c69374", "#877449", "#c4a95e", "#584343", "#725441"]
      : ["#c8ae8d", "#72905c", "#b4c67b", "#405c4a", "#467056"];
  return {
    stone: new Color(stone), moss: new Color(moss), grass: new Color(grass),
    shade: new Color(shade), canopy: new Color(canopy),
  };
}

/** 발이 닿는 높이와 판석의 월드 좌표를 유지하면서 광장 가장자리만 이끼와 나무 그늘에 잠기게 한다. */
export function createStudioMountainCourt(sky: StudioStageSkyId, floor: string, scale: number) {
  const rings = COURT.length + 5;
  const last = COURT[COURT.length - 1];
  const count = 1 + SECTORS * rings;
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const normals = new Float32Array(count * 3);
  const uv = new Float32Array(count * 2);
  const indices: number[] = [];
  const { stone, moss, grass, shade } = pigments(sky);
  const paving = new Color(floor);
  const color = new Color(), lawn = new Color();
  function point(i: number, x: number, y: number, tint: Color) {
    positions[3 * i] = x;
    positions[3 * i + 1] = y;
    normals[3 * i + 2] = 1;
    uv[2 * i] = 0.5 + x / (2 * EXTENT);
    uv[2 * i + 1] = 0.5 + y / (2 * EXTENT);
    tint.toArray(colors, 3 * i);
  }
  // 마지막 고리만 원래 66m 정사각형의 테두리까지 연장한다.
  point(0, 0, 0, paving);
  for (let i = 0; i < SECTORS; i++) {
    const a = i * TAU / SECTORS;
    const x = Math.sin(a), y = Math.cos(a);
    const edge = EXTENT / Math.max(Math.abs(x), Math.abs(y));
    const width = Math.min(4.1, 0.95 * (edge / scale - last));
    const slope = bank(a);
    const along = Math.cos(a - PATH), across = Math.sin(a - PATH);
    const warp = 0.37 * Math.sin(3 * a) + 0.31 * Math.sin(8 * a - 1.4);
    const start = 1 + i * rings, next = 1 + ((i + 1) % SECTORS) * rings;
    indices.push(0, next, start);
    for (let j = 0; j < rings; j++) {
      const r = j === rings - 1 ? edge / scale : COURT[j] ?? last + width * (j + 1 - COURT.length) / 4;
      const lane = Math.abs(r * across - offset(r * along));
      const field = Math.sin(11.7 * x + 1.2 * r) + 0.57 * Math.sin(14 * a - 2.24 * r) + 0.23 * Math.cos(32 * a + 3.83 * r);
      const w = r + warp + 0.28 * field;
      const grassland = MathUtils.smoothstep(w, 3.84, 5.65);
      const path = 1 - MathUtils.smoothstep(lane + 0.16 * field, 0.51, 1.17);
      color.copy(paving).lerp(stone, j ? MathUtils.smoothstep(w, 2.38, 4.67) : 0);
      lawn.copy(moss).lerp(grass, Math.max(0, field * 0.41)).lerp(shade, Math.max(0, -field * 0.51));
      color.lerp(lawn, grassland * (1 - 0.76 * path));
      color.lerp(shade, MathUtils.smoothstep(r, slope - 2.22, slope + 0.13) * 0.96);
      point(start + j, x * r * scale, y * r * scale, color);
      if (j + 1 !== rings) indices.push(start + j, next + j, next + j + 1, next + j + 1, start + j + 1, start + j);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new BufferAttribute(normals, 3));
  geometry.setAttribute("color", new BufferAttribute(colors, 3));
  geometry.setAttribute("uv", new BufferAttribute(uv, 2));
  geometry.setIndex(indices);
  return geometry;
}

/** 높은 시점에서도 산기슭이 얇은 벽처럼 끝나지 않도록 낮은 비탈로 잇는다. */
export function drawStudioMountainGarden(
  p: Scenery,
  sky: StudioStageSkyId,
  pines: readonly { angle: number; radius: number }[],
  ridge: (a: number) => number,
) {
  const { stone, grass, moss, shade, canopy } = pigments(sky);
  p.turn(0);
  const soil = shade.clone().lerp(stone, 0.031).multiply(new Color(1, 1, 0.93));
  const crest = new Color(p.twilight ? "#121938" : p.dusk ? "#72533b" : "#385446");
  p.contour(13.7, 288, a => {
    const r = bank(a);
    const light = 0.5 + 0.23 * Math.sin(8 * a) + 0.16 * Math.cos(21 * a) + 0.09 * Math.sin(57 * a);
    const top = Math.max(0.53, 1.16 + 0.89 * ridge(a)) + 0.09 * p.random();
    const shadow = Math.max(...pines.map(({ angle }) => MathUtils.smoothstep(Math.cos(a - angle), 0.974, 1)));
    const thicket = canopy.clone().lerp(moss, light).lerp(shade, shadow);
    return [
      [-0.086, soil, Math.min(8.08, r - 0.15)],
      [-0.014, soil, r],
      [0.052 + 0.07 * light, soil.clone().lerp(thicket, light * 0.47), r + 0.31],
      [0.13 + 0.15 * top, thicket.clone().lerp(shade, light * 0.49), 11.74],
      [top * 0.69, p.tint(crest, 0.098 + 0.13 * light).lerp(shade, shadow * 0.56), 12.82],
      [top, p.tint(crest, 0.026 + 0.068 * light)],
    ];
  });

  // 돌길은 광장을 지나 두 방향으로 굽어 나간다. 마당 안쪽에는 솟은 물체를 두지 않는다.
  for (const direction of [-1, 1]) {
    p.turn(direction === 1 ? PATH : PATH + Math.PI);
    for (let n = 0; n < 4; n++) {
      const r = 6.65 + n * 0.61;
      const x = offset(r * direction) * direction + 0.2 * Math.sin(n * 2.32);
      const w = 0.46 + 0.31 * p.random();
      const d = 0.18 + 0.09 * p.random();
      const flank = stone.clone().lerp(shade, 0.62);
      const surface = stone.clone().lerp(grass, p.random() * 0.23);
      const bevel = surface.clone().lerp(p.light, 0.064);
      const lip = 0.5 + 0.36 * p.random();
      const z = -r + d;
      p.quad([x - w * lip, 0, z], [x + w * 0.74, 0, z], [x + w * 0.74, 0.04, z], [x - w * lip, 0.04, z], flank, stone);
      p.quad([x - w * lip, 0.04, z], [x + w * 0.74, 0.04, z], [x + w, 0.047, z - d * 0.41],
        [x - w, 0.047, z - d * 0.41], bevel, surface);
      p.quad([x - w, 0.047, z - d * 0.41], [x + w, 0.047, z - d * 0.41], [x + w * 0.62, 0.062, z - d * 1.8],
        [x - w * 0.86, 0.062, z - d * 1.8], surface, stone);
      p.quad([x - w * 0.86, 0.062, z - d * 1.8], [x + w * 0.62, 0.062, z - d * 1.8],
        [x + w * 0.58, 0.065, z - d * 2], [x - w * 0.72, 0.065, z - d * 2], stone, flank);
    }
  }

  // 소나무 밑동과 낮은 비탈을 잎 무리로 잇는다. 발치 정면과 양쪽 돌길은 비워 둔다.
  function shrubs(a: number, r: number, height: number) {
    p.turn(a);
    const arc = height * 3.37 / r;
    const phase = p.random() * TAU;
    const leaves: { t: number; y: number; radius: number; size: number; light: Color }[] = [];
    p.contour(r, 24, t => {
      const x = 2 * t / arc;
      const shape = Math.sqrt(Math.max(0, 1 - x * x));
      const light = 0.36 + 0.22 * Math.cos(12 * x + phase) + p.random() * 0.36;
      const leaf = canopy.clone().lerp(moss, light);
      const tip = leaf.clone().lerp(grass, light * 0.44);
      const h = height * shape * (0.57 + 0.31 * light + 0.16 * Math.cos(7 * x + phase));
      const d = height * shape;
      if (shape > 0.42 && p.random() < 0.65) {
        const size = d * (0.23 + 0.21 * p.random());
        leaves.push({ t, y: h * 0.78, radius: r - 0.86 * d, size, light: leaf.clone().lerp(grass, light * 0.83) });
      }
      return [
        [-0.066, shade, r - 1.27 * d],
        [-0.041 + 0.28 * h, canopy.clone().lerp(shade, light), r - 0.96 * d],
        [-0.018 + 0.69 * h, leaf, r - 0.73 * d],
        [0.009 + 0.88 * h, tip, r - 0.36 * d],
        [0.032 + h, leaf, r + 0.15 * d],
      ];
    }, arc);
    for (const { t, y, radius, size, light } of leaves) {
      p.turn(a + t);
      p.oval(0, y, -radius, size, size * 0.61, light, 0.57, 9, moss);
    }
  }
  for (const { angle, radius } of pines) {
    shrubs(angle, radius - 0.28, 0.81 + 0.12 * p.random());
    const a = angle + 0.12 * Math.sign(Math.cos(3 * angle));
    shrubs(a, radius - 0.73, 0.55 + 0.19 * p.random());
  }
}
