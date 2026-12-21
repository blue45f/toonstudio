import { BookOpenCheck, CheckCircle2, ChevronDown, HelpCircle, RotateCcw, XCircle } from "lucide-react";
import { useMemo, useState } from "react";

import { useI18n } from "@/shared/lib/i18n";

import {
  CREATOR_FLASHCARDS_12,
  CREATOR_QUIZZES_12,
  CREATOR_QUIZ_TOPICS,
  type CreatorQuizTopicId,
} from "./creator-interactive-quizzes";

const MOTION =
  "transition-[background-color,border-color,color,transform] duration-150 enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none";
const FOCUS = "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

export interface CreatorInteractiveQuizDeckProps {
  readonly defaultOpen?: boolean;
}

export function CreatorInteractiveQuizDeck({ defaultOpen = false }: CreatorInteractiveQuizDeckProps) {
  const ko = useI18n((state) => state.lang.startsWith("ko"));
  const t = (koText: string, enText: string) => (ko ? koText : enText);
  const [mode, setMode] = useState<"cards" | "quiz">("cards");
  const [topicFilter, setTopicFilter] = useState<"all" | CreatorQuizTopicId>("all");
  const [flippedIds, setFlippedIds] = useState<ReadonlySet<string>>(() => new Set());
  const [answers, setAnswers] = useState<Readonly<Record<string, number>>>({});

  const visibleCards = useMemo(
    () => (topicFilter === "all" ? CREATOR_FLASHCARDS_12 : CREATOR_FLASHCARDS_12.filter((c) => c.topic === topicFilter)),
    [topicFilter],
  );
  const visibleQuizzes = useMemo(
    () => (topicFilter === "all" ? CREATOR_QUIZZES_12 : CREATOR_QUIZZES_12.filter((q) => q.topic === topicFilter)),
    [topicFilter],
  );

  const solvedCount = visibleQuizzes.filter((q) => answers[q.id] !== undefined).length;
  const correctCount = visibleQuizzes.filter((q) => answers[q.id] === q.answerIndex).length;

  function toggleCard(id: string) {
    setFlippedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function resetAll() {
    setFlippedIds(new Set());
    setAnswers({});
  }

  return (
    <details
      open={defaultOpen || undefined}
      data-testid="creator-interactive-quiz-deck"
      className="group rounded-2xl border border-line bg-panel"
    >
      <summary
        className={`flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 px-3.5 py-2.5 text-xs font-semibold text-fg [&::-webkit-details-marker]:hidden [word-break:keep-all] ${FOCUS}`}
      >
        <span className="inline-flex min-w-0 items-center gap-2">
          <BookOpenCheck size={15} aria-hidden="true" className="shrink-0 text-accent" />
          <span>{t("핵심 개념 카드 · 4지선다 퀴즈", "Concept Flashcards & Quiz")}</span>
          <span className="rounded-full bg-accent-soft px-2 py-0.5 font-mono text-xs text-accent tabular-nums">
            {t(
              `카드 ${CREATOR_FLASHCARDS_12.length} · 퀴즈 ${CREATOR_QUIZZES_12.length}`,
              `${CREATOR_FLASHCARDS_12.length} cards · ${CREATOR_QUIZZES_12.length} quiz`,
            )}
          </span>
        </span>
        <ChevronDown
          size={15}
          aria-hidden="true"
          className="shrink-0 text-fg-2 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none"
        />
      </summary>

      <div className="space-y-3 border-t border-line p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex rounded-xl border border-line bg-card p-1" role="group" aria-label={t("학습 방식", "Practice mode")}>
            <button
              type="button"
              data-testid="quiz-mode-cards"
              aria-pressed={mode === "cards"}
              onClick={() => setMode("cards")}
              className={`min-h-11 rounded-lg px-3 text-xs font-semibold [word-break:keep-all] ${MOTION} ${FOCUS} ${
                mode === "cards" ? "bg-accent text-on-accent" : "text-fg-2 hover:bg-panel hover:text-fg"
              }`}
            >
              {t(`카드 (${visibleCards.length})`, `Cards (${visibleCards.length})`)}
            </button>
            <button
              type="button"
              data-testid="quiz-mode-quiz"
              aria-pressed={mode === "quiz"}
              onClick={() => setMode("quiz")}
              className={`min-h-11 rounded-lg px-3 text-xs font-semibold [word-break:keep-all] ${MOTION} ${FOCUS} ${
                mode === "quiz" ? "bg-accent text-on-accent" : "text-fg-2 hover:bg-panel hover:text-fg"
              }`}
            >
              {t(`퀴즈 (${solvedCount}/${visibleQuizzes.length})`, `Quiz (${solvedCount}/${visibleQuizzes.length})`)}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {mode === "quiz" && (
              <span
                data-testid="quiz-score-badge"
                className="rounded-full border border-line bg-card px-3 py-1 font-mono text-xs font-semibold text-fg tabular-nums"
              >
                {t(`정답 ${correctCount}/${visibleQuizzes.length}`, `Score ${correctCount}/${visibleQuizzes.length}`)}
              </span>
            )}
            <button
              type="button"
              data-testid="quiz-reset-btn"
              onClick={resetAll}
              className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-card px-3 text-xs font-semibold text-fg hover:border-accent hover:bg-accent-soft hover:text-accent [word-break:keep-all] ${MOTION} ${FOCUS}`}
            >
              <RotateCcw size={14} aria-hidden="true" />
              <span>{t("초기화", "Reset")}</span>
            </button>
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5" role="group" aria-label={t("주제 필터", "Topic filter")}>
          <button
            type="button"
            aria-pressed={topicFilter === "all"}
            onClick={() => setTopicFilter("all")}
            className={`min-h-11 rounded-full border px-3 text-xs font-semibold [word-break:keep-all] ${MOTION} ${FOCUS} ${
              topicFilter === "all" ? "border-accent bg-accent text-on-accent" : "border-line bg-card text-fg-2 hover:border-accent hover:text-fg"
            }`}
          >
            {t("전체", "All")}
          </button>
          {CREATOR_QUIZ_TOPICS.map((topic) => (
            <button
              key={topic.id}
              type="button"
              aria-pressed={topicFilter === topic.id}
              onClick={() => setTopicFilter(topic.id)}
              className={`min-h-11 rounded-full border px-3 text-xs font-semibold [word-break:keep-all] ${MOTION} ${FOCUS} ${
                topicFilter === topic.id ? "border-accent bg-accent text-on-accent" : "border-line bg-card text-fg-2 hover:border-accent hover:text-fg"
              }`}
            >
              {ko ? topic.labelKo : topic.labelEn}
            </button>
          ))}
        </div>

        {mode === "cards" ? (
          <div data-testid="flashcard-grid" className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {visibleCards.map((card) => {
              const flipped = flippedIds.has(card.id);
              const badge = ko ? card.badgeKo : card.badgeEn;
              const body = flipped ? (ko ? card.backKo : card.backEn) : (ko ? card.frontKo : card.frontEn);
              return (
                <button
                  key={card.id}
                  type="button"
                  data-testid={`flashcard-${card.id}`}
                  aria-pressed={flipped}
                  onClick={() => toggleCard(card.id)}
                  className={`flex min-h-32 w-full flex-col justify-between gap-2 rounded-xl border p-3.5 text-left [word-break:keep-all] ${MOTION} ${FOCUS} ${
                    flipped ? "border-accent bg-accent-soft text-fg" : "border-line bg-card text-fg hover:border-accent"
                  }`}
                >
                  <div className="flex w-full items-center justify-between gap-2">
                    <span className="rounded-full border border-line bg-panel px-2 py-0.5 text-xs font-semibold text-accent">{badge}</span>
                    <span className="text-xs font-medium text-fg-2">
                      {flipped ? t("답안 · 다시 뒤집기", "Answer · flip") : t("질문 · 답 보기", "Prompt · reveal")}
                    </span>
                  </div>
                  <span className="text-sm font-semibold leading-snug text-fg">{body}</span>
                </button>
              );
            })}
          </div>
        ) : (
          <div data-testid="quiz-question-grid" className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            {visibleQuizzes.map((item, idx) => {
              const chosen = answers[item.id];
              const answered = chosen !== undefined;
              const isCorrect = chosen === item.answerIndex;
              const options = ko ? item.optionsKo : item.optionsEn;
              return (
                <article key={item.id} data-testid={`quiz-item-${item.id}`} className="flex min-w-0 flex-col gap-2.5 rounded-xl border border-line bg-card p-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-accent">
                      <HelpCircle size={14} aria-hidden="true" />
                      <span className="font-mono tabular-nums">{String(idx + 1).padStart(2, "0")}</span>
                      <span>{ko ? item.badgeKo : item.badgeEn}</span>
                    </span>
                    {answered && (
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-fg">
                        {isCorrect ? (
                          <CheckCircle2 size={14} aria-hidden="true" className="text-accent" />
                        ) : (
                          <XCircle size={14} aria-hidden="true" className="text-fg-2" />
                        )}
                        <span>{isCorrect ? t("정답", "Correct") : t("다시 확인", "Review")}</span>
                      </span>
                    )}
                  </div>

                  <h4 className="m-0 text-sm font-semibold leading-snug text-fg [word-break:keep-all]">
                    {ko ? item.questionKo : item.questionEn}
                  </h4>

                  <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                    {options.map((opt, optIdx) => {
                      const picked = chosen === optIdx;
                      const correctOpt = answered && optIdx === item.answerIndex;
                      return (
                        <button
                          key={`${item.id}-${optIdx}`}
                          type="button"
                          data-testid={`quiz-opt-${item.id}-${optIdx}`}
                          aria-pressed={picked}
                          onClick={() => setAnswers((prev) => ({ ...prev, [item.id]: optIdx }))}
                          className={`min-h-11 rounded-lg border px-2.5 py-2 text-left text-xs font-medium [word-break:keep-all] ${MOTION} ${FOCUS} ${
                            correctOpt
                              ? "border-accent bg-accent text-on-accent"
                              : picked
                                ? "border-fg bg-panel text-fg"
                                : "border-line bg-panel text-fg-2 hover:border-accent hover:text-fg"
                          }`}
                        >
                          {opt}
                        </button>
                      );
                    })}
                  </div>

                  {answered && (
                    <div className="rounded-lg border border-line bg-panel px-3 py-2 text-xs leading-relaxed text-fg-2 [word-break:keep-all]">
                      {ko ? item.explanationKo : item.explanationEn}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </div>
    </details>
  );
}
