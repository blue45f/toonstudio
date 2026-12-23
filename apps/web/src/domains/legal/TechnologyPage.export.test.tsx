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

async function openMoreItem(name: string | RegExp) {
  const more = screen.getByRole("button", { name: "더보기" });
  fireEvent.pointerDown(more, { button: 0, ctrlKey: false, pointerType: "mouse" });
  fireEvent.click(more);
  return screen.findByRole("menuitem", { name });
}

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

  it("hydrates ?status=live and keeps copy·CSV in the more menu", async () => {
    render(
      <MemoryRouter initialEntries={["/about/technology?status=live"]}>
        <TechnologyPage />
      </MemoryRouter>,
    );

    const liveBtn = screen.getByTestId("tech-hub-status-live");
    expect(liveBtn.getAttribute("aria-pressed")).toBe("true");
    expect(liveBtn.className).toContain("min-h-11");
    expect(await openMoreItem("기술 허브 주소 복사")).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: "기술 챕터·동선 CSV" })).toBeTruthy();

    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });

    fireEvent.click(liveBtn);
    expect(liveBtn.getAttribute("aria-pressed")).toBe("false");
  });
});
