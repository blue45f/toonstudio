import { Command } from "cmdk";
import { ArrowRight, Bot, CornerDownLeft, ShieldAlert, Workflow } from "lucide-react";

import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

import { HANDOFF_EN, INTENT_EN } from "../command-palette-copy-en";
import {
  STUDIO_FEATURE_NODES,
  composeIntentContextPrompt,
  type StudioFeatureNode,
  type StudioIntentRouteMatch,
} from "@/shared/architecture/studio-feature-graph";
import {
  STUDIO_PIPELINE_HANDOFF_ACTIONS,
  type StudioPipelineHandoffAction,
} from "@/shared/architecture/studio-production-pipeline-orchestrator";

import type { NaturalIntentActionCandidate } from "./natural-command-intent-parser";

const QUICK_WORKFLOW_NODE_IDS: readonly string[] = [
  "draw-webtoon-panels",
  "stage-3d-background-character",
  "virtual-studio-meeting",
  "soundproof-focus-booth",
  "credit-subscription-forecast",
  "auto-deadline-preflight",
];

const QUICK_WORKFLOW_NODES: readonly StudioFeatureNode[] = QUICK_WORKFLOW_NODE_IDS
  .map((id) => STUDIO_FEATURE_NODES.find((node) => node.id === id))
  .filter((node): node is StudioFeatureNode => Boolean(node));

export interface CommandPaletteAiIntentSectionProps {
  readonly query: string;
  readonly matches: readonly NaturalIntentActionCandidate[];
  readonly onExecuteIntent: (candidate: NaturalIntentActionCandidate) => void;
}

/**
 * 한 줄 자연어 입력을 오프라인 결정론(필요 시 온디바이스 Gemini Nano 보조) 상위 1~3개 실행 후보로 표시한다.
 */
export function CommandPaletteAiIntentSection({
  query,
  matches,
  onExecuteIntent,
}: CommandPaletteAiIntentSectionProps) {
  const bi = useBilingual("command-palette");
  if (!query || matches.length === 0) return null;

  const hasGuardedItem = matches.some((candidate) => candidate.requiresConfirmation);
  const usedOnDeviceAssist = matches.some((candidate) => candidate.source === "on-device-gemini-nano");

  return (
    <Command.Group
      forceMount
      heading={
        <div
          data-testid="command-palette-ai-intent-heading"
          className="flex items-center justify-between gap-2 px-2 py-1 text-xs font-semibold text-accent [word-break:keep-all]"
        >
          <span className="inline-flex items-center gap-1.5">
            {hasGuardedItem
              ? <ShieldAlert size={13} className="text-warn" aria-hidden="true" />
              : <Bot size={13} aria-hidden="true" />}
            <span>
              {hasGuardedItem
                ? bi("안전 확인 · 삭제·초기화 명령 보호", "Safety check · Destructive command guard")
                : bi("한 줄 바로 실행 · 하고 싶은 일로 실행", "One-line actions · Run what you mean")}
            </span>
            {usedOnDeviceAssist ? (
              <span className="rounded border border-line bg-card px-1.5 py-0.5 text-xs font-medium text-fg-2">
                {bi("온디바이스 보조", "On-device assist")}
              </span>
            ) : null}
          </span>
          <span className="text-xs font-medium text-fg-3 tabular-nums">
            {hasGuardedItem
              ? bi("직접 확인 필요", "Confirm first")
              : formatI18nTemplate(bi("{count}건 · Enter로 실행", "{count} found · Enter to run"), { count: matches.length })}
          </span>
        </div>
      }
    >
      {matches.map((candidate) => {
        const guarded = candidate.requiresConfirmation;
        return (
          <Command.Item
            forceMount
            key={`ai-intent-${candidate.id}`}
            value={`ai-intent-${candidate.id}`}
            onSelect={() => onExecuteIntent(candidate)}
            data-testid={`command-palette-ai-intent-${candidate.id}`}
            data-intent-safety={candidate.safety}
            data-intent-source={candidate.source}
            className={cn(
              "group flex min-h-11 cursor-pointer items-start gap-3 rounded-xl border px-3 py-2 text-sm text-fg transition-[background-color,border-color] duration-150 motion-reduce:transition-none [word-break:keep-all]",
              guarded
                ? "border-warn/45 bg-warn/10 data-[selected=true]:border-warn data-[selected=true]:bg-warn/15"
                : "border-accent/20 bg-accent-soft/25 data-[selected=true]:border-accent/55 data-[selected=true]:bg-accent-soft/55",
            )}
          >
            <div
              className={cn(
                "mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-lg border bg-card",
                guarded ? "border-warn/45 text-warn" : "border-accent/30 text-accent",
              )}
            >
              {guarded ? <ShieldAlert size={14} aria-hidden="true" /> : <Bot size={14} aria-hidden="true" />}
            </div>
            <div className="min-w-0 flex-1 space-y-0.5">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-bold text-fg">{bi(candidate.titleKo, candidate.titleEn)}</span>
                <span
                  className={cn(
                    "rounded-md px-1.5 py-0.5 text-xs font-bold",
                    guarded
                      ? "border border-warn/45 bg-card text-warn"
                      : "bg-accent text-on-accent",
                  )}
                >
                  {bi(candidate.actionLabelKo, candidate.actionLabelEn)}
                </span>
              </div>
              <p className="truncate text-xs text-fg-2">{bi(candidate.summaryKo, candidate.summaryEn)}</p>
            </div>
            {guarded ? (
              <span className="mt-1.5 shrink-0 text-xs font-semibold text-warn">
                {bi("확인", "Check")}
              </span>
            ) : (
              <CornerDownLeft
                size={14}
                aria-hidden="true"
                className="mt-1.5 shrink-0 text-accent opacity-75 group-data-[selected=true]:opacity-100"
              />
            )}
          </Command.Item>
        );
      })}
    </Command.Group>
  );
}

/**
 * 파괴적 명령을 한 줄 실행 바에서 골랐을 때 listbox 바깥에 띄우는 명시적 확인 카드.
 */
export function CommandPaletteConfirmationBanner({
  candidate,
  onConfirm,
  onCancel,
}: {
  readonly candidate: NaturalIntentActionCandidate | null;
  readonly onConfirm: (candidate: NaturalIntentActionCandidate) => void;
  readonly onCancel: () => void;
}) {
  const bi = useBilingual("command-palette");
  if (!candidate) return null;

  const hasSafeManualAction = Boolean(candidate.route || candidate.id === "guarded-clear-search-history");

  return (
    <div
      role="alert"
      data-testid="command-palette-destructive-confirm"
      className="mx-1 my-2 rounded-xl border border-warn/45 bg-warn/10 p-3.5 text-sm text-fg [word-break:keep-all]"
    >
      <div className="flex items-start gap-2.5">
        <ShieldAlert size={18} className="mt-0.5 shrink-0 text-warn" aria-hidden="true" />
        <div className="min-w-0 flex-1 space-y-1">
          <p className="font-semibold text-fg">
            {bi(candidate.titleKo, candidate.titleEn)}
          </p>
          <p className="text-xs leading-5 text-fg-2">
            {bi(
              candidate.confirmationNoteKo ?? candidate.summaryKo,
              candidate.confirmationNoteEn ?? candidate.summaryEn,
            )}
          </p>
        </div>
      </div>
      <div className="mt-3 flex flex-wrap justify-end gap-2">
        <button
          type="button"
          data-testid="command-palette-cancel-destructive"
          onClick={onCancel}
          className="inline-flex min-h-11 items-center justify-center rounded-lg border border-line-strong bg-card px-3.5 text-xs font-semibold text-fg transition-colors duration-150 hover:bg-raised motion-reduce:transition-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          {hasSafeManualAction ? bi("취소", "Cancel") : bi("닫기", "Dismiss")}
        </button>
        {hasSafeManualAction ? (
          <button
            type="button"
            data-testid="command-palette-confirm-destructive"
            onClick={() => onConfirm(candidate)}
            className="inline-flex min-h-11 items-center justify-center rounded-lg bg-accent px-3.5 text-xs font-semibold text-on-accent transition-colors duration-150 hover:bg-accent-2 motion-reduce:transition-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            {bi("확인 후 진행", "Confirm and continue")}
          </button>
        ) : null}
      </div>
    </div>
  );
}

/**
 * 검색어가 비어 있을 때 6대 핵심 워크플로를 1클릭 빠른 실행 칩으로 제공한다.
 */
export function CommandPaletteAiQuickWorkflows({
  onSelectWorkflow,
  onSelectPipelineHandoff,
}: {
  readonly onSelectWorkflow: (match: StudioIntentRouteMatch) => void;
  readonly onSelectPipelineHandoff?: (handoff: StudioPipelineHandoffAction) => void;
}) {
  const bi = useBilingual("command-palette");
  return (
    <div
      data-testid="command-palette-ai-quick-workflows"
      className="space-y-2 px-3 pb-2 pt-1.5 [word-break:keep-all]"
    >
      <div>
        <div className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-accent">
          <Bot size={12} aria-hidden="true" />
          <span>{bi("한 줄 빠른 실행 · 원클릭 작업 흐름", "Quick actions · One-click workflows")}</span>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {QUICK_WORKFLOW_NODES.map((node, index) => (
            <button
              key={node.id}
              type="button"
              data-testid={`command-palette-quick-workflow-${node.id}`}
              onClick={() =>
                onSelectWorkflow({
                  node,
                  score: 140,
                  confidence: 0.99,
                  matchedSignals: [node.titleKo],
                  reasonKo: node.summaryKo,
                  compiledPrompt: composeIntentContextPrompt({
                    basePrompt: node.aiPromptTemplate,
                    intentTitle: node.titleKo,
                  }),
                  nextNode: null,
                })
              }
              className={`min-h-11 min-w-11 items-center gap-1.5 rounded-xl border border-accent/25 bg-card px-3 py-1.5 text-xs font-semibold text-fg transition-[border-color,background-color,transform] duration-150 hover:border-accent hover:bg-accent-soft/40 active:scale-[0.98] motion-reduce:transition-none motion-reduce:active:scale-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
                index < 4 ? "inline-flex" : "hidden sm:inline-flex"
              }`}
            >
              <span>{bi(node.titleKo, INTENT_EN[node.id]?.title ?? node.titleKo)}</span>
              <ArrowRight size={12} className="text-accent" aria-hidden="true" />
            </button>
          ))}
        </div>
      </div>

      {onSelectPipelineHandoff ? (
        <div data-testid="command-palette-pipeline-handoffs">
          <div className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-fg-2">
            <Workflow size={12} className="text-accent" aria-hidden="true" />
            <span>{bi("콘티부터 출고까지 다음 단계로 넘기기", "Move on to the next step, from storyboard to delivery")}</span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {STUDIO_PIPELINE_HANDOFF_ACTIONS.map((handoff) => (
              <button
                key={handoff.id}
                type="button"
                data-testid={`command-palette-handoff-${handoff.id}`}
                onClick={() => onSelectPipelineHandoff(handoff)}
                className="inline-flex min-h-11 min-w-11 items-center gap-1.5 rounded-xl border border-line bg-panel px-2.5 py-1.5 text-xs font-semibold text-fg transition-[border-color,background-color,transform] duration-150 hover:border-accent hover:bg-raised active:scale-[0.98] motion-reduce:transition-none motion-reduce:active:scale-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                <span>{bi(handoff.labelKo, HANDOFF_EN[handoff.id] ?? handoff.labelKo)}</span>
                <ArrowRight size={12} className="text-accent" aria-hidden="true" />
              </button>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}
