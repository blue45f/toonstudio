// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  buildExclusiveCapabilitiesCsv,
  parseExclusiveDomainParam,
  parseExclusiveStatusParam,
} from "./exclusive-capabilities-csv";
import { EXCLUSIVE_CAPABILITY_ITEMS } from "./exclusive-capabilities-data";
import { ECOSYSTEM_STATUS_LABELS } from "./ecosystem-benchmark-data";
import { ExclusiveCapabilitiesPage } from "./ExclusiveCapabilitiesPage";

vi.mock("@/shared/seo/use-document-title", () => ({
  useDocumentTitle: vi.fn(),
  useMetaDescription: vi.fn(),
}));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("ExclusiveCapabilitiesPage ?domain & ?status deep-link + CSV export", () => {
  it("parses domain/status params and escapes spreadsheet formula prefixes in CSV", () => {
    expect(parseExclusiveDomainParam("engine-paint")).toBe("engine-paint");
    expect(parseExclusiveDomainParam("unknown")).toBe("all");
    expect(parseExclusiveStatusParam("current")).toBe("current");
    expect(parseExclusiveStatusParam("invalid")).toBe("all");

    const csv = buildExclusiveCapabilitiesCsv(
      [
        {
          ...EXCLUSIVE_CAPABILITY_ITEMS[0]!,
          title: { ko: "=7밴드 분광", en: "=7-Band Spectral" },
        },
      ],
      "ko",
    );
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("'=7밴드 분광");
  });

  it("restores ?domain=engine-paint&status=current, copies link, and exports CSV from the menu", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    const createObjectURL = vi.fn(() => "blob:exclusive");
    const revokeObjectURL = vi.fn();
    Object.assign(URL, { createObjectURL, revokeObjectURL });
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    render(
      <MemoryRouter initialEntries={["/about/technology/exclusive-capabilities?domain=engine-paint&status=current"]}>
        <ExclusiveCapabilitiesPage localeOverride="ko" />
      </MemoryRouter>,
    );

    for (const [trigger, checked] of [["분광 엔진·로컬 정본, 분야", "분광 엔진·로컬 정본"], [`${ECOSYSTEM_STATUS_LABELS.current.ko}, 구현 상태`, ECOSYSTEM_STATUS_LABELS.current.ko]] as const) {
      fireEvent.keyDown(screen.getByRole("button", { name: trigger }), { key: "Enter" });
      expect(screen.getByRole("menuitemcheckbox", { checked: true }).textContent).toBe(checked);
      fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    }

    const pickMore = (name: string) => {
      fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
      fireEvent.click(screen.getByRole("menuitem", { name }));
    };
    pickMore("주소 복사");
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    expect(String(writeText.mock.calls[0]?.[0])).toContain("domain=engine-paint");

    pickMore("CSV 저장");
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(clickSpy).toHaveBeenCalledTimes(1);
  });
});
