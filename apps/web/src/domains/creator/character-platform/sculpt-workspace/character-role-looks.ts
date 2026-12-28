import type { GarmentRegionStyles } from "../../contracts/character-document/character-garment-look";
import type { AvatarForgeBodyPresetId, AvatarForgeFaceParams, AvatarForgeHairParams } from "../../vrm/studio-vrm-avatar-forge";

import { createCharacterSearchMatcher } from "./character-sculpt-discovery";

type Garment = {
  readonly itemId: string;
  readonly color: string;
  readonly regions: GarmentRegionStyles;
};

/** 각 카드는 편집 가능한 재단 부위와 머리카락의 명암을 지정한다. 원고의 조명과 윤곽선 설정은 유지한다. */
export interface CharacterRoleLook {
  readonly id: "florist" | "chestnut-vendor" | "rain-traveler";
  readonly name: { readonly ko: string; readonly en: string };
  readonly details: { readonly ko: string; readonly en: string };
  readonly body: AvatarForgeBodyPresetId;
  readonly face: AvatarForgeFaceParams;
  readonly skin: string;
  readonly iris: string;
  readonly hair: AvatarForgeHairParams;
  readonly accessory: { readonly propId: string; readonly color: string };
  readonly top: Garment & { readonly slot: "outer" | "top" };
  readonly bottom: Garment;
  readonly shoes: Garment;
}

/** 이름을 붙여 입력해도 찾되, 정확히 맞는 배역의 원래 편집 설정을 그대로 반환한다. */
export function searchCharacterRoles(query: string) {
  const matches = createCharacterSearchMatcher(query);
  if (!matches) return [];
  return CHARACTER_ROLE_LOOKS.filter(({ name, details }) => matches([
    name.ko, name.ko.replace(/\s/gu, ""), name.en, details.ko, details.ko.replace(/\s/gu, ""), details.en,
  ]));
}

export const CHARACTER_ROLE_LOOKS = [
  {
    id: "florist",
    name: { ko: "봄 꽃집 주인", en: "Spring florist" },
    details: { ko: "동백 머리핀과 산호색 가디건", en: "Camellia clip and coral cardigan" },
    body: "soft",
    face: { headWidth: 0.99, headHeight: 1.02, headDepth: 1, cheekVolume: 0.48, chinLength: 0.96 },
    skin: "#f5d4bc", iris: "#6a4a34",
    hair: {
      style: "bun", replaceOriginal: true, bangStyle: "side-swept",
      frontPart: "front-side-swept", sidePart: "side-tucked", backPart: "back-low-bun",
      volume: 0.98, length: 1.04, strandWidth: 0.89, fringe: 0.73, curl: 0.26, shine: 0.34,
      wave: 0.14, ahoge: 0, tailHeight: 0.24,
      baseColor: "#54352e", shadowColor: "#37222b", tipColor: "#986244",
    },
    accessory: { propId: "petalHairClip", color: "#e35161" },
    top: {
      slot: "outer", itemId: "cardigan", color: "#d57670",
      regions: {
        trim: { color: "#aacad6" }, pocket: { color: "#c66662" }, button: { color: "#ffe1ac" },
        cuff: { color: "#f1b9aa" }, hem: { color: "#ac5652" },
      },
    },
    bottom: { itemId: "pants", color: "#eadbc2", regions: { belt: { color: "#9a674f" }, pocket: { color: "#dbc7ab" } } },
    shoes: { itemId: "longboots", color: "#46593c", regions: { shaft: { color: "#596c48" }, sole: { color: "#30372a" } } },
  },
  {
    id: "chestnut-vendor",
    name: { ko: "겨울 군밤 장수", en: "Roasted chestnut vendor" },
    details: { ko: "남색 비니와 벽돌색 니트", en: "Navy beanie and brick-red knit" },
    body: "compact",
    face: { headWidth: 1.07, headHeight: 0.99, headDepth: 1.04, cheekVolume: 0.64, chinLength: 1.03 },
    skin: "#dbab89", iris: "#503628",
    hair: {
      style: "short", replaceOriginal: true, bangStyle: "split",
      frontPart: "front-center-part", sidePart: "side-short-burn", backPart: "back-short",
      volume: 0.83, length: 0.75, strandWidth: 1.08, fringe: 0.4, curl: 0.09, shine: 0.16,
      wave: 0.04, ahoge: 0, tailHeight: 0.5,
      baseColor: "#a39c94", shadowColor: "#686271", tipColor: "#e5dbcc",
    },
    accessory: { propId: "beanie", color: "#283752" },
    top: {
      slot: "top", itemId: "sweater", color: "#b84c30",
      regions: { sleeve: { color: "#efdbb8" } },
    },
    bottom: { itemId: "wide", color: "#374637", regions: { cuff: { color: "#526049" }, belt: { color: "#382c27" } } },
    shoes: { itemId: "boots", color: "#b87942", regions: { shaft: { color: "#895131" }, sole: { color: "#443028" } } },
  },
  {
    id: "rain-traveler",
    name: { ko: "노란 우비 여행자", en: "Traveler in a yellow raincoat" },
    details: { ko: "짧은 적갈색 머리와 노란 후드", en: "Copper pixie cut and yellow hood" },
    body: "long-line",
    face: { headWidth: 0.96, headHeight: 1.04, headDepth: 0.99, cheekVolume: 0.29, chinLength: 1.03 },
    skin: "#f2c5a7", iris: "#34596a",
    hair: {
      style: "pixie", replaceOriginal: true, bangStyle: "side-swept",
      frontPart: "front-asym-bang", sidePart: "side-short-burn", backPart: "back-short",
      volume: 1.04, length: 0.78, strandWidth: 0.96, fringe: 0.79, curl: 0.29, shine: 0.27,
      wave: 0.22, ahoge: 0.12, tailHeight: 0.5,
      baseColor: "#873c2e", shadowColor: "#542535", tipColor: "#c36a42",
    },
    accessory: { propId: "backpack", color: "#345564" },
    top: {
      slot: "outer", itemId: "hoodie", color: "#f0bf36",
      regions: { hood: { color: "#ffda68" }, sleeve: { color: "#edb335" } },
    },
    bottom: { itemId: "jeans", color: "#324967", regions: { cuff: { color: "#8197af" }, pocket: { color: "#29405a" } } },
    shoes: { itemId: "sneakers", color: "#23334e", regions: { toe: { color: "#364967" }, sole: { color: "#f4e6cf" } } },
  },
] as const satisfies readonly CharacterRoleLook[];
