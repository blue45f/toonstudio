import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { fireEvent, screen, within } from "@testing-library/react";
import { expect } from "vitest";

const SCENE_CSS = readFileSync(resolve(process.cwd(), "apps/web/src/shared/components/scene/scene.css"), "utf8");

/** 쪽 머리의 더보기를 열고 항목 하나를 돌려준다. 항목의 누르는 자리가 44px인지도 함께 본다. */
export function openMoreItem(name: string | RegExp): HTMLElement {
  fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
  const item = screen.getByRole("menuitem", { name });
  expect(item.className).toContain("more-menu__item");
  expect(SCENE_CSS).toMatch(/\.more-menu__item \{[^}]*min-block-size: 2\.75rem;/u);
  return item;
}

/** 그림 귀퉁이의 이름표를 열어 이웃 학습 화면 목록을 돌려준다. */
export function openLearnNeighbors() {
  fireEvent.keyDown(screen.getByRole("button", { name: /학습 메뉴$/u }), { key: "Enter" });
  const menus = screen.getAllByRole("menu");
  expect(menus).toHaveLength(1);
  return within(menus[0]);
}

export function currentHrefs(menu: ReturnType<typeof openLearnNeighbors>): (string | null)[] {
  return menu.getAllByRole("menuitem")
    .filter((item) => item.getAttribute("aria-current") === "page")
    .map((item) => item.getAttribute("href"));
}

/** 그림 귀퉁이의 소개 단추를 연다. */
export function openPageExtras() {
  fireEvent.click(screen.getByRole("button", { name: "소개·소리·숫자" }));
}
