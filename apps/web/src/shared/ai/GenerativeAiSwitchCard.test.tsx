// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { guardGenerativeAiRequests } from "./generative-ai-request-guard";
import { isGenerativeAiOn, setGenerativeAiOn } from "./generative-ai-switch";
import { GenerativeAiSwitchCard } from "./GenerativeAiSwitchCard";

const KEY = "toonstudio.generative-ai.v1";
const INITIAL_LANGUAGE = useI18n.getState().lang;
const toggle = () => screen.getByRole("switch", { name: "생성형 AI 쓰기" });

beforeEach(() => { localStorage.clear(); setGenerativeAiOn(true); localStorage.clear(); useI18n.setState({ lang: "ko" }); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); setGenerativeAiOn(true); localStorage.clear(); useI18n.setState({ lang: INITIAL_LANGUAGE }); });

describe("생성형 AI 쓰기 카드", () => {
  it("처음에는 켜져 있고, 지금 실제로 되는 것만 말한다", () => {
    render(<GenerativeAiSwitchCard />);
    expect(toggle().getAttribute("aria-checked")).toBe("true");
    expect(toggle().getAttribute("aria-describedby")).toBeTruthy();
    const card = screen.getByRole("region", { name: "생성형 AI 쓰기" });
    expect(card.textContent).toContain("요청을 보내지 않아요"); expect(card.textContent).toContain("이 브라우저에만 적용돼요");
    // 입구를 감추는 일이 끝나기 전에는 감춘다고 말하지 않는다.
    expect(card.textContent).not.toMatch(/감추|감춰|숨기|숨겨/u);
    expect(screen.queryByRole("link")).toBeNull(); expect(screen.queryByRole("alert")).toBeNull();
  });

  it("누르면 끄고 이 브라우저에 저장하며, 그 순간부터 AI 요청만 나가지 않는다", async () => {
    const network = vi.fn<typeof fetch>(async () => Response.json({ ok: true })); vi.stubGlobal("fetch", guardGenerativeAiRequests(network));
    localStorage.setItem("toonstudio.user-ai.vault", "암호화한 키"); localStorage.setItem("toonstudio.ai-jobs", "작업 이력");
    render(<GenerativeAiSwitchCard />);
    fireEvent.click(toggle());
    expect(toggle().getAttribute("aria-checked")).toBe("false"); expect(isGenerativeAiOn()).toBe(false); expect(localStorage.getItem(KEY)).toBe("off");
    expect((await fetch("/api/studio-ai/chat", { method: "POST" })).status).toBe(403); expect(network).not.toHaveBeenCalled();
    expect((await fetch("/api/creator/works/w1/episodes", { method: "POST" })).ok).toBe(true); expect(network).toHaveBeenCalledOnce();
    expect(localStorage.getItem("toonstudio.user-ai.vault")).toBe("암호화한 키"); expect(localStorage.getItem("toonstudio.ai-jobs")).toBe("작업 이력");

    fireEvent.click(toggle());
    expect(isGenerativeAiOn()).toBe(true); expect(localStorage.getItem(KEY)).toBe("on");
    expect((await fetch("/api/studio-ai/chat", { method: "POST" })).ok).toBe(true);
  });

  it("꺼져 있으면 전에 만든 결과를 볼 수 있는 곳을 알려 준다", () => {
    setGenerativeAiOn(false); render(<GenerativeAiSwitchCard />);
    expect(screen.getByRole("link", { name: "생성형 제작" }).getAttribute("href")).toBe("/studio/generate");
    expect(screen.getByRole("link", { name: "집필 도구" }).getAttribute("href")).toBe("/studio/story-tools");
  });

  it("다른 탭에서 바꾸면 이 카드도 따라 바뀐다", () => {
    render(<GenerativeAiSwitchCard />);
    act(() => { window.dispatchEvent(new StorageEvent("storage", { key: KEY, newValue: "off" })); });
    expect(toggle().getAttribute("aria-checked")).toBe("false");
    act(() => { window.dispatchEvent(new StorageEvent("storage", { key: KEY, newValue: "on" })); });
    expect(toggle().getAttribute("aria-checked")).toBe("true");
  });

  it("저장하지 못하면 이 탭에만 적용하고, 탭을 닫으면 어떻게 되는지 알린다", () => {
    render(<GenerativeAiSwitchCard />);
    const write = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new DOMException("full", "QuotaExceededError"); });
    fireEvent.click(toggle());
    expect(isGenerativeAiOn()).toBe(false);
    expect(screen.getByRole("alert").textContent).toBe("이 브라우저가 설정을 저장하지 못했어요. 탭을 닫으면 다시 켜져요.");
    // 켤 때는 옛 «꺼짐»을 지울 수 있으면 저장한 것과 같다. 그것도 못 하면 다시 꺼진다고 알린다.
    fireEvent.click(toggle()); expect(screen.queryByRole("alert")).toBeNull();
    write.mockRestore(); act(() => { setGenerativeAiOn(false); });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new DOMException("denied", "SecurityError"); });
    vi.spyOn(Storage.prototype, "removeItem").mockImplementation(() => { throw new DOMException("denied", "SecurityError"); });
    fireEvent.click(toggle());
    expect(isGenerativeAiOn()).toBe(true);
    expect(screen.getByRole("alert").textContent).toBe("이 브라우저가 설정을 저장하지 못했어요. 탭을 닫으면 다시 꺼져요.");
  });

  it("꺼도 그대로인 것을 펼쳐 볼 수 있다", () => {
    render(<GenerativeAiSwitchCard />);
    const more = screen.getByText("꺼도 그대로인 것과 알아 둘 것").closest("details");
    expect(more?.open).toBe(false);
    for (const text of ["배경 제거", "글자 읽기", "받아쓰기", "등록한 키는 지워지지 않아요", "바로 취소해요", "결과를 받거나 취소할 수 있어요"]) expect(more?.textContent).toContain(text);
  });

  it.each([true, false])("영어 화면에 한글이 남지 않는다 (켜짐 %s)", (on) => {
    useI18n.setState({ lang: "en" }); setGenerativeAiOn(on);
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new DOMException("full", "QuotaExceededError"); });
    render(<GenerativeAiSwitchCard />);
    fireEvent.click(screen.getByRole("switch", { name: "Use generative AI" })); fireEvent.click(screen.getByRole("switch", { name: "Use generative AI" }));
    const attributes = [...document.body.querySelectorAll("*")].flatMap((element) => ["aria-label", "title"].map((name) => element.getAttribute(name) ?? ""));
    expect([document.body.textContent ?? "", ...attributes].filter((text) => /[ㄱ-ㅎㅏ-ㅣ가-힣]/u.test(text))).toEqual([]);
  });
});
