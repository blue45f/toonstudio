// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  buildBetaOpenEventCsv,
  filterBetaOpenBenefits,
  parseBetaBenefitFilterParam,
} from "./beta-open-event-csv";
import { BetaOpenEventPage } from "./BetaOpenEventPage";
import { BETA_OPEN_EVENT } from "./event-catalog";

vi.mock("@/domains/auth/public/session/auth-session-store", () => ({
  useSession: () => ({
    data: null,
    ready: true,
    status: "unauthenticated",
    update: async () => null,
  }),
}));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("BetaOpenEventPage ?benefit= deep-link filter & campaign CSV export", () => {
  it("parses benefit filter params and neutralizes spreadsheet formulas in CSV", () => {
    expect(parseBetaBenefitFilterParam("creator-one-year")).toBe("creator-one-year");
    expect(parseBetaBenefitFilterParam("unknown")).toBe("all");
    expect(filterBetaOpenBenefits(BETA_OPEN_EVENT.benefits, "creator-one-year")).toHaveLength(1);

    const csv = buildBetaOpenEventCsv(
      BETA_OPEN_EVENT,
      [
        {
          ...BETA_OPEN_EVENT.benefits[0]!,
          title: { ko: "=무료 혜택", en: "=Free Benefit" },
        },
      ],
      true,
    );
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("'=무료 혜택");
  });

  it("restores ?benefit=creator-one-year from URL, copies campaign link, and exports CSV", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    const createObjectURL = vi.fn(() => "blob:beta-open");
    const revokeObjectURL = vi.fn();
    Object.assign(URL, { createObjectURL, revokeObjectURL });
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    render(
      <MemoryRouter initialEntries={["/events/beta-open?benefit=creator-one-year"]}>
        <BetaOpenEventPage />
      </MemoryRouter>,
    );

    const activeChip = screen.getByTestId("beta-open-benefit-creator-one-year");
    expect(activeChip.getAttribute("aria-pressed")).toBe("true");
    expect(activeChip.className).toContain("min-h-11");

    const copyBtn = screen.getByTestId("beta-open-copy-link");
    const exportBtn = screen.getByTestId("beta-open-export-csv");
    expect(copyBtn.className).toContain("min-h-11");
    expect(exportBtn.className).toContain("min-h-11");

    fireEvent.click(copyBtn);
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    expect(String(writeText.mock.calls[0]?.[0])).toContain("benefit=creator-one-year");

    fireEvent.click(exportBtn);
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(clickSpy).toHaveBeenCalledTimes(1);
  });
});
