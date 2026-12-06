// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FandomCosplayPage } from "./FandomCosplayPage";
import {
  buildFandomCosplayChecklistCsv,
  parseFandomChecklistScope,
} from "./fandom-credit-checklist-csv";

import { copyText } from "@/shared/lib/copy-text";

vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({
  useBilingual: () => (ko: string) => ko,
}));

vi.mock("@/domains/community/public/fan-cafe-panel", () => ({
  FanCafePanel: () => <div data-testid="fan-cafe-panel" />,
}));

vi.mock("@/shared/lib/copy-text", () => ({
  copyText: vi.fn(async () => true),
}));

function LocationProbe() {
  const location = useLocation();
  return <output data-testid="fandom-location">{location.pathname}{location.search}{location.hash}</output>;
}

describe("FandomCosplayPage consent checklist CSV and deep-link actions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("parses checklist scopes and builds formula-safe UTF-8 BOM checklist CSV", () => {
    expect(parseFandomChecklistScope("photoshoot")).toBe("photoshoot");
    expect(parseFandomChecklistScope("event-meetup")).toBe("event-meetup");
    expect(parseFandomChecklistScope("invalid")).toBe("cosplay");

    const csv = buildFandomCosplayChecklistCsv("photoshoot", "@위험태그");
    expect(csv.startsWith("\uFEFFscope,workTag,code,category,requirementKo,requirementEn\r\n")).toBe(true);
    expect(csv).toContain("'@위험태그");
  });

  it("syncs activity scope and tag inside fandom guide, copies hub link, and exports CSV", async () => {
    render(
      <MemoryRouter initialEntries={["/ecosystem/fandom#fandom-guide"]}>
        <FandomCosplayPage />
        <LocationProbe />
      </MemoryRouter>,
    );

    const photoshootBtn = screen.getByTestId("fandom-scope-photoshoot");
    expect(photoshootBtn.className).toContain("min-h-11");
    fireEvent.click(photoshootBtn);
    expect(photoshootBtn.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("fandom-location").textContent).toContain("scope=photoshoot");

    fireEvent.change(screen.getByTestId("fandom-work-tag-input"), {
      target: { value: "서코_봄행사" },
    });
    expect(screen.getByTestId("fandom-location").textContent).toContain("tag=");

    const copyBtn = screen.getByTestId("fandom-copy-link");
    const exportBtn = screen.getByTestId("fandom-export-checklist-csv");
    expect(copyBtn.className).toContain("min-h-11");
    expect(exportBtn.className).toContain("min-h-11");

    fireEvent.click(copyBtn);
    await waitFor(() =>
      expect(copyText).toHaveBeenCalledWith(expect.stringContaining("/ecosystem/fandom")),
    );

    const createObjectURL = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:fandom-csv");
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
    fireEvent.click(exportBtn);
    expect(createObjectURL).toHaveBeenCalledTimes(1);
  });
});
