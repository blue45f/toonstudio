// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SiteExperienceContext } from "@/shared/components/site-experience/site-experience-context";
import type { SiteExperienceSettings } from "@/shared/components/site-experience/site-experience-context";

import { resetPrintPageBudget } from "./print-page-budget";
import type { PrintRevealOptions } from "./use-print-reveal";
import { usePrintReveal } from "./use-print-reveal";

interface Observed { readonly callback: IntersectionObserverCallback; element?: Element }
let observers: Observed[] = [];
let reduced = false;
const finished = vi.fn();

class FakeIntersectionObserver {
  private readonly record: Observed;
  constructor(callback: IntersectionObserverCallback) { this.record = { callback }; observers.push(this.record); }
  observe(element: Element) { this.record.element = element; }
  unobserve() {}
  disconnect() { observers = observers.filter((record) => record !== this.record); }
  takeRecords() { return []; }
}

function show(testId: string, ratio = 1) {
  const element = screen.getByTestId(testId);
  act(() => {
    for (const record of observers.filter((item) => item.element === element)) {
      record.callback([{ isIntersecting: ratio > 0, intersectionRatio: ratio, intersectionRect: { height: ratio * 400 }, target: element } as unknown as IntersectionObserverEntry], {} as IntersectionObserver);
    }
  });
}

const stateOf = (testId: string) => screen.getByTestId(testId).getAttribute("data-state");
const wait = (ms: number) => act(() => new Promise((resolve) => { setTimeout(resolve, ms); }));

function Probe({ id, options }: { readonly id: string; readonly options: PrintRevealOptions }) {
  const motion = usePrintReveal(options);
  return (
    <div ref={motion.ref} data-testid={id} data-state={motion.state} data-hero={String(motion.heroToken)}>
      <button type="button" data-pm-replay="" onClick={(event) => motion.replay({ instant: event.detail === 0 })}>replay</button>
    </div>
  );
}

function renderProbes(probes: readonly { id: string; options: PrintRevealOptions }[], settings: SiteExperienceSettings | null = null) {
  return render(
    <SiteExperienceContext.Provider value={settings}>
      {probes.map((probe) => <Probe key={probe.id} id={probe.id} options={probe.options} />)}
    </SiteExperienceContext.Provider>,
  );
}

const calm = (modeChosen: boolean): SiteExperienceSettings => ({ mode: "calm", setMode: () => {}, modeChosen });

beforeEach(() => {
  observers = [];
  reduced = false;
  finished.mockReset();
  sessionStorage.clear();
  localStorage.clear();
  resetPrintPageBudget();
  vi.stubGlobal("IntersectionObserver", FakeIntersectionObserver);
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: reduced && query.includes("reduce"), media: query, addEventListener() {}, removeEventListener() {} }));
  Element.prototype.getAnimations = function getAnimations() { return [{ finish: finished, finished: new Promise(() => {}) } as unknown as Animation]; };
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(navigator, "connection");
  Reflect.deleteProperty(Element.prototype, "getAnimations");
});

describe("usePrintReveal — 차분히·모션 감소·데이터 절약", () => {
  it("저장값 없는 기본 calm 이면 그린다(첫 방문자도 그림이 그려지는 것을 본다)", () => {
    renderProbes([{ id: "a", options: { trigger: "view" } }], calm(false));
    show("a");
    expect(stateOf("a")).toBe("playing");
  });

  it("직접 고른 calm 이면 끝 그림 — 100ms 뒤에도 재생 0", async () => {
    renderProbes([{ id: "a", options: { trigger: "view" } }], calm(true));
    show("a");
    await wait(100);
    expect(stateOf("a")).toBe("static");
  });

  it("사이트 틀 밖 화면(404)이어도 저장해 둔 calm 을 읽어 끝 그림", async () => {
    localStorage.setItem("toonstudio:site-experience:v1", "calm");
    renderProbes([{ id: "a", options: { trigger: "view" } }]);
    show("a");
    await wait(100);
    expect(stateOf("a")).toBe("static");
  });

  it("OS 모션 감소면 끝 그림이고 다시 그리기도 즉시 끝 그림", () => {
    reduced = true;
    renderProbes([{ id: "a", options: { trigger: "view" } }]);
    show("a");
    expect(stateOf("a")).toBe("static");
    fireEvent.click(screen.getByText("replay"));
    expect(stateOf("a")).toBe("done");
  });

  it("데이터 절약(navigator.connection.saveData)이면 끝 그림", () => {
    Object.defineProperty(navigator, "connection", { value: { saveData: true }, configurable: true });
    renderProbes([{ id: "a", options: { trigger: "view" } }]);
    show("a");
    expect(stateOf("a")).toBe("static");
  });
});

describe("usePrintReveal — 시작 방식과 끊기", () => {
  it("view: 화면에 들어오면 시작, 손대면(pointerdown·keydown·wheel) 바로 끝 그림", () => {
    for (const type of ["pointerDown", "keyDown", "wheel"] as const) {
      cleanup();
      resetPrintPageBudget();
      renderProbes([{ id: "a", options: { trigger: "view" } }]);
      expect(stateOf("a")).toBe("armed");
      show("a");
      expect(stateOf("a")).toBe("playing");
      fireEvent[type](screen.getByTestId("a"));
      expect(stateOf("a")).toBe("done");
    }
    expect(finished).toHaveBeenCalled();
  });

  it("action: 스스로 재생하지 않고, 누르면 그리며, 키보드로 누르면 0ms(끝 그림)", async () => {
    renderProbes([{ id: "a", options: { trigger: "action" } }]);
    show("a");
    expect(stateOf("a")).toBe("static");
    fireEvent.click(screen.getByText("replay"), { detail: 1 });
    await wait(40);
    expect(stateOf("a")).toBe("playing");
    fireEvent.click(screen.getByText("replay"), { detail: 0 });
    expect(stateOf("a")).toBe("done");
  });

  it("session: 세션에 한 번 — 다 본 뒤 다시 열면 처음부터 끝 그림", () => {
    renderProbes([{ id: "a", options: { trigger: "session", sessionKey: "k" } }]);
    show("a");
    expect(stateOf("a")).toBe("playing");
    fireEvent.pointerDown(screen.getByTestId("a"));
    cleanup();
    resetPrintPageBudget();
    renderProbes([{ id: "b", options: { trigger: "session", sessionKey: "k" } }]);
    expect(stateOf("b")).toBe("done");
  });

  it("재생 중 화면 밖으로 나가거나 탭이 숨으면 끝 그림, 숨은 탭에서는 시작하지 않는다", () => {
    renderProbes([{ id: "a", options: { trigger: "view" } }, { id: "b", options: { trigger: "view" } }]);
    show("a");
    expect(stateOf("a")).toBe("playing");
    show("a", 0);
    expect(stateOf("a")).toBe("done");

    Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
    show("b");
    expect(stateOf("b")).toBe("armed");
    Reflect.deleteProperty(document, "visibilityState");
  });
});

describe("usePrintReveal — 쪽 예산과 동시 재생", () => {
  it("동시에 도는 그림은 둘까지 — 셋째는 끝 그림", () => {
    renderProbes(["a", "b", "c"].map((id) => ({ id, options: { trigger: "view" } })));
    show("a");
    show("b");
    show("c");
    expect([stateOf("a"), stateOf("b"), stateOf("c")]).toEqual(["playing", "playing", "done"]);
  });

  it("쪽마다 스스로 재생 셋 — 넷째는 static, 판 맞춤(hero)은 하나뿐", () => {
    renderProbes([
      { id: "a", options: { trigger: "view", budget: "hero" } },
      { id: "b", options: { trigger: "view", budget: "hero" } },
      { id: "c", options: { trigger: "view" } },
      { id: "d", options: { trigger: "view" } },
    ]);
    expect([stateOf("a"), stateOf("b"), stateOf("c"), stateOf("d")]).toEqual(["armed", "armed", "armed", "static"]);
    expect(screen.getByTestId("a").getAttribute("data-hero")).toBe("true");
    expect(screen.getByTestId("b").getAttribute("data-hero")).toBe("false");
  });
});
