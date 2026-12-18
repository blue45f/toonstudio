// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { CreatorHomeNavigation } from "../CreatorHomeNavigation";
import { FeaturesOverviewPage } from "../FeaturesOverviewPage";
import { StudioFeatureAtlasMenu } from "./StudioFeatureAtlasMenu";
import { ALL_ATLAS_FEATURES, FEATURE_ATLAS_DOMAINS } from "./flagship-showcase-data";

const initialLang = useI18n.getState().lang;

beforeEach(() => {
  vi.restoreAllMocks();
  useI18n.setState({ lang: "ko" });
});

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: initialLang });
  vi.unstubAllGlobals();
});

describe("StudioFeatureAtlasMenu — 6대 영역 × 24개 핵심 기능 아틀라스", () => {
  it("1클릭 열기·검색·영역 필터·Escape 닫기 및 트리거 포커스 복원을 보장한다", () => {
    render(
      <MemoryRouter>
        <StudioFeatureAtlasMenu variant="page" />
      </MemoryRouter>,
    );

    expect(FEATURE_ATLAS_DOMAINS).toHaveLength(6);
    expect(ALL_ATLAS_FEATURES).toHaveLength(24);

    const trigger = screen.getByTestId("feature-atlas-trigger");
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByRole("dialog")).toBeNull();

    // 1클릭 열기 -> 검색창 자동 포커스
    fireEvent.click(trigger);
    const dialog = screen.getByRole("dialog");
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    const searchInput = within(dialog).getByTestId("feature-atlas-search");
    expect(document.activeElement).toBe(searchInput);

    // 24개 기능 링크와 필수 딥링크 6종 확인
    const links = within(dialog).getAllByRole("link");
    expect(links).toHaveLength(24);
    const hrefSet = new Set(links.map((el) => el.getAttribute("href")));
    for (const requiredHref of ["/studio/canvas", "/create", "/tech", "/compare/studio", "/features", "/learn/classroom"]) {
      expect(hrefSet.has(requiredHref), requiredHref).toBe(true);
    }

    // 실시간 검색 필터
    fireEvent.change(searchInput, { target: { value: "쿠벨카" } });
    expect(within(dialog).getAllByRole("link")).toHaveLength(1);
    expect(within(dialog).getByText("쿠벨카-문크 광학 수채")).toBeTruthy();

    // 결과 없음 상태 및 초기화
    fireEvent.change(searchInput, { target: { value: "zzzz-no-match" } });
    expect(within(dialog).getByTestId("feature-atlas-empty")).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "검색 초기화" }));
    expect(within(dialog).getAllByRole("link")).toHaveLength(24);

    // Escape 닫기 + 트리거 포커스 복원
    expect(trigger.hasAttribute("inert")).toBe(true);
    fireEvent.keyDown(searchInput, { key: "Escape" });
    expect(trigger.hasAttribute("inert")).toBe(false);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(trigger);
  });

  it("CreatorHomeNavigation과 FeaturesOverviewPage에서 기존 계약을 보존하며 1클릭 아틀라스를 제공한다", () => {
    const { unmount } = render(
      <MemoryRouter>
        <CreatorHomeNavigation locale="ko" />
      </MemoryRouter>,
    );
    expect(document.querySelectorAll(".ch-jump-links a")).toHaveLength(4);
    fireEvent.click(screen.getByTestId("feature-atlas-trigger"));
    expect(screen.getByRole("dialog")).toBeTruthy();
    unmount();

    render(
      <MemoryRouter>
        <FeaturesOverviewPage />
      </MemoryRouter>,
    );
    const trigger = screen.getByTestId("feature-atlas-trigger");
    fireEvent.click(trigger);
    expect(screen.getByRole("dialog")).toBeTruthy();
  });
});

describe("기능 아틀라스 다국어(KO/EN)와 디자인·경계 위생", () => {
  it("영어 모드에서는 기능 아틀라스 전체에 한글이 0건이다", () => {
    useI18n.setState({ lang: "en" });
    render(
      <MemoryRouter>
        <StudioFeatureAtlasMenu variant="page" />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByTestId("feature-atlas-trigger"));
    const dialog = screen.getByRole("dialog");
    expect(dialog.textContent).not.toMatch(/[가-힣]/u);
    for (const el of dialog.querySelectorAll("[aria-label], [placeholder]")) {
      expect(`${el.getAttribute("aria-label") ?? ""}${el.getAttribute("placeholder") ?? ""}`).not.toMatch(/[가-힣]/u);
    }
  });

  it("원시 hex/rgb/hsl 0건 · 줄 수 상한 · 비공개 creator import 0건 · '신규' 배지 0건 계약을 지킨다", () => {
    const files = [
      "apps/web/src/domains/marketing/flagship-showcase/StudioFeatureAtlasMenu.tsx",
      "apps/web/src/domains/marketing/flagship-showcase/flagship-showcase-data.ts",
      "apps/web/src/domains/marketing/flagship-showcase/feature-atlas-menu.css",
    ] as const;
    const atlasSrc = readFileSync(files[0], "utf8");
    const atlasCssSrc = readFileSync(files[2], "utf8");
    expect(atlasSrc.split("\n").length).toBeLessThanOrEqual(380);

    for (const file of files) {
      const content = readFileSync(file, "utf8");
      expect(content, `${file} raw hex`).not.toMatch(/#[0-9a-fA-F]{3,8}\b/u);
      expect(content, `${file} raw rgb/hsl`).not.toMatch(/\brgba?\s*\(|\bhsla?\s*\(/u);
      expect(content, `${file} eslint-disable`).not.toContain("eslint-disable");
      expect(content, `${file} private creator import`).not.toMatch(/domains\/creator\/(?!public)/u);
    }

    expect(atlasCssSrc).not.toContain("transition: all");
    expect(atlasCssSrc).not.toContain("transition-all");
    expect(atlasCssSrc).toContain("@media (prefers-reduced-motion: reduce)");
    expect(atlasSrc).not.toMatch(/>\s*신규\s*</u);
  });
});
