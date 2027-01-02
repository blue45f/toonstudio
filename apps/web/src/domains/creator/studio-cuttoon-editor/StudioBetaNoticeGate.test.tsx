// @vitest-environment jsdom

import { readFileSync } from "node:fs";
import path from "node:path";

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SiteBetaNoticeHost } from "@/shared/components/site-header-beta-notice";
import {
  requestSiteBetaNotice,
  resetSiteBetaNoticeForTest,
  setCreateNoticeSlot,
  setTopNoticeSlot,
} from "@/shared/components/site-header-beta-notice-store";
import { useI18n } from "@/shared/lib/i18n";

import { StudioBetaNoticeGate } from "../StudioBetaNoticeGate";
import {
  STUDIO_BETA_NOTICE_REVISION,
  STUDIO_BETA_NOTICE_STORAGE_KEY,
} from "../workspace/beta-notice-storage";

const initialLanguage = useI18n.getState().lang;

/** 실제 앱처럼 말풍선 자리(머리)와 첫 방문 게이트를 함께 둔다. */
function Shell({ pathname, children }: { readonly pathname: string; readonly children?: ReactNode }) {
  return (
    <MemoryRouter initialEntries={[pathname]}>
      {children}
      <SiteBetaNoticeHost />
      <StudioBetaNoticeGate pathname={pathname} />
    </MemoryRouter>
  );
}

const notice = () => screen.queryByRole("region", { name: "툰스튜디오는 현재 베타 테스트 중이에요" });

beforeEach(() => {
  window.localStorage.clear();
  useI18n.setState({ lang: "ko" });
});

afterEach(() => {
  cleanup();
  resetSiteBetaNoticeForTest();
  window.localStorage.clear();
  useI18n.setState({ lang: initialLanguage });
});

describe("StudioBetaNoticeGate (첫 방문 베타 안내)", () => {
  it("첫 방문은 한 줄 띠(아이콘·할 일 한 문장·확인)로 보이고, 뒤의 화면 조작을 막지 않는다", () => {
    const onCanvasAction = vi.fn();
    render(
      <Shell pathname="/studio">
        <button type="button" onClick={onCanvasAction}>캔버스 작업</button>
      </Shell>,
    );

    const region = notice();
    expect(region).toBeTruthy();
    expect(region?.querySelector(".site-beta-strip__text")?.firstChild?.textContent).toBe("베타예요 · 원고는 파일로도 저장");
    // 지워질 수 있다는 까닭은 늘 이어 읽히고, 넓은 화면에서는 눈에도 보인다.
    expect(region?.querySelector(".site-beta-strip__text .site-beta-strip__rest")?.textContent?.trim()).toBe("저장한 작업이 지워질 수 있어요.");
    expect(screen.getByRole("button", { name: "확인" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /자세히/u })).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(region?.getAttribute("aria-modal")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "캔버스 작업" }));
    expect(onCanvasAction).toHaveBeenCalledOnce();
  });

  it("바닥 고정 띠가 아니다: 머리 아래(top)에 붙고 하단 알림 열 높이를 게시하지 않는다", () => {
    render(<Shell pathname="/create" />);

    const region = notice();
    expect(region).toBeTruthy();
    expect(region?.className).not.toMatch(/(?:^|\s)(?:\S+:)?bottom-/u);
    expect(region?.style.top).not.toBe("");
    expect(document.querySelector("[data-studio-beta-notice-host]")).toBeNull();
    expect(document.documentElement.style.getPropertyValue("--first-run-notice-height")).toBe("");
  });

  it("작품 선택지가 뒤늦게 나타나도 첫 안내만 본문으로 옮기고 다시 연 안내는 머리에 둔다", () => {
    const page = render(<Shell pathname="/create" />);
    expect(notice()?.dataset.placement).toBe("floating-strip");
    page.rerender(
      <Shell pathname="/create">
        <div ref={setCreateNoticeSlot} data-testid="inline-notice" />
        <button type="button" onClick={(event) => requestSiteBetaNotice(event.currentTarget)}>안내 다시 열기</button>
      </Shell>,
    );
    const slot = screen.getByTestId("inline-notice");
    expect(slot.contains(notice())).toBe(true);
    expect(notice()?.dataset.placement).toBe("strip");
    expect(notice()?.style.top).toBe("");
    expect(slot.textContent).toContain("베타예요 · 원고는 파일로도 저장");
    // 다시 연 안내는 본문 띠가 아니라 머리에 뜨는 말풍선이고, 거기서 세 가지 주의사항을 본다.
    fireEvent.click(screen.getByRole("button", { name: "안내 다시 열기" }));
    expect(slot.childElementCount).toBe(0);
    expect(notice()?.dataset.placement).toBe("floating");
    expect(notice()?.textContent).toContain("중요한 작업은 별도 백업");
    fireEvent.click(screen.getByRole("button", { name: "알겠어요" }));
    expect(window.localStorage.getItem(STUDIO_BETA_NOTICE_STORAGE_KEY)).toBe(STUDIO_BETA_NOTICE_REVISION);
  });

  it("본문 위 안내 높이가 바뀌면 도구 창도 이동하고 확인하면 여백이 사라진다", () => {
    const root = document.documentElement.style;
    render(
      <Shell pathname="/studio/canvas">
        <div ref={element => setTopNoticeSlot("shell", element)} className="site-notice-slot" />
      </Shell>,
    );
    const strip = notice();
    if (!strip) throw new Error("첫 방문 안내 누락");
    let height = 57;
    Object.defineProperty(strip, "offsetHeight", { get: () => height });
    fireEvent(window, new Event("resize"));
    expect(root.getPropertyValue("--site-strip-height")).toBe("57px");
    height = 90;
    fireEvent(window, new Event("resize"));
    expect(root.getPropertyValue("--site-strip-height")).toBe("90px");
    fireEvent.click(screen.getByRole("button", { name: "확인" }));
    expect(root.getPropertyValue("--site-strip-height")).toBe("");
  });

  it("채움 강조 단추가 없다: 띠의 '확인'은 테두리형이고 띠 안에 강조색 채움이 없다", () => {
    render(<Shell pathname="/create" />);

    const region = notice();
    const acknowledge = screen.getByRole("button", { name: "확인" });
    expect(acknowledge.className).toBe("site-beta-strip__ok");
    expect(region?.innerHTML).not.toMatch(/(?:^|[\s"])bg-accent(?:[\s"/]|$)/u);
    const css = readFileSync(path.resolve(process.cwd(), "apps/web/src/shared/components/site-beta-strip.css"), "utf8");
    const okRule = /\.site-beta-strip__ok \{([^}]*)\}/u.exec(css)?.[1] ?? "";
    expect(okRule).toContain("border: 1px solid");
    expect(okRule).toContain("background: transparent");
    expect(okRule).toContain("min-height: 2.75rem");
  });

  it("세 가지 주의사항은 띠에 늘어놓지 않고, 더보기로 연 안내에서 펼치고 접는다", () => {
    render(
      <Shell pathname="/studio">
        <button type="button" className="workspace-more-trigger" aria-label="작업 화면 도구">…</button>
      </Shell>,
    );

    expect(notice()?.dataset.placement).toBe("floating-strip");
    expect(screen.queryByText("저장 데이터 초기화 가능")).toBeNull();

    act(() => requestSiteBetaNotice(screen.getByRole("button", { name: "작업 화면 도구" })));
    expect(screen.getByText(/정식 서비스 전 베타라 결제는 이뤄지지 않아요\. 저장 정책과 기능이 바뀔 수 있으니/u)).toBeTruthy();
    expect(screen.getByText("저장 데이터 초기화 가능")).toBeTruthy();
    expect(screen.getByText("기능·정책 수시 변경")).toBeTruthy();
    expect(screen.getByText("중요한 작업은 별도 백업")).toBeTruthy();
    const collapse = screen.getByRole("button", { name: /접기/u });
    expect(collapse.getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(collapse);
    expect(screen.queryByText("저장 데이터 초기화 가능")).toBeNull();
    const details = screen.getByRole("button", { name: /자세히/u });
    expect(details.getAttribute("aria-expanded")).toBe("false");
    expect(details.className).toContain("min-h-11");
  });

  it("'확인'을 눌러야 현재 판을 저장하고, 저장한 뒤에는 다시 뜨지 않는다", () => {
    const { unmount } = render(<Shell pathname="/studio" />);

    fireEvent.keyDown(document, { key: "Escape" });
    expect(notice()).toBeTruthy();
    expect(window.localStorage.getItem(STUDIO_BETA_NOTICE_STORAGE_KEY)).toBeNull();

    const acknowledge = screen.getByRole("button", { name: "확인" });
    expect(acknowledge.getAttribute("data-site-beta-notice-acknowledge")).toBe("true");
    fireEvent.click(acknowledge);

    expect(notice()).toBeNull();
    expect(window.localStorage.getItem(STUDIO_BETA_NOTICE_STORAGE_KEY)).toBe(STUDIO_BETA_NOTICE_REVISION);

    unmount();
    resetSiteBetaNoticeForTest();
    render(<Shell pathname="/studio" />);
    expect(notice()).toBeNull();
  });

  it("더보기의 베타 안내로 언제든 다시 열고, Esc로 닫으면 연 단추로 초점이 돌아온다", async () => {
    window.localStorage.setItem(STUDIO_BETA_NOTICE_STORAGE_KEY, STUDIO_BETA_NOTICE_REVISION);
    render(
      <Shell pathname="/discover">
        <button type="button" className="workspace-more-trigger" aria-label="작업 화면 도구">…</button>
      </Shell>,
    );
    expect(notice()).toBeNull();

    const more = screen.getByRole("button", { name: "작업 화면 도구" });
    more.getBoundingClientRect = () => new DOMRect(120, 18, 44, 24);
    more.focus();
    act(() => requestSiteBetaNotice(more));
    const region = notice();
    expect(region).toBeTruthy();
    // 다시 연 안내는 주의사항까지 펼친 채로 보이고, 이 화면에서 다시 여는 곳(더보기)을 사실대로 적는다.
    expect(screen.getByText("저장 데이터 초기화 가능")).toBeTruthy();
    expect(region?.textContent).toContain("작업 화면 도구 → 베타 안내에서 언제든 다시 볼 수 있어요.");

    await act(async () => { await new Promise((resolve) => window.requestAnimationFrame(() => resolve(null))); });
    expect(document.activeElement).toBe(region);

    fireEvent.keyDown(document, { key: "Escape" });
    expect(notice()).toBeNull();
    expect(document.activeElement).toBe(more);
  });

  it("판이 열려 있으면 그 안의 '베타 안내' 줄을 다시 여는 곳으로 적는다", () => {
    window.localStorage.setItem(STUDIO_BETA_NOTICE_STORAGE_KEY, STUDIO_BETA_NOTICE_REVISION);
    render(
      <Shell pathname="/studio">
        <button type="button" data-site-beta-entry="true">베타 안내</button>
      </Shell>,
    );
    const entry = screen.getByRole("button", { name: "베타 안내" });
    entry.getBoundingClientRect = () => new DOMRect(0, 600, 220, 44);

    act(() => requestSiteBetaNotice(entry));
    const text = notice()?.textContent ?? "";
    expect(text).toContain("'베타 안내'를 누르면 언제든 다시 볼 수 있어요.");
    expect(text).not.toMatch(/(?:더보기|작업 화면 도구) →/u);
  });

  it.each([
    ["ko", "workspace", "메뉴 → 베타 안내에서 언제든 다시 볼 수 있어요."],
    ["en", "workspace", "Open Menu → Beta notice to read this again any time."],
    ["ko", "public", "전체 메뉴 → 베타 안내에서 언제든 다시 볼 수 있어요."],
    ["en", "public", "Open All menu → Beta notice to read this again any time."],
  ] as const)("다시 보는 곳을 화면에 있는 단추 이름으로 적는다(%s, %s)", (lang, shell, line) => {
    window.localStorage.setItem(STUDIO_BETA_NOTICE_STORAGE_KEY, STUDIO_BETA_NOTICE_REVISION);
    useI18n.setState({ lang });
    render(
      <Shell pathname="/studio">
        {shell === "workspace"
          ? <nav data-workspace-mobile-tabs="true"><button type="button" data-workspace-menu-trigger="true">열기</button></nav>
          : <button type="button" data-site-menu-entry="available">열기</button>}
      </Shell>,
    );
    const opener = screen.getByRole("button", { name: "열기" });
    const box = () => new DOMRect(300, 760, 70, 52);
    opener.getBoundingClientRect = box;
    if (opener.parentElement?.tagName === "NAV") opener.parentElement.getBoundingClientRect = box;
    act(() => requestSiteBetaNotice(null));
    const region = document.querySelector<HTMLElement>('[data-site-beta-notice="true"]');
    expect(region?.textContent).toContain(line);

    // 닫은 뒤 초점은 그 단추로 간다.
    region?.focus();
    fireEvent.keyDown(document, { key: "Escape" });
    if (shell === "workspace") expect(document.activeElement).toBe(opener);
  });

  it.each(["/", "/features", "/pricing", "/discover", "/login"])(
    "소개·공개 화면(%s) 첫 방문에는 스스로 열리지 않는다: 홈의 첫 화면을 안내가 가져가지 않는다",
    (pathname) => {
      render(<Shell pathname={pathname} />);

      expect(notice()).toBeNull();
      expect(window.localStorage.getItem(STUDIO_BETA_NOTICE_STORAGE_KEY)).toBeNull();
    },
  );

  it("만들기 화면 첫 진입에 한 번 열리고, '확인' 뒤에는 다시 들어와도 열리지 않는다", () => {
    const { unmount } = render(<Shell pathname="/create" />);

    expect(notice()?.getAttribute("data-site-beta-notice-reason")).toBe("first-visit");
    fireEvent.click(screen.getByRole("button", { name: "확인" }));
    expect(notice()).toBeNull();

    unmount();
    resetSiteBetaNoticeForTest();
    render(<Shell pathname="/create" />);
    expect(notice()).toBeNull();
  });

  it("머리가 없는 에디터에 처음 들어와도 한 번 열린다: 게이트가 띠 자리를 직접 둔다", async () => {
    render(
      <MemoryRouter initialEntries={["/studio/p/project-1/d/doc-1"]}>
        <StudioBetaNoticeGate pathname="/studio/p/project-1/d/doc-1" />
      </MemoryRouter>,
    );

    const region = await screen.findByRole("region", { name: "툰스튜디오는 현재 베타 테스트 중이에요" });
    expect(region.getAttribute("data-site-beta-notice-reason")).toBe("first-visit");
    // 다시 여는 단추가 없는 화면이라 그 길을 지어내지 않고, 머리를 가리키는 꼬리도 없다.
    expect(region.dataset.placement).toBe("floating-strip");
    expect(screen.getByRole("button", { name: "확인" })).toBeTruthy();
    expect(region.textContent).not.toMatch(/언제든 다시 볼 수|더보기|작업 화면 도구/u);
    expect(region.querySelector(".site-beta-notice__tail")).toBeNull();
  });

  it.each(["/", "/create", "/studio", "/studio/p/project-1/d/doc-1", "/discover"])(
    "'알겠어요'를 저장한 뒤에는 %s 에서도 스스로 열리지 않는다",
    (pathname) => {
      window.localStorage.setItem(STUDIO_BETA_NOTICE_STORAGE_KEY, STUDIO_BETA_NOTICE_REVISION);
      render(<Shell pathname={pathname} />);

      expect(notice()).toBeNull();
    },
  );

  it.each(["/", "/create", "/studio", "/discover", "/pricing"])(
    "더보기로는 %s 에서도 언제든 연다(확인 전이든 뒤든)",
    (pathname) => {
      window.localStorage.setItem(STUDIO_BETA_NOTICE_STORAGE_KEY, STUDIO_BETA_NOTICE_REVISION);
      render(
        <Shell pathname={pathname}>
          <button type="button" className="workspace-more-trigger" aria-label="작업 화면 도구">…</button>
        </Shell>,
      );
      expect(notice()).toBeNull();

      act(() => requestSiteBetaNotice(screen.getByRole("button", { name: "작업 화면 도구" })));
      expect(notice()?.getAttribute("data-site-beta-notice-reason")).toBe("requested");
    },
  );

  it("shows again when the stored acknowledgement belongs to older copy", () => {
    window.localStorage.setItem(STUDIO_BETA_NOTICE_STORAGE_KEY, "2026-01-01-old-copy");

    render(<Shell pathname="/studio" />);
    expect(notice()).toBeTruthy();
  });

  it("uses the current interface language", () => {
    useI18n.setState({ lang: "en" });

    render(<Shell pathname="/studio" />);
    const region = screen.getByRole("region", { name: "ToonStudio is currently in beta testing" });
    expect(region.textContent).toContain("Beta · save files too");
    expect(region.textContent).not.toMatch(/[가-힣]/u);
    expect(screen.getByRole("button", { name: "OK" })).toBeTruthy();
    act(() => requestSiteBetaNotice(null));
    const details = screen.getByRole("region", { name: "ToonStudio is currently in beta testing" });
    expect(screen.getByText("Stored data may be reset")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Got it" })).toBeTruthy();
    expect(details.textContent).not.toMatch(/[가-힣]/u);
  });
});
