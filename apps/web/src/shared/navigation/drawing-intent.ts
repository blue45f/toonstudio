/** 검색 제안은 도구 선택까지만 돕는다. 원고에 넣을 내용은 편집기에서 직접 정한다. */
export type DrawingPanel = "bubble" | "cut";

// Only route to a tool or panel. A link never contains an arbitrary Studio command.
const paletteTools = {
  "tool-pen": "pen",
  "tool-eraser": "eraser",
  "tool-vector-eraser": "vector-eraser",
  "tool-fill": "fill",
  "tool-eyedropper": "eyedropper",
  "tool-select": "select",
  "tool-lasso": "lasso",
  "tool-marquee": "rect",
  "tool-marquee-circle": "circle",
  "tool-text": "bubble",
  "tool-hand": "hand",
  "tool-zoom": "zoom",
  "tool-quick-menu": "quick-access",
  "tool-layers": "layers",
  "tool-work-panel": "properties",
} as const;

export type DrawingIntent = DrawingPanel | (typeof paletteTools)[keyof typeof paletteTools];
const tools: readonly DrawingIntent[] = [...Object.values(paletteTools), "cut"];

export function paletteDrawingIntent(toolId: string): DrawingIntent | null {
  return Object.hasOwn(paletteTools, toolId) ? paletteTools[toolId as keyof typeof paletteTools] : null;
}

export function matchDrawingPanel(query: string): DrawingPanel | null {
  const compact = query.trim().toLowerCase().replace(/[?!]+$/u, "").replace(/\s+/gu, "");
  if (compact === "ㅁㅍㅅ") return "bubble";
  const intent = compact.normalize("NFKC")
    .replace(/(?:하고싶(?:어요?|다|습니다)|해(?:줘요?|주세요))$/u, "")
    .replace(/(?:고싶(?:어요?|다|습니다)|는법)$/u, "기");
  if (/^(?:말풍선(?:을)?(?:넣기|그리기|만들기|추가|(?:그려|만들어|넣어)(?:줘요?|주세요)?)?|(?:add(?:a)?)?speechbubbles?)$/u.test(intent)) return "bubble";
  if (/^(?:컷(?:을)?(?:나누기|만들기|넣기|분할|추가|(?:나눠|넣어)(?:줘요?|주세요)?)|(?:add|split)panels?)$/u.test(intent)) return "cut";
  return null;
}

export function drawingPanelHref(panel: DrawingIntent): string {
  const start = ["select", "hand", "lasso", "rect", "circle"].includes(panel) ? "select" : "draw";
  return `/studio/canvas?startTool=${start}&openTool=${panel}`;
}

export function readDrawingIntent(params: URLSearchParams): DrawingIntent | null {
  const requested = params.getAll("openTool");
  return requested.length === 1 ? tools.find((tool) => tool === requested[0]) ?? null : null;
}

export function readDrawingPanel(params: URLSearchParams): DrawingPanel | null {
  const intent = readDrawingIntent(params);
  return intent === "bubble" || intent === "cut" ? intent : null;
}
