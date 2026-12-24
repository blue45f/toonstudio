// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { inferAiRecoveryCode } from "./ai-recovery-code";

const KEY = "toonstudio.generative-ai.v1";
const INITIAL_LANGUAGE = useI18n.getState().lang;

/** 새로 고침처럼 저장된 값부터 다시 읽는다. */
async function reload() {
  vi.resetModules();
  document.documentElement.removeAttribute("data-generative-ai");
  return import("./generative-ai-switch");
}

function fromOtherTab(key: string | null, newValue: string | null) {
  window.dispatchEvent(new StorageEvent("storage", { key, newValue }));
}

beforeEach(() => {
  localStorage.clear();
  useI18n.setState({ lang: "ko" });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
  useI18n.setState({ lang: INITIAL_LANGUAGE });
  document.documentElement.removeAttribute("data-generative-ai");
});

describe("생성형 AI 쓰기 설정", () => {
  it("정한 적이 없으면 켜져 있다", async () => {
    const { isGenerativeAiOn } = await reload();
    expect(isGenerativeAiOn()).toBe(true);
    expect(document.documentElement.hasAttribute("data-generative-ai")).toBe(false);
  });

  it("끈 값은 새로 고쳐도 남고, 다시 켠 값도 남는다", async () => {
    const first = await reload();
    expect(first.setGenerativeAiOn(false)).toBe(true);
    expect(first.isGenerativeAiOn()).toBe(false);
    expect(document.documentElement.getAttribute("data-generative-ai")).toBe("off");

    const second = await reload();
    expect(second.isGenerativeAiOn()).toBe(false);
    expect(document.documentElement.getAttribute("data-generative-ai")).toBe("off");

    expect(second.setGenerativeAiOn(true)).toBe(true);
    expect(document.documentElement.hasAttribute("data-generative-ai")).toBe(false);
    expect((await reload()).isGenerativeAiOn()).toBe(true);
  });

  it.each(["", "true", "OFF", "{\"on\":true}"])("망가진 값(%j)은 꺼짐으로 본다", async (raw) => {
    localStorage.setItem(KEY, raw);
    expect((await reload()).isGenerativeAiOn()).toBe(false);
  });

  it("저장소를 쓸 수 없으면 저장하지 못했다고 알리고 이 탭에서는 끈다", async () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("blocked"); });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("blocked"); });
    const { isGenerativeAiOn, setGenerativeAiOn } = await reload();
    expect(isGenerativeAiOn()).toBe(true);
    expect(setGenerativeAiOn(false)).toBe(false);
    expect(isGenerativeAiOn()).toBe(false);
  });

  it("공간이 없어 켠 값을 적지 못해도 끈 값을 남겨 두지 않는다", async () => {
    localStorage.setItem(KEY, "off");
    const { setGenerativeAiOn } = await reload();
    const full = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("quota"); });
    expect(setGenerativeAiOn(true)).toBe(true);
    full.mockRestore();
    expect((await reload()).isGenerativeAiOn()).toBe(true);
  });

  it("다른 탭에서 바꾼 값을 따르고, 저장소를 비운 것은 켜라는 뜻으로 보지 않는다", async () => {
    const { isGenerativeAiOn, subscribeGenerativeAi } = await reload();
    const heard = vi.fn();
    const stop = subscribeGenerativeAi(heard);
    fromOtherTab("toonstudio-theme", "dark");
    expect(heard).not.toHaveBeenCalled();
    fromOtherTab(KEY, "off");
    expect(isGenerativeAiOn()).toBe(false);
    fromOtherTab(null, null);
    fromOtherTab(KEY, null);
    expect(isGenerativeAiOn()).toBe(false);
    expect(heard).toHaveBeenCalledTimes(1);
    fromOtherTab(KEY, "on");
    expect(isGenerativeAiOn()).toBe(true);
    expect(heard).toHaveBeenCalledTimes(2);
    stop();
    fromOtherTab(KEY, "off");
    expect(heard).toHaveBeenCalledTimes(2);
  });

  it("뒤로 가기로 되살아난 화면은 그 사이에 꺼 둔 값을 다시 읽는다", async () => {
    const { isGenerativeAiOn } = await reload();
    localStorage.setItem(KEY, "off");
    window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: false }));
    expect(isGenerativeAiOn()).toBe(true);
    window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
    expect(isGenerativeAiOn()).toBe(false);
    localStorage.removeItem(KEY);
    window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
    expect(isGenerativeAiOn()).toBe(false);
  });

  it("끄는 순간 신호가 울리고, 다시 켜면 새 신호를 준다", async () => {
    const { GenerativeAiOffError, generativeAiOffSignal, setGenerativeAiOn } = await reload();
    const waiting = generativeAiOffSignal();
    expect(waiting.aborted).toBe(false);
    setGenerativeAiOn(false);
    expect(waiting.aborted).toBe(true);
    expect(waiting.reason).toBeInstanceOf(GenerativeAiOffError);
    expect(generativeAiOffSignal().aborted).toBe(true);
    setGenerativeAiOn(true);
    expect(generativeAiOffSignal().aborted).toBe(false);
    expect(waiting.aborted).toBe(true);
  });

  it("신호를 들은 쪽이 상태를 물으면 이미 꺼져 있다", async () => {
    const { generativeAiOffSignal, isGenerativeAiOn, setGenerativeAiOn } = await reload();
    const seen: boolean[] = [];
    generativeAiOffSignal().addEventListener("abort", () => { seen.push(isGenerativeAiOn()); });
    setGenerativeAiOn(false);
    expect(seen).toEqual([false]);
  });

  it("꺼져 있으면 시작 전에 막고, 그 거절을 다른 실패와 구별한다", async () => {
    const { assertGenerativeAiOn, GenerativeAiOffError, isGenerativeAiOffError, setGenerativeAiOn } = await reload();
    expect(() => assertGenerativeAiOn()).not.toThrow();
    setGenerativeAiOn(false);
    expect(() => assertGenerativeAiOn()).toThrow(GenerativeAiOffError);

    const off = new GenerativeAiOffError();
    expect(isGenerativeAiOffError(off)).toBe(true);
    expect(isGenerativeAiOffError(new Error("감쌈", { cause: new Error("또 감쌈", { cause: off }) }))).toBe(true);
    expect(isGenerativeAiOffError(Object.assign(new Error("403"), { code: "GENERATIVE_AI_OFF" }))).toBe(true);
    expect(isGenerativeAiOffError(new DOMException("stop", "AbortError"))).toBe(false);
    expect(isGenerativeAiOffError(Object.assign(new Error("403"), { code: "FORBIDDEN" }))).toBe(false);
    expect(isGenerativeAiOffError(null)).toBe(false);
    const loop: Error & { cause?: unknown } = new Error("돌고 돎");
    loop.cause = loop;
    expect(isGenerativeAiOffError(loop)).toBe(false);
  });

  it.each([["ko", /꺼 두었어요/u], ["en", /turned off/u]] as const)("%s 안내는 왜 안 되는지와 켜는 곳을 말한다", async (lang, expected) => {
    useI18n.setState({ lang });
    const { GenerativeAiOffError } = await reload();
    // 모듈을 다시 읽으면 언어 저장소도 새로 생긴다.
    const { useI18n: freshI18n } = await import("@/shared/lib/i18n");
    freshI18n.setState({ lang });
    const { message } = new GenerativeAiOffError();
    expect(message).toMatch(expected);
    if (lang === "en") expect(message).not.toMatch(/[ㄱ-ㅎㅏ-ㅣ가-힣]/u);
    // 로그인, 키, 연결, 한도 문제로 읽히면 작가가 엉뚱한 곳을 고친다.
    expect(["login_required", "not_configured", "network_error", "free_exhausted"]).not.toContain(inferAiRecoveryCode(message));
  });

  it("화면은 설정이 바뀌면 바로 다시 그린다", async () => {
    const { setGenerativeAiOn, useGenerativeAiOn } = await reload();
    function Probe() {
      return <output>{useGenerativeAiOn() ? "켜짐" : "꺼짐"}</output>;
    }
    render(<Probe />);
    expect(screen.getByRole("status").textContent).toBe("켜짐");
    act(() => { setGenerativeAiOn(false); });
    expect(screen.getByRole("status").textContent).toBe("꺼짐");
  });
});

describe("단추 하나만 감추는 속성", () => {
  it("꺼져 있을 때만 그 요소를 감추고, 다른 요소는 그대로 둔다", async () => {
    const css = readFileSync(path.resolve(import.meta.dirname, "../../app/styles/globals.css"), "utf8");
    const rule = /html\[data-generative-ai="off"\][^{}]*\{[^{}]*\}/u.exec(css)?.[0];
    expect(rule).toBeTruthy();
    const style = document.createElement("style");
    style.textContent = rule ?? "";
    document.head.append(style);
    const { setGenerativeAiOn } = await reload();
    render(<><button type="button" data-generative-ai-part="" style={{ display: "flex" }}>AI로 그리기</button><button type="button">지우개</button></>);
    const part = screen.getByText("AI로 그리기");
    expect(getComputedStyle(part).display).toBe("flex");
    setGenerativeAiOn(false);
    expect(getComputedStyle(part).display).toBe("none");
    expect(getComputedStyle(screen.getByText("지우개")).display).not.toBe("none");
    setGenerativeAiOn(true);
    expect(getComputedStyle(part).display).toBe("flex");
    style.remove();
  });
});
