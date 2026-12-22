/**
 * 연재 점검 — 고른 항목 하나를 AI로 점검하고, 찾은 컷과 할 일을 보여 준다.
 *
 * AI가 답하기 전에는 무엇을 찾는 항목인지만 알린다. 받은 결과는 원고를 열어 둔 동안 남아서,
 * 창을 닫고 그리다가 다시 열어도 볼 수 있다.
 */
import { Compass, Square, Wand2 } from "lucide-react";
import { useId, useState, type KeyboardEvent, type ReactElement } from "react";

import { STUDIO_EASE, STUDIO_FOCUS_RING } from "../studio-panel-ui";
import { studioWorkbenchTabId, studioWorkbenchTabPanelId, studioWorkbenchTabPanelProps } from "../workspace/workbench-tabs";

import { AssistTaskStatus } from "./assist/AssistTaskStatus";
import { assistRequestId, isAssistScriptShortened } from "./assist/assist-script-context";
import {
  EPISODE_CHECKS,
  type EpisodeCheckFailure,
  type EpisodeCheckId,
  type EpisodeCheckResult,
} from "./assist/assist-webtoon-episodic-doctor";
import { readScriptCuts, replaceCutDialogue } from "./assist/script-cut-lines";
import { useAssistTask } from "./assist/use-assist-task";
import { createOpenDocumentState } from "./open-document-state";
import { StudioAssistResultSource } from "./StudioAssistResultSource";
import { StudioEpisodeCheckReport } from "./StudioEpisodeCheckReport";

import type { WebtoonProductionAssistInput } from "./assist/assist-webtoon-production-schemas";

import { AiRecoveryNotice } from "@/shared/ai/AiRecoveryNotice";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

interface SavedCheck {
  readonly result: EpisodeCheckResult;
  /** 이 결과가 그대로 맞는 요청. AI가 고쳐 쓴 대사를 넣은 대본도 더한다. */
  readonly requestIds: readonly string[];
  readonly scriptShortened: boolean;
}

const useSavedChecks = createOpenDocumentState<Partial<Record<EpisodeCheckId, SavedCheck>>>();

const BUTTON = cn(
  "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg px-3 text-xs font-bold disabled:cursor-not-allowed disabled:opacity-50",
  STUDIO_EASE,
  STUDIO_FOCUS_RING,
);

/** 방향키와 Home, End로 탭을 옮긴다. 초점과 선택을 함께 옮긴다. */
function moveTab(event: KeyboardEvent<HTMLButtonElement>): void {
  const tabs = [...(event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]') ?? [])];
  const current = tabs.indexOf(event.currentTarget);
  const next = { ArrowRight: current + 1, ArrowDown: current + 1, ArrowLeft: current - 1, ArrowUp: current - 1, Home: 0, End: -1 }[event.key];
  if (next === undefined) return;
  event.preventDefault();
  // 스튜디오의 방향키 단축키가 고른 그림까지 옮기지 않게 한다.
  event.stopPropagation();
  const tab = tabs.at(next % tabs.length);
  tab?.focus();
  tab?.click();
}

export interface StudioWebtoonEpisodicDoctorPanelProps {
  readonly assistInput: WebtoonProductionAssistInput;
  /** 할 일을 대본에 메모로 넣는다. */
  readonly onAppendDirectionLine: (line: string) => void;
  /** 고른 컷의 대사를 새 대사로 바꾼다. */
  readonly onReplaceCutDialogue: (cutNumber: number, line: string) => void;
}

export function StudioWebtoonEpisodicDoctorPanel({
  assistInput,
  onAppendDirectionLine,
  onReplaceCutDialogue,
}: StudioWebtoonEpisodicDoctorPanelProps): ReactElement {
  const bt = useBilingual("StudioWebtoonEpisodicDoctorPanel");
  const idPrefix = useId();
  const titleId = useId();
  const task = useAssistTask();
  const [saved, updateSaved] = useSavedChecks(() => ({}));
  const [activeId, setActiveId] = useState<EpisodeCheckId>("reading-flow");
  const [requestedId, setRequestedId] = useState<EpisodeCheckId | null>(null);
  const [failure, setFailure] = useState<EpisodeCheckFailure | null>(null);

  const check = EPISODE_CHECKS.find(({ id }) => id === activeId)!;
  const requestedCheck = EPISODE_CHECKS.find(({ id }) => id === requestedId);
  const script = assistInput.scriptText ?? "";
  const scriptIsEmpty = readScriptCuts(script).length === 0;
  const requestId = assistRequestId(assistInput);
  const active = saved[activeId];

  async function run() {
    setRequestedId(check.id);
    setFailure(null);
    const outcome = await task.start((signal) => check.run(assistInput, signal));
    if (!outcome) return;
    if (!outcome.ok) {
      setFailure(outcome);
      return;
    }
    const scriptShortened = isAssistScriptShortened(script);
    updateSaved((current) => ({ ...current, [check.id]: { result: outcome, requestIds: [requestId], scriptShortened } }));
  }

  function replaceDialogue(cutNumber: number, line: string) {
    // 받은 대사 하나를 넣었다고 나머지 제안까지 낡은 결과로 보이면 안 된다.
    const nextId = assistRequestId({ ...assistInput, scriptText: replaceCutDialogue(script, cutNumber, line) });
    updateSaved((current) => {
      const kept = current[activeId];
      return kept?.requestIds.includes(requestId)
        ? { ...current, [activeId]: { ...kept, requestIds: [...kept.requestIds, nextId] } }
        : current;
    });
    onReplaceCutDialogue(cutNumber, line);
  }

  function statusText(): string {
    if (!requestedCheck) return "";
    const text = task.running
      ? bt("‘{check}’ 점검 중이에요…", "Checking “{check}”…")
      : task.state.status === "stopped"
        ? bt("‘{check}’ 점검을 멈췄어요.", "Stopped checking “{check}”.")
        : failure
          ? bt("‘{check}’ 점검을 마치지 못했어요.", "Could not finish checking “{check}”.")
          : bt("‘{check}’ 점검을 마쳤어요.", "Finished checking “{check}”.");
    return text.replace("{check}", () => bt(...requestedCheck.label));
  }

  function failureText({ code, message }: EpisodeCheckFailure): string {
    // 소셜 로그인은 화면을 새로 연다. 콘티 대본은 메모리에만 있어서 그때 사라진다.
    if (code === "login_required") {
      return bt(
        "로그인하면 무료 AI로 점검할 수 있어요. 로그인하면서 화면이 새로 열리면 콘티 대본이 사라지니, 대본을 먼저 복사해 두세요.",
        "Sign in to run this check with the free AI. Signing in can reload the page and clear this script, so copy it first.",
      );
    }
    if (code === "parse_error") {
      return bt("AI 답에 쓸 내용이 없어요. 다시 시도해 주세요.", "The AI reply had nothing to show. Try again.");
    }
    return message ?? bt(
      "AI에 연결하지 못했어요. 인터넷 연결을 확인하고 다시 시도해 주세요.",
      "Could not reach the AI. Check your internet connection and try again.",
    );
  }

  return (
    <section
      aria-labelledby={titleId}
      data-testid="studio-webtoon-episodic-doctor-panel"
      className="flex flex-col gap-2 rounded-xl border border-line bg-card p-3 text-xs [overflow-wrap:anywhere] [word-break:keep-all]"
    >
      <h4 id={titleId} className="flex items-center gap-1.5 font-bold text-fg">
        <Compass size={14} className="shrink-0 text-accent" aria-hidden />
        {bt("연재 점검", "Episode check")}
      </h4>
      <p className="leading-relaxed text-fg-2">
        {bt(
          "대본 글을 읽고 손볼 필요가 큰 곳부터 최대 네 곳을 알려 드려요. 그림과 독자 반응은 보지 않아요.",
          "Reads your script and points out up to four places, starting with the ones that need work most. It does not look at artwork or reader data.",
        )}
      </p>

      <div role="tablist" aria-label={bt("연재 점검 고르기", "Choose an episode check")} className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
        {EPISODE_CHECKS.map(({ id, label, note }) => {
          const isActive = id === activeId;
          return (
            <button
              key={id}
              id={studioWorkbenchTabId(idPrefix, id)}
              type="button"
              role="tab"
              aria-selected={isActive}
              aria-controls={isActive ? studioWorkbenchTabPanelId(idPrefix, id) : undefined}
              tabIndex={isActive ? 0 : -1}
              data-testid={`episode-check-tab-${id}`}
              onClick={() => setActiveId(id)}
              onKeyDown={moveTab}
              className={cn(
                "flex min-h-11 flex-col items-start gap-0.5 rounded-lg border px-2.5 py-1.5 text-left",
                isActive ? "border-accent bg-accent-soft text-fg" : "border-line bg-raised/40 text-fg-2 hover:bg-raised",
                STUDIO_EASE,
                STUDIO_FOCUS_RING,
              )}
            >
              <span className="font-bold">{bt(...label)}</span>
              <span className={saved[id] ? "font-semibold text-accent" : "text-fg-3"}>
                {saved[id] ? bt("결과 있음", "Result ready") : bt(...note)}
              </span>
            </button>
          );
        })}
      </div>

      <div
        {...studioWorkbenchTabPanelProps(idPrefix, activeId)}
        className={cn("flex flex-col gap-2 rounded-lg border border-line bg-raised/40 p-2.5", STUDIO_FOCUS_RING)}
      >
        <p className="leading-relaxed text-fg">{bt(...check.about)}</p>
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            disabled={task.running || scriptIsEmpty}
            onClick={() => { void run(); }}
            className={cn(BUTTON, "bg-accent text-on-accent hover:bg-accent/90")}
          >
            <Wand2 size={13} aria-hidden />
            {active ? bt("AI로 다시 점검하기", "Check this again with AI") : bt("AI로 이 항목 점검하기", "Check this with AI")}
          </button>
          {task.running ? (
            <button type="button" onClick={task.stop} className={cn(BUTTON, "border border-line bg-card text-fg-2 hover:bg-raised hover:text-fg")}>
              <Square size={12} aria-hidden />
              {bt("점검 멈추기", "Stop checking")}
            </button>
          ) : null}
        </div>
        <AssistTaskStatus
          running={task.running}
          elapsedSeconds={task.elapsedSeconds}
          runningText={statusText()}
          message={statusText()}
          className="text-xs"
        />
        {failure && requestedId === activeId ? (
          <AiRecoveryNotice compact code={failure.code} message={failureText(failure)} onRetry={() => { void run(); }} />
        ) : null}
        <StudioAssistResultSource
          status={{
            live: active
              ? {
                  modelUsed: active.result.modelUsed,
                  totalTokens: active.result.usage.inputTokens + active.result.usage.outputTokens,
                  estimatedCostUsd: active.result.estimatedCostUsd,
                  outdated: !active.requestIds.includes(requestId),
                  scriptShortened: active.scriptShortened,
                }
              : null,
            failure: null,
          }}
          template="none"
          scriptIsEmpty={scriptIsEmpty}
          testId="episode-check-source"
        />
        {active ? (
          <StudioEpisodeCheckReport
            report={active.result.report}
            script={script}
            onAppendNote={onAppendDirectionLine}
            onReplaceDialogue={replaceDialogue}
          />
        ) : null}
      </div>
    </section>
  );
}
