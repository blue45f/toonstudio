import { useMemo, useState } from "react";

import type { AssistTokenUsage } from "@/shared/ai/assist/assist-models";

import { assistRequestId, isAssistScriptShortened } from "./assist/assist-script-context";
import type { WebtoonProductionAssistInput } from "./assist/assist-webtoon-production-schemas";

/** 실행 함수가 돌려주는 봉투 가운데 화면에 필요한 부분. */
export interface AssistRunEnvelope<TReport> {
  readonly source: string;
  readonly report: TReport;
  readonly modelUsed: string;
  readonly usage: AssistTokenUsage;
  readonly estimatedCostUsd: number;
  readonly fallbackReason?: string;
}

/** 화면에 보이는 내용이 어디서 왔는지. */
export interface AssistRunStatus {
  /** 지금 AI 결과를 보여 주고 있으면 그 정보, 기본 템플릿이면 null. */
  readonly live: {
    readonly modelUsed: string;
    readonly totalTokens: number;
    readonly estimatedCostUsd: number;
    /** 결과를 받은 뒤 대본이나 설정이 바뀌었는지. 메모나 [ ] 지시를 더한 것은 바뀐 것으로 보지 않는다. */
    readonly outdated: boolean;
    /** 대본이 너무 길어 AI에 일부만 보냈는지. */
    readonly scriptShortened: boolean;
  } | null;
  /** 마지막 실행이 실패했으면 그 이유. */
  readonly failure: { readonly reason: string } | null;
}

export interface AssistTemplateRun<TReport> extends AssistRunStatus {
  readonly report: TReport;
  readonly run: () => Promise<void>;
}

/**
 * 기본 템플릿을 보여 주다가 AI 실행이 성공하면 그 결과로 바꾸는 상태.
 * 실행 함수는 실패해도 템플릿을 담은 봉투를 돌려주므로, 그 봉투를 AI 결과로 다루지 않도록 여기서 가른다.
 * 다시 실행하다 실패하거나 대본이 바뀌어도 앞서 받은 AI 결과는 지우지 않는다.
 * 고른 화풍처럼 결과를 바꾸는 설정은 input에 함께 넣는다. 그래야 설정만 바꿔도 앞 결과가 바뀌기 전 것이라고 알린다.
 */
export function useAssistTemplateRun<TReport, TInput extends WebtoonProductionAssistInput>(
  input: TInput,
  buildTemplate: (input: TInput) => TReport,
  runDirector: (input: TInput) => Promise<AssistRunEnvelope<TReport>>,
): AssistTemplateRun<TReport> {
  const inputId = assistRequestId(input);
  const [liveResult, setLiveResult] = useState<{
    readonly envelope: AssistRunEnvelope<TReport>;
    readonly inputId: string;
    readonly scriptShortened: boolean;
  } | null>(null);
  const [failure, setFailure] = useState<{ readonly reason: string } | null>(null);
  const template = useMemo(() => buildTemplate(input), [buildTemplate, input]);

  const run = async (): Promise<void> => {
    setFailure(null);
    try {
      const envelope = await runDirector(input);
      if (envelope.source === "claude-live") {
        setLiveResult({ envelope, inputId, scriptShortened: isAssistScriptShortened(input.scriptText) });
      } else {
        setFailure({ reason: envelope.fallbackReason ?? "" });
      }
    } catch (error) {
      setFailure({ reason: error instanceof Error ? error.message : "" });
    }
  };

  const envelope = liveResult?.envelope;
  return {
    report: envelope ? envelope.report : template,
    live: envelope
      ? {
          modelUsed: envelope.modelUsed,
          totalTokens: envelope.usage.inputTokens + envelope.usage.outputTokens,
          estimatedCostUsd: envelope.estimatedCostUsd,
          outdated: liveResult.inputId !== inputId,
          scriptShortened: liveResult.scriptShortened,
        }
      : null,
    failure,
    run,
  };
}
