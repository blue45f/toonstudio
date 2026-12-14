// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { StrictMode, useLayoutEffect } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SiteExperienceContext } from "./site-experience-context";
import { useAtelierMotion } from "./use-atelier-motion";
import type { AtelierMotionOptions } from "./use-atelier-motion";

const observers: ControlledObserver[] = [];
let pageVisibility: DocumentVisibilityState = "visible";
let media: EventTarget & { matches: boolean };
let connection: EventTarget & { saveData: boolean };

class ControlledObserver implements IntersectionObserver {
  readonly root = null;
  readonly rootMargin = "0px";
  readonly scrollMargin = "0px";
  readonly thresholds = [0.08];
  readonly disconnect = vi.fn();
  private target: Element | undefined;

  constructor(private readonly callback: IntersectionObserverCallback) {
    observers.push(this);
  }

  observe(target: Element) { this.target = target; }
  unobserve() {}
  takeRecords(): IntersectionObserverEntry[] { return []; }

  emit(visible: boolean) {
    if (!this.target) throw new Error("관측할 요소가 없습니다.");
    const bounds = new DOMRectReadOnly(0, 0, 100, 100);
    // disconnect 이후에도 보내서 이미 예약된 이전 콜백을 재현한다.
    this.callback([{
      target: this.target, time: performance.now(), rootBounds: null, boundingClientRect: bounds,
      intersectionRect: bounds, intersectionRatio: visible ? 1 : 0, isIntersecting: visible,
    }], this);
  }
}

function MotionProbe({ options, onCommit }: {
  readonly options?: AtelierMotionOptions;
  readonly onCommit?: (running: boolean) => void;
}) {
  const motion = useAtelierMotion(options);
  useLayoutEffect(() => { onCommit?.(motion.running); });
  return (
    <div ref={motion.hostRef}>
      <output aria-label="동작 상태">{motion.running ? "재생" : "정지"}</output>
      <output aria-label="모션 설정">{String(motion.motionAllowed)}</output>
      <output aria-label="데이터 절약">{String(motion.saveData)}</output>
      <button type="button" onClick={() => motion.setPaused((value) => !value)}>멈춤 전환</button>
    </div>
  );
}

function latestObserver() {
  const observer = observers.at(-1);
  if (!observer) throw new Error("가시성 관측이 시작되지 않았습니다.");
  return observer;
}

function changePageVisibility(value: DocumentVisibilityState) {
  pageVisibility = value;
  document.dispatchEvent(new Event("visibilitychange"));
}

const expectRunning = (running: boolean) => {
  expect(screen.getByLabelText("동작 상태").textContent).toBe(running ? "재생" : "정지");
};

beforeEach(() => {
  observers.length = 0;
  pageVisibility = "visible";
  media = Object.assign(new EventTarget(), { matches: false });
  connection = Object.assign(new EventTarget(), { saveData: false });
  vi.stubGlobal("IntersectionObserver", ControlledObserver);
  vi.stubGlobal("matchMedia", () => media);
  vi.stubGlobal("navigator", { connection });
  vi.spyOn(document, "visibilityState", "get").mockImplementation(() => pageVisibility);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("정지 화면의 모션 가시성 관측", () => {
  it("관측을 요청하지 않은 화면은 탭 가시성 변화로 갱신하지 않는다", () => {
    const added = vi.spyOn(document, "addEventListener");
    const onCommit = vi.fn();
    render(<MotionProbe options={{ observeVisibility: false }} onCommit={onCommit} />);
    const commits = onCommit.mock.calls.length;
    expect(observers).toHaveLength(0);
    expect(added.mock.calls.filter(([type]) => type === "visibilitychange")).toHaveLength(0);

    act(() => changePageVisibility("hidden"));
    act(() => changePageVisibility("visible"));
    expectRunning(false);
    expect(onCommit).toHaveBeenCalledTimes(commits);
  });

  it("옵션을 생략하면 화면 안팎·탭 숨김·직접 멈춤을 기존대로 따른다", () => {
    const onCommit = vi.fn();
    render(<MotionProbe onCommit={onCommit} />);
    const observer = latestObserver();
    expectRunning(false);
    act(() => observer.emit(true));
    expectRunning(true);
    const commits = onCommit.mock.calls.length;
    act(() => observer.emit(true));
    expect(onCommit).toHaveBeenCalledTimes(commits);
    act(() => observer.emit(false));
    expectRunning(false);
    act(() => observer.emit(true));
    act(() => changePageVisibility("hidden"));
    expectRunning(false);
    act(() => changePageVisibility("visible"));
    expectRunning(true);
    fireEvent.click(screen.getByRole("button", { name: "멈춤 전환" }));
    act(() => observer.emit(false));
    act(() => observer.emit(true));
    expectRunning(false);
    fireEvent.click(screen.getByRole("button", { name: "멈춤 전환" }));
    expectRunning(true);
  });

  it("정지 후 다시 관측하면 이전 true를 쓰지 않고 새 화면 안 알림을 기다린다", () => {
    const onCommit = vi.fn();
    const view = render(<MotionProbe onCommit={onCommit} />);
    const previous = latestObserver();
    act(() => previous.emit(true));
    expectRunning(true);
    view.rerender(<MotionProbe options={{ observeVisibility: false }} onCommit={onCommit} />);
    expect(previous.disconnect).toHaveBeenCalledOnce();
    expectRunning(false);
    onCommit.mockClear();
    view.rerender(<MotionProbe options={{ observeVisibility: true }} onCommit={onCommit} />);
    const current = latestObserver();
    expect(current).not.toBe(previous);
    expect(onCommit.mock.calls.every(([running]) => running === false)).toBe(true);

    act(() => previous.emit(true));
    act(() => changePageVisibility("visible"));
    expectRunning(false);
    act(() => current.emit(false));
    expectRunning(false);
    act(() => current.emit(true));
    expectRunning(true);
    act(() => previous.emit(false));
    expectRunning(true);
  });

  it("정지 중 탭이 숨겨졌다면 새 관측의 화면 안 알림만으로 재생하지 않는다", () => {
    const view = render(<MotionProbe />);
    act(() => latestObserver().emit(true));
    expectRunning(true);
    view.rerender(<MotionProbe options={{ observeVisibility: false }} />);
    act(() => changePageVisibility("hidden"));
    view.rerender(<MotionProbe options={{ observeVisibility: true }} />);
    expectRunning(false);
    act(() => latestObserver().emit(true));
    expectRunning(false);
    act(() => changePageVisibility("visible"));
    expectRunning(true);
  });

  it("관측 해제와 unmount 뒤에는 이전 콜백으로 갱신하지 않고 구독을 정리한다", () => {
    const added = vi.spyOn(document, "addEventListener");
    const removed = vi.spyOn(document, "removeEventListener");
    const onCommit = vi.fn();
    const view = render(<MotionProbe onCommit={onCommit} />);
    const observer = latestObserver();
    const listener = added.mock.calls.find(([type]) => type === "visibilitychange")?.[1];
    view.rerender(<MotionProbe options={{ observeVisibility: false }} onCommit={onCommit} />);
    expect(removed).toHaveBeenCalledWith("visibilitychange", listener);
    const commits = onCommit.mock.calls.length;
    act(() => observer.emit(true));
    act(() => {
      if (typeof listener === "function") listener(new Event("visibilitychange"));
      else listener?.handleEvent(new Event("visibilitychange"));
    });
    expect(onCommit).toHaveBeenCalledTimes(commits);
    expectRunning(false);
    view.rerender(<MotionProbe onCommit={onCommit} />);
    const activeObserver = latestObserver();
    const activeListener = added.mock.calls.filter(([type]) => type === "visibilitychange").at(-1)?.[1];
    const activeCommits = onCommit.mock.calls.length;
    view.unmount();
    expect(activeObserver.disconnect).toHaveBeenCalledOnce();
    expect(removed).toHaveBeenCalledWith("visibilitychange", activeListener);
    act(() => activeObserver.emit(true));
    expect(onCommit).toHaveBeenCalledTimes(activeCommits);
  });

  it("StrictMode가 정리한 첫 관측의 콜백을 무시한다", () => {
    render(<StrictMode><MotionProbe /></StrictMode>);
    const previous = observers[0];
    const current = latestObserver();
    if (!previous || previous === current) throw new Error("StrictMode의 재구독이 필요합니다.");
    expect(previous.disconnect).toHaveBeenCalledOnce();
    act(() => previous.emit(true));
    expectRunning(false);
    act(() => current.emit(true));
    expectRunning(true);
    act(() => previous.emit(false));
    expectRunning(true);
  });

  it("정지 중에도 모션 감소·데이터 절약·방문자의 calm 선택을 반영한다", () => {
    const options = { observeVisibility: false, honorDefaultCalm: false };
    const frame = (modeChosen: boolean) => (
      <SiteExperienceContext.Provider value={{ mode: "calm", modeChosen, setMode: vi.fn() }}>
        <MotionProbe options={options} />
      </SiteExperienceContext.Provider>
    );
    const view = render(frame(false));
    expect(screen.getByLabelText("모션 설정").textContent).toBe("true");
    act(() => { media.matches = true; media.dispatchEvent(new Event("change")); });
    expect(screen.getByLabelText("모션 설정").textContent).toBe("false");
    act(() => { media.matches = false; media.dispatchEvent(new Event("change")); });
    expect(screen.getByLabelText("모션 설정").textContent).toBe("true");
    act(() => { connection.saveData = true; connection.dispatchEvent(new Event("change")); });
    expect(screen.getByLabelText("데이터 절약").textContent).toBe("true");
    view.rerender(frame(true));
    expect(screen.getByLabelText("모션 설정").textContent).toBe("false");
    expectRunning(false);
    expect(observers).toHaveLength(0);
  });

  it("가시성을 끈 상태에서도 구형 WebKit의 모션 설정 구독을 유지하고 정리한다", () => {
    let notify: (() => void) | undefined;
    const legacyMedia = {
      matches: false,
      addListener: vi.fn((listener: () => void) => { notify = listener; }),
      removeListener: vi.fn(),
    };
    vi.stubGlobal("matchMedia", () => legacyMedia);
    const view = render(<MotionProbe options={{ observeVisibility: false }} />);
    act(() => { legacyMedia.matches = true; notify?.(); });
    expect(screen.getByLabelText("모션 설정").textContent).toBe("false");
    view.unmount();
    expect(legacyMedia.removeListener).toHaveBeenCalledWith(notify);
  });

  it("IntersectionObserver가 없는 환경에서는 관측을 켜도 재생하지 않는다", () => {
    vi.stubGlobal("IntersectionObserver", undefined);
    render(<MotionProbe />);
    act(() => changePageVisibility("visible"));
    expectRunning(false);
  });
});
