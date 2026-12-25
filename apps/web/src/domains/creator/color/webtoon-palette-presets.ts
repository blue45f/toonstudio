/** 내 팔레트에 복사해 쓰는 웹툰 추천 색 묶음. 저장하는 이름은 작가가 보는 화면 언어를 따른다. */
export const WEBTOON_PALETTE_PRESETS: readonly { readonly id: string; readonly name: readonly [ko: string, en: string]; readonly colors: readonly string[] }[] = [
  { id: "skin", name: ["웹툰 인물 피부톤", "Webtoon skin tones"], colors: ["#fffbf5", "#ffedd5", "#fbcfe8", "#e0b0d5", "#fb7185"] },
  { id: "hair-natural", name: ["헤어 내추럴 & 흑발", "Natural and black hair"], colors: ["#1b1b22", "#2e2a2b", "#463733", "#5c4334", "#75543c", "#a8845c", "#dcbb85"] },
  { id: "hair-vivid", name: ["헤어 비비드 판타지", "Vivid fantasy hair"], colors: ["#ff5d73", "#ff8fb1", "#c377f2", "#7c52e0", "#5d8bf4", "#28c2a8", "#f0c22e"] },
  { id: "golden-hour", name: ["골든아워 노을 하늘", "Golden hour sky"], colors: ["#fde047", "#fb923c", "#ffedd5", "#831843", "#fef08a", "#4a154b"] },
  { id: "summer-noon", name: ["청량한 여름 대낮", "Fresh summer noon"], colors: ["#38bdf8", "#bae6fd", "#ffffff", "#64748b", "#0284c7", "#e0f2fe"] },
  { id: "neon-night", name: ["사이버펑크 네온야경", "Cyberpunk neon night"], colors: ["#09090b", "#3b0764", "#f43f5e", "#06b6d4", "#a855f7", "#22d3ee"] },
  { id: "forest", name: ["자연 초목 & 포레스트", "Plants and forest"], colors: ["#eaf4d3", "#cde6a5", "#8cc084", "#538d58", "#2c5e3b", "#143a24"] },
];
