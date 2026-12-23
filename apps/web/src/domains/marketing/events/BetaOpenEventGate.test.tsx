// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { BetaOpenEventGate } from "./BetaOpenEventGate";
import { BETA_OPEN_EVENT } from "./event-catalog";
import { eventSeenStorageKey } from "./event-seen";

const session: { data: { user: { id: string } } | null; ready: boolean; status: "authenticated" | "unauthenticated"; update: () => Promise<null> } = {
  data: null,
  ready: true,
  status: "unauthenticated",
  update: async () => null,
};

vi.mock("@/domains/auth/public/session/auth-session-store", () => ({
  useSession: () => session,
}));

const service = vi.hoisted(() => ({ status: "available" as "available" | "degraded" }));
vi.mock("@/platform/service-capability-state", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/platform/service-capability-state")>()),
  useServiceCapabilityState: () => ({ status: service.status, checking: false, report: null, lastError: null, nextProbeAt: null, recoveredAt: null }),
}));

beforeEach(() => {
  service.status = "available";
  session.data = null;
  session.status = "unauthenticated";
  // 시계를 나중에 되돌리면 가짜 프레임 간격이 실행 시각을 따라 16~31ms로 흔들린다. 처음부터 이 시각에서 시작한다.
  vi.useFakeTimers({ now: new Date("2026-09-26T05:00:00+09:00") });
  window.localStorage.clear();
  window.sessionStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  window.localStorage.clear();
  window.sessionStorage.clear();
});

function renderGate() {
  return render(
    <MemoryRouter>
      <button type="button">작품 둘러보기</button>
      <BetaOpenEventGate pathname="/features" />
    </MemoryRouter>,
  );
}

describe("BetaOpenEventGate", () => {
  it("waits for meaningful engagement and never blocks the page as a modal", () => {
    renderGate();

    expect(screen.queryByRole("region", { name: "베타 오픈 혜택" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "작품 둘러보기" }));
    expect(screen.queryByRole("region", { name: "베타 오픈 혜택" })).toBeNull();

    act(() => vi.advanceTimersByTime(8_000));
    fireEvent.scroll(window);

    const region = screen.getByRole("region", { name: "베타 오픈 혜택" });
    expect(region).toBeTruthy();
    expect(region.textContent).not.toContain("BETA OPEN");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.body.style.overflow).toBe("");
  });

  it("작은 기능 지도에서는 가입 혜택을 접고, 선택했을 때만 내용을 펼친다", () => {
    vi.stubGlobal("matchMedia", vi.fn().mockReturnValue({ matches: true }));
    try {
      renderGate();
      act(() => vi.advanceTimersByTime(32_000));

      const region = screen.getByRole("region", { name: "베타 오픈 혜택" });
      expect(region.dataset.betaOpenVariant).toBe("collapsed");
      fireEvent.click(within(region).getByRole("button", { name: "가입 혜택 펼치기" }));
      expect(screen.getByRole("region", { name: "베타 오픈 혜택" }).dataset.betaOpenVariant).toBe("compact");
      expect(screen.getByRole("link", { name: "받기" }).getAttribute("href")).toBe("/events/beta-open");
      // 눌렀던 칩은 사라지므로 초점이 펼친 알약 안으로 이어진다.
      expect(document.activeElement).toBe(screen.getByRole("link", { name: "받기" }));
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("그림·혜택·받기·닫기 한 줄만 보이고 닫으면 다시 뜨지 않는다", () => {
    renderGate();
    act(() => vi.advanceTimersByTime(32_000));

    const region = screen.getByRole("region", { name: "베타 오픈 혜택" });
    expect(region.textContent).toBe("6개월 무료받기");
    expect(region.querySelectorAll("a, button")).toHaveLength(2);
    expect(region.querySelector("img")?.getAttribute("alt")).toBe("");
    expect(region.className).toMatch(/(?:^|\s)h-14(?:\s|$)/u);
    expect(region.style.maxWidth).toContain("20rem");

    fireEvent.click(screen.getByRole("button", { name: "베타 혜택 닫기" }));
    expect(screen.queryByRole("region", { name: "베타 오픈 혜택" })).toBeNull();
    expect(window.localStorage.getItem(eventSeenStorageKey(BETA_OPEN_EVENT.id))).toBe("1");
    fireEvent.click(screen.getByRole("button", { name: "작품 둘러보기" }));
    expect(screen.queryByRole("region", { name: "베타 오픈 혜택" })).toBeNull();
  });

  it("로그인한 사람에게는 받을 동작이 없으니 보기라고 적고, 저절로 뜰 때 초점을 빼앗지 않는다", () => {
    session.data = { user: { id: "member-1" } };
    session.status = "authenticated";
    renderGate();
    act(() => vi.advanceTimersByTime(32_000));
    const region = screen.getByRole("region", { name: "베타 오픈 혜택" });
    expect(within(region).getByRole("link", { name: "보기" }).getAttribute("href")).toBe("/events/beta-open");
    expect(within(region).queryByRole("link", { name: "받기" })).toBeNull();
    expect(region.contains(document.activeElement)).toBe(false);
  });

  it("아래로 읽어 내려가는 동안 숨고, 위로 가거나 멈추면 돌아온다", () => {
    const scrollTo = (y: number) => {
      Object.defineProperty(window, "scrollY", { configurable: true, value: y });
      fireEvent.scroll(window);
    };
    try {
      renderGate();
      act(() => vi.advanceTimersByTime(32_000));
      const region = screen.getByRole("region", { name: "베타 오픈 혜택" });
      expect(region.hasAttribute("inert")).toBe(false);
      scrollTo(200);
      expect(region.style.opacity).toBe("0");
      expect(region.hasAttribute("inert")).toBe(true);
      scrollTo(150);
      expect(region.hasAttribute("inert")).toBe(false);
      scrollTo(400);
      expect(region.hasAttribute("inert")).toBe(true);
      act(() => vi.advanceTimersByTime(500));
      expect(region.hasAttribute("inert")).toBe(false);
      expect(region.style.opacity).toBe("");
      // 안의 단추에 초점이 있으면 발밑에서 사라지지 않는다.
      screen.getByRole("button", { name: "베타 혜택 닫기" }).focus();
      scrollTo(900);
      expect(region.hasAttribute("inert")).toBe(false);
    } finally {
      Object.defineProperty(window, "scrollY", { configurable: true, value: 0 });
    }
  });

  it("설 자리에 단추나 글이 있으면 비켜 주고, 그림 위에서는 다시 선다", () => {
    const below = document.createElement("button");
    below.textContent = "이전";
    const picture = document.createElement("img");
    let under: Element = below;
    Object.defineProperty(document, "elementsFromPoint", { configurable: true, value: () => [under] });
    try {
      renderGate();
      act(() => vi.advanceTimersByTime(32_000));
      const region = screen.getByRole("region", { name: "베타 오픈 혜택" });
      expect(region.hasAttribute("inert")).toBe(true);
      expect(region.style.opacity).toBe("0");
      under = picture;
      fireEvent(window, new Event("resize"));
      act(() => vi.advanceTimersByTime(200));
      expect(region.hasAttribute("inert")).toBe(false);
      expect(region.style.opacity).toBe("");
    } finally {
      Reflect.deleteProperty(document, "elementsFromPoint");
    }
  });

  it("요금 그릇처럼 큰 타일 위라도 숫자나 이름표에 걸리면 비켜 준다", () => {
    const tile = document.createElement("a");
    tile.href = "/pricing#free";
    tile.innerHTML = "<svg></svg><strong>10GB</strong>";
    const tileBox = vi.spyOn(tile, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 80, 220));
    let under: Element = tile.querySelector("strong")!;
    Object.defineProperty(document, "elementsFromPoint", { configurable: true, value: () => [under] });
    try {
      renderGate();
      act(() => vi.advanceTimersByTime(32_000));
      const region = screen.getByRole("region", { name: "베타 오픈 혜택" });
      expect(region.hasAttribute("inert"), "숫자를 덮지 않는다").toBe(true);
      under = tile.querySelector("svg")!;
      fireEvent(window, new Event("resize"));
      act(() => vi.advanceTimersByTime(200));
      expect(region.hasAttribute("inert"), "그림 위에는 서도 된다").toBe(false);
    } finally {
      tileBox.mockRestore();
      Reflect.deleteProperty(document, "elementsFromPoint");
    }
  });

  it("투명한 링크가 표지 전체를 덮어도 그 밑의 제목은 가리지 않는다", () => {
    const link = document.createElement("a");
    link.href = "/title/1";
    const linkBox = vi.spyOn(link, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 300, 388));
    const title = document.createElement("div");
    title.textContent = "작품 제목";
    const cover = document.createElement("img");
    let stack: Element[] = [link, title, cover];
    Object.defineProperty(document, "elementsFromPoint", { configurable: true, value: () => stack });
    try {
      renderGate();
      act(() => vi.advanceTimersByTime(32_000));
      const region = screen.getByRole("region", { name: "베타 오픈 혜택" });
      expect(region.hasAttribute("inert"), "제목을 덮지 않는다").toBe(true);
      // 그림 뒤에 숨은 글은 보이지 않으므로 피하지 않는다.
      stack = [link, cover, title];
      fireEvent(window, new Event("resize"));
      act(() => vi.advanceTimersByTime(200));
      expect(region.hasAttribute("inert"), "그림 위에는 서도 된다").toBe(false);
    } finally {
      linkBox.mockRestore();
      Reflect.deleteProperty(document, "elementsFromPoint");
    }
  });

  it("스크롤하는 동안에는 프레임마다 짚지 않고, 멈추면 마지막 자리를 다시 본다", () => {
    const heading = document.createElement("h2");
    heading.textContent = "강의";
    let under: Element[] = [];
    let looks = 0;
    Object.defineProperty(document, "elementsFromPoint", {
      configurable: true,
      value: () => {
        looks += 1;
        return under;
      },
    });
    try {
      renderGate();
      act(() => vi.advanceTimersByTime(32_000));
      const region = screen.getByRole("region", { name: "베타 오픈 혜택" });
      act(() => vi.advanceTimersByTime(500));
      looks = 0;
      fireEvent(window, new Event("resize"));
      act(() => vi.advanceTimersByTime(16));
      const once = looks;
      expect(once).toBeGreaterThan(0);
      under = [heading];
      for (let step = 0; step < 4; step += 1) {
        fireEvent(window, new Event("resize"));
        act(() => vi.advanceTimersByTime(16));
      }
      expect(looks, "0.12초 안에는 한 번만 짚는다").toBe(once);
      act(() => vi.advanceTimersByTime(200));
      expect(region.hasAttribute("inert"), "멈춘 자리의 제목은 비켜 준다").toBe(true);
    } finally {
      Reflect.deleteProperty(document, "elementsFromPoint");
    }
  });

  it("포인터를 누르고 떼는 사이에는 안내를 표시하지 않고 원래 클릭을 완료한다", () => {
    const onClick = vi.fn();
    render(
      <MemoryRouter>
        <button type="button" onClick={onClick}>실습 시작</button>
        <BetaOpenEventGate pathname="/learn/lessons/story-board" />
      </MemoryRouter>,
    );
    act(() => vi.advanceTimersByTime(8_000));
    const action = screen.getByRole("button", { name: "실습 시작" });

    fireEvent.pointerDown(action);
    expect(screen.queryByRole("region", { name: "베타 오픈 혜택" })).toBeNull();
    fireEvent.pointerUp(action);
    expect(screen.queryByRole("region", { name: "베타 오픈 혜택" })).toBeNull();
    fireEvent.click(action);

    expect(onClick).toHaveBeenCalledOnce();
    expect(screen.getByRole("region", { name: "베타 오픈 혜택" })).toBeTruthy();
  });

  it("레일형 탐색 표면에서는 축소형 배너로 표시돼 혜택 펼침 없이 닫을 수 있다", () => {
    render(
      <MemoryRouter>
        <BetaOpenEventGate pathname="/discover" />
      </MemoryRouter>,
    );
    act(() => vi.advanceTimersByTime(32_000));

    const region = screen.getByRole("region", { name: "베타 오픈 혜택" });
    expect(region.dataset.betaOpenVariant).toBe("compact");
    expect(within(region).getByText("6개월 무료")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "베타 혜택 닫기" }));
    expect(screen.queryByRole("region", { name: "베타 오픈 혜택" })).toBeNull();
    expect(window.localStorage.getItem(eventSeenStorageKey(BETA_OPEN_EVENT.id))).toBe("1");
  });

  it("does not mount on the product orientation route", () => {
    render(
      <MemoryRouter>
        <BetaOpenEventGate pathname="/" />
      </MemoryRouter>,
    );
    act(() => vi.advanceTimersByTime(60_000));
    expect(screen.queryByRole("region", { name: "베타 오픈 혜택" })).toBeNull();
  });

  it.each(["aria", "native"])("%s 대화상자가 열려 있으면 노출을 보류하고 다음 페이지 조작에서 재개한다", (kind) => {
    renderGate();
    const dialog = document.createElement(kind === "native" ? "dialog" : "div");
    if (kind === "native") dialog.setAttribute("open", "");
    else {
      dialog.setAttribute("role", "dialog");
      dialog.setAttribute("aria-modal", "true");
    }
    document.body.append(dialog);
    try {
      act(() => vi.advanceTimersByTime(32_000));
      fireEvent.click(dialog);
      expect(screen.queryByRole("region", { name: "베타 오픈 혜택" })).toBeNull();
      expect(window.localStorage.getItem(eventSeenStorageKey(BETA_OPEN_EVENT.id))).toBeNull();
    } finally {
      dialog.remove();
    }

    fireEvent.click(screen.getByRole("button", { name: "작품 둘러보기" }));
    expect(screen.getByRole("region", { name: "베타 오픈 혜택" })).toBeTruthy();
  });

  it("열린 탐색 메뉴에는 안내를 유예하지만 본문 FAQ는 계속 사용할 수 있다", () => {
    const view = render(
      <MemoryRouter>
        <nav aria-label="학습 탐색"><details open><summary>전체 메뉴</summary><a href="/learn/records">학습 기록</a></details></nav>
        <details open><summary>학습 FAQ</summary><p>기록은 현재 브라우저에 저장됩니다.</p></details>
        <button type="button">본문 조작</button>
        <BetaOpenEventGate pathname="/learn" />
      </MemoryRouter>,
    );
    act(() => vi.advanceTimersByTime(32_000));
    fireEvent.scroll(window);
    expect(screen.queryByRole("region", { name: "베타 오픈 혜택" })).toBeNull();

    view.container.querySelector("nav details")?.removeAttribute("open");
    fireEvent.click(screen.getByRole("button", { name: "본문 조작" }));
    expect(screen.getByRole("region", { name: "베타 오픈 혜택" })).toBeTruthy();
    expect(screen.getByText("기록은 현재 브라우저에 저장됩니다.")).toBeTruthy();
  });

  it("표시 중인 안내도 탐색 메뉴가 열리면 숨기고 읽음 처리 없이 다음 조작까지 기다린다", async () => {
    const view = render(
      <MemoryRouter>
        <nav aria-label="학습 탐색"><details><summary>전체 메뉴</summary><a href="/learn/records">학습 기록</a></details></nav>
        <button type="button">본문 조작</button>
        <BetaOpenEventGate pathname="/learn" />
      </MemoryRouter>,
    );
    act(() => vi.advanceTimersByTime(32_000));
    expect(screen.getByRole("region", { name: "베타 오픈 혜택" })).toBeTruthy();
    const menu = view.container.querySelector("nav details");
    await act(async () => { menu?.setAttribute("open", ""); });
    expect(screen.queryByRole("region", { name: "베타 오픈 혜택" })).toBeNull();
    expect(window.localStorage.getItem(eventSeenStorageKey(BETA_OPEN_EVENT.id))).toBeNull();

    await act(async () => { menu?.removeAttribute("open"); });
    expect(screen.queryByRole("region", { name: "베타 오픈 혜택" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "본문 조작" }));
    expect(screen.getByRole("region", { name: "베타 오픈 혜택" })).toBeTruthy();
  });
  it.each([
    ["연결 상태", "data-service-degraded-banner", "warming"],
    ["음악 패널", "data-site-ost-expanded", "true"],
    ["동기화 상태", "class", "pwa-pulse"],
  ])("%s 안내가 있으면 홍보를 유예하고 해소 후 사용자가 다시 조작할 때 재개한다", async (_, attribute, value) => {
    renderGate();
    const priority = document.createElement("div");
    priority.setAttribute(attribute, value);
    document.body.append(priority);
    try {
      act(() => vi.advanceTimersByTime(32_000));
      fireEvent.scroll(window);
      expect(screen.queryByRole("region", { name: "베타 오픈 혜택" })).toBeNull();
      expect(window.localStorage.getItem(eventSeenStorageKey(BETA_OPEN_EVENT.id))).toBeNull();
      await act(async () => { priority.remove(); });
      expect(screen.queryByRole("region", { name: "베타 오픈 혜택" })).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "작품 둘러보기" }));
      expect(screen.getByRole("region", { name: "베타 오픈 혜택" })).toBeTruthy();
      await act(async () => { document.body.append(priority); });
      expect(screen.queryByRole("region", { name: "베타 오픈 혜택" })).toBeNull();
    } finally {
      await act(async () => { priority.remove(); });
    }
    fireEvent.click(screen.getByRole("button", { name: "작품 둘러보기" }));
    fireEvent.click(screen.getByRole("button", { name: "베타 혜택 닫기" }));
    expect(window.localStorage.getItem(eventSeenStorageKey(BETA_OPEN_EVENT.id))).toBe("1");
  });

  it("접힌 음악 조작은 유지하고 펼친 동안에만 홍보를 숨긴다", async () => {
    const player = document.createElement("aside");
    player.setAttribute("data-site-ost", "mounted");
    document.body.append(player);
    try {
      renderGate();
      act(() => vi.advanceTimersByTime(32_000));
      expect(screen.getByRole("region", { name: "베타 오픈 혜택" })).toBeTruthy();
      await act(async () => { player.setAttribute("data-site-ost-expanded", "true"); });
      expect(screen.queryByRole("region", { name: "베타 오픈 혜택" })).toBeNull();
      await act(async () => { player.removeAttribute("data-site-ost-expanded"); });
      expect(screen.queryByRole("region", { name: "베타 오픈 혜택" })).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "작품 둘러보기" }));
      expect(screen.getByRole("region", { name: "베타 오픈 혜택" })).toBeTruthy();
    } finally {
      await act(async () => { player.remove(); });
    }
  });

  it("광장 작업대가 있는 화면에서는 44px 접힌 칩으로 시작하고, 누르면 내용을 펼친다", () => {
    render(
      <MemoryRouter>
        <section data-plaza-workbench="true"><button type="button">내 상태 알리기</button></section>
        <BetaOpenEventGate pathname="/collaborate" />
      </MemoryRouter>,
    );
    act(() => vi.advanceTimersByTime(32_000));

    const chipRegion = screen.getByRole("region", { name: "베타 오픈 혜택" });
    expect(chipRegion.dataset.betaOpenVariant, "광장을 덮지 않게 접힌 칩으로 시작한다").toBe("collapsed");
    const chip = screen.getByRole("button", { name: "가입 혜택 펼치기" });
    expect(chip.className).toContain("min-h-11");
    expect(chip.className).toContain("min-w-11");
    expect(screen.queryByText("6개월 무료")).toBeNull();

    fireEvent.click(chip);
    expect(screen.getByRole("region", { name: "베타 오픈 혜택" }).dataset.betaOpenVariant).not.toBe("collapsed");
    expect(screen.getByText("6개월 무료")).toBeTruthy();
  });

  it("광장의 접힌 칩은 무대 바닥 줄(걷기 안내 글)과 겹치면 그 줄 위로 비켜선다", () => {
    // 폰 375 광장에서 잰 자리: 칩 {12,613,92x44}, 무대 바닥 줄 {0,595,375x62}(안내 글만 있고 단추는 오른쪽 끝).
    const chipBounds = new DOMRect(12, 613, 92, 44);
    const footerBounds = new DOMRect(0, 595, 375, 62);
    const rect = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      if (this.getAttribute("aria-label") === "가입 혜택 펼치기") return chipBounds;
      if (this.hasAttribute("data-plaza-stage-footer")) return footerBounds;
      return new DOMRect(0, 0, 0, 0);
    });
    try {
      render(
        <MemoryRouter>
          <section data-plaza-workbench="true">
            <div data-plaza-stage-footer>
              <p data-plaza-stage-hint>누른 곳으로 걸어가요 · 나를 끌면 계속 걸어요</p>
            </div>
          </section>
          <BetaOpenEventGate pathname="/collaborate" />
        </MemoryRouter>,
      );
      act(() => vi.advanceTimersByTime(32_000));

      const chipRegion = screen.getByRole("region", { name: "베타 오픈 혜택" });
      expect(chipRegion.dataset.betaOpenVariant).toBe("collapsed");
      // 칩 아래끝(657) - 바닥 줄 위끝(595) + 간격 12 = 74px 위로.
      // CSSOM은 단위 없는 0을 0px로 직렬화할 수 있다. 실제 이동량과 간격을 검사한다.
      expect(chipRegion.style.translate).toMatch(/^0(?:px)?\s+-74px$/u);
      const [, y] = chipRegion.style.translate.split(/\s+/u).map(Number.parseFloat);
      expect(chipBounds.bottom + y, "칩이 무대 안내 글을 덮으면 안 된다").toBe(footerBounds.top - 12);
    } finally {
      rect.mockRestore();
    }
  });

  it.each([
    ["무대 그림 위에 서게 되면 물러나고", 16, true],
    ["무대 옆 여백에 서면 그대로 보인다", 92, false],
  ])("광장의 접힌 칩은 %s", (_name, stageLeft, away) => {
    const rect = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      if (this.getAttribute("aria-label") === "가입 혜택 펼치기") return new DOMRect(12, 390, 92, 44);
      if (this.hasAttribute("data-plaza-stage-slot")) return new DOMRect(stageLeft, 190, 343, 397);
      return new DOMRect(0, 0, 0, 0);
    });
    try {
      render(
        <MemoryRouter>
          <section data-plaza-workbench="true"><div data-plaza-stage-slot /></section>
          <BetaOpenEventGate pathname="/collaborate" />
        </MemoryRouter>,
      );
      act(() => vi.advanceTimersByTime(32_000));
      const chip = document.querySelector<HTMLElement>('[data-beta-open-variant="collapsed"]')!;
      expect(chip.hasAttribute("inert")).toBe(away);
      expect(chip.dataset.tucked === "true").toBe(away);
    } finally {
      rect.mockRestore();
    }
  });

  it("요금제 화면은 본문이 같은 혜택을 설명하므로 접힌 칩으로 시작한다", () => {
    render(
      <MemoryRouter>
        <button type="button">작품 둘러보기</button>
        <BetaOpenEventGate pathname="/pricing" />
      </MemoryRouter>,
    );
    act(() => vi.advanceTimersByTime(32_000));
    fireEvent.click(screen.getByRole("button", { name: "작품 둘러보기" }));
    expect(screen.getByRole("region", { name: "베타 오픈 혜택" }).dataset.betaOpenVariant).toBe("collapsed");
  });

  it.each(["/collaborate", "/collaborate/positions"])("%s 처럼 작업대가 없는 구인 화면도 접힌 칩으로 시작하고, 누르면 내용을 펼친다", (path) => {
    render(
      <MemoryRouter>
        <button type="button">공고 둘러보기</button>
        <BetaOpenEventGate pathname={path} />
      </MemoryRouter>,
    );
    act(() => vi.advanceTimersByTime(32_000));
    fireEvent.click(screen.getByRole("button", { name: "공고 둘러보기" }));
    const region = screen.getByRole("region", { name: "베타 오픈 혜택" });
    expect(region.dataset.betaOpenVariant, "필터 시트·단계 도식을 덮지 않게 접힌다").toBe("collapsed");
    const chip = within(region).getByRole("button", { name: "가입 혜택 펼치기" });
    expect(chip.className).toContain("min-h-11");
    fireEvent.click(chip);
    // 내용은 지우지 않았다: 칩을 누르면 알약으로 펼쳐진다.
    expect(screen.getByRole("region", { name: "베타 오픈 혜택" }).dataset.betaOpenVariant).not.toBe("collapsed");
  });

  it("카드의 가입 단추는 테두리형이다: 화면의 채움 강조는 그 화면의 주 행동 하나다", () => {
    renderGate();
    act(() => vi.advanceTimersByTime(32_000));
    const region = screen.getByRole("region", { name: "베타 오픈 혜택" });
    const cta = within(region).getByRole("link", { name: "받기" });
    expect(cta.className).toContain("border-line-strong");
    expect(region.innerHTML).not.toMatch(/(?:^|\s|")bg-accent(?:\s|"|\/|$)/u);
    expect(region.className, "떠 있는 면은 불투명 면 하나다").toContain("bg-panel");
    expect(region.className).not.toMatch(/backdrop-(?:blur|filter)/u);
  });

  it("서비스가 일부 기능을 쓸 수 없는 동안에는 가입 홍보를 띄우지 않는다", () => {
    service.status = "degraded";
    renderGate();
    act(() => vi.advanceTimersByTime(32_000));
    fireEvent.click(screen.getByRole("button", { name: "작품 둘러보기" }));
    expect(screen.queryByRole("region", { name: "베타 오픈 혜택" })).toBeNull();
    expect(window.localStorage.getItem(eventSeenStorageKey(BETA_OPEN_EVENT.id))).toBeNull();
  });

  it("본문이 불러오기 실패를 알리는 동안에는 홍보를 미룬다", () => {
    render(
      <MemoryRouter>
        <main id="main-content"><p role="alert">작품 목록을 불러오지 못했어요</p></main>
        <button type="button">작품 둘러보기</button>
        <BetaOpenEventGate pathname="/features" />
      </MemoryRouter>,
    );
    act(() => vi.advanceTimersByTime(32_000));
    fireEvent.click(screen.getByRole("button", { name: "작품 둘러보기" }));
    expect(screen.queryByRole("region", { name: "베타 오픈 혜택" })).toBeNull();
  });
});
