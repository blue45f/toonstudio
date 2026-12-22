/**
 * 콘티 대본을 AI에 보내고 답을 보여 주는 패널. 연재 점검과 이 화로 만들기가 함께 쓴다.
 *
 * AI가 답하기 전에는 무엇을 하는 항목인지만 알린다. 받은 결과는 원고를 열어 둔 동안 남아서,
 * 창을 닫고 그리다가 다시 열어도 볼 수 있다.
 */
import { Square, Wand2, type LucideIcon } from "lucide-react";
import { useId, useState, type KeyboardEvent, type ReactElement } from "react";

import { STUDIO_EASE, STUDIO_FOCUS_RING } from "../studio-panel-ui";
import { studioWorkbenchTabId, studioWorkbenchTabPanelId, studioWorkbenchTabPanelProps } from "../workspace/workbench-tabs";

import { AssistTaskStatus } from "./assist/AssistTaskStatus";
import { assistRequestId, isAssistScriptShortened } from "./assist/assist-script-context";
import { writeCutDirection } from "./assist/script-cut-directions";
import { readScriptCuts, replaceCutDialogue } from "./assist/script-cut-lines";
import { useAssistTask } from "./assist/use-assist-task";
import { createOpenDocumentState } from "./open-document-state";
import { StudioAssistResultSource } from "./StudioAssistResultSource";
import { StudioEpisodeReport } from "./StudioEpisodeReport";

import type { WebtoonProductionAssistInput } from "./assist/assist-webtoon-production-schemas";
import type { EpisodeCopy, EpisodeTaskFailure, EpisodeTaskGroup, EpisodeTaskResult } from "./assist/episode-ai-task";

import { AiRecoveryNotice } from "@/shared/ai/AiRecoveryNotice";
import { getLang } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

/** 화면마다 다른 말. `{item}`은 고른 항목의 이름으로 바뀐다. */
export interface EpisodeAiPanelCopy {
  readonly title: EpisodeCopy;
  readonly intro: EpisodeCopy;
  readonly run: EpisodeCopy;
  readonly runAgain: EpisodeCopy;
  readonly stop: EpisodeCopy;
  readonly running: EpisodeCopy;
  readonly stopped: EpisodeCopy;
  readonly failed: EpisodeCopy;
  readonly finished: EpisodeCopy;
  readonly signIn: EpisodeCopy;
  readonly noCards: EpisodeCopy;
}

export interface EpisodeAiPanelActions {
  readonly assistInput: WebtoonProductionAssistInput;
  /** 할 일을 대본에 메모로 넣는다. */
  readonly onAppendDirectionLine: (line: string) => void;
}

interface SavedResult {
  readonly result: EpisodeTaskResult;
  /** 이 결과가 그대로 맞는 요청. AI가 쓴 대사나 컷을 넣은 대본도 더한다. */
  readonly requestIds: readonly string[];
  readonly scriptShortened: boolean;
}

const useSavedResults = createOpenDocumentState<Readonly<Record<string, SavedResult>>>();

const BUTTON = cn(
  "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg px-[12px] text-xs font-bold disabled:cursor-not-allowed disabled:opacity-50",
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

export function StudioEpisodeAiPanel({
  groups,
  copy,
  icon: Icon,
  panelTestId,
  itemTestId,
  assistInput,
  onAppendDirectionLine,
  onChangeScript,
}: EpisodeAiPanelActions & {
  /** 고를 항목. 묶음이 둘 이상이면 묶음마다 제목을 보여 준다. */
  readonly groups: readonly EpisodeTaskGroup[];
  readonly copy: EpisodeAiPanelCopy;
  readonly icon: LucideIcon;
  readonly panelTestId: string;
  readonly itemTestId: string;
  /** 고친 대본으로 바꾼다. 대사, 새 컷, 연출을 대본에 바로 쓰는 항목이 있는 화면만 준다. */
  readonly onChangeScript?: (nextScript: string) => void;
}): ReactElement {
  const bt = useBilingual("StudioEpisodeAiPanel");
  const idPrefix = useId();
  const titleId = useId();
  const tasks = groups.flatMap((group) => group.tasks);
  const job = useAssistTask();
  const [saved, updateSaved] = useSavedResults(() => ({}));
  const [activeId, setActiveId] = useState(tasks[0]!.id);
  const [requestedId, setRequestedId] = useState<string | null>(null);
  const [failure, setFailure] = useState<EpisodeTaskFailure | null>(null);

  const task = tasks.find(({ id }) => id === activeId)!;
  const requested = tasks.find(({ id }) => id === requestedId);
  const script = assistInput.scriptText ?? "";
  const scriptIsEmpty = readScriptCuts(script).length === 0;
  const requestId = assistRequestId(assistInput);
  const active = saved[activeId];

  async function run() {
    setRequestedId(task.id);
    setFailure(null);
    const outcome = await job.start((signal) => task.run(assistInput, signal));
    if (!outcome) return;
    if (!outcome.ok) {
      setFailure(outcome);
      return;
    }
    const scriptShortened = isAssistScriptShortened(script);
    updateSaved((current) => ({ ...current, [task.id]: { result: outcome, requestIds: [requestId], scriptShortened } }));
  }

  /** 받은 글을 대본에 넣는다. 하나를 넣었다고 나머지 제안까지 낡은 결과로 보이면 안 된다. */
  function putInScript(nextScript: string) {
    const nextId = assistRequestId({ ...assistInput, scriptText: nextScript });
    updateSaved((current) => {
      const kept = current[activeId];
      return kept?.requestIds.includes(requestId)
        ? { ...current, [activeId]: { ...kept, requestIds: [...kept.requestIds, nextId] } }
        : current;
    });
    onChangeScript?.(nextScript);
  }

  function statusText(): string {
    if (!requested) return "";
    const text = job.running ? copy.running
      : job.state.status === "stopped" ? copy.stopped
        : failure ? copy.failed : copy.finished;
    return bt(...text).replace("{item}", () => bt(...requested.label));
  }

  function failureText({ code, message }: EpisodeTaskFailure): string {
    // 소셜 로그인은 화면을 새로 연다. 콘티 대본은 메모리에만 있어서 그때 사라진다.
    if (code === "login_required") return bt(...copy.signIn);
    if (code === "parse_error") {
      return bt("AI 답에 쓸 내용이 없어요. 다시 시도해 주세요.", "The AI reply had nothing to show. Try again.");
    }
    return message ?? bt(
      "AI에 연결하지 못했어요. 인터넷 연결을 확인하고 다시 시도해 주세요.",
      "Could not reach the AI. Check your internet connection and try again.",
    );
  }

  // 상자가 여러 겹이라 옆 여백은 px로 고정한다. rem이면 글자를 키운 좁은 화면에서 여백도 함께 커져 낱말이 중간에서 끊긴다.
  return (
    <section
      aria-labelledby={titleId}
      data-testid={panelTestId}
      className="flex flex-col gap-2 rounded-xl border border-line bg-card px-[12px] py-3 text-xs [overflow-wrap:anywhere] [word-break:keep-all]"
    >
      <h4 id={titleId} className="flex items-center gap-1.5 font-bold text-fg">
        <Icon size={14} className="shrink-0 text-accent" aria-hidden />
        {bt(...copy.title)}
      </h4>
      <p className="leading-relaxed text-fg-2">{bt(...copy.intro)}</p>

      {groups.map((group, groupIndex) => {
        const groupId = `${titleId}-group-${groupIndex}`;
        // Tab 키는 묶음마다 한 번씩 멈춘다. 고른 항목이 없는 묶음에서는 첫 항목에 멈춘다.
        const stopId = group.tasks.some(({ id }) => id === activeId) ? activeId : group.tasks[0]?.id;
        return (
          <div key={groupId} className="flex flex-col gap-1">
            <p id={groupId} className={groups.length > 1 ? "font-semibold text-fg-2" : "sr-only"}>{bt(...group.label)}</p>
            {/* 한 칸의 최소 너비를 글자 크기로 정해, 글자를 키우면 칸 수가 줄고 낱말이 중간에서 끊기지 않는다. 최대 세 칸이다. */}
            <div role="tablist" aria-labelledby={groupId} className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,max(7.25rem,30%)),1fr))] gap-1.5">
              {group.tasks.map(({ id, label, note }) => {
                const isActive = id === activeId;
                return (
                  <button
                    key={id}
                    id={studioWorkbenchTabId(idPrefix, id)}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    aria-controls={isActive ? studioWorkbenchTabPanelId(idPrefix, id) : undefined}
                    tabIndex={id === stopId ? 0 : -1}
                    data-testid={`${itemTestId}-tab-${id}`}
                    onClick={() => setActiveId(id)}
                    onKeyDown={moveTab}
                    className={cn(
                      "flex min-h-11 flex-col items-start gap-0.5 rounded-lg border px-[10px] py-1.5 text-left",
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
          </div>
        );
      })}

      <div
        {...studioWorkbenchTabPanelProps(idPrefix, activeId)}
        className={cn("flex flex-col gap-2 rounded-lg border border-line bg-raised/40 px-[10px] py-2.5", STUDIO_FOCUS_RING)}
      >
        <p className="leading-relaxed text-fg">{bt(...task.about)}</p>
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            disabled={job.running || scriptIsEmpty}
            onClick={() => { void run(); }}
            className={cn(BUTTON, "bg-accent text-on-accent hover:bg-accent/90")}
          >
            <Wand2 size={13} aria-hidden />
            {bt(...(active ? copy.runAgain : copy.run))}
          </button>
          {job.running ? (
            <button type="button" onClick={job.stop} className={cn(BUTTON, "border border-line bg-card text-fg-2 hover:bg-raised hover:text-fg")}>
              <Square size={12} aria-hidden />
              {bt(...copy.stop)}
            </button>
          ) : null}
        </div>
        <AssistTaskStatus
          running={job.running}
          elapsedSeconds={job.elapsedSeconds}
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
          testId={`${itemTestId}-source`}
        />
        {active ? (
          <StudioEpisodeReport
            report={active.result.report}
            noCards={copy.noCards}
            script={script}
            onAppendNote={onAppendDirectionLine}
            onAppendCut={(cut) => putInScript([script.trim(), cut].filter(Boolean).join("\n"))}
            onReplaceDialogue={(cutNumber, line) => putInScript(replaceCutDialogue(script, cutNumber, line))}
            onDirectCut={(cutNumber, direction) =>
              putInScript(writeCutDirection(script, cutNumber, direction, getLang() === "ko" ? "ko" : "en"))}
          />
        ) : null}
      </div>
    </section>
  );
}
