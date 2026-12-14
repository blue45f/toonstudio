import { ArrowLeft, ArrowRight, CheckCircle2 } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { PARTICIPATION_BUTTON, PARTICIPATION_INPUT, PARTICIPATION_PRIMARY } from "./ParticipationQuestion";
import { ParticipationReceipts } from "./ParticipationReceipts";
import { ParticipationReview } from "./ParticipationReview";
import { toggleParticipationChoice } from "./participation-model";
import { PARTICIPATION_PROBLEM_COPY } from "./participation-problem-copy";
import { TEAM_COLLABORATION_QUESTIONS } from "./team-collaboration-questions";
import { useParticipation } from "./use-participation";

export interface TeamCollaborationFeedbackProps {
  readonly contextNote?: string;
  readonly onSubmitted?: () => void;
}

/** 프로젝트의 원고·계정·초대 정보를 읽지 않고 사용자가 선택한 답변만 접수한다. */
export function TeamCollaborationFeedback({ contextNote, onSubmitted }: TeamCollaborationFeedbackProps = {}) {
  const t = useBilingual("community.participation.team-collaboration");
  const model = useParticipation({ creatorQuestions: TEAM_COLLABORATION_QUESTIONS });
  const [review, setReview] = useState(false);
  const [receiptsOpen, setReceiptsOpen] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const mounted = useRef(false);
  const prevAccepted = useRef(false);
  const id = useId();
  const draft = model.drafts.creator;
  const submission = model.submissions.creator;
  const accepted = submission.phase === "accepted";
  const problem = submission.problem ? PARTICIPATION_PROBLEM_COPY[submission.problem] : null;
  const changeDraft = (update: Parameters<typeof model.updateDraft>[1]) => model.updateDraft("creator", update);
  const changeAnswer = (key: string, value: string | readonly string[]) => {
    changeDraft((previous) => ({ ...previous, answers: { ...previous.answers, [key]: value } }));
  };

  useEffect(() => {
    if (mounted.current) heading.current?.focus();
    mounted.current = true;
  }, [review, accepted]);

  useEffect(() => {
    if (accepted && !prevAccepted.current) {
      onSubmitted?.();
    }
    prevAccepted.current = accepted;
  }, [accepted, onSubmitted]);

  return <section className="min-w-0 space-y-4 text-fg [word-break:keep-all]" aria-labelledby={`${id}-heading`}>
    <header>
      <h3 ref={heading} tabIndex={-1} id={`${id}-heading`} className="text-lg font-bold outline-none">
        {accepted ? t("팀 협업 의견이 접수됐어요", "Your team collaboration feedback was received")
          : review ? t("팀 협업 답변을 확인해 주세요", "Review your team collaboration answers")
            : t("우리 팀의 협업 경험 알려주기", "Share your team's collaboration experience")}
      </h3>
      {!accepted && <>
        {contextNote ? <p className="mt-2 rounded-xl border border-line bg-raised px-3 py-2 text-xs font-semibold leading-5 text-fg">{contextNote}</p> : null}
        <p className="mt-2 text-sm leading-6 text-fg-2">{t(
          "팀 규모와 평소 작업 방식을 알려주시면 제작·검수·인계 기능을 개선하는 데 도움이 돼요. 다섯 질문은 모두 선택이며, 답하지 않아도 제작 기능을 계속 쓸 수 있어요.",
          "Your team size and usual workflow help improve production, review and handoff. All five questions are optional. You can keep using the production tools without answering.",
        )}</p>
        <p className="mt-2 text-xs leading-5 text-fg-2">{t(
          "직접 답한 설문이며 실측 성과와 구분해요. 작성 내용은 화면 메모리에만 남고, 마지막에 동의하고 보내야 서버에 저장돼요. 페이지를 벗어나거나 새로고침하면 초안은 사라져요.",
          "These are self-reported answers, separate from measured results. Drafts stay in this page's memory until you agree and send. Leaving or reloading the page clears the draft.",
        )}</p>
      </>}
    </header>

    {accepted ? <div className="rounded-xl border border-line bg-panel p-4">
      <CheckCircle2 className="size-6 text-good" aria-hidden="true" />
      <p role="status" className="mt-2 text-sm leading-6">{t("서버에서 답변 저장을 확인했어요. 아래 철회증을 보관하면 나중에 답변을 철회할 수 있어요.", "The server confirmed your answers were saved. Keep the receipt below to withdraw them later.")}</p>
      <button type="button" className={`${PARTICIPATION_BUTTON} mt-3`} onClick={() => { model.startFresh("creator"); setReview(false); }}>
        {t("새 의견 작성하기", "Write another response")}
      </button>
    </div> : <>
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-panel p-3">
        <p role="status" className="text-sm text-fg-2">{model.availability === "loading" ? t("접수 서버를 확인하고 있어요…", "Checking the submission service…")
          : model.availability === "available" ? t("서버 접수를 이용할 수 있어요", "The submission service is available")
            : t("접수를 잠시 이용할 수 없어요. 답변 작성은 계속할 수 있어요.", "Submissions are temporarily unavailable. You can keep drafting.")}</p>
        {model.availability === "unavailable" && <button type="button" className={PARTICIPATION_BUTTON} onClick={model.refreshAvailability}>
          {t("서버 상태 다시 확인", "Check service again")}
        </button>}
      </div>

      <form noValidate onSubmit={(event) => { event.preventDefault(); if (review) void model.send("creator"); else setReview(true); }}>
        {review ? <ParticipationReview participantRole="creator" context="collaboration" questions={TEAM_COLLABORATION_QUESTIONS}
          draft={draft} disabled={submission.pending} onChange={changeDraft} /> : <fieldset disabled={submission.pending} className="grid min-w-0 gap-5 sm:grid-cols-2">
          <legend className="sr-only">{t("팀 협업 선택 질문", "Optional team collaboration questions")}</legend>
          {TEAM_COLLABORATION_QUESTIONS.map((question) => {
            const value = draft.answers[question.id];
            const hintId = `${id}-${question.id}-hint`;
            const inputId = `${id}-${question.id}`;
            if (question.kind === "multi") {
              const selected = Array.isArray(value) ? value : [];
              return <fieldset key={question.id} className="min-w-0 sm:col-span-2" aria-describedby={hintId}>
                <legend className="mb-2 text-sm font-semibold">{t(question.ko, question.en)}</legend>
                <div className="grid gap-2 sm:grid-cols-2">
                  {question.options?.map((option) => <label key={option.value} className="flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border border-line bg-card px-3 py-2 text-sm leading-6">
                    <input type="checkbox" name={inputId} value={option.value} checked={selected.includes(option.value)} className="h-5 w-5 shrink-0 accent-accent"
                      onChange={() => changeAnswer(question.id, toggleParticipationChoice(selected, option.value))} />
                    <span>{t(option.ko, option.en)}</span>
                  </label>)}
                </div>
                <p id={hintId} className="mt-2 text-xs leading-5 text-fg-2">{t("여러 개를 고를 수 있어요. ‘아직 주고받지 않아요’를 고르면 다른 선택이 해제돼요.", "Choose all that apply. 'Not exchanging work yet' clears the other choices.")}</p>
              </fieldset>;
            }
            return <div key={question.id} className="min-w-0">
              <label htmlFor={inputId} className="mb-2 block text-sm font-semibold leading-6">{t(question.ko, question.en)}</label>
              <select id={inputId} className={PARTICIPATION_INPUT} value={typeof value === "string" ? value : ""}
                aria-describedby={question.hint ? hintId : undefined} onChange={(event) => changeAnswer(question.id, event.currentTarget.value)}>
                <option value="">{t("답변하지 않음", "Leave unanswered")}</option>
                {question.options?.map((option) => <option key={option.value} value={option.value}>{t(option.ko, option.en)}</option>)}
              </select>
              {question.hint && <p id={hintId} className="mt-2 text-xs leading-5 text-fg-2">{t(question.hint.ko, question.hint.en)}</p>}
            </div>;
          })}
        </fieldset>}

        {problem && <p role="alert" className="mt-4 rounded-xl border border-line bg-raised p-4 text-sm leading-6">{t(problem[0], problem[1])}</p>}
        <div className="mt-5 flex flex-wrap justify-between gap-3 border-t border-line pt-4">
          {review && <button type="button" className={PARTICIPATION_BUTTON} disabled={submission.pending} onClick={() => setReview(false)}>
            <ArrowLeft className="size-4" aria-hidden="true" />{t("답변 수정", "Edit answers")}
          </button>}
          {submission.problem === "conflict" ? <button key="edit-conflict" type="button" className={PARTICIPATION_PRIMARY}
            onClick={() => { model.editAfterConflict("creator"); setReview(false); }}>
            {t("답변을 유지하고 새 번호로 작성", "Keep answers and start a new submission")}
          </button> : <button key="submit" type="submit" className={PARTICIPATION_PRIMARY} disabled={submission.phase === "sending" || (review && model.availability !== "available")}>
            {review ? submission.phase === "sending" ? t("서버 확인 중…", "Waiting for confirmation…")
              : submission.pending ? t("같은 내용으로 재시도", "Retry the same submission")
                : t("동의하고 보내기", "Agree and send") : t("답변 확인", "Review answers")}
            {!review && <ArrowRight className="size-4" aria-hidden="true" />}
          </button>}
        </div>
      </form>
    </>}

    {receiptsOpen || model.receipts.length > 0 || model.receiptStorageFailed ? <ParticipationReceipts receipts={model.receipts}
      storageFailed={model.receiptStorageFailed} onImport={model.addReceipt} onWithdrawn={model.removeReceipt} onBackupConfirmation={model.confirmReceiptBackup} />
      : <button type="button" className={PARTICIPATION_BUTTON} onClick={() => setReceiptsOpen(true)}>{t("이전 접수·철회증 보기", "View previous receipts")}</button>}
  </section>;
}
