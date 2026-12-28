import { buildAvatarForgeHairParts, type AvatarForgeHairParams, type AvatarForgeHairPart, type AvatarForgeState } from "./studio-vrm-avatar-forge";

export const UNIT_CAP_RADIUS = [0.56, 0.46, 0.54] as const;

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

/** 옆 갈래가 따로 없는 묶음 머리는 앞머리에서 관자놀이와 볼의 잔머리를 뽑는다.
 *  부위별 폭과 길이를 맞추기 전에 전개해야 저장한 색과 모양이 생성 파일에도 적용된다. */
export function tiedHairWisps(
  bang: AvatarForgeHairPart,
  hair: Pick<AvatarForgeHairParams, "length" | "strandWidth">,
): AvatarForgeHairPart[] {
  const width = hair.strandWidth;
  const temple = 0.26 * Math.min(1.1, hair.length);
  const cheek = clamp(0.32 * hair.length, 0.22, 0.44) * 0.85;
  const both = (shape: (side: "left" | "right", sign: number) => AvatarForgeHairPart) =>
    [shape("left", -1), shape("right", 1)];
  return [
    ...both((side, sign) => ({
      ...bang, id: "temple-wisp-" + side, role: "side", primitive: "tapered-capsule",
      position: [sign * 0.41, -0.06, 0.18], rotation: [0.03, 0, -sign * 0.05],
      scale: [0.105 * width, temple, 0.075 * width], taper: 0.68, curl: Math.max(bang.curl, 0.22),
    })),
    ...both((side, sign) => ({
      ...bang, id: "cheek-wisp-" + side, role: "side", primitive: "tapered-capsule",
      position: [sign * 0.365, -0.1, 0.225], rotation: [0.04, 0, sign * 0.09],
      scale: [0.082 * width, cheek, 0.06 * width], taper: 0.78, curl: Math.max(bang.curl, 0.26),
      wave: 0.16, waveFrequency: 2.2,
    })),
  ];
}

/** 생성용 메시와 물리 관절, 흔들림 편집기에서 같은 가닥 ID를 사용한다. */
export function buildGeneratedHairParts(state: AvatarForgeState): AvatarForgeHairPart[] {
  return buildAvatarForgeHairParts(state, (parts, hair) => {
    if (hair.bangStyle === "none" || parts.some(part => part.shortLock || part.role === "side")) return parts;
    const bang = parts.find(part => part.role === "bang");
    return bang ? [...parts, ...tiedHairWisps(bang, hair)] : parts;
  });
}

export const FLOWING_BACK_SHELL_IDS = new Set(["back", "wavy-back", "hime-back", "halfup-back"]);

/** 귀를 드러내고 한쪽으로 넘긴 픽시 커트. 슬라이더로 정한 길이에 비례해 끝선을 다듬는다. */
export function cropPixieHairPart(part: AvatarForgeHairPart, swept: boolean): AvatarForgeHairPart {
  if (part.role === "cap") return { ...part, id: "cap-pixie" };
  const [x, y, z] = part.position;
  const [width, length, depth] = part.scale;
  if (part.id === "pixie-nape" && !part.shortLock) {
    return { ...part, position: [x, 0.05 + (y - 0.05) * 0.58, z],
      scale: [width * 1.8, length * 0.66, depth], taper: 0.44 };
  }
  if (part.role === "bang" && swept) {
    const across = clamp((x + 0.35) / 0.7, 0, 1);
    // 옆머리는 관자놀이에 남겨 두고 가운데 갈래만 비스듬히 쓸어 올린다.
    const temple = part.id.includes("temple");
    const sweep = temple ? 0.09 : 0.41 + across * 0.19;
    const lift = temple ? 1.16 : 1 + across * 0.22;
    return { ...part, rotation: [part.rotation[0], part.rotation[1], sweep],
      scale: [width * 1.17, length * lift, depth], taper: Math.max(0.6, part.taper) };
  }
  if (part.role === "side" && y < 0.18) {
    return { ...part, position: [x, 0.18 + (y - 0.18) * 0.5, z], scale: [width, length * 0.55, depth] };
  }
  return part;
}

const SOFTENED_SIDE_PILLAR_IDS = new Set([
  "side-left",
  "side-right",
  "wavy-side-left",
  "wavy-side-right",
  "halfup-side-left",
  "halfup-side-right",
]);

export function refineBasePartForRender(part: AvatarForgeHairPart): AvatarForgeHairPart {
  if (part.id === "wolf-layer") {
    // 뒤통수에 달린 구 대신 윗머리 아래로 조각난 목덜미 층이 이어지게 한다.
    return { ...part, position: [0, -0.13, -0.24], scale: [part.scale[0], part.scale[1] * 1.3, part.scale[2]] };
  }
  if (part.id.startsWith("wolf-nape-")) {
    const [width, length, depth] = part.scale;
    const [x, y, z] = part.position;
    // 울프컷의 목덜미 층은 속머리와 겹치고 가운데만 조금 더 길게 남긴다.
    return { ...part, position: [x, y * 0.42, z],
      scale: [width * 2.22, length * 0.48, depth], taper: 0.28 };
  }
  // 기본 캡이 헬멧 돔처럼 부풀어 보이지 않도록 렌더 캡의 과잉 볼륨을 두상 밀착 비율(약 3.0~3.5%)로 다듬는다.
  if (part.role === "cap") {
    const tightCapAxis = (value: number, unitRadius: number) => {
      const ratio = Math.abs(value) / unitRadius;
      const tightened = ratio <= 1
        ? clamp(0.68 * ratio, 0.55, 0.68)
        : 0.68 + (ratio - 1) * 1.12;
      return unitRadius * tightened;
    };
    return {
      ...part,
      scale: [
        tightCapAxis(part.scale[0], UNIT_CAP_RADIUS[0]),
        tightCapAxis(part.scale[1], UNIT_CAP_RADIUS[1]),
        tightCapAxis(part.scale[2], UNIT_CAP_RADIUS[2]),
      ],
    };
  }
  // 딱딱한 직사각형 기둥처럼 보이던 기본 사이드락을 부드러운 S-웨이브·테이퍼 리본으로 다듬는다.
  if (SOFTENED_SIDE_PILLAR_IDS.has(part.id)) {
    return {
      ...part,
      scale: [part.scale[0] * 0.84, part.scale[1], part.scale[2] * 0.86],
      taper: Math.max(part.taper, 0.56),
      curl: Math.max(part.curl, 0.2),
      wave: Math.max(part.wave ?? 0, 0.26),
      waveFrequency: part.waveFrequency ?? 2.5,
    };
  }
  if (part.id === "hime-lock-left" || part.id === "hime-lock-right") {
    return {
      ...part,
      // 히메컷은 가슴까지 가늘어지는 긴 옆머리와 구별되도록 턱 옆에서 수평으로 자른다.
      position: [part.position[0], 0.095 + part.position[1] * 0.28, 0.22],
      scale: [part.scale[0] * 0.97, part.scale[1] * 0.75, part.scale[2] * 0.84],
    };
  }
  // 뒷머리 타원체는 가닥 사이 빈틈을 막는 내피 코어 역할로 줄이고 외곽 실루엣은 다층 드레이프 리본이 맡는다.
  if (part.role === "back" && part.primitive === "ellipsoid" && FLOWING_BACK_SHELL_IDS.has(part.id)) {
    return {
      ...part,
      scale: [part.scale[0] * 0.88, part.scale[1] * 0.88, part.scale[2] * 0.82],
    };
  }
  return part;
}

/** 뒷머리 위를 덮는 갈래는 안쪽 면과 함께 끝나고, 어깨 아래의 길이만 체형에 맞춘다. */
export function fitHairEnds(parts: readonly AvatarForgeHairPart[], torso: number): readonly AvatarForgeHairPart[] {
  const hime = parts.some(part => part.id === "hime-lock-left");
  const shell = parts.find(part => part.role === "back" && FLOWING_BACK_SHELL_IDS.has(part.id));
  const hem = shell ? 0.18 - shell.position[1] + shell.scale[1] : 0;
  if (!shell && torso === 1) return parts;
  const lower = (height: number) => height - Math.max(0, height - UNIT_CAP_RADIUS[1]) * (1 - torso);
  return parts.map((part): AvatarForgeHairPart => {
    const [x, y, z] = part.position;
    const [width, length, thickness] = part.scale;
    if (part.role === "side" || part.role === "back") {
      let end = 0.18 - y + length;
      if (part.id.startsWith("cheek-wisp-")) end = Math.min(end, hime ? 0.44 : 0.59);
      if (hime && part.id.startsWith("temple-bridge-")) end = Math.min(end, 0.47);
      if (hem && part.id.startsWith("hime-back-")) end = Math.min(end, hem * 0.96);
      if (hem && part.id.startsWith("wavy-inner-")) end = Math.min(end, hem * 0.97);
      if (hem && part.id.startsWith("side-flow-")) end = Math.min(end, (shell?.sideFlowHem ?? hem) * 0.84);
      if (hem && part.id.startsWith("back-drape-")) {
        const layer = part.id.endsWith("-center") ? 0.984 : part.id.includes("-outer-") ? 0.94 : 1.01;
        end = Math.min(end, hem * layer);
      }
      const shrink = Math.min(length * 0.85, (0.18 - y + length - lower(end)) / 2);
      if (shrink <= 0) return part;
      return { ...part, position: [x, y + shrink, z], scale: [width, length - shrink, thickness] };
    }
    if (torso === 1 || part.role !== "tail") return part;
    const shrink = Math.max(0, length - 0.21) * (1 - torso);
    return { ...part, position: [x, y + shrink, z], scale: [width, length - shrink, thickness] };
  });
}
