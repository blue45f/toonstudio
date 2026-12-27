// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { ManualJourneyHubStrip } from "./ManualJourneyHubStrip";
import { StudioManualPage } from "./StudioManualPage";

const HANGUL = /[가-힣]/u;

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: "ko" });
});

describe("ManualJourneyHubStrip and StudioManualPage visual hub", () => {
  it("shows three journeys and 4 step previews with closed tool disclosures and zero nested details", () => {
    const { container } = render(
      <MemoryRouter initialEntries={["/studio/manual"]}>
        <Routes>
          <Route path="/studio/manual" element={<StudioManualPage />} />
        </Routes>
      </MemoryRouter>,
    );

    const hub = screen.getByRole("region", { name: "핵심 여정과 단계별 미리보기" });
    expect(within(hub).getByRole("link", { name: /만들기/u }).getAttribute("href")).toBe("/studio/manual/getting-started");
    expect(within(hub).getByRole("link", { name: /보기/u }).getAttribute("href")).toBe("/studio/manual?view=guide");
    expect(within(hub).getByRole("link", { name: /함께하기/u }).getAttribute("href")).toBe("/studio/manual/shortcuts#shortcut-table");

    const strip = within(hub).getByRole("list", { name: "단계별 그림 미리보기" });
    const images = hub.querySelectorAll("img");
    expect(images).toHaveLength(7);
    for (const img of images) {
      expect(img.getAttribute("width")).toBeTruthy();
      expect(img.getAttribute("height")).toBeTruthy();
      expect(img.className).toContain("object-cover");
    }
    expect(within(strip).getAllByRole("link")).toHaveLength(4);

    expect(container.querySelectorAll("details details")).toHaveLength(0);
    const detailsList = [...container.querySelectorAll("details.manual-fold")];
    expect(detailsList).toHaveLength(2);
    expect(detailsList.every((el) => !el.hasAttribute("open"))).toBe(true);

    fireEvent.error(images[0]!);
    expect(hub.querySelectorAll("img")).toHaveLength(6);
  });

  it("renders zero Hangul when English is active", () => {
    useI18n.setState({ lang: "en" });
    const { container } = render(
      <MemoryRouter>
        <ManualJourneyHubStrip currentSearch="" onNavigate={() => undefined} />
      </MemoryRouter>,
    );

    const attrs = [...container.querySelectorAll("img, section, ol")]
      .flatMap((el) => [el.getAttribute("alt"), el.getAttribute("aria-label")])
      .filter((value): value is string => Boolean(value));
    expect(HANGUL.test(`${container.textContent ?? ""} ${attrs.join(" ")}`)).toBe(false);
  });
});
