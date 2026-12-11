import { ArrowRight, ChevronDown, ChevronUp, ListChecks } from "lucide-react";
import { useEffect, useMemo, useState, type ReactElement } from "react";

import {
  dispatchPipelineHandoff,
  evaluateProductionPipeline,
  resolveHandoffForStage,
  type StudioPipelineHandoffAction,
  type StudioPipelineWorkSnapshot,
} from "@/shared/architecture/studio-production-pipeline-orchestrator";
import { studioCommandEventBus } from "@/shared/architecture/studio-command-event-bus";
import { featureNodeById } from "@/shared/architecture/studio-feature-graph";
import type {
  CreatorAccountContext,
  CreatorCollaborationMode,
  CreatorRoleUsageGoal,
} from "@/shared/lib/creator-role-workspace-contract";
import type { CreatorExperienceLevel, CreatorRoleId } from "@/shared/lib/creator-role-contract";
import { cn } from "@/shared/lib/utils";

import type { StudioAiContextNote } from "./studio-ai-context-note";
import {
  buildContextualCopilotSteps,
  type StudioCopilotNextStep,
} from "./studio-ai-copilot-router";

export interface AiNextStepCopilotBarProps {
  readonly pathname?: string;
  readonly creatorRole?: CreatorRoleId | null;
  readonly roleLabel?: string | null;
  readonly goals?: readonly CreatorRoleUsageGoal[];
  readonly goalLabels?: readonly string[];
  readonly experienceLevel?: CreatorExperienceLevel | null;
  readonly collaborationMode?: CreatorCollaborationMode | null;
  readonly accountContext?: CreatorAccountContext | null;
  readonly contextNote?: StudioAiContextNote | null;
  readonly defaultCollapsed?: boolean;
  readonly pipelineSnapshot?: StudioPipelineWorkSnapshot;
  readonly onSelectStep?: (step: StudioCopilotNextStep) => void;
  readonly onNavigateRoute?: (route: string) => void;
  readonly className?: string;
}

/**
 * 한 줄 접이식 AI 다음 작업 제안 바.
 * 현재 역할·목표·경로를 바탕으로 지금 상황에서 가장 빠른 다음 1단계를 1클릭으로 실행하게 돕는다.
 */
export function AiNextStepCopilotBar({
  pathname,
  creatorRole = null,
  roleLabel = null,
  goals = [],
  goalLabels = [],
  experienceLevel = null,
  collaborationMode = null,
  accountContext = null,
  contextNote = null,
  defaultCollapsed = false,
  pipelineSnapshot,
  onSelectStep,
  onNavigateRoute,
  className,
}: AiNextStepCopilotBarProps): ReactElement | null {
  const [collapsed, setCollapsed] = useState(defaultCollapsed);
  const pipeline = useMemo(
    () =>
      evaluateProductionPipeline({
        ...pipelineSnapshot,
        currentPath: pipelineSnapshot?.currentPath ?? pathname,
        role: pipelineSnapshot?.role ?? creatorRole,
        roleLabel: pipelineSnapshot?.roleLabel ?? roleLabel,
        goalLabels: pipelineSnapshot?.goalLabels ?? goalLabels,
      }),
    [pipelineSnapshot, pathname, creatorRole, roleLabel, goalLabels],
  );
  const steps = useMemo(
    () =>
      buildContextualCopilotSteps({
        currentPath: pathname,
        role: creatorRole,
        roleLabel,
        goals,
        goalLabels,
        experienceLevel,
        collaborationMode,
        accountContext,
        note: contextNote,
        limit: 3,
      }),
    [
      pathname,
      creatorRole,
      roleLabel,
      goals,
      goalLabels,
      experienceLevel,
      collaborationMode,
      accountContext,
      contextNote,
    ],
  );

  const primary = steps[0] ?? null;
  const alternatives = steps.slice(1);

  useEffect(() => {
    if (!primary) return;
    studioCommandEventBus.emit("copilot:suggestion-changed", {
      suggestionId: primary.recommendation.node.id,
      route: primary.recommendation.node.route,
      label: primary.recommendation.node.titleKo,
      reason: primary.recommendation.reasonKo,
      timestamp: Date.now(),
    });
  }, [primary]);

  if (!primary) return null;

  const primaryNode = primary.recommendation.node;

  const handleRunStep = (step: StudioCopilotNextStep): void => {
    const { node } = step.recommendation;
    const now = Date.now();
    void studioCommandEventBus.dispatchCommand({
      id: `copilot:${node.id}`,
      type: "copilot.next-step",
      label: node.titleKo,
      source: "copilot",
      payload: { route: node.route, prompt: step.compiledPrompt },
      execute: () => {
        studioCommandEventBus.emit("intent:executed", {
          intentId: node.id,
          route: node.route,
          label: node.titleKo,
          source: "copilot",
          prompt: step.compiledPrompt,
          timestamp: now,
        });
        studioCommandEventBus.emit("route:navigate-requested", {
          href: node.route,
          source: "copilot",
          reason: step.recommendation.reasonKo,
          timestamp: now,
        });
        onSelectStep?.(step);
      },
    });
  };

  const handleRunPipelineHandoff = (handoff: StudioPipelineHandoffAction): void => {
    const targetNode = featureNodeById(handoff.featureNodeId) ?? primaryNode;
    dispatchPipelineHandoff(handoff, {
      source: "copilot",
      compiledPrompt: pipeline.compiledPrompt,
      onNavigate: (route) => {
        if (onNavigateRoute) {
          onNavigateRoute(route);
        } else {
          onSelectStep?.({
            recommendation: {
              node: { ...targetNode, route },
              score: 120,
              reasonKo: handoff.summaryKo,
              isFastestNextStep: true,
            },
            compiledPrompt: pipeline.compiledPrompt,
          });
        }
      },
    });
  };

  const handleToggleCollapse = (): void => {
    const nextCollapsed = !collapsed;
    setCollapsed(nextCollapsed);
    if (nextCollapsed) {
      studioCommandEventBus.emit("copilot:dismissed", {
        suggestionId: primaryNode.id,
        timestamp: Date.now(),
      });
    }
  };

  return (
    <aside
      data-testid="ai-next-step-copilot-bar"
      aria-label="AI 다음 작업 제안"
      className={cn(
        "rounded-2xl border border-accent/30 bg-accent-soft/35 px-3 py-2.5 text-fg [word-break:keep-all]",
        className,
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
          <span className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl border border-accent/25 bg-card px-2.5 text-xs font-bold text-accent">
            <ListChecks size={14} aria-hidden="true" />
            <span>지금 상황에 가장 빠른 다음 1단계</span>
          </span>

          <button
            type="button"
            data-testid="ai-copilot-primary-action"
            onClick={() => handleRunStep(primary)}
            className="inline-flex min-h-11 min-w-11 items-center gap-1.5 rounded-xl bg-accent px-3.5 py-2 text-xs font-bold text-on-accent shadow-sm transition-[background-color,transform] duration-150 hover:bg-accent-2 enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            <span>{primaryNode.titleKo}</span>
            <ArrowRight size={14} aria-hidden="true" />
          </button>

          {!collapsed && alternatives.length > 0 ? (
            <div className="flex flex-wrap items-center gap-1.5">
              {alternatives.map((alt) => (
                <button
                  key={alt.recommendation.node.id}
                  type="button"
                  data-testid={`ai-copilot-alt-${alt.recommendation.node.id}`}
                  onClick={() => handleRunStep(alt)}
                  className="inline-flex min-h-11 min-w-11 items-center gap-1 rounded-xl border border-line bg-card px-3 py-1.5 text-xs font-semibold text-fg-2 transition-[border-color,background-color,color,transform] duration-150 hover:border-accent/50 hover:bg-raised hover:text-fg enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                >
                  <span>{alt.recommendation.node.titleKo}</span>
                </button>
              ))}
            </div>
          ) : null}
        </div>

        <button
          type="button"
          data-testid="ai-copilot-collapse-toggle"
          aria-expanded={!collapsed}
          aria-label={collapsed ? "AI 다음 작업 제안 펼치기" : "AI 다음 작업 제안 접기"}
          onClick={handleToggleCollapse}
          className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-1 rounded-xl border border-line bg-card px-2.5 text-xs font-semibold text-fg-2 transition-[background-color,color] duration-150 hover:bg-raised hover:text-fg motion-reduce:transition-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          <span>{collapsed ? "열기" : "접기"}</span>
          {collapsed ? (
            <ChevronDown size={14} aria-hidden="true" />
          ) : (
            <ChevronUp size={14} aria-hidden="true" />
          )}
        </button>
      </div>

      {!collapsed ? (
        <div className="mt-2 space-y-2 border-t border-accent/20 pt-2">
          <div
            data-testid="ai-pipeline-stage-rail"
            className="flex flex-wrap items-center gap-1.5"
          >
            <span className="rounded-lg border border-line bg-card px-2 py-1 text-xs font-semibold text-fg-2 tabular-nums">
              5단계 공정 · {pipeline.progressPercent}%
            </span>
            {pipeline.stages.map((stage) => {
              const isCurrent = stage.definition.id === pipeline.activeStage;
              return (
                <button
                  key={stage.definition.id}
                  type="button"
                  data-testid={`ai-pipeline-stage-${stage.definition.id}`}
                  onClick={() => {
                    const action = resolveHandoffForStage(stage.definition.id) ?? {
                      id: "send-cut-to-3d-stage" as const,
                      fromStage: pipeline.activeStage,
                      toStage: stage.definition.id,
                      labelKo: `${stage.definition.labelKo} 열기`,
                      summaryKo: stage.featureNode?.summaryKo ?? stage.definition.labelKo,
                      route: stage.definition.route,
                      featureNodeId: stage.definition.featureNodeId,
                    };
                    handleRunPipelineHandoff(action);
                  }}
                  title={stage.missingChecks.map((m) => m.labelKo).join(", ") || stage.readinessLabelKo}
                  className={cn(
                    "inline-flex min-h-11 min-w-11 items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition-[border-color,background-color,color,transform] duration-150 enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                    isCurrent
                      ? "border-accent bg-card text-fg"
                      : "border-line bg-card/85 text-fg-2 hover:border-accent/45 hover:bg-raised hover:text-fg",
                  )}
                >
                  <span>{stage.definition.shortLabelKo}</span>
                  <span className="rounded bg-panel px-1.5 py-0.5 text-[11px] font-medium text-fg-3">
                    {stage.readinessLabelKo}
                  </span>
                </button>
              );
            })}
            <button
              type="button"
              data-testid="ai-pipeline-handoff-cta"
              onClick={() => handleRunPipelineHandoff(pipeline.nextHandoff)}
              className="inline-flex min-h-11 min-w-11 items-center gap-1.5 rounded-xl border border-accent/40 bg-card px-3 py-1.5 text-xs font-bold text-accent transition-[border-color,background-color,transform] duration-150 hover:border-accent hover:bg-accent-soft/50 enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              <span>{pipeline.nextHandoff.labelKo}</span>
              <ArrowRight size={13} aria-hidden="true" />
            </button>
          </div>
          <p
            data-testid="ai-pipeline-next-summary"
            className="truncate text-xs font-medium text-fg-2"
          >
            {pipeline.singleLineSummaryKo}
          </p>
          <p
            data-testid="ai-copilot-rationale"
            className="truncate text-xs leading-5 text-fg-3"
          >
            {primary.recommendation.reasonKo} · AI 준비 프롬프트: {primary.compiledPrompt}
          </p>
        </div>
      ) : null}
    </aside>
  );
}

export default AiNextStepCopilotBar;
