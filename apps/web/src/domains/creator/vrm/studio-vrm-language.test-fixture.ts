import { act } from "@testing-library/react";

import { useI18n } from "@/shared/lib/i18n";

/** 화면에 보이거나 읽어 주는 글 가운데 한글이 든 것. 고른 언어로 모두 바뀌었는지 볼 때 쓴다. */
export function hangulTexts(root: Element): string[] {
  const texts = [...root.querySelectorAll("*"), root].flatMap((node) => [
    ...[...node.childNodes].filter((child) => child.nodeType === Node.TEXT_NODE).map((child) => child.textContent ?? ""),
    ...["title", "aria-label", "placeholder", "alt"].map((name) => node.getAttribute(name) ?? ""),
  ]);
  return [...new Set(texts.map((text) => text.trim()).filter((text) => /[가-힣]/u.test(text)))];
}

export function setTestLanguage(lang: string): void {
  act(() => useI18n.setState({ lang }));
}
