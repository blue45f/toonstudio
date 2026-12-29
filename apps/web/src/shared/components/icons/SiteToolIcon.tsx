import { SpectrumNavIcon, type SpectrumGlyph, type SpectrumNavIconProps } from "./SpectrumNavIcon";

/** 펼친 메뉴와 도구 찾기에서만 받는 삽화. 바탕, 포인트, 윤곽, 세부 순으로 그린다. */
const TOOL_ART = {
  bubble: [
    "M3 4h18v13H12l-6 4v-4H3Z",
    "M6 13h12v2H6Z",
    "M6 4H18Q21 4 21 8V13Q21 17 18 17H12L6 21V17Q3 17 3 13V8Q3 4 6 4ZM8 10h.2m3.8 0h.2m3.8 0h.2",
  ],
  panel: [
    "M3 4h18v16H3Z",
    "M4 5h16v5H4Z",
    "M5 4h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V6q0-2 2-2ZM3 10h18m-9 0v10",
    "M4 11h7v8H4Z",
  ],
  branch: [
    "M3 3h7v6H3Zm11 12h7v6h-7Z",
    "M14 3h7v6h-7Z",
    "M4 3h5q1 0 1 1v4q0 1-1 1H4q-1 0-1-1V4q0-1 1-1Zm11 0h5v6h-6V3Zm-1 12h7v6h-7ZM6 9v6q0 3 3 3h5m-8-3q0-3 4-3h5q3 0 3-3",
  ],
  draft: [
    "M4 3h13v18H4Z",
    "m11 18 1-4 7-7 3 3-7 7Z",
    "M17 6V5a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v14q0 2 2 2h10q1 0 1-2M8 7h5m-5 4h3m0 7 1-4 7-7 3 3-7 7Z",
  ],
  import: [
    "M2 9h8l2 2h10l-2 9H4Z",
    "M3 13h18l-1 6H4Z",
    "M8 9H3q-1 0-1 1l1.5 8Q4 20 6 20h12q2 0 2.5-2l1.5-7h-6M4 14h16M12 3v8m-4-4 4 4 4-4",
  ],
  phone: [
    "M6 2.5h12v19H6Z",
    "M6 15h12v6H6Z",
    "M8 2.5h8a2 2 0 0 1 2 2v15a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2v-15a2 2 0 0 1 2-2Zm2 0v2h4v-2m-3 16h2",
    "M8 12l5-5h3l-5 5Z",
  ],
  watch: [
    "M8 2h8l1 5v10l-1 5H8l-1-5V7Z",
    "M5 12a7 7 0 1 0 14 0 7 7 0 1 0-14 0Z",
    "M5 12a7 7 0 1 0 14 0 7 7 0 1 0-14 0Zm2-5 1-5h8l1 5m-10 10 1 5h8l1-5m-5-8v3l2 1m7-3v3",
  ],
  pose: [
    "M10 8h5l-2 7H8Z",
    "M11 4a3 3 0 1 0 6 0 3 3 0 1 0-6 0Z",
    "M11.5 4a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0Zm-2 4h6l-3 7H8Zm0 0-4 3L2 8m13.5 0 4-2L21 2M8 15l-2 4-4 1m10-5 5 1 1 6",
    "M4 11a1.6 1.6 0 1 0 3.2 0 1.6 1.6 0 1 0-3.2 0Zm11 5a1.8 1.8 0 1 0 3.6 0 1.8 1.8 0 1 0-3.6 0Z",
  ],
  sheet: [
    "M3 4h18v16H3Z",
    "M6 10a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0ZM5 17q3-7 7 0Z",
    "M5 4h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V6q0-2 2-2Zm1 6a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0Zm-1 7q3-7 7 0m2-8h4m-4 4h3",
  ],
  growth: [
    "M8 3h8v7l5 9q1 2-2 2H5q-3 0-2-2l5-9Z",
    "M7 13q6 2 10 0l4 7H3Z",
    "M7 3h10M9 3v7l-6 9q-1 2 2 2h14q3 0 2-2l-6-9V3M7 14q4 2 10 0",
    "M11 10a1.5 1.5 0 1 0 3 0 1.5 1.5 0 1 0-3 0ZM8 18a1.5 1.5 0 1 0 3 0 1.5 1.5 0 1 0-3 0Z",
  ],
  document: [
    "M5 2h9l5 5v15H5Z",
    "M14 2v6h5ZM6 16h12v5H6Z",
    "M6 2h8l5 5v13q0 2-2 2H7q-2 0-2-2V4q0-2 1-2Zm8 0v6h5M9 10h2m-2 4h6M9 18h5",
  ],
  research: [
    "m3 10 14-7 4 8-15 4Z",
    "m13 5 4-2 4 8-4 1Z",
    "m3 10 14-7 4 8-15 4Zm10-5 4 7m-5 2-4 7m4-7 4 7M3 12l-1 1",
  ],
  chart: [
    "M4 12h4v8H4Zm13-5h4v13h-4Z",
    "M10 4h5v16h-5Z",
    "M2 21h20M4 21v-9h4v9m2 0V4h5v17m2 0V7h4v14",
    "M17.5 8h3v12h-3Z",
  ],
  trophy: [
    "M6 3h12q0 11-6 11T6 3Z",
    "M7 18h10v3H7Zm1-13h8v3H8Z",
    "M6 3h12q0 11-6 11T6 3Zm0 2H2q0 7 6 7m10-7h4q0 7-6 7m-4 2v4m-5 3v-3h10v3Z",
    "m12 5 1 2 2 1-2 1-1 2-1-2-2-1 2-1Z",
  ],
  chip: [
    "M5 5h14v14H5Z",
    "M8 8h8v8H8Z",
    "M7 5h10q2 0 2 2v10q0 2-2 2H7q-2 0-2-2V7q0-2 2-2Zm2-3v3m6-3v3M2 9h3m-3 6h3m14-6h3m-3 6h3M9 19v3m6-3v3M9 9h6v6H9Z",
  ],
  materials: [
    "M3 9a6 6 0 1 0 12 0A6 6 0 1 0 3 9Z",
    "m14 14 2-2 6 6-3 3-6-6Z",
    "M2 9a7 7 0 1 0 14 0A7 7 0 1 0 2 9Zm12 5 2-2 6 6-3 3-6-6Z",
    "M5 10l3-3 2 2 2-2 2 3-4 4Z",
  ],
  support: [
    "m12 16-8-7a4 4 0 0 1 6-5l2 2 2-2a4 4 0 0 1 6 5Z",
    "M2 14h4l4 3h5l4-3h3l-6 7H6Z",
    "m12 15-8-6a4 4 0 0 1 6-5l2 2 2-2a4 4 0 0 1 6 5Zm-10 0h4l4 2h5l4-2q3-2 3 0l-6 6H8l-6-3",
  ],
  plug: [
    "M5 8h14v2a7 7 0 0 1-14 0Z",
    "M5 8h14v4H5Z",
    "M4 8h16M8 8V3m8 5V3M6 8v3a6 6 0 0 0 12 0V8M12 17v5m-3-10h6",
  ],
  podium: [
    "M2 12h7v9H2Zm13 3h7v6h-7Z",
    "M9 9h6v12H9Z",
    "M2 21v-9h7V9h6v6h7v6ZM9 12v9m6-6v6",
    "m12 1 1.5 2 2.5.7-2 1.9.3 2.4L12 6.8 9.7 8l.3-2.4-2-1.9 2.5-.7Z",
  ],
  pick: [
    "M3 3h18v18H3Z",
    "m12 5 2.1 4.3 4.9.7-3.5 3.4.8 4.8-4.3-2.3-4.3 2.3.8-4.8L5 10l4.9-.7Z",
    "M6 3h12q3 0 3 3v12q0 3-3 3H6q-3 0-3-3V6q0-3 3-3Z",
  ],
  gallery: [
    "M3 3h18v15H3Z",
    "m3 16 7-7 6 7 3-3 2 3v2H3Z",
    "M5 3h14q2 0 2 2v11q0 2-2 2H5q-2 0-2-2V5q0-2 2-2Zm-2 13 7-7 6 7 3-3 2 3m-9 2v3m-4 0h8",
    "M14 8a2 2 0 1 0 4 0 2 2 0 1 0-4 0Z",
  ],
  case: [
    "M2.5 7h19v13h-19Z",
    "M2.5 7h19v5h-19Z",
    "M5 7h14q2.5 0 2.5 2.5v8Q21.5 20 19 20H5q-2.5 0-2.5-2.5v-8Q2.5 7 5 7Zm3 0V5q0-2 2-2h4q2 0 2 2v2M3 12h18m-11 0v3h4v-3",
  ],
  review: [
    "M3 3h18v14H9l-5 4Z",
    "m12 4 1.8 3.6L18 8l-3 3 .6 4-3.6-1.9L8.4 15l.6-4-3-3 4.2-.4Z",
    "M6 3h12q3 0 3 3v8q0 3-3 3H9l-5 4v-5q-1-1-1-3V6q0-3 3-3Z",
  ],
  sun: [
    "M5 12a7 7 0 1 0 14 0 7 7 0 1 0-14 0Z",
    "M5 12h14a7 7 0 0 1-14 0Z",
    "M5 12a7 7 0 1 0 14 0 7 7 0 1 0-14 0ZM12 1v2m0 18v2M1 12h2m18 0h2M4 4l1.5 1.5m13 13L20 20M4 20l1.5-1.5m13-13L20 4",
  ],
  game: [
    "M3 9q1-5 6-3h6q5-2 6 3l1 8q-1 5-6-1H8q-5 6-6 1Z",
    "M4 11a4 4 0 1 0 8 0 4 4 0 1 0-8 0Z",
    "M3 9q1-5 6-3h6q5-2 6 3l1 8q-1 5-6-1H8q-5 6-6 1Zm3 2h4M8 9v4m7 0h.1M18 10h.1",
    "M14 12a1.5 1.5 0 1 0 3 0 1.5 1.5 0 1 0-3 0Zm3-3a1.5 1.5 0 1 0 3 0 1.5 1.5 0 1 0-3 0Z",
  ],
  fortune: [
    "M4 11a8 8 0 1 0 16 0 8 8 0 1 0-16 0Z",
    "M7 17h10l2 4H5Zm5-12 1.7 3.3L17 10l-3.3 1.7L12 15l-1.7-3.3L7 10l3.3-1.7Z",
    "M7 17a8 8 0 1 1 10 0Zm0 0h10l2 4H5Z",
  ],
  profile: [
    "M7.5 7a4.5 4.5 0 1 0 9 0 4.5 4.5 0 1 0-9 0Z",
    "M4 21q0-7 8-7t8 7Z",
    "M7.5 7a4.5 4.5 0 1 0 9 0 4.5 4.5 0 1 0-9 0ZM4 21q0-7 8-7t8 7Z",
    "M9 14h6l-3 4Z",
  ],
  bell: [
    "M4 17q2-3 2-7a6 6 0 1 1 12 0q0 4 2 7Z",
    "M4 14h16v3H4Zm5 4h6a3 3 0 0 1-6 0Z",
    "M4 17q2-3 2-7a6 6 0 1 1 12 0q0 4 2 7ZM12 4V2m-2 18q2 3 4 0",
    "M15 6a3.4 3.4 0 1 0 6.8 0 3.4 3.4 0 1 0-6.8 0Z",
  ],
  help: [
    "M3 12a9 9 0 1 0 18 0 9 9 0 1 0-18 0Z",
    "M6 6h12v9H8l-2 2Z",
    "M3 12a9 9 0 1 0 18 0 9 9 0 1 0-18 0Zm6-2q1-4 5-2 3 2-1 4l-1 1.4M12 16h.1",
  ],
  install: [
    "M4 12h16v8H4Z",
    "M9 2h6v6h4l-7 7-7-7h4Z",
    "M3 13v5q0 3 3 3h12q3 0 3-3v-5M9 3h6v5h4l-7 7-7-7h4Z",
  ],
  audio: [
    "M9 5 21 2v6L9 11Z",
    "M2 18a3.5 3 0 1 0 7 0 3.5 3 0 1 0-7 0Zm12-3a3.5 3 0 1 0 7 0 3.5 3 0 1 0-7 0Z",
    "M2 18a3.5 3 0 1 0 7 0 3.5 3 0 1 0-7 0Zm12-3a3.5 3 0 1 0 7 0 3.5 3 0 1 0-7 0ZM9 18V5l12-3v13M9 10l12-3",
  ],
  settings: [
    "M5 7a3.4 3.4 0 1 0 6.8 0 3.4 3.4 0 1 0-6.8 0Z",
    "M12 17a3.4 3.4 0 1 0 6.8 0 3.4 3.4 0 1 0-6.8 0Z",
    "M5 7a3.4 3.4 0 1 0 6.8 0 3.4 3.4 0 1 0-6.8 0ZM2 7h3m7 0h10M12 17a3.4 3.4 0 1 0 6.8 0 3.4 3.4 0 1 0-6.8 0ZM2 17h10m7 0h3",
  ],
  info: [
    "M3 12a9 9 0 1 0 18 0 9 9 0 1 0-18 0Z",
    "M3 12h18a9 9 0 0 1-18 0Z",
    "M3 12a9 9 0 1 0 18 0 9 9 0 1 0-18 0Zm9-5h.1M10 11h2v6m-2 0h4",
  ],
  inbox: [
    "M3 14 7 4h10l4 10v6H3Z",
    "M3 14h5l2 3h4l2-3h5v6H3Z",
    "M3 14 7 4h10l4 10v6H3Zm0 0h5l2 3h4l2-3h5M10 9l2 2 3-4",
  ],
  archive: [
    "M5 7h14v14H5Z",
    "M3 3h18v5H3Z",
    "M3 3h18v5H3Zm2 5v12h14V8M10 12h4",
  ],
  trash: [
    "M6 7h12l-1 14H7Z",
    "M4 4h16v3H4Z",
    "M3 6h18M9 5V3h6v2M6 6l1 15h10l1-15m-8 4v7m4-7v7",
  ],
  history: [
    "M3 12a9 9 0 1 0 3-7L3 8Z",
    "M12 4a8 8 0 0 1 7 12l-7-4Z",
    "M3 4v5h5m-5 0A9 9 0 1 1 3 15M12 7v5l4 3",
  ],
  manual: [
    "M5 4h14v17H5Z",
    "M13 3h4v10l-2-2-2 2ZM6 17h12v3H6Z",
    "M8 3h11v18H8q-3 0-3-3V6q0-3 3-3Zm-3 16q0-2 3-2h11M13 3v10l2-2 2 2V3",
  ],
  compass: [
    "M3 12a9 9 0 1 0 18 0 9 9 0 1 0-18 0Z",
    "m6 18 3-9 9-3-3 9Z",
    "M3 12a9 9 0 1 0 18 0 9 9 0 1 0-18 0Zm3 6 3-9 9-3-3 9Z",
    "m9 9 6 6-9 3Z",
  ],
  lecture: [
    "m2 10 10-6 10 6-10 5Z",
    "M5 12v5q7 5 14 0v-5l-7 3Z",
    "m2 10 10-6 10 6-10 5ZM5 12v5q7 5 14 0v-5m3-2v7",
  ],
  preview: [
    "M2 12q4-7 10-7t10 7q-4 7-10 7T2 12Z",
    "M8 12a4 4 0 1 0 8 0 4 4 0 1 0-8 0Z",
    "M2 12q4-7 10-7t10 7q-4 7-10 7T2 12Zm7 0a3 3 0 1 0 6 0 3 3 0 1 0-6 0Z",
  ],
  screen: [
    "M3 4h18v13H3Z",
    "m10 7 5 3-5 4Z",
    "M5 4h14q2 0 2 2v9q0 2-2 2H5q-2 0-2-2V6q0-2 2-2Zm7 13v4m-4 0h8",
  ],
  list: [
    "M4 5h16v16H4Z",
    "M8 2h8v5H8Z",
    "M8 5H4v16h16V5h-4M8 3h8v4H8Zm-1 9 2 2 3-4m2 2h3m-9 5h9",
  ],
} as const satisfies Readonly<Record<string, SpectrumGlyph>>;

type ArtId = keyof typeof TOOL_ART;
const ART_BY_DESTINATION: Readonly<Partial<Record<string, ArtId>>> = {
  "/studio/easy-comic": "panel", "/studio/storyworld": "branch", "/studio/story-tools": "draft",
  "/studio/import": "import", "/devices": "phone", "/watch": "watch", "/studio/poser": "pose",
  "/studio/character": "sheet", "/studio/growth": "growth", "/publish": "document",
  "/research": "research", "/insights": "chart", "/opportunities": "trophy", "/about/technology": "chip",
  "/research/materials": "materials", "/creator-support": "support", "/integrations": "plug",
  "/ranking": "podium", "/recommend": "pick", "/showcase": "gallery", "/collaborate": "case",
  "/reviews": "review", "/now": "sun", "/play": "game", "/fortune": "fortune", "/my": "profile",
  "/notifications": "bell", "/studio/support": "help", "/help": "help", "/install": "install",
  "/settings": "settings", "/production#review-inbox": "inbox", "/studio?view=archived": "archive",
  "/studio?view=trash": "trash", "/studio/versions": "history", "/studio/manual": "manual",
  "/explore": "compass", "/learn/classroom": "lecture", "/studio/environment": "screen",
  "/studio/jobs": "list", "/settings/ai": "plug", "/market/fit": "preview", "/cuts": "screen",
  "/market/browse": "materials", "/guide": "compass", "/read/spatial": "screen",
  "/studio/generate": "gallery", "/studio/ai-lab": "chip", "/studio/character-convert": "sheet",
  "/studio/ecosystem": "branch", "/studio/growth-ip": "chart", "/studio/pdf-workbench": "document",
  "/product-tour": "compass", "/about/technology/benchmarks": "chart",
  "site-menu-account": "profile", "site-menu-ost": "audio", "site-menu-beta": "info",
};

export function SiteToolIcon(props: Omit<SpectrumNavIconProps, "art">) {
  const id = props.id === "open-bubble" ? "bubble" : ART_BY_DESTINATION[props.href ?? props.id];
  return <SpectrumNavIcon {...props} art={id ? { id, paths: TOOL_ART[id] } : undefined} />;
}
