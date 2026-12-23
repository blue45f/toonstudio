import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, ReceiptText, RefreshCw, Share2 } from "lucide-react";
import { useSearchParams } from "react-router-dom";

import { Container } from "@/shared/components/container";
import { SurfaceTelemetryAudioHud } from "@/shared/components/SurfaceTelemetryAudioHud";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import { PictureGrid, PictureTile } from "@/shared/components/scene/PictureTile";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import { TUCKED_FOLD, openTuckedFold } from "@/shared/components/scene/tucked-fold";
import { cn } from "@/shared/lib/utils";
import { SCENE_NARROW } from "@/shared/components/scene/scene-breakpoint";
import { SiteContextualSubNav } from "@/shared/components/site-contextual-subnav";
import { SiteDisclosure } from "@/domains/legal/public/site-disclosure";
import { ShareDialog } from "@/shared/components/share-dialog";
import { useMediaQuery } from "@/shared/hooks/use-media-query";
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
  { role: "reader", scene: "bookstacks", ko: "독자", en: "Readers", detailKo: "읽고 싶은 작품과 독서 경험을 10단계로 나눠요.", detailEn: "Share the work you want and your reading experience in 10 steps." },
  { role: "creator", scene: "sunset", ko: "작가", en: "Creators", detailKo: "창작 환경과 다음 시즌 계획을 9단계로 나눠요.", detailEn: "Share your creative needs and next-season plans in 9 steps." },
  { role: "updates", scene: "post", ko: "소식", en: "Updates", detailKo: "설문 없이 이메일로 참여 안내를 신청해요.", detailEn: "Sign up for participation updates by email, without a survey." },
] as const;

export function CommunityParticipationPage() {
  const t = useBilingual("community.participation.page");
  // 폰에서는 한 줄에 한 장씩 크게 이어 보여 준다.
  const tileRatio = useMediaQuery(SCENE_NARROW) ? "wide" : "photo";
  useDocumentTitle(t("참여 제안 · 툰스튜디오", "Participation · ToonStudio"));
  const [searchParams, setSearchParams] = useSearchParams();
  const focusParam = searchParams.get("focus");
  const [teamFocusOpen, setTeamFocusOpen] = useState(() => focusParam === "team");
  const model = useParticipation();
  const { setActiveRole } = model;
  // 새 철회증은 바로 내려받아야 하니 접힌 채로 두지 않는다.
  const receiptsNeedCare = model.receipts.length > 0 || model.receiptStorageFailed;
  const [receiptsOpen, setReceiptsOpen] = useState(receiptsNeedCare);
  useEffect(() => { if (receiptsNeedCare) setReceiptsOpen(true); }, [receiptsNeedCare]);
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
    <SceneHead scene="bonfire" size="strip" title={t("참여하기", "Take part")} className="mb-5"
      corner={<SiteContextualSubNav pathnameOverride="/community/participate" />}
      moreLabel={t("더보기", "More")} more={[{ label: t("커뮤니티", "Community"), icon: ArrowLeft, to: "/community" },
        ...(teamFocusOpen ? [] : [{ label: t("철회증", "Receipts"), icon: ReceiptText, opensPanel: true, onSelect: () => openTuckedFold("participation-receipts") }])]} />

    <PageExtra>
      <ShareDialog payload={{ title: t("툰스튜디오 참여 제안", "Participate in ToonStudio"), text: t("독자와 작가의 경험으로 다음 참여 공간을 함께 준비해요.", "Help shape a participation space with your experiences as a reader or creator."), url: "https://www.toonstudio.cloud/community/participate" }}
        trigger={<button type="button" aria-label={t("참여 페이지 공유", "Share participation page")} className="relative z-[1] grid size-11 shrink-0 place-items-center rounded-lg text-fg hover:bg-raised focus-visible:outline-2 focus-visible:outline-accent"><Share2 size={20} aria-hidden="true" /></button>} />
    </PageExtra>

    <div className={model.availability === "unavailable" ? "mb-4 flex flex-wrap items-center justify-between gap-2" : "sr-only"}>
      <p role="status" className="m-0 text-sm text-fg-2">{model.availability === "loading" ? t("접수 서버를 확인하고 있어요…", "Checking the submission service…") : model.availability === "available" ? t("서버 접수를 이용할 수 있어요", "The submission service is available") : t("지금은 보낼 수 없어요. 답변은 쓸 수 있어요.", "Sending is paused. You can still draft answers.")}</p>
      {model.availability === "unavailable" && <button type="button" aria-label={t("서버 상태 다시 확인", "Check service again")} className="grid size-11 place-items-center rounded-lg border border-line text-fg-2 hover:text-fg focus-visible:outline-2 focus-visible:outline-accent" onClick={model.refreshAvailability}><RefreshCw size={18} aria-hidden="true" /></button>}
    </div>

    <PageExtra>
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
    </PageExtra>

    {!role && !teamFocusOpen && <PictureGrid min="13rem" label={t("참여 방식 선택", "Choose how to participate")}>
      {ROLE_CARDS.map(({ role: cardRole, scene, ko, en, detailKo, detailEn }) => <PictureTile key={cardRole} scene={scene}
        ratio={tileRatio} label={t(ko, en)} description={t(detailKo, detailEn)} onSelect={() => model.setActiveRole(cardRole)}
        note={model.drafts[cardRole].step > 0 || model.submissions[cardRole].pending ? t("작성 중", "Draft") : undefined} />)}
      <PictureTile scene="seat" ratio={tileRatio} label={t("제작팀", "Teams")} onSelect={openTeamFocus}
        description={t("함께 일하는 팀 규모, 검수·인계 병목, 2주 파일럿 의향을 30초 안에 남겨요.", "Share your team size, review bottlenecks, and 2-week pilot intent in 30 seconds.")} />
    </PictureGrid>}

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
        <img src="/brand/ink-tide/states/stamp.webp" alt="" width={560} height={560} decoding="async" className="size-40 rounded-xl object-cover" />
        <h2 ref={heading} tabIndex={-1} id="participation-question-title" className="text-2xl font-semibold outline-none">{t("서버에서 접수를 확인했어요", "The server confirmed your submission")}</h2>
        <p className="text-sm leading-6 text-fg-2">{t("참여해 주셔서 고마워요. 아래에서 철회증을 내려받아 보관할 수 있어요.", "Thank you for participating. Download your receipt below so you can withdraw later.")}</p>
        <button type="button" className={PARTICIPATION_BUTTON} onClick={() => model.startFresh(role)}>{t("새 참여 작성하기", "Start another submission")}</button>
      </div> : <>
        {role !== "updates" && <div className="mb-5">
          <p className="mb-2 text-sm font-medium tabular-nums">{step + 1}/{questions.length} {t("단계", "steps")}</p>
          <progress className="h-2 w-full accent-accent" max={questions.length} value={step + 1} aria-label={t("참여 설문 진행", "Survey progress")} />
        </div>}
        <h2 ref={heading} tabIndex={-1} id="participation-question-title" className="mb-5 text-xl font-semibold leading-8 outline-none sm:text-2xl">{role === "updates" ? t("설문 없이 소식을 신청하세요", "Sign up for updates without a survey") : question ? t(question.ko, question.en) : ""}</h2>
        <p className="-mt-3 mb-5 text-sm text-fg-2">{t("보내기 전에는 이 화면에만 있어요. 새로고침하면 지워져요.", "Drafts stay on this page until you send. Refreshing clears them.")}</p>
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

    {!teamFocusOpen && <SiteDisclosure title={t("철회증", "Receipts")} icon={ReceiptText} badge={model.receipts.length || undefined} id="participation-receipts" className={cn("mt-8", receiptsNeedCare ? undefined : TUCKED_FOLD)} open={receiptsOpen} onToggle={setReceiptsOpen}>
      <ParticipationReceipts receipts={model.receipts} storageFailed={model.receiptStorageFailed} onImport={model.addReceipt} onWithdrawn={model.removeReceipt} onBackupConfirmation={model.confirmReceiptBackup} />
    </SiteDisclosure>}
  </Container>;
}

export default CommunityParticipationPage;
