/**
 * 맥락 분리형 View Transitions API 엔진, 4대 셸 서브라우터 분해 지도,
 * 모바일 3단계 작품 시작 스텝퍼 및 자가 점검 배럴.
 */

import {
  BLOATED_PAGE_SPLIT_MANIFEST,
  calculateMobileScrollReductionPercent,
  createRouteScrollRestorationStore,
  matchSubRouterSplit,
  SCROLL_RESTORATION_MAX_ENTRIES_CAP,
} from "./subrouter-split-manifest";
import {
  APP_SHELL_IDS,
  classifyAppShell,
  resolveRouteTransitionPlan,
  titleCoverTransitionName,
  VIEW_TRANSITION_DURATION_MAX_MS,
  VIEW_TRANSITION_DURATION_MIN_MS,
} from "./view-transition-policy";

export {
  APP_SHELL_DEFINITIONS,
  APP_SHELL_IDS,
  classifyAppShell,
  createRapidClickBurstDetector,
  executeDocumentViewTransition,
  isContrastThemeActive,
  normalizeTransitionPath,
  readReducedMotionPreference,
  resolveEffectiveReducedMotion,
  resolveRouteTransitionPlan,
  SLOW_NETWORK_THRESHOLD_MS,
  titleCoverTransitionName,
  VIEW_TRANSITION_DURATION_MAX_MS,
  VIEW_TRANSITION_DURATION_MIN_MS,
  type AppShellDefinition,
  type AppShellId,
  type ExecuteViewTransitionOptions,
  type NavigationDirection,
  type NormalizedRoutePath,
  type RapidClickBurstDetector,
  type RouteTransitionInput,
  type RouteTransitionMode,
  type RouteTransitionPlan,
  type RouteTransitionReason,
  type ViewTransitionDirectionClass,
  type ViewTransitionDocumentLike,
  type ViewTransitionExecutionResult,
  type ViewTransitionExecutionStatus,
  type ViewTransitionHandleLike,
} from "./view-transition-policy";

export {
  BLOATED_PAGE_SPLIT_MANIFEST,
  buildScrollRestorationKey,
  calculateMobileScrollReductionPercent,
  createRouteScrollRestorationStore,
  listSubRouterSplitsByShell,
  matchSubRouterSplit,
  SCROLL_RESTORATION_MAX_ENTRIES_CAP,
  summarizeSubRouterArchitecture,
  type BloatedPageSplitSpec,
  type RouteRestorationLookupOptions,
  type RouteRestorationSaveInput,
  type RouteRestorationSnapshot,
  type RouteScrollRestorationStore,
  type SubRouteEntry,
  type SubRoutePreloadPriority,
  type SubRouterArchitectureSummary,
  type SubRouterMatch,
  type SubRouteTarget,
} from "./subrouter-split-manifest";

export {
  navigateWithContextAwareTransition,
  useContextAwareRouteEnterMotion,
  useEnvironmentMotionGuards,
  type EnvironmentMotionGuards,
  type NavigateWithContextAwareTransitionOptions,
  type RouteEnterMotionAdapterOptions,
  type RouteEnterMotionSettledEvent,
} from "./route-enter-motion-adapter";

export {
  buildMobileCreateLaunchHref,
  CREATE_STEPPER_STEPS,
  DEFAULT_MOBILE_FORMAT_OPTION,
  DEFAULT_MOBILE_STARTER_OPTION,
  findMobileFormatOption,
  findMobileStarterOption,
  MOBILE_FORMAT_OPTIONS,
  MOBILE_STARTER_OPTIONS,
  SIMULATOR_ROUTE_OPTIONS,
  VIEW_TRANSITION_SIMULATION_PRESETS,
  type CreateStepperStepId,
  type CreateStepperStepMeta,
  type MobileFormatOption,
  type MobileFormatOptionId,
  type MobileStarterOption,
  type MobileStarterOptionId,
  type TransitionSimulationPreset,
} from "./stepper-and-explorer-data";

export {
  MobileCreateStepperAndShellNav,
  type MobileCreateLaunchPayload,
  type MobileCreateStepperAndShellNavProps,
} from "./MobileCreateStepperAndShellNav";

export {
  SubRouterArchitecturePanel,
  type SubRouterArchitecturePanelProps,
} from "./SubRouterArchitecturePanel";

export interface ViewTransitionsSelfCheckItem {
  readonly id: string;
  readonly passed: boolean;
  readonly detail: string;
}

export interface ViewTransitionsSelfCheckReport {
  readonly ok: boolean;
  readonly checks: readonly ViewTransitionsSelfCheckItem[];
  readonly summary: {
    readonly passed: number;
    readonly total: number;
  };
}

/**
 * Track-18 핵심 불변식(4대 셸 분류, 전환 시간 경계, 단사 공유 요소 이름, fail-closed 가드,
 * 6개 장문 페이지 분해, 유계 LRU 스크롤 저장소)을 결정론적으로 자가 검증한다.
 */
export function runViewTransitionsAndSubRouterSelfCheck(): ViewTransitionsSelfCheckReport {
  const checks: ViewTransitionsSelfCheckItem[] = [];

  // 1. 4대 셸 분류 및 대소문자/인코딩/경로탐색 우회 차단 검증
  const shellClassificationOk =
    APP_SHELL_IDS.length === 4
    && classifyAppShell("/discover") === "discovery-editorial"
    && classifyAppShell("/studio/canvas") === "studio-workspace"
    && classifyAppShell("/Studio/Canvas") === "studio-workspace"
    && classifyAppShell("/%73tudio/canvas") === "studio-workspace"
    && classifyAppShell("/x/../studio/canvas") === "studio-workspace"
    && classifyAppShell("/production/p1/episodes/e1/review") === "production-cp-hub"
    && classifyAppShell("/devices") === "guide-compare-lab";
  checks.push({
    id: "four-shell-classification",
    passed: shellClassificationOk,
    detail: "4개 독립 앱 셸 분류 및 우회 경로 정규화 검증",
  });

  // 2. 발견 → 작품 상세 공유 모프 전환(200~240ms) 및 단사 이름 검증
  const morphPlan = resolveRouteTransitionPlan({
    fromPath: "/discover",
    toPath: "/titles/neon-ink-01",
    navigationDirection: "push",
  });
  const morphOk =
    morphPlan.useViewTransition
    && morphPlan.mode === "shared-morph"
    && morphPlan.durationMs >= VIEW_TRANSITION_DURATION_MIN_MS
    && morphPlan.durationMs <= VIEW_TRANSITION_DURATION_MAX_MS
    && morphPlan.sharedElementName === titleCoverTransitionName("neon-ink-01")
    && titleCoverTransitionName("A_b") !== titleCoverTransitionName("a.b")
    && titleCoverTransitionName("별빛") !== titleCoverTransitionName("달빛")
    && morphPlan.directionClass === "vt-direction-push";
  checks.push({
    id: "discovery-shared-morph",
    passed: morphOk,
    detail: `모프 전환 ${morphPlan.durationMs}ms · 단사 공유 이름 검증`,
  });

  // 3. 스튜디오 작업실 고빈도 전환 0ms 즉시 검증
  const studioPlan = resolveRouteTransitionPlan({
    fromPath: "/studio/canvas",
    toPath: "/studio/bg3d",
  });
  checks.push({
    id: "studio-workspace-zero-delay",
    passed: studioPlan.mode === "instant" && studioPlan.durationMs === 0 && !studioPlan.useViewTransition,
    detail: `작업실 전환 ${studioPlan.mode} · ${studioPlan.durationMs}ms`,
  });

  // 4. fail-closed 안전 가드 검증 (동작 줄이기 · 저속망 · 연타 · 외부 오리진)
  const reducedPlan = resolveRouteTransitionPlan({
    fromPath: "/discover",
    toPath: "/titles/starlight-01",
    reducedMotion: true,
  });
  const slowNetPlan = resolveRouteTransitionPlan({
    fromPath: "/discover",
    toPath: "/titles/starlight-01",
    estimatedNetworkMs: 2_100,
  });
  const burstPlan = resolveRouteTransitionPlan({
    fromPath: "/discover",
    toPath: "/titles/starlight-01",
    isRapidClickBurst: true,
  });
  const externalPlan = resolveRouteTransitionPlan({
    fromPath: "/discover",
    toPath: "https://evil.example/titles/1",
  });
  const failClosedOk =
    reducedPlan.durationMs === 0
    && !reducedPlan.useViewTransition
    && slowNetPlan.mode === "skeleton-priority"
    && slowNetPlan.durationMs === 0
    && !slowNetPlan.useViewTransition
    && burstPlan.mode === "instant"
    && burstPlan.durationMs === 0
    && !burstPlan.useViewTransition
    && externalPlan.mode === "instant"
    && externalPlan.durationMs === 0
    && !externalPlan.useViewTransition;
  checks.push({
    id: "fail-closed-safety-guards",
    passed: failClosedOk,
    detail: "동작 줄이기·느린 네트워크·연타·외부 오리진 fail-closed 검증",
  });

  // 5. 6개 장문 페이지 분해 매니페스트 및 실효 셸 일치 검증
  const devicesMatch = matchSubRouterSplit("/devices");
  const manifestOk =
    BLOATED_PAGE_SPLIT_MANIFEST.length === 6
    && BLOATED_PAGE_SPLIT_MANIFEST.every(
      (spec) => spec.subRoutes.length >= 3 && calculateMobileScrollReductionPercent(spec) >= 70,
    )
    && devicesMatch?.effectiveShellId === "guide-compare-lab"
    && matchSubRouterSplit("/org/studio-1/vault")?.subRoute.id === "org-vault"
    && matchSubRouterSplit("/production/p1/episodes/ep7/review")?.subRoute.id
      === "production-episode-review";
  checks.push({
    id: "six-bloated-pages-manifest",
    passed: manifestOk,
    detail: `${BLOATED_PAGE_SPLIT_MANIFEST.length}개 장문 페이지 분해 및 실효 셸 매칭`,
  });

  // 6. 유계 LRU 스크롤·필터 복원 캐시 검증
  const store = createRouteScrollRestorationStore({ maxEntries: 999 });
  store.save("/discover?b=2&a=1", { scrollY: -45, filters: { genre: "fantasy" } });
  const restored = store.restore("/discover?a=1&b=2");
  const lruOk =
    store.maxEntries === SCROLL_RESTORATION_MAX_ENTRIES_CAP
    && restored !== null
    && restored.scrollY === 0
    && restored.filters.genre === "fantasy";
  checks.push({
    id: "bounded-lru-scroll-store",
    passed: lruOk,
    detail: `유계 상한 ${store.maxEntries}건·정렬 쿼리·음수 좌표 0 보정 검증`,
  });

  const passed = checks.filter((item) => item.passed).length;
  return {
    ok: passed === checks.length,
    checks,
    summary: {
      passed,
      total: checks.length,
    },
  };
}
