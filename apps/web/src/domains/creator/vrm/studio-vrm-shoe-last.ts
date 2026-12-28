import { maxLimbRadiusBetween, sampleLimbRadius } from "./studio-vrm-limb-profile";
import type { GarmentPart, GarmentShape, Vec3, WardrobeMetrics } from "./studio-vrm-wardrobe";

type Shoe = "sneakers" | "boots" | "longboots";
type Side = "left" | "right";
type Profile = Extract<GarmentShape, { kind: "lathe" }>["profile"];

/** 수평 단면의 앞뒤 끝을 독립적으로 잡아 뒤축은 세우고 발등만 앞코 쪽으로 눕힌다. */
function section(y: number, radius: number, back: number, front: number) {
  return { y, radius, centerZ: (back + front) / 2, depth: (front - back) / (2 * radius) };
}

function bootShaft(m: WardrobeMetrics, side: Side, coverage: number, width: number, fit: number) {
  const calf = m.limbs?.[side].lowerLeg;
  const start = 1 - coverage;
  const ease = m.ankleH * 0.065 * fit;
  const rim = calf ? maxLimbRadiusBetween(calf, start, 1) : m.lowerLeg[side].len * 0.15;
  // 롱부츠는 무릎 아래에서 끝난다. 바지 무릎과 함께 입어도 윗단이 밖으로 새지 않게 여유를 나눈다.
  const allowance = coverage > 0.5 ? m.ankleH * 0.105 * (1 + (fit - 1) * 0.18) : ease * 1.3;
  const r = Math.max(width * 0.94, rim + allowance);
  let ankle = Math.max(width * 0.8, calf ? sampleLimbRadius(calf, 1) + ease : r * 0.72);
  // 한 원뿔대로 종아리까지 덮되, 실측한 중간 단면이 좁은 발목 쪽으로 삐져나오지 않게 한다.
  for (const ring of calf?.rings ?? []) {
    if (ring.s <= start) continue;
    ankle = Math.max(ankle, r + (ring.radiusM + ease * 0.3 - r) * coverage / (ring.s - start));
  }
  return { start, coverage, r, flare: ankle / r, roughness: 0.62 };
}

/** 뒤축·발등·앞코가 한 갑피를 이룬다. 별도 색을 입히는 앞코는 갑피 앞부분만 감싸는 덧댐이다. */
export function cutStudioVrmShoe(m: WardrobeMetrics, side: Side, style: Shoe, fit: number) {
  const bone = side === "left" ? "leftFoot" : "rightFoot";
  const sneaker = style === "sneakers";
  // 몸통의 위쪽은 척추 로컬이다. 발 본의 수평면에 앞 방향을 투영해야 VRM 0과 1 모두 밑창이 평평하다.
  const [x, , z] = m.footForward[side];
  const span = Math.hypot(x, z);
  const forward: Vec3 = span > 1e-6 ? [x / span, 0, z / span] : [0, 0, 1];
  const length = Math.max(m.ankleH * 2.68, m.lowerLeg[side].len * 0.55);
  const width = length * (sneaker ? 0.244 : 0.25) * (1 + (fit - 1) * 0.45);
  const shaft = sneaker ? undefined : bootShaft(m, side, style === "boots" ? 0.4 : 0.84, width, fit);
  const ankle = shaft ? shaft.r * shaft.flare : width * 0.82;
  // 관절에서 발바닥까지의 기준 높이에 접지 고무 두께를 더한다. 품을 바꿔도 접지면은 고정한다.
  const drop = m.ankleH + length * 0.081;
  const soleH = length * (sneaker ? 0.106 : 0.093);
  const piece = (colorRegion: "body" | "sole" | "toe", profile: Profile, roughness: number): GarmentPart => ({
    bone, colorRegion, shape: { kind: "lathe", segments: 40, profile },
    align: [0, 1, 0], forward, offset: [0, -drop, 0], roughness,
  });

  // 바닥과 윗면은 안쪽까지 채우고 외곽만 둥글게 깎는다. 중심 단면도 양의 반경을 유지한다.
  const edge = (height: number, breadth: number, reach: number) => section(
    height * soleH, breadth * width, (0.235 - reach * 0.5) * length, (0.235 + reach * 0.5) * length,
  );
  const sole = piece("sole", [
    edge(0, 0.0001, 0.0001), edge(0, 0.91, 0.955), edge(0.14, 0.989, 0.993),
    edge(0.32, 1, 1), edge(0.84, 0.994, 0.997), edge(1, 0.949, 0.973), edge(1, 0.0001, 0.0001),
  ], 0.83);
  if (sneaker) sole.color = "#ffffff";

  const vamp = [
    section(soleH * 0.81, width * 0.91, -length * 0.229, length * 0.68),
    section(soleH * 1.06, width * 0.95, -length * 0.247, length * 0.706),
    section(drop * 0.37, width * 0.965, -length * 0.252, length * 0.702),
    section(drop * 0.48, width * 0.959, -length * 0.254, length * 0.68),
    section(drop * 0.57, width * 0.94, -length * 0.252, length * 0.622),
    section(drop * 0.65, width * 0.915, -length * 0.249, length * 0.525),
  ];
  const toe = piece("toe", vamp.map(({ radius, y, centerZ, depth }, index) => {
    const top = index === vamp.length - 1;
    const front = centerZ + radius * depth;
    const extra = length * (top ? -0.03 : index === 0 ? 0.004 : 0.011);
    return section(y, radius * (top ? 0.63 : index === vamp.length - 2 ? 0.775 : 0.824), centerZ, front + extra);
  }), sneaker ? 0.68 : 0.52);

  const body = piece("body", [
    ...vamp,
    section(drop * 0.79, Math.max(width * 0.89, ankle * 0.97), -length * 0.24, length * 0.39),
    section(drop * 0.95, ankle * 1.06, -ankle * 1.12, ankle * 1.46),
    section(drop * 1.07, ankle * 1.055, -ankle * 1.08, ankle * 1.19),
    section(drop * (sneaker ? 1.13 : 1.16), ankle * 1.075, -ankle * 1.09, ankle * 1.14),
    section(drop * (sneaker ? 1.16 : 1.19), ankle * 0.965, -ankle * 0.97, ankle * 0.99),
    // 발목이 보이는 스니커즈는 입구 안쪽으로 패딩을 말아 빈 원통의 절단면을 가린다.
    ...(sneaker ? [section(drop * 1.115, ankle * 0.64, -ankle * 0.665, ankle * 0.72)] : []),
  ], sneaker ? 0.73 : 0.55);
  return { sole, toe, body, shaft };
}
