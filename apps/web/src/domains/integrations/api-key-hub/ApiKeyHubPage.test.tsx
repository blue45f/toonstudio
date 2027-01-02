// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  browserStudioFalSessionStorage,
  saveStudioFalApiKey,
} from "@/domains/creator/public/studio-lora-fal-key";
import { setStudioUiExperienceLevel } from "@/shared/lib/studio-ui-experience-level";

import { ApiKeyHubPage } from "./ApiKeyHubPage";

function renderPage(entry = "/settings/api-keys") {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <ApiKeyHubPage />
    </MemoryRouter>,
  );
}

describe("ApiKeyHubPage 첫 화면 맥락", () => {
  afterEach(() => {
    cleanup();
    globalThis.localStorage?.clear();
    globalThis.sessionStorage?.clear();
    setStudioUiExperienceLevel("simple");
  });
  beforeEach(() => {
    globalThis.localStorage?.clear();
    globalThis.sessionStorage?.clear();
    setStudioUiExperienceLevel("simple");
  });

  it("서비스 선택부터 시작하고 상세 용도와 전송 안내를 펼칠 수 있다", () => {
    renderPage();

    expect(screen.getByText("고급 도구")).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Unsplash 사진 검색" })).toBeNull();
    fireEvent.click(screen.getByText("키별 용도·보관·전송 안내", { selector: "summary" }));
    expect(screen.getByText("어떤 키가 무슨 기능을 켜나요?")).toBeTruthy();
    // 키가 없으면 해당 기능이 어떻게 되는지까지 안내한다.
    expect(screen.getByText(/키가 없으면 사진 검색이 비활성화돼요/)).toBeTruthy();
    expect(screen.getByText(/키가 없으면 발송 대신 발송 기록만 남아요/)).toBeTruthy();
  });

  it("연결된 키가 없으면 상태 요약이 0개 연결을 알리고 전부 연결할 필요가 없다고 안내한다", () => {
    renderPage();

    expect(screen.getByText("내 서비스 키(BYOK) 4개 중 0개 연결됨")).toBeTruthy();
    expect(screen.getByText(/전부 연결할 필요는 없어요/)).toBeTruthy();
  });

  it("세션에 저장된 키가 있으면 상태 요약과 칩에 연결됨으로 반영된다", () => {
    saveStudioFalApiKey(browserStudioFalSessionStorage(), "fal-existing-key-42");
    renderPage();

    expect(screen.getByText("내 서비스 키(BYOK) 4개 중 1개 연결됨")).toBeTruthy();
    const chip = screen.getByRole("link", { name: /fal\.ai 키\s*연결됨/ });
    expect(chip.getAttribute("href")).toBe("/settings/api-keys?service=api-key-fal#api-key-fal");
  });

  it("하나의 키만 편집하고 왕복해도 입력 DOM을 유지한다", () => {
    const { container } = renderPage();
    fireEvent.click(screen.getByRole("link", { name: /Unsplash 키.*미연결/ }));
    const card = document.getElementById("api-key-unsplash");
    const input = card?.querySelector("input");
    if (!input) throw new Error("선택한 서비스의 키 입력이 필요합니다.");
    fireEvent.change(input, { target: { value: "draft-placeholder-only" } });
    fireEvent.click(screen.getByRole("link", { name: "다른 서비스 선택" }));
    expect(container.querySelector('#api-key-unsplash')?.parentElement?.hidden).toBe(true);
    fireEvent.click(screen.getByRole("link", { name: /Unsplash 키.*미연결/ }));
    expect(document.getElementById("api-key-unsplash")?.querySelector("input")).toBe(input);
    expect(input.value).toBe("draft-placeholder-only");
  });

  it("용도 안내의 이동 링크가 각 키 카드를 가리킨다", () => {
    renderPage();

    fireEvent.click(screen.getByText("키별 용도·보관·전송 안내", { selector: "summary" }));
    const links = screen.getAllByRole("link", { name: "키 카드로 이동" });
    expect(links.map((link) => new URL(link.getAttribute("href") ?? "", "http://local.test").hash)).toEqual([
      "#api-key-ai",
      "#api-key-unsplash",
      "#api-key-resend",
      "#api-key-fal",
      "#api-key-developer",
    ]);
    expect(document.getElementById("api-key-ai")).toBeTruthy();
    expect(document.getElementById("api-key-unsplash")).toBeTruthy();
    expect(document.getElementById("api-key-resend")).toBeTruthy();
    expect(document.getElementById("api-key-fal")).toBeTruthy();
    expect(document.getElementById("api-key-developer")).toBeTruthy();
  });

  it("간편↔전문가 밀도 전환 시 리마운트 없이 안내 공시를 동기화하고 보안 고지·마스킹·보조 토글을 유지한다", () => {
    const rawSecret = "fal-secret-never-render-raw-987654321";
    saveStudioFalApiKey(browserStudioFalSessionStorage(), rawSecret);
    const { container } = renderPage();

    const root = screen.getByTestId("api-key-hub-root");
    const disclosure = screen.getByTestId("api-key-hub-guide-disclosure") as HTMLDetailsElement;
    const summary = disclosure.querySelector("summary");
    const keysSection = screen.getByRole("region", { name: "연동 키 목록" });
    const hero = screen.getByTestId("api-key-hub-atelier-hero");

    expect(root.getAttribute("data-ui-experience")).toBe("simple");
    expect(disclosure.open).toBe(false);
    expect(summary?.className).toContain("min-h-11");
    expect(disclosure.querySelector("summary svg")?.getAttribute("class")).toContain("group-open/api-key-guide:rotate-180");
    expect(disclosure.querySelector("summary svg")?.getAttribute("class")).toContain("motion-reduce:transition-none");
    expect(container.querySelectorAll("details details")).toHaveLength(0);
    expect(disclosure.querySelectorAll("section.border, li.border")).toHaveLength(0);

    // 히어로와 보조 안내 앵커는 API 키 연결·관리 카드 목록 뒤에 위치한다.
    const anchors = [...root.querySelectorAll("[data-page-extra-anchor]")];
    const lastAnchor = anchors[anchors.length - 1];
    expect(lastAnchor).toBeTruthy();
    expect(keysSection.compareDocumentPosition(lastAnchor!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(disclosure.compareDocumentPosition(hero) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    // OpenRouter fail-closed 고지가 유지되고 저장된 세션 키 원문은 0바이트 비노출(마스킹)을 지킨다.
    const openRouterNotice = screen.getByTestId("api-key-hub-openrouter-notice").textContent ?? "";
    expect(openRouterNotice).toContain("ZDR");
    expect(openRouterNotice).toContain('data_collection: "deny"');
    expect(openRouterNotice).toContain("store: false");
    expect(openRouterNotice).toContain("allow_fallbacks: false");
    expect(openRouterNotice).toContain("수동 동의");
    expect(container.textContent ?? "").not.toContain(rawSecret);

    // 입력 중인 카드 상태에서 밀도를 전환해도 리마운트 없이 DOM과 입력값을 유지한다.
    fireEvent.click(screen.getByRole("link", { name: /Unsplash 키.*미연결/ }));
    const input = document.getElementById("api-key-unsplash")?.querySelector("input");
    if (!input) throw new Error("Unsplash 키 입력이 필요합니다.");
    fireEvent.change(input, { target: { value: "draft-keep-across-density" } });

    act(() => {
      setStudioUiExperienceLevel("expert");
    });

    expect(root.getAttribute("data-ui-experience")).toBe("expert");
    expect(screen.getByTestId("api-key-hub-guide-disclosure")).toBe(disclosure);
    expect(disclosure.open).toBe(true);
    expect(document.getElementById("api-key-unsplash")?.querySelector("input")).toBe(input);
    expect(input.value).toBe("draft-keep-across-density");

    act(() => {
      setStudioUiExperienceLevel("simple");
    });

    expect(root.getAttribute("data-ui-experience")).toBe("simple");
    expect(disclosure.open).toBe(false);

    // 미디어 토글 버튼 활성 시 보조 칩 스타일을 사용한다.
    const videoToggle = screen.getByTestId("api-key-hub-video-brief-toggle");
    fireEvent.click(videoToggle);
    expect(videoToggle.getAttribute("aria-pressed")).toBe("true");
    expect(videoToggle.className).toContain("border-accent/60");
    expect(videoToggle.className).toContain("bg-accent-soft");
    expect(videoToggle.className).toContain("text-accent");
    expect(videoToggle.className).not.toContain("text-on-accent");
    expect(screen.getByTestId("api-key-hub-video-brief-player")).toBeTruthy();

    const audioToggle = screen.getByTestId("api-key-hub-audio-guide-toggle");
    fireEvent.click(audioToggle);
    expect(audioToggle.getAttribute("aria-pressed")).toBe("true");
    expect(audioToggle.className).toContain("border-accent/60");
    expect(audioToggle.className).toContain("bg-accent-soft");
    expect(audioToggle.className).toContain("text-accent");
    expect(audioToggle.className).not.toContain("text-on-accent");
    expect(screen.getByTestId("api-key-hub-audio-guide-player")).toBeTruthy();
  });
});

describe("ApiKeyHubPage BYOK·발급 그룹 구분", () => {
  afterEach(() => {
    cleanup();
    globalThis.localStorage?.clear();
    globalThis.sessionStorage?.clear();
    setStudioUiExperienceLevel("simple");
  });
  beforeEach(() => {
    globalThis.localStorage?.clear();
    globalThis.sessionStorage?.clear();
    setStudioUiExperienceLevel("simple");
  });

  it("두 그룹을 명시하고 개발자 타일이 딥링크로 간다", () => {
    renderPage();
    expect(screen.getByRole("heading", { name: "내가 연결하는 서비스 키 (BYOK)" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "ToonStudio가 발급하는 키" })).toBeTruthy();
    const tile = screen.getByRole("link", { name: /개발자 API 키 \(베타\)/ });
    expect(tile.getAttribute("href")).toBe("/settings/api-keys?key=developer#api-key-developer");
  });

  it("?key=developer 딥링크는 개발자 카드만 연다", () => {
    renderPage("/settings/api-keys?key=developer#api-key-developer");
    expect(screen.getAllByRole("heading", { name: "개발자 API 키 (베타)" }).length).toBeGreaterThan(0);
    expect(screen.queryByRole("heading", { name: "내가 연결하는 서비스 키 (BYOK)" })).toBeNull();
    expect(document.getElementById("api-key-developer")?.closest("section")?.hidden).toBe(false);
  });

  it("보안 문구의 브라우저 보관 범위를 BYOK로 한정하고 발급 키 보관 방식을 따로 밝힌다", () => {
    renderPage();
    fireEvent.click(screen.getByText("키별 용도·보관·전송 안내", { selector: "summary" }));
    expect(screen.getByRole("heading", { name: "내 서비스 키(BYOK)는 내 브라우저에만" })).toBeTruthy();
    expect(screen.getByText(/이 안내는 내가 연결하는 서비스 키\(BYOK\)에만 해당해요/)).toBeTruthy();
    expect(screen.getByText(/서버에는 키 해시만 보관되고 원문은 발급 때 한 번만 보여요/)).toBeTruthy();
    expect(screen.getByText("ToonStudio 발급")).toBeTruthy();
  });
});
