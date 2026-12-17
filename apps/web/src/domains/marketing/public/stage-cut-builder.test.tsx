// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";
import { WEBTOON_STAGES } from "@/shared/navigation/webtoon-stages";

import { StageCutBuilder } from "./stage-cut-builder";
import { STAGE_CUT_STEPS } from "./stage-cut-steps";

const motion = vi.hoisted(() => ({ allowed: true }));
vi.mock("@/shared/components/site-experience/use-atelier-motion", () => ({
  useAtelierMotion: () => ({ motionAllowed: motion.allowed }),
}));

let notify: ((visible: boolean) => void) | null = null;
class ViewObserver {
  constructor(private readonly callback: IntersectionObserverCallback) {}
  observe(target: Element) {
    notify = (visible) => this.callback([{ isIntersecting: visible, target } as IntersectionObserverEntry], this as unknown as IntersectionObserver);
  }
  disconnect() {}
  unobserve() {}
  takeRecords() { return []; }
}

const initialLanguage = useI18n.getState().lang;
const CSS = "apps/web/src/domains/marketing/public/stage-cut-builder.css";

beforeEach(() => {
  motion.allowed = true;
  notify = null;
  useI18n.setState({ lang: "ko" });
  vi.stubGlobal("IntersectionObserver", ViewObserver);
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: false, media: query, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  useI18n.setState({ lang: initialLanguage });
});

const mount = (entry = "/about/studio", title = "한 화가 되기까지") => render(
  <MemoryRouter initialEntries={[entry]}>
    <StageCutBuilder titleId="t" title={title} more={[{ label: title, to: "/studio" }]} />
  </MemoryRouter>,
);
const builder = () => document.querySelector<HTMLElement>("[data-stage-cut]");
const openLink = () => builder()?.querySelector<HTMLAnchorElement>('[data-tone="fill"]');
const range = () => screen.getByRole("slider", { name: "제작 단계" });

describe("한 컷이 완성되는 일곱 단계", () => {
  it("일곱 단계 이름은 두 글자이고 각 단계는 실제 도구 주소로 간다", () => {
    expect(STAGE_CUT_STEPS.map((step) => step.ko)).toEqual(["기획", "인물", "콘티", "작화", "검수", "저장", "연재"]);
    for (const step of STAGE_CUT_STEPS) {
      expect([...step.ko]).toHaveLength(2);
      expect(WEBTOON_STAGES[step.id].href).toMatch(/^\//u);
    }
  });

  it("화면에 들어오면 기획부터 연재까지 한 칸씩 채우고, 끝나면 멈춘다", () => {
    vi.useFakeTimers();
    mount();
    expect(builder()?.getAttribute("data-step")).toBe("0");
    expect(openLink()?.textContent).toBe("기획 열기");
    act(() => notify?.(true));
    act(() => { vi.advanceTimersByTime(720 * 3); });
    expect(builder()?.getAttribute("data-step")).toBe("3");
    act(() => { vi.advanceTimersByTime(720 * 10); });
    expect(builder()?.getAttribute("data-step")).toBe("6");
    expect(openLink()?.getAttribute("href")).toBe(WEBTOON_STAGES.release.href);
    // 연재 단계에서는 원고가 폰 화면 안으로 들어가고, 앞 단계의 층이 모두 켜져 있다.
    expect(builder()?.querySelector(".stage-cut__page")?.getAttribute("data-release")).toBe("true");
    expect([...(builder()?.querySelectorAll(".stage-cut__layer") ?? [])].every((layer) => layer.getAttribute("data-on") === "true")).toBe(true);
  });

  it("막대를 움직이면 자동 진행이 멈추고 그 단계의 도구 단추로 바뀐다", () => {
    vi.useFakeTimers();
    mount();
    act(() => notify?.(true));
    fireEvent.change(range(), { target: { value: "2" } });
    expect(builder()?.getAttribute("data-step")).toBe("2");
    expect(openLink()?.textContent).toBe("콘티 열기");
    expect(openLink()?.getAttribute("href")).toBe(WEBTOON_STAGES.script.href);
    expect(range().getAttribute("aria-valuetext")).toBe("3/7 콘티");
    act(() => { vi.advanceTimersByTime(720 * 10); });
    expect(builder()?.getAttribute("data-step")).toBe("2");
  });

  it("그림을 누르면 다음 단계로 가고, 마지막 다음은 처음이다", () => {
    mount("/about/studio?stage=save");
    const frame = builder()?.querySelector<HTMLElement>(".stage-cut__frame");
    if (!frame) throw new Error("그림이 필요합니다.");
    expect(frame.getAttribute("aria-hidden")).toBe("true");
    fireEvent.click(frame);
    expect(builder()?.getAttribute("data-stage-cut")).toBe("release");
    fireEvent.click(frame);
    expect(builder()?.getAttribute("data-stage-cut")).toBe("plan");
  });

  it("움직임을 줄이면 완성된 그림으로 시작하고 저절로 움직이지 않는다", () => {
    motion.allowed = false;
    mount();
    expect(builder()?.getAttribute("data-step")).toBe("6");
    expect(notify).toBeNull();
  });

  it("채운 단추 하나·⋯ 하나·막대 하나만 누르는 자리이고 영어에는 한글이 없다", () => {
    useI18n.setState({ lang: "en" });
    mount("/about/studio?stage=art", "Making an episode");
    const root = builder();
    expect(root?.querySelectorAll('a, button, input')).toHaveLength(3);
    expect(openLink()?.textContent).toBe("Open Ink");
    const names = [...(root?.querySelectorAll("[aria-label], [aria-valuetext]") ?? [])]
      .map((node) => `${node.getAttribute("aria-label") ?? ""} ${node.getAttribute("aria-valuetext") ?? ""}`).join(" ");
    expect(`${root?.textContent ?? ""} ${names}`).not.toMatch(/[가-힣]/u);
  });

  it("CSS는 원시 색·보라·무한 반복이 없고 움직임 줄이기와 고대비를 따른다", () => {
    const css = readFileSync(CSS, "utf8");
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?)\s*\(/u);
    expect(css).not.toMatch(/animation\s*:[^;]*infinite|transition\s*:\s*all/u);
    expect(css).toContain("@media (prefers-reduced-motion: reduce)");
    expect(css).toContain("@media (forced-colors: active)");
    expect(css).toMatch(/\.stage-cut__title \{[^}]*white-space: nowrap;/u);
    expect(css).toMatch(/\.stage-cut__rail \{[^}]*block-size: 2\.75rem;/u);
  });
});
