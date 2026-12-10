// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ComponentProps, ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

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

describe("LibraryPage 공개 추천 리스트·감상 일기 건수 배지·서재 탭 주소 복사", () => {
  it("44px(min-h-11) 빠른 동선 링크와 일기 개수 배지를 표시하고 현재 탭 주소를 복사한다", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });

    render(
      <MemoryRouter initialEntries={["/library?tab=collections"]}>
        <LibraryPage />
      </MemoryRouter>,
    );

    const listsLink = screen.getByTestId("library-collections-link");
    const diaryLink = screen.getByTestId("library-quick-diary-link");
    const copyBtn = screen.getByTestId("library-copy-tab-link");

    expect(listsLink.className).toContain("min-h-11");
    expect(listsLink.getAttribute("href")).toBe("/library?tab=collections");
    expect(diaryLink.className).toContain("min-h-11");
    expect(diaryLink.getAttribute("href")).toBe("/library?tab=diary");
    expect(diaryLink.textContent).toContain("2");
    expect(copyBtn.className).toContain("min-h-11");

    fireEvent.click(copyBtn);
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledTimes(1);
    });
    expect(String(writeText.mock.calls[0]?.[0])).toContain("/library?tab=collections");
    expect(copyBtn.textContent).toContain("서재 주소 복사됨");
  });

  it("영어(en) 로케일에서 빠른 동선 바에 한글이 남지 않는다", () => {
    mocks.locale = "en";
    render(
      <MemoryRouter initialEntries={["/library"]}>
        <LibraryPage />
      </MemoryRouter>,
    );

    expect(screen.getByTestId("library-quick-actions").textContent).not.toMatch(/[가-힣]/u);
  });
});
