/** 검색 제안은 도구 선택까지만 돕는다. 원고에 넣을 내용은 편집기에서 직접 정한다. */
export type DrawingPanel = "bubble" | "cut";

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

export function drawingPanelHref(panel: DrawingPanel): string {
  return `/studio/canvas?startTool=draw&openTool=${panel}`;
}

export function readDrawingPanel(params: URLSearchParams): DrawingPanel | null {
  const [panel, duplicate] = params.getAll("openTool");
  return duplicate === undefined && (panel === "bubble" || panel === "cut") ? panel : null;
}
