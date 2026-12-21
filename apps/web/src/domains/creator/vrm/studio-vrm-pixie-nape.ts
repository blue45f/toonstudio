import type { AvatarForgeHairParams, AvatarForgeHairPart } from "./studio-vrm-avatar-forge";

// 귀 뒤에서 목덜미까지 내려오는 순서. 각도는 정면을 경도 0으로, 정수리를 극각 0으로 둔다.
type NapeStroke = readonly [
  name: string, root: number, tip: number, end: number, width: number, lift: number, bend: number,
];
const TAPER: readonly NapeStroke[] = [
  ["ear", 1.976, 2.033, 1.937, 0.141, 0.015, -0.114],
  ["ridge", 1.966, 2.184, 2.147, 0.219, 0.021, 0],
  ["outer", 2.169, 2.395, 2.214, 0.258, 0.019, 0.005],
  ["fold", 2.402, 2.604, 2.258, 0.245, 0.027, 0.021],
  ["inner", 2.668, 2.861, 2.275, 0.258, 0.016, 0.034],
];

/** 두상이 세로로 길수록 귀 아래 뒤통수가 빠르게 좁아진다. 뿌리는 고정하고 끝만 목 쪽으로 모은다. */
export function tuckPixieNape(y: number, radiusX: number, radiusY: number): number {
  const depth = Math.min(0.48, Math.max(0.13, 0.09 + 1.26 * (radiusY / radiusX - 1)));
  return 1 - depth * Math.min(1, Math.max(0, (-y - 0.37) / 0.35)) ** 2;
}

/** 가르마 숏컷의 목덜미. 기존 가운데 다발은 유지하고 양옆에 귀 뒤로 기울어진 짧은 갈래를 포갠다. */
export function taperedPixieNape(base: AvatarForgeHairPart, hair: AvatarForgeHairParams): AvatarForgeHairPart[] {
  const drop = Math.max(-0.075, Math.min(0.095, (hair.length - 0.58) * 0.28));
  const widthScale = Math.min(1.16, Math.max(0.9, 1 + (hair.strandWidth - 0.72) * 0.44));
  function lock(id: string, root: number, tip: number, angle: number, width: number, lift: number, bend: number): AvatarForgeHairPart {
    const start = 0.98;
    const end = angle + drop;
    const height = Math.cos(end);
    const radius = Math.sin(end);
    const halfHeight = (Math.cos(start) - height) * 0.23;
    return {
      ...base, id, sectionCut: "tapered-nape",
      position: [0.56 * radius * Math.sin(tip), 0.18 + 0.46 * height + halfHeight, 0.015 + 0.54 * radius * Math.cos(tip)],
      scale: [0.56 * width * widthScale, halfHeight, 0.064 * widthScale],
      taper: 0.24,
      shortLock: { azimuth: root, sweep: tip, start, end, lift, bend },
    };
  }
  const result = [lock(base.id, Math.PI - 0.14, Math.PI - 0.04, 2.315, 0.25, 0.024, 0.033)];
  for (const sign of [-1, 1]) {
    const suffix = sign < 0 ? "-left" : "-right";
    for (const [name, root, tip, angle, width, lift, bend] of TAPER) {
      result.push(lock(base.id + "-" + name + suffix, sign * root, sign * tip, angle + sign * 0.013, width, lift, sign * bend));
    }
  }
  return result;
}
