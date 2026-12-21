import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, BookOpen, CheckCircle2, Mail, PenLine, Share2, Users } from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";

import { Container } from "@/shared/components/container";
import { SurfaceTelemetryAudioHud } from "@/shared/components/SurfaceTelemetryAudioHud";
import { ShareDialog } from "@/shared/components/share-dialog";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useDocumentTitle } from "@/shared/seo/use-document-title";

import { questionsFor } from "./participation-questions";
import { numericAnswerValid, skipParticipationQuestion } from "./participation-model";
import { ParticipationQuestion, PARTICIPATION_BUTTON, PARTICIPATION_PRIMARY } from "./ParticipationQuestion";
import { ParticipationReview } from "./ParticipationReview";
import { ParticipationReceipts } from "./ParticipationReceipts";
import { TeamPilotDemandSection } from "./TeamPilotDemandSection";
import { useParticipation } from "./use-participation";
import { PARTICIPATION_PROBLEM_COPY } from "./participation-problem-copy";

const ROLE_CARDS = [
  { role: "reader", icon: BookOpen, ko: "독자로 참여하기", en: "Participate as a reader", detailKo: "읽고 싶은 작품과 독서 경험을 10단계로 나눠요.", detailEn: "Share the work you want and your reading experience in 10 steps." },
  { role: "creator", icon: PenLine, ko: "작가로 참여하기", en: "Participate as a creator", detailKo: "창작 환경과 다음 시즌 계획을 9단계로 나눠요.", detailEn: "Share your creative needs and next-season plans in 9 steps." },
  { role: "updates", icon: Mail, ko: "소식만 받기", en: "Get updates only", detailKo: "설문 없이 이메일로 참여 안내를 신청해요.", detailEn: "Sign up for participation updates by email, without a survey." },
] as const;

export function CommunityParticipationPage() {
  const t = useBilingual("community.participation.page");
  useDocumentTitle(t("참여 제안 · 툰스튜디오", "Participation · ToonStudio"));
  const [searchParams, setSearchParams] = useSearchParams();
  const focusParam = searchParams.get("focus");
  const [teamFocusOpen, setTeamFocusOpen] = useState(() => focusParam === "team");
  const model = useParticipation();
  const { setActiveRole } = model;
  const role = model.activeRole;
  const draft = role ? model.drafts[role] : null;
  const submission = role ? model.submissions[role] : null;
  const questions = role ? questionsFor(role) : [];
  const question = draft ? questions[draft.step] : undefined;
  const review = role === "updates" || question?.kind === "review";
  const heading = useRef<HTMLHeadingElement>(null);
  const step = draft?.step ?? 0;
  const accepted = submission?.phase === "accepted";
  useEffect(() => {
    if (focusParam === "team") {
      setTeamFocusOpen(true);
      setActiveRole(null);
    }
  }, [focusParam, setActiveRole]);
  useEffect(() => { if (role) heading.current?.focus(); }, [role, step, accepted]);
  const openTeamFocus = () => {
    model.setActiveRole(null);
    setTeamFocusOpen(true);
    const next = new URLSearchParams(searchParams);
    next.set("focus", "team");
    setSearchParams(next, { replace: true });
  };
  const closeTeamFocus = () => {
    setTeamFocusOpen(false);
    if (searchParams.get("focus") === "team") {
      const next = new URLSearchParams(searchParams);
      next.delete("focus");
      setSearchParams(next, { replace: true });
    }
  };
  const problem = submission?.problem ? PARTICIPATION_PROBLEM_COPY[submission.problem] : null;
  const changeDraft = (update: Parameters<typeof model.updateDraft>[1]) => { if (role) model.updateDraft(role, update); };
  const next = () => {
    if (!role || !draft || !question) return;
    const value = draft.answers[question.id];
    if (question.kind === "number" && typeof value === "string" && !numericAnswerValid(value, question.limit ?? 0)) return;
    model.updateDraft(role, (previous) => ({ ...previous, step: Math.min(previous.step + 1, questions.length - 1) }));
  };

  return <Container size="standard" className="py-6 text-fg [word-break:keep-all] sm:py-10">
    <header className="mb-6 max-w-3xl">
      <div className="mb-4 flex flex-wrap gap-2">
        <Link to="/community" className={PARTICIPATION_BUTTON}><ArrowLeft size={16} aria-hidden="true" />{t("커뮤니티", "Community")}</Link>
        <ShareDialog payload={{ title: t("툰스튜디오 참여 제안", "Participate in ToonStudio"), text: t("독자와 작가의 경험으로 다음 참여 공간을 함께 준비해요.", "Help shape a participation space with your experiences as a reader or creator."), url: "https://www.toonstudio.cloud/community/participate" }}
          trigger={<button type="button" className={PARTICIPATION_BUTTON}><Share2 size={16} aria-hidden="true" />{t("참여 페이지 공유", "Share participation page")}</button>} />
      </div>
      <p className="text-sm font-semibold text-accent">{t("함께 만드는 다음 이야기", "Help shape the next story")}</p>
      <h1 className="mt-2 text-3xl font-bold tracking-tight sm:text-4xl">{t("당신의 경험을 들려주세요", "Tell us about your experience")}</h1>
      <p className="mt-3 text-sm leading-6 text-fg-2">{t("모든 질문은 건너뛸 수 있으며 직접 보내기 전에는 이 화면 메모리에만 보관돼요(새로고침 시 초기화).", "Every question can be skipped; drafts stay in page memory only until you submit.")}</p>
    </header>

    <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-raised/50 px-4 py-3">
      <p role="status" className="text-sm">{model.availability === "loading" ? t("접수 서버를 확인하고 있어요…", "Checking the submission service…") : model.availability === "available" ? t("서버 접수를 이용할 수 있어요", "The submission service is available") : t("접수를 잠시 이용할 수 없어요. 답변 작성은 계속할 수 있어요.", "Submissions are temporarily unavailable. You can keep drafting your answers.")}</p>
      {model.availability === "unavailable" && <button type="button" className={PARTICIPATION_BUTTON} onClick={model.refreshAvailability}>{t("서버 상태 다시 확인", "Check service again")}</button>}
    </div>

    <SurfaceTelemetryAudioHud
      testId="community-participation-telemetry-hud"
      audioButtonTestId="community-participation-audio-btn"
      locale={t("ko", "en") === "en" ? "en" : "ko"}
      className="mb-6"
      title={t("참여 트랙·철회증 현황", "Participation tracks & receipts")}
      summaryBadge={model.availability === "available" ? t("접수 가능", "Online") : t("확인 필요", "Standby")}
      segments={[
        { id: "tracks", label: t("참여 경로", "Open tracks"), value: 4, tone: "accent" },
        { id: "drafts", label: t("작성 중", "Active drafts"), value: (["reader", "creator", "updates"] as const).filter((r) => model.drafts[r].step > 0 || model.submissions[r].pending).length, tone: "cool" },
        { id: "receipts", label: t("보관 철회증", "Saved receipts"), value: model.receipts.length, tone: "good" },
      ]}
    />

    {!role && !teamFocusOpen && <section className="grid gap-4 md:grid-cols-2 lg:grid-cols-4" aria-label={t("참여 방식 선택", "Choose how to participate")}>
      {ROLE_CARDS.map(({ role: cardRole, icon: Icon, ko, en, detailKo, detailEn }) => <article key={cardRole} className="flex flex-col rounded-2xl border border-line bg-card p-5">
        <Icon size={26} className="text-accent" aria-hidden="true" />
        <h2 className="mt-4 text-lg font-semibold">{t(ko, en)}</h2>
        <p className="mt-2 flex-1 text-sm leading-6 text-fg-2">{t(detailKo, detailEn)}</p>
        <button type="button" className={`${PARTICIPATION_PRIMARY} mt-5 w-full`} onClick={() => model.setActiveRole(cardRole)}>{t(ko, en)}</button>
        {(model.drafts[cardRole].step > 0 || model.submissions[cardRole].pending) && <p className="mt-2 text-sm text-fg-2">{t("작성 중인 내용이 있어요", "You have a draft here")}</p>}
      </article>)}
      <article className="flex flex-col rounded-2xl border border-accent/45 bg-card p-5">
        <Users size={26} className="text-accent" aria-hidden="true" />
        <h2 className="mt-4 text-lg font-semibold">{t("제작팀 협업·파일럿", "Team pilot & workflow")}</h2>
        <p className="mt-2 flex-1 text-sm leading-6 text-fg-2">{t("함께 일하는 팀 규모, 검수·인계 병목, 2주 파일럿 의향을 30초 안에 남겨요.", "Share your team size, review bottlenecks, and 2-week pilot intent in 30 seconds.")}</p>
        <button type="button" data-testid="participation-open-team-focus" className={`${PARTICIPATION_PRIMARY} mt-5 w-full`} onClick={openTeamFocus}>{t("제작팀 수요 남기기", "Share team demand")}</button>
      </article>
    </section>}

    {!role && teamFocusOpen && <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm font-semibold text-fg-2">{t("제작팀 협업·2주 파일럿 수요", "Team collaboration & 2-week pilot demand")}</p>
        <button type="button" className={PARTICIPATION_BUTTON} onClick={closeTeamFocus}>{t("닫고 다른 참여 보기", "Close and choose another")}</button>
      </div>
      <TeamPilotDemandSection id="community-team-pilot-demand" defaultExpanded />
    </div>}

    {role && draft && submission && <section className="mx-auto max-w-3xl rounded-2xl border border-line bg-card p-4 sm:p-7" aria-labelledby="participation-question-title">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm font-semibold text-fg-2">{role === "reader" ? t("독자 참여", "Reader participation") : role === "creator" ? t("작가 참여", "Creator participation") : t("소식 신청", "Updates signup")}</p>
        <button type="button" className={PARTICIPATION_BUTTON} onClick={() => model.setActiveRole(null)}>{t("닫고 다른 참여 보기", "Close and choose another")}</button>
      </div>
      {accepted ? <div className="space-y-4 py-4">
        <CheckCircle2 className="text-accent" size={36} aria-hidden="true" />
        <h2 ref={heading} tabIndex={-1} id="participation-question-title" className="text-2xl font-semibold outline-none">{t("서버에서 접수를 확인했어요", "The server confirmed your submission")}</h2>
        <p className="text-sm leading-6 text-fg-2">{t("참여해 주셔서 고마워요. 아래에서 철회증을 내려받아 보관할 수 있어요.", "Thank you for participating. Download your receipt below so you can withdraw later.")}</p>
        <button type="button" className={PARTICIPATION_BUTTON} onClick={() => model.startFresh(role)}>{t("새 참여 작성하기", "Start another submission")}</button>
      </div> : <>
        {role !== "updates" && <div className="mb-5">
          <p className="mb-2 text-sm font-medium tabular-nums">{step + 1}/{questions.length} {t("단계", "steps")}</p>
          <progress className="h-2 w-full accent-accent" max={questions.length} value={step + 1} aria-label={t("참여 설문 진행", "Survey progress")} />
        </div>}
        <h2 ref={heading} tabIndex={-1} id="participation-question-title" className="mb-5 text-xl font-semibold leading-8 outline-none sm:text-2xl">{role === "updates" ? t("설문 없이 소식을 신청하세요", "Sign up for updates without a survey") : question ? t(question.ko, question.en) : ""}</h2>
        <form noValidate onSubmit={(event) => { event.preventDefault(); if (review) void model.send(role); else next(); }}>
          {review ? <ParticipationReview participantRole={role} draft={draft} disabled={submission.pending} onChange={changeDraft} /> : question && <ParticipationQuestion question={question} draft={draft} disabled={submission.pending} onChange={changeDraft} />}
          {problem && <p role="alert" className="mt-5 rounded-xl border border-line bg-raised p-4 text-sm leading-6">{t(problem[0], problem[1])}</p>}
          <div className="mt-6 flex flex-wrap justify-between gap-3 border-t border-line pt-5">
            <div className="flex flex-wrap gap-2">
              {role !== "updates" && <button type="button" className={PARTICIPATION_BUTTON} disabled={step === 0 || submission.pending}
                onClick={() => changeDraft((previous) => ({ ...previous, step: Math.max(0, previous.step - 1) }))}><ArrowLeft size={16} aria-hidden="true" />{t("이전", "Back")}</button>}
              {!review && <button type="button" className={PARTICIPATION_BUTTON} disabled={submission.pending} onClick={() => changeDraft((previous) => skipParticipationQuestion(role, previous))}>{t("이 질문 건너뛰기", "Skip this question")}</button>}
            </div>
            {submission.problem === "conflict" ? <button key="edit-conflict" type="button" className={PARTICIPATION_PRIMARY}
              onClick={() => { model.editAfterConflict(role); heading.current?.focus(); }}>
              {t("답변을 유지하고 새 번호로 작성", "Keep answers and start a new submission")}
            </button> : <button key="submit" type="submit" className={PARTICIPATION_PRIMARY} disabled={submission.phase === "sending" || (review && model.availability !== "available")}>
              {review ? submission.phase === "sending" ? t("서버 확인 중…", "Waiting for confirmation…") : submission.pending ? t("같은 내용으로 재시도", "Retry the same submission") : t("동의하고 보내기", "Agree and send") : t("다음", "Next")}
              {!review && <ArrowRight size={16} aria-hidden="true" />}
            </button>}
          </div>
        </form>
      </>}
    </section>}

    {!teamFocusOpen && <ParticipationReceipts receipts={model.receipts} storageFailed={model.receiptStorageFailed} onImport={model.addReceipt} onWithdrawn={model.removeReceipt} onBackupConfirmation={model.confirmReceiptBackup} />}
  </Container>;
}

export default CommunityParticipationPage;
