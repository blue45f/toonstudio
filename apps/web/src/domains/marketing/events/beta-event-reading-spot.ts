/** 떠 있는 혜택 알약이 글과 단추를 가리지 않도록, 설 자리에 무엇이 있는지 본다. */

/** 읽는 글과 누르는 조작. 그림 타일처럼 큰 누름 면은 뺀다(그림 위에는 떠 있어도 된다). */
const READING_SELECTOR = "p, h1, h2, h3, h4, li, dt, dd, label, figcaption, a[href], button, input, select, textarea, summary";
const TILE_HEIGHT_PX = 96;

/** 글자를 직접 담은 요소. 큰 타일이라도 그 안의 이름표와 숫자는 읽는 글이다. */
function holdsText(element: Element): boolean {
  return [...element.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && Boolean(node.textContent?.trim()));
}

/** 읽는 글이나 작은 조작이면 참. 문단은 길어도 글이고, 큰 타일은 글자를 직접 담은 곳만 글이다. */
function isReading(element: Element): boolean {
  const text = holdsText(element);
  if (text && element.matches("p")) return true;
  const target = text ? element : element.closest(READING_SELECTOR);
  return target !== null && target.getBoundingClientRect().height <= TILE_HEIGHT_PX;
}

/** 한 줄짜리 이름표도 빠지지 않도록 짚는 간격. 가로는 두 글자, 세로는 가장 작은 글 한 줄보다 좁다. */
const COLUMN_GAP_PX = 32;
const ROW_GAP_PX = 16;

/** 시작과 끝을 넣어 고르게 나눈 자리들. 간격은 gap을 넘지 않는다. */
function evenly(from: number, to: number, gap: number): number[] {
  const steps = Math.max(1, Math.ceil((to - from) / gap));
  return Array.from({ length: steps + 1 }, (_, index) => from + ((to - from) * index) / steps);
}

/**
 * 카드가 설 자리에 글이나 단추가 있으면 참.
 * 표지 카드처럼 투명한 링크가 전체를 덮어도 그 밑의 제목까지 보고, 그림을 만나면 거기서 멈춘다.
 */
export function coversReading(card: Element, spot: DOMRect): boolean {
  if (typeof document.elementsFromPoint !== "function") return false;
  const columns = evenly(spot.left + 8, spot.right - 8, COLUMN_GAP_PX);
  const rows = evenly(spot.top + 4, spot.bottom - 4, ROW_GAP_PX);
  return columns.some((x) => rows.some((y) => {
    const stack = document.elementsFromPoint(x, y).filter((element) => !card.contains(element));
    const picture = stack.findIndex((element) => element.matches("img, video, canvas"));
    return (picture < 0 ? stack : stack.slice(0, picture)).some(isReading);
  }));
}
