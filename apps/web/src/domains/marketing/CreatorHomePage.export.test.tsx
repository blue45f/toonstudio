// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  buildCreatorHomeWorkflowCsv,
  parseCreatorHomeStageParam,
} from "./creator-home-csv";
import { HOME_COPY } from "./creator-home-content";
import { CreatorHomePage } from "./CreatorHomePage";

vi.mock("./CreatorBrandFilm", () => ({
  CreatorBrandFilm: () => <div data-testid="creator-brand-film" />,
}));

vi.mock("./CreatorHomeNavigation", () => ({
  CreatorHomeNavigation: () => <nav data-testid="creator-home-nav" />,
  CreatorSectionLink: ({ children, className }: { children: React.ReactNode; className?: string }) => (
    <a href="#creator-film" className={className}>{children}</a>
  ),
}));

vi.mock("@/shared/voice", () => ({
  VoiceGuideButton: () => null,
  VoiceGuidePrompt: () => null,
}));

beforeEach(() => {
  window.history.replaceState(null, "", "/creator-home?stage=2");
});

afterEach(() => {
  cleanup();
  window.history.replaceState(null, "", "/creator-home");
  vi.restoreAllMocks();
});

describe("CreatorHomePage ?stage= deep-link & workflow CSV export", () => {
  it("parses stage param and escapes spreadsheet formula prefixes in CSV", () => {
    expect(parseCreatorHomeStageParam("?stage=2", 3)).toBe(1);
    expect(parseCreatorHomeStageParam("", 3)).toBe(0);

    const csv = buildCreatorHomeWorkflowCsv(
      {
        ...HOME_COPY.ko,
        stages: [{ ...HOME_COPY.ko.stages[0]!, title: "=기획단계" }],
      },
      true,
    );
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("'=기획단계");
  });

  it("restores ?stage=2 on mount, copies stage URL, and exports 44px CSV", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    const createObjectURL = vi.fn(() => "blob:creator-home");
    const revokeObjectURL = vi.fn();
    Object.assign(URL, { createObjectURL, revokeObjectURL });
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    render(
      <MemoryRouter initialEntries={["/creator-home?stage=2"]}>
        <CreatorHomePage />
      </MemoryRouter>,
    );

    expect(
      document.getElementById("creator-stage-description")?.textContent,
    ).toContain("02");

    const copyBtn = screen.getByTestId("creator-home-copy-link");
    const exportBtn = screen.getByTestId("creator-home-export-csv");
    expect(copyBtn.className).toContain("min-h-11");
    expect(exportBtn.className).toContain("min-h-11");

    fireEvent.click(copyBtn);
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    expect(String(writeText.mock.calls[0]?.[0])).toContain("stage=2");

    fireEvent.click(exportBtn);
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(clickSpy).toHaveBeenCalledTimes(1);
  });
});
