import type { AvatarForgeBangStyle, AvatarForgeHairPart, AvatarForgeHairStyle } from "./studio-vrm-avatar-forge";
import { sanitizeHairMotion, type AvatarForgeHairMotion } from "./studio-vrm-hair-motion";
import type { AvatarForgeHairAccentMode } from "./studio-vrm-avatar-forge-hair-color";
import { gatherLowBun } from "./studio-vrm-low-bun";
import { taperedPixieNape } from "./studio-vrm-pixie-nape";
import type { ShortHairLock } from "./studio-vrm-short-hair";

/** 조합한 가닥에 같은 커트가 적용되도록 편집기와 내보내기가 함께 읽는 형상 정보. */
export type AvatarForgeHairCut = {
  shortLock?: ShortHairLock;
  sectionCut?: "airy-fringe" | "swept-fringe" | "tucked-bob" | "low-bun" | "tapered-nape";
};

export const FRONT_HAIR_PART_OPTIONS = Object.freeze([
  { id: "front-full-bang", labelKo: "풀뱅" },
  { id: "front-see-through", labelKo: "시스루 뱅" },
  { id: "front-center-part", labelKo: "가운데 가르마" },
  { id: "front-side-swept", labelKo: "사이드 스웹" },
  { id: "front-curtain", labelKo: "커튼 뱅" },
  { id: "front-m-bang", labelKo: "M자 뱅" },
  { id: "front-slick-back", labelKo: "올백" },
  { id: "front-asym-bang", labelKo: "비대칭 뱅" },
] as const);

export const SIDE_HAIR_PART_OPTIONS = Object.freeze([
  { id: "side-hime", labelKo: "히메컷" },
  { id: "side-layered", labelKo: "레이어드" },
  { id: "side-tucked", labelKo: "귀 뒤 넘김" },
  { id: "side-short-burn", labelKo: "짧은 구레나룻" },
  { id: "side-wave", labelKo: "웨이브 사이드" },
  { id: "side-none", labelKo: "옆머리 없음" },
] as const);

export const BACK_HAIR_PART_OPTIONS = Object.freeze([
  { id: "back-short", labelKo: "숏컷" },
  { id: "back-bob", labelKo: "단발 보브" },
  { id: "back-wolf", labelKo: "울프컷" },
  { id: "back-long-straight", labelKo: "롱 스트레이트" },
  { id: "back-long-wave", labelKo: "웨이브 롱" },
  { id: "back-high-ponytail", labelKo: "하이 포니테일" },
  { id: "back-twintail", labelKo: "트윈테일" },
  { id: "back-low-bun", labelKo: "로우 번" },
] as const);

type FrontHairPart = typeof FRONT_HAIR_PART_OPTIONS[number]["id"];
type SideHairPart = typeof SIDE_HAIR_PART_OPTIONS[number]["id"];
type BackHairPart = typeof BACK_HAIR_PART_OPTIONS[number]["id"];
export type AvatarForgeHairParams = AvatarForgeHairMotion & {
  style: AvatarForgeHairStyle;
  frontPart?: FrontHairPart;
  sidePart?: SideHairPart;
  backPart?: BackHairPart;
  frontTint?: string;
  sideTint?: string;
  backTint?: string;
  replaceOriginal: boolean;
  volume: number;
  length: number;
  strandWidth: number;
  fringe: number;
  curl: number;
  shine: number;
  baseColor: string;
  /** 기존 문서에 셀 음영 색상이 없으면 기본색으로 계산한다. */
  shadowColor?: string;
  tipColor: string;
  /** v2: 앞머리 형태. "full"이 v1과 동일한 3가닥 뱅. */
  bangStyle: AvatarForgeBangStyle;
  /** v2: 웨이브 진폭(0=직모). 0일 때 파츠에 wave 키가 생기지 않는다. */
  wave: number;
  /** v2: 삐침머리 길이(0=없음). */
  ahoge: number;
  /** v2: 묶음(포니/트윈/번/하프업) 높이. 0.5가 v1 위치. */
  tailHeight: number;
  /** 하이라이트 방식(브릿지·이너 컬러). 생략 = 없음. 색 확장 필드는 전부 기본값이면 키가 없다. */
  accentMode?: Exclude<AvatarForgeHairAccentMode, "none">;
  /** 하이라이트 색. 방식을 꺼도 남겨 다시 켤 때 쓴다. */
  accentColor?: string;
  /** 끝 색이 시작되는 길이 비율(0 뿌리 ~ 1 끝). 생략 = 0.5(예전 선형 그라데이션). */
  gradientPosition?: number;
  /** 기본색→끝 색 경계 폭(0 또렷한 투톤 ~ 1 예전 선형). 생략 = 1. */
  gradientSoftness?: number;
};

export type HairSection = "front" | "side" | "back";

export const HAIR_SECTIONS = [
  { id: "front", name: "앞머리", options: FRONT_HAIR_PART_OPTIONS },
  { id: "side", name: "옆머리", options: SIDE_HAIR_PART_OPTIONS },
  { id: "back", name: "뒷머리", options: BACK_HAIR_PART_OPTIONS },
] as const;

export function sanitizeHairSections(raw: Record<string, unknown>): Partial<AvatarForgeHairParams> {
  const sections: Partial<AvatarForgeHairParams> = sanitizeHairMotion(raw);
  for (const section of HAIR_SECTIONS) {
    const partKey = `${section.id}Part` as const;
    const value = raw[partKey];
    if (section.options.some((option) => option.id === value)) Object.assign(sections, { [partKey]: value });
    const tintKey = `${section.id}Tint` as const;
    const tint = raw[tintKey];
    if (typeof tint === "string" && /^#[0-9a-f]{6}$/i.test(tint)) sections[tintKey] = tint.toLowerCase();
  }
  return sections;
}

/** 전체 실루엣·앞머리 카드를 바꾸면 그 카드에 해당하는 부분만 기본 모양으로 돌린다. */
export function mergeAvatarForgeHair(current: AvatarForgeHairParams, patch: Partial<AvatarForgeHairParams>): AvatarForgeHairParams {
  const next = { ...current };
  if (patch.style !== undefined) {
    for (const { id } of HAIR_SECTIONS) {
      delete next[`${id}Part`];
      delete next[`${id}Tint`];
    }
  } else if (patch.bangStyle !== undefined) {
    delete next.frontPart;
  }
  return { ...next, ...patch };
}

const FRONT_CUT: Record<FrontHairPart, AvatarForgeBangStyle> = {
  "front-full-bang": "blunt", "front-see-through": "full", "front-center-part": "split",
  "front-side-swept": "side-swept", "front-curtain": "curtain", "front-m-bang": "split",
  "front-slick-back": "none", "front-asym-bang": "side-swept",
};
const SIDE_CUT: Record<SideHairPart, AvatarForgeHairStyle> = {
  "side-hime": "hime", "side-layered": "half-up", "side-tucked": "short",
  "side-short-burn": "pixie", "side-wave": "wavy", "side-none": "none",
};
const BACK_CUT: Record<BackHairPart, AvatarForgeHairStyle> = {
  "back-short": "pixie", "back-bob": "bob", "back-wolf": "wolf", "back-long-straight": "long",
  "back-long-wave": "wavy", "back-high-ponytail": "ponytail", "back-twintail": "twintail", "back-low-bun": "bun",
};

function sectionOf(role: AvatarForgeHairPart["role"]): HairSection | undefined {
  if (role === "bang") return "front";
  if (role === "side") return "side";
  if (role === "back" || role === "tail" || role === "braid" || role === "bun") return "back";
  return undefined;
}

type BuildHair = (hair: AvatarForgeHairParams) => AvatarForgeHairPart[];

/** 선택된 부위만 다시 만든다. 렌더용 보조 가닥과 내보내기용 파츠가 같은 영역 규칙을 따른다. */
export function composeHairSections(hair: AvatarForgeHairParams, build: BuildHair): AvatarForgeHairPart[] {
  const base = build(hair);
  if (!HAIR_SECTIONS.some(({ id }) => hair[`${id}Part`] || hair[`${id}Tint`])) return base;
  const result = base.filter((part) => !sectionOf(part.role));
  for (const { id } of HAIR_SECTIONS) {
    let source = base;
    if (id === "front" && hair.frontPart) {
      source = build({ ...hair, bangStyle: FRONT_CUT[hair.frontPart] });
    } else if (id === "side" && hair.sidePart) {
      const style = SIDE_CUT[hair.sidePart];
      source = style === "none" ? [] : build({ ...hair, style });
    } else if (id === "back" && hair.backPart) {
      const tailHeight = hair.backPart === "back-high-ponytail" ? Math.min(1, hair.tailHeight + 0.3) : hair.tailHeight;
      source = build({ ...hair, style: BACK_CUT[hair.backPart], tailHeight });
    }
    for (const part of source) {
      if (sectionOf(part.role) !== id) continue;
      const tint = hair[`${id}Tint`];
      const shaped = shapeSectionPart(hair, part);
      const colored = tint ? { ...shaped, baseColor: tint } : shaped;
      if (part.id === "pixie-nape" && hair.style === "pixie" && hair.backPart === "back-short") {
        result.push(...taperedPixieNape(colored, hair));
      } else result.push(colored);
    }
  }
  return hair.backPart === "back-low-bun" ? gatherLowBun(result, hair) : result;
}

// 뿌리는 정수리의 가르마 쪽에 모으고, 이마 쪽에서는 굵은 갈래 사이로 잔가닥 몇 올만 내린다.
// 폭은 두상 가로 반경, 끝 높이는 눈에서 두상 세로 반경을 기준으로 한다.
type FringeArc = readonly [root: number, end: number, bend: number, width: number, height: number, lift: number];
const AIRY_FRINGE: Readonly<Record<string, FringeArc>> = {
  "bang-center": [-0.186, -0.159, 0.172, 0.119, 0.154, 0.048],
  "bang-left": [-0.378, -0.383, -0.115, 0.166, 0.193, 0.055],
  "bang-right": [0.15, 0.452, 0.115, 0.162, 0.142, 0.05],
  "bang-full-fill-left": [-0.284, -0.21, -0.1, 0.073, 0.241, 0.041],
  "bang-full-fill-right": [-0.136, 0.229, -0.022, 0.159, 0.093, 0.048],
  "bang-full-temple-left": [-0.55, -0.806, -0.083, 0.241, -0.03, 0.025],
  "bang-full-temple-right": [0.33, 0.784, 0.136, 0.238, -0.079, 0.028],
  "bang-feather-inner-left": [-0.255, -0.194, 0.11, 0.048, 0.108, 0.021],
  "bang-feather-inner-right": [0.02, 0.378, -0.05, 0.058, 0.158, 0.071],
  "bang-feather-outer-left": [-0.428, -0.53, -0.118, 0.078, 0.046, 0.039],
  "bang-feather-outer-right": [0.224, 0.586, 0.142, 0.073, 0.064, 0.05],
};

function airyFringe(hair: AvatarForgeHairParams, part: AvatarForgeHairPart): AvatarForgeHairPart {
  const arc = AIRY_FRINGE[part.id];
  if (!arc) return part;
  const [azimuth, sweep, bend, width, height, lift] = arc;
  const eyeClearance = height + (0.62 - hair.fringe) * 0.54;
  const start = 0.54 + 0.28 * Math.abs(azimuth);
  const end = 1.72 - eyeClearance;
  return {
    ...part, sectionCut: "airy-fringe",
    scale: [0.56 * width * hair.strandWidth, part.scale[1], (0.021 + 0.16 * width) * hair.strandWidth],
    taper: width > 0.12 ? 0.22 : 0.61,
    shortLock: { azimuth, sweep, bend, start, end, eyeClearance, lift },
  };
}

// 가르마에서 시작해 이마를 대각선으로 쓸어 내린다. 주 갈래의 안쪽에 얇은 가닥을 한 겹 더 놓는다.
// 높이는 눈과의 간격이다. 관자놀이로 향하는 갈래만 눈꼬리 아래까지 떨어진다.
const SWEPT_FRINGE: Readonly<Record<string, FringeArc>> = {
  "bang-sweep-main": [-0.31, 0.424, -0.286, 0.205, 0.189, 0.063],
  "bang-sweep-short": [-0.417, -0.757, 0.098, 0.227, 0.073, 0.047],
  "bang-sweep-tail": [0.086, 0.922, -0.017, 0.217, 0.004, 0.048],
  "bang-sweep-fill-center": [-0.158, 0.627, -0.111, 0.225, 0.151, 0.045],
  "bang-sweep-temple-left": [-0.622, -0.936, -0.027, 0.175, -0.101, 0.056],
  "bang-sweep-temple-right": [0.31, 1.055, 0.08, 0.211, -0.113, 0.032],
  "bang-feather-inner-left": [-0.385, -0.05, -0.19, 0.08, 0.114, 0.039],
  "bang-feather-inner-right": [-0.227, 0.279, -0.211, 0.077, 0.122, 0.08],
  "bang-feather-outer-left": [-0.352, -0.479, 0.089, 0.058, 0.111, 0.029],
  "bang-feather-outer-right": [-0.02, 0.781, -0.092, 0.062, -0.037, 0.069],
};

function sweptFringe(hair: AvatarForgeHairParams, part: AvatarForgeHairPart): AvatarForgeHairPart {
  const arc = SWEPT_FRINGE[part.id];
  if (!arc) return part;
  const [root, end, bend, width, height, lift] = arc;
  const asym = hair.frontPart === "front-asym-bang";
  const azimuth = root - (asym ? 0.18 : 0);
  const sweep = end + (asym ? 0.1 : 0);
  const eyeClearance = height + (0.78 - hair.fringe) * 0.56 + (asym ? 0.06 - 0.195 * end : 0);
  return {
    ...part, sectionCut: "swept-fringe",
    scale: [0.56 * width * hair.strandWidth, part.scale[1], (0.018 + 0.145 * width) * hair.strandWidth],
    taper: width > 0.1 ? 0.38 : 0.73,
    shortLock: { azimuth, sweep, bend, start: 0.482 + Math.abs(azimuth) * 0.372, end: 1.72 - eyeClearance, eyeClearance, lift },
  };
}

function shapeSectionPart(hair: AvatarForgeHairParams, part: AvatarForgeHairPart): AvatarForgeHairPart {
  const [x, y, z] = part.position;
  const [width, length, thickness] = part.scale;
  if (part.role === "side" && hair.sidePart === "side-tucked") {
    // 단발은 두꺼운 옆머리만 귀 뒤로 넘긴다. 관자에서 턱으로 내려오는 두 갈래는 귀 앞에서 길이를 엇갈리게 한다.
    if (hair.style === "bob") {
      const lock: AvatarForgeHairPart = { ...part, sectionCut: "tucked-bob" };
      if (part.id.startsWith("temple-bridge-")) {
        return { ...lock, position: [x, y + 0.025, z + 0.032], scale: [width * 1.22, length * 1.06, thickness], taper: 0.26 };
      }
      if (part.id.startsWith("cheek-wisp-")) {
        return { ...lock, position: [x, y + 0.07, z + 0.06], scale: [width * 0.88, length * 0.69, thickness], taper: 0.51 };
      }
      return { ...lock, position: [x, y + 0.02, z - 0.114], scale: [width * 1.23, length * 0.91, thickness * 0.78], taper: 0.16 };
    }
    return { ...part, position: [x * 1.03, y + 0.04, z - 0.24], rotation: [-0.38, part.rotation[1], part.rotation[2]],
      scale: [width * 0.82, length * 0.85, thickness] };
  }
  if (part.role !== "bang") return part;
  if (hair.frontPart === "front-see-through") return airyFringe(hair, part);
  if (hair.frontPart === "front-m-bang") {
    const inner = Math.abs(x) < 0.14;
    return { ...part, position: [x * 0.88, y, z], scale: [width, length * (inner ? 1.28 : 0.84), thickness],
      rotation: [part.rotation[0], part.rotation[1], inner ? -part.rotation[2] : part.rotation[2]] };
  }
  if (hair.frontPart === "front-side-swept" || hair.frontPart === "front-asym-bang") return sweptFringe(hair, part);
  return part;
}
