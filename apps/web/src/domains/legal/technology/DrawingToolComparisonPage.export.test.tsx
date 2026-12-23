// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";

import {
  buildDrawingToolComparisonCsv,
  parseDrawingFocusToolParam,
} from "./drawing-tool-comparison-csv";
import {
  DRAWING_COMPARISON_CATEGORIES,
  DRAWING_TOOL_PROFILES,
} from "./drawing-tool-comparison-data";
import { DrawingToolComparisonPage } from "./DrawingToolComparisonPage";
import { openMoreItem } from "./engineering-page-test-helpers";

import { useI18n } from "@/shared/lib/i18n";

afterEach(() => {
  cleanup();
  act(() => useI18n.getState().setLang("ko"));
});

describe("DrawingToolComparisonPage CSV & URL tool focus", () => {
  it("parses tool focus param and builds formula-safe UTF-8 BOM CSV", () => {
    expect(parseDrawingFocusToolParam("krita")).toBe("krita");
    expect(parseDrawingFocusToolParam("unknown")).toBe("");

    const injectedCategories = [
      {
        ...DRAWING_COMPARISON_CATEGORIES[0]!,
        title: { ko: "=BRUSH()", en: "@BRUSH()" },
      },
    ];
    const koCsv = buildDrawingToolComparisonCsv(injectedCategories, DRAWING_TOOL_PROFILES, "ko");
    expect(koCsv.startsWith("\uFEFF")).toBe(true);
    expect(koCsv).toContain("'=BRUSH()");

    const enCsv = buildDrawingToolComparisonCsv(injectedCategories, DRAWING_TOOL_PROFILES, "en");
    expect(enCsv).toContain("'@BRUSH()");
    expect(enCsv).not.toMatch(/[가-힣]/u);
  });

  it("hydrates ?tool=krita focus and keeps zero Hangul in English mode", () => {
    act(() => useI18n.getState().setLang("en"));
    const { container } = render(
      <MemoryRouter initialEntries={["/about/technology/drawing-compare?tool=krita"]}>
        <DrawingToolComparisonPage />
      </MemoryRouter>,
    );

    expect(screen.getByTestId("drawing-profile-krita").getAttribute("data-focused")).toBe("true");
    expect(screen.getByTestId("drawing-support-bar-krita").getAttribute("aria-pressed")).toBe("true");
    expect(container.textContent).not.toMatch(/[가-힣]/u);
    expect(openMoreItem("Copy link")).toBeTruthy();
    expect(openMoreItem("Download CSV")).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/[가-힣]/u);
  });
});
