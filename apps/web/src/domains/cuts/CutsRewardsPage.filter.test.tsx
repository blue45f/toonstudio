// @vitest-environment jsdom
import "fake-indexeddb/auto";

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { IDBFactory } from "fake-indexeddb";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CutsRewardsPage } from "./CutsRewardsPage";
import { buildCutsRewardsCsv } from "./cuts-rewards-csv";

function LocationProbe() {
  const loc = useLocation();
  return <output data-testid="cuts-rewards-url">{loc.pathname}{loc.search}</output>;
}

beforeEach(() => {
  vi.stubGlobal("indexedDB", new IDBFactory());
  localStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function openMenu(name: string) {
  fireEvent.keyDown(screen.getByRole("button", { name: (spoken) => spoken.endsWith(name) }), { key: "Enter" });
}

describe("CutsRewardsPage 정산 구분 필터·URL 동기화·명세 요약 복사", () => {
  it("클립별 내역을 구분(내 작품/팬 리믹스 원작)으로 필터링하고 더보기에서 정산 요약 복사를 수행한다", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });

    render(
      <MemoryRouter initialEntries={["/cuts/rewards"]}>
        <CutsRewardsPage />
        <LocationProbe />
      </MemoryRouter>,
    );

    await screen.findByRole("region", { name: "정산 요약" });
    // 저장소 복원 전에 빈 정산 요약이 먼저 표시될 수 있다.
    await screen.findByText("클립별 내역");
    openMenu("더보기");
    expect(screen.getByRole("menuitem", { name: "정산 명세 CSV 저장" }).getAttribute("aria-disabled")).toBeNull();
    fireEvent.click(screen.getByRole("menuitem", { name: "정산 요약 복사" }));
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledTimes(1);
    });
    expect(String(writeText.mock.calls[0]?.[0])).toContain("[Cuts Rewards");

    openMenu("정산 구분 필터");
    expect(screen.getAllByRole("menuitemcheckbox")).toHaveLength(4);
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: "내 작품" }));
    expect(screen.getByTestId("cuts-rewards-url").textContent).toContain("role=original");

    openMenu("정산 구분 필터");
    expect(screen.getByRole("menuitemcheckbox", { checked: true }).textContent).toBe("내 작품");

    const csv = buildCutsRewardsCsv(
      { id: "2026-11", startsAt: "2026-11-01T00:00:00Z", endsAt: "2026-12-01T00:00:00Z", status: "open", poolKrw: 1000000 },
      "박구름",
      [{ clipId: "c1", title: "하늘 고래", episodeNumber: 3, role: "original", qualifiedViews: 500, weight: 1, amountKrw: 45000 }],
    );
    expect(csv.startsWith("\uFEFFledger,period,status,recipient")).toBe(true);
    expect(csv).toContain("demo-no-actual-payout,2026-11,open,박구름,c1,하늘 고래,3,original,500,45000");
  });
});
