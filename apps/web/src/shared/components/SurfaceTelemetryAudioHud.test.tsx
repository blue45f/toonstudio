// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { SceneHead } from "./scene/SceneHead";
import { SurfaceTelemetryAudioHud } from "./SurfaceTelemetryAudioHud";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("SurfaceTelemetryAudioHud", () => {
  it("비례 SVG 분포 막대, 비중(%), 호버·클릭 핀 스포트라이트, 6막대 스펙트럼 미터, 44px(min-h-11) 음성 브리핑 토글을 렌더링한다", () => {
    const speak = vi.fn();
    const cancel = vi.fn();
    vi.stubGlobal("speechSynthesis", { speak, cancel });
    vi.stubGlobal(
      "SpeechSynthesisUtterance",
      class {
        text: string;
        lang = "";
        rate = 1;
        onend: (() => void) | null = null;
        onerror: (() => void) | null = null;
        constructor(text: string) {
          this.text = text;
        }
      },
    );

    const { container } = render(
      <SurfaceTelemetryAudioHud
        title="학습 진도 분포"
        summaryBadge="총 10건"
        locale="ko"
        segments={[
          { id: "done", label: "완료", value: 6, unit: "개", tone: "good" },
          { id: "doing", label: "진행", value: 3, unit: "개", tone: "accent" },
          { id: "notes", label: "메모", value: 1, unit: "개", tone: "cool" },
        ]}
      />,
    );

    const hud = screen.getByTestId("surface-telemetry-audio-hud");
    expect(hud.getAttribute("role")).toBe("group");
    expect(container.querySelectorAll("div[aria-label]:not([role])")).toHaveLength(0);
    expect(screen.queryAllByRole("img")).toHaveLength(0);
    expect(screen.queryAllByRole("heading")).toHaveLength(0);
    expect(screen.queryAllByRole("status")).toHaveLength(0);
    expect(hud.querySelectorAll("button")).toHaveLength(1);

    expect(hud.textContent).toContain("60%");
    expect(hud.textContent).toContain("30%");
    expect(hud.textContent).toContain("10%");

    const rects = hud.querySelectorAll("svg rect");
    expect(rects).toHaveLength(3);
    for (const rect of rects) {
      expect(Number.isNaN(Number(rect.getAttribute("width")))).toBe(false);
      expect(Number.isNaN(Number(rect.getAttribute("x")))).toBe(false);
    }

    const doneLegend = hud.querySelector("[data-segment-id='done']")!;
    fireEvent.pointerEnter(doneLegend);
    expect(screen.getByTestId("surface-telemetry-audio-hud-spotlight").textContent).toContain("완료 · 60%");
    expect(rects[0]?.getAttribute("opacity")).toBe("1");
    expect(rects[1]?.getAttribute("opacity")).toBe("0.34");
    fireEvent.pointerLeave(doneLegend);
    expect(screen.queryByTestId("surface-telemetry-audio-hud-spotlight")).toBeNull();

    const doingLegend = hud.querySelector("[data-segment-id='doing']")!;
    fireEvent.click(doingLegend);
    expect(doingLegend.getAttribute("data-pinned")).toBe("true");
    expect(screen.getByTestId("surface-telemetry-audio-hud-spotlight").textContent).toContain("진행 · 30%");

    const btn = screen.getByTestId("surface-telemetry-audio-btn");
    expect(btn.className).toContain("min-h-11");
    expect(btn.getAttribute("aria-pressed")).toBe("false");

    fireEvent.click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("true");
    expect(btn.textContent).toContain("브리핑 정지");
    expect(speak).toHaveBeenCalledTimes(1);
    const spokenUtter = speak.mock.calls[0]?.[0] as { text: string };
    expect(spokenUtter.text).toContain("진행 집중 3개 (30%)");

    fireEvent.click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("false");
    expect(cancel).toHaveBeenCalled();

    fireEvent.click(doingLegend);
    expect(screen.queryByTestId("surface-telemetry-audio-hud-spotlight")).toBeNull();
  });

  it("처음에는 '숫자로 보기' 한 줄로 접혀 있고, 눌러야 막대와 음성 브리핑이 보인다", () => {
    const { container } = render(
      <SurfaceTelemetryAudioHud
        title="학습 진도 분포"
        className="mb-4"
        segments={[{ id: "done", label: "완료", value: 6, tone: "good" }]}
      />,
    );
    const fold = container.querySelector<HTMLDetailsElement>("[data-surface-telemetry-fold]");
    const summary = fold?.querySelector("summary");
    expect(fold?.open).toBe(false);
    // 바깥 여백은 접힌 상자에 걸리고, 같은 이름이 여럿이어도 화면 읽기에서는 무엇의 숫자인지 구분된다.
    expect(fold?.className).toContain("mb-4");
    expect(summary?.textContent).toBe("숫자로 보기");
    expect(summary?.getAttribute("aria-label")).toBe("숫자로 보기: 학습 진도 분포");
    expect(summary?.className).toContain("min-h-11");
    expect(fold?.contains(screen.getByTestId("surface-telemetry-audio-btn"))).toBe(true);
    fireEvent.click(summary!);
    expect(fold?.open).toBe(true);
  });

  it("쪽 머리가 있는 화면에서는 한 줄도 차지하지 않고 그림 귀퉁이 단추 안으로 들어간다", () => {
    const { container } = render(
      <>
        <SceneHead scene="lesson" title="배우기" />
        <SurfaceTelemetryAudioHud title="학습 진도 분포" segments={[{ id: "done", label: "완료", value: 6, tone: "good" }]} />
      </>,
    );
    expect(container.querySelector("[data-surface-telemetry-fold]")).toBeNull();
    const panel = container.querySelector<HTMLElement>("[data-page-extras-panel]");
    expect(panel?.contains(screen.getByTestId("surface-telemetry-audio-btn"))).toBe(true);
    expect(panel?.dataset.open).toBe("false");
    fireEvent.click(screen.getByRole("button", { name: "소개·소리·숫자" }));
    expect(panel?.dataset.open).toBe("true");
  });

  it("영문(en) 로케일과 0값 세그먼트에서도 한글 노출 및 NaN 없이 안전하게 렌더링한다", () => {
    render(
      <SurfaceTelemetryAudioHud
        title="Material Distribution"
        summaryBadge="0 matched"
        locale="en"
        segments={[
          { id: "tex", label: "Textures", value: 0, tone: "accent" },
          { id: "mod", label: "3D Models", value: Number.NaN, tone: "cool" },
        ]}
      />,
    );

    const hud = screen.getByTestId("surface-telemetry-audio-hud");
    expect(hud.textContent).not.toMatch(/[가-힣]/u);
    const rects = hud.querySelectorAll("svg rect");
    expect(rects).toHaveLength(1);
    expect(rects[0]?.getAttribute("width")).toBe("360");
  });

  it("active가 false로 바뀌면 진행 중인 음성을 취소하고 재생 버튼을 초기화한다", () => {
    const speak = vi.fn();
    const cancel = vi.fn();
    vi.stubGlobal("speechSynthesis", { speak, cancel });
    vi.stubGlobal(
      "SpeechSynthesisUtterance",
      class {
        text: string;
        lang = "";
        rate = 1;
        onend: (() => void) | null = null;
        onerror: (() => void) | null = null;
        constructor(text: string) {
          this.text = text;
        }
      },
    );

    const { rerender } = render(
      <SurfaceTelemetryAudioHud
        title="활동 분포"
        active={false}
        segments={[{ id: "a", label: "항목", value: 3, tone: "good" }]}
      />,
    );
    expect(cancel).not.toHaveBeenCalled();

    rerender(
      <SurfaceTelemetryAudioHud
        title="활동 분포"
        active
        segments={[{ id: "a", label: "항목", value: 3, tone: "good" }]}
      />,
    );
    const btn = screen.getByTestId("surface-telemetry-audio-btn");
    fireEvent.click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("true");
    expect(speak).toHaveBeenCalledTimes(1);
    cancel.mockClear();

    rerender(
      <SurfaceTelemetryAudioHud
        title="활동 분포"
        active={false}
        segments={[{ id: "a", label: "항목", value: 3, tone: "good" }]}
      />,
    );
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(btn.getAttribute("aria-pressed")).toBe("false");
    expect(btn.textContent).toContain("음성 브리핑");
  });

  it("긴 음성도 실제로 끝날 때까지 중지할 수 있으며 이전 음성의 늦은 콜백은 새 재생을 끄지 않는다", () => {
    vi.useFakeTimers();
    try {
      const speak = vi.fn<(utterance: SpeechSynthesisUtterance) => void>();
      const cancel = vi.fn();
      vi.stubGlobal("speechSynthesis", { speak, cancel });
      vi.stubGlobal("SpeechSynthesisUtterance", class {
        lang = "";
        rate = 1;
        onend: (() => void) | null = null;
        onerror: (() => void) | null = null;
        constructor(readonly text: string) {}
      });
      const hud = (active: boolean) => <SurfaceTelemetryAudioHud title="긴 브리핑" active={active}
        segments={[{ id: "a", label: "항목", value: 3 }]} />;
      const { rerender, unmount } = render(hud(false));
      expect(cancel).not.toHaveBeenCalled();
      rerender(hud(true));
      const btn = screen.getByTestId("surface-telemetry-audio-btn");
      fireEvent.click(btn);
      const firstUtter = speak.mock.calls[0]![0];
      const lateEnd = firstUtter.onend;
      const lateError = firstUtter.onerror;
      act(() => { vi.advanceTimersByTime(6000); });
      expect(btn.getAttribute("aria-pressed")).toBe("true");
      expect(btn.textContent).toContain("브리핑 정지");
      expect(cancel).not.toHaveBeenCalled();

      rerender(hud(false));
      expect(cancel).toHaveBeenCalledTimes(1);
      expect(btn.getAttribute("aria-pressed")).toBe("false");

      rerender(hud(true));
      fireEvent.click(btn);
      const secondUtter = speak.mock.calls[1]![0];
      act(() => {
        lateEnd?.call(firstUtter, {} as SpeechSynthesisEvent);
        lateError?.call(firstUtter, {} as SpeechSynthesisErrorEvent);
      });
      expect(btn.getAttribute("aria-pressed")).toBe("true");
      act(() => secondUtter.onend?.call(secondUtter, {} as SpeechSynthesisEvent));
      expect(btn.getAttribute("aria-pressed")).toBe("false");
      unmount();
      expect(cancel).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("음성 시작에 실패한 HUD는 잠시 표시만 유지하며 다른 HUD의 재생에 관여하지 않는다", () => {
    vi.useFakeTimers();
    try {
      const speak = vi.fn().mockImplementationOnce(() => { throw new Error("speech unavailable"); });
      const cancel = vi.fn();
      vi.stubGlobal("speechSynthesis", { speak, cancel });
      vi.stubGlobal("SpeechSynthesisUtterance", class {});
      const { unmount } = render(<>
        <SurfaceTelemetryAudioHud title="첫 HUD" audioButtonTestId="first-audio" segments={[]} />
        <SurfaceTelemetryAudioHud title="둘째 HUD" audioButtonTestId="second-audio" segments={[]} />
      </>);
      const first = screen.getByTestId("first-audio");
      const second = screen.getByTestId("second-audio");
      fireEvent.click(first);
      fireEvent.click(second);
      expect(speak).toHaveBeenCalledTimes(2);
      expect(first.getAttribute("aria-pressed")).toBe("true");
      act(() => { vi.advanceTimersByTime(1100); });
      expect(first.getAttribute("aria-pressed")).toBe("false");
      expect(second.getAttribute("aria-pressed")).toBe("true");
      expect(cancel).not.toHaveBeenCalled();
      unmount();
      expect(cancel).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("다른 HUD가 새 브리핑을 맡으면 이전 HUD나 처음부터 닫힌 HUD는 새 음성을 취소하지 않는다", () => {
    const speak = vi.fn<(utterance: SpeechSynthesisUtterance) => void>();
    const cancel = vi.fn();
    vi.stubGlobal("speechSynthesis", { speak, cancel });
    vi.stubGlobal("SpeechSynthesisUtterance", class {
      lang = "";
      rate = 1;
      onend: (() => void) | null = null;
      onerror: (() => void) | null = null;
      constructor(readonly text: string) {}
    });
    const show = (first: boolean, firstActive = true) => <>
      {first ? <SurfaceTelemetryAudioHud key="first" title="첫 HUD" active={firstActive}
        audioButtonTestId="first-audio" segments={[]} /> : null}
      <SurfaceTelemetryAudioHud key="second" title="둘째 HUD" audioButtonTestId="second-audio" segments={[]} />
      <SurfaceTelemetryAudioHud key="closed" title="닫힌 HUD" active={false}
        audioButtonTestId="closed-audio" segments={[]} />
    </>;
    const { rerender } = render(show(true));
    fireEvent.click(screen.getByTestId("first-audio"));
    fireEvent.click(screen.getByTestId("second-audio"));
    expect(speak).toHaveBeenCalledTimes(2);
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("first-audio").getAttribute("aria-pressed")).toBe("false");
    expect(screen.getByTestId("second-audio").getAttribute("aria-pressed")).toBe("true");
    rerender(show(true, false));
    fireEvent.click(screen.getByTestId("closed-audio"));
    rerender(show(false));
    expect(speak).toHaveBeenCalledTimes(2);
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("second-audio").getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByTestId("second-audio"));
    expect(cancel).toHaveBeenCalledTimes(2);
    expect(screen.getByTestId("second-audio").getAttribute("aria-pressed")).toBe("false");
  });
});
