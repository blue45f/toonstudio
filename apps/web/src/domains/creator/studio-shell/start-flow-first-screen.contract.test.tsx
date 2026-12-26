// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { CharacterShaperLandingPage } from "../CharacterSculptLandingPage";
import { CreateStartPage } from "../CreateStartPage";
import { StudioModeProjectCreatePage } from "./StudioModeProjectCreatePage";
import { StudioNewIntegratedPage } from "./StudioNewIntegratedPage";

vi.mock("../character-platform/sculpt-workspace/character-sculpt-entry", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../character-platform/sculpt-workspace/character-sculpt-entry")>()),
  probeCharacterShaperWebGl: vi.fn(() => "supported"),
}));

const ROOT = process.cwd();
const initialLanguage = useI18n.getState().lang;

function readRepo(relativePath: string): string {
  return readFileSync(resolve(ROOT, relativePath), "utf8");
}

function stripComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//gu, "");
}

function extractOklchHues(css: string): number[] {
  const hues: number[] = [];
  for (const match of css.matchAll(/oklch\(\s*[0-9.]+\s+[0-9.]+\s+([0-9.]+)/gu)) {
    const hue = Number.parseFloat(match[1] ?? "");
    if (Number.isFinite(hue)) hues.push(hue);
  }
  return hues;
}

/** 닫힌 <details> 본문이나 hidden 패널 안의 요소를 제외한 첫 화면 상호작용 컨트롤 수를 센다. */
function countFirstScreenControls(root: HTMLElement): number {
  const candidates = root.querySelectorAll<HTMLElement>("button, a[href], input, select, textarea, summary");
  let count = 0;
  for (const el of candidates) {
    if (el.closest("[hidden]")) continue;
    if (el.closest('.page-extras__panel[data-open="false"]')) continue;
    const parentDetails = el.closest("details");
    if (parentDetails && !parentDetails.open) {
      const isOwnSummary = el.tagName === "SUMMARY" && el.parentElement === parentDetails;
      if (!isOwnSummary) continue;
    }
    count += 1;
  }
  return count;
}

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  useI18n.setState({ lang: "ko" });
});

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: initialLanguage });
  window.localStorage.clear();
  window.sessionStorage.clear();
});

describe("새 원고 시작(/studio/new · /create · /character) 첫 화면 예산 계약", () => {
  it("/studio/new 첫 화면은 형식 카드 3종·주 CTA 바로 그리기 1개·컨트롤 <=9·닫힌 단일 깊이 직접 고르기만 노출한다", () => {
    const { container } = render(
      <MemoryRouter initialEntries={["/studio/new"]}>
        <StudioNewIntegratedPage />
      </MemoryRouter>,
    );

    const page = container.querySelector<HTMLElement>('[data-first-screen-decision="studio-new"]');
    expect(page).not.toBeNull();
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);

    // 주 CTA 1개("바로 그리기")
    const fillCtas = page!.querySelectorAll('[data-tone="fill"]');
    expect(fillCtas).toHaveLength(1);
    expect(fillCtas[0]?.getAttribute("data-primary-decision")).toBe("start-draw");
    expect(fillCtas[0]?.textContent?.trim()).toBe("바로 그리기");

    // 시각 카드/선택지 3종(세로 웹툰 · 4컷 SNS · 출판 페이지)
    const stage = page!.querySelector<HTMLElement>('[data-first-screen-cards="3"]');
    expect(stage).not.toBeNull();
    const cards = within(stage!).getAllByRole("button");
    expect(cards).toHaveLength(3);
    expect(cards.map((card) => card.querySelector(".studio-shape__label")?.textContent)).toEqual([
      "세로 웹툰",
      "4컷 SNS",
      "출판 페이지",
    ]);

    // 첫 화면 상호작용 컨트롤 <= 9 (3 카드 + 1 주 CTA + 1 직접 고르기 summary = 5)
    expect(countFirstScreenControls(page!)).toBeLessThanOrEqual(9);
    expect(countFirstScreenControls(page!)).toBe(5);

    // 닫힌 단일 깊이 <details>("직접 고르기") 및 중첩 <details> 0건
    const disclosures = page!.querySelectorAll<HTMLDetailsElement>("details");
    expect(disclosures).toHaveLength(1);
    expect(disclosures[0]?.open).toBe(false);
    expect(page!.querySelectorAll("details details")).toHaveLength(0);
  });

  it("/studio/new?mode=custom 1단계도 핵심 형식 3종·주 CTA 바로 그리기 1개·닫힌 단일 깊이 직접 고르기를 따른다", () => {
    const { container } = render(
      <MemoryRouter initialEntries={["/studio/new?mode=custom"]}>
        <StudioModeProjectCreatePage />
      </MemoryRouter>,
    );

    const primaryGrid = container.querySelector<HTMLElement>('[data-first-screen-cards="3"]');
    expect(primaryGrid).not.toBeNull();
    expect(primaryGrid!.querySelectorAll("[data-studio-create-format]")).toHaveLength(3);

    const drawCta = container.querySelector<HTMLButtonElement>('[data-primary-decision="start-draw"]');
    expect(drawCta).not.toBeNull();
    expect(drawCta?.textContent?.trim()).toBe("바로 그리기");

    const manualDisclosure = container.querySelector<HTMLDetailsElement>("[data-studio-auxiliary-workspaces]");
    expect(manualDisclosure?.open).toBe(false);
    expect(manualDisclosure?.querySelector("summary")?.textContent).toContain("직접 고르기");
    expect(container.querySelectorAll("details details")).toHaveLength(0);
  });

  it("/create는 감사 우선 게이트 기준(주 CTA 1·카드 2<=3·컨트롤 <=9·초기 닫힌 접힘)을 이미 충족한다", () => {
    const { container } = render(
      <MemoryRouter initialEntries={["/create"]}>
        <CreateStartPage />
      </MemoryRouter>,
    );

    const guide = screen.getByTestId("create-start-persona-guide");
    expect(guide.querySelectorAll(":scope > article")).toHaveLength(2);
    expect(within(guide).getAllByRole("button")).toHaveLength(1);
    expect(countFirstScreenControls(container)).toBeLessThanOrEqual(9);
    expect(container.querySelectorAll("details details")).toHaveLength(0);
    for (const disclosure of container.querySelectorAll<HTMLDetailsElement>("details")) {
      expect(disclosure.open).toBe(false);
    }
  });

  it("대체 페이지 /character(/studio/assets/characters/new)는 주 CTA 1·시각 카드 3·컨트롤 <=9·단일 깊이 접힘(중첩 0)을 만족한다", () => {
    const { container } = render(
      <MemoryRouter initialEntries={["/studio/assets/characters/new"]}>
        <CharacterShaperLandingPage />
      </MemoryRouter>,
    );

    const page = container.querySelector<HTMLElement>('[data-first-screen-decision="character"]');
    expect(page).not.toBeNull();
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);

    // 주 CTA 1개("샘플로 시작")
    const primaryCtas = page!.querySelectorAll('[data-character-shaper-start="hero"][data-tone="fill"]');
    expect(primaryCtas).toHaveLength(1);

    // 3단계 시각 카드 <= 3
    const steps = page!.querySelector<HTMLElement>('[data-first-screen-cards="3"]');
    expect(steps).not.toBeNull();
    expect(within(steps!).getAllByRole("listitem")).toHaveLength(3);

    // 첫 화면 상호작용 컨트롤 <= 9
    expect(countFirstScreenControls(page!)).toBeLessThanOrEqual(9);

    // 모든 하단 <details>는 기본 닫힘이며, 열어도 중첩 <details>가 0건이다.
    const disclosures = [
      screen.getByTestId("character-shaper-guide-disclosure") as HTMLDetailsElement,
      screen.getByTestId("character-shaper-faq-disclosure") as HTMLDetailsElement,
      screen.getByTestId("studio-character-shaper-unified-disclosure") as HTMLDetailsElement,
    ];
    for (const disclosure of disclosures) {
      expect(disclosure.open).toBe(false);
    }
    expect(page!.querySelectorAll("details details")).toHaveLength(0);

    // 사용법·FAQ를 열어도 중첩 <details>가 0건이어야 한다.
    disclosures[0]!.open = true;
    fireEvent(disclosures[0]!, new Event("toggle"));
    disclosures[1]!.open = true;
    fireEvent(disclosures[1]!, new Event("toggle"));
    expect(page!.querySelectorAll("details details")).toHaveLength(0);

    // 영어 모드에 한글이 남지 않는다.
    cleanup();
    useI18n.setState({ lang: "en" });
    const enView = render(
      <MemoryRouter initialEntries={["/studio/assets/characters/new"]}>
        <CharacterShaperLandingPage />
      </MemoryRouter>,
    );
    expect(enView.container.textContent).not.toMatch(/[가-힣]/u);
  });

  it("수정한 시작 화면 CSS는 원시 색·보라(270~320°)·transition: all·backdrop-filter 0건이며 감속·고대비 가드를 갖춘다", () => {
    for (const file of [
      "apps/web/src/domains/creator/studio-shell/studio-shape-picker.css",
      "apps/web/src/domains/creator/studio-shell/studio-create-focused-flow.css",
    ]) {
      const css = stripComments(readRepo(file));
      expect(css.match(/#[0-9a-fA-F]{3,8}\b/gu) ?? [], `${file} raw hex`).toEqual([]);
      expect(css.match(/\b(?:rgba?|hsla?)\s*\(/gu) ?? [], `${file} rgb/hsl`).toEqual([]);
      expect(css.match(/transition(?:-property)?\s*:\s*[^;]*\ball\b/gu) ?? [], `${file} transition: all`).toEqual([]);
      expect(css.match(/backdrop-filter\s*:/gu) ?? [], `${file} backdrop-filter`).toEqual([]);
      expect(extractOklchHues(css).filter((hue) => hue >= 270 && hue <= 320), `${file} violet hues`).toEqual([]);
      expect(css, `${file} reduced motion`).toContain("@media (prefers-reduced-motion: reduce)");
      expect(css, `${file} forced colors`).toContain("@media (forced-colors: active)");
    }
  });
});
