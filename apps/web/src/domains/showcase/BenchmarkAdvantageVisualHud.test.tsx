// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { BenchmarkAdvantageVisualHud } from "./BenchmarkAdvantageVisualHud";
import { BENCHMARK_AXES } from "./competitor-benchmark-data";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

class MockUtterance {
  onend: (() => void) | null = null;
  onerror: (() => void) | null = null;

  constructor(readonly text: string) {}
}

function stubSpeech() {
  const speech = { speak: vi.fn<(utterance: MockUtterance) => void>(), cancel: vi.fn() };
  vi.stubGlobal("speechSynthesis", speech);
  vi.stubGlobal("SpeechSynthesisUtterance", MockUtterance);
  return speech;
}

describe("BenchmarkAdvantageVisualHud", () => {
  it("partitions benchmark axes into documented coverage buckets with audio briefing toggle", () => {
    render(<BenchmarkAdvantageVisualHud axes={BENCHMARK_AXES} locale="ko" personaLabel="전체 작가" />);

    const hud = screen.getByTestId("benchmark-advantage-visual-hud");
    expect(hud.textContent).toContain("전체 작가");
    expect(hud.textContent).toContain("툰스튜디오 지원 범위 우위");
    expect(hud.textContent).toContain("타사 지원 범위 우위");
    expect(hud.querySelectorAll("svg rect").length).toBeGreaterThanOrEqual(2);

    const btn = screen.getByTestId("benchmark-advantage-audio-btn");
    expect(btn.className).toContain("min-h-11");
    expect(btn.getAttribute("aria-pressed")).toBe("false");

    fireEvent.click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("true");

    fireEvent.click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("false");
  });

  it("renders zero Hangul in English locale", () => {
    const { container } = render(
      <BenchmarkAdvantageVisualHud axes={BENCHMARK_AXES} locale="en" personaLabel="Tech director" />,
    );
    expect(container.textContent ?? "").not.toMatch(/[\uAC00-\uD7A3]/u);
    expect(screen.getByTestId("benchmark-advantage-audio-btn").textContent).toContain("Compare brief");
  });

  it.each([
    ["ko", "동일 지원 등급", "동일 지원 등급 1개", "속도·품질 실측이 아니에요."],
    ["en", "Equal coverage rating", "1 equal coverage rating", "not measured speed or quality."],
  ] as const)("reports the real 100/100 pigment tie in %s", (locale, label, spoken, caveat) => {
    const speech = stubSpeech();
    const axes = BENCHMARK_AXES.filter(({ id }) => id === "drawing-pigment");
    expect(axes).toHaveLength(1);
    render(<BenchmarkAdvantageVisualHud axes={axes} locale={locale} />);

    expect(screen.getByText(label).parentElement?.textContent).toBe(`${label}1`);
    expect(screen.getByText(/^(툰스튜디오 지원 범위 우위|ToonStudio coverage lead)$/u).parentElement?.textContent).toMatch(/0$/u);
    fireEvent.click(screen.getByRole("button"));
    const utterance = speech.speak.mock.calls[0]?.[0];
    expect(utterance?.text).toContain(spoken);
    expect(utterance?.text).toContain(caveat);
    expect(utterance?.text).not.toMatch(/lead|우위/u);
  });

  it("keeps Stop available until speech ends and ignores callbacks from a stopped brief", () => {
    vi.useFakeTimers();
    const speech = stubSpeech();
    render(<BenchmarkAdvantageVisualHud axes={BENCHMARK_AXES} locale="en" />);
    fireEvent.click(screen.getByRole("button", { name: "Compare brief" }));
    const firstEnd = speech.speak.mock.calls[0]?.[0].onend;
    expect(firstEnd).toBeTypeOf("function");

    act(() => vi.advanceTimersByTime(5500));
    fireEvent.click(screen.getByRole("button", { name: "Stop brief" }));
    expect(speech.cancel).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "Compare brief" }));
    act(() => firstEnd?.());
    expect(screen.getByRole("button", { name: "Stop brief" })).toBeTruthy();
    act(() => speech.speak.mock.calls[1]?.[0].onend?.());
    expect(screen.getByRole("button", { name: "Compare brief" })).toBeTruthy();
    expect(speech.cancel).toHaveBeenCalledTimes(1);
  });

  it("does not cancel unrelated speech when removed idle, but cancels its own pending brief", () => {
    const speech = stubSpeech();
    const idle = render(<BenchmarkAdvantageVisualHud axes={[]} locale="en" />);
    idle.unmount();
    expect(speech.cancel).not.toHaveBeenCalled();

    const active = render(<BenchmarkAdvantageVisualHud axes={[]} locale="en" />);
    fireEvent.click(screen.getByRole("button", { name: "Compare brief" }));
    expect(speech.speak.mock.calls[0]?.[0].text).toContain("No axes to compare.");
    active.unmount();
    expect(speech.cancel).toHaveBeenCalledTimes(1);
  });
});
