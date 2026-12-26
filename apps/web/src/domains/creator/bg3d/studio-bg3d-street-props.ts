import type { StudioAsset3dWebtoonPropEntry } from "../scene-3d/studio-asset3d-character-lab-diorama-catalog";
import { makeReaBg3dPrim, type Bg3dPrimitiveItem, type Bg3dPrimitiveShape, type Vec3 } from "./studio-bg3d-rea-primitives";

const iron = "#324158";
const brass = "#edb965";
const cream = "#fff1d2";
const blue = "#287eaf";
const red = "#de4c40";
const wood = "#855239";
const face: Vec3 = [Math.PI / 2, 0, 0];

/** 같은 이름의 부품은 위치와 외형만 바꾸고, 추가 부품도 기존 소품 그룹에 붙인다. */
function draft(
  prop: StudioAsset3dWebtoonPropEntry,
  parts: readonly Bg3dPrimitiveItem[],
  [x, z]: readonly [number, number],
  base: string,
) {
  const map = new Map(parts.map(item => [item.id, item]));
  const tags = ["varco3d-prop-detail", prop.category, prop.id];
  const owner = { id: "varco3d-prop:" + prop.id, name: prop.labelKo };
  function piece(
    suffix: string, at: Vec3, [w, h, d]: Vec3, color: string,
    shape: Bg3dPrimitiveShape = "box", rotation: Vec3 = [0, 0, 0],
  ) {
    const id = suffix ? base + "-" + suffix : base;
    const original = map.get(id);
    // 원기둥·원뿔은 지름, 고리는 외경과 두께, 반구는 밑면부터의 높이를 받는다.
    const diameter = shape === "cylinder" ? 0.6 : shape === "cone" ? 0.8 : 1;
    const scale: Vec3 = shape === "torus"
      ? [w / 1.1, h / 1.1, d / 0.3]
      : [w / diameter, shape === "hemisphere" ? 2 * h : h, d / diameter];
    const item = makeReaBg3dPrim(id, shape, [at[0] + x, at[1], at[2] + z], scale, color,
      original?.roughness ?? 0.5, original?.metalness ?? 0.12, original?.tags ?? tags,
      original?.componentRef ?? owner, rotation);
    map.set(id, original ? { ...item, visible: original.visible, locked: original.locked } : item);
  }
  function pole(id: string, from: Vec3, to: Vec3, diameter: number, color: string) {
    const dx = to[0] - from[0], dy = to[1] - from[1], dz = to[2] - from[2];
    const turn: Vec3 = [Math.atan2(dz, dy), 0, -Math.atan2(dx, Math.hypot(dy, dz))];
    piece(id, [from[0] + dx / 2, from[1] + dy / 2, from[2] + dz / 2],
      [diameter, Math.hypot(dx, dy, dz), diameter], color, "cylinder", turn);
  }
  return { map, piece, pole };
}

type StreetDrawing = ReturnType<typeof draft>;

function streetLight({ piece, pole }: StreetDrawing) {
  const post = -0.15;
  const lamp = 0.106;
  piece("", [post, 2.25, 0], [0.084, 3.38, 0.084], iron, "cylinder");
  piece("cast-foot", [post, 0.042, 0], [0.294, 0.084, 0.294], iron, "cylinder");
  piece("pedestal", [post, 0.272, 0], [0.228, 0.376, 0.228], "#2c3948", "cylinder");
  piece("cast-neck", [post, 0.449, 0], [0.232, 0.136, 0.232], iron, "hemisphere");
  for (const [i, y] of [0.123, 0.433, 0.591, 3.12, 3.833].entries()) {
    const size = i < 2 ? 0.244 : 0.116;
    piece("brass-collar-" + i, [post, y, 0], [size, 0.048, size], brass, "cylinder");
  }
  // 아치 양 끝을 기둥과 갓의 중심축에 맞춰 붙인다.
  const bend = (i: number): Vec3 => {
    const angle = i * Math.PI / 7;
    return [-0.022 - 0.128 * Math.cos(angle), 3.94 + 0.226 * Math.sin(angle), 0];
  };
  for (let i = 0; i < 7; i++) pole(i ? "arch-link-" + i : "arch-arm", bend(i), bend(i + 1), 0.058, iron);
  pole("arch-tie", [post, 3.938, 0], [lamp, 3.938, 0], 0.036, brass);
  piece("lantern-link", [lamp, 3.903, 0], [0.076, 0.101, 0.076], brass, "cylinder");
  piece("lantern-cap", [lamp, 3.756, 0], [0.361, 0.122, 0.361], iron, "hemisphere");
  piece("lantern-brim", [lamp, 3.737, 0], [0.378, 0.038, 0.378], brass, "cylinder");
  piece("lantern-globe", [lamp, 3.569, 0], [0.302, 0.33, 0.302], "#ffeba4", "sphere");
  piece("lantern-base", [lamp, 3.408, 0], [0.128, 0.054, 0.128], iron, "cylinder");
  piece("finial", [lamp, 3.359, 0], [0.073, 0.083, 0.073], brass, "sphere");
  for (const s of [-1, 1]) {
    const joint: Vec3 = [lamp + 0.152 * s, 3.541, 0];
    pole("cage-" + s, [lamp + 0.125 * s, 3.722, 0], joint, 0.024, iron);
    pole("cage-tip-" + s, joint, [lamp + 0.051 * s, 3.417, 0], 0.024, iron);
  }
  pole("banner-arm", [post, 3.026, 0.027], [0.209, 3.026, 0.027], 0.039, brass);
  for (const x of [-0.052, 0.147]) pole("banner-loop-" + x, [x, 2.957, 0.027], [x, 3.031, 0.027], 0.023, iron);
  piece("banner", [0.047, 2.67, 0.027], [0.256, 0.586, 0.032], "#1b817f");
  piece("banner-moon", [0.047, 2.778, 0.058], [0.137, 0.03, 0.137], cream, "cylinder", face);
  for (const y of [2.449, 2.509]) piece("banner-edge-" + y, [0.047, y, 0.058], [0.196, 0.032, 0.03], brass);
}

/** 수관은 큰 덩어리를 겹쳐 반대편에서도 가지가 드러나게 하고 끝가지는 작은 꽃무리 속까지 뻗는다. */
function tree({ piece, pole }: StreetDrawing, spring: boolean) {
  const bark = spring ? "#795046" : "#77573e";
  const shade = spring ? "#d47398" : "#cb7e26";
  const mid = spring ? "#f19db8" : "#edaf2f";
  const sun = spring ? "#ffd3db" : "#ffdb54";
  const glint = spring ? "#fff0e5" : "#fff095";
  const [core, left, right, top, pad] = spring
    ? ["crown-main", "crown-left", "crown-right", "crown-top", "petal-ring"] as const
    : ["canopy-core", "canopy-side-l", "canopy-side-r", "canopy-upper", "leaf-carpet"] as const;
  piece(pad, [-0.086, 0.054, 0], [0.928, 0.108, 0.78], spring ? "#aa936e" : "#aa7644", "sphere");
  piece("", [-0.086, 0.735, 0], [0.304, 1.35, 0.288], bark, "cylinder");
  for (const [i, angle] of [0.23, 2.14, 4.18].entries()) {
    pole("root-" + i, [-0.086, 0.342, 0], [Math.cos(angle) * 0.527 - 0.086, 0.074, 0.484 * Math.sin(angle)], 0.145, bark);
  }
  pole("bark-furrow", [-0.143, 0.215, 0.127], [-0.128, 1.282, 0.133], 0.048, "#53392f");
  pole("bark-light", [0.027, 0.395, 0.094], [0.01, 1.13, 0.11], 0.041, "#a77455");
  const fork: Vec3 = spring ? [0.067, 1.86, 0] : [0.002, 2.136, -0.067];
  pole("trunk-bend", [-0.086, 1.265, 0], fork, 0.268, bark);
  pole("leader", fork, [0.052, spring ? 3.215 : 3.702, 0], 0.188, bark);
  // 은행나무의 윗가지는 위로, 벚나무의 가지는 옆으로 펼친다.
  const reach = spring ? 1 : 0.812;
  const rise = spring ? 0 : 0.204;
  const branches: readonly (readonly [Vec3, Vec3])[] = [
    [[-0.687, 2.085, 0.212], [-1.199, 2.739, 0.357]],
    [[0.717, 2.214, -0.016], [1.24, 2.697, -0.25]],
    [[0.243, 2.205, 0.655], [0.48, 2.839, 1.043]],
    [[-0.168, 2.177, -0.716], [-0.536, 2.859, -1.128]],
  ];
  const tip = ([x, y, z]: Vec3): Vec3 => [x * reach, y + rise, z * reach];
  branches.forEach(([elbow, end], i) => {
    pole("branch-" + i, i === 0 ? [-0.08, 1.309, 0] : fork, tip(elbow), 0.161, bark);
    pole("twig-" + i, tip(elbow), tip(end), 0.104, bark);
  });

  // 한쪽 어깨를 낮추고 앞뒤뿐 아니라 위아래로도 다른 크기의 꽃·잎 덩어리를 겹친다.
  const lobes: readonly (readonly [string, Vec3, Vec3, string])[] = [
    [core, [-0.082, 3.224, 0], [1.919, 1.313, 1.81], mid],
    [left, [-1.126, 2.88, 0.318], [1.448, 0.927, 1.375], shade],
    [right, [1.068, 2.825, -0.263], [1.522, 0.895, 1.28], shade],
    ["crown-near", [0.487, 2.889, 1.052], [1.48, 0.881, 1.24], mid],
    ["crown-far", [-0.566, 2.984, -1.034], [1.504, 0.904, 1.285], mid],
    ["east-shoot", [1.159, 3.262, 0.496], [1.245, 0.856, 1.273], mid],
    ["west-shoot", [-1.078, 3.231, -0.531], [1.369, 0.897, 1.248], mid],
    ["low-blossom", [-0.642, 2.824, 1.022], [1.262, 0.823, 1.026], shade],
    ["near-blossom", [-0.399, 3.403, 0.881], [1.472, 1.069, 1.378], sun],
    ["high-blossom", [0.549, 3.603, -0.668], [1.632, 1.078, 1.337], sun],
    ["west-blossom", [-0.741, 3.64, -0.222], [1.424, 0.941, 1.419], sun],
    ["east-blossom", [0.62, 3.521, 0.61], [1.405, 0.916, 1.386], sun],
  ];
  for (const [id, [x, y, z], [w, h, d], color] of lobes) {
    const breadth = spring ? 1 : y > 3.3 ? 0.686 : 0.896;
    piece(id, [x * breadth, y + rise, z * breadth], [w * breadth, spring ? h : h * 1.28, d * breadth],
      color, "sphere", [0, 0, x * (spring ? 0.126 : 0.35)]);
  }
  piece(top, spring ? [0.129, 4.016, 0.124] : [-0.067, 4.066, 0.082],
    spring ? [1.466, 0.968, 1.354] : [1.262, 1.468, 1.186], sun, "sphere");
  const fringe: readonly Vec3[] = [
    [-1.462, 3.133, 0.749], [-0.919, 3.387, 1.224], [-0.542, 3.61, 1.445],
    [0.239, 3.067, 1.5], [0.65, 2.829, 1.564], [1.051, 3.449, 1.052],
    [1.549, 3.266, 0.714], [1.615, 2.868, 0.004], [-0.046, 4.06, 0.697],
    [0.661, 3.967, 0.287], [-0.98, 3.862, -0.566], [0.481, 3.417, -1.236],
  ];
  fringe.forEach(([x, y, z], i) => {
    const width = spring ? 1 : y > 3.3 ? 0.694 : 0.882;
    const size = i % 2 ? 0.444 : 0.353;
    piece("foliage-" + i, [x * width, y + rise, z * width], [size, spring ? 0.315 : 0.517, size],
      i % 3 === 0 ? glint : sun, "sphere", [0, 0, spring ? 0.216 : -0.61 * Math.sign(x)]);
  });
  for (const [i, x] of [-0.742, 0.281, 0.833].entries()) {
    piece("fallen-" + i, [x, 0.026, i === 1 ? 0.739 : 0.286], [0.212, 0.052, 0.127], mid, "sphere", [0, x, 0]);
  }
}

function hanok({ piece, pole }: StreetDrawing) {
  // 앞뒤 경사면과 좌우 귀솟음을 나누고 용마루와 처마에 각각 곡선을 잇는다.
  const tile = "#394961";
  piece("giwa-ridge", [0, 3.096, 0], [2.536, 0.136, 0.194], "#283349");
  for (const s of [-1, 1]) {
    const side = s < 0 ? "l" : "r";
    const slope = s < 0 ? "rear" : "front";
    piece("roof-" + slope, [0, 2.909, s * 0.328], [2.568, 0.116, 0.72], tile, "box", [s * 0.45, 0, 0]);
    piece("eave-" + slope, [0, 2.739, s * 0.634], [2.563, 0.112, 0.112], "#283349");
    pole("ridge-tip-" + side, [1.218 * s, 3.091, 0], [1.653 * s, 3.143, 0], 0.102, iron);
    for (const edge of [-1, 1]) {
      const tag = slope + (edge < 0 ? "-l" : "-r");
      piece("roof-tip-" + tag, [edge * 1.468, 2.942, s * 0.328],
        [0.428, 0.114, 0.716], tile, "box", [s * 0.45, 0, edge * 0.16]);
      pole("eave-tip-" + tag, [edge * 1.228, 2.737, s * 0.634],
        [edge * 1.647, 2.817, s * 0.634], 0.105, "#283349");
    }
    piece("stone-foot-" + side, [s * 1.24, 0.263, 0], [0.36, 0.206, 0.36], "#b6b1a2", "cylinder");
    piece("bracket-" + side, [s * 1.24, 2.398, 0], [0.426, 0.204, 0.492], "#593831");
    piece("headband-" + side, [s * 0.56, 2.046, 0.096], [1.09, 0.116, 0.052], "#663c34");
    for (const i of [1, 2]) {
      piece("door-seam-" + side + i, [s * i * 0.366, 1.329, 0.082], [0.033, 2.295, 0.03], "#774633");
    }
    piece("knocker-ring-" + side, [s * 0.16, 1.054, 0.168], [0.186, 0.212, 0.042], brass, "torus");
  }
  for (let i = -4; i <= 4; i++) {
    const x = i * 0.297;
    pole("round-tile-" + (i + 4), [x, 3.107, 0.059], [x, 2.827, 0.641], 0.084, "#718099");
  }
  piece("courtyard-sign", [0, 2.626, 0.49], [0.784, 0.274, 0.06], "#29504e");
}

function torii({ piece, pole }: StreetDrawing) {
  const lacquer = "#d9462b";
  piece("", [0, 3.333, 0], [2.418, 0.226, 0.472], lacquer);
  piece("cap", [0, 3.502, 0], [2.391, 0.112, 0.593], iron);
  piece("plaque", [0, 3.074, 0], [0.339, 0.384, 0.184], brass);
  piece("plaque-inlay", [0, 3.074, 0.114], [0.251, 0.306, 0.044], "#253f4a");
  piece("crest", [0, 3.074, 0.151], [0.144, 0.03, 0.144], brass, "cylinder", face);
  for (const s of [-1, 1]) {
    const side = s < 0 ? "l" : "r";
    piece("cap-end-" + side, [1.378 * s, 3.534, 0], [0.42, 0.084, 0.592], iron, "box", [0, 0, 0.106 * s]);
    piece("beam-end-" + side, [1.366 * s, 3.369, 0], [0.358, 0.255, 0.47], lacquer, "box", [0, 0, 0.126 * s]);
    piece("stone-" + side, [s * 1.08, 0.062, 0], [0.524, 0.124, 0.524], "#8c9198", "cylinder");
    piece("base-" + side, [s * 1.08, 0.302, 0], [0.384, 0.356, 0.384], iron, "cylinder");
    piece("brace-" + side, [s * 1.08, 3.169, 0], [0.424, 0.132, 0.38], "#9b3526");
    piece("base-ring-" + side, [s * 1.08, 0.497, 0], [0.327, 0.052, 0.327], brass, "cylinder");
    piece("rope-knot-" + side, [s * 1.08, 2.674, 0], [0.362, 0.103, 0.362], "#ebcb8c", "cylinder");
  }
  const arc = (i: number): Vec3 => [i * 0.27, 2.402 + 0.017 * i * i, 0.145];
  for (let i = -4; i < 4; i++) pole("rope-" + (i + 4), arc(i), arc(i + 1), 0.056, "#d3a76c");
  for (const i of [-3, -1, 1, 3]) {
    const [x, y, z] = arc(i);
    for (const j of [0, 1, 2]) {
      piece("paper-" + (i + 3) + "-" + j, [x, y - 0.054 - j * 0.101, z],
        [0.092, 0.131, 0.032], cream, "box", [0, 0, j === 1 ? -0.46 : 0.46]);
    }
  }
}

function shelter({ piece, pole }: StreetDrawing) {
  const trim = "#12a694";
  // 유리 식별자는 방과 같은 유리 재질을 적용하는 변환 단계에서도 쓴다.
  for (const i of [-1, 0, 1]) {
    const suffix = i === 0 ? "" : i < 0 ? "-l" : "-r";
    piece("back-glass" + suffix, [i * 1.065, 1.243, -0.66], [1.031, 2.194, 0.04], "#aedfee");
  }
  piece("lower-sill", [0, 0.114, -0.66], [3.185, 0.068, 0.093], iron);
  for (const s of [-1, 1]) {
    piece("mullion-" + s, [s * 0.532, 1.243, -0.66], [0.058, 2.194, 0.067], iron);
    pole("roof-brace-" + s, [1.639 * s, 1.868, -0.625], [1.639 * s, 2.371, 0.164], 0.085, iron);
    piece("downlight-" + s, [s * 0.74, 2.313, 0.063], [1.201, 0.054, 0.196], "#fff8d7");
  }
  piece("roof-strip", [0, 2.424, 0.777], [3.59, 0.098, 0.044], trim);
  piece("route-lightbox", [1.127, 1.298, -0.574], [0.809, 1.395, 0.132], iron);
  piece("line-map", [1.127, 1.298, -0.492], [0.735, 1.32, 0.032], "#fef5de");
  piece("route-header", [1.127, 1.852, -0.459], [0.735, 0.21, 0.034], blue);
  piece("route-path", [0.897, 1.194, -0.461], [0.038, 0.872, 0.03], trim);
  for (let i = 0; i < 5; i++) {
    const y = 1.621 - i * 0.21;
    piece("stop-" + i, [0.897, y, -0.437], [0.105, 0.04, 0.105], i === 1 ? red : blue, "cylinder", face);
    piece("line-" + i, [1.183, y, -0.461], [i % 2 ? 0.298 : 0.396, 0.051, 0.03], i === 1 ? red : iron);
  }
  piece("totem-sign", [-1.542, 1.083, 0.583], [0.14, 2.166, 0.139], iron);
  piece("totem-foot", [-1.542, 0.081, 0.583], [0.32, 0.162, 0.287], "#6a7381");
  piece("roundel", [-1.542, 2.076, 0.673], [0.493, 0.118, 0.493], blue, "cylinder", face);
  piece("bus-icon", [-1.542, 2.081, 0.748], [0.251, 0.246, 0.032], cream);
  piece("bus-windshield", [-1.542, 2.118, 0.779], [0.201, 0.083, 0.03], blue);
  piece("bench-back", [-0.25, 0.711, -0.564], [2.043, 0.216, 0.077], "#cb905c");
  for (const i of [-1, 1]) {
    piece("bench-upright-" + i, [-0.25 + i * 0.756, 0.532, -0.516], [0.071, 0.435, 0.098], iron);
    piece("armrest-" + i, [-0.25 + i * 0.976, 0.566, -0.251], [0.052, 0.212, 0.277], iron);
  }
  piece("bench-front", [-0.25, 0.417, -0.055], [2.04, 0.068, 0.05], wood);
}

function snackShelf({ piece }: StreetDrawing) {
  const colors = ["#347a73", red, "#eca231", "#6986c9", "#ec849e"];
  piece("plinth", [0, 0.145, 0.034], [1.342, 0.29, 0.419], iron);
  for (const [index, y] of [0.32, 0.76, 1.2].entries()) {
    piece("tier-" + (index + 1), [0, y, 0.032], [1.36, 0.06, 0.414], "#dce4ee");
    piece("price-rail-" + index, [0, y, 0.257], [1.36, 0.061, 0.036], index === 1 ? red : blue);
  }
  for (const [i, color] of colors.entries()) {
    const x = (i - 2) * 0.251;
    const h = i % 2 === 0 ? 0.302 : 0.35;
    piece(i === 0 ? "boxed-goods" : "carton-" + i, [x, 0.35 + h / 2, 0.061], [0.225, h, 0.278], color);
    if (i % 2 === 0) piece("carton-label-" + i, [x, 0.493, 0.215], [0.163, 0.103, 0.03], cream);
    const bag = i === 0 ? "snacks-row-a" : i === 4 ? "snacks-row-b" : "bag-" + i;
    piece(bag, [x, 0.924, 0.074], [0.229, 0.268, 0.176], i % 2 ? "#fbac32" : red);
    piece("bag-seal-" + i, [x, 1.074, 0.074], [0.237, 0.032, 0.119], "#912f40");
    piece("bag-print-" + i, [x, 0.931, 0.177], [0.124, 0.03, 0.124], cream, "cylinder", face);
    piece(i === 0 ? "drinks-row" : "soda-" + i, [x, 1.367, 0.074], [0.183, 0.274, 0.183], color, "cylinder");
    piece("soda-cap-" + i, [x, 1.521, 0.074], [0.171, 0.034, 0.171], "#c8d8e5", "cylinder");
    if (i % 2 === 1) piece("soda-band-" + i, [x, 1.385, 0.074], [0.19, 0.072, 0.19], cream, "cylinder");
  }
  piece("header-logo", [-0.435, 1.66, 0.144], [0.149, 0.038, 0.149], "#ffd568", "cylinder", face);
  piece("header-stripe", [0.151, 1.66, 0.144], [0.863, 0.047, 0.038], cream);
}

function streetCart({ piece, pole }: StreetDrawing) {
  // 양쪽 천막을 용마루에서 만나게 하고, 바퀴 네 개와 의자 세 개는 기본 배치의 위치를 지킨다.
  for (const s of [-1, 1]) {
    const side = s < 0 ? "l" : "r";
    piece(s < 0 ? "tent-roof" : "tent-canopy", [0, 2.11, s * 0.447],
      [2.6, 0.084, 0.929], s < 0 ? "#c84822" : "#f47629", "box", [s * 0.28, 0, 0]);
    piece("pole-" + side, [s * 1.094, 1.526, -0.251], [0.064, 1.252, 0.064], iron);
    pole("tent-stay-" + side, [s * 1.094, 1.718, -0.251], [s * 1.094, 1.972, 0.779], 0.046, iron);
    pole("cord-" + side, [s * 0.927, 2.034, 0.666], [s * 0.927, 1.727, 0.666], 0.024, iron);
    piece("lantern-" + side, [s * 0.927, 1.581, 0.666], [0.244, 0.322, 0.244], "#ffcb63", "sphere");
    for (const [i, y] of [1.436, 1.726].entries()) {
      piece("lamp-rim-" + side + i, [s * 0.927, y, 0.666], [0.144, 0.044, 0.144], "#912b29", "cylinder");
    }
  }
  piece("tent-ridge", [0, 2.249, 0], [2.584, 0.087, 0.119], "#ad3d23");
  piece("tent-front", [0, 1.943, 0.887], [2.594, 0.122, 0.073], "#bf4625");
  for (let i = -2; i <= 2; i++) {
    piece("scallop-" + (i + 2), [i * 0.515, 1.892, 0.887], [0.504, 0.179, 0.061], i % 2 ? "#ee5d23" : "#ffad42", "sphere");
  }
  piece("pot-lip", [-0.38, 1.219, 0.18], [0.403, 0.038, 0.403], iron, "cylinder");
  piece("broth", [-0.38, 1.253, 0.18], [0.34, 0.03, 0.34], "#dfac56", "cylinder");
  for (const i of [-1, 0, 1]) {
    pole("skewer-" + i, [-0.38 + i * 0.064, 1.256, 0.18], [-0.38 + i * 0.152, 1.604, 0.16], 0.022, cream);
    piece("fish-cake-" + i, [-0.38 + i * 0.087, 1.352, 0.175], [0.082, 0.148, 0.124], "#f7c47e", "box", [0, 0, -i * 0.25]);
  }
  piece("tteok-pan", [0.341, 1.037, 0.183], [0.742, 0.114, 0.377], iron);
  piece("tteok-sauce", [0.341, 1.109, 0.183], [0.666, 0.03, 0.304], "#ed532f");
  for (const i of [-1, 0, 1]) {
    pole("rice-cake-" + i, [0.271 + i * 0.169, 1.138, 0.114], [0.383 + i * 0.169, 1.138, 0.246], 0.054, "#ffd5a3");
  }
}

const details = new Map<string, (drawing: StreetDrawing) => void>([
  ["prop_street_lamp_post", streetLight],
  ["prop_cherry_blossom_tree", drawing => tree(drawing, true)],
  ["prop_autumn_ginkgo_tree", drawing => tree(drawing, false)],
  ["prop_hanok_main_gate", hanok],
  ["prop_red_torii_gate", torii],
  ["prop_bus_stop_shelter", shelter],
  ["prop_convenience_snack_shelf", snackShelf],
  ["prop_pojangmacha_cart", streetCart],
]);

export function detailStudioStreetProp(
  prop: StudioAsset3dWebtoonPropEntry,
  parts: readonly Bg3dPrimitiveItem[],
  anchor: readonly [number, number],
  idPrefix: string,
): readonly Bg3dPrimitiveItem[] {
  const draw = details.get(prop.id);
  const base = idPrefix + "-" + prop.id;
  if (!draw || !parts.some(item => item.id === base)) return parts;
  const drawing = draft(prop, parts, anchor, base);
  draw(drawing);
  return [...drawing.map.values()];
}
