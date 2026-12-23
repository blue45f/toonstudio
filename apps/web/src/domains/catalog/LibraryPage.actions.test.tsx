// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ComponentProps, ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useToastStore } from "@/shared/lib/toast-store";

import { LibraryPage } from "./LibraryPage";

const mocks = vi.hoisted(() => ({
  locale: "ko",
  diaryEntries: [{ titleId: "t-1" }, { titleId: "t-2" }],
}));

vi.mock("@/shared/lib/store", () => ({
  useApp: (selector: (state: { userId: string | null }) => unknown) => selector({ userId: "reader-1" }),
}));
vi.mock("@/domains/engagement/public/engagement-store", () => ({
  useEngagement: (selector: (state: { diaryEntries: { titleId: string }[] }) => unknown) =>
    selector({ diaryEntries: mocks.diaryEntries }),
}));
vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({
  useBilingualI18nRevision: () => undefined,
  useBilingual: () => (ko: string, en: string) => (mocks.locale === "en" ? en : ko),
  getActiveI18nLocale: () => mocks.locale,
  translateCurrentStaticSourceText: (_s: string, _l: string, src: string) => src,
}));
vi.mock("@/shared/components/library-view", () => ({
  LibraryView: () => <section aria-label="서재 본문" />,
}));
vi.mock("@/domains/engagement/public/LibraryDiaryTab", () => ({
  LibraryDiaryTab: () => null,
}));
vi.mock("@/shared/components/section", () => ({
  Container: ({ children }: { children: ReactNode }) => <main>{children}</main>,
}));
vi.mock("@/shared/components/my-space-module-chrome", () => ({
  MySpaceModuleChrome: () => <nav aria-label="내 공간" />,
}));
vi.mock("@/shared/components/site-contextual-subnav", () => ({
  SiteContextualSubNav: () => <nav aria-label="관련 탐색" />,
}));
vi.mock("@/shared/navigation/router-link", () => ({
  default: ({ href, children, ...props }: ComponentProps<"a">) => (
    <a href={href} {...props}>{children}</a>
  ),
}));

beforeEach(() => {
  mocks.locale = "ko";
});

afterEach(cleanup);

describe("LibraryPage 더보기 속 컬렉션·감상 일기 건수·서재 탭 주소 복사", () => {
  it("더보기의 빠른 동선과 일기 개수를 표시하고 현재 탭 주소를 복사한다", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });

    render(
      <MemoryRouter initialEntries={["/library?tab=collections"]}>
        <LibraryPage />
      </MemoryRouter>,
    );

    // 빠른 동선은 더보기 한곳에 모였다. 일기 개수는 이름표 곁 숫자로 남는다.
    expect(screen.queryByTestId("library-quick-actions")).toBeNull();
    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    const listsLink = screen.getByRole("menuitem", { name: /내 컬렉션/ });
    const diaryLink = screen.getByRole("menuitem", { name: /감상 일기/ });
    expect(listsLink.getAttribute("href")).toBe("/library?tab=collections");
    expect(diaryLink.getAttribute("href")).toBe("/library?tab=diary");
    expect(diaryLink.textContent).toContain("2");

    fireEvent.click(screen.getByRole("menuitem", { name: "서재 주소 복사" }));
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledTimes(1);
    });
    expect(String(writeText.mock.calls[0]?.[0])).toContain("/library?tab=collections");
    await waitFor(() => {
      expect(useToastStore.getState().toasts.at(-1)).toMatchObject({ message: "서재 주소를 복사했어요", tone: "success" });
    });
  });

  it("영어(en) 로케일에서 더보기 동선에 한글이 남지 않는다", () => {
    mocks.locale = "en";
    render(
      <MemoryRouter initialEntries={["/library"]}>
        <LibraryPage />
      </MemoryRouter>,
    );

    fireEvent.keyDown(screen.getByRole("button", { name: "More" }), { key: "Enter" });
    for (const item of screen.getAllByRole("menuitem")) expect(item.textContent ?? "").not.toMatch(/[가-힣]/u);
  });
});
