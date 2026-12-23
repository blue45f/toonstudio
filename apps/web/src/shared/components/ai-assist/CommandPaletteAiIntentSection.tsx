import { Command } from "cmdk";
import { ArrowRight, CornerDownLeft, Bot, Workflow } from "lucide-react";

import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";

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
  readonly matches: readonly StudioIntentRouteMatch[];
  readonly onExecuteIntent: (match: StudioIntentRouteMatch) => void;
}

/**
 * 검색어가 있을 때 자연어 목표를 서비스 기능 그래프의 1클릭 워크플로로 즉시 연결한다.
 */
export function CommandPaletteAiIntentSection({
  query,
  matches,
  onExecuteIntent,
}: CommandPaletteAiIntentSectionProps) {
  const bi = useBilingual("command-palette");
  if (!query || matches.length === 0) return null;

  return (
    <Command.Group
      forceMount
      heading={
        <div
          data-testid="command-palette-ai-intent-heading"
          className="flex items-center justify-between gap-2 px-2 py-1 text-xs font-semibold text-accent [word-break:keep-all]"
        >
          <span className="inline-flex items-center gap-1.5">
            <Bot size={13} aria-hidden="true" />
            <span>{bi("AI 빠른 실행 · 하고 싶은 일로 찾기", "AI quick actions · Say what you want to do")}</span>
          </span>
          <span className="text-xs font-medium text-fg-3 tabular-nums">
            {formatI18nTemplate(bi("{count}건 · Enter로 실행", "{count} found · Enter to run"), { count: matches.length })}
          </span>
        </div>
      }
    >
      {matches.map((match) => {
        const { node } = match;
        return (
          <Command.Item
            forceMount
            key={`ai-intent-${node.id}`}
            value={`ai-intent-${node.id}`}
            onSelect={() => onExecuteIntent(match)}
            data-testid={`command-palette-ai-intent-${node.id}`}
            className="group flex min-h-11 cursor-pointer items-start gap-3 rounded-xl border border-accent/20 bg-accent-soft/25 px-3 py-2 text-sm text-fg transition-[background-color,border-color] duration-150 data-[selected=true]:border-accent/55 data-[selected=true]:bg-accent-soft/55 motion-reduce:transition-none [word-break:keep-all]"
          >
            <div className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-lg border border-accent/30 bg-card text-accent">
              <Bot size={14} aria-hidden="true" />
            </div>
            <div className="min-w-0 flex-1 space-y-0.5">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-bold text-fg">{bi(node.titleKo, INTENT_EN[node.id]?.title ?? node.titleKo)}</span>
                <span className="rounded-md bg-accent px-1.5 py-0.5 text-[11px] font-bold text-on-accent">
                  {bi(node.actionLabelKo, INTENT_EN[node.id]?.action ?? node.actionLabelKo)}
                </span>
                <span className="rounded border border-line bg-card px-1.5 py-0.5 font-mono text-[11px] text-fg-3">
                  {node.route}
                </span>
              </div>
              <p className="truncate text-xs text-fg-2">{bi(match.reasonKo, INTENT_EN[node.id]?.summary ?? match.reasonKo)}</p>
              <p className="truncate text-[11px] text-fg-3">
                {bi("AI 준비 프롬프트", "Prepared AI prompt")}: {match.compiledPrompt}
              </p>
            </div>
            <CornerDownLeft
              size={14}
              aria-hidden="true"
              className="mt-1.5 shrink-0 text-accent opacity-75 group-data-[selected=true]:opacity-100"
            />
          </Command.Item>
        );
      })}
    </Command.Group>
  );
}

/**
 * 검색어가 비어 있을 때 6대 핵심 워크플로를 1클릭 AI 빠른 실행 칩으로 제공한다.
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
          <span>{bi("AI 빠른 실행 · 원클릭 작업 흐름", "AI quick actions · One-click workflows")}</span>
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
