// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  buildCharacterOnboardingProfileCsv,
  escapeOnboardingCsvCell,
  parseOnboardingArtStyleParam,
  parseOnboardingAvatarParam,
} from "./character-onboarding-csv";
import { StudioCharacterOnboardingPage } from "./StudioCharacterOnboardingPage";

const copyTextMock = vi.hoisted(() => vi.fn(async () => true));

vi.mock("@/shared/lib/copy-text", () => ({
  copyText: copyTextMock,
}));

function LocationProbe() {
  const loc = useLocation();
  return <output data-testid="loc-probe">{`${loc.pathname}${loc.search}`}</output>;
}

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
});

afterEach(cleanup);

function openMore() {
  fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
}

describe("character-onboarding-csv", () => {
  it("prepends UTF-8 BOM, guards formula injection, and validates avatar/style params", () => {
    expect(escapeOnboardingCsvCell("+SUM(1,2)")).toBe('"\'+SUM(1,2)"');
    expect(parseOnboardingAvatarParam("0")).toBe(0);
    expect(parseOnboardingAvatarParam("-1")).toBeNull();
    expect(parseOnboardingAvatarParam("999")).toBeNull();
    expect(parseOnboardingArtStyleParam("webtoon", "sky-island")).toBe("webtoon");
    expect(parseOnboardingArtStyleParam("unknown", "sky-island")).toBe("sky-island");

    const csv = buildCharacterOnboardingProfileCsv({
      nickname: "=위험닉네임",
      avatarIndex: 1,
      artStyle: "pastel",
      confirmed: false,
      destination: "/studio/space",
    });

    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("작가닉네임,'=위험닉네임,신규설정,/studio/space");
  });
});

describe("StudioCharacterOnboardingPage URL preset sync & CSV export", () => {
  it("prefills avatar/style from URL query, copies preset link, and downloads profile CSV", async () => {
    const createObjectUrlSpy = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:onboard");
    const revokeObjectUrlSpy = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    render(
      <MemoryRouter initialEntries={["/onboarding/character?avatar=0&style=pastel&next=%2Fstudio%2Fspace"]}>
        <Routes>
          <Route
            path="/onboarding/character"
            element={
              <>
                <StudioCharacterOnboardingPage />
                <LocationProbe />
              </>
            }
          />
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.getByTestId("loc-probe").textContent).toBe(
      "/onboarding/character?avatar=0&style=pastel&next=%2Fstudio%2Fspace",
    );

    openMore();
    fireEvent.click(screen.getByRole("menuitem", { name: "설정 링크 복사" }));
    await waitFor(() => {
      expect(copyTextMock).toHaveBeenCalledWith(
        `${window.location.origin}/onboarding/character?avatar=0&style=pastel&next=%2Fstudio%2Fspace`,
      );
    });
    openMore();
    expect(screen.getByRole("menuitem", { name: "설정 링크 복사됨" })).toBeTruthy();

    fireEvent.click(screen.getByRole("menuitem", { name: "입장 프로필 CSV" }));
    expect(createObjectUrlSpy).toHaveBeenCalledOnce();
    expect(clickSpy).toHaveBeenCalledOnce();

    createObjectUrlSpy.mockRestore();
    revokeObjectUrlSpy.mockRestore();
    clickSpy.mockRestore();
  });

  it("announces fallback guidance when copying the preset link fails", async () => {
    copyTextMock.mockResolvedValueOnce(false);
    render(
      <MemoryRouter initialEntries={["/onboarding/character?next=%2Fhome"]}>
        <Routes>
          <Route path="/onboarding/character" element={<StudioCharacterOnboardingPage />} />
        </Routes>
      </MemoryRouter>,
    );

    openMore();
    fireEvent.click(screen.getByRole("menuitem", { name: "설정 링크 복사" }));
    await waitFor(() => {
      const notice = screen.getByText(/클립보드에 복사하지 못했어요/u);
      expect(notice.getAttribute("role")).toBe("status");
    });
  });
});
