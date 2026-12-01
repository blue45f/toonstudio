// @vitest-environment jsdom
import fs from "node:fs";
import path from "node:path";

import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  APP_SHELL_IDS,
  BLOATED_PAGE_SPLIT_MANIFEST,
  classifyAppShell,
  createRapidClickBurstDetector,
  createRouteScrollRestorationStore,
  executeDocumentViewTransition,
  matchSubRouterSplit,
  MOBILE_FORMAT_OPTIONS,
  MOBILE_STARTER_OPTIONS,
  MobileCreateStepperAndShellNav,
  resolveRouteTransitionPlan,
  runViewTransitionsAndSubRouterSelfCheck,
  SCROLL_RESTORATION_MAX_ENTRIES_CAP,
  SubRouterArchitecturePanel,
  summarizeSubRouterArchitecture,
  titleCoverTransitionName,
  useContextAwareRouteEnterMotion,
  type ViewTransitionDocumentLike,
} from "./index";

afterEach(() => {
  cleanup();
});

describe("4대 독립 앱 셸 분류 및 View Transitions 정책 엔진", () => {
  it.each([
    ["/", "discovery-editorial"],
    ["/discover", "discovery-editorial"],
    ["/titles/starlight-01", "discovery-editorial"],
    ["/ranking", "discovery-editorial"],
    ["/showcase", "discovery-editorial"],
    ["/studio/canvas", "studio-workspace"],
    ["/studio/comic", "studio-workspace"],
    ["/studio/bg3d", "studio-workspace"],
    ["/studio/space", "studio-workspace"],
    ["/studio/companion/navigator", "studio-workspace"],
    ["/production/proj-1/episodes/ep-2/review", "production-cp-hub"],
    ["/org/atelier/overview", "production-cp-hub"],
    ["/org/atelier/vault", "production-cp-hub"],
    ["/about/workflow", "guide-compare-lab"],
    ["/features/3d", "guide-compare-lab"],
    ["/devices", "guide-compare-lab"],
    ["/ir/moat", "guide-compare-lab"],
    ["/labs/motion", "guide-compare-lab"],
  ] as const)("경로 %s를 %s 셸로 분류한다", (routePath, expectedShell) => {
    expect(APP_SHELL_IDS).toHaveLength(4);
    expect(classifyAppShell(routePath)).toBe(expectedShell);
  });

  it("발견 목록에서 작품 상세로 이동할 때 200~240ms 공유 요소 모프와 방향 클래스를 반환한다", () => {
    const forward = resolveRouteTransitionPlan({
      fromPath: "/discover?genre=fantasy",
      toPath: "/titles/Crimson_Ink_07",
      navigationDirection: "push",
    });
    expect(forward).toMatchObject({
      fromShell: "discovery-editorial",
      toShell: "discovery-editorial",
      mode: "shared-morph",
      durationMs: 220,
      useViewTransition: true,
      directionClass: "vt-direction-push",
      sharedElementName: titleCoverTransitionName("Crimson_Ink_07"),
    });

    const back = resolveRouteTransitionPlan({
      fromPath: "/titles/Crimson_Ink_07",
      toPath: "/discover",
      navigationDirection: "pop",
    });
    expect(back).toMatchObject({
      mode: "shared-morph",
      durationMs: 200,
      useViewTransition: true,
      directionClass: "vt-direction-pop",
      sharedElementName: titleCoverTransitionName("Crimson_Ink_07"),
    });
  });

  it("가이드·제작 허브·모바일 스텝퍼 전환에 200~240ms 범위의 컴포지터 전환을 적용한다", () => {
    const guide = resolveRouteTransitionPlan({
      fromPath: "/features/drawing",
      toPath: "/devices",
      navigationDirection: "push",
    });
    expect(guide.useViewTransition).toBe(true);
    expect(guide.durationMs).toBeGreaterThanOrEqual(200);
    expect(guide.durationMs).toBeLessThanOrEqual(240);
    expect(guide.mode).toBe("crossfade");

    const production = resolveRouteTransitionPlan({
      fromPath: "/org/atelier/overview",
      toPath: "/production/p-1/episodes/ep-3/review",
      navigationDirection: "push",
    });
    expect(production.useViewTransition).toBe(true);
    expect(production.durationMs).toBe(210);
    expect(production.mode).toBe("directional-slide");

    const stepperBack = resolveRouteTransitionPlan({
      fromPath: "/create/template",
      toPath: "/create/format",
      navigationDirection: "pop",
    });
    expect(stepperBack).toMatchObject({
      mode: "directional-slide",
      durationMs: 200,
      useViewTransition: true,
      directionClass: "vt-direction-pop",
    });
  });

  it("스튜디오 작업실 고빈도 전환은 항상 지연 0ms instant를 반환한다", () => {
    const canvasToBg3d = resolveRouteTransitionPlan({
      fromPath: "/studio/canvas",
      toPath: "/studio/bg3d",
    });
    expect(canvasToBg3d).toMatchObject({
      fromShell: "studio-workspace",
      toShell: "studio-workspace",
      mode: "instant",
      durationMs: 0,
      useViewTransition: false,
      directionClass: null,
    });

    const queryOnlySwitch = resolveRouteTransitionPlan({
      fromPath: "/studio/canvas?panel=layers",
      toPath: "/studio/canvas?panel=brushes",
    });
    expect(queryOnlySwitch).toMatchObject({
      mode: "instant",
      durationMs: 0,
      useViewTransition: false,
    });
  });

  it("동작 줄이기, 느린 네트워크(>1500ms/비유한값), 연속 클릭 폭주 시 fail-closed 0ms로 차단한다", () => {
    const reduced = resolveRouteTransitionPlan({
      fromPath: "/discover",
      toPath: "/titles/star-1",
      reducedMotion: true,
    });
    expect(reduced).toMatchObject({
      mode: "instant",
      durationMs: 0,
      useViewTransition: false,
      reason: "reduced-motion",
    });

    const slowNet = resolveRouteTransitionPlan({
      fromPath: "/discover",
      toPath: "/titles/star-1",
      estimatedNetworkMs: 1_501,
    });
    expect(slowNet).toMatchObject({
      mode: "skeleton-priority",
      durationMs: 0,
      useViewTransition: false,
      reason: "slow-network-skeleton-priority",
    });

    const nanNet = resolveRouteTransitionPlan({
      fromPath: "/discover",
      toPath: "/titles/star-1",
      estimatedNetworkMs: Number.NaN,
    });
    expect(nanNet).toMatchObject({
      mode: "skeleton-priority",
      durationMs: 0,
      useViewTransition: false,
    });

    const burst = resolveRouteTransitionPlan({
      fromPath: "/discover",
      toPath: "/titles/star-1",
      isRapidClickBurst: true,
    });
    expect(burst).toMatchObject({
      mode: "instant",
      durationMs: 0,
      useViewTransition: false,
      reason: "rapid-click-burst",
    });
  });

  it("연속 클릭 폭주 감지기가 창 내 3회 클릭을 감지하고 시간 경과 후 해제한다", () => {
    const detector = createRapidClickBurstDetector({ windowMs: 400, thresholdCount: 3 });
    expect(detector.recordNavigation(1_000)).toBe(false);
    expect(detector.recordNavigation(1_150)).toBe(false);
    expect(detector.recordNavigation(1_300)).toBe(true);
    expect(detector.recentCount(1_350)).toBe(3);
    expect(detector.recordNavigation(2_000)).toBe(false);
    detector.reset();
    expect(detector.recentCount(2_050)).toBe(0);
  });
});

describe("executeDocumentViewTransition 안전 실행 래퍼", () => {
  function createMockDocument() {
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

  it("미지원 브라우저에서는 startViewTransition 없이 DOM 업데이트를 1회 실행한다", async () => {
    const plan = resolveRouteTransitionPlan({
      fromPath: "/discover",
      toPath: "/titles/alpha",
    });
    const updateDom = vi.fn();
    const result = await executeDocumentViewTransition(plan, updateDom, {
      doc: { documentElement: null },
    });
    expect(updateDom).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({
      executedWithApi: false,
      status: "unsupported-fallback",
    });
  });

  it("지원 브라우저에서는 방향 클래스를 적용하고 완료 후 finally에서 완전히 정리한다", async () => {
    const mock = createMockDocument();
    let seenClassDuringCallback = false;
    const doc: ViewTransitionDocumentLike = {
      documentElement: mock.root,
      startViewTransition: (callback) => {
        seenClassDuringCallback = mock.classes.has("vt-direction-push");
        void callback();
        return {
          ready: Promise.resolve(),
          finished: Promise.resolve(),
          updateCallbackDone: Promise.resolve(),
        };
      },
    };
    const plan = resolveRouteTransitionPlan({
      fromPath: "/discover",
      toPath: "/titles/alpha",
      navigationDirection: "push",
    });
    const updateDom = vi.fn();
    const result = await executeDocumentViewTransition(plan, updateDom, { doc });

    expect(seenClassDuringCallback).toBe(true);
    expect(updateDom).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({
      executedWithApi: true,
      status: "view-transition-completed",
    });
    expect(mock.classes.size).toBe(0);
    expect(mock.dataset.vtActive).toBeUndefined();
  });

  it("ready/finished Promise가 AbortError로 거부돼도 미처리 거부 없이 클래스를 정리한다", async () => {
    const mock = createMockDocument();
    const abortError = new DOMException("Transition aborted", "AbortError");
    const doc: ViewTransitionDocumentLike = {
      documentElement: mock.root,
      startViewTransition: (callback) => {
        void callback();
        return {
          ready: Promise.reject(abortError),
          finished: Promise.reject(abortError),
        };
      },
    };
    const plan = resolveRouteTransitionPlan({
      fromPath: "/create/format",
      toPath: "/create/template",
      navigationDirection: "push",
    });
    const updateDom = vi.fn();
    const result = await executeDocumentViewTransition(plan, updateDom, { doc });

    expect(updateDom).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({
      executedWithApi: true,
      status: "view-transition-aborted",
    });
    expect(mock.classes.size).toBe(0);
    expect(mock.dataset.vtActive).toBeUndefined();
  });

  it("instant 정책에서는 startViewTransition을 호출하지 않고 즉시 DOM 업데이트만 수행한다", async () => {
    const startViewTransition = vi.fn();
    const plan = resolveRouteTransitionPlan({
      fromPath: "/studio/canvas",
      toPath: "/studio/comic",
    });
    const updateDom = vi.fn();
    const result = await executeDocumentViewTransition(plan, updateDom, {
      doc: { startViewTransition },
    });
    expect(startViewTransition).not.toHaveBeenCalled();
    expect(updateDom).toHaveBeenCalledTimes(1);
    expect(result.status).toBe("instant-bypass");
  });

  it("RouteEnterMotion 어댑터 훅이 첫 마운트는 건너뛰고 경로 이동 시 전환 계획을 산출한다", async () => {
    const onSettled = vi.fn();
    const { result, rerender } = renderHook(
      ({ pathname }: { pathname: string }) =>
        useContextAwareRouteEnterMotion({
          enabled: true,
          pathname,
          onTransitionSettled: onSettled,
        }),
      { initialProps: { pathname: "/discover" } },
    );

    expect(result.current).toBeNull();
    rerender({ pathname: "/titles/midnight-02" });
    await waitFor(() => {
      expect(result.current?.mode).toBe("shared-morph");
      expect(onSettled).toHaveBeenCalledTimes(1);
    });
  });
});

describe("4대 셸 서브라우터 분해 레지스트리 및 유계 LRU 스크롤 복원 저장소", () => {
  it("실측 장문 페이지 6개 군과 모든 핵심 서브라우트를 등록하고 동적 경로를 매칭한다", () => {
    expect(BLOATED_PAGE_SPLIT_MANIFEST).toHaveLength(6);
    const companion = BLOATED_PAGE_SPLIT_MANIFEST.find((spec) => spec.id === "studio-tools-companion");
    expect(companion?.measuredTotalLines).toBe(1_849);

    const summary = summarizeSubRouterArchitecture();
    expect(summary.totalDecomposedGroups).toBe(6);
    expect(summary.totalSubRoutes).toBeGreaterThanOrEqual(30);
    expect(summary.averageTargetScrollReductionPercent).toBeGreaterThanOrEqual(75);

    expect(matchSubRouterSplit("/studio/companion/review")?.subRoute.id).toBe("companion-review");
    expect(matchSubRouterSplit("/create/template")?.subRoute.id).toBe("create-template");
    expect(matchSubRouterSplit("/org/studio-kr/worldview")?.params).toEqual({ id: "studio-kr" });
    expect(matchSubRouterSplit("/production/p-9/episodes/ep-14/review")?.params).toEqual({
      id: "p-9",
      ep: "ep-14",
    });
    expect(matchSubRouterSplit("/features/devices")?.subRoute.id).toBe("features-devices");
    expect(matchSubRouterSplit("/ir/financials")?.subRoute.id).toBe("ir-financials");
    expect(matchSubRouterSplit("/studio/brush-lab/library/gpen-02")?.params).toEqual({
      brushId: "gpen-02",
    });
  });

  it("유계 LRU 저장소가 maxEntries<=100 상한, 음수·NaN 보정, 필터 격리, LRU 퇴거를 보장한다", () => {
    const capped = createRouteScrollRestorationStore({ maxEntries: 500 });
    expect(capped.maxEntries).toBe(SCROLL_RESTORATION_MAX_ENTRIES_CAP);

    const store = createRouteScrollRestorationStore({ maxEntries: 3 });
    const filters: Record<string, string> = { tab: "library", sort: "recent" };
    store.save("/studio/music/library", { scrollY: 420.6, filters });
    filters.tab = "mutated";

    store.save("/org/a/vault", { scrollY: -120 });
    store.save("/features/3d", { scrollY: Number.NaN });

    // /studio/music/library를 복원해 가장 최근 사용으로 승격한다.
    const restoredMusic = store.restore("/studio/music/library");
    expect(restoredMusic).toMatchObject({
      scrollY: 421,
      filters: { tab: "library", sort: "recent" },
    });

    // 새 항목 저장 시 가장 오래된 /org/a/vault가 퇴거된다.
    store.save("/ir/moat", { scrollY: 880 });
    expect(store.size()).toBe(3);
    expect(store.peek("/org/a/vault")).toBeNull();
    expect(store.peek("/features/3d")?.scrollY).toBe(0);
    expect(store.peek("/studio/music/library")?.scrollY).toBe(421);
  });
});

describe("모바일 3단계 스텝퍼 & 서브라우터 아키텍처 패널 UI", () => {
  it("3단계 스텝퍼가 판형 3종→시작 방식 3종→바로 시작을 키보드·터치로 완주하고 엄지 구역 CTA를 고정한다", () => {
    expect(MOBILE_FORMAT_OPTIONS).toHaveLength(3);
    expect(MOBILE_STARTER_OPTIONS).toHaveLength(3);

    const onStepRouteChange = vi.fn();
    const onLaunch = vi.fn();

    render(
      <MobileCreateStepperAndShellNav
        onStepRouteChange={onStepRouteChange}
        onLaunch={onLaunch}
      />,
    );

    expect(screen.getByTestId("mobile-thumb-zone-bar")).toBeTruthy();
    expect(screen.getAllByRole("radio")).toHaveLength(3);

    // 1단계에서 인스타 4:5 컷툰 선택 후 다음 단계 이동
    fireEvent.click(screen.getByRole("radio", { name: /인스타 4:5 컷툰/u }));
    fireEvent.click(screen.getByTestId("mobile-stepper-next-cta"));

    expect(onStepRouteChange).toHaveBeenCalledWith(
      "/create/template",
      expect.objectContaining({ mode: "directional-slide", durationMs: 200 }),
    );
    expect(screen.getAllByRole("radio")).toHaveLength(3);

    // 키보드 ArrowDown으로 시작 방식을 3D 배경 세트로 전환
    const blankRadio = screen.getByRole("radio", { name: /빈 원고/u });
    fireEvent.keyDown(blankRadio, { key: "ArrowDown" });
    expect(screen.getByRole("radio", { name: /3D 배경 세트 시작/u }).getAttribute("aria-checked")).toBe(
      "true",
    );

    // 3단계 진입 후 제목 입력 및 엄지 구역 CTA 클릭
    fireEvent.click(screen.getByTestId("mobile-stepper-next-cta"));
    const titleInput = screen.getByLabelText("임시 작업 제목 (선택)");
    fireEvent.change(titleInput, { target: { value: "야간 골목 1화" } });
    fireEvent.click(screen.getByTestId("mobile-stepper-launch-cta"));

    expect(onLaunch).toHaveBeenCalledWith(
      expect.objectContaining({
        formatId: "insta-cuttoon",
        starterId: "bg3d-starter",
        title: "야간 골목 1화",
        launchTransitionPlan: expect.objectContaining({ mode: "instant", durationMs: 0 }),
      }),
    );
    expect(screen.getByTestId("mobile-stepper-launched-status").textContent).toContain("/studio/bg3d");

    // 탭 키보드 ArrowLeft로 2단계 복귀(pop) 확인
    const launchTab = screen.getByRole("tab", { name: /바로 시작/u });
    fireEvent.keyDown(launchTab, { key: "ArrowLeft" });
    expect(onStepRouteChange).toHaveBeenLastCalledWith(
      "/create/template",
      expect.objectContaining({ directionClass: "vt-direction-pop", durationMs: 200 }),
    );
  });

  it("서브라우터 아키텍처 패널이 4대 셸 전환 시간(220ms vs 0ms)과 안전 가드 및 6개 분해 지도를 반영한다", async () => {
    render(<SubRouterArchitecturePanel />);

    expect(screen.getByTestId("vt-resolved-mode").textContent).toBe("shared-morph");
    expect(screen.getByTestId("vt-resolved-duration").textContent).toBe("220ms");
    expect(screen.getByTestId("vt-shared-morph-tag").textContent).toBe(
      titleCoverTransitionName("starlight-01"),
    );

    // 동작 줄이기 토글 시 즉시 0ms로 전환
    fireEvent.click(screen.getByTestId("vt-toggle-reduced-motion"));
    expect(screen.getByTestId("vt-resolved-mode").textContent).toBe("instant");
    expect(screen.getByTestId("vt-resolved-duration").textContent).toBe("0ms");
    fireEvent.click(screen.getByTestId("vt-toggle-reduced-motion"));

    // 스튜디오 프리셋 선택 시 0ms 즉시 전환
    fireEvent.click(screen.getByRole("button", { name: /캔버스 ↔ 3D 배경/u }));
    expect(screen.getByTestId("vt-resolved-duration").textContent).toBe("0ms");

    // 전환 실행 검증 버튼 동작 확인
    await act(async () => {
      fireEvent.click(screen.getByTestId("vt-run-simulation-btn"));
    });
    expect(screen.getByTestId("vt-execution-status").textContent).toContain("instant-bypass");

    // 6개 장문 페이지 분해 카드 표시 및 셸 필터 검증
    for (const spec of BLOATED_PAGE_SPLIT_MANIFEST) {
      expect(screen.getByTestId(`subrouter-spec-${spec.id}`)).toBeTruthy();
    }
    fireEvent.click(screen.getByRole("button", { name: /제작 · CP 허브 \(1\)/u }));
    expect(screen.getByTestId("subrouter-spec-organization-and-production-hub")).toBeTruthy();
    expect(screen.queryByTestId("subrouter-spec-studio-tools-companion")).toBeNull();
  });

  it("runViewTransitionsAndSubRouterSelfCheck와 정적 위생 규칙(색상·트랜지션·저장소·줄 수)을 100% 통과한다", () => {
    const report = runViewTransitionsAndSubRouterSelfCheck();
    expect(report.ok).toBe(true);
    expect(report.summary.passed).toBe(report.summary.total);

    const directory = path.resolve(
      process.cwd(),
      "apps/web/src/domains/creator/studio-view-transitions-and-subrouter",
    );
    const files = fs
      .readdirSync(directory)
      .filter((name) => name.endsWith(".ts") || name.endsWith(".tsx"));
    expect(files.length).toBeGreaterThanOrEqual(6);

    const hexColorRegex = /#[0-9a-fA-F]{3,8}\b/u;
    const rgbHslRegex = /\b(?:rgba?|hsla?)\(/u;
    const forbiddenStorage = [
      ["local", "Storage"].join(""),
      ["session", "Storage"].join(""),
    ];
    const forbiddenIcon = ["Spark", "les"].join("");
    const forbiddenTransition = ["transition", "-all"].join("");

    for (const fileName of files) {
      const fullPath = path.join(directory, fileName);
      const source = fs.readFileSync(fullPath, "utf8");
      const lineCount = source.split("\n").length;
      const isTestFile = fileName.endsWith(".test.ts") || fileName.endsWith(".test.tsx");
      expect(lineCount, `${fileName} line count`).toBeLessThanOrEqual(isTestFile ? 650 : 680);

      if (isTestFile) continue;
      expect(hexColorRegex.test(source), `${fileName} raw hex`).toBe(false);
      expect(rgbHslRegex.test(source), `${fileName} raw rgb/hsl`).toBe(false);
      expect(source.includes(forbiddenTransition), `${fileName} transition-all`).toBe(false);
      expect(source.includes(forbiddenIcon), `${fileName} decorative icon`).toBe(false);
      for (const token of forbiddenStorage) {
        expect(source.includes(token), `${fileName} ${token}`).toBe(false);
      }
    }
  });
});
