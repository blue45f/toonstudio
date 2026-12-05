import {
  BookOpenCheck,
  Clapperboard,
  Flame,
  Flower2,
  HeartCrack,
  Moon,
  Swords,
  Trophy,
  type LucideIcon,
} from "lucide-react";

import type { Platform } from "@/shared/lib/types";

/**
 * 플랫폼 틴트 배지 위에서 라이트·다크 양쪽 모두 WCAG AA(>= 5:1) 대비를 지키는 전경색 정본.
 * 밝은 종이 표면(#DDF6E4 등)에서 형광 연두·노랑의 저대비(1.6:1)를 막고 다크에서는 원색 활기를 유지한다.
 */
export const PLATFORM_TAG_TEXT_COLORS: Readonly<Record<Platform["id"], string>> = {
  "naver-webtoon": "light-dark(#00662E, #00DC64)",
  "naver-series": "light-dark(#00662E, #27DC74)",
  "kakao-page": "light-dark(#705300, #FFCD00)",
  "kakao-webtoon": "light-dark(#A8132B, #FF8596)",
  ridi: "light-dark(#0D5494, #63B8FF)",
  munpia: "light-dark(#1D4299, #8AAEFF)",
  joara: "light-dark(#0E6359, #3CD6C3)",
  novelpia: "light-dark(#4B30B8, #B09BFF)",
  lezhin: "light-dark(#A31220, #FF8590)",
  bomtoon: "light-dark(#9E1B4B, #FF8CB4)",
  toptoon: "light-dark(#99250A, #FF8A6E)",
  postype: "light-dark(#242424, #E6E2DC)",
  mrblue: "light-dark(#1A46B8, #85AEFF)",
  comico: "light-dark(#A61B0E, #FF8073)",
  toomics: "light-dark(#A6000D, #FF7580)",
  bookcube: "light-dark(#184F91, #7AB8FF)",
  onestory: "light-dark(#A82019, #FF8780)",
  kyobo: "light-dark(#315719, #97D16B)",
  yes24: "light-dark(#1D3E7D, #88B0FF)",
  kmas: "light-dark(#47396B, #B9A8E3)",
};

export function platformTagTextColor(platformId: Platform["id"], fallbackColor?: string): string {
  return PLATFORM_TAG_TEXT_COLORS[platformId] ?? fallbackColor ?? "var(--color-fg)";
}

export const COLLECTION_ICON_OPTIONS: {
  value: string;
  label: string;
  icon: LucideIcon;
  gradient: string;
}[] = [
  {
    value: "\u{1F4DA}",
    label: "읽을거리",
    icon: BookOpenCheck,
    gradient: "linear-gradient(145deg, oklch(0.72 0.185 42), oklch(0.38 0.08 55))",
  },
  {
    value: "\u{1F37F}",
    label: "영상화",
    icon: Clapperboard,
    gradient: "linear-gradient(145deg, oklch(0.8 0.15 80), oklch(0.42 0.08 70))",
  },
  {
    value: "\u{1F525}",
    label: "화제작",
    icon: Flame,
    gradient: "linear-gradient(145deg, oklch(0.74 0.18 32), oklch(0.36 0.09 28))",
  },
  {
    value: "\u{1F494}",
    label: "여운",
    icon: HeartCrack,
    gradient: "linear-gradient(145deg, oklch(0.68 0.16 15), oklch(0.34 0.08 24))",
  },
  {
    value: "\u{1F319}",
    label: "심야",
    icon: Moon,
    gradient: "linear-gradient(145deg, oklch(0.8 0.11 232), oklch(0.3 0.06 240))",
  },
  {
    value: "⚔️",
    label: "전투",
    icon: Swords,
    gradient: "linear-gradient(145deg, oklch(0.7 0.14 285), oklch(0.3 0.06 285))",
  },
  {
    value: "\u{1F338}",
    label: "로맨스",
    icon: Flower2,
    gradient: "linear-gradient(145deg, oklch(0.78 0.15 345), oklch(0.38 0.08 350))",
  },
  {
    value: "\u{1F3C6}",
    label: "명작",
    icon: Trophy,
    gradient: "linear-gradient(145deg, oklch(0.82 0.15 80), oklch(0.42 0.08 78))",
  },
];

export function getCollectionIconOption(value: string) {
  return COLLECTION_ICON_OPTIONS.find((option) => option.value === value) ?? COLLECTION_ICON_OPTIONS[0];
}
