import { fireEvent, screen, within } from "@testing-library/react";

function openMenu(button: HTMLElement): HTMLElement {
  fireEvent.keyDown(button, { key: "Enter" });
  return screen.getByRole("menu");
}

/** 쪽 머리의 더보기를 열고 그 안의 항목을 찾는다. */
export function openMoreItem(name: string | RegExp): HTMLElement {
  const menu = screen.queryByRole("menu") ?? openMenu(screen.getByRole("button", { name: /^(더보기|More)$/u }));
  return within(menu).getByRole("menuitem", { name });
}

/** 그림 귀퉁이의 문서 바꾸기를 열어 이웃 문서 목록을 돌려준다. */
export function openDocumentSwitch(): HTMLElement {
  const nav = screen.getByRole("navigation", { name: /^(기술 문서|Engineering documents)$/u });
  return openMenu(within(nav).getByRole("button"));
}

/** 접기 문서의 `<details>`. 제목이 든 구역의 id로 찾는다. */
export function foldOf(id: string): HTMLDetailsElement {
  const details = document.getElementById(id)?.querySelector("details");
  if (!details) throw new Error(`접기가 없습니다: ${id}`);
  return details;
}

/** 찾기 줄의 거르기 칸을 연다. 이미 열려 있으면 그대로 둔다. */
export function openFilters(): void {
  const button = screen.getByRole("button", { name: /^(거르기|Filter)$/u });
  if (button.getAttribute("aria-expanded") !== "true") fireEvent.click(button);
}
