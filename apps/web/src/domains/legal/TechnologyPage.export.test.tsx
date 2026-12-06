// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  buildTechnologyHubCsv,
  parseTechHubStatusParam,
} from "./technology-hub-csv";
import { PUBLISHED_ENGINEERING_CHAPTERS } from "./technology/engineering-story-published-content";
import { ENGINEERING_PATH_PAGES } from "./technology/engineering-tech-pages";
import { TechnologyPage } from "./TechnologyPage";

vi.mock("@/shared/seo/use-document-title", () => ({ useDocumentTitle: vi.fn() }));
vi.mock("@/platform/service-capability-state", () => ({
  useServiceCapabilityState: () => ({
    status: "unknown",
    checking: false,
    report: null,
    lastError: null,
    nextProbeAt: null,
    recoveredAt: null,
  }),
}));

afterEach(cleanup);

describe("TechnologyPage CSV & URL status sync", () => {
  it("parses status param and builds formula-safe UTF-8 BOM CSV", () => {
    expect(parseTechHubStatusParam("live")).toBe("live");
    expect(parseTechHubStatusParam("invalid")).toBe("all");

    const injectedChapters = [
      {
        ...PUBLISHED_ENGINEERING_CHAPTERS[0]!,
        title: { ko: "=CHAPTER()", en: "@CHAPTER()" },
      },
    ];
    const csv = buildTechnologyHubCsv(ENGINEERING_PATH_PAGES, injectedChapters, "ko");
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("'=CHAPTER()");
  });

  it("hydrates ?status=live and provides 44px controls", () => {
    render(
      <MemoryRouter initialEntries={["/about/technology?status=live"]}>
        <TechnologyPage />
      </MemoryRouter>,
    );

    const liveBtn = screen.getByTestId("tech-hub-status-live");
    expect(liveBtn.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("technology-hub-copy-link").className).toContain("min-h-11");
    expect(screen.getByTestId("technology-hub-export-csv").className).toContain("min-h-11");

    fireEvent.click(liveBtn);
    expect(liveBtn.getAttribute("aria-pressed")).toBe("false");
  });
});
