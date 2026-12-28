/**
 * StudioAiAssistHub — tabbed AI assist shell (PicsArt/Canva-class).
 * Connection status · production director · tool tabs · prompt presets · recent chips · tool slot.
 *
 * Layout contract: parent must give a bounded height (flex + min-h-0). This hub is
 * column-flex with one scrollable surface so headers cannot collapse the tool body.
 */
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clapperboard,
  ImageIcon,
  MessageCircle,
  Palette,
  ShieldCheck,
  Settings2,
  TriangleAlert,
  UserRound,
  type LucideIcon,
} from "lucide-react";
import { Suspense, useId, useRef, useState } from "react";

import { STUDIO_EASE, STUDIO_FOCUS_RING } from "../studio-panel-ui";
import { useStudioServerFreeImageStatus } from "../workspace/server-ai-client";

import {
  presetsForAssistTool,
  recentPromptsForTool,
  STUDIO_AI_ASSIST_TOOLS,
  type StudioAiAssistToolId,
  type StudioAiRecentPromptsState,
} from "./studio-ai-assist-ux";
import { planStudioAiExecutionPreflight } from "./studio-ai-execution-preflight";
import { AiAssistHubEntry } from "./assist/AiAssistHubEntry";
import { StudioAgentEntryPanel } from "./StudioAgentEntryPanel";
import { StudioAiProductionLaunchpad } from "./StudioAiProductionLaunchpad";
import type { StudioAiComicDirectorApiClient } from "./studio-ai-comic-director-api";
import type { StudioAgentRouteId } from "./studio-agent-entry";
import type { PageState } from "../project/page-state";

import type { KeyboardEvent as ReactKeyboardEvent, ReactElement, ReactNode } from "react";

import { useT } from "@/shared/lib/i18n";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import { cn } from "@/shared/lib/utils";

import "./studio-ai-status-i18n";

import { reducedMotion } from "@/shared/hooks/use-in-view";

const LazyAiAssistDock = lazyRetry(
  () => import("../ai-assist/AiAssistDock").then((module) => ({ default: module.AiAssistDock })),
  "AiAssistDock",
);

const TOOL_ICONS: Record<StudioAiAssistToolId, LucideIcon> = {
  background: ImageIcon,
  character: UserRound,
  composition: Clapperboard,
  dialogue: MessageCircle,
  palette: Palette,
};

export interface StudioAiAssistHubProps {
  activeTool: StudioAiAssistToolId;
  onToolChange: (tool: StudioAiAssistToolId) => void;
  /** Image BYOK ready */
  imageConfigured: boolean;
  /** Text AI ready (server or BYOK) */
  textConfigured: boolean;
  connectionLabel: string;
  connectionOk: boolean;
  onOpenSettings: () => void;
  onPreloadSettings?: () => void;
  /** Optional provider selector (server AI) */
  providerSlot?: ReactNode;
  recentState: StudioAiRecentPromptsState;
  onApplyPresetPrompt: (tool: StudioAiAssistToolId, prompt: string) => void;
  /** Opens the episode-level script → continuity → batch → QA workflow. */
  onOpenEpisodeProduction?: () => void;
  onPreloadEpisodeProduction?: () => void;
  onOpenScenario?: () => void;
  scenarioDisabled?: boolean;
  scenarioDisabledReason?: string;
  onOpenSuperSuite?: () => void;
  onPreloadSuperSuite?: () => void;
  /** Optional comic director API client for the step-by-step agent loop. */
  directorApi?: StudioAiComicDirectorApiClient;
  /** Optional credit balance hint shown alongside maxCredits cap input. */
  creditBalance?: number | null;
  /** Active canvas page passed to the step-by-step agent loop for storyboard assembly. */
  activePage?: PageState | null;
  /** Settles pending fills and returns the latest active page right before storyboard assembly. */
  onPrepareActivePage?: (expectedPageId: string | null) => PageState | null;
  /** Commits an assembled storyboard page directly onto the active canvas document. */
  onCommitAssembledPage?: (page: PageState, expectedPage: PageState) => boolean | void;
  toolPanel: ReactNode;
  className?: string;
}

export function StudioAiAssistHub({
  activeTool,
  onToolChange,
  imageConfigured,
  textConfigured,
  connectionLabel,
  connectionOk,
  onOpenSettings,
  onPreloadSettings,
  providerSlot,
  recentState,
  onApplyPresetPrompt,
  onOpenEpisodeProduction,
  onPreloadEpisodeProduction,
  onOpenScenario,
  scenarioDisabled,
  scenarioDisabledReason,
  onOpenSuperSuite,
  onPreloadSuperSuite,
  directorApi,
  creditBalance = null,
  activePage = null,
  onPrepareActivePage,
  onCommitAssembledPage,
  toolPanel,
  className,
}: StudioAiAssistHubProps): ReactElement {
  const t = useT();
  const toolPanelRef = useRef<HTMLDivElement>(null);
  const [aiDockOpen, setAiDockOpen] = useState(false);
  const preflightDetailsId = useId();
  const rawTabsId = useId();
  const tabsId = `studio-ai-assist-${rawTabsId.replace(/:/gu, "")}`;
  const toolMeta = STUDIO_AI_ASSIST_TOOLS.find((t) => t.id === activeTool) ?? STUDIO_AI_ASSIST_TOOLS[0]!;
  const presets = presetsForAssistTool(activeTool);
  const recents = recentPromptsForTool(recentState, activeTool, 3);
  // 개인 이미지 키가 없어도 서버 무료 이미지 AI가 준비돼 있으면 배경·장면 이미지는 그 경로로 그린다.
  // 참조 이미지까지 받으면(FLUX.2 klein) 캐릭터 일관성 생성도 그 경로로 그린다(캐릭터 패널과 같은 판단).
  const serverFreeImage = useStudioServerFreeImageStatus();
  const freeImageConfigured = serverFreeImage?.configured === true;
  const freeReferenceImageConfigured = freeImageConfigured && serverFreeImage?.references?.configured === true;
  const executionPreflight = planStudioAiExecutionPreflight({
    activeTool,
    imageConfigured,
    freeImageConfigured,
    freeReferenceImageConfigured,
    textConfigured,
    connectionLabel,
    connectionOk,
  });

  const applyPromptAndRevealToolPanel = (prompt: string) => {
    onApplyPresetPrompt(activeTool, prompt);
    globalThis.requestAnimationFrame(() => {
      toolPanelRef.current?.scrollIntoView({ block: "nearest", behavior: reducedMotion() ? "auto" : "smooth" });
    });
  };

  // 단일 진입에서 열 수 있는 경로만 적는다. 채색·검토 패널은 이 화면에
  // 여는 콜백이 없어 막힌 이유와 함께 보인다. 기존 패널은 그대로 둔다.
  const agentAvailableRouteIds: readonly StudioAgentRouteId[] = [
    ...(onOpenEpisodeProduction ? (["episode-production"] as const) : []),
    ...(onOpenScenario && !scenarioDisabled ? (["comic-director"] as const) : []),
    "background",
    "character",
    "composition",
    "dialogue",
    "palette",
  ];
  const openAgentRoute = (routeId: StudioAgentRouteId, prompt: string) => {
    if (routeId === "episode-production") {
      onOpenEpisodeProduction?.();
      return;
    }
    if (routeId === "comic-director") {
      onOpenScenario?.();
      return;
    }
    if (
      routeId === "background" ||
      routeId === "character" ||
      routeId === "composition" ||
      routeId === "dialogue" ||
      routeId === "palette"
    ) {
      onToolChange(routeId);
      if (prompt) onApplyPresetPrompt(routeId, prompt);
      globalThis.requestAnimationFrame(() => {
        toolPanelRef.current?.scrollIntoView({
          block: "nearest",
          behavior: reducedMotion() ? "auto" : "smooth",
        });
      });
    }
  };

  const toolTabId = (tool: StudioAiAssistToolId) => `${tabsId}-tab-${tool}`;
  const toolPanelId = (tool: StudioAiAssistToolId) => `${tabsId}-panel-${tool}`;
  const handleToolTabKeyDown = (
    event: ReactKeyboardEvent<HTMLButtonElement>,
    tool: StudioAiAssistToolId
  ) => {
    const index = STUDIO_AI_ASSIST_TOOLS.findIndex((item) => item.id === tool);
    if (index < 0) return;
    let nextIndex: number;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") {
      nextIndex = (index + 1) % STUDIO_AI_ASSIST_TOOLS.length;
    } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
      nextIndex =
        (index - 1 + STUDIO_AI_ASSIST_TOOLS.length) %
        STUDIO_AI_ASSIST_TOOLS.length;
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = STUDIO_AI_ASSIST_TOOLS.length - 1;
    } else {
      return;
    }
    event.preventDefault();
    const nextTool = STUDIO_AI_ASSIST_TOOLS[nextIndex]?.id;
    if (!nextTool) return;
    onToolChange(nextTool);
    globalThis.requestAnimationFrame(() => {
      document.getElementById(toolTabId(nextTool))?.focus();
    });
  };

  return (
    <div
      className={cn(
        "pointer-events-auto relative z-[1] isolate flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto overscroll-contain pr-0.5",
        className,
      )}
      data-studio-ai-assist-hub="true"
    >
      {/* Top utility strip — single cohesive header bar */}
      <div className="flex shrink-0 flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={onOpenSettings}
          onMouseEnter={onPreloadSettings}
          onFocus={onPreloadSettings}
          className={cn(
            "flex min-h-11 min-w-0 flex-1 items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left transition-colors",
            STUDIO_EASE,
            STUDIO_FOCUS_RING,
            connectionOk
              ? "border-good/35 bg-good/10 hover:bg-good/15"
              : "border-line bg-panel/50 hover:bg-raised"
          )}
        >
          <span className="flex min-w-0 items-center gap-1.5 text-sm font-semibold text-fg [word-break:keep-all]">
            <Settings2 size={14} className="shrink-0 text-accent" aria-hidden />
            AI 어시스트 설정
          </span>
          <span
            className={cn(
              "inline-flex shrink-0 items-center gap-1 text-xs font-medium",
              connectionOk ? "text-good" : "text-fg-3"
            )}
          >
            {connectionOk ? <CheckCircle2 size={13} aria-hidden /> : null}
            <span className="max-w-[9rem] truncate">{connectionLabel}</span>
            <ChevronRight size={13} aria-hidden />
          </span>
        </button>
      </div>

      <StudioAgentEntryPanel
        context={{
          textConfigured,
          imageConfigured: imageConfigured || freeImageConfigured,
          availableRouteIds: agentAvailableRouteIds,
        }}
        activeTool={activeTool}
        directorApi={directorApi}
        creditBalance={creditBalance}
        activePage={activePage}
        onPrepareActivePage={onPrepareActivePage}
        onCommitAssembledPage={onCommitAssembledPage}
        connectionLabel={connectionLabel}
        connectionOk={connectionOk}
        freeImageConfigured={freeImageConfigured}
        freeReferenceImageConfigured={freeReferenceImageConfigured}
        onOpenRoute={openAgentRoute}
      />

      {onOpenEpisodeProduction ? (
        <button
          type="button"
          onClick={onOpenEpisodeProduction}
          onMouseEnter={onPreloadEpisodeProduction}
          onFocus={onPreloadEpisodeProduction}
          onPointerDown={onPreloadEpisodeProduction}
          data-studio-ai-episode-production-launcher="true"
          className={cn(
            "flex min-h-16 shrink-0 items-center justify-between gap-3 rounded-xl border border-accent/45 bg-accent/10 px-3 py-2.5 text-left transition-colors hover:bg-accent/15",
            STUDIO_EASE,
            STUDIO_FOCUS_RING
          )}
        >
          <span className="flex min-w-0 items-start gap-2.5">
            <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg bg-accent text-on-accent">
              <Clapperboard size={15} aria-hidden />
            </span>
            <span className="min-w-0">
              <strong className="block text-xs font-bold text-fg [word-break:keep-all]">회차 AI 프로덕션</strong>
              <span className="mt-0.5 block text-xs leading-relaxed text-fg-3 [word-break:keep-all]">
                대본 → 연속성 잠금 → 생성 묶음 → 품질 QA
              </span>
            </span>
          </span>
          <ChevronRight size={15} className="shrink-0 text-accent" aria-hidden />
        </button>
      ) : null}

      <StudioAiProductionLaunchpad
        imageConfigured={imageConfigured || freeImageConfigured}
        textConfigured={textConfigured}
        onOpenScenario={onOpenScenario}
        onOpenSuperSuite={onOpenSuperSuite}
        onPreloadSuperSuite={onPreloadSuperSuite}
        scenarioDisabled={scenarioDisabled}
        scenarioDisabledReason={scenarioDisabledReason}
      />

      <details className="group/assist-entry shrink-0 rounded-xl border border-line bg-panel/45">
        <summary
          className={cn(
            "flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 px-3 py-2 text-xs font-bold text-fg [&::-webkit-details-marker]:hidden [word-break:keep-all]",
            STUDIO_FOCUS_RING,
          )}
        >
          <span>AI 보조 도구 · 모델 경로</span>
          <ChevronRight
            size={14}
            className="shrink-0 text-fg-3 transition-transform group-open/assist-entry:rotate-90 motion-reduce:transition-none"
            aria-hidden
          />
        </summary>
        <div className="border-t border-line/70 p-2">
          <AiAssistHubEntry onOpenSettings={onOpenSettings} onPreloadSettings={onPreloadSettings} />
        </div>
      </details>

      <details
        className="group/assist-dock shrink-0 rounded-xl border border-line bg-panel/45"
        onToggle={(event) => setAiDockOpen(event.currentTarget.open)}
      >
        <summary
          className={cn(
            "flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 px-3 py-2 text-xs font-bold text-fg [&::-webkit-details-marker]:hidden [word-break:keep-all]",
            STUDIO_FOCUS_RING,
          )}
        >
          <span>AI 자동 채색 · 선화 · 투시 · 말풍선 도크</span>
          <ChevronRight
            size={14}
            className="shrink-0 text-fg-3 transition-transform group-open/assist-dock:rotate-90 motion-reduce:transition-none"
            aria-hidden
          />
        </summary>
        {aiDockOpen ? (
          <div className="border-t border-line/70 p-2">
            <Suspense fallback={<p className="p-2 text-xs text-fg-3">AI 보조 도크를 불러오고 있어요.</p>}>
              <LazyAiAssistDock />
            </Suspense>
          </div>
        ) : null}
      </details>

      {providerSlot ? <div className="shrink-0">{providerSlot}</div> : null}

      {/* 도구 탭과 실행 폼을 같은 스크롤 영역에 둔다. */}
      <div
        className="flex shrink-0 gap-1 overflow-x-auto pb-0.5 [scrollbar-width:thin]"
        role="tablist"
        aria-label="AI 어시스트 도구"
        aria-orientation="horizontal"
      >
        {STUDIO_AI_ASSIST_TOOLS.map((tool) => {
          const Icon = TOOL_ICONS[tool.id];
          const active = activeTool === tool.id;
          return (
            <button
              key={tool.id}
              type="button"
              role="tab"
              id={toolTabId(tool.id)}
              aria-controls={toolPanelId(tool.id)}
              aria-selected={active}
              tabIndex={active ? 0 : -1}
              title={tool.title}
              onClick={() => onToolChange(tool.id)}
              onKeyDown={(event) => handleToolTabKeyDown(event, tool.id)}
              className={cn(
                "inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full border px-3 py-2 text-xs font-bold transition-colors [word-break:keep-all]",
                STUDIO_EASE,
                STUDIO_FOCUS_RING,
                active
                  ? "border-accent bg-accent text-on-accent shadow-sm"
                  : "border-line bg-card text-fg-3 hover:bg-raised hover:text-fg"
              )}
            >
              <Icon size={14} aria-hidden />
              {tool.shortLabel}
            </button>
          );
        })}
      </div>

      <p className="shrink-0 text-xs leading-snug text-fg-3 [word-break:keep-all]">
        <span className="font-semibold text-fg-2">{toolMeta.label}</span>
        {" · "}
        {toolMeta.title}
        <span className="mt-0.5 block text-fg-3/90">예시 칩을 누르거나 직접 입력 · ⌘/Ctrl+Enter</span>
      </p>

      {/* Local-only disclosure: this describes execution but never calls a model. */}
      <details
        className={cn(
          "group shrink-0 overflow-hidden rounded-xl border",
          executionPreflight.available
            ? "border-line bg-card/75"
            : "border-warn/40 bg-warn/10"
        )}
        data-studio-ai-execution-preflight="true"
        data-execution-ready={executionPreflight.available ? "true" : "false"}
      >
        <summary
          className={cn(
            "flex min-h-11 cursor-pointer list-none items-center gap-2 px-3 py-2 text-left",
            "[&::-webkit-details-marker]:hidden",
            STUDIO_FOCUS_RING
          )}
          aria-controls={preflightDetailsId}
        >
          {executionPreflight.available ? (
            <ShieldCheck size={15} className="shrink-0 text-good" aria-hidden />
          ) : (
            <TriangleAlert size={15} className="shrink-0 text-warn" aria-hidden />
          )}
          <span className="min-w-0 flex-1">
            <span className="block text-xs font-bold text-fg">실행 전 확인</span>
            <span className="block truncate text-xs text-fg-3">
              {executionPreflight.processingRoute}
            </span>
          </span>
          <span
            className={cn(
              "shrink-0 rounded-full border px-2.5 py-0.5 text-xs font-bold",
              executionPreflight.available
                ? "border-accent/30 bg-accent/10 text-accent"
                : "border-warn/35 bg-warn/10 text-warn"
            )}
          >
            {executionPreflight.available
              ? executionPreflight.costCategory
              : t("studio.aiStatus.assistHub.unavailable", "실행 불가")}
          </span>
          <ChevronDown
            size={14}
            className="shrink-0 text-fg-3 transition-transform group-open:rotate-180 motion-reduce:transition-none"
            aria-hidden
          />
        </summary>

        {!executionPreflight.available && executionPreflight.unavailableReason ? (
          <p
            className="mx-3 mb-2 rounded-lg border border-warn/25 bg-warn/10 px-2.5 py-2 text-xs leading-relaxed text-fg-2 [word-break:keep-all]"
            role="alert"
          >
            {executionPreflight.unavailableReason}
          </p>
        ) : null}

        <dl
          id={preflightDetailsId}
          className="grid max-h-56 grid-cols-[5.25rem_minmax(0,1fr)] gap-x-2 gap-y-1.5 overflow-y-auto overscroll-contain border-t border-line/70 px-3 py-2.5 text-xs leading-relaxed"
          data-studio-ai-execution-preflight-details="true"
        >
          <dt className="font-semibold text-fg-3">처리 경로</dt>
          <dd className="min-w-0 text-fg-2">{executionPreflight.processingRoute}</dd>

          <dt className="font-semibold text-fg-3">외부 전송</dt>
          <dd className="min-w-0 text-fg-2">
            {executionPreflight.externalTransfer ? "있음 · " : "없음 · "}
            {executionPreflight.externalTransferLabel}
          </dd>

          <dt className="font-semibold text-fg-3">비용 범주</dt>
          <dd className="min-w-0 font-semibold text-fg-2">
            {executionPreflight.costCategory}
          </dd>

          <dt className="font-semibold text-fg-3">예상 시간</dt>
          <dd className="min-w-0 text-fg-2">
            {executionPreflight.estimatedTimeCategory}
            {" · "}
            {executionPreflight.estimatedTimeLabel}
          </dd>

          <dt className="font-semibold text-fg-3">출력 수</dt>
          <dd className="min-w-0 text-fg-2">{executionPreflight.outputCountLabel}</dd>

          <dt className="font-semibold text-fg-3">{t("studio.aiStatus.assistHub.failurePolicyLabel", "실패 정책")}</dt>
          <dd className="min-w-0 text-fg-2">
            {executionPreflight.fallbackRetryPolicy}
          </dd>

          <dt className="flex items-start gap-1 font-semibold text-fg-3">
            <ShieldCheck size={11} className="mt-0.5 shrink-0 text-good" aria-hidden />
            원본 보호
          </dt>
          <dd className="min-w-0 text-fg-2">
            {executionPreflight.sourceNonDestructivePolicy}
          </dd>
        </dl>
      </details>

      {/* 헤더가 길어져도 실제 도구 높이를 유지하고 Hub에서 함께 스크롤한다. */}
      <div className="pointer-events-auto relative z-[1] flex shrink-0 flex-col gap-2">
        {presets.length > 0 ? (
          <div className="shrink-0">
            <p className="mb-1 text-xs font-semibold text-fg-2">빠른 예시</p>
            <div className="flex flex-wrap gap-1.5">
              {presets.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  title={preset.prompt}
                  onClick={() => applyPromptAndRevealToolPanel(preset.prompt)}
                  className={cn(
                    "min-h-11 rounded-full border border-line bg-card px-3 py-2 text-xs font-semibold text-fg-2 transition-colors [word-break:keep-all]",
                    STUDIO_EASE,
                    STUDIO_FOCUS_RING,
                    "hover:border-accent/45 hover:bg-raised hover:text-fg"
                  )}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>
        ) : null}

        {recents.length > 0 ? (
          <div className="shrink-0">
            <p className="mb-1 text-xs font-semibold text-fg-2">최근 프롬프트</p>
            <div className="flex flex-col gap-1">
              {recents.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  title={prompt}
                  onClick={() => applyPromptAndRevealToolPanel(prompt)}
                  className={cn(
                    "min-h-11 truncate rounded-lg border border-line/70 bg-canvas/40 px-3 py-2 text-left text-xs text-fg-3 transition-colors",
                    STUDIO_FOCUS_RING,
                    "hover:border-accent/40 hover:bg-raised hover:text-fg-2"
                  )}
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        ) : null}

        {/* Active tool panel — primary interactive surface */}
        <div
          ref={toolPanelRef}
          className="min-h-[8rem] shrink-0 pb-1"
          role="tabpanel"
          id={toolPanelId(activeTool)}
          aria-labelledby={toolTabId(activeTool)}
          tabIndex={0}
          data-studio-ai-assist-tool-panel="true"
        >
          {toolPanel}
        </div>
      </div>
    </div>
  );
}
