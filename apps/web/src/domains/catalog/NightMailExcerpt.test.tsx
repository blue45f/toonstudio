// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { NightMailExcerpt } from "./NightMailExcerpt";

const settings = vi.hoisted(() => ({ save: false, en: false }));
vi.mock("@/shared/lib/use-save-data", () => ({ useSaveData: () => settings.save }));
vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({
  useBilingual: () => (ko: string, en: string) => settings.en ? en : ko,
}));

afterEach(() => {
  cleanup();
  settings.save = false;
  settings.en = false;
});

function openPreview() {
  render(<MemoryRouter initialEntries={["/discover"]}><NightMailExcerpt /></MemoryRouter>);
  const book = screen.getByRole("group");
  const trigger = book.querySelector("summary");
  if (!trigger) throw new Error("예시 웹툰을 펼칠 단추가 필요해요.");
  expect(book.querySelector("img")).toBeNull();
  fireEvent.click(trigger);
  return { book, trigger };
}

describe("작품 찾기에서 연재 실습으로 가는 세 컷", () => {
  it("펼치기 전에는 원화를 받지 않고, 한 컷이 빠져도 이야기를 읽고 검수로 갈 수 있다", async () => {
    const { book, trigger } = openPreview();
    const panels = await within(book).findAllByRole("img");
    expect(panels.map((img) => img.getAttribute("src"))).toEqual([
      "/brand/ink-tide/night-mail-11.jpg",
      "/brand/production-covers-20261009/night-mail-carrier-cover.webp",
      "/brand/ink-tide/night-mail-13.jpg",
    ]);
    fireEvent.error(within(book).getByRole("img", { name: /자전거/u }));
    expect(within(book).getAllByRole("img")).toHaveLength(2);
    expect(within(book).getByText(/자전거를 탄 우편배달부/u)).toBeTruthy();
    expect(within(book).getByText(/받는 사람도/u)).toBeTruthy();
    const review = within(book).getByRole("link", { name: "12화 검수 연습하기" });
    expect(review.getAttribute("href")).toBe("/production/projects/sample-project/episodes/episode-12");
    review.focus();
    fireEvent.keyDown(review, { key: "Escape", isComposing: true });
    expect(book.hasAttribute("open")).toBe(true);
    fireEvent.keyDown(review, { key: "Escape" });
    await waitFor(() => expect(book.querySelector("img")).toBeNull());
    expect(document.activeElement).toBe(trigger);
  });

  it("데이터 절약을 켜면 그림을 받지 않고 영문 장면과 대사로 읽는다", async () => {
    settings.save = true;
    settings.en = true;
    const { book, trigger } = openPreview();
    expect(await within(book).findByText(/Blue ink spreads/u)).toBeTruthy();
    expect(book.querySelectorAll("figcaption")).toHaveLength(3);
    expect(book.querySelector("img")).toBeNull();
    expect(book.textContent).not.toMatch(/[가-힣]/u);
    fireEvent.click(within(book).getByRole("button", { name: "Close" }));
    expect(book.hasAttribute("open")).toBe(false);
    expect(document.activeElement).toBe(trigger);
  });
});
