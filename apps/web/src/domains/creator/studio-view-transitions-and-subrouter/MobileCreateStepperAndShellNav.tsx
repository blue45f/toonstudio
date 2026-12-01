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
import { useId, useState, type KeyboardEvent } from "react";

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
  resolveRouteTransitionPlan,
  type AppShellId,
  type RouteTransitionPlan,
} from "./view-transition-policy";

export interface MobileCreateLaunchPayload {
  readonly formatId: MobileFormatOptionId;
  readonly starterId: MobileStarterOptionId;
  readonly title: string;
  readonly targetHref: string;
  readonly launchTransitionPlan: RouteTransitionPlan;
}

export interface MobileCreateStepperAndShellNavProps {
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

/**
 * 모바일 장문 스크롤 방지형 3단계 작품 시작 스텝퍼 + 하단 엄지 구역 고정 액션 바.
 *
 * - 1단계(판형 선택, 3개) → 2단계(시작 방식, 3개) → 3단계(요약 + 즉시 열기)
 * - 40개 입력란을 한 화면에 펼치지 않고 URL 단계(`/create/format` → `/create/template` → `/create/launch`)로 분리한다.
 * - 모든 터치 조작 요소는 최소 44px(`min-h-11`)을 보장하고 시맨틱 OKLCH 토큰만 사용한다.
 */
export function MobileCreateStepperAndShellNav({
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
  const titleInputId = useId();
  const [stepId, setStepId] = useState<CreateStepperStepId>(initialStep);
  const [formatId, setFormatId] = useState<MobileFormatOptionId>(initialFormatId);
  const [starterId, setStarterId] = useState<MobileStarterOptionId>(initialStarterId);
  const [workTitle, setWorkTitle] = useState("");
  const [selectedShell, setSelectedShell] = useState<AppShellId>(activeShell);
  const [lastStepPlan, setLastStepPlan] = useState<RouteTransitionPlan | null>(null);
  const [launchedHref, setLaunchedHref] = useState<string | null>(null);

  const currentStepIndex = CREATE_STEPPER_STEPS.findIndex((step) => step.id === stepId);
  const safeIndex = currentStepIndex >= 0 ? currentStepIndex : 0;
  const fallbackStep = CREATE_STEPPER_STEPS[0];
  const currentStep = CREATE_STEPPER_STEPS[safeIndex] ?? fallbackStep;
  const previousStep = safeIndex > 0 ? CREATE_STEPPER_STEPS[safeIndex - 1] : undefined;
  const nextStep = CREATE_STEPPER_STEPS[safeIndex + 1];
  const chosenFormat = findMobileFormatOption(formatId);
  const chosenStarter = findMobileStarterOption(starterId);
  const launchHref = buildMobileCreateLaunchHref({
    formatId,
    starterId,
    title: workTitle,
  });

  const launchTransitionPlan = resolveRouteTransitionPlan({
    fromPath: "/create/launch",
    toPath: launchHref,
    reducedMotion,
    navigationDirection: "push",
  });

  const transitionToStep = (nextStepId: CreateStepperStepId) => {
    if (nextStepId === stepId || !currentStep) return;
    const nextIndex = CREATE_STEPPER_STEPS.findIndex((step) => step.id === nextStepId);
    const targetStep = nextIndex >= 0 ? CREATE_STEPPER_STEPS[nextIndex] : undefined;
    if (!targetStep) return;
    const direction = nextIndex > safeIndex ? "push" : "pop";
    const plan = resolveRouteTransitionPlan({
      fromPath: currentStep.routePath,
      toPath: targetStep.routePath,
      reducedMotion,
      navigationDirection: direction,
    });
    setLastStepPlan(plan);
    void executeDocumentViewTransition(plan, () => {
      setStepId(nextStepId);
    });
    onStepRouteChange?.(targetStep.routePath, plan);
  };

  const handleStepTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (event.key === "ArrowRight") {
      event.preventDefault();
      const next = CREATE_STEPPER_STEPS[(index + 1) % CREATE_STEPPER_STEPS.length];
      if (next) transitionToStep(next.id);
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      const prev =
        CREATE_STEPPER_STEPS[(index - 1 + CREATE_STEPPER_STEPS.length) % CREATE_STEPPER_STEPS.length];
      if (prev) transitionToStep(prev.id);
    } else if (event.key === "Home") {
      event.preventDefault();
      transitionToStep("format");
    } else if (event.key === "End") {
      event.preventDefault();
      transitionToStep("launch");
    }
  };

  const handleOptionArrowNavigation = <T extends string>(
    event: KeyboardEvent<HTMLButtonElement>,
    ids: readonly T[],
    current: T,
    onSelect: (next: T) => void,
  ) => {
    const idx = ids.indexOf(current);
    if (idx < 0 || ids.length === 0) return;
    if (event.key === "ArrowDown" || event.key === "ArrowRight") {
      event.preventDefault();
      const nextValue = ids[(idx + 1) % ids.length];
      if (nextValue !== undefined) onSelect(nextValue);
    } else if (event.key === "ArrowUp" || event.key === "ArrowLeft") {
      event.preventDefault();
      const prevValue = ids[(idx - 1 + ids.length) % ids.length];
      if (prevValue !== undefined) onSelect(prevValue);
    }
  };

  if (!currentStep) return null;

  const handleLaunchClick = () => {
    void executeDocumentViewTransition(launchTransitionPlan, () => {
      setLaunchedHref(launchHref);
    });
    onLaunch?.({
      formatId,
      starterId,
      title: workTitle.trim(),
      targetHref: launchHref,
      launchTransitionPlan,
    });
  };

  return (
    <section
      aria-label="모바일 3단계 작품 시작 스텝퍼"
      className="flex flex-col gap-4 rounded-2xl border border-line bg-panel p-4 text-fg"
    >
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
          <h2 className="text-lg font-semibold text-fg [text-wrap:balance] [word-break:keep-all]">
            {currentStep.label}
          </h2>
          <p className="text-sm text-fg-2 [word-break:keep-all]">{currentStep.subtitle}</p>
        </div>
        {lastStepPlan ? (
          <span
            aria-live="polite"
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
        {CREATE_STEPPER_STEPS.map((step, index) => {
          const active = step.id === currentStep.id;
          const completed = index < safeIndex;
          return (
            <button
              key={step.id}
              type="button"
              role="tab"
              id={`stepper-tab-${step.id}`}
              aria-selected={active}
              aria-controls={`stepper-panel-${step.id}`}
              tabIndex={active ? 0 : -1}
              onClick={() => transitionToStep(step.id)}
              onKeyDown={(event) => handleStepTabKeyDown(event, index)}
              className={`flex min-h-11 items-center justify-center gap-1.5 rounded-lg border px-2 py-2 text-xs font-medium ${INTERACTIVE_TRANSITION} [word-break:keep-all] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-canvas ${
                active
                  ? "border-accent bg-accent text-on-accent"
                  : completed
                    ? "border-line-strong bg-card text-fg"
                    : "border-transparent bg-panel text-fg-2 hover:bg-raised hover:text-fg"
              }`}
            >
              <span className="tabular-nums">{step.stepNumber}.</span>
              <span>{step.label}</span>
            </button>
          );
        })}
      </div>

      {currentStep.id === "format" ? (
        <div
          id="stepper-panel-format"
          role="tabpanel"
          aria-labelledby="stepper-tab-format"
          className="space-y-2"
        >
          <div
            role="radiogroup"
            aria-label="작품 판형 3종"
            className="grid grid-cols-1 gap-2.5 sm:grid-cols-3"
          >
            {MOBILE_FORMAT_OPTIONS.map((option) => {
              const selected = option.id === formatId;
              const Icon = FORMAT_ICONS[option.id];
              return (
                <button
                  key={option.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => setFormatId(option.id)}
                  onKeyDown={(event) =>
                    handleOptionArrowNavigation(
                      event,
                      MOBILE_FORMAT_OPTIONS.map((item) => item.id),
                      option.id,
                      setFormatId,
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
      ) : null}

      {currentStep.id === "template" ? (
        <div
          id="stepper-panel-template"
          role="tabpanel"
          aria-labelledby="stepper-tab-template"
          className="space-y-2"
        >
          <div
            role="radiogroup"
            aria-label="작품 시작 방식 3종"
            className="grid grid-cols-1 gap-2.5 sm:grid-cols-3"
          >
            {MOBILE_STARTER_OPTIONS.map((option) => {
              const selected = option.id === starterId;
              const Icon = STARTER_ICONS[option.id];
              return (
                <button
                  key={option.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => setStarterId(option.id)}
                  onKeyDown={(event) =>
                    handleOptionArrowNavigation(
                      event,
                      MOBILE_STARTER_OPTIONS.map((item) => item.id),
                      option.id,
                      setStarterId,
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
      ) : null}

      {currentStep.id === "launch" ? (
        <div
          id="stepper-panel-launch"
          role="tabpanel"
          aria-labelledby="stepper-tab-launch"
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
      ) : null}

      <div
        data-testid="mobile-thumb-zone-bar"
        className="sticky bottom-0 z-20 flex items-center justify-between gap-2 rounded-2xl border border-line-strong bg-canvas p-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))]"
      >
        {previousStep ? (
          <button
            type="button"
            onClick={() => transitionToStep(previousStep.id)}
            className={`inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-line-strong bg-panel px-4 text-sm font-medium text-fg ${INTERACTIVE_TRANSITION} hover:bg-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent`}
          >
            <ArrowLeft className="size-4" aria-hidden="true" />
            <span>이전</span>
          </button>
        ) : (
          <span className="px-2 text-xs text-fg-3 [word-break:keep-all]">
            엄지 구역 고정 액션 바
          </span>
        )}

        {currentStep.id === "launch" ? (
          <button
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
            type="button"
            data-testid="mobile-stepper-next-cta"
            onClick={() => transitionToStep(nextStep.id)}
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
