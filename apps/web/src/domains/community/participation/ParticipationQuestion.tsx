import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { isParticipationAge, type ParticipationQuestion as Question } from "./participation-questions";
import { numericAnswerValid, selectParticipationAge, toggleParticipationChoice, type ParticipationDraft } from "./participation-model";

export const PARTICIPATION_INPUT = "min-h-11 w-full min-w-0 rounded-xl border border-line bg-card px-3 py-2 text-base text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-60";
export const PARTICIPATION_BUTTON = "inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-xl border border-line bg-card px-4 py-2 text-sm font-semibold text-fg transition-colors hover:bg-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50";
export const PARTICIPATION_PRIMARY = `${PARTICIPATION_BUTTON} border-transparent bg-accent text-on-accent hover:bg-accent/90`;

interface QuestionProps {
  readonly question: Question;
  readonly draft: ParticipationDraft;
  readonly disabled: boolean;
  readonly onChange: (update: (previous: ParticipationDraft) => ParticipationDraft) => void;
}

export function ParticipationQuestion({ question, draft, disabled, onChange }: QuestionProps) {
  const t = useBilingual("community.participation.question");
  const value = question.kind === "age" ? draft.ageGroup : draft.answers[question.id];
  const selected = Array.isArray(value) ? value : [];
  const textValue = typeof value === "string" ? value : "";
  const changeAnswer = (key: string, next: string | readonly string[]) => onChange((previous) => ({ ...previous, answers: { ...previous.answers, [key]: next } }));
  const invalidNumber = question.kind === "number" && !numericAnswerValid(textValue, question.limit ?? 0);

  return (
    <fieldset disabled={disabled} className="min-w-0 space-y-4" aria-labelledby="participation-question-title">
      <legend className="sr-only">{t(question.ko, question.en)}</legend>
      {question.hint && <p id="participation-question-hint" className="text-sm leading-6 text-fg-2">{t(question.hint.ko, question.hint.en)}</p>}
      {question.options && <div className="grid gap-2 sm:grid-cols-2">
        {question.options.map((option) => {
          const checked = question.kind === "multi" ? selected.includes(option.value) : value === option.value;
          return <label key={option.value} className={`flex min-h-14 cursor-pointer items-center gap-3 rounded-xl border px-4 py-3 text-sm leading-6 ${checked ? "border-accent bg-accent/10 text-fg" : "border-line bg-card text-fg"}`}>
            <input type={question.kind === "multi" ? "checkbox" : "radio"} name={question.id} value={option.value} checked={checked}
              className="h-5 w-5 shrink-0 accent-accent" onChange={() => {
                if (question.kind === "age") { const age = option.value; if (isParticipationAge(age)) onChange((previous) => selectParticipationAge(previous, age)); }
                else changeAnswer(question.id, question.kind === "multi" ? toggleParticipationChoice(selected, option.value) : option.value);
              }} />
            <span>{t(option.ko, option.en)}</span>
          </label>;
        })}
      </div>}
      {question.kind === "multi" && <p className="text-sm text-fg-2">{question.options?.some((option) => option.value === "none") ? t("여러 개를 고를 수 있어요. ‘없어요’를 고르면 다른 선택이 해제돼요.", "Select all that apply. Selecting “none” clears the other choices.") : t("여러 개를 고를 수 있어요.", "Select all that apply.")}</p>}
      {question.kind === "number" && <div className="space-y-2">
        <label htmlFor={`answer-${question.id}`} className="block text-sm font-medium">{t("예상 금액 (원, 선택)", "Estimated amount (KRW, optional)")}</label>
        <input id={`answer-${question.id}`} type="text" inputMode="numeric" maxLength={8} value={textValue}
          aria-invalid={invalidNumber || undefined} aria-describedby="participation-number-help" className={PARTICIPATION_INPUT}
          onChange={(event) => changeAnswer(question.id, event.currentTarget.value)} />
        <p id="participation-number-help" role={invalidNumber ? "alert" : undefined} className="text-sm text-fg-2">{t(`0–${(question.limit ?? 0).toLocaleString("ko-KR")}원 사이의 정수로 입력해 주세요.`, `Use a whole number from 0 to ${(question.limit ?? 0).toLocaleString("en-US")} KRW.`)}</p>
      </div>}
      {question.kind === "text" && <div>
        <label htmlFor={`answer-${question.id}`} className="mb-2 block text-sm font-medium">{t("답변 (선택)", "Your answer (optional)")}</label>
        <textarea id={`answer-${question.id}`} rows={5} maxLength={question.limit} value={textValue} className={PARTICIPATION_INPUT}
          aria-describedby={`count-${question.id}`} onChange={(event) => changeAnswer(question.id, event.currentTarget.value)} />
        <p id={`count-${question.id}`} className="mt-1 text-right text-sm text-fg-2">{textValue.length}/{question.limit}</p>
      </div>}
      {[question.other && selected.includes("other") ? question.other : undefined, question.note].filter((extra) => extra !== undefined).map((extra) => {
        const extraValue = draft.answers[extra.id];
        return <div key={extra.id}>
          <label htmlFor={`answer-${extra.id}`} className="mb-2 block text-sm font-medium">{t(extra.label.ko, extra.label.en)}</label>
          <textarea id={`answer-${extra.id}`} rows={3} maxLength={extra.limit} value={typeof extraValue === "string" ? extraValue : ""}
            className={PARTICIPATION_INPUT} onChange={(event) => changeAnswer(extra.id, event.currentTarget.value)} />
        </div>;
      })}
    </fieldset>
  );
}
