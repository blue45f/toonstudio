import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Box,
  Check,
  Compass,
  FolderKanban,
  Layers,
  LayoutGrid,
  PenTool,
  Play,
  Smartphone,
} from "lucide-react";
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { flushSync } from "react-dom";

import { useEnvironmentMotionGuards } from "./route-enter-motion-adapter";
import {
  buildMobileCreateLaunchHref,
  CREATE_STEPPER_STEPS,
  findMobileFormatOption,
  findMobileStarterOption,
  MOBILE_FORMAT_OPTIONS,
  MOBILE_STARTER_OPTIONS,
  type CreateStepperStepId,
  type MobileFormatOptionId,
  type MobileStarterOptionId,
} from "./stepper-and-explorer-data";
import {
  APP_SHELL_DEFINITIONS,
  APP_SHELL_IDS,
  executeDocumentViewTransition,
  resolveEffectiveReducedMotion,
  resolveRouteTransitionPlan,
  type AppShellId,
  type RouteTransitionPlan,
  type ViewTransitionDocumentLike,
} from "./view-transition-policy";

export interface MobileCreateLaunchPayload {
  readonly formatId: MobileFormatOptionId;
  readonly starterId: MobileStarterOptionId;
  readonly title: string;
  readonly targetHref: string;
  readonly launchTransitionPlan: RouteTransitionPlan;
}

export interface MobileCreateStepperAndShellNavProps {
  readonly step?: CreateStepperStepId;
  readonly initialStep?: CreateStepperStepId;
  readonly initialFormatId?: MobileFormatOptionId;
  readonly initialStarterId?: MobileStarterOptionId;
  readonly activeShell?: AppShellId;
  readonly reducedMotion?: boolean;
  readonly showShellNav?: boolean;
  readonly onSelectShell?: (shellId: AppShellId, examplePath: string) => void;
  readonly onStepRouteChange?: (routePath: string, plan: RouteTransitionPlan) => void;
  readonly onLaunch?: (payload: MobileCreateLaunchPayload) => void;
}

const SHELL_ICONS: Readonly<Record<AppShellId, typeof Compass>> = {
  "discovery-editorial": Compass,
  "studio-workspace": PenTool,
  "production-cp-hub": FolderKanban,
  "guide-compare-lab": BookOpen,
};

const FORMAT_ICONS: Readonly<Record<MobileFormatOptionId, typeof Smartphone>> = {
  "webtoon-vertical": Smartphone,
  "insta-cuttoon": LayoutGrid,
  "print-b5": BookOpen,
};

const STARTER_ICONS: Readonly<Record<MobileStarterOptionId, typeof Layers>> = {
  "blank-canvas": Layers,
  "bg3d-starter": Box,
  "four-cut-conti": LayoutGrid,
};

const INTERACTIVE_TRANSITION =
  "transition-[background-color,border-color,color,transform] duration-150 motion-safe:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none";

const STEP_LIVE_ANNOUNCEMENTS: Readonly<Record<CreateStepperStepId, string>> = {
  format: "1단계: 판형 선택",
  template: "2단계: 시작 방식 선택",
  launch: "3단계: 바로 시작 준비 완료",
};

function hasNativeViewTransition(plan: RouteTransitionPlan): boolean {
  return (
    plan.useViewTransition
    && typeof document !== "undefined"
    && typeof (document as unknown as ViewTransitionDocumentLike).startViewTransition === "function"
  );
}

/**
 * 모바일 장문 스크롤 방지형 3단계 작품 시작 스텝퍼 + 하단 엄지 구역 고정 액션 바.
 *
 * - 1단계(판형 선택, 3개) → 2단계(시작 방식, 3개) → 3단계(요약 + 즉시 열기)
 * - `flushSync`로 View Transitions 구/신 스냅샷을 동기 확정하고(P1-3),
 *   tablist/radiogroup 로빙 탭인덱스·포커스 이동(P1-5/P1-6), 연타·이중 실행 차단(P1-7),
 *   OS 동작 줄이기·고대비 환경 가드(P1-8), 고유 ARIA ID 및 상시 마운트 패널·라이브 영역(P2-16)을 보장한다.
 */
export function MobileCreateStepperAndShellNav({
  step,
  initialStep = "format",
  initialFormatId = "webtoon-vertical",
  initialStarterId = "blank-canvas",
  activeShell = "discovery-editorial",
  reducedMotion = false,
  showShellNav = true,
  onSelectShell,
  onStepRouteChange,
  onLaunch,
}: MobileCreateStepperAndShellNavProps) {
  const instanceId = useId();
  const titleInputId = `${instanceId}-work-title`;
  const envGuards = useEnvironmentMotionGuards();

  const [uncontrolledStepId, setUncontrolledStepId] = useState<CreateStepperStepId>(initialStep);
  const [formatId, setFormatId] = useState<MobileFormatOptionId>(
    () => findMobileFormatOption(initialFormatId).id,
  );
  const [starterId, setStarterId] = useState<MobileStarterOptionId>(
    () => findMobileStarterOption(initialStarterId).id,
  );
  const [workTitle, setWorkTitle] = useState("");
  const [selectedShell, setSelectedShell] = useState<AppShellId>(activeShell);
  const [lastStepPlan, setLastStepPlan] = useState<RouteTransitionPlan | null>(null);
  const [launchedHref, setLaunchedHref] = useState<string | null>(null);
  const [liveMessage, setLiveMessage] = useState<string>(STEP_LIVE_ANNOUNCEMENTS[step ?? initialStep]);

  const inFlightRef = useRef(false);
  const launchedRef = useRef(false);
  const tabRefs = useRef<Partial<Record<CreateStepperStepId, HTMLButtonElement | null>>>({});
  const formatRadioRefs = useRef<Partial<Record<MobileFormatOptionId, HTMLButtonElement | null>>>({});
  const starterRadioRefs = useRef<Partial<Record<MobileStarterOptionId, HTMLButtonElement | null>>>({});
  const panelHeadingRef = useRef<HTMLHeadingElement | null>(null);

  const activeStepId = step ?? uncontrolledStepId;

  useEffect(() => {
    setUncontrolledStepId(initialStep);
    setLiveMessage(STEP_LIVE_ANNOUNCEMENTS[initialStep]);
    launchedRef.current = false;
  }, [initialStep]);

  useEffect(() => {
    setSelectedShell(activeShell);
  }, [activeShell]);

  useEffect(() => {
    setFormatId(findMobileFormatOption(initialFormatId).id);
  }, [initialFormatId]);

  useEffect(() => {
    setStarterId(findMobileStarterOption(initialStarterId).id);
  }, [initialStarterId]);

  useEffect(() => {
    launchedRef.current = false;
  }, [activeStepId, formatId, starterId, workTitle]);

  const currentStepIndex = CREATE_STEPPER_STEPS.findIndex((item) => item.id === activeStepId);
  const safeIndex = currentStepIndex >= 0 ? currentStepIndex : 0;
  const fallbackStep = CREATE_STEPPER_STEPS[0];
  const currentStep = CREATE_STEPPER_STEPS[safeIndex] ?? fallbackStep;
  const previousStep = safeIndex > 0 ? CREATE_STEPPER_STEPS[safeIndex - 1] : undefined;
  const nextStep = CREATE_STEPPER_STEPS[safeIndex + 1];

  const chosenFormat = findMobileFormatOption(formatId);
  const chosenStarter = findMobileStarterOption(starterId);
  const effectiveReducedMotion = Boolean(reducedMotion || envGuards.forceInstant);

  const launchHref = buildMobileCreateLaunchHref({
    formatId: chosenFormat.id,
    starterId: chosenStarter.id,
    title: workTitle,
  });

  const launchTransitionPlan = resolveRouteTransitionPlan({
    fromPath: "/create/launch",
    toPath: launchHref,
    reducedMotion: effectiveReducedMotion,
    navigationDirection: "push",
  });

  const transitionToStep = (
    nextStepId: CreateStepperStepId,
    focusTarget: "tab" | "panel" = "panel",
  ) => {
    if (inFlightRef.current || nextStepId === activeStepId || !currentStep) return;
    const nextIndex = CREATE_STEPPER_STEPS.findIndex((item) => item.id === nextStepId);
    const targetStep = nextIndex >= 0 ? CREATE_STEPPER_STEPS[nextIndex] : undefined;
    if (!targetStep) return;

    const freshReducedMotion = resolveEffectiveReducedMotion({
      explicitReducedMotion: reducedMotion,
    });
    const direction = nextIndex > safeIndex ? "push" : "pop";
    const plan = resolveRouteTransitionPlan({
      fromPath: currentStep.routePath,
      toPath: targetStep.routePath,
      reducedMotion: freshReducedMotion,
      navigationDirection: direction,
    });

    const asyncTransition = hasNativeViewTransition(plan);
    inFlightRef.current = true;
    launchedRef.current = false;

    const execution = executeDocumentViewTransition(plan, () => {
      flushSync(() => {
        if (step === undefined) {
          setUncontrolledStepId(nextStepId);
        }
        setLastStepPlan(plan);
        setLiveMessage(STEP_LIVE_ANNOUNCEMENTS[nextStepId]);
      });
    });

    if (asyncTransition) {
      void execution.catch(() => undefined).finally(() => {
        inFlightRef.current = false;
      });
    } else {
      inFlightRef.current = false;
      void execution.catch(() => undefined);
    }

    if (focusTarget === "tab") {
      tabRefs.current[nextStepId]?.focus();
    } else {
      panelHeadingRef.current?.focus();
    }
    onStepRouteChange?.(targetStep.routePath, plan);
  };

  const handleStepTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (event.key === "ArrowRight") {
      event.preventDefault();
      const next = CREATE_STEPPER_STEPS[(index + 1) % CREATE_STEPPER_STEPS.length];
      if (next) transitionToStep(next.id, "tab");
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      const prev =
        CREATE_STEPPER_STEPS[(index - 1 + CREATE_STEPPER_STEPS.length) % CREATE_STEPPER_STEPS.length];
      if (prev) transitionToStep(prev.id, "tab");
    } else if (event.key === "Home") {
      event.preventDefault();
      transitionToStep("format", "tab");
    } else if (event.key === "End") {
      event.preventDefault();
      transitionToStep("launch", "tab");
    }
  };

  const handleOptionArrowNavigation = <T extends string>(
    event: KeyboardEvent<HTMLButtonElement>,
    ids: readonly T[],
    current: T,
    onSelect: (next: T) => void,
    refsMap: Partial<Record<T, HTMLButtonElement | null>>,
  ) => {
    const idx = ids.indexOf(current);
    if (idx < 0 || ids.length === 0) return;
    if (event.key === "ArrowDown" || event.key === "ArrowRight") {
      event.preventDefault();
      const nextValue = ids[(idx + 1) % ids.length];
      if (nextValue !== undefined) {
        onSelect(nextValue);
        refsMap[nextValue]?.focus();
      }
    } else if (event.key === "ArrowUp" || event.key === "ArrowLeft") {
      event.preventDefault();
      const prevValue = ids[(idx - 1 + ids.length) % ids.length];
      if (prevValue !== undefined) {
        onSelect(prevValue);
        refsMap[prevValue]?.focus();
      }
    }
  };

  const handleLaunchClick = () => {
    if (inFlightRef.current || launchedRef.current) return;
    const freshReducedMotion = resolveEffectiveReducedMotion({
      explicitReducedMotion: reducedMotion,
    });
    const plan = resolveRouteTransitionPlan({
      fromPath: "/create/launch",
      toPath: launchHref,
      reducedMotion: freshReducedMotion,
      navigationDirection: "push",
    });

    const asyncTransition = hasNativeViewTransition(plan);
    inFlightRef.current = true;
    launchedRef.current = true;

    const execution = executeDocumentViewTransition(plan, () => {
      flushSync(() => {
        setLaunchedHref(launchHref);
        setLiveMessage(`${chosenFormat.label} · ${chosenStarter.label} 작업실을 엽니다.`);
      });
    });

    if (asyncTransition) {
      void execution.catch(() => undefined).finally(() => {
        inFlightRef.current = false;
      });
    } else {
      inFlightRef.current = false;
      void execution.catch(() => undefined);
    }

    onLaunch?.({
      formatId: chosenFormat.id,
      starterId: chosenStarter.id,
      title: workTitle.trim(),
      targetHref: launchHref,
      launchTransitionPlan: plan,
    });
  };

  if (!currentStep) return null;

  return (
    <section
      aria-label="모바일 3단계 작품 시작 스텝퍼"
      className="flex flex-col gap-4 rounded-2xl border border-line bg-panel p-4 text-fg"
    >
      <p
        role="status"
        aria-live="polite"
        data-testid="stepper-live-announcement"
        className="sr-only"
      >
        {liveMessage}
      </p>

      {showShellNav ? (
        <nav
          aria-label="4대 독립 앱 셸 전환"
          className="grid grid-cols-2 gap-2 rounded-2xl border border-line bg-canvas p-2 sm:grid-cols-4"
        >
          {APP_SHELL_IDS.map((shellId) => {
            const def = APP_SHELL_DEFINITIONS[shellId];
            const Icon = SHELL_ICONS[shellId];
            const isSelected = selectedShell === shellId;
            return (
              <button
                key={shellId}
                type="button"
                aria-pressed={isSelected}
                onClick={() => {
                  setSelectedShell(shellId);
                  onSelectShell?.(shellId, def.canonicalExamples[0] ?? "/");
                }}
                className={`flex min-h-11 items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left text-xs font-medium ${INTERACTIVE_TRANSITION} focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-canvas ${
                  isSelected
                    ? "border-accent bg-accent-soft text-fg"
                    : "border-transparent bg-panel text-fg-2 hover:border-line-strong hover:bg-raised hover:text-fg"
                }`}
              >
                <span className="flex min-w-0 items-center gap-1.5 [word-break:keep-all]">
                  <Icon className="size-4 shrink-0 text-accent" aria-hidden="true" />
                  <span className="truncate">{def.label}</span>
                </span>
                <span className="shrink-0 font-mono text-[11px] tabular-nums text-fg-3">
                  {def.defaultDurationMs}ms
                </span>
              </button>
            );
          })}
        </nav>
      ) : null}

      <header className="flex flex-wrap items-center justify-between gap-2">
        <div className="space-y-1">
          <p className="text-xs font-medium text-fg-3 tabular-nums">
            {currentStep.stepNumber} / 3단계 · {currentStep.routePath}
          </p>
          <h2
            ref={panelHeadingRef}
            tabIndex={-1}
            className="text-lg font-semibold text-fg outline-none [text-wrap:balance] [word-break:keep-all]"
          >
            {currentStep.label}
          </h2>
          <p className="text-sm text-fg-2 [word-break:keep-all]">{currentStep.subtitle}</p>
        </div>
        {lastStepPlan ? (
          <span
            data-testid="stepper-last-transition"
            className="rounded-lg border border-line bg-card px-2.5 py-1 text-xs text-fg-2 tabular-nums"
          >
            {lastStepPlan.mode} · {lastStepPlan.durationMs}ms
          </span>
        ) : null}
      </header>

      <div
        role="tablist"
        aria-label="작품 시작 단계"
        className="grid grid-cols-3 gap-2 rounded-2xl border border-line bg-canvas p-2"
      >
        {CREATE_STEPPER_STEPS.map((item, index) => {
          const active = item.id === currentStep.id;
          const completed = index < safeIndex;
          return (
            <button
              key={item.id}
              ref={(node) => {
                tabRefs.current[item.id] = node;
              }}
              type="button"
              role="tab"
              id={`${instanceId}-tab-${item.id}`}
              aria-selected={active}
              aria-controls={`${instanceId}-panel-${item.id}`}
              tabIndex={active ? 0 : -1}
              onClick={() => transitionToStep(item.id, "tab")}
              onKeyDown={(event) => handleStepTabKeyDown(event, index)}
              className={`flex min-h-11 items-center justify-center gap-1.5 rounded-lg border px-2 py-2 text-xs font-medium ${INTERACTIVE_TRANSITION} [word-break:keep-all] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-canvas ${
                active
                  ? "border-accent bg-accent text-on-accent"
                  : completed
                    ? "border-line-strong bg-card text-fg"
                    : "border-transparent bg-panel text-fg-2 hover:bg-raised hover:text-fg"
              }`}
            >
              <span className="tabular-nums">{item.stepNumber}.</span>
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      <div
        id={`${instanceId}-panel-format`}
        role="tabpanel"
        aria-labelledby={`${instanceId}-tab-format`}
        hidden={currentStep.id !== "format"}
        className="space-y-2"
      >
        <div
          role="radiogroup"
          aria-label="작품 판형 3종"
          className="grid grid-cols-1 gap-2.5 sm:grid-cols-3"
        >
          {MOBILE_FORMAT_OPTIONS.map((option) => {
            const selected = option.id === chosenFormat.id;
            const Icon = FORMAT_ICONS[option.id];
            return (
              <button
                key={option.id}
                ref={(node) => {
                  formatRadioRefs.current[option.id] = node;
                }}
                type="button"
                role="radio"
                aria-checked={selected}
                tabIndex={selected ? 0 : -1}
                onClick={() => setFormatId(option.id)}
                onKeyDown={(event) =>
                  handleOptionArrowNavigation(
                    event,
                    MOBILE_FORMAT_OPTIONS.map((item) => item.id),
                    option.id,
                    setFormatId,
                    formatRadioRefs.current,
                  )
                }
                className={`flex min-h-11 flex-col items-start gap-2 rounded-xl border p-3.5 text-left ${INTERACTIVE_TRANSITION} focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-panel ${
                  selected
                    ? "border-accent bg-accent-soft text-fg"
                    : "border-line bg-card text-fg-2 hover:border-line-strong hover:bg-raised hover:text-fg"
                }`}
              >
                <div className="flex w-full items-center justify-between gap-2">
                  <Icon className="size-4 text-accent" aria-hidden="true" />
                  {selected ? <Check className="size-4 text-accent" aria-hidden="true" /> : null}
                </div>
                <span className="text-sm font-semibold text-fg [word-break:keep-all]">
                  {option.label}
                </span>
                <span className="font-mono text-xs tabular-nums text-fg-2">{option.spec}</span>
                <span className="text-xs text-fg-3 [word-break:keep-all]">{option.note}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div
        id={`${instanceId}-panel-template`}
        role="tabpanel"
        aria-labelledby={`${instanceId}-tab-template`}
        hidden={currentStep.id !== "template"}
        className="space-y-2"
      >
        <div
          role="radiogroup"
          aria-label="작품 시작 방식 3종"
          className="grid grid-cols-1 gap-2.5 sm:grid-cols-3"
        >
          {MOBILE_STARTER_OPTIONS.map((option) => {
            const selected = option.id === chosenStarter.id;
            const Icon = STARTER_ICONS[option.id];
            return (
              <button
                key={option.id}
                ref={(node) => {
                  starterRadioRefs.current[option.id] = node;
                }}
                type="button"
                role="radio"
                aria-checked={selected}
                tabIndex={selected ? 0 : -1}
                onClick={() => setStarterId(option.id)}
                onKeyDown={(event) =>
                  handleOptionArrowNavigation(
                    event,
                    MOBILE_STARTER_OPTIONS.map((item) => item.id),
                    option.id,
                    setStarterId,
                    starterRadioRefs.current,
                  )
                }
                className={`flex min-h-11 flex-col items-start gap-2 rounded-xl border p-3.5 text-left ${INTERACTIVE_TRANSITION} focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-panel ${
                  selected
                    ? "border-accent bg-accent-soft text-fg"
                    : "border-line bg-card text-fg-2 hover:border-line-strong hover:bg-raised hover:text-fg"
                }`}
              >
                <div className="flex w-full items-center justify-between gap-2">
                  <Icon className="size-4 text-accent" aria-hidden="true" />
                  {selected ? <Check className="size-4 text-accent" aria-hidden="true" /> : null}
                </div>
                <span className="text-sm font-semibold text-fg [word-break:keep-all]">
                  {option.label}
                </span>
                <span className="text-xs font-medium text-fg-2 [word-break:keep-all]">
                  {option.spec}
                </span>
                <span className="text-xs text-fg-3 [word-break:keep-all]">{option.note}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div
        id={`${instanceId}-panel-launch`}
        role="tabpanel"
        aria-labelledby={`${instanceId}-tab-launch`}
        hidden={currentStep.id !== "launch"}
        className="space-y-3 rounded-xl border border-line bg-card p-4"
      >
        <dl className="grid grid-cols-1 gap-2 text-sm sm:grid-cols-3">
          <div className="rounded-lg border border-line bg-panel p-3">
            <dt className="text-xs text-fg-3">선택 판형</dt>
            <dd className="mt-1 font-semibold text-fg [word-break:keep-all]">
              {chosenFormat.label}
            </dd>
            <dd className="font-mono text-xs tabular-nums text-fg-2">{chosenFormat.spec}</dd>
          </div>
          <div className="rounded-lg border border-line bg-panel p-3">
            <dt className="text-xs text-fg-3">시작 방식</dt>
            <dd className="mt-1 font-semibold text-fg [word-break:keep-all]">
              {chosenStarter.label}
            </dd>
            <dd className="text-xs text-fg-2 [word-break:keep-all]">{chosenStarter.spec}</dd>
          </div>
          <div className="rounded-lg border border-line bg-panel p-3">
            <dt className="text-xs text-fg-3">작업실 진입 정책</dt>
            <dd className="mt-1 font-semibold text-good tabular-nums">
              {launchTransitionPlan.mode} · {launchTransitionPlan.durationMs}ms
            </dd>
            <dd className="truncate font-mono text-xs text-fg-2">{chosenStarter.targetWorkspacePath}</dd>
          </div>
        </dl>

        <div className="space-y-1.5">
          <label htmlFor={titleInputId} className="block text-xs font-medium text-fg-2">
            임시 작업 제목 (선택)
          </label>
          <input
            id={titleInputId}
            type="text"
            value={workTitle}
            maxLength={64}
            onChange={(event) => setWorkTitle(event.target.value)}
            placeholder="예: 1화 프롤로그"
            className="min-h-11 w-full rounded-lg border border-line bg-canvas px-3 text-sm text-fg placeholder:text-fg-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          />
        </div>

        {launchedHref ? (
          <p
            role="status"
            data-testid="mobile-stepper-launched-status"
            className="rounded-lg border border-good bg-good-soft px-3 py-2 text-xs text-fg [word-break:keep-all]"
          >
            작업실 경로 준비 완료: <code className="font-mono">{launchedHref}</code>
          </p>
        ) : null}
      </div>

      <div
        data-testid="mobile-thumb-zone-bar"
        className="sticky bottom-0 z-20 flex items-center justify-between gap-2 rounded-2xl border border-line-strong bg-canvas p-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))]"
      >
        <button
          type="button"
          data-testid="mobile-stepper-prev-cta"
          disabled={!previousStep}
          onClick={() => {
            if (previousStep) transitionToStep(previousStep.id, "panel");
          }}
          className={`inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-line-strong bg-panel px-4 text-sm font-medium text-fg ${INTERACTIVE_TRANSITION} hover:bg-raised disabled:pointer-events-none disabled:opacity-45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent`}
        >
          <ArrowLeft className="size-4" aria-hidden="true" />
          <span>이전</span>
        </button>

        {currentStep.id === "launch" ? (
          <button
            key="cta-launch"
            type="button"
            data-testid="mobile-stepper-launch-cta"
            onClick={handleLaunchClick}
            className={`inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-lg bg-accent px-5 text-sm font-semibold text-on-accent ${INTERACTIVE_TRANSITION} hover:bg-accent-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-canvas sm:flex-none`}
          >
            <Play className="size-4" aria-hidden="true" />
            <span>작업실 바로 열기</span>
          </button>
        ) : nextStep ? (
          <button
            key="cta-next"
            type="button"
            data-testid="mobile-stepper-next-cta"
            onClick={() => transitionToStep(nextStep.id, "panel")}
            className={`inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-lg bg-accent px-5 text-sm font-semibold text-on-accent ${INTERACTIVE_TRANSITION} hover:bg-accent-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-canvas sm:flex-none`}
          >
            <span>다음: {nextStep.label}</span>
            <ArrowRight className="size-4" aria-hidden="true" />
          </button>
        ) : null}
      </div>
    </section>
  );
}
