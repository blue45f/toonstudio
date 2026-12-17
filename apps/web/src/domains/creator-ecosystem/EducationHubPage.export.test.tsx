// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { EducationHubPage } from "./EducationHubPage";
import {
  buildEducationDirectoryCsv,
  parseEducationKindParam,
} from "./education-directory-csv";

import { copyText } from "@/shared/lib/copy-text";

vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({
  useBilingual: () => (ko: string) => ko,
}));

vi.mock("@/shared/lib/copy-text", () => ({
  copyText: vi.fn(async () => true),
}));

function LocationProbe() {
  const location = useLocation();
  return <output data-testid="edu-location">{location.pathname}{location.search}</output>;
}

describe("EducationHubPage deep-link filter sync and directory CSV export", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("validates kind params and builds formula-safe UTF-8 BOM directory CSV", () => {
    expect(parseEducationKindParam("public")).toBe("public");
    expect(parseEducationKindParam("invalid")).toBe("all");

    const csv = buildEducationDirectoryCsv([
      {
        id: "edu-1",
        name: "+테스트 아카데미",
        kind: "public",
        region: "경기 부천",
        focus: ["웹툰", "멘토링"],
        sourceLabel: "공식 안내",
        sourceUrl: "/edu/official",
        verifiedAt: "2026-09-18",
      },
    ]);
    expect(csv.startsWith("\uFEFFid,name,kind,region,focus,")).toBe(true);
    expect(csv).toContain("'+테스트 아카데미");
  });

  it("initializes from ?kind=&q=, copies filter link, and exports directory CSV", async () => {
    render(
      <MemoryRouter initialEntries={["/ecosystem/education?kind=public&q=멘토링"]}>
        <EducationHubPage />
        <LocationProbe />
      </MemoryRouter>,
    );

    expect(screen.getByText("한국만화웹툰아카데미")).toBeTruthy();
    expect(screen.queryByText("청강문화산업대학교 만화콘텐츠스쿨")).toBeNull();

    const more = screen.getByRole("button", { name: "더보기" });
    fireEvent.keyDown(more, { key: "Enter" });
    fireEvent.click(screen.getByRole("menuitem", { name: "검색 주소 복사" }));
    await waitFor(() =>
      expect(copyText).toHaveBeenCalledWith(
        expect.stringContaining("/ecosystem/education?kind=public&q="),
      ),
    );

    const createObjectURL = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:edu-csv");
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    fireEvent.click(screen.getByRole("menuitem", { name: "교육기관 비교 CSV" }));
    expect(createObjectURL).toHaveBeenCalledTimes(1);
  });
  it("does not export the whole directory when the visible search is empty", () => {
    const createObjectURL = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:edu-csv");
    render(
      <MemoryRouter initialEntries={["/ecosystem/education?q=no-such-school"]}>
        <EducationHubPage />
      </MemoryRouter>,
    );
    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    const exportItem = screen.getByRole("menuitem", { name: "교육기관 비교 CSV" });
    expect(exportItem.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(exportItem);
    expect(createObjectURL).not.toHaveBeenCalled();
  });
});
