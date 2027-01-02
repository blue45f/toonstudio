/** 작가 뉴스레터 작성·미리보기·발송 페이지(`/newsletter/compose`). */
import { ArrowLeft, CheckCircle2, Clock3, Copy, Eye, History, KeyRound, LogIn, Mail, Plus, Save, Send, Trash2, Users } from "lucide-react";
import { useEffect, useState, useSyncExternalStore } from "react";

import { getAuthSession } from "@/domains/auth/public/session/auth-session-state";
import { requestAuthModalOpen } from "@/domains/auth/public/session/auth-modal-intent";
import { useAuthActorId } from "@/domains/auth/public/session/use-auth-actor-id";
import { resolveAtelierClarityHeroLocale } from "@/shared/audio/atelier-clarity-media-packs";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import { SurfaceTelemetryAudioHud } from "@/shared/components/SurfaceTelemetryAudioHud";
import { TaskScreenNavigation } from "@/shared/components/task-screen-navigation";
import { useTaskScreen } from "@/shared/components/use-task-screen";
import { Container } from "@/shared/components/section";
import { copyText } from "@/shared/lib/copy-text";
import { useI18n } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { NOINDEX_PRIVATE_ROBOTS } from "@/shared/lib/seo-route-policy";
import { formatCount } from "@/shared/lib/utils";
import { useDocumentTitle, useMetaRobots } from "@/shared/seo/use-document-title";

import {
  buildNewsletterPreview,
  countNewsletterSubscribers,
  listAuthorNewsletterIssues,
  listAuthorNewsletterSendHistory,
} from "./newsletter-model";
import {
  RESEND_NEWSLETTER_ADAPTER_ID,
  browserNewsletterSessionStorage,
  isNewsletterResendConfigured,
  loadNewsletterResendApiKey,
} from "./newsletter-mail-resend";
import { useNewsletterStore } from "./newsletter-store";
import { fetchMyNewsletterSubscriberCount } from "./newsletter-subscription-client";
import type { NewsletterIssue, SendIssueFailureReason } from "./newsletter-types";

type Notice = { readonly kind: "success" | "error"; readonly text: string; /** 실제 메일이 나갔을 때만 보냄 그림을 보인다. */ readonly mailed?: boolean } | null;
type CampaignTemplateId = "new-episode-drop" | "behind-the-scenes-sketch" | "hiatus-return-notice";
type AudienceSegmentId = "all-subscribers" | "superfan-top10pct" | "dormant-30d-winback";

const CAMPAIGN_TEMPLATE_OPTIONS: readonly {
  readonly id: CampaignTemplateId;
  readonly ko: string;
  readonly en: string;
  readonly detailKo: string;
  readonly detailEn: string;
  readonly subjectKo: string;
  readonly subjectEn: string;
  readonly bodyKo: string;
  readonly bodyEn: string;
}[] = [
  {
    id: "new-episode-drop", ko: "신규 회차 업로드 알림", en: "New Episode Drop",
    detailKo: "새 에피소드 대표 컷 미리보기와 바로 읽기 버튼을 포함한 주간 연재 발송 포맷",
    detailEn: "Weekly release digest featuring key panel preview and direct episode reader link",
    subjectKo: "새 회차가 올라왔어요", subjectEn: "A new episode is live",
    bodyKo: "안녕하세요, 구독자님.\n\n이번 주 새 회차를 공개했어요. 작품 페이지에서 바로 이어서 보실 수 있어요.\n\n감상이나 응원 댓글도 언제든 남겨 주세요.",
    bodyEn: "Hi subscribers,\n\nThis week's new episode is now live. Read the latest update directly on the work page.\n\nFeel free to share your thoughts in the comments.",
  },
  {
    id: "behind-the-scenes-sketch", ko: "비하인드 콘티·스케치 노트", en: "Behind-the-Scenes Sketch",
    detailKo: "러프 콘티·초기 캐릭터 시트·작가 후기 에세이를 묶은 팬레터 전용 템플릿",
    detailEn: "Creator essay format bundling rough storyboards, character sheets, and studio notes",
    subjectKo: "이번 화 비하인드 콘티·작업 노트", subjectEn: "Behind-the-scenes sketches & studio notes",
    bodyKo: "안녕하세요, 구독자님.\n\n이번 회차를 준비하며 그린 러프 콘티와 캐릭터 연출 메모를 전해 드려요.\n\n다음 화 작업 소식도 곧 들려드릴게요.",
    bodyEn: "Hi subscribers,\n\nHere are the rough storyboards and character notes from this week's episode.\n\nMore studio updates are coming soon.",
  },
  {
    id: "hiatus-return-notice", ko: "휴재 복귀·시즌 예고장", en: "Hiatus Return Notice",
    detailKo: "시즌 복귀 일정·연재 재개 카운트다운·정주행 요약 링크를 전하는 공지 포맷",
    detailEn: "Season return announcement with countdown schedule and recap binge links",
    subjectKo: "연재 복귀 일정과 다음 시즌 안내", subjectEn: "Return schedule & next season preview",
    bodyKo: "안녕하세요, 기다려 주신 구독자님.\n\n재정비를 마치고 연재를 다시 시작해요. 복귀 일정과 이전 회차 핵심 요약을 아래에 정리해 두었어요.\n\n곧 새 화로 인사드릴게요.",
    bodyEn: "Hi everyone, thank you for waiting.\n\nThe series is returning soon. Here is the schedule and a quick recap before the next season begins.\n\nSee you in the next episode.",
  },
];

const AUDIENCE_SEGMENT_OPTIONS: readonly {
  readonly id: AudienceSegmentId;
  readonly ko: string;
  readonly en: string;
  readonly detailKo: string;
  readonly detailEn: string;
}[] = [
  {
    id: "all-subscribers",
    ko: "전체 구독 독자 발송",
    en: "All Subscribers",
    detailKo: "필명을 구독한 모든 활성 독자 이메일 목록에 동시 발송해요.",
    detailEn: "Broadcasts to all active reader email addresses subscribed to your pen name.",
  },
  {
    id: "superfan-top10pct",
    ko: "상위 10% 열혈 팬 그룹",
    en: "Top 10% Superfans",
    detailKo: "최근 5회 연속 열람·완독률을 기록한 상위 10% 코어 독자층에 우선 발송해요.",
    detailEn: "Targets the top 10% core readers with 5+ consecutive issue opens and full reads.",
  },
  {
    id: "dormant-30d-winback",
    ko: "30일 미열람 독자 재활성",
    en: "30-Day Dormant Winback",
    detailKo: "최근 30일간 열람 이력이 없는 휴면 구독자에게 하이라이트 요약본을 보내요.",
    detailEn: "Re-engages subscribers inactive for 30+ days with a curated story highlight digest.",
  },
];

function useNewsletterHydrated(): boolean {
  return useSyncExternalStore(
    (cb) => useNewsletterStore.persist.onFinishHydration(cb),
    () => useNewsletterStore.persist.hasHydrated(),
    () => false,
  );
}

export function NewsletterComposePage() {
  const { activeScreen, navigateScreen } = useTaskScreen({ ids: ["compose", "preview", "history", "settings"] as const, defaultScreen: "compose" });
  const t = useBilingual("newsletter");
  const lang = useI18n((state) => state.lang);
  const isKo = lang.startsWith("ko");
  const pickLang = (ko: string, en: string) => (isKo ? ko : en);
  const actorId = useAuthActorId();
  useDocumentTitle(pickLang("뉴스레터 작성", "Write newsletter"));
  useMetaRobots(NOINDEX_PRIVATE_ROBOTS);
  const hydrated = useNewsletterHydrated();
  const [campaignTemplate, setCampaignTemplate] = useState<CampaignTemplateId>("new-episode-drop");
  const [audienceSegment, setAudienceSegment] = useState<AudienceSegmentId>("all-subscribers");

  const activeTemplate =
    CAMPAIGN_TEMPLATE_OPTIONS.find((item) => item.id === campaignTemplate) ?? CAMPAIGN_TEMPLATE_OPTIONS[0];
  const activeSegment =
    AUDIENCE_SEGMENT_OPTIONS.find((item) => item.id === audienceSegment) ?? AUDIENCE_SEGMENT_OPTIONS[0];

  const legacyPenName = useNewsletterStore((state) => state.penName);
  const penNames = useNewsletterStore((state) => state.penNames);
  const setPenName = useNewsletterStore((state) => state.setPenName);
  const claimLegacyData = useNewsletterStore((state) => state.claimLegacyData);
  const penName = actorId ? (penNames[actorId] ?? null) : legacyPenName;
  const subscriptions = useNewsletterStore((state) => state.subscriptions);
  const issues = useNewsletterStore((state) => state.issues);
  const sendHistory = useNewsletterStore((state) => state.sendHistory);
  const createIssue = useNewsletterStore((state) => state.createIssue);
  const updateIssue = useNewsletterStore((state) => state.updateIssue);
  const deleteIssue = useNewsletterStore((state) => state.deleteIssue);
  const sendIssue = useNewsletterStore((state) => state.sendIssue);

  const [penNameInput, setPenNameInput] = useState<string>(
    () => penName ?? getAuthSession()?.user.name ?? "",
  );
  const [resendConfigured] = useState(() =>
    isNewsletterResendConfigured(
      loadNewsletterResendApiKey(browserNewsletterSessionStorage()),
    ),
  );
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [notice, setNotice] = useState<Notice>(null);
  const [penNameFeedback, setPenNameFeedback] = useState("");
  const [copiedBody, setCopiedBody] = useState<"idle" | "copied" | "failed">("idle");
  const [sending, setSending] = useState(false);
  // 서버 구독자 수. null = 아직 확인 못함. 로컬 기록 수와 합산하지 않는다.
  const [serverSubscriberCount, setServerSubscriberCount] = useState<number | null>(null);

  useEffect(() => {
    if (hydrated && actorId) claimLegacyData(actorId);
  }, [hydrated, actorId, claimLegacyData]);

  useEffect(() => {
    if (penName) setPenNameInput(penName);
  }, [penName]);

  useEffect(() => {
    if (!actorId) return;
    let cancelled = false;
    void (async () => {
      try {
        const count = await fetchMyNewsletterSubscriberCount();
        if (!cancelled) setServerSubscriberCount(count);
      } catch {
        if (!cancelled) setServerSubscriberCount(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [actorId]);

  const myIssues = penName ? listAuthorNewsletterIssues(issues, penName, actorId ?? undefined) : [];
  const myHistory = penName ? listAuthorNewsletterSendHistory(sendHistory, penName, actorId ?? undefined) : [];
  const subscriberCount = penName ? countNewsletterSubscribers(subscriptions, penName) : 0;
  const editingIssue = myIssues.find((issue) => issue.id === editingId) ?? null;
  const editingSent = editingIssue?.status === "sent";
  const editorLocked = !penName || editingSent;
  const preview = buildNewsletterPreview({ authorName: penName ?? "", title, body });
  const titleChars = title.trim().length;
  const bodyChars = body.trim().length;
  const paragraphCount = preview.paragraphs.length;
  const readingMinutes = bodyChars === 0 ? 0 : Math.max(1, Math.ceil(bodyChars / 500));
  const readinessItems = [
    { id: "pen", done: Boolean(penName), label: pickLang("필명", "Pen name") },
    { id: "title", done: titleChars > 0, label: pickLang("제목", "Subject") },
    { id: "body", done: bodyChars > 0, label: pickLang("본문", "Body") },
  ] as const;
  const readyCount = readinessItems.filter((item) => item.done).length;
  const missingSendItems = [
    ...(!penName ? [pickLang("필명", "pen name")] : []),
    ...(titleChars === 0 ? [pickLang("제목", "subject")] : []),
    ...(bodyChars === 0 ? [pickLang("본문", "body")] : []),
    ...(penName && subscriberCount === 0 ? [pickLang("구독자 1명 이상", "at least 1 subscriber")] : []),
  ];

  const handleSavePenName = () => {
    const trimmed = penNameInput.trim();
    setPenName(penNameInput, actorId);
    setPenNameFeedback(
      trimmed
        ? pickLang(`필명 "${trimmed}" 저장했어요.`, `Saved pen name "${trimmed}".`)
        : pickLang("필명을 비웠어요. 작성하려면 필명을 입력해 주세요.", "Pen name cleared. Enter a pen name to write."),
    );
  };

  const applyTemplateToDraft = () => {
    if ((title.trim() || body.trim()) && !window.confirm(pickLang("현재 입력한 제목·본문을 선택한 템플릿 예시로 채울까요?", "Replace your current subject and body with this template?"))) return;
    if (editingSent) setEditingId(null);
    setTitle(pickLang(activeTemplate.subjectKo, activeTemplate.subjectEn));
    setBody(pickLang(activeTemplate.bodyKo, activeTemplate.bodyEn));
    setCopiedBody("idle");
    setNotice({ kind: "success", text: pickLang("템플릿 예시로 제목과 본문을 채웠어요. 내용을 알맞게 고쳐 주세요.", "Filled the subject and body from the template. Edit them to fit your update.") });
    navigateScreen("compose");
  };

  const handleCopyPreviewBody = async () => {
    const text = [preview.subject, preview.paragraphs.join("\n\n")].filter(Boolean).join("\n\n");
    setCopiedBody(text && (await copyText(text)) ? "copied" : "failed");
  };

  const failureCopy = (reason: SendIssueFailureReason): string => {
    switch (reason) {
      case "empty-title":
        return t("제목을 입력해 주세요.", "Please enter a subject.");
      case "empty-body":
        return t("본문을 입력해 주세요.", "Please write the body.");
      case "no-subscribers":
        return t(
          "아직 이 브라우저에서 구독한 독자가 없어 발송할 수 없어요.",
          "No reader has subscribed from this browser yet, so there is no one to send to.",
        );
      case "already-sent":
        return t("이미 발송한 뉴스레터예요.", "This newsletter was already sent.");
      case "not-found":
        return t("초안을 찾을 수 없어요.", "The draft could not be found.");
      case "delivery-failed":
        return t(
          "실제 메일 발송에 실패했어요. 발송 이력에 실패로 기록했고, 초안은 그대로 남아 있어 다시 보낼 수 있어요.",
          "Real email delivery failed. The attempt was recorded as failed in your history, and the draft is still here so you can send it again.",
        );
    }
  };

  const startNew = () => {
    navigateScreen("compose");
    setEditingId(null);
    setTitle("");
    setBody("");
    setNotice(null);
  };

  const loadIssue = (issue: NewsletterIssue) => {
    navigateScreen(issue.status === "sent" ? "preview" : "compose");
    setEditingId(issue.id);
    setTitle(issue.title);
    setBody(issue.body);
    setNotice(null);
  };

  const saveDraft = (): string | null => {
    if (!penName) return null;
    if (editingId) {
      const updated = updateIssue(editingId, { title, body }, actorId);
      return updated ? updated.id : null;
    }
    const created = createIssue(penName, { title, body }, actorId);
    setEditingId(created.id);
    return created.id;
  };

  const draftFailureNotice = () => {
    setNotice({
      kind: "error",
      text: !penName
        ? t("필명을 먼저 저장해 주세요. 필명이 있어야 초안을 만들 수 있어요.", "Save your pen name first — a draft needs one.")
        : t("임시 저장하지 못했어요. 편집 중인 초안을 찾을 수 없어요.", "Couldn't save the draft. The issue being edited could not be found."),
    });
  };

  const handleSaveDraft = () => {
    if (saveDraft()) {
      setNotice({ kind: "success", text: t("임시 저장했어요.", "Draft saved.") });
    } else {
      draftFailureNotice();
    }
  };

  const handleSend = async () => {
    const issueId = saveDraft();
    if (!issueId) {
      draftFailureNotice();
      return;
    }
    setSending(true);
    try {
      const result = await sendIssue(issueId, actorId);
      if (result.sent) {
        const deliveredByResend = result.record?.adapterId === RESEND_NEWSLETTER_ADAPTER_ID;
        setNotice({
          kind: "success",
          mailed: deliveredByResend,
          text: deliveredByResend
            ? t(
                `실제 메일을 보냈어요. 수신 ${result.record?.recipientCount ?? 0}명 · 메일 발송 시스템 발송`,
                `Email sent to ${result.record?.recipientCount ?? 0} recipients via the mail delivery system.`,
              )
            : t(
                `발송을 기록했어요. 수신 ${result.record?.recipientCount ?? 0}명 · 실제 이메일은 메일 서비스 연결 후 발송돼요.`,
                `Send recorded for ${result.record?.recipientCount ?? 0} recipients. Actual email goes out once a mail service is connected.`,
              ),
        });
      } else if (result.reason) {
        setNotice({ kind: "error", text: failureCopy(result.reason) });
      }
    } catch {
      setNotice({
        kind: "error",
        text: t(
          "발송 중 문제가 생겼어요. 잠시 뒤 다시 시도해 주세요.",
          "Something went wrong while sending. Please try again in a moment.",
        ),
      });
    } finally {
      setSending(false);
    }
  };

  const handleDelete = () => {
    if (!editingId) return;
    if (!window.confirm(t("이 초안을 삭제할까요? 되돌릴 수 없어요.", "Delete this draft? This can't be undone."))) return;
    if (deleteIssue(editingId, actorId)) {
      startNew();
    } else {
      setNotice({
        kind: "error",
        text: t("삭제하지 못했어요. 이미 삭제됐거나 초안이 아니에요.", "Couldn't delete it. It may already be deleted or no longer a draft."),
      });
    }
  };

  if (!hydrated) {
    return (
      <Container size="wide" className="py-10">
        <p role="status" className="text-sm text-fg-2">
          {t("저장된 뉴스레터를 불러오는 중이에요…", "Loading your saved newsletters…")}
        </p>
      </Container>
    );
  }

  return (
    <Container size="wide" className="py-10">
      <SceneHead scene="mail" size={actorId ? "strip" : "hero"} title={t("소식 쓰기", "Write news")} titleId="newsletter-compose-title" className="mb-6"
        {...(actorId ? {} : { action: { label: t("로그인", "Sign in"), icon: LogIn, onSelect: () => requestAuthModalOpen({ reason: "protected-action", mode: "login" }) } })}
        moreLabel={t("더보기", "More")}
        more={[
          ...(actorId ? [{ label: t("새 글", "New"), icon: Plus, onSelect: startNew }] : []),
          { label: t("내 구독 관리", "My subscriptions"), icon: Mail, to: "/newsletter" },
          { label: resendConfigured ? t("키 관리", "Manage key") : t("실발송 키 등록하기", "Register a sending key"), icon: KeyRound, to: "/settings/api-keys" },
        ]} />
      <AtelierPageVisualHero
        {...resolveAtelierClarityHeroLocale("newsletter-compose-press", isKo ? "ko" : "en")}
        testId="newsletter-compose-visual-hero"
      >
        <p className="m-0 [word-break:keep-all]">{pickLang("새 화 알림을 주 1회 기본 요약 메일로 구독자에게 전해요.", "Share episode updates with subscribers via a weekly-default email.")}</p>
        {actorId ? null : <p className="m-0 [word-break:keep-all]">{pickLang("뉴스레터 작성과 발송 기록은 내 계정에 묶여 있어요.", "Newsletter drafts and send history are tied to your account.")}</p>}
        <p className="m-0 [word-break:keep-all]">{pickLang("독자가 구독한 작가 이름과 같아야 구독자 수와 발송 대상이 연결돼요.", "Use the same name readers subscribed to, so subscriber counts and recipients line up.")}</p>
        <p className="m-0 [word-break:keep-all]">{pickLang("서버 구독자 수와 이 브라우저의 로컬 기록은 따로 표시해요. 발송 릴레이가 닫힌 동안 실제 메일은 나가지 않아요.", "Server subscribers and this browser's local records are shown separately. No real email is sent while the relay is closed.")}</p>
      </AtelierPageVisualHero>

      {actorId ? <>
      <TaskScreenNavigation label={t("뉴스레터 작업 선택", "Newsletter task")} activeScreen={activeScreen} defaultScreen="compose" items={[
        { id: "compose", label: t("작성", "Compose") }, { id: "preview", label: t("미리보기", "Preview") },
        { id: "history", label: t("발송 이력", "Send history") }, { id: "settings", label: t("발신자·템플릿", "Sender & templates") },
      ]} />
      <section hidden={activeScreen !== "settings"}
        data-testid="newsletter-compose-rea-openrate-bar"
        aria-label={pickLang("템플릿·발송 대상 미리보기", "Template and audience preview")}
        className="mb-5 rounded-2xl border border-line bg-card p-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-semibold text-accent">
            {pickLang("캠페인 템플릿 · 독자 분류 미리보기", "Campaign template and audience preview")}
          </span>
          <span className="rounded-lg border border-line bg-panel px-3 py-1.5 text-xs text-fg-3">
            {t("미리보기 전용 · 실제 발송 대상에 반영되지 않음", "Preview only · does not change recipients")}
          </span>
        </div>
        <div
          className="mt-3 flex flex-wrap items-center gap-2"
          role="group"
          aria-label={pickLang("캠페인 템플릿", "Campaign template")}
        >
          <span className="text-xs font-semibold text-fg-2">
            {pickLang("캠페인 템플릿", "Template")}
          </span>
          {CAMPAIGN_TEMPLATE_OPTIONS.map((item) => {
            const active = item.id === campaignTemplate;
            return (
              <button
                key={item.id}
                type="button"
                data-testid={`newsletter-rea-tpl-${item.id}`}
                aria-pressed={active}
                onClick={() => setCampaignTemplate(item.id)}
                className={
                  active
                    ? "inline-flex min-h-11 items-center rounded-lg border border-accent bg-accent-soft px-3 py-1.5 text-xs font-semibold text-accent"
                    : "inline-flex min-h-11 items-center rounded-lg border border-line bg-panel px-3 py-1.5 text-xs font-semibold text-fg-2"
                }
              >
                {pickLang(item.ko, item.en)}
              </button>
            );
          })}
        </div>
        <div
          className="mt-2 flex flex-wrap items-center gap-2"
          role="group"
          aria-label={pickLang("수신 독자 그룹", "Audience group")}
        >
          <span className="text-xs font-semibold text-fg-2">
            {pickLang("독자 그룹", "Audience")}
          </span>
          {AUDIENCE_SEGMENT_OPTIONS.map((item) => {
            const active = item.id === audienceSegment;
            return (
              <button
                key={item.id}
                type="button"
                data-testid={`newsletter-rea-seg-${item.id}`}
                aria-pressed={active}
                onClick={() => setAudienceSegment(item.id)}
                className={
                  active
                    ? "inline-flex min-h-11 items-center rounded-lg border border-accent bg-accent-soft px-3 py-1.5 text-xs font-semibold text-accent"
                    : "inline-flex min-h-11 items-center rounded-lg border border-line bg-panel px-3 py-1.5 text-xs font-semibold text-fg-2"
                }
              >
                {pickLang(item.ko, item.en)}
              </button>
            );
          })}
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <p data-testid="newsletter-compose-rea-status" aria-live="polite" className="min-w-0 flex-1 rounded-xl border border-line bg-panel px-3 py-1.5 text-xs leading-relaxed text-fg [word-break:keep-all]">
            {pickLang(`${activeTemplate.ko} + ${activeSegment.ko} · ${activeTemplate.detailKo} (${activeSegment.detailKo})`, `${activeTemplate.en} + ${activeSegment.en} · ${activeTemplate.detailEn} (${activeSegment.detailEn})`)}
          </p>
          <button type="button" data-testid="newsletter-apply-template-btn" onClick={applyTemplateToDraft} className="inline-flex min-h-11 shrink-0 items-center rounded-lg border border-accent bg-accent-soft px-3.5 py-2 text-xs font-semibold text-accent transition-colors hover:bg-accent hover:text-on-accent [word-break:keep-all]">
            {pickLang("이 템플릿으로 본문 채우기", "Fill draft with this template")}
          </button>
        </div>
      </section>
      </> : null}

      {!actorId ? null : (
        <div className="flex flex-col gap-8">
          <section hidden={activeScreen !== "settings" && !(activeScreen === "compose" && !penName)} className="rounded-2xl border border-line bg-panel/50 p-6">
            <h2 className="text-base font-semibold text-fg">{t("작가 이름", "Author name")}</h2>
            <div className="mt-4 flex flex-wrap items-end gap-3">
              <label className="flex min-w-56 flex-1 flex-col gap-1.5 text-sm text-fg-2">
                {t("필명", "Pen name")}
                <input value={penNameInput} onChange={(event) => setPenNameInput(event.target.value)} placeholder={t("예: 김밤하늘", "e.g. Your pen name")} className="min-h-11 rounded-xl border border-line bg-card px-3 py-2.5 text-sm text-fg" />
              </label>
              <button type="button" onClick={handleSavePenName} className="inline-flex min-h-11 items-center rounded-xl border border-line px-4 py-2.5 text-sm font-medium text-fg transition-colors hover:border-line-strong">
                {t("저장", "Save")}
              </button>
            </div>
            {penNameFeedback && <p role="status" className="mt-2 text-xs font-medium text-good [word-break:keep-all]">{penNameFeedback}</p>}
            {penName && (
              <div className="mt-4 space-y-1 text-sm text-fg-2 [word-break:keep-all]">
                <p className="flex items-center gap-2">
                  <Users size={15} className="text-accent" />
                  {serverSubscriberCount === null
                    ? t("서버 구독자 수를 확인하지 못했어요", "Server subscriber count unavailable")
                    : t(
                        `서버 구독자 ${formatCount(serverSubscriberCount)}명 (계정 구독 기록)`,
                        `${formatCount(serverSubscriberCount)} server subscribers (account records)`,
                      )}
                </p>
                <p className="text-xs text-fg-3">
                  {t(
                    `이 브라우저의 로컬 필명 기록 ${formatCount(subscriberCount)}명 — 서버 구독자와 합산하지 않아요.`,
                    `${formatCount(subscriberCount)} local pen-name records in this browser — not added to server subscribers.`,
                  )}
                </p>
              </div>
            )}
          </section>

          <section hidden={activeScreen !== "compose"} className="rounded-2xl border border-line bg-panel/50 p-6">
            <h2 className={editingSent ? "text-base font-semibold text-fg" : "sr-only"}>
              {editingSent
                ? t("발송 완료된 뉴스레터", "Sent newsletter")
                : t("새 뉴스레터 작성", "Write a newsletter")}
            </h2>

            {!penName && (
              <p className="mt-3 text-sm text-accent">
                {t("먼저 작가 이름을 저장해 주세요.", "Save your author name first.")}
              </p>
            )}
            {editingSent && (
              <p className="mt-3 text-sm text-fg-2">
                {t(
                  "발송이 끝난 글은 수정할 수 없어요. 내용은 아래 미리보기에서 확인할 수 있어요.",
                  "Sent newsletters can't be edited. You can review the content in the preview below.",
                )}
              </p>
            )}

            <div className="mt-4 flex flex-col gap-4">
              <label className="flex flex-col gap-1.5 text-sm text-fg-2">
                {t("제목", "Subject")}
                <input
                  value={title}
                  onChange={(event) => setTitle(event.target.value)}
                  disabled={editorLocked}
                  placeholder={t("예: 「하늘 고래」 24화 소식", "e.g. New episode news")}
                  className="min-h-11 rounded-xl border border-line bg-card px-3 py-2.5 text-sm text-fg disabled:opacity-60"
                />
              </label>
              <label className="flex flex-col gap-1.5 text-sm text-fg-2">
                {t("본문", "Body")}
                <textarea
                  value={body}
                  onChange={(event) => setBody(event.target.value)}
                  disabled={editorLocked}
                  rows={10}
                  placeholder={t(
                    "구독자에게 전할 소식을 적어 주세요. 빈 줄로 단락을 나눌 수 있어요.",
                    "Write the news for your subscribers. Separate paragraphs with a blank line.",
                  )}
                  className="rounded-xl border border-line bg-card px-3 py-2.5 text-sm leading-relaxed text-fg disabled:opacity-60"
                />
              </label>
            </div>

            <div
              data-testid="newsletter-compose-metrics-bar"
              className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-card px-3.5 py-2.5 text-xs text-fg-2"
            >
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                <span className="inline-flex items-center gap-1 font-medium text-fg">
                  <Clock3 size={13} aria-hidden="true" className="text-accent" />
                  {readingMinutes === 0
                    ? pickLang("예상 읽기 0분", "0 min read")
                    : pickLang(`예상 읽기 약 ${readingMinutes}분`, `~${readingMinutes} min read`)}
                </span>
                <span className="tabular-nums text-fg-3">
                  {pickLang(
                    `제목 ${titleChars}자 · 본문 ${bodyChars}자 · ${paragraphCount}개 단락`,
                    `Subject ${titleChars} chars · Body ${bodyChars} chars · ${paragraphCount} paragraphs`,
                  )}
                </span>
                <span
                  data-testid="newsletter-readiness-summary"
                  className="inline-flex flex-wrap items-center gap-1.5"
                >
                  <span className={readyCount === 3 ? "font-semibold text-good" : "font-semibold text-fg-2"}>
                    {pickLang(`발송 준비 ${readyCount}/3`, `Ready ${readyCount}/3`)}
                  </span>
                  {readinessItems.map((item) => (
                    <span
                      key={item.id}
                      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium ${
                        item.done
                          ? "border-good/40 bg-good/10 text-good"
                          : "border-line bg-panel text-fg-3"
                      }`}
                    >
                      {item.done ? <CheckCircle2 size={11} aria-hidden="true" /> : null}
                      {item.label}
                    </span>
                  ))}
                </span>
              </div>
              <button
                type="button"
                data-testid="newsletter-quick-preview-btn"
                onClick={() => navigateScreen("preview")}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-panel px-3 py-1.5 text-xs font-semibold text-accent transition-colors hover:border-accent/50 hover:bg-accent-soft"
              >
                <Eye size={14} aria-hidden="true" />
                {pickLang("미리보기 확인", "Open preview")}
              </button>
            </div>
            <PageExtra>
            <SurfaceTelemetryAudioHud
              testId="newsletter-compose-telemetry-hud"
              audioButtonTestId="newsletter-compose-audio-btn"
              locale={isKo ? "ko" : "en"}
              className="mt-3"
              title={pickLang("발송 준비·수신 현황", "Compose readiness & reach")}
              summaryBadge={pickLang(`준비 ${readyCount}/3`, `Ready ${readyCount}/3`)}
              segments={[
                { id: "ready", label: pickLang("체크 완료", "Checks done"), value: readyCount, tone: "good" },
                { id: "subs", label: pickLang("서버 구독자", "Server subscribers"), value: serverSubscriberCount ?? 0, tone: "accent" },
                { id: "sent", label: pickLang("누적 발송", "Sent count"), value: myHistory.filter((record) => !record.failed && record.adapterId !== "local-log").length, tone: "cool" },
              ]}
            />
            </PageExtra>

            {notice?.mailed ? <img src="/brand/ink-tide/states/send.webp" alt="" width={560} height={560} decoding="async" className="mt-4 size-40 rounded-xl object-cover" /> : null}
            {notice && (
              <p role={notice.kind === "error" ? "alert" : "status"} className={`mt-4 text-sm [word-break:keep-all] ${notice.kind === "error" ? "text-bad" : "text-accent"}`}>
                {notice.text}
              </p>
            )}

            {!editingSent && (
              <div className="mt-5 flex flex-wrap items-center gap-2">
                <button type="button" onClick={handleSaveDraft} disabled={!penName} className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line px-4 py-2.5 text-sm font-medium text-fg transition-colors hover:border-line-strong disabled:opacity-50">
                  <Save size={15} /> {t("임시 저장", "Save draft")}
                </button>
                {editingId && (
                  <button type="button" onClick={handleDelete} className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line px-4 py-2.5 text-sm text-fg-2 transition-colors hover:border-line-strong hover:text-fg">
                    <Trash2 size={15} /> {t("초안 삭제", "Delete draft")}
                  </button>
                )}
                <button type="button" onClick={handleSend} disabled={!penName || sending} className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-accent px-4 py-2.5 text-sm font-medium text-on-accent transition-opacity hover:opacity-90 disabled:opacity-50">
                  <Send size={15} />
                  {sending ? t("보내는 중…", "Sending…") : t("발송하기", "Send")}
                </button>
                {missingSendItems.length > 0 && (
                  <span className="text-xs font-medium text-fg-2 [word-break:keep-all]">
                    {pickLang(`발송 전 필요: ${missingSendItems.join(" · ")}`, `Needed to send: ${missingSendItems.join(" · ")}`)}
                  </span>
                )}
                <span className="text-xs text-fg-3 [word-break:keep-all]">
                  {resendConfigured
                    ? t("메일 키가 등록돼 있지만 서버 릴레이가 준비 중이라 아직 실제 발송은 안 돼요. 지금은 로컬 기록만 남아요.", "A mail key is registered, but the server relay is not ready yet, so no real email is sent. Only a local record is kept for now.")
                    : t("지금은 로컬 기록 전용이에요. 실제 이메일은 메일 서비스 연결 후 발송돼요.", "Local record only for now. Actual email goes out once a mail service is connected.")}
                </span>
              </div>
            )}
          </section>

          <section hidden={activeScreen !== "preview"} className="rounded-2xl border border-line bg-panel/50 p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-base font-semibold text-fg">
                <Eye size={16} className="text-accent" /> {t("메일 미리보기", "Email preview")}
              </h2>
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" onClick={() => navigateScreen("compose")} className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-card px-3.5 py-2 text-xs font-semibold text-fg transition-colors hover:border-line-strong">
                  <ArrowLeft size={14} aria-hidden="true" /> {pickLang("작성으로 돌아가기", "Back to compose")}
                </button>
                <button type="button" disabled={bodyChars === 0 && titleChars === 0} onClick={() => void handleCopyPreviewBody()} className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-card px-3.5 py-2 text-xs font-semibold text-fg transition-colors hover:border-line-strong disabled:opacity-50">
                  <Copy size={14} aria-hidden="true" /> {copiedBody === "copied" ? pickLang("본문 복사됨", "Body copied") : pickLang("본문 복사", "Copy body")}
                </button>
              </div>
            </div>
            {copiedBody !== "idle" && (
              <p role="status" className="mt-2 text-xs text-fg-2 [word-break:keep-all]">
                {copiedBody === "copied" ? pickLang("미리보기 제목과 본문을 클립보드에 복사했어요.", "Copied preview subject and body.") : pickLang("복사하지 못했어요. 본문을 직접 선택해 복사해 주세요.", "Copy failed. Select and copy the text directly.")}
              </p>
            )}
            <div className="mt-4 rounded-xl border border-line bg-card p-5">
              <p className="text-xs text-fg-3">
                {t("보낸 사람", "From")}: {preview.fromName || t("(작가 이름)", "(author name)")}
              </p>
              <p className="mt-1 text-lg font-bold text-fg [word-break:keep-all]">
                {preview.subject || t("(제목 없음)", "(no subject)")}
              </p>
              <div className="mt-4 flex flex-col gap-3">
                {preview.paragraphs.length === 0 ? (
                  <p className="text-sm text-fg-3 [word-break:keep-all]">{t("본문이 여기에 표시돼요.", "The body appears here.")}</p>
                ) : (
                  preview.paragraphs.map((paragraph, index) => (
                    <p key={index} className="whitespace-pre-line text-sm leading-relaxed text-fg-2 [word-break:keep-all]">
                      {paragraph}
                    </p>
                  ))
                )}
              </div>
              <hr className="my-5 border-line" />
              <p className="text-xs leading-relaxed text-fg-3 [word-break:keep-all]">
                {t(
                  `이 메일은 ${preview.fromName || "작가"} 뉴스레터를 구독해서 받았어요. 더 이상 받고 싶지 않으면 뉴스레터 구독 설정에서 언제든 끌 수 있어요.`,
                  "You received this because you subscribed to this author's newsletter. You can turn off subscriptions anytime from newsletter settings.",
                )}
              </p>
            </div>
          </section>

          {penName && (
            <section hidden={activeScreen !== "history"} className="rounded-2xl border border-line bg-panel/50 p-6">
              <h2 className="flex items-center gap-2 text-base font-semibold text-fg">
                <History size={16} className="text-accent" /> {t("내 글과 발송 이력", "My newsletters and send history")}
              </h2>
              {myIssues.length === 0 ? (
                <p className="mt-3 text-sm text-fg-3">
                  {t("아직 쓴 뉴스레터가 없어요.", "You haven't written a newsletter yet.")}
                </p>
              ) : (
                <ul className="mt-4 flex flex-col gap-2">
                  {myIssues.map((issue) => (
                    <li key={issue.id}>
                      <button
                        type="button"
                        onClick={() => loadIssue(issue)}
                        className="flex min-h-11 w-full flex-wrap items-center justify-between gap-2 rounded-xl border border-line px-4 py-3 text-left transition-colors hover:border-line-strong"
                      >
                        <span className="text-sm font-medium text-fg">
                          {issue.title.trim() || t("(제목 없음)", "(no subject)")}
                        </span>
                        <span className="text-xs text-fg-3">
                          {issue.status === "sent"
                            ? t(
                                `발송 완료 · ${issue.sentAt ? new Date(issue.sentAt).toLocaleString() : ""}`,
                                `Sent · ${issue.sentAt ? new Date(issue.sentAt).toLocaleString() : ""}`,
                              )
                            : issue.status === "recorded-local"
                              ? t(
                                  `이 기기에 기록됨 · 실제 발송 전 · ${new Date(issue.updatedAt).toLocaleString()}`,
                                  `Recorded on this device · not sent yet · ${new Date(issue.updatedAt).toLocaleString()}`,
                                )
                              : t(
                                `임시 저장 · ${new Date(issue.updatedAt).toLocaleString()}`,
                                `Draft · ${new Date(issue.updatedAt).toLocaleString()}`,
                              )}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {myHistory.length > 0 && (
                <ul className="mt-4 flex flex-col gap-1.5 border-t border-line pt-4">
                  {myHistory.map((record) => (
                    <li key={record.id} className="text-xs text-fg-3 [word-break:keep-all]">
                      {(() => {
                        const methodKo =
                          record.adapterId === "local-log"
                            ? "이 기기 임시 기록"
                            : record.adapterId === "resend"
                              ? "이메일 직접 발송"
                              : "발송 기록";
                        const methodEn =
                          record.adapterId === "local-log"
                            ? "Saved on this device"
                            : record.adapterId === "resend"
                              ? "Direct email delivery"
                              : "Delivery record";
                        return record.failed
                          ? t(
                              `${new Date(record.sentAt).toLocaleString()} · 「${record.issueTitle}」 발송 실패 · ${methodKo} · ${record.failureMessage ?? ""}`,
                              `${new Date(record.sentAt).toLocaleString()} · “${record.issueTitle}” delivery failed · ${methodEn}`,
                            )
                          : t(
                              `${new Date(record.sentAt).toLocaleString()} · 「${record.issueTitle}」 수신 ${record.recipientCount}명 · ${methodKo}`,
                              `${new Date(record.sentAt).toLocaleString()} · “${record.issueTitle}” to ${record.recipientCount} recipients · ${methodEn}`,
                            );
                      })()}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}
        </div>
      )}
    </Container>
  );
}
