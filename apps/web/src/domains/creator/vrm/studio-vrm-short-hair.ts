import type { AvatarForgeHairParams, AvatarForgeHairPart } from "./studio-vrm-avatar-forge";

export const SHORT_HAIR_RECIPES = Object.freeze({
  comma: Object.freeze({ volume: 1.08, length: 0.86, strandWidth: 1.04, fringe: 0.66, curl: 0.32, wave: 0.08, ahoge: 0, tailHeight: 0.5, bangStyle: "split" }),
  crop: Object.freeze({ volume: 0.88, length: 0.62, strandWidth: 0.91, fringe: 0.33, curl: 0.05, wave: 0, ahoge: 0, tailHeight: 0.5, bangStyle: "blunt" }),
  quiff: Object.freeze({ volume: 1.12, length: 0.72, strandWidth: 1.08, fringe: 0.57, curl: 0.18, wave: 0, ahoge: 0, tailHeight: 0.5, bangStyle: "side-swept" }),
});

export type ShortHairStyle = keyof typeof SHORT_HAIR_RECIPES;

export function isShortHairStyle(style: string): style is ShortHairStyle {
  return style === "comma" || style === "crop" || style === "quiff";
}

/** 두피 위의 경도·극각(라디안). 정면이 경도 0, 정수리가 극각 0이다. */
export interface ShortHairLock {
  readonly azimuth: number;
  readonly sweep: number;
  readonly bend: number;
  readonly start: number;
  readonly end: number;
  readonly lift: number;
  readonly eyeClearance?: number;
}

interface Stroke {
  readonly name: string;
  readonly role: "bang" | "side" | "back";
  readonly path: ShortHairLock;
  readonly width: number;
  readonly taper: number;
}

function stroke(
  name: string, role: Stroke["role"], azimuth: number, sweep: number, bend: number,
  start: number, end: number, width: number, lift: number, taper = 0.53,
): Stroke {
  return { name, role, path: { azimuth, sweep, bend, start, end, lift }, width, taper };
}

// 갈라지는 지점을 한쪽으로 옮긴 뒤 안으로 휘는 굵은 쉼표와 짧은 반대편을 포갠다.
const COMMA_FRONT = [
  stroke("hook", "bang", -0.39, 0.09, 0.37, 0.32, 0.145, 0.28, 0.115, 0.32),
  stroke("hook-tip", "bang", -0.32, 0.015, 0.31, 0.45, 0.105, 0.115, 0.155, 0.46),
  stroke("arch", "bang", -0.075, 0.5, 0.28, 0.16, 0.24, 0.34, 0.112, 0.33),
  stroke("temple", "bang", 0.23, 0.95, 0.18, 0.22, 0.07, 0.245, 0.08),
  stroke("part", "bang", -0.52, -0.48, -0.18, 0.32, 0.255, 0.235, 0.092),
  stroke("part-tip", "bang", -0.62, -0.77, -0.16, 0.35, 0.125, 0.17, 0.106),
  stroke("edge", "bang", -0.75, -1, -0.1, 0.42, 0.05, 0.2, 0.056),
];

// 짧은 수평 단면의 길이를 엇갈리고 가는 갈래를 사이에 끼워 기계적인 일자 선을 끊는다.
const CROP_FRONT = [
  stroke("left-edge", "bang", -1.02, -0.9, -0.048, 0.64, 0.31, 0.2, 0.035),
  stroke("left", "bang", -0.91, -0.615, 0.04, 0.53, 0.4, 0.21, 0.055, 0.095),
  stroke("break", "bang", -0.57, -0.415, 0.03, 0.42, 0.32, 0.116, 0.074),
  stroke("middle", "bang", -0.41, -0.19, 0.08, 0.22, 0.43, 0.225, 0.045, 0.08),
  stroke("tip", "bang", -0.12, 0.055, 0.08, 0.32, 0.36, 0.115, 0.073, 0.44),
  stroke("right", "bang", 0.15, 0.26, 0.025, 0.41, 0.415, 0.234, 0.052, 0.09),
  stroke("notch", "bang", 0.53, 0.52, -0.05, 0.39, 0.35, 0.142, 0.071, 0.32),
  stroke("right-edge", "bang", 0.83, 0.805, -0.024, 0.52, 0.335, 0.216, 0.048, 0.082),
];

// 이마에서 시작해 정수리를 넘어 뒤로 향한다. 제일 높은 다발을 가르마에서 살짝 비켜 둔다.
const QUIFF_FRONT = [
  stroke("crest", "bang", -0.19, 0.62, 0.29, 1.015, -0.46, 0.29, 0.242, 0.32),
  stroke("peak", "bang", 0.135, 0.7, 0.23, 1.035, -0.34, 0.24, 0.287, 0.49),
  stroke("fold", "bang", -0.47, -0.94, 0.22, 1.06, 0.19, 0.215, 0.168),
  stroke("left", "bang", -0.76, -1.34, -0.025, 1.12, 0.43, 0.195, 0.105),
  stroke("comb", "bang", 0.44, 1.82, 0.02, 1.055, 0.38, 0.24, 0.204, 0.29),
  stroke("right", "bang", 0.755, 1.96, 0.06, 1.125, 0.52, 0.22, 0.145),
];

function outline(style: ShortHairStyle): Stroke[] {
  const comma = style === "comma";
  const crop = style === "crop";
  const locks = [stroke("nape", "back", Math.PI, Math.PI + (comma ? 0.06 : -0.035), comma ? 0.11 : -0.07,
    0.52, comma ? 2.365 : crop ? 2.072 : 2.197, 0.29, crop ? 0.046 : 0.077, crop ? 0.09 : 0.17)];
  for (const sign of [-1, 1]) {
    const side = sign < 0 ? "left" : "right";
    // 귀 앞은 구레나룻 뒤로 작은 가닥을 포개고, 귀 뒤부터 목덜미까지는 밑머리 선에 바짝 붙인다.
    locks.push(
      stroke("burn-" + side, "side", sign * 1.16, sign * 1.17, sign * 0.1, 0.69,
        comma ? 1.965 : crop ? 1.63 : 1.77, comma ? 0.182 : 0.12, comma ? 0.062 : 0.036),
      stroke("layer-" + side, "side", sign * 1.33, sign * 1.36, sign * 0.052, 0.73,
        comma ? 1.84 : crop ? 1.573 : 1.69, 0.142, crop ? 0.041 : 0.075, 0.26),
      stroke("ear-" + side, "side", sign * (crop ? 1.71 : 0.97), sign * (crop ? 1.78 : 1.89), sign * 0.1,
        0.35, comma ? 1.915 : crop ? 1.636 : 1.775, 0.248, crop ? 0.052 : 0.082, 0.27),
      stroke("behind-" + side, "back", sign * 1.83, sign * 2.19, sign * 0.14, 0.6,
        (comma ? 2.118 : crop ? 1.87 : 1.97) + sign * 0.012, 0.244, comma ? 0.079 : 0.05, 0.19),
      stroke("nape-" + side, "back", sign * 2.26, sign * 2.68, sign * 0.1, 0.42,
        (comma ? 2.284 : crop ? 2.008 : 2.14) - sign * 0.016, 0.29, crop ? 0.055 : 0.09, crop ? 0.1 : 0.16),
    );
  }
  return locks;
}

const OUTLINE = { comma: outline("comma"), crop: outline("crop"), quiff: outline("quiff") };
const FRONT = { comma: COMMA_FRONT, crop: CROP_FRONT, quiff: QUIFF_FRONT };

/** 부위 교환과 염색은 다른 헤어와 같은 역할을 쓴다. 두상 경로는 계획에만 두고 원고에는 스타일과 조절값만 남긴다. */
export function buildShortHairParts(
  style: ShortHairStyle, hair: AvatarForgeHairParams, cap: AvatarForgeHairPart, fringe: AvatarForgeHairPart[],
): AvatarForgeHairPart[] {
  const recipe = SHORT_HAIR_RECIPES[style];
  const volume = hair.volume - recipe.volume;
  const shape = 0.98 + 0.25 * volume;
  function part({ name, role, path, width, taper }: Stroke): AvatarForgeHairPart {
    const front = role === "bang";
    const crest = front && style === "quiff";
    const drop = front ? hair.fringe - recipe.fringe : hair.length - recipe.length;
    const rise = path.lift * Math.max(0.36, 1 + volume * 1.3 + (crest ? drop * 0.6 : 0));
    const end = front && !crest ? 1.71 - path.end + drop * 0.69 : path.end + drop * (crest ? -0.85 : 0.5);
    const radius = Math.sin(end);
    const tip = Math.cos(end);
    const azimuth = path.sweep;
    const halfHeight = Math.abs(Math.cos(path.start) - tip) * 0.23;
    return {
      ...cap, role, id: style + "-" + name, primitive: "tapered-capsule",
      position: [0.56 * radius * Math.sin(azimuth), 0.18 + 0.46 * tip + halfHeight, 0.015 + 0.54 * radius * Math.cos(azimuth)],
      scale: [0.56 * width * hair.strandWidth, halfHeight, 0.54 * (0.09 + width * 0.5) * hair.strandWidth],
      taper, ...(hair.wave > 0 ? { wave: hair.wave, waveFrequency: 1.6 } : {}),
      shortLock: {
        ...path, end, lift: rise,
        ...(front && !crest ? { eyeClearance: path.end - drop * 0.69 } : {}),
      },
    };
  }
  const useOwnFringe = hair.bangStyle === recipe.bangStyle && !hair.frontPart;
  return [
    { ...cap, id: "cap-" + style, scale: [0.56 * shape, 0.46 * shape, 0.54 * shape] },
    ...(useOwnFringe ? FRONT[style].map(part) : fringe),
    ...OUTLINE[style].map(part),
  ];
}
