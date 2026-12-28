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
  const lapel = (t: number) => 0.68 * Math.max(0, (t - 0.521) / 0.479);
  const facing = (t: number) => 1.04 * Math.max(0, (t - 0.54) / 0.46) ** 1.25;
  const inset = rows(0.54, 1, 19);
  switch (detail) {
    case "crew-binding":
      band(0.963, 0.999, 0.94);
      break;
    case "tank-body":
    case "armhole-inset":
    case "scoop-binding":
    case "shoulder-straps": {
      // 목선과 어깨끈, 안감이 같은 단면에서 만나도록 앞뒤를 네 조각으로 나눈다.
      const armhole = 0.634;
      const span = shape.shoulderSpan ?? width * 1.5;
      const levels = [...rows(0, armhole, 10), ...rows(armhole, 0.928, 15), ...rows(0.928, 0.954, 5), ...rows(0.954, 1, 10)]
        .filter((t, i, all) => !i || t - all[i - 1]! > 1e-6);
      const body = detail === "tank-body";
      const lining = detail === "armhole-inset";
      for (const front of [true, false]) for (const side of sides) {
        const neck = front ? 0.928 : 0.954;
        const start = detail === "scoop-binding" ? neck : body ? 0 : armhole;
        const course = levels.filter(t => t >= start - 1e-6);
        grid(course.length - 1, body ? 20 : 4, (i, u) => {
          const t = course[i]!;
          const arch = (low: number) => Math.sqrt(Math.max(0, (t - low) / (1 - low)));
          const inside = 0.42 * arch(neck);
          const outside = Math.PI / 2 - 0.66 * arch(armhole);
          const edge = Math.min(0.24, 0.138 / (outside - inside));
          const v = body ? u : lining ? 1 : detail === "scoop-binding" ? edge * u : 1 - edge * (1 - u);
          const angle = inside + (outside - inside) * v;
          const seam = body || lining ? 0 : lift * (0.75 + 0.65 * Math.sin(Math.PI * u));
          const [x, y, z] = surface(t, side * (front ? angle : Math.PI - angle), seam);
          const over = Math.min(1, Math.max(0, (t - 0.918) / 0.082));
          const w = over * over * (3 - 2 * over);
          const join = side * span * (0.292 + v * 0.155);
          const ease = Math.min(1, Math.max(0, (t - 0.35) / 0.29));
          const waist = x - side * ease * Math.max(0, Math.abs(x) - span * 0.567) * (0.56 + 0.44 * v);
          const px = waist + (join - waist) * w;
          const pz = z * Math.sqrt(1 - over * over);
          if (!lining) return [px, y + seam * w, pz];
          // 기본 옷을 숨기면 겨드랑이 피부까지 비는 모델이 있어 진동의 안쪽을 배색 원단으로 마감한다.
          const recess = u * (2 - u);
          return [px + (side * span * 0.368 - px) * recess, y + height * (0.84 - t) * u * 0.065, pz * (1 - u)];
        // 네 조각의 가슴·옆구리 무늬는 등 한가운데서만 한 바퀴를 마친다.
        }, (side < 0) === front, body
          ? (i, u) => [0.5 + 0.25 * side * (front ? u : 2 - u), course[i]!]
          : undefined);
      }
      break;
    }
    case "breast-pocket": {
      const levels = rows(0.51, 0.692, 8);
      grid(levels.length - 1, 14, (i, u) => {
        const t = levels[i]!;
        const v = (t - 0.51) / 0.182;
        const corners = Math.abs(u * 2 - 1);
        return surface(t + corners * 0.029 * (1 - v), 0.28 + u * 0.455,
          lift * (v > 0.83 ? 2.5 : 0.94 + Math.sin(Math.PI * v) * (1 - corners ** 4)));
      });
      break;
    }
    case "v-binding":
    case "sailor-collar":
    case "sailor-piping":
    case "dress-collar": {
      const sailor = detail.startsWith("sailor-");
      const line = detail === "sailor-piping";
      const dress = detail === "dress-collar";
      const low = dress ? 0.827 : sailor ? 0.71 : 0.788;
      const levels = rows(low, 1, 16);
      for (const side of sides) {
        grid(levels.length - 1, 12, (i, u) => {
          const t = levels[i]!;
          const v = (t - low) / (1 - low);
          const width = (sailor ? 0.415 : 0.166) * Math.min(1, v * 5 + 0.035);
          const seam = (sailor ? 0.81 : 0.65) * v ** 1.14;
          const spread = line ? 0.70 + 0.105 * u : u;
          const a = dress ? 0.035 + u * (0.26 + 0.68 * v) : seam + width * spread;
          const end = dress ? 0.037 * Math.cos(Math.PI * 2 * u) * (1 - v) : 0;
          return surface(t + end, side * a, lift * (line ? 3.1 : 1.05 + 0.95 * Math.sin(Math.PI * u)));
        }, side < 0);
      }
      if (sailor) {
        const back = rows(line ? 0.775 : 0.751, line ? 0.787 : 1, line ? 1 : 12);
        grid(back.length - 1, 24, (i, u) => surface(back[i]!, Math.PI + (u - 0.5) * 2.25,
          lift * (line ? 2.5 : 1.42)));
      }
      break;
    }
    case "ribbon":
      for (const side of sides) {
        grid(8, 14, (i, u) => {
          const v = i / 8;
          const t = 0.705 + (v - 0.5) * (0.036 + 0.095 * u) + 0.024 * u;
          return surface(t, side * (0.023 + u * 0.33), lift * (3.2 + 1.24 * Math.sin(Math.PI * v)));
        }, side < 0);
        grid(9, 6, (i, u) => {
          const v = i / 9;
          const t = 0.548 + 0.15 * v + Math.abs(2 * u - 1) * 0.024 * (1 - v);
          return surface(t, side * (0.037 + 0.09 * (1 - v) + 0.108 * u), lift * (1.36 + 0.52 * Math.sin(Math.PI * u)));
        }, side < 0);
      }
      grid(6, 8, (i, u) => surface(0.678 + 0.009 * i, (u - 0.5) * 0.128, lift * (4.35 + Math.sin(Math.PI * u))));
      break;
    case "dress-sash":
      band(0.202, 0.269, 1.1);
      break;
    case "lapel-opening": {
      const levels = rows(0, 1, 35);
      grid(levels.length - 1, 48, (i, u) => {
        const t = levels[i]!;
        const cut = lapel(t);
        return surface(t, cut + (turn - 2 * cut) * u);
      });
      break;
    }
    case "medical-lapels":
    case "notched-lapels": {
      const clinic = detail === "medical-lapels";
      const lapels = [[0.52, 0.012], [0.59, 0.114], [0.71, 0.24], [0.785, 0.339], [0.824, 0.427],
        [0.845, 0.236], [0.859, 0.437], [0.914, 0.417], [0.958, 0.34], [1, 0.135]] as const;
      for (const side of sides) {
        grid(lapels.length - 1, 9, (i, u) => {
          const [t, size] = lapels[i]!;
          const angle = lapel(t) - 0.016 + u * size * (clinic ? 0.91 : 1.18);
          return surface(t, side * angle, lift * (1.24 + 2.65 * Math.sin(u * Math.PI)));
        }, side < 0);
      }
      const seam = rows(0, 0.518, 17);
      grid(seam.length - 1, 5, (i, u) => surface(seam[i]!, (u - 0.5) * (clinic ? 0.044 : 0.112), lift * 1.02));
      break;
    }
    case "welt-pockets":
      for (const side of sides) {
        grid(5, 12, (i, u) => surface(0.112 + u * 0.089 + i * 0.006, side * (0.48 + 0.512 * u),
          lift * (1.8 + 1.1 * Math.sin(Math.PI * i / 5))), side < 0);
      }
      break;
    case "pen-clips":
      for (const start of [0.49, 0.57]) grid(5, 5, (i, u) => surface(0.661 + 0.018 * i,
        start + 0.031 * u, lift * (3.1 + 0.44 * Math.sin(Math.PI * u))));
      break;
    case "double-buttons":
    case "medical-buttons": {
      const clinic = detail === "medical-buttons";
      const radius = clinic ? 0.0105 : 0.016;
      for (const angle of clinic ? [0] : [-0.235, 0.235]) {
        for (const t of clinic ? [0.07, 0.179, 0.289, 0.399, 0.507] : [0.126, 0.381, 0.504]) {
          grid(6, 14, (i, u) => {
            const a = 0.002 + (Math.PI - 0.004) * i / 6;
            const r = radius * Math.sin(a);
            return surface(t + r * Math.sin(turn * u), angle + height * r * Math.cos(turn * u) / width,
              lift * (2.7 + 0.83 * Math.cos(a)));
          }, true);
        }
      }
      break;
    }
    case "waist-belt":
      band(0.232, 0.301, 1.72);
      break;
    case "belt-clasp":
      for (const side of sides) {
        grid(2, 8, (i, u) => surface(0.266 + side * (0.033 + 0.006 * i), (u - 0.5) * 0.38, lift * 3.7), side < 0);
        grid(6, 3, (i, u) => surface(0.221 + 0.015 * i, side * (0.168 + 0.008 * u), lift * 3.8), side < 0);
      }
      break;
    case "capelet":
    case "robe-braid": {
      const border = detail === "robe-braid";
      for (const side of sides) {
        grid(border ? 3 : 16, 32, (i, u) => {
          const v = i / (border ? 3 : 16);
          const a = Math.PI * u;
          const start = 0.647 + 0.116 * Math.sin(a) - 0.019 * Math.cos(a);
          const t = start + (border ? 0.016 * v : (1 - start) * v);
          const loft = border ? 5.2 : 1.45 + 2.9 * (1 - v) ** 2;
          return surface(t, side * a, lift * loft);
        }, side < 0);
        if (border) {
          const middle = rows(0, 0.63, 17);
          grid(middle.length - 1, 3, (i, u) => surface(middle[i]!, side * (0.046 + u * 0.029), lift * 2), side < 0);
          grid(12, 4, (i, u) => surface(0.648 + 0.029 * i, side * (i * 0.065 + 0.062 * u), lift * 5.25), side < 0);
        }
      }
      break;
    }
    case "brooch":
    case "brooch-stone": {
      const gem = detail === "brooch-stone";
      grid(5, 8, (i, u) => {
        const r = (gem ? 0.038 : 0.056) * (1 - i * 0.19);
        return surface(0.665 + Math.sin(turn * u) * r, Math.cos(turn * u) * r * 2.6,
          lift * (gem ? 6.95 + i * 0.46 : 5.6 + i * 0.23));
      });
      break;
    }
    case "robe-hem":
      band(0.036, 0.051, 1.1);
      band(0.061, 0.068, 1.1);
      for (const side of sides) grid(18, 3, (i, u) =>
        surface(0.069 + 0.931 * i / 18, side * (0.034 + u * 0.023), lift * 1.4), side < 0);
      break;
    case "breastplate":
    case "armor-trim": {
      const trim = detail === "armor-trim";
      for (const [start, depth] of [[0.331, 0.09], [0.411, 0.084], [0.497, 0.194], [0.712, 0.131]] as const) {
        for (const side of sides) grid(trim ? 2 : 8, 22, (i, u) => {
          const v = i / (trim ? 2 : 8);
          const a = u * 1.24;
          const t = start + (trim ? 0.009 : depth) * v + (0.086 + start * 0.03) * Math.sin(a);
          return surface(t, side * a, lift * (trim ? 3.92 : 1.29 + 2.15 * (1 - v)));
        }, side < 0);
      }
      if (trim) band(0.944, 0.968, 1.05);
      break;
    }
    case "knit-body": {
      // 안쪽 옷의 깃과 무늬가 그대로 보이도록 V자 여밈 자체를 비운다.
      const levels = rows(0, 1, 32);
      grid(levels.length - 1, 48, (i, u) => {
        const t = levels[i]!;
        const cut = facing(t);
        return surface(t, cut + (turn - 2 * cut) * u);
      });
      break;
    }
    case "knit-piping":
      for (const side of sides) grid(inset.length - 1, 3, (i, u) => {
        const t = inset[i]!;
        return surface(t, side * (facing(t) + 0.017 + 0.019 * u), lift * 2.6);
      }, side < 0);
      break;
    case "knit-inset":
      grid(inset.length - 1, 20, (i, u) => {
        const t = inset[i]!;
        return surface(t, (u * 2 - 1) * (facing(t) + 0.02), lift);
      }, false, (i, u) => [u, i / (inset.length - 1) * 0.9]);
      // 단독으로 입은 가디건은 안감의 둥근 목둘레를 같은 앞판에 감아 뜬다.
      grid(5, 24, (i, u) => {
        const v = i / 5;
        const angle = (u * 2 - 1) * 0.88;
        const t = 0.872 + 0.032 * v + 0.101 * angle ** 2;
        return surface(t, angle, lift * (1.38 + Math.sin(Math.PI * v) * 0.99));
      }, false, (i, u) => [u, 0.91 + i / 5 * 0.09]);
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
    case "knit-hem": {
      band(0, 0.072, 0.7);
      // 단독 스웨터의 배색선은 소매부터 목 옆까지 이어진다. 시보리와 같은 소매 재질로 함께 그린다.
      const { shoulderSpan: shoulder, bodyTopY } = shape;
      if (!shoulder || bodyTopY === undefined) break;
      const collar = shape.profile.find(p => p.y > bodyTopY && p.radius <= shoulder * 0.42);
      if (!collar) break;
      const start = 0.64;
      const end = (collar.y - bottom) / height;
      const course = rows(start, end, 14);
      for (const side of sides) {
        grid(course.length - 1, 24, (i, u) => {
          const t = course[i]!;
          const span = 0.04 + 0.94 * ((t - start) / (end - start)) ** 0.72;
          const angle = side * (Math.PI / 2 + (2 * u - 1) * span);
          return surface(t, angle, lift * (0.85 + 0.22 * Math.sin(Math.PI * u)));
        }, side < 0, (i, u) => [(course[i]! - start) / (end - start), u]);
      }
      break;
    }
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
        const [x, y, z] = surface(t, a, lift + width * (0.024 + 0.255 * back ** 1.8) * roll);
        return [x, y + height * 0.055 * v * back, z];
      });
      break;
    case "rib-lines":
      // 배색선은 양쪽 소매 아래로 통과한다. 중심에서는 각지지 않게 이어 준다.
      for (const [base, size] of [[0.585, 0.008], [0.603, 0.019]] as const) {
        grid(3, 64, (i, u) => surface(base + 0.014 * Math.sin(turn * u) ** 2 + size * i / 3, turn * u, lift));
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
