// 캐릭터 조형 슬롯의 액세서리(머리·몸 소품) 카드 문구: 짧은 설명·장르 태그·검색어. 소품 ID 로 찾는다.

import { getStudioVrmHairClip } from "../../vrm/studio-vrm-hair-clips";
import type { PropDef } from "../../vrm/studio-vrm-props";
import type { CharacterGenreTag } from "./character-sculpt-contract";

export interface CharacterAccessoryFlavor {
  readonly hint: string;
  readonly tags: readonly CharacterGenreTag[];
  readonly keywords: readonly string[];
  readonly featured?: boolean;
}

const ACCESSORY_FLAVOR: Readonly<Record<string, CharacterAccessoryFlavor>> = {
  cap: { hint: "캐주얼·스포츠 컷의 기본 모자", tags: ["modern", "daily"], keywords: ["캡", "모자", "cap", "hat"], featured: true },
  beret: { hint: "아트·감성 컷에 비스듬히", tags: ["romance", "modern"], keywords: ["베레모", "모자", "beret"] },
  glasses: { hint: "지적 캐릭터의 기본 안경", tags: ["school", "modern"], keywords: ["안경", "glasses"], featured: true },
  sunglasses: { hint: "쿨한 현대극·액션 컷", tags: ["modern", "action"], keywords: ["선글라스", "sunglasses", "shades"] },
  crown: { hint: "왕족·판타지 컷의 왕관", tags: ["fantasy", "romance"], keywords: ["왕관", "티아라", "crown"] },
  ribbon: { hint: "소녀 캐릭터의 머리 리본", tags: ["romance", "school"], keywords: ["리본", "ribbon", "bow"], featured: true },
  surgicalCap: { hint: "수술실 장면의 수술 모자", tags: ["medical"], keywords: ["수술 모자", "surgical cap"] },
  faceMask: { hint: "의료·감염병 장면의 마스크", tags: ["medical", "daily"], keywords: ["마스크", "mask"] },
  headphones: { hint: "음악·현대 컷의 헤드폰", tags: ["modern", "daily"], keywords: ["헤드폰", "headphones"], featured: true },
  headband: { hint: "스포츠·운동 컷", tags: ["school", "action"], keywords: ["헤드밴드", "headband"] },
  flowerCrown: { hint: "요정·자연 컷의 꽃관", tags: ["fantasy", "romance"], keywords: ["꽃관", "화관", "flower crown"] },
  choker: { hint: "패션 포인트 초커", tags: ["modern", "noir"], keywords: ["초커", "choker"] },
  horns: { hint: "악마·판타지 컷의 뿔", tags: ["fantasy", "noir"], keywords: ["뿔", "악마", "horns", "demon"] },
  halo: { hint: "천사·성스러운 컷의 후광", tags: ["fantasy"], keywords: ["후광", "천사", "halo", "angel"] },
  eyepatch: { hint: "해적·다크 히어로 안대", tags: ["noir", "action"], keywords: ["안대", "eyepatch"] },
  beanie: { hint: "겨울·캐주얼 비니", tags: ["daily", "modern"], keywords: ["비니", "beanie"] },
  earmuffs: { hint: "겨울 컷의 귀마개", tags: ["daily", "romance"], keywords: ["귀마개", "earmuffs"] },
  hairpin: { hint: "작은 포인트 머리핀", tags: ["school", "romance"], keywords: ["머리핀", "hairpin"] },
  goggles: { hint: "이마에 올린 고글", tags: ["action", "fantasy"], keywords: ["고글", "goggles"] },
  backpack: { hint: "학생·여행 컷의 백팩", tags: ["school", "daily"], keywords: ["백팩", "가방", "backpack", "bag"], featured: true },
  shoulderbag: { hint: "데일리 컷의 숄더백", tags: ["daily", "modern"], keywords: ["숄더백", "가방", "shoulder bag"] },
  cape: { hint: "히어로·판타지 망토", tags: ["fantasy", "action"], keywords: ["망토", "케이프", "cape", "cloak"], featured: true },
  wings: { hint: "천사·요정 날개", tags: ["fantasy"], keywords: ["날개", "wings"] },
  stethoscope: { hint: "의사·간호사 컷의 청진기", tags: ["medical"], keywords: ["청진기", "stethoscope"] },
  idBadge: { hint: "병원·연구실 명찰", tags: ["medical"], keywords: ["명찰", "id badge"] },
  scarf: { hint: "겨울·패션 목도리", tags: ["daily", "romance"], keywords: ["목도리", "스카프", "scarf"] },
  holster: { hint: "액션·서부 컷의 총집", tags: ["action", "noir"], keywords: ["총집", "holster"] },
  belt: { hint: "허리 장식 벨트", tags: ["action", "modern"], keywords: ["벨트", "belt"] },
  backwing: { hint: "요정·소악마의 작은 날개", tags: ["fantasy", "comedy"], keywords: ["작은 날개", "요정", "small wings"] },
  gloves: { hint: "액션·정장 장갑", tags: ["action", "modern"], keywords: ["장갑", "gloves"] },
  guitar: { hint: "밴드·거리 연주 컷", tags: ["modern", "school"], keywords: ["기타", "guitar"] },
  quiver: { hint: "궁수·판타지 컷의 화살통", tags: ["fantasy", "action"], keywords: ["화살통", "궁수", "quiver", "archer"] },
  nameTag: { hint: "학교·회사 명찰", tags: ["school", "modern"], keywords: ["명찰", "name tag"] },
  apron: { hint: "요리·카페 컷의 앞치마", tags: ["daily"], keywords: ["앞치마", "apron"] },
  tail: { hint: "동물귀 코스튬 꼬리", tags: ["fantasy", "comedy"], keywords: ["꼬리", "tail"] },
  gat: { hint: "사극 선비 컷의 검은 갓", tags: ["romance", "action"], keywords: ["갓", "사극", "선비", "조선", "gat"] },
  binyeo: { hint: "사극·한복 컷의 쪽머리 비녀", tags: ["romance"], keywords: ["비녀", "사극", "한복", "binyeo", "hairpin"] },
  tiara: { hint: "공주·무도회 컷의 보석 티아라", tags: ["romance", "fantasy"], keywords: ["티아라", "공주", "tiara", "princess"] },
  strawHat: { hint: "여름·바닷가 컷의 밀짚모자", tags: ["daily", "romance"], keywords: ["밀짚모자", "여름", "straw hat", "sun hat"] },
  gradCap: { hint: "졸업식 컷의 학사모", tags: ["school", "daily"], keywords: ["학사모", "졸업", "graduation cap", "mortarboard"] },
  bunnyEars: { hint: "코스튬·파티 컷의 토끼 귀 머리띠", tags: ["comedy", "fantasy"], keywords: ["토끼 귀", "머리띠", "bunny ears", "headband"] },
};

export function characterAccessoryFlavor(prop: PropDef): CharacterAccessoryFlavor & { labelEn: string } {
  const clip = getStudioVrmHairClip(prop.id);
  if (clip) return { hint: clip.hint, tags: clip.tags, keywords: clip.keywords, featured: true, labelEn: clip.labelEn };
  const flavor = ACCESSORY_FLAVOR[prop.id] ?? { hint: prop.hint.slice(0, 40), tags: ["modern"] as const, keywords: [prop.id] };
  return { ...flavor, labelEn: prop.id };
}
