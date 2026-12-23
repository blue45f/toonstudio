// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { returnFocusToClearedSearch } from "./search-clear-focus";

const frames = async (count: number) => {
  for (let index = 0; index < count; index += 1) await new Promise((next) => requestAnimationFrame(next));
};

function mountField(icon = "lucide lucide-x") {
  document.body.innerHTML = `<div><input type="search"><button type="button"><svg class="${icon}"></svg></button></div><a href="#next">다음</a>`;
  const input = document.querySelector("input") as HTMLInputElement;
  const button = document.querySelector("button") as HTMLButtonElement;
  input.value = "벽돌";
  button.focus();
  return { input, button };
}

beforeEach(() => document.addEventListener("click", returnFocusToClearedSearch, true));
afterEach(() => {
  document.removeEventListener("click", returnFocusToClearedSearch, true);
  document.body.innerHTML = "";
});

describe("검색창 지우기 뒤 초점", () => {
  it("단추가 사라지면 검색창이 초점을 받는다", async () => {
    const { input, button } = mountField();
    button.addEventListener("click", () => { input.value = ""; button.remove(); });
    button.click();
    await frames(2);
    expect(document.activeElement).toBe(input);
  });

  it("주소를 바꾸느라 늦게 비워져도 기다렸다가 돌려준다", async () => {
    const { input, button } = mountField();
    button.addEventListener("click", () => setTimeout(() => { input.value = ""; button.remove(); }, 60));
    button.click();
    await frames(12);
    expect(document.activeElement).toBe(input);
  });

  it("글이 남아 있으면(거르기 조각을 뗀 경우) 초점을 옮기지 않는다", async () => {
    const { button } = mountField();
    button.addEventListener("click", () => button.remove());
    button.click();
    await frames(34);
    expect(document.activeElement).toBe(document.body);
  });

  it("화면이 스스로 정한 초점은 빼앗지 않는다", async () => {
    const { input, button } = mountField();
    const link = document.querySelector("a") as HTMLAnchorElement;
    button.addEventListener("click", () => { input.value = ""; button.remove(); link.focus(); });
    button.click();
    await frames(3);
    expect(document.activeElement).toBe(link);
  });

  it("×가 아닌 단추에는 끼어들지 않는다", async () => {
    const { input, button } = mountField("lucide lucide-search");
    button.addEventListener("click", () => { input.value = ""; button.remove(); });
    button.click();
    await frames(3);
    expect(document.activeElement).toBe(document.body);
  });

  it("지우기를 따로 둔 검색창에서는 브라우저의 ×를 숨긴다", () => {
    const css = readFileSync(resolve("apps/web/src/app/styles/sitewide-visual-ux.css"), "utf8");
    expect(css).toMatch(/input\[type="search"\]:has\(~ \* \.lucide-x\)::-webkit-search-cancel-button,[^}]+display: none;/u);
  });

  it("칸에 담은 검색창은 안쪽 초점 테두리를 끄는 만큼 칸이 대신 그린다", () => {
    const css = readFileSync(resolve("apps/web/src/app/styles/sitewide-visual-ux.css"), "utf8");
    const frame = /:is\(\s*\[class\*="focus-within:"\],[^)]+\) \{\s*(&:has[^}]+\})\s*& >[^}]+\}\s*(& >[^}]+\})/u.exec(css);
    expect(frame?.[1]).toContain("outline: var(--site-focus-ring-width) solid var(--color-focus-ring);");
    expect(frame?.[2]).toContain('& > input[type="search"]:focus-visible { outline: none; }');
  });
});
