// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  buildMobileCreateLaunchHref,
  buildScrollRestorationKey,
  classifyAppShell,
  createRouteScrollRestorationStore,
  executeDocumentViewTransition,
  isContrastThemeActive,
  matchSubRouterSplit,
  MobileCreateStepperAndShellNav,
  navigateWithContextAwareTransition,
  normalizeTransitionPath,
  readReducedMotionPreference,
  resolveRouteTransitionPlan,
  SubRouterArchitecturePanel,
  titleCoverTransitionName,
  useContextAwareRouteEnterMotion,
  type MobileFormatOptionId,
  type MobileStarterOptionId,
  type ViewTransitionDocumentLike,
} from "./index";

const originalMatchMedia = window.matchMedia;

afterEach(() => {
  cleanup();
  window.matchMedia = originalMatchMedia;
  delete document.documentElement.dataset.designTheme;
  delete (document as unknown as { startViewTransition?: unknown }).startViewTransition;
});

function createDeferred<T = void>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function setDocumentStartViewTransition(
  fn: ViewTransitionDocumentLike["startViewTransition"],
): void {
  (document as unknown as { startViewTransition?: ViewTransitionDocumentLike["startViewTransition"] }).startViewTransition = fn;
}

function createMockTransitionDoc() {
  const classes = new Set<string>();
  const dataset: Record<string, string | undefined> = {};
  const root = {
    classList: {
      add: (...tokens: string[]) => {
        for (const token of tokens) classes.add(token);
      },
      remove: (...tokens: string[]) => {
        for (const token of tokens) classes.delete(token);
      },
    },
    dataset,
  };
  return { classes, dataset, root };
}

describe("Fable 5.2 하드닝 — P1 전수 회귀 테스트 (1~8)", () => {
  it("P1-1: 겹치는 전환의 이전 finally가 새 전환의 방향 클래스와 데이터 속성을 지우지 않는다", async () => {
    const mock = createMockTransitionDoc();
    const firstFinished = createDeferred<void>();
    const secondFinished = createDeferred<void>();
    let callCount = 0;

    const doc: ViewTransitionDocumentLike = {
      documentElement: mock.root,
      startViewTransition: (cb) => {
        callCount += 1;
        void cb();
        return {
          ready: Promise.resolve(),
          finished: callCount === 1 ? firstFinished.promise : secondFinished.promise,
        };
      },
    };

    const planA = resolveRouteTransitionPlan({
      fromPath: "/discover",
      toPath: "/titles/a",
      navigationDirection: "push",
    });
    const planB = resolveRouteTransitionPlan({
      fromPath: "/titles/a",
      toPath: "/discover",
      navigationDirection: "pop",
    });

    const execA = executeDocumentViewTransition(planA, vi.fn(), { doc });
    const execB = executeDocumentViewTransition(planB, vi.fn(), { doc });

    expect(mock.classes.has("vt-direction-pop")).toBe(true);
    expect(mock.dataset.vtActive).toBe("true");

    // A가 먼저 종료되어도 B의 마커를 절대 지우지 않는다.
    firstFinished.resolve();
    const resultA = await execA;
    expect(resultA.superseded).toBe(true);
    expect(mock.classes.has("vt-direction-pop")).toBe(true);
    expect(mock.dataset.vtActive).toBe("true");

    // B가 종료되면 비로소 마커가 완전히 정리된다.
    secondFinished.resolve();
    const resultB = await execB;
    expect(resultB.superseded).toBe(false);
    expect(mock.classes.size).toBe(0);
    expect(mock.dataset.vtActive).toBeUndefined();
  });

  it("P1-2 & P2-9: navigateWithContextAwareTransition은 flushSync로 새 DOM을 캡처하고, 훅은 same-path·보조옵션 변경·superseded를 안전 처리한다", async () => {
    const mock = createMockTransitionDoc();
    let capturedDuringTransition = "";
    let committedRoute = "/discover";
    const doc: ViewTransitionDocumentLike = {
      documentElement: mock.root,
      startViewTransition: (cb) => {
        void cb();
        capturedDuringTransition = committedRoute;
        return { ready: Promise.resolve(), finished: Promise.resolve() };
      },
    };

    const navResult = await navigateWithContextAwareTransition({
      fromPath: "/discover",
      toPath: "/titles/nova-1",
      navigate: (next) => {
        committedRoute = next;
      },
      doc,
    });
    expect(navResult.executedWithApi).toBe(true);
    expect(capturedDuringTransition).toBe("/titles/nova-1");

    // 훅: same-path 및 보조 옵션 변경 시 유령 연타 카운트가 쌓이지 않고, 연속 전환 시 superseded: true를 전달한다.
    const settledEvents: { readonly toPath: string; readonly superseded: boolean }[] = [];
    const { rerender, result } = renderHook(
      ({
        pathname,
        enabled,
        estimatedNetworkMs,
        navigationDirection,
      }: {
        pathname: string;
        enabled: boolean;
        estimatedNetworkMs?: number;
        navigationDirection?: "push" | "pop";
      }) =>
        useContextAwareRouteEnterMotion({
          enabled,
          pathname,
          estimatedNetworkMs,
          navigationDirection,
          onTransitionSettled: (event) => {
            settledEvents.push({ toPath: event.plan.toPath, superseded: event.superseded });
          },
        }),
      {
        initialProps: {
          pathname: "/discover",
          enabled: true,
          estimatedNetworkMs: 120,
          navigationDirection: "push" as "push" | "pop",
        },
      },
    );

    // 보조 옵션만 4회 변경해도 same-path이므로 유령 전환/연타 카운트 없음
    rerender({ pathname: "/discover", enabled: true, estimatedNetworkMs: 200, navigationDirection: "pop" });
    rerender({ pathname: "/discover", enabled: false, estimatedNetworkMs: 220, navigationDirection: "push" });
    rerender({ pathname: "/discover", enabled: true, estimatedNetworkMs: 250, navigationDirection: "push" });
    expect(result.current).toBeNull();
    expect(settledEvents).toHaveLength(0);

    // 짧은 간격으로 /titles/one → /titles/two 이동 시 첫 전환은 superseded: true로 보고된다.
    rerender({ pathname: "/titles/one", enabled: true, estimatedNetworkMs: 120, navigationDirection: "push" });
    rerender({ pathname: "/titles/two", enabled: true, estimatedNetworkMs: 120, navigationDirection: "push" });

    await waitFor(() => {
      expect(settledEvents.length).toBeGreaterThanOrEqual(2);
    });
    expect(settledEvents[0]).toEqual({ toPath: "/titles/one", superseded: true });
    expect(settledEvents[1]).toEqual({ toPath: "/titles/two", superseded: false });
    expect(result.current?.reason).not.toBe("rapid-click-burst");
  });

  it("P1-3: 스텝퍼 전환 콜백 내부에서 flushSync로 새 DOM이 startViewTransition 도중 즉시 반영된다", () => {
    let sawTemplateStepDuringCallback = false;
    setDocumentStartViewTransition((cb) => {
      void cb();
      sawTemplateStepDuringCallback =
        screen.getByRole("tab", { name: /시작 방식/u }).getAttribute("aria-selected") === "true";
      return { ready: Promise.resolve(), finished: Promise.resolve() };
    });

    render(<MobileCreateStepperAndShellNav />);
    fireEvent.click(screen.getByTestId("mobile-stepper-next-cta"));
    expect(sawTemplateStepDuringCallback).toBe(true);
  });

  it("P1-4: titleCoverTransitionName이 한글·특수문자·장문 ID 충돌을 차단하고 /titles/x/episodes/3 오매칭을 막는다", () => {
    const names = [
      titleCoverTransitionName("A_b"),
      titleCoverTransitionName("a.b"),
      titleCoverTransitionName("a-b"),
      titleCoverTransitionName("a_b"),
      titleCoverTransitionName("별빛"),
      titleCoverTransitionName("달빛"),
      titleCoverTransitionName(`${"x".repeat(52)}-1`),
      titleCoverTransitionName(`${"x".repeat(52)}-2`),
    ];
    expect(new Set(names).size).toBe(names.length);
    for (const name of names) {
      expect(name).toMatch(/^ts-title-cover-[a-z0-9-]+$/u);
    }
    // 퍼센트 인코딩과 원문 한글이 동일한 이름을 생성해 카드/상세가 일치한다.
    expect(titleCoverTransitionName(encodeURIComponent("별빛"))).toBe(
      titleCoverTransitionName("별빛"),
    );

    const episodePlan = resolveRouteTransitionPlan({
      fromPath: "/discover",
      toPath: "/titles/starlight/episodes/3",
    });
    expect(episodePlan.sharedElementName).toBeNull();
    expect(episodePlan.mode).toBe("crossfade");
  });

  it("P1-5: Tablist 화살표 키가 포커스를 새 탭으로 옮겨 1→2→3 연속 이동이 멈추지 않는다", () => {
    render(<MobileCreateStepperAndShellNav />);
    const tab1 = screen.getByRole("tab", { name: /판형 선택/u });
    const tab2 = screen.getByRole("tab", { name: /시작 방식/u });
    const tab3 = screen.getByRole("tab", { name: /바로 시작/u });

    tab1.focus();
    fireEvent.keyDown(tab1, { key: "ArrowRight" });
    expect(document.activeElement).toBe(tab2);
    expect(tab2.getAttribute("aria-selected")).toBe("true");

    fireEvent.keyDown(tab2, { key: "ArrowRight" });
    expect(document.activeElement).toBe(tab3);
    expect(tab3.getAttribute("aria-selected")).toBe("true");
  });

  it("P1-6: Radiogroup 로빙 tabIndex, 잘못된 초기 ID 폴백, 화살표 연속 포커스 이동을 보장한다", () => {
    render(
      <MobileCreateStepperAndShellNav
        initialFormatId={"unknown-format" as MobileFormatOptionId}
        initialStarterId={"unknown-starter" as MobileStarterOptionId}
      />,
    );
    const radios = screen.getAllByRole("radio");
    expect(radios[0]?.getAttribute("tabindex")).toBe("0");
    expect(radios[1]?.getAttribute("tabindex")).toBe("-1");
    expect(radios[2]?.getAttribute("tabindex")).toBe("-1");

    radios[0]?.focus();
    fireEvent.keyDown(radios[0]!, { key: "ArrowDown" });
    expect(document.activeElement).toBe(radios[1]);
    expect(radios[1]?.getAttribute("tabindex")).toBe("0");

    fireEvent.keyDown(radios[1]!, { key: "ArrowDown" });
    expect(document.activeElement).toBe(radios[2]);
    expect(radios[2]?.getAttribute("aria-checked")).toBe("true");
  });

  it("P1-7: initialStep prop 동기화, 진행 중 연타 차단, Next/Launch 별도 DOM 노드, Launch 중복 클릭 차단을 보장한다", async () => {
    const deferred = createDeferred<void>();
    setDocumentStartViewTransition((cb) => {
      void cb();
      return { ready: Promise.resolve(), finished: deferred.promise };
    });

    const onStepRouteChange = vi.fn();
    const onLaunch = vi.fn();
    const { rerender } = render(
      <MobileCreateStepperAndShellNav
        initialStep="format"
        onStepRouteChange={onStepRouteChange}
        onLaunch={onLaunch}
      />,
    );

    // 1단계 → 2단계 진행 중 연타해도 1회만 발사된다.
    const nextBtnStep1 = screen.getByTestId("mobile-stepper-next-cta");
    fireEvent.click(nextBtnStep1);
    fireEvent.click(screen.getByTestId("mobile-stepper-next-cta"));
    expect(onStepRouteChange).toHaveBeenCalledTimes(1);

    await act(async () => {
      deferred.resolve();
      await Promise.resolve();
    });

    // 2단계에서 3단계로 이동하면 Next 버튼과 Launch 버튼은 서로 다른 DOM 노드이며 전환 중 연타가 차단된다.
    const nextBtnStep2 = screen.getByTestId("mobile-stepper-next-cta");
    fireEvent.click(nextBtnStep2);
    const launchBtn = screen.getByTestId("mobile-stepper-launch-cta");
    expect(launchBtn).not.toBe(nextBtnStep2);

    // 전환 완료 전 즉시 클릭은 차단된다.
    fireEvent.click(launchBtn);
    expect(onLaunch).toHaveBeenCalledTimes(0);

    await act(async () => {
      await Promise.resolve();
    });

    // 전환 완료 후 Launch 버튼 중복 클릭은 1회만 실행된다.
    fireEvent.click(launchBtn);
    fireEvent.click(launchBtn);
    expect(onLaunch).toHaveBeenCalledTimes(1);

    // 브라우저 뒤로/앞으로 가기 등으로 initialStep prop이 변경되면 스텝이 동기화된다.
    rerender(
      <MobileCreateStepperAndShellNav
        initialStep="template"
        onStepRouteChange={onStepRouteChange}
        onLaunch={onLaunch}
      />,
    );
    expect(screen.getByRole("tab", { name: /시작 방식/u }).getAttribute("aria-selected")).toBe("true");

    rerender(
      <MobileCreateStepperAndShellNav
        initialStep="format"
        onStepRouteChange={onStepRouteChange}
        onLaunch={onLaunch}
      />,
    );
    expect(screen.getByRole("tab", { name: /판형 선택/u }).getAttribute("aria-selected")).toBe("true");
  });

  it("P1-8: 실제 prefers-reduced-motion 및 고대비 테마가 두 컴포넌트 모두에서 0ms 즉시 전환으로 강제된다", () => {
    window.matchMedia = vi.fn((query: string) => ({
      matches: query === "(prefers-reduced-motion: reduce)",
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })) as unknown as typeof window.matchMedia;

    expect(readReducedMotionPreference()).toBe(true);
    const onStepRouteChange = vi.fn();
    render(<MobileCreateStepperAndShellNav onStepRouteChange={onStepRouteChange} />);
    fireEvent.click(screen.getByTestId("mobile-stepper-next-cta"));
    expect(onStepRouteChange).toHaveBeenCalledWith(
      "/create/template",
      expect.objectContaining({ mode: "instant", durationMs: 0, reason: "reduced-motion" }),
    );

    cleanup();
    window.matchMedia = originalMatchMedia;
    document.documentElement.dataset.designTheme = "contrast";
    expect(isContrastThemeActive()).toBe(true);

    render(<SubRouterArchitecturePanel />);
    expect(screen.getByTestId("vt-resolved-mode").textContent).toBe("instant");
    expect(screen.getByTestId("vt-resolved-duration").textContent).toBe("0ms");
  });
});

describe("Fable 5.2 하드닝 — P2 전수 회귀 테스트 (10~16)", () => {
  it("P2-10: 작품 상세에서 탐색으로 복귀할 때 direction과 directionClass가 모두 pop으로 일치한다", () => {
    const plan = resolveRouteTransitionPlan({
      fromPath: "/titles/moonlight-09",
      toPath: "/discover",
    });
    expect(plan.direction).toBe("pop");
    expect(plan.directionClass).toBe("vt-direction-pop");
    expect(plan.mode).toBe("shared-morph");
  });

  it("P2-11: 대소문자·퍼센트 인코딩·상위 경로 탐색·외부 오리진/역슬래시 주입을 fail-closed로 정규화·분류한다", () => {
    expect(classifyAppShell("/Studio/Canvas")).toBe("studio-workspace");
    expect(classifyAppShell("/%73tudio/canvas")).toBe("studio-workspace");
    expect(classifyAppShell("/x/../studio/canvas")).toBe("studio-workspace");

    const bypassAttempt = resolveRouteTransitionPlan({
      fromPath: "/discover",
      toPath: "/x/../%53tudio/Canvas",
    });
    expect(bypassAttempt).toMatchObject({
      toShell: "studio-workspace",
      mode: "instant",
      durationMs: 0,
      useViewTransition: false,
    });

    for (const malicious of [
      "https://evil.com/discover",
      "http://evil.com/studio/canvas",
      "//evil.com/titles/1",
      "/\\evil.com/studio",
      "javascript:alert(1)",
    ]) {
      const normalized = normalizeTransitionPath(malicious);
      expect(normalized.rejectedExternal, malicious).toBe(true);
      expect(normalized.pathname, malicious).toBe("/");
      const plan = resolveRouteTransitionPlan({ fromPath: "/discover", toPath: malicious });
      expect(plan.mode, malicious).toBe("instant");
      expect(plan.durationMs, malicious).toBe(0);
    }
  });

  it("P2-12 & P2-13: 스크롤 저장소가 정렬 쿼리·locationKey 구분 및 null-proto 특수 키 방어를 보장한다", () => {
    expect(buildScrollRestorationKey("/discover?b=2&a=1")).toBe(
      buildScrollRestorationKey("/discover?a=1&b=2"),
    );

    const store = createRouteScrollRestorationStore({ maxEntries: 10 });
    const poisoned = JSON.parse(
      '{"__proto__":"bad","constructor":"bad","prototype":"bad","genre":"action"}',
    ) as Record<string, string>;

    store.save("/discover?b=2&a=1", { scrollY: 310, filters: poisoned, locationKey: "hist-1" });
    store.save("/discover?a=1&b=2", { scrollY: 920, filters: { genre: "romance" }, locationKey: "hist-2" });

    const first = store.restore("/discover?a=1&b=2", { locationKey: "hist-1" });
    const second = store.restore("/discover?b=2&a=1", { locationKey: "hist-2" });

    expect(first?.scrollY).toBe(310);
    expect(second?.scrollY).toBe(920);
    expect(Object.getPrototypeOf(first?.filters)).toBeNull();
    expect(Object.keys(first?.filters ?? {})).toEqual(["genre"]);
    expect("toString" in (first?.filters ?? {})).toBe(false);
  });

  it("P2-14: buildMobileCreateLaunchHref가 미검증 formatId·starterId 쿼리 주입을 차단한다", () => {
    const href = buildMobileCreateLaunchHref({
      formatId: "webtoon&evil=1" as MobileFormatOptionId,
      starterId: "blank&admin=true" as MobileStarterOptionId,
    });
    expect(href).toBe("/studio/canvas?format=webtoon-vertical&starter=blank-canvas");
  });

  it("P2-15: /devices의 실효 셸이 guide-compare-lab으로 일치하고 대소문자·퍼센트 인코딩 파라미터가 정규화된다", () => {
    const devicesMatch = matchSubRouterSplit("/DEVICES");
    expect(devicesMatch?.subRoute.id).toBe("companion-devices");
    expect(devicesMatch?.subRoute.shellId).toBe("guide-compare-lab");
    expect(devicesMatch?.effectiveShellId).toBe("guide-compare-lab");

    const orgMatch = matchSubRouterSplit("/ORG/Studio%20Seoul/VAULT");
    expect(orgMatch?.effectiveShellId).toBe("production-cp-hub");
    expect(orgMatch?.params.id).toBe("Studio Seoul");
  });

  it("P2-16: 고유 ID, 상시 마운트 hidden 패널·한글 live 영역, disabled 이전 버튼, activeShell 동기화, role=group을 보장한다", () => {
    const { container, rerender } = render(
      <>
        <MobileCreateStepperAndShellNav activeShell="discovery-editorial" />
        <MobileCreateStepperAndShellNav activeShell="studio-workspace" />
      </>,
    );

    const tabs = container.querySelectorAll<HTMLButtonElement>('[role="tab"]');
    const tabIds = [...tabs].map((el) => el.id);
    expect(new Set(tabIds).size).toBe(tabIds.length);
    for (const tab of tabs) {
      const controlsId = tab.getAttribute("aria-controls");
      expect(controlsId).toBeTruthy();
      expect(controlsId ? document.getElementById(controlsId) : null).toBeTruthy();
    }

    // 1단계에서 이전 버튼은 언마운트되지 않고 disabled 상태로 유지된다.
    const prevButtons = screen.getAllByTestId("mobile-stepper-prev-cta");
    expect(prevButtons[0]?.hasAttribute("disabled")).toBe(true);

    // 항상 마운트된 한글 live region
    const announcements = screen.getAllByTestId("stepper-live-announcement");
    expect(announcements[0]?.textContent).toBe("1단계: 판형 선택");

    // activeShell prop 동기화
    rerender(<MobileCreateStepperAndShellNav activeShell="production-cp-hub" />);
    expect(
      screen.getByRole("button", { name: /제작 · CP 허브/u }).getAttribute("aria-pressed"),
    ).toBe("true");

    // SubRouterArchitecturePanel의 aria-label div들에 role="group" 적용 확인
    cleanup();
    render(<SubRouterArchitecturePanel />);
    expect(screen.getByRole("group", { name: "대표 전환 시나리오" })).toBeTruthy();
    expect(screen.getByRole("group", { name: "안전 차단 가드 토글" })).toBeTruthy();
  });
});
