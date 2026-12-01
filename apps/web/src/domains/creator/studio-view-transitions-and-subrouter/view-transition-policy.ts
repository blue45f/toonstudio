/**
 * 맥락 분리형 View Transitions API 정책 엔진 및 안전 실행 래퍼.
 *
 * ToonStudio 전체 경로를 4개 독립 앱 셸로 분류하고,
 * 발견·에디토리얼·가이드·모바일 스택 전환에는 200~240ms 컴포지터 전환을,
 * 고빈도 스튜디오 작업실(캔버스·만화·3D 배경·공간) 전환과 접근성·저속망·연타 상황에는
 * 지연 0ms 즉시 전환(또는 스켈레톤 우선 전환)을 fail-closed로 결정한다.
 */

export const APP_SHELL_IDS = [
  "discovery-editorial",
  "studio-workspace",
  "production-cp-hub",
  "guide-compare-lab",
] as const;

export type AppShellId = (typeof APP_SHELL_IDS)[number];

export type NavigationDirection = "push" | "pop" | "replace";

export type RouteTransitionMode =
  | "shared-morph"
  | "directional-slide"
  | "crossfade"
  | "instant"
  | "skeleton-priority";

export type RouteTransitionReason =
  | "reduced-motion"
  | "rapid-click-burst"
  | "slow-network-skeleton-priority"
  | "same-route-no-transition"
  | "studio-workspace-instant"
  | "discovery-shared-element-morph"
  | "mobile-stepper-push-pop"
  | "editorial-crossfade"
  | "production-hub-slide"
  | "guide-compare-crossfade";

export type ViewTransitionDirectionClass =
  | "vt-direction-push"
  | "vt-direction-pop"
  | "vt-direction-replace"
  | null;

export interface AppShellDefinition {
  readonly id: AppShellId;
  readonly label: string;
  readonly summary: string;
  readonly canonicalExamples: readonly string[];
  readonly defaultDurationMs: number;
  readonly allowViewTransition: boolean;
  readonly maxTargetMobileScreens: number;
}

export const APP_SHELL_DEFINITIONS: Readonly<Record<AppShellId, AppShellDefinition>> = {
  "discovery-editorial": {
    id: "discovery-editorial",
    label: "발견 · 에디토리얼",
    summary: "홈, 탐색, 작품 상세, 랭킹, 쇼케이스, 작품 시작 스텝퍼를 담는 탐색 셸",
    canonicalExamples: ["/", "/discover", "/titles/starlight-01", "/ranking", "/showcase"],
    defaultDurationMs: 220,
    allowViewTransition: true,
    maxTargetMobileScreens: 2.0,
  },
  "studio-workspace": {
    id: "studio-workspace",
    label: "스튜디오 작업실",
    summary: "2D 캔버스, 만화 편집, 3D 배경, 가상 공간 등 고빈도 창작 입력 셸",
    canonicalExamples: ["/studio/canvas", "/studio/comic", "/studio/bg3d", "/studio/space"],
    defaultDurationMs: 0,
    allowViewTransition: false,
    maxTargetMobileScreens: 1.0,
  },
  "production-cp-hub": {
    id: "production-cp-hub",
    label: "제작 · CP 허브",
    summary: "조직, 세계관 저장소, 회차 검수, 제작 파이프라인을 담당하는 협업 셸",
    canonicalExamples: ["/production/proj-1/episodes/ep-1/review", "/org/atelier/overview"],
    defaultDurationMs: 210,
    allowViewTransition: true,
    maxTargetMobileScreens: 1.8,
  },
  "guide-compare-lab": {
    id: "guide-compare-lab",
    label: "가이드 · 비교 · 랩",
    summary: "기능 안내, 기기 호환, 소개, IR 브리프, 기술 비교 실험 셸",
    canonicalExamples: ["/about/workflow", "/features/drawing", "/devices", "/ir/product", "/labs/motion"],
    defaultDurationMs: 220,
    allowViewTransition: true,
    maxTargetMobileScreens: 1.6,
  },
};

export const SLOW_NETWORK_THRESHOLD_MS = 1_500;
export const VIEW_TRANSITION_DURATION_MIN_MS = 200;
export const VIEW_TRANSITION_DURATION_MAX_MS = 240;

const DIRECTION_CLASSES: readonly Exclude<ViewTransitionDirectionClass, null>[] = [
  "vt-direction-push",
  "vt-direction-pop",
  "vt-direction-replace",
];

export interface RouteTransitionInput {
  readonly fromPath: string;
  readonly toPath: string;
  readonly reducedMotion?: boolean;
  readonly estimatedNetworkMs?: number;
  readonly isRapidClickBurst?: boolean;
  readonly navigationDirection?: NavigationDirection;
}

export interface RouteTransitionPlan {
  readonly fromPath: string;
  readonly toPath: string;
  readonly fromShell: AppShellId;
  readonly toShell: AppShellId;
  readonly crossShell: boolean;
  readonly mode: RouteTransitionMode;
  readonly durationMs: number;
  readonly useViewTransition: boolean;
  readonly direction: NavigationDirection;
  readonly directionClass: ViewTransitionDirectionClass;
  readonly sharedElementName: string | null;
  readonly reason: RouteTransitionReason;
  readonly reasonLabel: string;
}

export interface NormalizedRoutePath {
  readonly full: string;
  readonly pathname: string;
  readonly search: string;
}

const PRODUCTION_PREFIXES = [
  "/production", "/org", "/team",
  "/studio/production", "/studio/toolchain", "/studio/jobs", "/studio/mcp",
] as const;

const STUDIO_WORKSPACE_PREFIXES = [
  "/studio/canvas", "/studio/comic", "/studio/bg3d", "/studio/space",
  "/studio/work", "/studio/remix", "/studio/compose", "/studio/draft", "/studio/p",
  "/studio/companion", "/studio/poser", "/studio/brushes", "/studio/brush-lab",
  "/studio/3d", "/studio/lift3d", "/studio/music", "/studio/storyworld",
  "/studio/templates", "/studio/new", "/studio/assets", "/studio/generate",
  "/studio/anchor-lab", "/studio/immersive", "/studio/motion-webtoon",
  "/studio/pdf-workbench", "/studio",
] as const;

const GUIDE_COMPARE_PREFIXES = [
  "/about", "/features", "/devices", "/ir", "/labs",
  "/compare", "/guide", "/learn", "/tech", "/product-tour",
  "/business-plan", "/pricing", "/sitemap", "/references",
  "/research", "/developers", "/help",
] as const;

const DISCOVERY_EDITORIAL_PREFIXES = [
  "/discover", "/titles", "/title", "/ranking", "/showcase", "/create",
  "/explore", "/search", "/recommend", "/hub", "/library",
  "/authors", "/author", "/news", "/tags", "/cuts",
  "/community", "/calendar", "/lists",
] as const;

function matchesPrefix(pathname: string, prefix: string): boolean {
  if (prefix === "/") return pathname === "/";
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

/**
 * 경로 문자열에서 해시를 제거하고 중복 슬래시·후행 슬래시를 정규화한다.
 */
export function normalizeTransitionPath(rawPath: string): NormalizedRoutePath {
  const trimmed = rawPath.trim();
  const withoutHash = trimmed.split("#", 1)[0] ?? "";
  const queryIndex = withoutHash.indexOf("?");
  const rawPathname = queryIndex >= 0 ? withoutHash.slice(0, queryIndex) : withoutHash;
  const search = queryIndex >= 0 ? withoutHash.slice(queryIndex) : "";

  const collapsed = rawPathname.replace(/\/{2,}/gu, "/");
  const prefixed = collapsed.startsWith("/") ? collapsed : `/${collapsed}`;
  const pathname = prefixed.length > 1 && prefixed.endsWith("/") ? prefixed.slice(0, -1) : prefixed;
  return {
    full: `${pathname}${search}`,
    pathname: pathname || "/",
    search,
  };
}

/**
 * 주어진 ToonStudio 경로를 4개 독립 앱 셸 중 하나로 분류한다.
 */
export function classifyAppShell(rawPath: string): AppShellId {
  const { pathname } = normalizeTransitionPath(rawPath);
  if (pathname === "/") return "discovery-editorial";

  for (const prefix of PRODUCTION_PREFIXES) {
    if (matchesPrefix(pathname, prefix)) return "production-cp-hub";
  }
  for (const prefix of STUDIO_WORKSPACE_PREFIXES) {
    if (matchesPrefix(pathname, prefix)) return "studio-workspace";
  }
  for (const prefix of GUIDE_COMPARE_PREFIXES) {
    if (matchesPrefix(pathname, prefix)) return "guide-compare-lab";
  }
  for (const prefix of DISCOVERY_EDITORIAL_PREFIXES) {
    if (matchesPrefix(pathname, prefix)) return "discovery-editorial";
  }
  return "discovery-editorial";
}

function sanitizeViewTransitionToken(rawId: string): string {
  const cleaned = rawId
    .toLowerCase()
    .replace(/[^a-z0-9-]+/gu, "-")
    .replace(/^-+|-+$/gu, "")
    .slice(0, 48);
  return cleaned.length > 0 ? cleaned : "item";
}

function extractTitleDetailId(pathname: string): string | null {
  const match = pathname.match(/^\/titles?\/([^/]+)(?:\/|$)/u);
  if (!match?.[1]) return null;
  return sanitizeViewTransitionToken(match[1]);
}

function isDiscoveryCollectionPath(pathname: string): boolean {
  return (
    pathname === "/"
    || matchesPrefix(pathname, "/discover")
    || matchesPrefix(pathname, "/ranking")
    || matchesPrefix(pathname, "/showcase")
    || matchesPrefix(pathname, "/explore")
    || matchesPrefix(pathname, "/search")
  );
}

function isCreateStepperPath(pathname: string): boolean {
  return matchesPrefix(pathname, "/create");
}

function directionClassFor(direction: NavigationDirection): Exclude<ViewTransitionDirectionClass, null> {
  if (direction === "pop") return "vt-direction-pop";
  if (direction === "replace") return "vt-direction-replace";
  return "vt-direction-push";
}

/**
 * 출발·도착 경로, 동작 줄이기 설정, 네트워크 지연, 연타 상태를 종합해
 * View Transitions 실행 계획을 결정론적으로 산출한다.
 */
export function resolveRouteTransitionPlan(input: RouteTransitionInput): RouteTransitionPlan {
  const from = normalizeTransitionPath(input.fromPath);
  const to = normalizeTransitionPath(input.toPath);
  const fromShell = classifyAppShell(from.pathname);
  const toShell = classifyAppShell(to.pathname);
  const crossShell = fromShell !== toShell;
  const direction: NavigationDirection = input.navigationDirection ?? "push";

  const base = {
    fromPath: from.full,
    toPath: to.full,
    fromShell,
    toShell,
    crossShell,
    direction,
  } as const;

  if (input.reducedMotion === true) {
    return {
      ...base,
      mode: "instant",
      durationMs: 0,
      useViewTransition: false,
      directionClass: null,
      sharedElementName: null,
      reason: "reduced-motion",
      reasonLabel: "동작 줄이기 설정이 켜져 있어 0ms 즉시 전환합니다.",
    };
  }

  if (input.isRapidClickBurst === true) {
    return {
      ...base,
      mode: "instant",
      durationMs: 0,
      useViewTransition: false,
      directionClass: null,
      sharedElementName: null,
      reason: "rapid-click-burst",
      reasonLabel: "연속 클릭 입력이 감지되어 애니메이션 없이 즉시 전환합니다.",
    };
  }

  if (
    input.estimatedNetworkMs !== undefined
    && (!Number.isFinite(input.estimatedNetworkMs) || input.estimatedNetworkMs > SLOW_NETWORK_THRESHOLD_MS)
  ) {
    return {
      ...base,
      mode: "skeleton-priority",
      durationMs: 0,
      useViewTransition: false,
      directionClass: null,
      sharedElementName: null,
      reason: "slow-network-skeleton-priority",
      reasonLabel: "예상 네트워크 지연이 1,500ms를 넘어 스켈레톤 우선 즉시 전환을 적용합니다.",
    };
  }

  if (from.pathname === to.pathname) {
    return {
      ...base,
      mode: "instant",
      durationMs: 0,
      useViewTransition: false,
      directionClass: null,
      sharedElementName: null,
      reason: "same-route-no-transition",
      reasonLabel: "같은 경로 내부의 쿼리·필터 변경이라 전환을 생략합니다.",
    };
  }

  if (fromShell === "studio-workspace" || toShell === "studio-workspace") {
    return {
      ...base,
      mode: "instant",
      durationMs: 0,
      useViewTransition: false,
      directionClass: null,
      sharedElementName: null,
      reason: "studio-workspace-instant",
      reasonLabel: "고빈도 드로잉·3D 작업실 경로는 지연 0ms 즉시 전환으로 입력 반응성을 지킵니다.",
    };
  }

  // /discover <-> /titles/:id 공유 요소 모프 전환
  const toTitleId = extractTitleDetailId(to.pathname);
  const fromTitleId = extractTitleDetailId(from.pathname);
  if (toTitleId && isDiscoveryCollectionPath(from.pathname)) {
    return {
      ...base,
      mode: "shared-morph",
      durationMs: 220,
      useViewTransition: true,
      directionClass: directionClassFor(direction),
      sharedElementName: `ts-title-cover-${toTitleId}`,
      reason: "discovery-shared-element-morph",
      reasonLabel: "탐색 카드에서 작품 상세 표지로 이어지는 220ms 공유 요소 모프 전환입니다.",
    };
  }
  if (fromTitleId && isDiscoveryCollectionPath(to.pathname)) {
    return {
      ...base,
      mode: "shared-morph",
      durationMs: 200,
      useViewTransition: true,
      directionClass: directionClassFor(input.navigationDirection ?? "pop"),
      sharedElementName: `ts-title-cover-${fromTitleId}`,
      reason: "discovery-shared-element-morph",
      reasonLabel: "작품 상세에서 탐색 목록으로 복귀하는 200ms 공유 요소 모프 전환입니다.",
    };
  }

  // 모바일 3단계 작품 시작 스텝퍼 push/pop 전환
  if (isCreateStepperPath(from.pathname) && isCreateStepperPath(to.pathname)) {
    return {
      ...base,
      mode: "directional-slide",
      durationMs: 200,
      useViewTransition: true,
      directionClass: directionClassFor(direction),
      sharedElementName: null,
      reason: "mobile-stepper-push-pop",
      reasonLabel: "모바일 3단계 시작 스텝퍼의 방향성 푸시·팝 200ms 전환입니다.",
    };
  }

  if (toShell === "production-cp-hub") {
    return {
      ...base,
      mode: "directional-slide",
      durationMs: 210,
      useViewTransition: true,
      directionClass: directionClassFor(direction),
      sharedElementName: null,
      reason: "production-hub-slide",
      reasonLabel: "제작·CP 허브 하위 경로 간 210ms 방향성 전환입니다.",
    };
  }

  if (toShell === "guide-compare-lab") {
    return {
      ...base,
      mode: "crossfade",
      durationMs: 220,
      useViewTransition: true,
      directionClass: directionClassFor(direction),
      sharedElementName: null,
      reason: "guide-compare-crossfade",
      reasonLabel: "가이드·비교·랩 챕터 간 220ms 컴포지터 크로스페이드 전환입니다.",
    };
  }

  return {
    ...base,
    mode: "crossfade",
    durationMs: 220,
    useViewTransition: true,
    directionClass: directionClassFor(direction),
    sharedElementName: null,
    reason: "editorial-crossfade",
    reasonLabel: "발견·에디토리얼 셸 내 220ms 컴포지터 크로스페이드 전환입니다.",
  };
}

export interface ViewTransitionHandleLike {
  readonly ready?: Promise<unknown>;
  readonly finished?: Promise<unknown>;
  readonly updateCallbackDone?: Promise<unknown>;
  readonly skipTransition?: () => void;
}

export interface ViewTransitionDocumentLike {
  readonly documentElement?: {
    readonly classList: {
      add: (...tokens: string[]) => void;
      remove: (...tokens: string[]) => void;
    };
    readonly dataset: Record<string, string | undefined>;
  } | null;
  readonly startViewTransition?: (
    callback: () => void | Promise<void>,
  ) => ViewTransitionHandleLike;
}

export interface ExecuteViewTransitionOptions {
  readonly doc?: ViewTransitionDocumentLike | null;
}

export type ViewTransitionExecutionStatus =
  | "view-transition-completed"
  | "view-transition-aborted"
  | "instant-bypass"
  | "skeleton-priority-bypass"
  | "unsupported-fallback"
  | "error-fallback";

export interface ViewTransitionExecutionResult {
  readonly executedWithApi: boolean;
  readonly status: ViewTransitionExecutionStatus;
  readonly plan: RouteTransitionPlan;
}

function clearTransitionMarkers(doc: ViewTransitionDocumentLike | null | undefined): void {
  const root = doc?.documentElement;
  if (!root) return;
  root.classList.remove(...DIRECTION_CLASSES);
  delete root.dataset.vtActive;
  delete root.dataset.vtMode;
  delete root.dataset.vtShell;
  delete root.dataset.vtDurationMs;
}

function applyTransitionMarkers(
  doc: ViewTransitionDocumentLike | null | undefined,
  plan: RouteTransitionPlan,
): void {
  const root = doc?.documentElement;
  if (!root) return;
  root.classList.remove(...DIRECTION_CLASSES);
  if (plan.directionClass) {
    root.classList.add(plan.directionClass);
  }
  root.dataset.vtActive = "true";
  root.dataset.vtMode = plan.mode;
  root.dataset.vtShell = plan.toShell;
  root.dataset.vtDurationMs = String(plan.durationMs);
}

/**
 * 정책 계획에 따라 `document.startViewTransition`을 안전하게 호출한다.
 *
 * - 미지원 브라우저, 즉시/스켈레톤 우선 정책, 동기 예외 시 DOM 업데이트를 정확히 1회 수행한다.
 * - `.ready`·`.finished`·`.updateCallbackDone`의 AbortError/거부를 모두 소비해 미처리 거부를 막는다.
 * - 성공·취소·오류와 무관하게 `finally`에서 루트 방향 클래스와 데이터 속성을 반드시 정리한다.
 */
export async function executeDocumentViewTransition(
  plan: RouteTransitionPlan,
  updateDom: () => void | Promise<void>,
  options?: ExecuteViewTransitionOptions,
): Promise<ViewTransitionExecutionResult> {
  if (!plan.useViewTransition) {
    await updateDom();
    return {
      executedWithApi: false,
      status: plan.mode === "skeleton-priority" ? "skeleton-priority-bypass" : "instant-bypass",
      plan,
    };
  }

  const targetDoc =
    options?.doc !== undefined
      ? options.doc
      : typeof document !== "undefined"
        ? (document as unknown as ViewTransitionDocumentLike)
        : null;

  if (!targetDoc || typeof targetDoc.startViewTransition !== "function") {
    await updateDom();
    return {
      executedWithApi: false,
      status: "unsupported-fallback",
      plan,
    };
  }

  let updated = false;
  const runUpdateOnce = async () => {
    if (updated) return;
    updated = true;
    await updateDom();
  };

  applyTransitionMarkers(targetDoc, plan);
  try {
    const handle = targetDoc.startViewTransition(runUpdateOnce);
    const readyPromise = handle?.ready ? Promise.resolve(handle.ready) : null;
    const finishedPromise = handle?.finished ? Promise.resolve(handle.finished) : null;
    const updateDonePromise = handle?.updateCallbackDone
      ? Promise.resolve(handle.updateCallbackDone)
      : null;

    // 미처리 Promise 거부를 원천 차단한다.
    let aborted = false;
    const absorbRejection = () => {
      aborted = true;
    };

    if (readyPromise) {
      readyPromise.catch(absorbRejection);
    }
    if (updateDonePromise) {
      updateDonePromise.catch(absorbRejection);
    }
    if (finishedPromise) {
      try {
        await finishedPromise;
      } catch {
        aborted = true;
      }
    }
    if (readyPromise) {
      try {
        await readyPromise;
      } catch {
        aborted = true;
      }
    }
    if (updateDonePromise) {
      try {
        await updateDonePromise;
      } catch {
        aborted = true;
      }
    }

    if (!updated) {
      await runUpdateOnce();
    }

    return {
      executedWithApi: true,
      status: aborted ? "view-transition-aborted" : "view-transition-completed",
      plan,
    };
  } catch {
    await runUpdateOnce();
    return {
      executedWithApi: false,
      status: "error-fallback",
      plan,
    };
  } finally {
    clearTransitionMarkers(targetDoc);
  }
}

export interface RapidClickBurstDetector {
  readonly recordNavigation: (nowMs?: number) => boolean;
  readonly reset: () => void;
  readonly recentCount: (nowMs?: number) => number;
}

/**
 * 짧은 시간 창 내 연속 내비게이션 연타를 감지한다.
 * 기본값: 450ms 창 내 3회 이상 클릭 시 `isRapidClickBurst = true`.
 */
export function createRapidClickBurstDetector(options?: {
  readonly windowMs?: number;
  readonly thresholdCount?: number;
}): RapidClickBurstDetector {
  const windowMs = Math.max(50, Math.min(2_000, options?.windowMs ?? 450));
  const thresholdCount = Math.max(2, Math.min(10, options?.thresholdCount ?? 3));
  const timestamps: number[] = [];

  const prune = (now: number) => {
    const cutoff = now - windowMs;
    while (timestamps.length > 0 && (timestamps[0] ?? 0) < cutoff) {
      timestamps.shift();
    }
  };

  return {
    recordNavigation(nowMs = Date.now()) {
      const safeNow = Number.isFinite(nowMs) ? nowMs : 0;
      prune(safeNow);
      timestamps.push(safeNow);
      return timestamps.length >= thresholdCount;
    },
    reset() {
      timestamps.length = 0;
    },
    recentCount(nowMs = Date.now()) {
      const safeNow = Number.isFinite(nowMs) ? nowMs : 0;
      prune(safeNow);
      return timestamps.length;
    },
  };
}
