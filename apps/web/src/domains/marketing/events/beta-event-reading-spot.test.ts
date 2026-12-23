// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";

import { coversReading } from "./beta-event-reading-spot";

/** 화면에 놓인 요소와 자리. 앞에 적은 것이 위에 있다. */
function place(...items: Array<[Element, DOMRect]>): void {
  for (const [element, box] of items) vi.spyOn(element, "getBoundingClientRect").mockReturnValue(box);
  Object.defineProperty(document, "elementsFromPoint", {
    configurable: true,
    value: (x: number, y: number) => items
      .filter(([, box]) => x >= box.left && x <= box.right && y >= box.top && y <= box.bottom)
      .map(([element]) => element),
  });
}

function element(tag: string, text = ""): HTMLElement {
  const made = document.createElement(tag);
  made.textContent = text;
  return made;
}

describe("coversReading", () => {
  const card = document.createElement("aside");
  const spot = new DOMRect(12, 664, 240, 56);

  afterEach(() => {
    vi.restoreAllMocks();
    Reflect.deleteProperty(document, "elementsFromPoint");
  });

  it("두 글자짜리 제목이 모서리와 가운데 사이에 있어도 찾아낸다", () => {
    place([element("h2", "강의"), new DOMRect(16, 671, 33, 32)]);
    expect(coversReading(card, spot)).toBe(true);
  });

  it("작은 글 한 줄이 가운데를 지나가도 찾아낸다", () => {
    place([element("span", "초급"), new DOMRect(150, 686, 34, 17)]);
    expect(coversReading(card, spot)).toBe(true);
  });

  it("그림만 있거나 빈자리면 서도 된다", () => {
    place([element("img"), new DOMRect(0, 600, 375, 200)]);
    expect(coversReading(card, spot)).toBe(false);
    place();
    expect(coversReading(card, spot)).toBe(false);
  });

  it("카드 자신의 글은 세지 않는다", () => {
    const label = element("p", "6개월 무료");
    card.append(label);
    place([label, spot]);
    expect(coversReading(card, spot)).toBe(false);
  });
});
