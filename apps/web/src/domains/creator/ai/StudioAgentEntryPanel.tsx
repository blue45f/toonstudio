import { ArrowRight, Compass, ListChecks } from "lucide-react";
import { Suspense, useCallback, useState } from "react";

import type { PageState } from "../project/page-state";
import { checkStudioGenerationPrompt } from "./generation-safety";
import type { StudioAiAssistToolId } from "./studio-ai-assist-ux";
import type { StudioAiComicDirectorApiClient } from "./studio-ai-comic-director-api";
import {
  buildStudioAgentRouteStates,
  resolveStudioAgentEntry,
  type StudioAgentEntryContext,
  type StudioAgentRouteId,
} from "./studio-agent-entry";

import { lazyRetry } from "@/shared/lib/lazy-retry";
import { cn } from "@/shared/lib/utils";
import { resolveJosa } from "@/shared/lib/resolve-josa";
import { useApp } from "@/shared/lib/store";

const LazyStudioAgentLoopDrawer = lazyRetry(
  () =>
    import("./agent-loop/StudioAgentLoopDrawer").then((module) => ({
      default: module.StudioAgentLoopDrawer,
    })),
  "StudioAgentLoopDrawer",
);

export interface StudioAgentEntryPanelProps {
  readonly context: StudioAgentEntryContext;
  /** 정해진 경로를 연다. 실행은 그 패널이 맡는다. */
  readonly onOpenRoute: (routeId: StudioAgentRouteId, prompt: string) => void;
  readonly activeTool?: StudioAiAssistToolId;
  readonly directorApi?: StudioAiComicDirectorApiClient;
  readonly creditBalance?: number | null;
  readonly activePage?: PageState | null;
  readonly onPrepareActivePage?: (expectedPageId: string | null) => PageState | null;
  readonly onCommitAssembledPage?: (page: PageState, expectedPage: PageState) => boolean | void;
  readonly connectionLabel?: string;
  readonly connectionOk?: boolean;
  readonly freeImageConfigured?: boolean;
  readonly freeReferenceImageConfigured?: boolean;
  readonly className?: string;
}

/**
 * AI 단일 진입. 한 줄 지시와 경로 칩만 두고, 실행은 기존 패널로 넘긴다.
 * 안전 점검에서 막힌 지시는 보내지 않고 이유와 대안을 보인다.
 * 보조 버튼으로 비파괴 단계별 계획 드로어를 지연 마운트한다.
 */
export function StudioAgentEntryPanel(props: StudioAgentEntryPanelProps) {
  const userId = useApp((state) => state.userId);
  const generation = useApp((state) => state.authGeneration);
  const sessionToken = useApp((state) => state.sessionToken);
  // Historical default "guest" receipts have no reliable owner. Do not adopt them.
  const ownerKey = userId ? `account:${userId}` : "device-guest:scoped";
  const isOwnerCurrent = useCallback(() => {
    const current = useApp.getState();
    return current.userId === userId && current.authGeneration === generation && current.sessionToken === sessionToken;
  }, [userId, generation, sessionToken]);
  // Authentication changes replace the whole working surface, not just its receipt query.
  return <StudioAgentEntryPanelScoped key={`${ownerKey}:${generation}`} {...props}
    ownerKey={ownerKey} isOwnerCurrent={isOwnerCurrent} />;
}

function StudioAgentEntryPanelScoped({
  context,
  onOpenRoute,
  activeTool = "background",
  directorApi,
  creditBalance = null,
  activePage = null,
  onPrepareActivePage,
  onCommitAssembledPage,
  connectionLabel = "연결 상태 미확인",
  connectionOk = context.textConfigured || context.imageConfigured,
  freeImageConfigured = false,
  freeReferenceImageConfigured = false,
  className,
  ownerKey,
  isOwnerCurrent,
}: StudioAgentEntryPanelProps & { readonly ownerKey: string; readonly isOwnerCurrent: () => boolean }) {
  const [prompt, setPrompt] = useState("");
  const [chosenRouteId, setChosenRouteId] = useState<StudioAgentRouteId | null>(null);
  const [planDrawerOpen, setPlanDrawerOpen] = useState(false);
  const states = buildStudioAgentRouteStates(context);
  const resolution = resolveStudioAgentEntry({ prompt, chosenRouteId, context });
  const check = checkStudioGenerationPrompt(prompt);
  const blocked = check.verdict === "blocked";
  const target = resolution.routeState;
  const canOpen = Boolean(target?.available) && !blocked;

  return (
    <section
      aria-label="AI 단일 진입"
      data-testid="studio-agent-entry-panel"
      className={cn("shrink-0 space-y-2 rounded-xl border border-line bg-panel/50 p-3", className)}
    >
      <div className="flex items-center gap-1.5 text-sm font-bold text-fg">
        <Compass size={14} className="text-accent" aria-hidden="true" />
        AI에게 한 줄로
      </div>
      <div className="flex gap-1.5">
        <input
          type="text"
          value={prompt}
          onChange={(event) => setPrompt(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.nativeEvent.isComposing && canOpen && target && isOwnerCurrent()) {
              onOpenRoute(target.route.id, prompt.trim());
            }
          }}
          placeholder="예: 이 컷 채색해 줘, 대사 다듬어 줘"
          aria-label="AI 지시 한 줄"
          className="min-h-11 min-w-0 flex-1 rounded-lg border border-line bg-panel px-2.5 text-xs text-fg outline-none placeholder:text-fg-3 focus:border-accent"
        />
        <button
          type="button"
          disabled={!canOpen || !target}
          onClick={() => target && isOwnerCurrent() && onOpenRoute(target.route.id, prompt.trim())}
          className="inline-flex min-h-11 shrink-0 items-center gap-1 rounded-lg bg-accent px-3 text-xs font-semibold text-on-accent transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {target ? target.route.labelKo : "보내기"}
          <ArrowRight size={13} aria-hidden="true" />
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          disabled={blocked}
          aria-expanded={planDrawerOpen}
          onClick={() => setPlanDrawerOpen((open) => !open)}
          data-testid="studio-agent-plan-preview-button"
          className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-raised px-3 text-xs font-semibold text-fg transition-colors hover:border-accent/45 disabled:cursor-not-allowed disabled:opacity-50 [word-break:keep-all]"
        >
          <ListChecks size={14} className="shrink-0 text-accent" aria-hidden="true" />
          단계별 계획 미리보기
        </button>
      </div>

      <div className="flex flex-wrap gap-1" role="group" aria-label="AI 경로 고르기">
        {states.map((item) => {
          const active = target?.route.id === item.route.id;
          return (
            <button
              key={item.route.id}
              type="button"
              aria-pressed={active}
              title={item.blockedReasonKo ?? item.route.hintKo}
              onClick={() =>
                setChosenRouteId(chosenRouteId === item.route.id ? null : item.route.id)
              }
              className={cn(
                "inline-flex min-h-11 items-center rounded-full px-2.5 text-xs font-semibold transition-colors",
                active
                  ? "bg-accent text-on-accent"
                  : item.available
                    ? "bg-raised text-fg-2 hover:text-fg"
                    : "bg-raised text-fg-3 opacity-60",
              )}
            >
              {item.route.labelKo}
            </button>
          );
        })}
      </div>

      <p aria-live="polite" className="text-xs leading-relaxed text-fg-2 [word-break:keep-all]">
        {blocked
          ? check.findings
              .filter((finding) => finding.severity === "block")
              .map((finding) => `${finding.reasonKo} ${finding.alternativeKo}`)
              .join(" ")
          : resolution.summaryKo}
        {!blocked && resolution.alternative && target && !target.available
          ? resolveJosa` 대신 ${resolution.alternative.route.labelKo}은(는) 열 수 있어요.`
          : null}
      </p>
      <p className="text-xs text-fg-3 [word-break:keep-all]">
        입력은 학습에 쓰지 않아요. 채택한 결과에는 AI 출처 표시가 붙어요.
      </p>

      {planDrawerOpen ? (
        <Suspense
          fallback={
            <p className="rounded-lg border border-line bg-panel px-3 py-2 text-xs text-fg-2 [word-break:keep-all]">
              단계별 계획 화면을 불러오고 있어요.
            </p>
          }
        >
          <LazyStudioAgentLoopDrawer
            prompt={prompt}
            activeTool={activeTool}
            imageConfigured={context.imageConfigured}
            freeImageConfigured={freeImageConfigured}
            freeReferenceImageConfigured={freeReferenceImageConfigured}
            textConfigured={context.textConfigured}
            connectionLabel={connectionLabel}
            connectionOk={connectionOk}
            directorApi={directorApi}
            creditBalance={creditBalance}
            ownerKey={ownerKey}
            isOwnerCurrent={isOwnerCurrent}
            activePage={activePage}
            onPrepareActivePage={onPrepareActivePage}
            onCommitAssembledPage={onCommitAssembledPage}
            onClose={() => setPlanDrawerOpen(false)}
          />
        </Suspense>
      ) : null}
    </section>
  );
}
