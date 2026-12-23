import type { FanCafePostKind } from "@/shared/lib/types";

export const KIND_LABEL: Record<FanCafePostKind, string> = {
  talk: "잡담",
  theory: "해석",
  fanart: "팬아트",
  cosplay: "코스프레",
  event: "행사 · 모임",
  cheer: "응원",
};

/** 그림 없이 올라온 글에 곁들이는 종류 그림. */
export const KIND_SCENE = {
  talk: "teacup",
  theory: "seek",
  fanart: "draw",
  cosplay: "mirror",
  event: "fest",
  cheer: "bell",
} as const satisfies Record<FanCafePostKind, string>;

export const KIND_LABEL_EN: Record<FanCafePostKind, string> = {
  talk: "Chat",
  theory: "Theories",
  fanart: "Fan art",
  cosplay: "Cosplay",
  event: "Events · meetups",
  cheer: "Cheers",
};
