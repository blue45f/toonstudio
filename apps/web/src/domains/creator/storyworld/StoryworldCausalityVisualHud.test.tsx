// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";
import { StoryworldCausalityVisualHud } from "./StoryworldCausalityVisualHud";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  useI18n.setState({ lang: "ko" });
});

const counts = { sceneCount: 6, characterCount: 3, factCount: 8, issueCount: 2 };

function mockSpeech() {
  class Speech {
    constructor(readonly text: string) {}
  }
  vi.stubGlobal("SpeechSynthesisUtterance", Speech);
  const synth = { speak: vi.fn<(utterance: SpeechSynthesisUtterance) => void>(), cancel: vi.fn(), speaking: false, pending: false };
  vi.stubGlobal("speechSynthesis", synth);
  return synth;
}

describe("세계관 요약", () => {
  it("원고 수치를 그림과 함께 보여 주고 해당 편집 영역으로 이동한다", () => {
    const onOpen = vi.fn();
    render(<StoryworldCausalityVisualHud {...counts} onOpen={onOpen} />);
    const hud = screen.getByTestId("storyworld-causality-visual-hud");
    for (const name of ["장면 6 · 편집", "세계관 설정 8 · 편집", "등장인물 3 · 편집", "확인할 점 2 · 목록 열기"]) {
      const action = within(hud).getByRole("button", { name });
      expect(action.querySelector("img")).not.toBeNull();
      fireEvent.click(action);
    }
    expect(onOpen.mock.calls).toEqual([["scene"], ["fact"], ["character"], ["issues"]]);
    act(() => useI18n.setState({ lang: "en" }));
    expect(hud.textContent).toContain("Story overview");
    expect(hud.textContent).not.toMatch(/[가-힣]/u);
  });

  it("듣기를 누를 때에만 실제 원고 수치를 읽고 예전 재생의 종료 알림은 무시한다", () => {
    const synth = mockSpeech();
    render(<StoryworldCausalityVisualHud {...counts} onOpen={vi.fn()} />);
    const button = screen.getByTestId("storyworld-causality-audio-btn");
    expect(button.className).toContain("min-h-11");
    expect(button.className).toContain("focus-visible:outline-2");
    expect(synth.speak).not.toHaveBeenCalled();
    fireEvent.click(button);
    const first = synth.speak.mock.calls[0]![0];
    expect(first.lang).toBe("ko-KR");
    expect(first.text).toContain("장면은 6개");
    expect(first.text).toContain("확인할 점은 2건");
    expect(button.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(button);
    expect(synth.cancel).toHaveBeenCalledTimes(1);
    expect(button.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(button);
    act(() => first.onend?.call(first, new Event("end") as SpeechSynthesisEvent));
    expect(button.getAttribute("aria-pressed")).toBe("true");
    const second = synth.speak.mock.calls[1]![0];
    act(() => second.onend?.call(second, new Event("end") as SpeechSynthesisEvent));
    expect(button.getAttribute("aria-pressed")).toBe("false");
  });

  it("다른 낭독을 중단하지 않고 읽을 수 없을 때는 같은 내용을 글로 보여 준다", () => {
    const synth = mockSpeech();
    synth.speaking = true;
    const view = render(<StoryworldCausalityVisualHud {...counts} onOpen={vi.fn()} />);
    const button = screen.getByRole("button", { name: "요약 듣기" });
    fireEvent.click(button);
    expect(screen.getByRole("status").textContent).toContain("확인할 점은 2건");
    expect(button.getAttribute("aria-pressed")).toBe("false");
    view.unmount();
    expect(synth.cancel).not.toHaveBeenCalled();
  });

  it("작품이 바뀌거나 요약을 닫으면 읽던 문장을 멈춘다", () => {
    const synth = mockSpeech();
    const view = render(<StoryworldCausalityVisualHud {...counts} onOpen={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "요약 듣기" }));
    view.rerender(<StoryworldCausalityVisualHud {...counts} sceneCount={9} onOpen={vi.fn()} />);
    expect(synth.cancel).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "요약 듣기" }).getAttribute("aria-pressed")).toBe("false");
  });
});
