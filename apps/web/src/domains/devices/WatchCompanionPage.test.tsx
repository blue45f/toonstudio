// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import path from "node:path";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { WatchCompanionPage } from "./WatchCompanionPage";
import {
  WATCH_CUT_PROGRESS_STORAGE_KEY,
  WATCH_POMODORO_SECONDS,
  WATCH_QUICK_NOTES_STORAGE_KEY,
  computeRingStrokeOffset,
  formatWatchTimer,
  readWatchQuickNotes,
} from "./watch-quick-notes-store";

const REPO_ROOT = process.cwd();
const watchCss = readFileSync(
  path.resolve(REPO_ROOT, "apps/web/src/domains/devices/watch-companion.css"),
  "utf8",
);
const watchSource = readFileSync(
  path.resolve(REPO_ROOT, "apps/web/src/domains/devices/WatchCompanionPage.tsx"),
  "utf8",
);

function renderWatchPage() {
  return render(
    <MemoryRouter initialEntries={["/watch"]}>
      <WatchCompanionPage />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  window.localStorage.clear();
});

describe("WatchCompanionPage interactive smartwatch flows", () => {
  it("saves quick scene notes to toonstudio:watch-quick-notes and supports deletion", () => {
    renderWatchPage();

    fireEvent.click(screen.getByRole("button", { name: "구도" }));
    const input = screen.getByLabelText("짧은 장면 메모");
    fireEvent.change(input, { target: { value: "옥상 컷 로우 앵글로 변경" } });
    fireEvent.click(screen.getByRole("button", { name: "메모 저장" }));

    const stored = readWatchQuickNotes(window.localStorage);
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({
      tag: "구도",
      text: "옥상 컷 로우 앵글로 변경",
      source: "watch",
    });
    expect(window.localStorage.getItem(WATCH_QUICK_NOTES_STORAGE_KEY)).toContain(
      "옥상 컷 로우 앵글로 변경",
    );
    expect(screen.getByText("옥상 컷 로우 앵글로 변경")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "구도 메모 삭제" }));
    expect(readWatchQuickNotes(window.localStorage)).toHaveLength(0);
  });

  it("toggles, ticks, pauses, and resets the 25-minute pomodoro focus timer with pulse ring", () => {
    vi.useFakeTimers();
    const { container } = renderWatchPage();

    fireEvent.click(screen.getByRole("button", { name: /마감·작업 타이머/u }));
    expect(screen.getByTestId("watch-ring-readout").textContent).toBe("25:00");
    expect(container.querySelector('[data-watch-pulse-ring="true"]')).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "집중 시작" }));
    expect(
      container.querySelector('[data-watch-screen="true"]')?.getAttribute("data-watch-timer-running"),
    ).toBe("true");
    expect(container.querySelector('[data-watch-pulse-ring="true"]')).not.toBeNull();

    act(() => {
      vi.advanceTimersByTime(3_000);
    });
    expect(screen.getByTestId("watch-ring-readout").textContent).toBe("24:57");

    fireEvent.click(screen.getByRole("button", { name: "일시정지" }));
    expect(container.querySelector('[data-watch-pulse-ring="true"]')).toBeNull();
    act(() => {
      vi.advanceTimersByTime(4_000);
    });
    expect(screen.getByTestId("watch-ring-readout").textContent).toBe("24:57");

    fireEvent.click(screen.getByRole("button", { name: "초기화" }));
    expect(screen.getByTestId("watch-ring-readout").textContent).toBe("25:00");
  });

  it("shows offline-safe studio status, increments daily cut progress, and switches bezel shapes", () => {
    const { container } = renderWatchPage();

    expect(
      container.querySelector('[data-bezel-shape="rounded-square"]'),
    ).not.toBeNull();
    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: "원형 화면" }));
    expect(container.querySelector('[data-bezel-shape="circular"]')).not.toBeNull();

    fireEvent.click(screen.getByRole("button", { name: /피드백·마감 현황/u }));
    expect(screen.getByText(/목요일 22:00 연재 마감/u)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /완료 컷 \+1/u }));
    expect(screen.getByTestId("watch-ring-readout").textContent).toBe("70%");
    expect(window.localStorage.getItem(WATCH_CUT_PROGRESS_STORAGE_KEY)).toContain(
      '"completedCuts":7',
    );
    fireEvent.click(screen.getByRole("button", { name: "되돌리기" }));
    expect(screen.getByText(/원고 되돌리기 신호를 열린 스튜디오로 보냈어요\./u)).toBeTruthy();
    expect(window.localStorage.getItem("toonstudio:watch-remote-command")).toContain('"action":"undo"');
    expect(
      screen.getByRole("link", { name: "폰·태블릿·PC에서 이어하기" }).getAttribute("href"),
    ).toBe("/studio");
  });

  it("computes deterministic timer formatting and SVG ring offsets", () => {
    expect(formatWatchTimer(WATCH_POMODORO_SECONDS)).toBe("25:00");
    expect(formatWatchTimer(65)).toBe("01:05");
    expect(formatWatchTimer(-10)).toBe("00:00");
    expect(computeRingStrokeOffset(0, 100)).toBe(100);
    expect(computeRingStrokeOffset(0.5, 100)).toBe(50);
    expect(computeRingStrokeOffset(1.4, 100)).toBe(0);
  });

  it("enforces zero raw colors, zero transition-all, reduced-motion safety, >=48px targets, and single main ownership", () => {
    const rawColorRe = /#[0-9a-fA-F]{3,8}\b|\brgba?\s*\(|\bhsla?\s*\(/u;
    const transitionAllRe = /\btransition\s*:\s*all\b|\btransition-all\b/u;

    for (const [name, source] of [
      ["watch-companion.css", watchCss],
      ["WatchCompanionPage.tsx", watchSource],
    ] as const) {
      expect(rawColorRe.test(source), `${name} must use OKLCH tokens only`).toBe(false);
      expect(transitionAllRe.test(source), `${name} must not use transition-all`).toBe(false);
    }

    expect(watchSource).not.toMatch(/<main\b/u);
    expect(watchCss).toContain("@media (max-width: 280px)");
    expect(watchCss).toContain("@media (prefers-reduced-motion: reduce)");
    expect(watchCss).toContain("@media (forced-colors: active)");
    expect(watchCss).toContain("min-block-size: 3rem;");
    expect(watchCss).toContain("min-inline-size: 3rem;");
  });
});
