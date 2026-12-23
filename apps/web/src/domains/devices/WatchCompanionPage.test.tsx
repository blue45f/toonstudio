// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import path from "node:path";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { WatchCompanionPage } from "./WatchCompanionPage";
import { useI18n } from "@/shared/lib/i18n";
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
  window.history.replaceState({}, "", "/watch");
  useI18n.setState({ lang: "ko" });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  window.localStorage.clear();
  useI18n.setState({ lang: "ko" });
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

    fireEvent.click(screen.getByRole("button", { name: /25분 타이머/u }));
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

  it("화면이 꺼져 타이머가 멈춰 있던 시간도 흐른 것으로 센다", () => {
    vi.useFakeTimers();
    renderWatchPage();
    fireEvent.click(screen.getByRole("button", { name: /25분 타이머/u }));
    fireEvent.click(screen.getByRole("button", { name: "집중 시작" }));

    vi.setSystemTime(Date.now() + 10 * 60 * 1_000);
    act(() => { document.dispatchEvent(new Event("visibilitychange")); });
    expect(screen.getByTestId("watch-ring-readout").textContent).toBe("15:00");

    vi.setSystemTime(Date.now() + 20 * 60 * 1_000);
    act(() => { document.dispatchEvent(new Event("visibilitychange")); });
    expect(screen.getByTestId("watch-ring-readout").textContent).toBe("00:00");
    expect(screen.getByText(/25분이 지났어요/u)).toBeTruthy();
  });

  it("타이머를 켜 둔 채 화면을 새로 열어도 이어서 센다", () => {
    vi.useFakeTimers();
    renderWatchPage();
    fireEvent.click(screen.getByRole("button", { name: /25분 타이머/u }));
    fireEvent.click(screen.getByRole("button", { name: "집중 시작" }));
    cleanup();

    vi.setSystemTime(Date.now() + 5 * 60 * 1_000);
    renderWatchPage();
    expect(screen.getByTestId("watch-ring-readout").textContent).toBe("20:00");
  });

  it("처음에는 센 컷이 없고, 완성한 컷과 목표를 직접 바꾼다", () => {
    renderWatchPage();
    expect(screen.queryByText(/연재 마감/u)).toBeNull();
    expect(screen.getByTestId("watch-ring-readout").textContent).toBe("0%");

    fireEvent.click(screen.getByRole("button", { name: /컷 세기/u }));
    fireEvent.click(screen.getByRole("button", { name: "완성한 컷 1개 더하기" }));
    fireEvent.click(screen.getByRole("button", { name: "목표 1컷 줄이기" }));
    expect(screen.getAllByText("1/9컷").length).toBeGreaterThan(0);
    expect(JSON.parse(window.localStorage.getItem(WATCH_CUT_PROGRESS_STORAGE_KEY)!)).toEqual({ completedCuts: 1, targetCuts: 9 });

    fireEvent.click(screen.getByRole("button", { name: "완성한 컷 1개 빼기" }));
    expect((screen.getByRole("button", { name: "완성한 컷 1개 빼기" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("다른 기기나 편집기로 보낸다고 말하지 않는다", () => {
    const { container } = renderWatchPage();
    fireEvent.click(screen.getByRole("button", { name: /컷 세기/u }));
    expect(screen.queryByRole("button", { name: "되돌리기" })).toBeNull();
    expect(container.textContent).not.toMatch(/보낸 메모|원격|동기화|이어 확인|신호를/u);
    expect(screen.getByText(/이 기기의 브라우저에만 저장돼요/u)).toBeTruthy();
  });

  it("브라우저가 저장을 막으면 저장했다고 하지 않는다", () => {
    renderWatchPage();
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("quota"); });
    fireEvent.change(screen.getByLabelText("짧은 장면 메모"), { target: { value: "창가 컷 다시" } });
    fireEvent.click(screen.getByRole("button", { name: "메모 저장" }));
    expect(screen.getByRole("status").textContent).toMatch(/저장하지 못했어요/u);
    expect(screen.getByText("창가 컷 다시")).toBeTruthy();
  });

  it("영어 화면에는 한국어가 남지 않는다", () => {
    useI18n.setState({ lang: "en" });
    const { container } = renderWatchPage();
    for (const name of [/Quick note/u, /25-minute timer/u, /Count cuts/u]) {
      fireEvent.click(screen.getByRole("button", { name }));
      expect(container.innerHTML).not.toMatch(/[가-힣]/u);
    }
  });

  it("switches bezel shapes and links back to the last page", () => {
    const { container } = renderWatchPage();

    expect(
      container.querySelector('[data-bezel-shape="rounded-square"]'),
    ).not.toBeNull();
    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: "원형 화면" }));
    expect(container.querySelector('[data-bezel-shape="circular"]')).not.toBeNull();

    fireEvent.click(screen.getByRole("button", { name: /컷 세기/u }));
    expect(
      screen.getByRole("link", { name: "마지막으로 연 화면" }).getAttribute("href"),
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
