import {
  Activity,
  ArrowRight,
  Gauge,
  History,
  Layers,
  Play,
  ShieldAlert,
  Split,
  Zap,
} from "lucide-react";
import { useId, useMemo, useState } from "react";

import { useEnvironmentMotionGuards } from "./route-enter-motion-adapter";
import {
  SIMULATOR_ROUTE_OPTIONS,
  VIEW_TRANSITION_SIMULATION_PRESETS,
} from "./stepper-and-explorer-data";
import {
  calculateMobileScrollReductionPercent,
  createRouteScrollRestorationStore,
  listSubRouterSplitsByShell,
  SCROLL_RESTORATION_MAX_ENTRIES_CAP,
  summarizeSubRouterArchitecture,
  type RouteRestorationSnapshot,
} from "./subrouter-split-manifest";
import {
  APP_SHELL_DEFINITIONS,
  APP_SHELL_IDS,
  executeDocumentViewTransition,
  resolveEffectiveReducedMotion,
  resolveRouteTransitionPlan,
  type AppShellId,
  type NavigationDirection,
  type ViewTransitionExecutionStatus,
} from "./view-transition-policy";

export interface SubRouterArchitecturePanelProps {
  readonly initialFromPath?: string;
  readonly initialToPath?: string;
  readonly initialShellFilter?: AppShellId | "all";
}

const INTERACTIVE_TRANSITION =
  "transition-[background-color,border-color,color,transform] duration-150 motion-safe:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none";

const DIRECTION_OPTIONS: readonly { readonly value: NavigationDirection; readonly label: string }[] = [
  { value: "push", label: "앞으로 (push)" },
  { value: "pop", label: "뒤로 (pop)" },
  { value: "replace", label: "교체 (replace)" },
];

/**
 * 4대 셸 맥락 분리형 View Transitions 시뮬레이터 및 장문 페이지 서브라우터 분해 탐색 패널.
 *
 * - 출발/도착 경로, 방향, 동작 줄이기·저속망·연타 가드에 따른 정확한 전환 시간(`200~240ms` vs `0ms`)을 즉시 검증한다.
 * - 저장소에서 실측한 6개 장문 페이지 군의 서브라우트 분해 지도와 목표 모바일 스크롤 감축률을 한눈에 확인한다.
 * - 보조 LRU 스크롤·필터 복원 점검기는 `<details>`로 접어 기본 화면 밀도를 차분하게 유지한다.
 */
export function SubRouterArchitecturePanel({
  initialFromPath = "/discover",
  initialToPath = "/titles/starlight-01",
  initialShellFilter = "all",
}: SubRouterArchitecturePanelProps) {
  const fromSelectId = useId();
  const toSelectId = useId();
  const envGuards = useEnvironmentMotionGuards();

  const [fromPath, setFromPath] = useState(initialFromPath);
  const [toPath, setToPath] = useState(initialToPath);
  const [direction, setDirection] = useState<NavigationDirection>("push");
  const [reducedMotion, setReducedMotion] = useState(false);
  const [slowNetwork, setSlowNetwork] = useState(false);
  const [rapidClickBurst, setRapidClickBurst] = useState(false);
  const [lastExecutionStatus, setLastExecutionStatus] =
    useState<ViewTransitionExecutionStatus | null>(null);

  const [shellFilter, setShellFilter] = useState<AppShellId | "all">(initialShellFilter);

  const [scrollStore] = useState(() =>
    createRouteScrollRestorationStore({ maxEntries: SCROLL_RESTORATION_MAX_ENTRIES_CAP }),
  );
  const [cachedCount, setCachedCount] = useState(0);
  const [restoredSnapshot, setRestoredSnapshot] = useState<RouteRestorationSnapshot | null>(null);

  const effectiveReducedMotion = Boolean(reducedMotion || envGuards.forceInstant);

  const plan = useMemo(
    () =>
      resolveRouteTransitionPlan({
        fromPath,
        toPath,
        reducedMotion: effectiveReducedMotion,
        estimatedNetworkMs: slowNetwork ? 2_200 : 180,
        isRapidClickBurst: rapidClickBurst,
        navigationDirection: direction,
      }),
    [direction, effectiveReducedMotion, fromPath, rapidClickBurst, slowNetwork, toPath],
  );

  const architectureSummary = useMemo(() => summarizeSubRouterArchitecture(), []);
  const filteredSpecs = useMemo(() => listSubRouterSplitsByShell(shellFilter), [shellFilter]);
  const routeOptions = useMemo(() => {
    const known = new Set(SIMULATOR_ROUTE_OPTIONS.map((item) => item.path));
    const extras: { readonly path: string; readonly label: string }[] = [];
    for (const candidate of [fromPath, toPath]) {
      if (!known.has(candidate)) {
        known.add(candidate);
        extras.push({ path: candidate, label: `${candidate} · 서브라우트 선택` });
      }
    }
    return [...SIMULATOR_ROUTE_OPTIONS, ...extras];
  }, [fromPath, toPath]);

  const handleRunTransition = () => {
    const freshPlan = resolveRouteTransitionPlan({
      fromPath,
      toPath,
      reducedMotion: resolveEffectiveReducedMotion({ explicitReducedMotion: reducedMotion }),
      estimatedNetworkMs: slowNetwork ? 2_200 : 180,
      isRapidClickBurst: rapidClickBurst,
      navigationDirection: direction,
    });
    void executeDocumentViewTransition(freshPlan, () => {
      // 시뮬레이터 내부 상태만 갱신한다.
    })
      .then((result) => {
        setLastExecutionStatus(result.status);
      })
      .catch(() => undefined);
  };

  const handleSaveScrollDemo = () => {
    scrollStore.save(fromPath, {
      scrollY: 640,
      filters: { shell: shellFilter, direction },
    });
    setCachedCount(scrollStore.size());
  };

  const handleRestoreScrollDemo = () => {
    const restored = scrollStore.restore(fromPath);
    setRestoredSnapshot(restored);
    setCachedCount(scrollStore.size());
  };

  return (
    <div className="flex flex-col gap-5 text-fg">
      <section
        aria-label="맥락 분리형 View Transitions 정책 시뮬레이터"
        className="flex flex-col gap-4 rounded-2xl border border-line bg-panel p-4 sm:p-5"
      >
        <header className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <p className="text-xs font-medium text-accent">4-SHELL VIEW TRANSITIONS</p>
            <h2 className="text-lg font-semibold text-fg [text-wrap:balance] [word-break:keep-all]">
              맥락 분리형 라우트 전환 시뮬레이터
            </h2>
            <p className="text-sm text-fg-2 [word-break:keep-all]">
              발견·가이드·제작 셸은 200~240ms 컴포지터 전환을 쓰고, 스튜디오 작업실과 안전 가드 조건은 0ms 즉시 전환으로 강제합니다.
            </p>
          </div>
          <button
            type="button"
            data-testid="vt-run-simulation-btn"
            onClick={handleRunTransition}
            className={`inline-flex min-h-11 items-center gap-2 rounded-lg bg-accent px-4 text-sm font-semibold text-on-accent ${INTERACTIVE_TRANSITION} hover:bg-accent-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent`}
          >
            <Play className="size-4" aria-hidden="true" />
            <span>전환 실행 검증</span>
          </button>
        </header>

        <div role="group" className="flex flex-wrap gap-2" aria-label="대표 전환 시나리오">
          {VIEW_TRANSITION_SIMULATION_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => {
                setFromPath(preset.fromPath);
                setToPath(preset.toPath);
                setDirection(preset.direction);
              }}
              className={`min-h-11 rounded-lg border border-line bg-card px-3 text-xs font-medium text-fg-2 ${INTERACTIVE_TRANSITION} hover:border-line-strong hover:bg-raised hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent`}
            >
              {preset.label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          <div className="space-y-1.5">
            <label htmlFor={fromSelectId} className="block text-xs font-medium text-fg-2">
              출발 경로
            </label>
            <select
              id={fromSelectId}
              value={fromPath}
              onChange={(event) => setFromPath(event.target.value)}
              className="min-h-11 w-full rounded-lg border border-line bg-canvas px-3 text-sm text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              {routeOptions.map((option) => (
                <option key={option.path} value={option.path}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <label htmlFor={toSelectId} className="block text-xs font-medium text-fg-2">
              도착 경로
            </label>
            <select
              id={toSelectId}
              value={toPath}
              onChange={(event) => setToPath(event.target.value)}
              className="min-h-11 w-full rounded-lg border border-line bg-canvas px-3 text-sm text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              {routeOptions.map((option) => (
                <option key={option.path} value={option.path}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <span className="block text-xs font-medium text-fg-2">이동 방향</span>
            <div className="grid grid-cols-3 gap-1.5 rounded-xl border border-line bg-canvas p-1">
              {DIRECTION_OPTIONS.map((option) => {
                const active = direction === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setDirection(option.value)}
                    className={`min-h-11 rounded-lg px-2 text-xs font-medium ${INTERACTIVE_TRANSITION} ${
                      active
                        ? "bg-accent text-on-accent"
                        : "bg-panel text-fg-2 hover:bg-raised hover:text-fg"
                    }`}
                  >
                    {option.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div role="group" className="flex flex-wrap gap-2" aria-label="안전 차단 가드 토글">
          <button
            type="button"
            aria-pressed={effectiveReducedMotion}
            data-testid="vt-toggle-reduced-motion"
            onClick={() => setReducedMotion((prev) => !prev)}
            className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-3 text-xs font-medium ${INTERACTIVE_TRANSITION} ${
              effectiveReducedMotion
                ? "border-warn bg-warning-soft text-fg"
                : "border-line bg-card text-fg-2 hover:bg-raised"
            }`}
          >
            <ShieldAlert className="size-4" aria-hidden="true" />
            <span>
              동작 줄이기 ({effectiveReducedMotion ? "켜짐" : "꺼짐"}
              {envGuards.forceInstant ? " · 환경 강제" : ""})
            </span>
          </button>

          <button
            type="button"
            aria-pressed={slowNetwork}
            data-testid="vt-toggle-slow-network"
            onClick={() => setSlowNetwork((prev) => !prev)}
            className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-3 text-xs font-medium ${INTERACTIVE_TRANSITION} ${
              slowNetwork
                ? "border-warn bg-warning-soft text-fg"
                : "border-line bg-card text-fg-2 hover:bg-raised"
            }`}
          >
            <Gauge className="size-4" aria-hidden="true" />
            <span>느린 네트워크 &gt;1500ms ({slowNetwork ? "켜짐" : "꺼짐"})</span>
          </button>

          <button
            type="button"
            aria-pressed={rapidClickBurst}
            data-testid="vt-toggle-rapid-click"
            onClick={() => setRapidClickBurst((prev) => !prev)}
            className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-3 text-xs font-medium ${INTERACTIVE_TRANSITION} ${
              rapidClickBurst
                ? "border-warn bg-warning-soft text-fg"
                : "border-line bg-card text-fg-2 hover:bg-raised"
            }`}
          >
            <Zap className="size-4" aria-hidden="true" />
            <span>연속 클릭 폭주 ({rapidClickBurst ? "켜짐" : "꺼짐"})</span>
          </button>
        </div>

        <div
          data-testid="vt-plan-summary"
          className="grid grid-cols-1 gap-3 rounded-xl border border-line bg-card p-4 sm:grid-cols-2 lg:grid-cols-4"
        >
          <div className="space-y-1">
            <span className="text-xs text-fg-3">셸 경계</span>
            <p className="flex items-center gap-1.5 text-sm font-semibold text-fg">
              <span>{APP_SHELL_DEFINITIONS[plan.fromShell].label}</span>
              <ArrowRight className="size-3.5 text-fg-3" aria-hidden="true" />
              <span>{APP_SHELL_DEFINITIONS[plan.toShell].label}</span>
            </p>
          </div>

          <div className="space-y-1">
            <span className="text-xs text-fg-3">결정 모드 · 시간</span>
            <p className="flex items-center gap-2 text-sm font-semibold">
              <span data-testid="vt-resolved-mode" className="font-mono text-fg">
                {plan.mode}
              </span>
              <span
                data-testid="vt-resolved-duration"
                className={`rounded-md px-2 py-0.5 font-mono text-xs tabular-nums ${
                  plan.durationMs === 0
                    ? "bg-good-soft text-good"
                    : "bg-accent-soft text-accent"
                }`}
              >
                {plan.durationMs}ms
              </span>
            </p>
          </div>

          <div className="space-y-1">
            <span className="text-xs text-fg-3">공유 요소 모프 · 방향 클래스</span>
            <p className="font-mono text-xs text-fg-2">
              <span data-testid="vt-shared-morph-tag">
                {plan.sharedElementName ?? "없음"}
              </span>
              {" · "}
              <span>{plan.directionClass ?? "instant"}</span>
            </p>
          </div>

          <div className="space-y-1">
            <span className="text-xs text-fg-3">판정 사유</span>
            <p className="text-xs text-fg-2 [word-break:keep-all]">{plan.reasonLabel}</p>
            {lastExecutionStatus ? (
              <p data-testid="vt-execution-status" className="font-mono text-[11px] text-cool">
                실행 결과: {lastExecutionStatus}
              </p>
            ) : null}
          </div>
        </div>
      </section>

      <section
        aria-label="장문 페이지 서브라우터 분해 지도"
        className="flex flex-col gap-4 rounded-2xl border border-line bg-panel p-4 sm:p-5"
      >
        <header className="flex flex-wrap items-end justify-between gap-3">
          <div className="space-y-1">
            <p className="text-xs font-medium text-accent">SUB-ROUTER DECOMPOSITION</p>
            <h2 className="text-lg font-semibold text-fg [text-wrap:balance] [word-break:keep-all]">
              6개 장문 페이지 서브라우터 분해 지도
            </h2>
            <p className="text-sm text-fg-2 [word-break:keep-all]">
              실측 소스 {architectureSummary.totalMeasuredLines.toLocaleString("ko-KR")}줄을{" "}
              <span className="tabular-nums">{architectureSummary.totalSubRoutes}</span>개 URL 서브라우트로 분리해
              모바일 스크롤 높이를 평균{" "}
              <span className="font-semibold text-good tabular-nums">
                -{architectureSummary.averageTargetScrollReductionPercent}%
              </span>
              (추정→목표) 줄이도록 설계했습니다.
            </p>
          </div>

          <div className="flex flex-wrap gap-1.5" role="group" aria-label="셸별 분해 목록 필터">
            <button
              type="button"
              aria-pressed={shellFilter === "all"}
              onClick={() => setShellFilter("all")}
              className={`min-h-11 rounded-lg border px-3 text-xs font-medium ${INTERACTIVE_TRANSITION} ${
                shellFilter === "all"
                  ? "border-accent bg-accent text-on-accent"
                  : "border-line bg-card text-fg-2 hover:bg-raised hover:text-fg"
              }`}
            >
              전체 ({architectureSummary.totalDecomposedGroups})
            </button>
            {APP_SHELL_IDS.map((shellId) => (
              <button
                key={shellId}
                type="button"
                aria-pressed={shellFilter === shellId}
                onClick={() => setShellFilter(shellId)}
                className={`min-h-11 rounded-lg border px-3 text-xs font-medium ${INTERACTIVE_TRANSITION} [word-break:keep-all] ${
                  shellFilter === shellId
                    ? "border-accent bg-accent text-on-accent"
                    : "border-line bg-card text-fg-2 hover:bg-raised hover:text-fg"
                }`}
              >
                {APP_SHELL_DEFINITIONS[shellId].label} ({architectureSummary.countsByShell[shellId]})
              </button>
            ))}
          </div>
        </header>

        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          {filteredSpecs.map((spec) => {
            const reductionPct = calculateMobileScrollReductionPercent(spec);
            return (
              <article
                key={spec.id}
                data-testid={`subrouter-spec-${spec.id}`}
                className="flex flex-col gap-3 rounded-xl border border-line bg-card p-4"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-1.5 text-xs text-fg-3">
                      <Split className="size-3.5 text-accent" aria-hidden="true" />
                      <span>{APP_SHELL_DEFINITIONS[spec.shellId].label}</span>
                      <span className="tabular-nums">
                        · 실측 {spec.measuredTotalLines.toLocaleString("ko-KR")}줄
                      </span>
                    </div>
                    <h3 className="text-base font-semibold text-fg [word-break:keep-all]">
                      {spec.title}
                    </h3>
                  </div>

                  <span className="shrink-0 rounded-lg border border-good bg-good-soft px-2.5 py-1 text-xs font-semibold text-good tabular-nums">
                    목표 -{reductionPct}%
                  </span>
                </div>

                <p className="text-xs text-fg-2 [word-break:keep-all]">
                  {spec.decompositionStrategy}
                </p>

                <div className="flex items-center gap-2 text-xs text-fg-3 tabular-nums">
                  <Activity className="size-3.5" aria-hidden="true" />
                  <span>
                    추정 {spec.estimatedMobileScreensBefore}화면 → 목표 {spec.targetMobileScreensAfter}화면
                  </span>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {spec.subRoutes.map((subRoute) => (
                    <button
                      key={subRoute.id}
                      type="button"
                      onClick={() => {
                        setToPath(subRoute.examplePath);
                      }}
                      title={`${subRoute.pathPattern} — ${subRoute.summary}`}
                      className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-panel px-2.5 text-xs text-fg-2 ${INTERACTIVE_TRANSITION} hover:border-accent hover:bg-raised hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent`}
                    >
                      <Layers className="size-3.5 text-accent" aria-hidden="true" />
                      <span className="font-medium text-fg [word-break:keep-all]">
                        {subRoute.label}
                      </span>
                      <code className="font-mono text-[11px] text-fg-3">
                        {subRoute.pathPattern}
                      </code>
                    </button>
                  ))}
                </div>
              </article>
            );
          })}
        </div>

        <details className="rounded-xl border border-line bg-canvas p-3">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-sm font-medium text-fg">
            <span className="inline-flex items-center gap-2">
              <History className="size-4 text-accent" aria-hidden="true" />
              <span>인메모리 유계 LRU 스크롤 · 필터 복원 캐시 점검</span>
            </span>
            <span className="font-mono text-xs tabular-nums text-fg-3">
              {cachedCount} / {SCROLL_RESTORATION_MAX_ENTRIES_CAP}
            </span>
          </summary>

          <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-line pt-3">
            <button
              type="button"
              onClick={handleSaveScrollDemo}
              className={`min-h-11 rounded-lg border border-line-strong bg-panel px-3 text-xs font-medium text-fg ${INTERACTIVE_TRANSITION} hover:bg-raised`}
            >
              현재 출발 경로 스크롤(640px) 저장
            </button>
            <button
              type="button"
              onClick={handleRestoreScrollDemo}
              className={`min-h-11 rounded-lg border border-accent bg-accent-soft px-3 text-xs font-medium text-fg ${INTERACTIVE_TRANSITION} hover:bg-raised`}
            >
              저장된 스크롤·필터 복원 확인
            </button>
            {restoredSnapshot ? (
              <span
                data-testid="lru-restored-readout"
                className="font-mono text-xs tabular-nums text-good"
              >
                복원됨: {restoredSnapshot.routeKey} · scrollY={restoredSnapshot.scrollY}px
              </span>
            ) : (
              <span className="text-xs text-fg-3 [word-break:keep-all]">
                Web Storage 없이 메모리 Map만으로 최대 100개 경로를 유계 보존합니다.
              </span>
            )}
          </div>
        </details>
      </section>
    </div>
  );
}
