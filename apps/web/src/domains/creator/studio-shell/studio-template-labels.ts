import type { BilingualText } from "@/shared/lib/i18n-bilingual-copy";

import type { StudioTemplateCategory } from "../project/template-catalog";
import type { TemplateSpecPreset } from "./studio-templates-csv";

export const TEMPLATE_CATEGORY_LABELS: Readonly<Record<StudioTemplateCategory, BilingualText>> = {
  all: { ko: "전체", en: "All" },
  webtoon: { ko: "웹툰", en: "Webtoon" },
  illustration: { ko: "일러스트", en: "Illustration" },
  promotion: { ko: "표지·홍보", en: "Cover & promotion" },
  presentation: { ko: "발표 자료", en: "Presentation" },
  storyboard: { ko: "콘티", en: "Storyboard" },
};

export const TEMPLATE_SPEC_LABELS: Readonly<Record<TemplateSpecPreset, BilingualText>> = {
  all: { ko: "모든 크기", en: "Any size" },
  beginner: { ko: "처음이라면", en: "First time" },
  "webtoon-scroll": { ko: "세로 스크롤 800px", en: "Vertical 800px" },
  "shortform-square": { ko: "정사각 1:1", en: "Square 1:1" },
  "print-page": { ko: "출판·페이지", en: "Print page" },
};
