/**
 * StudioAiSuperSuiteChainBar.tsx
 *
 * AI 슈퍼 스위트 모달 내부 5개 전문 도구(화풍 필터 · 음영 · 프롬프트 증강 · 콘티 디렉터 · 감정 말풍선) 간
 * 단절 없이 작업 문맥을 원클릭으로 이어주는 크로스 탭 창작 체인 브리지 바.
 */
import { ArrowRight, Workflow } from "lucide-react";
import type { ReactElement } from "react";

import { STUDIO_EASE, STUDIO_FOCUS_RING, STUDIO_TOUCH_TARGET } from "../studio-panel-ui";

import type { SuperSuiteChainAction } from "./studio-ai-super-suite-chain";
import type { AiSuperSuiteTab } from "./studio-ai-super-suite-options";

import { cn } from "@/shared/lib/utils";

export interface StudioAiSuperSuiteChainBarProps {
  readonly activeTab: AiSuperSuiteTab;
  readonly actions: readonly SuperSuiteChainAction[];
  readonly lastRelaySummary: string | null;
}

export function StudioAiSuperSuiteChainBar({
  actions,
  lastRelaySummary,
}: StudioAiSuperSuiteChainBarProps): ReactElement | null {
  if (actions.length === 0 && !lastRelaySummary) return null;

  return (
    <div
      data-testid="studio-ai-super-suite-chain-bar"
      className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-raised/70 px-3 py-2 text-xs"
    >
      <div className="flex flex-wrap items-center gap-2 [word-break:keep-all]">
        <span className="inline-flex items-center gap-1.5 font-bold text-fg">
          <Workflow size={13} className="shrink-0 text-accent" aria-hidden="true" />
          크로스 탭 창작 체인
        </span>
        {lastRelaySummary ? (
          <span
            role="status"
            data-testid="super-suite-relay-status"
            className="rounded-full border border-accent/35 bg-accent-soft px-2 py-0.5 font-semibold text-accent"
          >
            {lastRelaySummary}
          </span>
        ) : (
          <span className="text-fg-3">현재 탭 결과물을 다음 공정 탭으로 바로 넘겨 이어 작업해요.</span>
        )}
      </div>

      {actions.length > 0 ? (
        <div className="flex flex-wrap items-center gap-1.5">
          {actions.map((action) => (
            <button
              key={action.id}
              type="button"
              data-testid={action.id}
              onClick={action.onTrigger}
              className={cn(
                "inline-flex items-center gap-1 rounded-lg border border-accent/45 bg-card px-2.5 py-1 text-xs font-bold text-accent hover:bg-accent-soft",
                STUDIO_EASE,
                STUDIO_FOCUS_RING,
                STUDIO_TOUCH_TARGET,
              )}
            >
              <span>{action.label}</span>
              <ArrowRight size={12} aria-hidden="true" />
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
