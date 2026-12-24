// @vitest-environment jsdom
import { act, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { StudioImportIntegratedPage } from "../../studio-shell/StudioImportIntegratedPage";

/** 기존 가져오기 화면의 모션 효과(framer-motion 뷰포트 감지)가 jsdom 에 없는 IntersectionObserver 를 요구한다. */
class IdleIntersectionObserver {
  observe(): void { /* 보이는지 알릴 필요가 없다 */ }
  unobserve(): void { /* noop */ }
  disconnect(): void { /* noop */ }
  takeRecords(): IntersectionObserverEntry[] { return []; }
}

beforeEach(() => {
  vi.stubGlobal("IntersectionObserver", IdleIntersectionObserver);
  useI18n.getState().setLang("ko");
});
afterEach(() => {
  vi.unstubAllGlobals();
  useI18n.getState().setLang("ko");
});

describe("Studio 가져오기 화면에 원고 이미지 도우미가 들어 있다", () => {
  it("기존 가져오기 구역 바로 아래에 진입 구역이 있고, 언어를 바꾸면 함께 바뀐다", async () => {
    const { container } = render(
      <MemoryRouter initialEntries={["/studio/import"]}>
        <StudioImportIntegratedPage />
      </MemoryRouter>,
    );
    const surface = container.querySelector('[data-studio-illustrated-surface="import"]');
    const entry = surface?.querySelector('[data-panel-import-entry="true"]');
    expect(entry).toBeTruthy();
    const picker = screen.getByLabelText("파일 선택");
    // 데스크톱(jsdom 기본 UA) 선택창은 편집기로 넘길 수 있는 형식만 거른다(모바일은 StudioImportIntake 시험이 accept 비움을 지킨다).
    const accept = (picker.getAttribute("accept") ?? "").split(",");
    for (const format of [".toonstudio", ".psd", ".clip", "image/*"]) expect(accept).toContain(format);
    expect(accept.join(",")).not.toMatch(/psb|mp4|glb/iu);
    expect(entry && (picker.compareDocumentPosition(entry) & Node.DOCUMENT_POSITION_FOLLOWING)).toBeTruthy();
    // 다른 파일은 그림 칸 셋이 맡는다. 오디오는 음악 화면의 가져오기 단계로 바로 간다.
    for (const href of ["/studio/brushes", "/studio/bg3d", "/studio/assets/audio#music-import"]) {
      const card = surface?.querySelector(`a.picture-tile[href="${href}"]`);
      expect(card, href).toBeTruthy();
      expect(card?.querySelector("img"), href).toBeTruthy();
    }
    expect(screen.getByRole("heading", { level: 1, name: "파일 가져오기" })).toBeTruthy();
    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    expect(screen.getByRole("menuitem", { name: "내 작업으로" }).getAttribute("href")).toBe("/studio");
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    expect(surface?.querySelector('a[href="/studio/canvas"]')).toBeNull();
    expect(screen.getByRole("heading", { level: 2, name: "스캔한 원고에서 컷을 찾거나, 긴 원고를 카드로 나누기" })).toBeTruthy();
    // 화면의 채움 강조는 위쪽 "파일 선택" 하나다 — 도우미 단추는 테두리형, 머리말·강조색 아이콘 칸이 없다.
    expect(entry?.getAttribute("aria-label")).toBe("원고 이미지 도우미");
    // 같은 이름은 접힌 설명의 이름표로 한 번만 보인다.
    expect(entry?.querySelector("details")?.open).toBe(false);
    expect(entry?.querySelector("summary")?.textContent).toBe("원고 이미지 도우미");
    expect(entry?.querySelector(".bg-accent-soft, .uppercase")).toBeNull();
    for (const name of ["컷 찾기 시작", "카드 나누기 시작"]) {
      expect(screen.getByRole("button", { name }).className).not.toMatch(/(^|\s)bg-accent(\s|$)/u);
    }

    act(() => { useI18n.getState().setLang("en"); });
    expect(await screen.findByRole("heading", { level: 2, name: "Find panels in a scan, or slice a long manuscript into cards" })).toBeTruthy();
  });
});
