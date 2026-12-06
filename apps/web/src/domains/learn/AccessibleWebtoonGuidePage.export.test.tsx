// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AccessibleWebtoonGuidePage } from "./AccessibleWebtoonGuidePage";
import { GUIDE_CHECKLIST } from "./accessible-webtoon-guide";
import {
  buildAccessibleChecklistCsv,
  escapeAccessibleGuideCsvCell,
  parseReadingAidParam,
  parseVisionSimParam,
} from "./accessible-webtoon-guide-csv";

vi.mock("@/shared/seo/use-document-title", () => ({ useDocumentTitle: vi.fn() }));

afterEach(() => {
  cleanup();
});

describe("AccessibleWebtoonGuidePage deep-link & checklist CSV", () => {
  it("parses vision/aid query params and builds BOM-prefixed checklist CSV", () => {
    expect(parseVisionSimParam("deuteranopia-safe")).toBe("deuteranopia-safe");
    expect(parseVisionSimParam("unknown")).toBe("wcag-aa-contrast-45");
    expect(parseReadingAidParam("sfx-caption-brackets")).toBe("sfx-caption-brackets");
    expect(parseReadingAidParam("unknown")).toBe("panel-order-aria-flow");
    expect(escapeAccessibleGuideCsvCell("=ALT()")).toBe("'=ALT()");

    const firstId = GUIDE_CHECKLIST[0]?.id ?? "";
    const csv = buildAccessibleChecklistCsv(
      GUIDE_CHECKLIST,
      new Set([firstId]),
      "deuteranopia-safe",
      "sfx-caption-brackets",
    );
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("확인완료");
    expect(csv).toContain("deuteranopia-safe");
  });

  it("hydrates vision and aid modes from URL and exports checklist CSV", () => {
    const createObjectUrl = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:a11y-csv");
    const anchorClick = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);

    render(
      <MemoryRouter initialEntries={["/learn/accessibility?vision=deuteranopia-safe&aid=sfx-caption-brackets"]}>
        <AccessibleWebtoonGuidePage />
      </MemoryRouter>,
    );

    expect(screen.getByTestId("a11y-guide-rea-vision-deuteranopia-safe").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("a11y-guide-rea-aid-sfx-caption-brackets").getAttribute("aria-pressed")).toBe("true");

    const exportBtn = screen.getByRole("button", { name: "접근성 점검표 CSV" });
    expect(exportBtn.className).toContain("min-h-11");
    fireEvent.click(exportBtn);
    expect(createObjectUrl).toHaveBeenCalledTimes(1);
    expect(anchorClick).toHaveBeenCalledTimes(1);

    createObjectUrl.mockRestore();
    anchorClick.mockRestore();
  });
});
