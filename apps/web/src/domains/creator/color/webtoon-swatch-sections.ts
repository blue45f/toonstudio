/** 넓은 화면 색 창과 폰 색 창이 함께 쓰는 웹툰 기본 색 묶음. 색을 바꾸면 두 화면이 같이 바뀐다. */
export const WEBTOON_SWATCH_SECTIONS = [
  {
    id: "line",
    title: "선화 · 무채색",
    titleEn: "Line art · neutrals",
    swatches: ["#111111", "#27272a", "#52525b", "#a1a1aa", "#e4e4e7", "#ffffff"],
  },
  {
    id: "skin",
    title: "인물 · 피부 톤",
    titleEn: "Skin tones",
    swatches: ["#fff3e8", "#fde2cc", "#f9c6a6", "#eeb08c", "#d48c6a", "#9c5a3c"],
  },
  {
    id: "accent",
    title: "웹툰 포인트 · 감정",
    titleEn: "Accents · mood",
    swatches: ["#e11d48", "#f97316", "#eab308", "#10b981", "#0ea5e9", "#6366f1", "#8b5cf6", "#ec4899"],
  },
] as const;

/** 폰 한 줄에 놓이는 색 수. */
export const WEBTOON_SWATCHES_PER_ROW = 6;

/** 폰은 한 줄 여섯 칸이라, 서로 가까운 포인트 색 둘은 자세한 색 고르기에 맡긴다. */
const PHONE_OMITTED: ReadonlySet<string> = new Set(["#6366f1", "#8b5cf6"]);

export const WEBTOON_PHONE_SWATCH_ROWS = WEBTOON_SWATCH_SECTIONS.map((section) => ({
  id: section.id,
  title: section.title,
  titleEn: section.titleEn,
  swatches: section.swatches.filter((hex) => !PHONE_OMITTED.has(hex)),
}));
