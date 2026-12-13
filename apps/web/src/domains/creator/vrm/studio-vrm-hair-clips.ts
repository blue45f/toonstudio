/** 집게 뒷면의 중앙을 관자놀이에 붙이는 머리핀. 표시된 장식 재질만 인스턴스별로 채색한다. */
const CAMELLIA_HAIR_CLIP = {
  id: "petalHairClip", label: "동백 머리핀", labelEn: "Camellia hair clip", defaultColor: "#d74658",
  colorLabel: "꽃잎 색", colorLabelEn: "Petal color",
  hint: "왼쪽이나 오른쪽 옆머리에 꽂고 꽃잎 색을 바꿀 수 있어요.",
  hintEn: "Clip it on either side of the head and choose a petal color.",
  tags: ["romance", "daily"], keywords: ["동백", "꽃핀", "머리핀", "camellia", "flower hair clip"],
  assetUrl: "/assets/3d/petal_hair_clip.glb", thumbnailUrl: "/assets/3d/petal_hair_clip.webp",
  sha256: "5b9435d98d32e24e0473703432d01a24825916977b141842b9d9a681e95e6b28",
} as const;

export const PETAL_HAIR_CLIP_URL = CAMELLIA_HAIR_CLIP.assetUrl;
export const PETAL_HAIR_CLIP_PREVIEW_URL = CAMELLIA_HAIR_CLIP.thumbnailUrl;

export const STUDIO_VRM_HAIR_CLIPS = [
  CAMELLIA_HAIR_CLIP,
  {
    id: "lunarHairClip", label: "별달 머리핀", labelEn: "Moon and star hair clip", defaultColor: "#414b9b",
    colorLabel: "초승달 유약 색", colorLabelEn: "Crescent enamel color",
    hint: "초승달의 유약 색을 바꿔요. 청록색 별과 금빛 테두리는 그대로 남아요.",
    hintEn: "Change the crescent enamel color while keeping the teal star and gold trim.",
    tags: ["fantasy", "romance"], keywords: ["별달", "초승달", "별", "머리핀", "moon", "star", "celestial hair clip"],
    assetUrl: "/assets/3d/lunar_hair_clip.glb", thumbnailUrl: "/assets/3d/lunar_hair_clip.webp",
    sha256: "d6e3584168ec831dcd24e1e4ace55fe446fb6d1da4d3e072f7a9e587a52bde98",
  },
  {
    id: "ribbonHairClip", label: "교복 리본핀", labelEn: "School ribbon hair clip", defaultColor: "#a53047",
    colorLabel: "리본 천 색", colorLabelEn: "Ribbon fabric color",
    hint: "리본 천의 색을 바꿔요. 아이보리 테두리와 가운데 단추는 그대로 남아요.",
    hintEn: "Change the ribbon fabric color while keeping the ivory trim and center button.",
    tags: ["school", "romance"], keywords: ["교복", "리본핀", "매듭", "머리핀", "school ribbon", "preppy bow", "bow hair clip"],
    assetUrl: "/assets/3d/ribbon_hair_clip.glb", thumbnailUrl: "/assets/3d/ribbon_hair_clip.webp",
    sha256: "c847c106a5f9adcd3d8b936aa57c5640d51f2b0d7910d8875ffb2bfcd45a7cc6",
  },
] as const;

export const STUDIO_VRM_HAIR_CLIP_BASES = STUDIO_VRM_HAIR_CLIPS.map(({ id, label, defaultColor, hint }) => ({
  id, label, defaultColor, hint, category: "head", defaultBone: "head",
  defaultPosition: [0.065, 0.125, 0.065], defaultRotationDeg: [0, 45, 10], defaultScale: 1,
} as const));

type HairClip = (typeof STUDIO_VRM_HAIR_CLIPS)[number];
export type StudioVrmHairClipId = HairClip["id"];

const HAIR_CLIP_BY_ID = new Map<string, HairClip>(STUDIO_VRM_HAIR_CLIPS.map(clip => [clip.id, clip]));

export function getStudioVrmHairClip(id: string): HairClip | undefined {
  return HAIR_CLIP_BY_ID.get(id);
}

export function isStudioVrmHairClip(id: string): id is StudioVrmHairClipId {
  return HAIR_CLIP_BY_ID.has(id);
}
