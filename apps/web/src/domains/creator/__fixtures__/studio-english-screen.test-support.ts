/** 영어 화면 시험이 함께 쓰는 도구. 보이는 글자와 읽어 주는 이름에 남은 한글을 모은다. */
import { act } from "@testing-library/react";

import { useI18n } from "@/shared/lib/i18n";

const HANGUL = /[ㄱ-ㆎ가-힣]/u;
const SPOKEN_ATTRIBUTES = [
  "aria-label", "aria-description", "aria-roledescription", "aria-valuetext", "title", "placeholder", "alt", "label",
] as const;

export function showStudioIn(lang: "ko" | "en"): void {
  act(() => useI18n.getState().setLang(lang));
}

/** 남은 한글이 없으면 빈 목록이다. 작가가 쓴 글은 가려내지 못하므로 시험의 작품 이름과 대사는 영어로 둔다. */
export function hangulOnScreen(root: Element): string[] {
  const elements = [root, ...root.querySelectorAll("*")];
  const texts = elements.flatMap((element) =>
    [...element.childNodes].filter(({ nodeType }) => nodeType === Node.TEXT_NODE).map(({ textContent }) => textContent ?? ""));
  const spoken = elements.flatMap((element) => SPOKEN_ATTRIBUTES.map((name) => element.getAttribute(name) ?? ""));
  return [...new Set([...texts, ...spoken].map((text) => text.trim()).filter((text) => HANGUL.test(text)))];
}
