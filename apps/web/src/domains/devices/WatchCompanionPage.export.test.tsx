// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useToastStore } from "@/shared/lib/toast-store";

import {
  buildWatchCompanionCsv,
  escapeWatchCompanionCsvCell,
  readWatchCompanionUrlState,
} from "./watch-companion-csv";
import { WatchCompanionPage } from "./WatchCompanionPage";

const copyTextMock = vi.hoisted(() => vi.fn(async () => true));

vi.mock("@/shared/lib/copy-text", () => ({
  copyText: copyTextMock,
}));

beforeEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
  window.history.replaceState({}, "", "/watch");
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  window.history.replaceState({}, "", "/watch");
});

describe("watch-companion-csv", () => {
  it("prepends UTF-8 BOM, guards formula cells, and parses bezel/panel URL params", () => {
    expect(escapeWatchCompanionCsvCell("=SUM(1,2)")).toBe('"\'=SUM(1,2)"');
    expect(readWatchCompanionUrlState("?bezel=circular&panel=focus-timer")).toEqual({
      bezel: "circular",
      panel: "focus-timer",
    });

    const csv = buildWatchCompanionCsv(
      [
        {
          id: "n1",
          tag: "대사",
          text: "=위험메모, 테스트",
          createdAt: "2026-10-01T00:00:00.000Z",
          source: "watch",
        },
      ],
      { completedCuts: 6, targetCuts: 10, deadlineLabel: "목요일 22:00 마감" },
      1500,
    );
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("마감진행률,완료컷,6/10");
    expect(csv).toContain("\"'=위험메모, 테스트\"");
  });
});

describe("WatchCompanionPage URL sync & CSV export (router-less safe)", () => {
  it("hydrates ?bezel=circular&panel=studio-status, updates URL, copies link, and exports CSV", async () => {
    const createObjectUrlSpy = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:watch-csv");
    const revokeObjectUrlSpy = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    window.history.replaceState({}, "", "/watch?bezel=circular&panel=studio-status");
    const { container } = render(<WatchCompanionPage />);

    expect(container.querySelector('[data-bezel-shape="circular"]')).not.toBeNull();
    expect(screen.getByText(/완료 컷 \+1/u)).toBeTruthy();

    const openMore = () => fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    openMore();
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: "사각 화면" }));
    expect(window.location.search).toBe("?panel=studio-status");

    openMore();
    fireEvent.click(screen.getByRole("menuitem", { name: "주소 복사" }));
    await waitFor(() => {
      expect(copyTextMock).toHaveBeenCalledWith(
        `${window.location.origin}/watch?panel=studio-status`,
      );
    });
    await waitFor(() => expect(useToastStore.getState().toasts.at(-1)?.message).toBe("주소를 복사했어요"));

    openMore();
    fireEvent.click(screen.getByRole("menuitem", { name: "장면 메모·진행률 CSV" }));
    expect(createObjectUrlSpy).toHaveBeenCalledOnce();
    expect(clickSpy).toHaveBeenCalledOnce();

    createObjectUrlSpy.mockRestore();
    revokeObjectUrlSpy.mockRestore();
    clickSpy.mockRestore();
  });
});
