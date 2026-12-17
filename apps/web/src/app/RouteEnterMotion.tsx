import { useEffect, useRef } from "react";
import { useLocation, useNavigationType } from "react-router-dom";

function consumeCoverViewTransitionInFlight(): boolean {
  const raw = document.documentElement.dataset.tsCoverVtAt;
  if (!raw) return false;
  delete document.documentElement.dataset.tsCoverVtAt;
  const armedAt = Number(raw);
  return Number.isFinite(armedAt) && Date.now() - armedAt < 900;
}

const RAPID_BURST_WINDOW_MS = 180;

const DIRECT_DRAWING_CANVAS_PATTERN =
  /^\/studio\/(?:canvas|comic|bg3d|poser|brushes|draft\/|p\/[^/]+\/d\/)/u;

function isDirectDrawingCanvasRoute(pathname: string): boolean {
  if (DIRECT_DRAWING_CANVAS_PATTERN.test(pathname)) return true;
  return Boolean(
    typeof document !== "undefined" && document.querySelector("[data-studio-canvas-surface='true']"),
  );
}

function prefersReducedMotion(): boolean {
  return typeof window.matchMedia === "function"
    && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function isHighContrastActive(): boolean {
  if (typeof document !== "undefined" && document.documentElement.dataset.designTheme === "contrast") {
    return true;
  }
  if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
    return (
      window.matchMedia("(forced-colors: active)").matches
      || window.matchMedia("(prefers-contrast: more)").matches
    );
  }
  return false;
}

function pathSegmentDepth(pathname: string): number {
  return pathname.split("/").filter(Boolean).length;
}

function buildRouteEnterKeyframes(options: {
  readonly navigationType: string;
  readonly previousPath: string;
  readonly nextPath: string;
  readonly rapidBurst: boolean;
}): Keyframe[] {
  if (options.rapidBurst) {
    return [
      { opacity: 0.72, transform: "translate3d(0, 4px, 0)" },
      { opacity: 1, transform: "translate3d(0, 0, 0)" },
    ];
  }
  if (options.navigationType === "POP") {
    return [
      { opacity: 0.001, transform: "translate3d(-10px, 0, 0) scale(0.997)" },
      { opacity: 1, transform: "translate3d(0, 0, 0) scale(1)" },
    ];
  }
  const prevDepth = pathSegmentDepth(options.previousPath);
  const nextDepth = pathSegmentDepth(options.nextPath);
  if (nextDepth > prevDepth) {
    return [
      { opacity: 0.001, transform: "translate3d(10px, 6px, 0) scale(0.995)" },
      { opacity: 1, transform: "translate3d(0, 0, 0) scale(1)" },
    ];
  }
  return [
    { opacity: 0.001, transform: "translate3d(0, 10px, 0) scale(0.996)" },
    { opacity: 1, transform: "translate3d(0, 0, 0) scale(1)" },
  ];
}

const INK_RIBBON_KEYFRAMES: Keyframe[] = [
  { opacity: 0.95, transform: "scaleX(0)" },
  { opacity: 0.95, transform: "scaleX(0.86)", offset: 0.58 },
  { opacity: 0, transform: "scaleX(1)" },
];

/**
 * 클라이언트 라우트 이동 때 본문 깊이 전환과 상단 2px 잉크 도착 헤어라인을 재생한다.
 * 작업공간에서는 머리·레일이 깜빡이지 않게 본문 칸(.workspace-task-content)만 움직인다.
 *
 * - 첫 문서 로드에는 돌지 않는다(첫 페인트·LCP를 늦추지 않는다).
 * - 같은 경로에서 검색어·해시만 바뀌면 돌지 않는다(필터·탭 조작이 깜빡이지 않게).
 * - Web Animations API로 GPU 합성 속성(transform·opacity)만 1회 재생하고 fill을 남기지 않아, 고정 위치 자식 기준이 바뀌지 않는다.
 * - 동작 줄이기·고대비·캔버스 직작화 영역에서는 재생하지 않는다(enabled=false 포함).
 */
export function RouteEnterMotion({ enabled }: { readonly enabled: boolean }) {
  const { pathname } = useLocation();
  const navigationType = useNavigationType();
  const previousPathname = useRef<string | null>(null);
  const lastAnimatedAtRef = useRef<number>(0);
  const inkRibbonRef = useRef<HTMLSpanElement | null>(null);

  useEffect(() => {
    const previous = previousPathname.current;
    previousPathname.current = pathname;
    if (previous === null || previous === pathname || !enabled) return undefined;
    if (prefersReducedMotion()) return undefined;
    if (isHighContrastActive()) return undefined;
    if (isDirectDrawingCanvasRoute(pathname)) return undefined;
    if (consumeCoverViewTransitionInFlight()) return undefined;

    const now = Date.now();
    const rapidBurst = now - lastAnimatedAtRef.current < RAPID_BURST_WINDOW_MS;
    lastAnimatedAtRef.current = now;

    const durationMs = rapidBurst ? 130 : navigationType === "POP" ? 200 : 240;
    const ribbonDurationMs = rapidBurst ? 200 : 340;
    const easing = "cubic-bezier(0.22, 1, 0.36, 1)";

    const activeAnimations: Animation[] = [];
    // 머리·레일·아래 탭은 그대로 두고 본문만 들어온다: 작업공간이면 본문 칸, 아니면 #main-content.
    const main = document.querySelector<HTMLElement>("#main-content .workspace-task-content")
      ?? document.getElementById("main-content");
    if (main && typeof main.animate === "function") {
      main.style.willChange = "transform, opacity";
      const mainAnim = main.animate(
        buildRouteEnterKeyframes({
          navigationType,
          previousPath: previous,
          nextPath: pathname,
          rapidBurst,
        }),
        { duration: durationMs, easing },
      );
      mainAnim.onfinish = () => {
        main.style.willChange = "";
      };
      activeAnimations.push(mainAnim);
    }
    const ribbon = inkRibbonRef.current;
    if (ribbon && typeof ribbon.animate === "function") {
      activeAnimations.push(
        ribbon.animate(INK_RIBBON_KEYFRAMES, { duration: ribbonDurationMs, easing }),
      );
    }
    return () => {
      if (main) main.style.willChange = "";
      for (const animation of activeAnimations) {
        animation.cancel();
      }
    };
  }, [navigationType, pathname, enabled]);

  if (!enabled) return null;

  return (
    <span
      ref={inkRibbonRef}
      aria-hidden="true"
      data-route-arrival-ink="true"
      className="pointer-events-none fixed inset-x-0 top-0 z-[240] h-[2px] origin-left bg-accent opacity-0"
    />
  );
}
