// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { STUDIO_TEMPLATE_CATALOG, studioTemplateById } from "../project/template-catalog";
import { templateCutLayout } from "./studio-template-cut-layouts";
import { StudioTemplateVisualPreview } from "./StudioTemplateVisualPreview";

afterEach(() => {
  cleanup();
});

describe("StudioTemplateVisualPreview", () => {
  it("renders the canonical template composition and navigates pages", () => {
    const template = studioTemplateById("presentation-webtoon-pitch");
    if (!template) throw new Error("pitch template is required");

    const view = render(
      <StudioTemplateVisualPreview
        template={template}
        locale="ko"
        showNavigation
      />,
    );

    const preview = view.container.querySelector(
      '[data-studio-template-preview="presentation-webtoon-pitch"]',
    );
    expect(preview).toBeTruthy();
    expect(preview?.getAttribute("data-template-page-id")).toBe("cover");
    expect(screen.getByText("1. 표지")).toBeTruthy();
    expect(screen.getByText("1/8")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "다음 템플릿 페이지" }));
    expect(preview?.getAttribute("data-template-page-id")).toBe("logline");
    expect(screen.getByText("2. 로그라인")).toBeTruthy();
    expect(screen.getByText("2/8")).toBeTruthy();
  });

  it("exposes a visual surface for every public template", () => {
    const template = studioTemplateById("webtoon-action-sequence");
    if (!template) throw new Error("action template is required");
    const view = render(
      <StudioTemplateVisualPreview template={template} locale="ko" compact />,
    );
    expect(view.container.querySelector("[data-studio-template-preview]")).toBeTruthy();
    expect(view.container.querySelector('[data-template-page-id="action"]')).toBeTruthy();
  });

  it("웹툰 템플릿마다 카탈로그의 칸 수를 지키면서 서로 다른 칸 배치를 그린다", () => {
    const seen = new Set<string>();
    for (const template of STUDIO_TEMPLATE_CATALOG) {
      for (const page of template.definition.composition?.pages ?? []) {
        if (page.layout !== "vertical-strip" && page.layout !== "panel-grid") continue;
        const layout = templateCutLayout(template.id, page.id);
        expect(layout?.cuts, `${template.id}/${page.id}`).toHaveLength(page.panelCount);
        for (const cut of layout?.cuts ?? []) {
          expect(cut.x + cut.w).toBeLessThanOrEqual(100);
          expect(cut.y + cut.h).toBeLessThanOrEqual(100);
        }
        seen.add(JSON.stringify(layout?.cuts));
      }
    }
    expect(seen.size).toBe(8);
  });

  it("목록 카드가 템플릿마다 다른 그림이 된다", () => {
    const drawings = STUDIO_TEMPLATE_CATALOG.map((template) => {
      const view = render(<StudioTemplateVisualPreview template={template} locale="ko" bare />);
      const html = view.container.querySelector("[data-studio-template-preview]")?.innerHTML ?? "";
      view.unmount();
      return html;
    });
    expect(new Set(drawings).size).toBe(STUDIO_TEMPLATE_CATALOG.length);
  });
});
