import { createGarmentPanelGrid, type GarmentShell } from "./studio-vrm-garment-panel-grid";

import type { GarmentPanelDetail } from "./studio-vrm-garment-detail-cut";

/** 앞판, 시보리, 여밈, 주머니를 몸판의 단면 위에 얹는다. 높이는 밑단 0, 윗단 1이다. */
export function buildGarmentDetail(shape: GarmentShell, detail: GarmentPanelDetail) {
  const { bottom, height, grid, surface, finish } = createGarmentPanelGrid(shape);
  const sides = [-1, 1] as const;
  const turn = 2 * Math.PI;
  const width = Math.max(1e-6, shape.profile[0]!.radius);
  const lift = Math.min(height * 0.006, width * 0.018);
  // 몸판이 꺾이는 높이에 장식의 단면도 있어야 허리를 굽혀도 여밈이 가슴 아래로 묻히지 않는다.
  const stops = shape.profile.map(p => (p.y - bottom) / height);
  const rows = (a: number, b: number, intervals: number) =>
    [...stops.filter(t => t > a && t < b),
      ...Array.from({ length: intervals + 1 }, (_, i) => a + (b - a) * i / intervals),
    ].sort((u, v) => u - v).filter((t, i, arr) => !i || t - arr[i - 1]! > 1e-6);
  const band = (from: number, to: number, depth: number) => {
    const levels = rows(from, to, 4);
    grid(levels.length - 1, 48, (i, u) => {
      const v = (levels[i]! - from) / (to - from);
      return surface(levels[i]!, u * turn, lift * (depth + Math.sin(Math.PI * v)));
    });
  };
  const facing = (t: number) => 1.04 * Math.max(0, (t - 0.54) / 0.46) ** 1.25;
  const inset = rows(0.54, 1, 19);
  switch (detail) {
    case "knit-inset":
      grid(inset.length - 1, 20, (i, u) => {
        const t = inset[i]!;
        return surface(t, (u * 2 - 1) * (facing(t) + 0.02), lift);
      });
      break;
    case "knit-edge": {
      const middle = rows(0, 0.54, 12);
      grid(middle.length - 1, 6, (i, u) => surface(middle[i]!, (u - 0.5) * 0.22, lift * (1.4 + Math.sin(u * Math.PI))));
      for (const side of sides) {
        grid(inset.length - 1, 5, (i, u) => {
          const t = inset[i]!;
          const span = 0.115 + 0.14 * facing(t);
          return surface(t, side * (facing(t) + u * span), lift * (1.5 + Math.sin(Math.PI * u)));
        }, side < 0);
      }
      break;
    }
    case "shirt-placket": {
      const levels = rows(0, 0.985, 26);
      grid(levels.length - 1, 8, (i, u) => surface(levels[i]!, (u - 0.5) * 0.155,
        lift * (0.65 + 0.32 * Math.sin(Math.PI * u))));
      break;
    }
    case "shirt-collar": {
      // 두 깃의 끝과 접힌 능선도 몸판과 같은 곡면 위에서 움직인다.
      const levels = rows(0.796, 1, 16);
      for (const side of sides) {
        grid(levels.length - 1, 12, (i, u) => {
          const t = levels[i]!;
          const v = (t - 0.796) / 0.204;
          const inner = 0.046 + 0.32 * Math.max(0, 1 - v * 1.76);
          const outer = 0.376 + 0.51 * Math.min(1, v * 1.3);
          const fold = 1 - Math.abs(2 * u - 1);
          return surface(t, side * (inner + (outer - inner) * u), lift * (1.34 + 0.9 * fold - 0.48 * v));
        }, side < 0);
      }
      break;
    }
    case "shirt-buttons":
    case "knit-buttons": {
      const shirt = detail === "shirt-buttons";
      const size = shirt ? 0.009 : 0.017;
      for (const t of shirt ? [0.102, 0.24, 0.378, 0.516, 0.654, 0.792] : [0.105, 0.241, 0.377, 0.515]) {
        // 단추 가장자리도 앞판에 붙도록 방위각으로 너비를 지정한다.
        grid(6, 16, (i, u) => {
          const angle = 0.002 + i * (Math.PI - 0.004) / 6;
          const v = t + size * Math.sin(turn * u) * Math.sin(angle);
          const arc = Math.cos(turn * u) * Math.sin(angle) * height * size / width;
          return surface(v, arc, lift * (shirt ? 1.72 + 0.52 * Math.cos(angle) : 3.65 + 1.05 * Math.cos(angle)));
        }, true);
      }
      break;
    }
    case "knit-pockets":
    case "zip-pockets":
      for (const side of sides) {
        const zip = detail === "zip-pockets";
        const levels = rows(0.121, 0.326, 9);
        grid(levels.length - 1, 12, (i, u) => {
          const t = levels[i]!;
          const v = (t - 0.121) / 0.205;
          const edge = Math.abs(2 * u - 1) ** 4;
          const a = (zip ? 0.12 : 0.315) + (zip ? 0.78 - v * 0.33 : 0.60) * u;
          const raised = v > 0.82 ? 2.6 : 1.15 + 0.85 * (1 - edge) * Math.sin(Math.PI * v);
          return surface(t + edge * 0.033 * (1 - v), side * a, lift * raised);
        }, side < 0);
      }
      break;
    case "knit-hem":
      band(0, 0.072, 0.7);
      break;
    case "zip-tape":
    case "zip-teeth": {
      const zipper = detail === "zip-teeth";
      const levels = rows(0, 1, 28);
      grid(levels.length - 1, 6, (i, u) =>
        surface(levels[i]!, (u - 0.5) * (zipper ? 0.043 : 0.148), lift * (zipper ? 3.2 : 2.2)));
      if (zipper) grid(4, 6, (i, u) => surface(0.801 + 0.017 * i, (u - 0.5) * 0.123, lift * 4));
      break;
    }
    case "folded-hood":
      // 목 뒤는 느슨하게 접어 내리고, 앞에서는 지퍼 양옆으로 좁아진다.
      grid(10, 54, (i, u) => {
        const v = i / 10;
        const a = Math.PI + (u - 0.5) * (turn - 0.26 - 1.24 * v);
        const back = (1 - Math.cos(a)) * 0.5;
        const roll = Math.sin(Math.PI * v);
        const t = 0.866 - 0.28 * back + v * (0.134 + 0.28 * back);
        const [x, y, z] = surface(t, a, lift + width * (0.024 + 0.33 * back ** 1.8) * roll);
        return [x, y + height * 0.055 * v * back, z];
      });
      break;
    case "rib-lines":
      for (const [base, size] of [[0.585, 0.016], [0.631, 0.037], [0.698, 0.012]] as const) {
        grid(3, 64, (i, u) => surface(base + 0.035 * Math.abs(Math.sin(turn * u)) + size * i / 3, turn * u, lift));
      }
      break;
    case "seat-inset": {
      // 허리 아래는 양 다리의 안쪽 사이만 메운다. 치마처럼 허벅지 바깥까지 연장하지 않는다.
      const [x, y, z] = surface(0, 0);
      const center = shape.profile[0]!.centerZ ?? 0;
      grid(9, 40, (i, u) => {
        const v = i / 9;
        const size = 0.13 + 0.87 * v ** 0.57;
        return [x + width * size * Math.sin(turn * u),
          y - width * 0.5 * (1 - v),
          center + (z - center) * size * Math.cos(turn * u)];
      });
      break;
    }
    case "waistband":
      band(0.56, 0.996, 2);
      break;
    case "side-pockets":
      for (const side of sides) grid(4, 12, (i, u) =>
        surface(0.462 - 0.37 * u + 0.023 * i, side * (0.37 + u * 0.55), lift * 4), side < 0);
      break;
    case "fly":
      grid(6, 4, (i, u) => surface(0.026 + 0.084 * i, (u - 0.5) * 0.1, lift * 4));
      break;
  }
  return finish();
}
