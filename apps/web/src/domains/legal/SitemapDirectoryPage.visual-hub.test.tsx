// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { SitemapDirectoryPage } from "./SitemapDirectoryPage";

vi.mock("./SiteDirectorySearch", () => ({
  SiteDirectorySearch: () => <div data-testid="mock-directory-search" />,
}));
vi.mock("./SiteDirectoryPersonalized", () => ({
  SiteDirectoryPersonalized: () => <div data-testid="mock-directory-personalized" />,
}));

const HANGUL = /[가-힣]/u;

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: "ko" });
});

describe("SitemapDirectoryPage visual hub", () => {
  it("renders three journey cards, 6-step preview strip, and zero nested details", () => {
    const { container } = render(
      <MemoryRouter initialEntries={["/sitemap/all"]}>
        <SitemapDirectoryPage />
      </MemoryRouter>,
    );

    const hub = screen.getByRole("region", { name: "세 가지 여정으로 바로 시작" });
    expect(within(hub).getByText("만들기")).toBeTruthy();
    expect(within(hub).getByText("보기")).toBeTruthy();
    expect(within(hub).getByText("함께하기")).toBeTruthy();
    expect(within(hub).getByRole("link", { name: /만들기/u }).getAttribute("href")).toBe("/create");
    expect(within(hub).getByRole("link", { name: /보기/u }).getAttribute("href")).toBe("/product-tour");
    expect(within(hub).getByRole("link", { name: /함께하기/u }).getAttribute("href")).toBe("/community");

    const strip = within(hub).getByRole("list", { name: "단계별 그림 미리보기" });
    const images = strip.querySelectorAll("img");
    expect(images).toHaveLength(6);
    for (const img of images) {
      expect(img.getAttribute("width")).toBeTruthy();
      expect(img.getAttribute("height")).toBeTruthy();
      expect(img.className).toContain("object-cover");
    }

    expect(container.querySelectorAll("details details")).toHaveLength(0);
    expect(container.querySelector('details[data-testid="sitemap-pipeline-group"]')?.hasAttribute("open")).toBe(false);

    fireEvent.error(images[0]!);
    expect(strip.querySelectorAll("img")).toHaveLength(5);
  });

  it("renders zero Hangul inside the visual hub when English is active", () => {
    useI18n.setState({ lang: "en" });
    render(
      <MemoryRouter initialEntries={["/sitemap/all"]}>
        <SitemapDirectoryPage />
      </MemoryRouter>,
    );

    const hub = screen.getByRole("region", { name: "Start in three journeys" });
    const attrs = [...hub.querySelectorAll("img, a, ol")]
      .flatMap((el) => [el.getAttribute("alt"), el.getAttribute("aria-label")])
      .filter((value): value is string => Boolean(value));
    expect(HANGUL.test(`${hub.textContent ?? ""} ${attrs.join(" ")}`)).toBe(false);
  });
});
