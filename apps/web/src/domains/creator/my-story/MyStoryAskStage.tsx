import { ArrowLeft, ArrowRight, Check, FastForward, FileText, ListChecks, PenLine, SkipForward } from "lucide-react";
import { useEffect, useId, useRef, type KeyboardEvent } from "react";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { useI18n } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

import { buildContextualInterviewAnswer } from "../ai-quick-blueprint/ai-quick-blueprint-engine";

import {
  myStoryAnswerFor,
  myStoryAnsweredCount,
  myStoryProgress,
  type MyStorySession,
} from "./my-story-interview";
import { myStorySensitiveKindNames } from "./my-story-labels";
import { MY_STORY_ANSWER_MAX_LENGTH, type MyStoryQuestion, type MyStoryTemplate } from "./my-story-model";
import { cleanMyStoryAnswer, detectMyStorySensitiveKinds } from "./my-story-text";

export type MyStorySaveState = "idle" | "saved" | "failed";

export interface MyStoryAskStageProps {
  readonly session: MyStorySession;
  readonly template: MyStoryTemplate;
  readonly question: MyStoryQuestion;
  /** 사용자가 단계를 오간 뒤에만 입력칸으로 초점을 옮긴다(페이지 첫 진입에서는 초점을 빼앗지 않는다). */
  readonly focusOnMount: boolean;
  readonly saveState: MyStorySaveState;
  readonly onAnswer: (text: string) => void;
  readonly onPrev: () => void;
  readonly onNext: () => void;
  readonly onGoto: (step: number) => void;
  readonly onReview: () => void;
  readonly onBackToPick: () => void;
}

/** 2단계 — 질문을 한 번에 하나씩. 이전/다음/건너뛰기와 Ctrl+Enter, 단계 목록으로 오간다. */
export function MyStoryAskStage({
  session,
  template,
  question,
  focusOnMount,
  saveState,
  onAnswer,
  onPrev,
  onNext,
  onGoto,
  onReview,
  onBackToPick,
}: MyStoryAskStageProps) {
  const bt = useBilingual("MyStoryAskStage");
  const lang = useI18n((state) => state.lang);
  const locale = lang.startsWith("ko") ? "ko" : "en";
  const baseId = useId();
  const titleId = `${baseId}-title`;
  const exampleId = `${baseId}-example`;
  const countId = `${baseId}-count`;
  const hintId = `${baseId}-hint`;
  const sensitiveId = `${baseId}-sensitive`;
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (focusOnMount) inputRef.current?.focus();
    // 질문이 바뀔 때(부모가 key로 다시 마운트)만 실행한다.
  }, [focusOnMount]);

  const progress = myStoryProgress(session);
  const answer = myStoryAnswerFor(session, question.slot);
  const blank = cleanMyStoryAnswer(answer) === "";
  const isLast = session.step >= template.questions.length - 1;
  const sensitiveKinds = detectMyStorySensitiveKinds(answer);
  const sensitiveNames = myStorySensitiveKindNames(sensitiveKinds);
  const answeredAny = myStoryAnsweredCount(session) > 0;

  const forwardLabel = isLast
    ? (blank ? bt("건너뛰고 초안 보기", "Skip and see the draft") : bt("초안 보기", "See the draft"))
    : (blank ? bt("건너뛰기", "Skip") : bt("다음", "Next"));

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key !== "Enter" || !(event.ctrlKey || event.metaKey) || event.nativeEvent.isComposing) return;
    event.preventDefault();
    onNext();
  }

  return (
    <section aria-labelledby={titleId} className="space-y-5 break-keep [overflow-wrap:break-word]">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm font-semibold tabular-nums text-fg-2">
          <span className="text-accent">
            {bt(`질문 ${progress.index} / ${progress.total}`, `Question ${progress.index} of ${progress.total}`)}
          </span>
          {" · "}
          {bt(`${progress.answered}개 답함`, `${progress.answered} answered`)}
        </p>
        <button
          type="button"
          onClick={onBackToPick}
          className={buttonClass({ variant: "quiet", size: "sm", className: "min-h-11" })}
        >
          <ArrowLeft size={14} aria-hidden />
          {bt("주제 다시 고르기", "Choose another topic")}
        </button>
      </div>

      <div
        role="progressbar"
        aria-label={bt("답한 질문", "Answered questions")}
        aria-valuemin={0}
        aria-valuemax={progress.total}
        aria-valuenow={progress.answered}
        aria-valuetext={bt(`${progress.total}개 중 ${progress.answered}개 답함`, `${progress.answered} of ${progress.total} answered`)}
        className="h-1.5 w-full overflow-hidden rounded-full bg-raised"
      >
        <div
          className="h-full rounded-full bg-accent transition-[width] duration-200 ease-out motion-reduce:transition-none"
          style={{ width: `${progress.percent}%` }}
        />
      </div>

      <nav aria-label={bt("질문 목록", "Question list")}>
        <ol className="-mx-1 flex flex-nowrap gap-1.5 overflow-x-auto px-1 pb-1 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0 sm:pb-0">
          {template.questions.map((item, index) => {
            const done = cleanMyStoryAnswer(myStoryAnswerFor(session, item.slot)) !== "";
            const current = index === session.step;
            return (
              <li key={item.slot} className="shrink-0">
                <button
                  type="button"
                  onClick={() => onGoto(index)}
                  aria-current={current ? "step" : undefined}
                  className={cn(
                    "inline-flex min-h-11 items-center gap-1.5 rounded-full border px-3 text-xs font-semibold transition-colors",
                    current
                      ? "border-accent bg-accent-soft text-fg"
                      : "border-line bg-panel/40 text-fg-2 hover:border-accent/50",
                  )}
                >
                  {done ? <Check size={12} aria-hidden className="text-accent" /> : <span aria-hidden>{index + 1}</span>}
                  {bt(item.labelKo, item.labelEn)}{" "}
                  <span className="sr-only">
                    {done ? bt("답함", "answered") : bt("아직 비어 있음", "empty")}
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      </nav>

      <div className="space-y-2">
        <h2 id={titleId} className="text-xl font-semibold leading-[1.3] tracking-[-0.02em] text-fg sm:text-2xl">
          {bt(question.promptKo, question.promptEn)}
        </h2>
        <p id={exampleId} className="text-sm leading-[1.6] tracking-[-0.01em] text-fg-2">
          {bt(`예시: ${question.exampleKo}`, `Example: ${question.exampleEn}`)}
        </p>
        <textarea
          ref={inputRef}
          value={answer}
          maxLength={MY_STORY_ANSWER_MAX_LENGTH}
          rows={4}
          onChange={(event) => onAnswer(event.target.value)}
          onKeyDown={onKeyDown}
          aria-labelledby={titleId}
          aria-describedby={[exampleId, countId, hintId, sensitiveKinds.length > 0 ? sensitiveId : null].filter(Boolean).join(" ")}
          className="min-h-32 w-full resize-y rounded-xl border border-line bg-panel px-3 py-2.5 text-base leading-[1.65] text-fg outline-none transition-colors duration-150 focus:border-accent focus:ring-2 focus:ring-accent/30"
        />
        <div
          role="group"
          aria-label={bt("빠른 답변 채우기 도우미", "Quick answer fill helpers")}
          className="flex flex-wrap items-center gap-2 pt-0.5"
        >
          <button
            type="button"
            onClick={() => onAnswer(locale === "ko" ? question.exampleKo : question.exampleEn)}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-panel px-3 py-1.5 text-xs font-medium text-fg-2 transition-colors duration-150 hover:bg-raised hover:text-fg"
          >
            <FileText size={13} strokeWidth={1.5} aria-hidden="true" className="text-accent" />
            {bt("예시 문장 바로 넣기", "Insert example")}
          </button>
          <button
            type="button"
            onClick={() =>
              onAnswer(
                buildContextualInterviewAnswer({
                  slot: question.slot,
                  seedIdea: myStoryAnswerFor(session, "event"),
                  fallbackExampleKo: question.exampleKo,
                  fallbackExampleEn: question.exampleEn,
                  locale,
                }),
              )
            }
            className="inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-accent-soft px-3 py-1.5 text-xs font-semibold text-accent transition-opacity duration-150 hover:opacity-90"
          >
            <PenLine size={13} strokeWidth={1.5} aria-hidden="true" />
            {bt("내 이야기 흐름에 맞춰 자동 추천", "Smart contextual suggestion")}
          </button>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs leading-[1.55] text-fg-3">
          <p id={hintId}>
            {bt(
              "비워 두고 넘어가도 돼요. 빈 칸은 초안에도 빈칸으로 남아요.",
              "You can leave it empty; it stays blank in the draft.",
            )}
            {/* 단축키 안내는 키보드가 있는 기기에만. 손가락으로 쓰는 폰에서는 숨긴다. */}
            <span data-my-story-shortcut-hint="" className="pointer-coarse:hidden">
              {bt(" Ctrl+Enter로도 넘어갈 수 있어요.", " Ctrl+Enter also moves on.")}
            </span>
          </p>
          <p id={countId} className="tabular-nums">{Array.from(answer).length} / {MY_STORY_ANSWER_MAX_LENGTH}</p>
        </div>
        {sensitiveKinds.length > 0 ? (
          <p
            id={sensitiveId}
            role="status"
            className="rounded-xl bg-warn/10 p-3 text-xs leading-[1.6] text-fg"
          >
            {bt(
              `개인 정보처럼 보이는 내용이 있어요 (${sensitiveNames.ko}). 꼭 필요한 게 아니라면 지우거나 호칭으로 바꿔 주세요.`,
              `This looks like personal information (${sensitiveNames.en}). Remove it or use a title instead unless you need it.`,
            )}
          </p>
        ) : null}
      </div>

      <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
        <button
          type="button"
          onClick={onPrev}
          disabled={session.step <= 0}
          className={buttonClass({ variant: "outline", size: "md", className: "min-h-11 justify-center gap-1.5" })}
        >
          <ArrowLeft size={15} strokeWidth={1.5} aria-hidden />
          {bt("이전", "Back")}
        </button>
        <button
          type="button"
          onClick={onNext}
          className={buttonClass({ variant: blank ? "outline" : "solid", size: "md", className: "min-h-11 justify-center gap-1.5" })}
        >
          {forwardLabel}
          {blank ? <SkipForward size={15} strokeWidth={1.5} aria-hidden /> : <ArrowRight size={15} strokeWidth={1.5} aria-hidden />}
        </button>
        <button
          type="button"
          onClick={onReview}
          disabled={!answeredAny}
          className={buttonClass({ variant: "quiet", size: "md", className: "col-span-2 min-h-11 justify-center gap-1.5 sm:col-span-1" })}
        >
          <FastForward size={15} strokeWidth={1.5} aria-hidden />
          {bt("여기까지로 초안 보기", "See the draft so far")}
        </button>
      </div>

      <p
        role={saveState === "failed" ? "status" : undefined}
        className={cn("flex items-center gap-1.5 text-xs", saveState === "failed" ? "text-warn" : "text-fg-3")}
      >
        <ListChecks size={13} aria-hidden />
        {saveState === "failed"
          ? bt(
            "임시 저장에 실패했어요. 브라우저 저장 공간을 확인해 주세요. 이 화면의 내용은 그대로 유지돼요.",
            "Saving the draft failed. Check the browser storage. What is on this screen is kept.",
          )
          : saveState === "saved"
            ? bt("이 기기에 임시 저장됨", "Saved on this device")
            : bt("쓰는 대로 이 기기에 임시 저장돼요", "Saved on this device as you type")}
      </p>
    </section>
  );
}
