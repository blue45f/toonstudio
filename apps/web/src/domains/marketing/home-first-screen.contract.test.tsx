// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { cleanup, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { ReferenceCreatorDashboard } from "./ReferenceCreatorDashboard";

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

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
});

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: initialLanguage });
});

describe("홈(/) 첫 화면 1결정 계약", () => {
  it("홈(/)은 1개의 주 행동(그리기)과 3장의 시각 카드를 유지하고 베타 0원 고지를 보존한다", () => {
    const { container } = render(
      <MemoryRouter initialEntries={["/"]}>
        <ReferenceCreatorDashboard />
      </MemoryRouter>,
    );

    const dashboard = container.querySelector<HTMLElement>('[data-first-screen-decision="home"]');
    expect(dashboard).not.toBeNull();
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);

    const hero = container.querySelector<HTMLElement>('[data-home-band="hero"]');
    expect(hero?.querySelectorAll('[data-tone="fill"]')).toHaveLength(1);
    expect(hero?.querySelector('[data-primary-decision="draw"]')).not.toBeNull();
    expect(screen.getByText("베타 운영 중 · 지금은 결제 없음 · 1인 개발")).toBeTruthy();

    const startBand = container.querySelector<HTMLElement>('[data-home-band="start"]');
    expect(startBand?.getAttribute("data-first-screen-cards")).toBe("3");
    const cards = within(startBand!).getAllByRole("link");
    expect(cards.length).toBeLessThanOrEqual(3);
    expect(cards).toHaveLength(3);
  });

  it("수정된 홈 CSS는 원시 색·보라(270~320°)·transition: all·backdrop-filter 0건이며 감속·고대비 가드를 갖춘다", () => {
    for (const file of [
      "apps/web/src/domains/marketing/home-scene-reel/home-cover.css",
      "apps/web/src/domains/marketing/home-bands/home-bands.css",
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
