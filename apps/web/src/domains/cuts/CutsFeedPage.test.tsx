// @vitest-environment jsdom
/**
 * 컷츠 피드 준비 상태 테스트 —
 * 저장소 하이드레이션·시드 확인 전에는 빈 상태를 그리지 않고 로딩을 보여주고,
 * 준비가 끝나면 시드 클립 피드가 열리는지 검증한다.
 */
import "fake-indexeddb/auto";

import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { IDBFactory } from "fake-indexeddb";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { setStudioUiExperienceLevel } from "@/shared/lib/studio-ui-experience-level";
import { useI18n } from "@/shared/lib/i18n";

import { CutsFeedPage } from "./CutsFeedPage";
import { buildSeedClips } from "./cuts-seed";
import { useCutsStore } from "./cuts-store";

const delivery = vi.hoisted(() => ({ actor: null as string | null, post: vi.fn() }));
vi.mock("@/domains/auth/public/session/use-auth-actor-id", () => ({ useAuthActorId: () => delivery.actor }));
vi.mock("@/shared/lib/store-api-post", async (load) => ({ ...await load<typeof import("@/shared/lib/store-api-post")>(), apiPostJson: delivery.post }));

class NoopIntersectionObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}

beforeEach(async () => {
  delivery.actor = null; delivery.post.mockReset().mockResolvedValue({ ok: true, status: 200, body: null });
  vi.stubGlobal("indexedDB", new IDBFactory());
  vi.stubGlobal("IntersectionObserver", NoopIntersectionObserver);
  localStorage.clear();
  setStudioUiExperienceLevel("simple");
  useI18n.setState({ lang: "ko" });
  await useCutsStore.persist.rehydrate();
  useCutsStore.setState({ clips: [] });
});

afterEach(() => {
  cleanup();
  setStudioUiExperienceLevel("simple");
  useI18n.setState({ lang: "ko" });
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** 저장소 I/O 완료 시점과 별개로 마운트 전/후 하이드레이션 통지를 결정적으로 제어한다. */
function controlHydration() {
  let hydrated = false;
  const listeners = new Set<(state: ReturnType<typeof useCutsStore.getState>) => void>();
  vi.spyOn(useCutsStore.persist, "hasHydrated").mockImplementation(() => hydrated);
  vi.spyOn(useCutsStore.persist, "onFinishHydration").mockImplementation((listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  });
  return {
    finish() {
      hydrated = true;
      for (const listener of [...listeners]) listener(useCutsStore.getState());
    },
  };
}

function openMenu(name: string) {
  fireEvent.keyDown(screen.getByRole("button", { name }), { key: "Enter" });
}

describe("CutsFeedPage 준비 상태", () => {
  it("클립이 이미 저장돼 있어도 목록이 그려진 뒤 관찰을 붙여 첫 클립을 재생 상태로 연다", async () => {
    vi.stubGlobal("IntersectionObserver", class {
      constructor(private readonly report: (entries: { target: Element; intersectionRatio: number }[]) => void) {}
      observe(target: Element) {
        if (target === document.querySelector(".cuts-feed__item")) queueMicrotask(() => act(() => this.report([{ target, intersectionRatio: 1 }])));
      }
      unobserve() {}
      disconnect() {}
    });
    useCutsStore.setState({ clips: buildSeedClips() });
    const hydration = controlHydration();
    render(
      <MemoryRouter initialEntries={["/cuts"]}>
        <CutsFeedPage />
      </MemoryRouter>,
    );
    expect(document.querySelectorAll(".cuts-feed__item")).toHaveLength(0);
    act(() => hydration.finish());

    // 조작은 지금 보는 클립에만 있다.
    const slider = await screen.findByRole("slider", { name: "컷 고르기" });
    expect(slider.closest(".cuts-feed__item")).toBe(document.querySelector(".cuts-feed__item"));
    expect(screen.getAllByRole("button", { name: "소리 켜기" })).toHaveLength(1);
  });

  it("하이드레이션 전에는 빈 상태 대신 로딩을 보여주고, 준비 후 시드 피드가 열린다", async () => {
    const hydration = controlHydration();
    render(
      <MemoryRouter initialEntries={["/cuts"]}>
        <CutsFeedPage />
      </MemoryRouter>,
    );

    // 첫 렌더에서 "클립이 없어요" 빈 상태가 깜빡이면 안 되고, 중복 로딩 문구 없이 단일 LoadingState만 노출한다.
    expect(screen.queryByText("아직 공개된 클립이 없어요.")).toBeNull();
    const loadingStatus = screen.getByRole("status", { name: "클립을 불러오는 중" });
    expect(loadingStatus.getAttribute("aria-busy")).toBe("true");
    expect(screen.queryByText("클립을 불러오는 중…")).toBeNull();
    expect(screen.getAllByText(/클립을 불러오는 중/u)).toHaveLength(1);
    expect(useCutsStore.getState().clips).toEqual([]);

    // import·렌더 속도에 기대지 않고 완료 통지 전/후의 화면을 검증한다.
    act(() => hydration.finish());

    // 하이드레이션 + 시드가 끝나면 클립 아이템이 렌더된다.
    await waitFor(() => {
      expect(document.querySelectorAll(".cuts-feed__item").length).toBeGreaterThan(0);
    });
    expect(screen.queryByRole("status", { name: "클립을 불러오는 중" })).toBeNull();
    expect(screen.queryByText("아직 공개된 클립이 없어요.")).toBeNull();

    // 켜고 끄는 항목은 '하는 일' 다음에 피드 필터 네 가지가 오고, 지금 고른 것을 체크로 알린다.
    openMenu("더보기");
    expect(screen.getAllByRole("menuitemcheckbox").map((item) => [item.textContent, item.getAttribute("aria-checked")])).toEqual([
      ["다음 연출 고르기", "false"], ["재생·음성 옵션", "false"],
      ["전체 클립", "true"], ["리워드 대상", "false"], ["리믹스 가능", "false"], ["인기순", "false"],
    ]);
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    // 재생·음성 옵션은 더보기에서 부를 때만 판이 열리고, 닫기 단추로 거둔다.
    expect(screen.queryByTestId("cuts-rea-interactive-motion-dub-bar")).toBeNull();
    openMenu("더보기");
    expect(screen.getByRole("menuitem", { name: "리워드" }).getAttribute("href")).toBe("/cuts/rewards");
    expect(screen.getByRole("menuitem", { name: "예고편 스튜디오" }).getAttribute("href")).toBe("/showcase/promo");
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: "재생·음성 옵션" }));
    expect(await screen.findByTestId("cuts-rea-interactive-motion-dub-bar")).toBeTruthy();
    expect(screen.getByTestId("cuts-rea-motion-rive-statemachine").className).toContain("min-h-11");
    expect(screen.getByTestId("cuts-rea-motion-rive-statemachine").textContent).toBe("인터랙티브 모션");
    expect(screen.getByTestId("cuts-rea-dub-rask-heygen-130lang").className).toContain("min-h-11");
    expect(screen.getByTestId("cuts-rea-dub-rask-heygen-130lang").textContent).toBe("다국어 더빙");
    expect(screen.getByTestId("cuts-rea-active-engine-summary").textContent).toContain(
      "선택한 보조 설정: 인터랙티브 모션 · 다국어 더빙",
    );
    fireEvent.click(screen.getByRole("button", { name: "닫기" }));
    expect(screen.queryByTestId("cuts-rea-interactive-motion-dub-bar")).toBeNull();
  });

  it("하이드레이션 전에 언마운트하면 늦은 완료 통지가 시드를 만들지 않는다", () => {
    const hydration = controlHydration();
    const { unmount } = render(
      <MemoryRouter initialEntries={["/cuts"]}>
        <CutsFeedPage />
      </MemoryRouter>,
    );
    unmount();
    act(() => hydration.finish());
    expect(useCutsStore.getState().clips).toEqual([]);
  });

  it("마운트 전에 하이드레이션이 끝났으면 로딩이나 빈 상태 없이 시드 피드를 연다", () => {
    expect(useCutsStore.persist.hasHydrated()).toBe(true);
    render(
      <MemoryRouter initialEntries={["/cuts"]}>
        <CutsFeedPage />
      </MemoryRouter>,
    );

    expect(document.querySelectorAll(".cuts-feed__item").length).toBeGreaterThan(0);
    expect(screen.queryByRole("status", { name: "클립을 불러오는 중" })).toBeNull();
    expect(screen.queryByText("아직 공개된 클립이 없어요.")).toBeNull();
  });

  it.each(["ArrowDown", "ArrowUp"])("활성 클립이 없으면 %s로 첫 클립부터 탐색한다", async (key) => {
    render(
      <MemoryRouter initialEntries={["/cuts"]}>
        <CutsFeedPage />
      </MemoryRouter>,
    );
    await waitFor(() => {
      expect(document.querySelectorAll(".cuts-feed__item").length).toBeGreaterThan(1);
    });
    const [first, second] = document.querySelectorAll<HTMLElement>(".cuts-feed__item");
    if (!first || !second) throw new Error("키보드 탐색을 검증할 시드 클립이 없습니다.");
    const firstScroll = vi.fn(), secondScroll = vi.fn();
    first.scrollIntoView = firstScroll;
    second.scrollIntoView = secondScroll;

    fireEvent.keyDown(document.body, { key });

    expect(firstScroll).toHaveBeenCalledWith({ behavior: "smooth", block: "start" });
    expect(secondScroll).not.toHaveBeenCalled();
  });

  it("데모 시드 클립 제목은 404 작품 상세 대신 컷츠 스튜디오로 연결되고, 카테고리 필터 빈 상태에서 전체 클립으로 복귀한다", async () => {
    render(
      <MemoryRouter initialEntries={["/cuts"]}>
        <CutsFeedPage />
      </MemoryRouter>,
    );
    await waitFor(() => {
      expect(document.querySelectorAll(".cuts-feed__item").length).toBeGreaterThan(0);
    });
    const clipMenus = screen.getAllByRole("button", { name: "이 클립 더보기" });
    expect(clipMenus.length).toBe(document.querySelectorAll(".cuts-feed__item").length);
    for (const menu of clipMenus) {
      fireEvent.keyDown(menu, { key: "Enter" });
      const link = screen.getByRole("menuitem", { name: "이 회차로 만들기" });
      expect(link.getAttribute("href")).toContain("/cuts/studio?fromTitle=");
      fireEvent.keyDown(link, { key: "Escape" });
    }

    // 리워드 대상 0건 상태로 만든 뒤 필터 클릭 시 올바른 빈 상태와 초기화 버튼을 제공한다.
    act(() => {
      useCutsStore.setState({
        clips: useCutsStore.getState().clips.map((clip) => ({ ...clip, publishedAt: "" })),
      });
    });
    openMenu("더보기");
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: "리워드 대상" }));
    expect(screen.getByText("선택한 필터에 맞는 클립이 없어요.")).toBeTruthy();
    // 걸린 필터는 머리에 이름표로 남고, 푸는 길이 둘이다.
    expect(screen.getByRole("button", { name: "필터 풀기" }).textContent).toBe("리워드 대상");
    fireEvent.click(screen.getByTestId("cuts-empty-reset-filter"));
    expect(screen.queryByRole("button", { name: "필터 풀기" })).toBeNull();
    await waitFor(() => {
      expect(document.querySelectorAll(".cuts-feed__item").length).toBeGreaterThan(0);
    });
  });

  it("폰에서도 클립의 더보기에는 클립의 일만, 머리의 더보기에는 화면의 일만 있다", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query.includes("max-width: 47.99rem"), media: query, addEventListener: () => undefined, removeEventListener: () => undefined,
    }));
    vi.stubGlobal("IntersectionObserver", class {
      constructor(private readonly report: (entries: { target: Element; intersectionRatio: number }[]) => void) {}
      observe(target: Element) {
        if (target === document.querySelector(".cuts-feed__item")) queueMicrotask(() => act(() => this.report([{ target, intersectionRatio: 1 }])));
      }
      unobserve() {}
      disconnect() {}
    });
    try {
      render(<MemoryRouter initialEntries={["/cuts"]}><CutsFeedPage /></MemoryRouter>);
      await waitFor(() => expect(document.querySelector(".cuts-feed__item")).not.toBeNull());
      fireEvent.click(screen.getAllByRole("button", { name: "이 클립 더보기" })[0]!);
      const clipSheet = screen.getByRole("dialog", { name: "이 클립 더보기" });
      expect(within(clipSheet).getByRole("button", { name: "공유하기" })).toBeTruthy();
      for (const name of ["전체 클립", "리워드 대상", "리믹스 가능", "인기순", "재생·음성 옵션"]) {
        expect(within(clipSheet).queryByRole("button", { name })).toBeNull();
      }
      fireEvent.keyDown(clipSheet, { key: "Escape" });

      const openHead = () => {
        fireEvent.click(screen.getByRole("button", { name: "더보기" }));
        return within(screen.getByRole("dialog", { name: "더보기" }));
      };
      const sheet = openHead();
      expect(sheet.getByRole("link", { name: "리워드" }).getAttribute("href")).toBe("/cuts/rewards");
      // 이웃 화면 이름표 대신 여기서 모든 이웃 화면으로 간다. 같은 곳을 두 번 적지 않는다.
      const targets = sheet.getAllByRole("link").map((link) => link.getAttribute("href"));
      expect(targets).toEqual(expect.arrayContaining(["/promo-library", "/showcase/promo", "/community/promote", "/cuts/studio", "/brand-film", "/product-tour"]));
      expect(new Set(targets).size).toBe(targets.length);
      fireEvent.click(sheet.getByRole("button", { name: "인기순" }));
      expect(screen.getByRole("button", { name: "필터 풀기" }).textContent).toBe("인기순");
      expect(openHead().getByRole("button", { name: "재생·음성 옵션" })).toBeTruthy();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("재생·음성 판은 열리면 초점을 받고, Escape와 닫기 단추 모두 연 단추로 초점을 돌려준다", async () => {
    render(<MemoryRouter initialEntries={["/cuts"]}><CutsFeedPage /></MemoryRouter>);
    await waitFor(() => expect(document.querySelector(".cuts-feed__item")).not.toBeNull());
    const openPanel = async () => {
      openMenu("더보기");
      fireEvent.click(screen.getByRole("menuitemcheckbox", { name: "재생·음성 옵션" }));
      return screen.findByRole("group", { name: "재생·음성 옵션" });
    };
    const panel = await openPanel();
    expect(document.activeElement).toBe(panel);
    fireEvent.keyDown(panel, { key: "Escape" });
    expect(screen.queryByTestId("cuts-rea-interactive-motion-dub-bar")).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "더보기" }));

    fireEvent.click(within(await openPanel()).getByRole("button", { name: "닫기" }));
    expect(screen.queryByTestId("cuts-rea-interactive-motion-dub-bar")).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "더보기" }));
  });

  it("클립의 반응·공유·리믹스는 클립마다 하나씩 있는 더보기에 모여 있다", () => {
    render(
      <MemoryRouter initialEntries={["/cuts"]}>
        <CutsFeedPage />
      </MemoryRouter>,
    );
    const item = document.querySelector<HTMLElement>(".cuts-feed__item");
    if (!item) throw new Error("시드 클립이 없습니다.");
    const more = within(item).getByRole("button", { name: "이 클립 더보기" });
    fireEvent.keyDown(more, { key: "Enter" });
    expect(screen.getByRole("menuitem", { name: "공유하기" })).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: "이 작품으로 리믹스 만들기" }).getAttribute("href")).toContain("/cuts/studio?remixOf=");
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: "감상 반응 고르기" }));
    fireEvent.keyDown(more, { key: "Enter" });
    expect(screen.getByRole("menuitemcheckbox", { name: "감상 반응 고르기" }).getAttribute("aria-checked")).toBe("true");
  });

  it("표시 밀도 simple에서는 상단 보관·리믹스 통계 스트립을 접고 expert에서는 바로 펼치며 44px·tabular-nums·단일 강조 CTA 규율을 지킨다", async () => {
    render(
      <MemoryRouter initialEntries={["/cuts"]}>
        <CutsFeedPage />
      </MemoryRouter>,
    );
    await waitFor(() => {
      expect(document.querySelectorAll(".cuts-feed__item").length).toBeGreaterThan(0);
    });

    const shell = document.querySelector<HTMLElement>(".cuts-feed-shell");
    expect(shell?.getAttribute("data-ui-experience")).toBe("simple");

    const simpleDisclosure = screen.getByTestId("cuts-feed-stats-disclosure") as HTMLDetailsElement;
    expect(simpleDisclosure.open).toBe(false);
    expect(simpleDisclosure.querySelectorAll("details")).toHaveLength(0);
    const chevron = simpleDisclosure.querySelector("summary svg");
    expect(chevron?.getAttribute("class")).toContain("group-open/cuts-stats:rotate-180");
    expect(chevron?.getAttribute("class")).toContain("motion-reduce:transition-none");

    // 전문가 모드로 전환하면 상단 보관·리믹스 통계 스트립이 바로 펼쳐진다.
    act(() => {
      setStudioUiExperienceLevel("expert");
    });
    expect(shell?.getAttribute("data-ui-experience")).toBe("expert");
    const expertDisclosure = screen.getByTestId("cuts-feed-stats-disclosure") as HTMLDetailsElement;
    expect(expertDisclosure.open).toBe(true);

    const statsStrip = screen.getByTestId("cuts-feed-stats-strip");
    expect(statsStrip.textContent).toContain("전체 보관");
    expect(statsStrip.textContent).toContain("리믹스 가능");

    const allCategoryBtn = screen.getByTestId("cuts-category-all");
    const remixCategoryBtn = screen.getByTestId("cuts-category-remixable");
    for (const button of [allCategoryBtn, remixCategoryBtn]) {
      expect(button.className).toContain("min-h-11");
      expect(button.className).toContain("tabular-nums");
      expect(button.className).toContain("[word-break:keep-all]");
      expect(button.className).not.toContain("bg-accent text-on-accent");
    }

    fireEvent.click(remixCategoryBtn);
    expect(remixCategoryBtn.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("button", { name: "필터 풀기" }).className).toContain("min-h-11");

    // 상단 단일 채움 강조 CTA는 1개만 유지한다.
    const createCta = screen.getByTestId("cuts-header-create-cta");
    expect(createCta.className).toContain("min-h-11");
    expect(createCta.className).toContain("bg-accent");
    expect(createCta.className).toContain("[word-break:keep-all]");
    expect(createCta.getAttribute("href")).toBe("/cuts/studio");
  });

  it("영문 로케일에서는 로딩 상태와 상단 통계 스트립에 한글이 새지 않는다", async () => {
    useI18n.setState({ lang: "en" });
    setStudioUiExperienceLevel("expert");
    const hydration = controlHydration();
    render(
      <MemoryRouter initialEntries={["/cuts"]}>
        <CutsFeedPage />
      </MemoryRouter>,
    );

    const loadingStatus = screen.getByRole("status", { name: "Loading clips" });
    expect(loadingStatus.getAttribute("aria-busy")).toBe("true");
    expect(screen.queryByText("Loading clips…")).toBeNull();

    act(() => hydration.finish());
    await waitFor(() => {
      expect(screen.getByTestId("cuts-feed-stats-strip")).toBeTruthy();
    });
    const disclosure = screen.getByTestId("cuts-feed-stats-disclosure");
    expect(/[가-힣]/u.test(disclosure.textContent ?? "")).toBe(false);
  });
});


it("drains restored and newly enqueued reactions in the mounted hydrated feed", async () => {
  delivery.actor = "fixture-member";
  const store = useCutsStore.getState(); store.resetForTests();
  const clip = buildSeedClips()[0];
  store.publishClip(clip); store.bindCutsOwner(delivery.actor); store.recordView(clip.id);
  const hydration = controlHydration();
  render(<MemoryRouter initialEntries={["/cuts"]}><CutsFeedPage /></MemoryRouter>);
  expect(delivery.post).not.toHaveBeenCalled();
  act(() => hydration.finish());
  await waitFor(() => expect(delivery.post).toHaveBeenCalledWith(`/api/cuts/${encodeURIComponent(clip.id)}/view`, { clipId: clip.id }));
  await waitFor(() => expect(useCutsStore.getState().pendingSync).toHaveLength(0));
  fireEvent.click(screen.getAllByRole("button", { name: "좋아요" })[0]!);
  await waitFor(() => expect(delivery.post).toHaveBeenCalledWith(`/api/cuts/${encodeURIComponent(clip.id)}/like`, { clipId: clip.id }));
  await waitFor(() => expect(useCutsStore.getState().pendingSync).toHaveLength(0));
});
