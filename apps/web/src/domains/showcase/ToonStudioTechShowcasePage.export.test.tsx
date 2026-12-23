// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  REMOTION_CODE_RECIPES,
  TECH_ARCHITECTURE_CARDS,
  probeBrowserNextGenWebApis,
} from "./modern-tech-showcase-data";
import {
  buildTechShowcaseCsv,
  parseTechShowcaseRecipeParam,
  parseTechShowcaseTabParam,
} from "./tech-showcase-csv";
import { ToonStudioTechShowcasePage } from "./ToonStudioTechShowcasePage";

import { useI18n } from "@/shared/lib/i18n";

describe("ToonStudioTechShowcasePage CSV & URL sync", () => {
  beforeEach(() => {
    useI18n.getState().setLang("ko");
  });

  afterEach(() => {
    cleanup();
    useI18n.getState().setLang("ko");
  });

  it("parses valid tab and recipe params with safe defaults", () => {
    expect(parseTechShowcaseTabParam("remotion")).toBe("remotion");
    expect(parseTechShowcaseTabParam("unknown-tab")).toBe("architecture");
    expect(parseTechShowcaseTabParam(null)).toBe("architecture");

    const secondRecipe = REMOTION_CODE_RECIPES[1]?.id ?? REMOTION_CODE_RECIPES[0]!.id;
    expect(parseTechShowcaseRecipeParam(secondRecipe)).toBe(secondRecipe);
    expect(parseTechShowcaseRecipeParam("non-existent")).toBe(REMOTION_CODE_RECIPES[0]!.id);
  });

  it("builds UTF-8 BOM CSV with formula injection neutralization", () => {
    const probe = probeBrowserNextGenWebApis();
    const injectedCards = [
      {
        ...TECH_ARCHITECTURE_CARDS[0]!,
        title: { ko: "=SUM(1,2)", en: "@IMPORTXML()" },
      },
    ];
    const koCsv = buildTechShowcaseCsv(injectedCards, probe.items, "ko");
    expect(koCsv.startsWith("\uFEFF")).toBe(true);
    expect(koCsv).toContain("'=SUM(1,2)");

    const enCsv = buildTechShowcaseCsv(injectedCards, probe.items, "en");
    expect(enCsv.startsWith("\uFEFF")).toBe(true);
    expect(enCsv).toContain("'@IMPORTXML()");
    expect(enCsv).not.toMatch(/[\uAC00-\uD7A3]/u);
  });

  it("renders deep-linked tab and keeps zero Hangul in English mode", () => {
    useI18n.getState().setLang("en");
    render(
      <MemoryRouter initialEntries={["/tech?tab=remotion"]}>
        <ToonStudioTechShowcasePage />
      </MemoryRouter>,
    );

    const root = screen.getByTestId("tech-showcase-page");
    expect(screen.getByTestId("tech-panel-remotion")).toBeTruthy();
    fireEvent.keyDown(screen.getByRole("button", { name: "More" }), { key: "Enter" });
    const menu = screen.getByRole("menu");
    for (const name of ["Copy showcase link", "Export tech CSV", "High contrast"]) expect(within(menu).getByText(name)).toBeTruthy();
    expect(menu.textContent ?? "").not.toMatch(/[\uAC00-\uD7A3]/u);
    const createUrl = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:tech-csv");
    const saved = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    fireEvent.click(within(menu).getByText("Export tech CSV"));
    expect(createUrl).toHaveBeenCalledTimes(1);
    expect(saved).toHaveBeenCalledTimes(1);
    createUrl.mockRestore();
    saved.mockRestore();
    expect(root.textContent ?? "").not.toMatch(/[\uAC00-\uD7A3]/u);

    fireEvent.click(screen.getByTestId("tech-tab-ai-skills"));
    expect(screen.getByTestId("tech-panel-ai-skills")).toBeTruthy();
  });
});
