// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { studioProjectFormatFromLegacy } from "../project/project-format-catalog";
import { StudioProjectLibraryFastStartStrip } from "./StudioProjectLibraryFastStartStrip";

beforeEach(() => useI18n.setState({ lang: "ko" }));
afterEach(() => {
  cleanup();
  useI18n.setState({ lang: "ko" });
});

describe("StudioProjectLibraryFastStartStrip", () => {
  it.each([
    ["ko", "작업 시작 방식", ["세로 웹툰", "4컷 만화", "3D 장면", "파일 열기"]],
    ["en", "Ways to start creating", ["Webtoon", "4-panel", "3D scene", "Open file"]],
  ] as const)("%s 사용자가 결과를 보고 네 가지 시작 경로를 그림으로 고른다", (language, name, labels) => {
    useI18n.setState({ lang: language });
    render(
      <MemoryRouter>
        <StudioProjectLibraryFastStartStrip />
      </MemoryRouter>,
    );

    const nav = screen.getByRole("navigation", { name });
    expect(nav.getAttribute("data-studio-fast-start-strip")).toBe("true");

    const expectedRoutes = [
      "/studio/new?kind=webtoon&template=webtoon-vertical",
      "/studio/new?kind=four-cut&template=four-cut-classic",
      "/studio/bg3d",
      "/studio/import",
    ] as const;
    const expectedArt = ["scroll", "four-cut", "stage", "import"] as const;

    expect(screen.getAllByRole("link")).toHaveLength(4);
    labels.forEach((label, index) => {
      const link = screen.getByRole("link", { name: new RegExp(`^${label}\\. `, "u") });
      const href = expectedRoutes[index];
      expect(link.getAttribute("href")).toBe(href);
      expect(link.querySelector("img")?.getAttribute("src")).toBe(`/brand/ink-tide/formats/${expectedArt[index]}.webp`);
      // 눈에 보이는 글은 이름뿐이고, 설명은 화면 읽기 이름에만 있다.
      expect(link.textContent).toBe(label);
      expect(link.className).toContain("min-h-11");
    });
    expect(studioProjectFormatFromLegacy("four-cut", "four-cut-classic")).toBe("cuttoon");
    expect(nav.textContent).not.toMatch(/WEBGPU|무손실|lossless|1초|1-second|800×/iu);
    // 의미 그림과 짧은 이름이 하나의 목적지이며, 그림은 중복 낭독하지 않는다.
    expect(nav.querySelectorAll("img")).toHaveLength(4);
    expect([...nav.querySelectorAll("[data-visual-purpose]")].map((art) => art.getAttribute("data-visual-purpose")))
      .toEqual(["create", "storyboard", "spatial", "recovery"]);
    expect([...nav.querySelectorAll("img")].every((image) => image.alt === "")).toBe(true);
    expect(nav.querySelector("[data-spectrum-domain]")).toBeNull();
    // 가져오기 화면이 받지 않는 형식(.clip)을 약속하지 않는다.
    expect(nav.textContent).not.toMatch(/CLIP|클튜/u);
  });
});
