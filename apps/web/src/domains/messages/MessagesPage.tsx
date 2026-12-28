import { QueryInput } from "@/shared/components/QueryInput";
import { BellOff, Check, ChevronDown, CircleSlash2, Flag, LoaderCircle, LogIn, Mail, MessageSquareText, RefreshCw, Search, Send, Settings2, ShieldAlert, X } from "lucide-react";
import { Fragment, type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";

import { requestAuthModalOpen } from "@/domains/auth/public/session/auth-modal-intent";
import { useSession } from "@/domains/auth/public/session/auth-session-store";
import { getApiErrorMessage } from "@/platform/api";
import {
  messagingClient,
  type MessagingMessage,
  type MessagingReportReason,
  type MessagingThreadDetail,
  type MessagingThreadSummary,
  type MessagingUser,
} from "@/platform/messaging-client";
import { ActionableEmptyState } from "@/shared/components/ActionableEmptyState";
import { ModuleOnboardingFor } from "@/shared/components/onboarding/ModuleOnboarding";
import { LoadingState } from "@/shared/components/LoadingState";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import { Container } from "@/shared/components/section";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { useI18n, useT } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useStudioUiExperienceLevel } from "@/shared/lib/studio-ui-experience-level";
import { useModalFocus } from "@/shared/lib/use-modal-focus";
import { cn } from "@/shared/lib/utils";
import { useDocumentTitle } from "@/shared/seo/use-document-title";

import "./message-status-i18n";

import { MessageBubble, MessageDayDivider } from "./MessageBubble";
import { MessagesConversationHeader } from "./MessagesConversationHeader";
import { MessagesInboxTabs } from "./MessagesInboxTabs";
import { MessagesInboxVisualHud } from "./MessagesInboxVisualHud";
import { EmptyInbox, ThreadListItem, type InboxTab } from "./MessagesThreadList";
import { MessagingSettingsPanel } from "./MessagingSettingsPanel";
import { setCommunityMemberBlocked } from "@/domains/community/public/member-block-visibility";
import { ConversationSkeleton, ThreadListSkeleton } from "./MessagingSkeletons";
import { messageDayKey, messageDayLabel } from "./message-time";
import { MESSAGES_INBOX_PANEL_ID, messagesInboxTabId } from "./messages-inbox-navigation";

const REPORT_OPTIONS: ReadonlyArray<{ value: MessagingReportReason; label: string; labelEn: string }> = [
  { value: "harassment", label: "괴롭힘·모욕", labelEn: "Harassment or abuse" },
  { value: "spam", label: "스팸", labelEn: "Spam" },
  { value: "scam", label: "사기·피싱", labelEn: "Scam or phishing" },
  { value: "sexual", label: "성적인 콘텐츠", labelEn: "Sexual content" },
  { value: "threat", label: "위협", labelEn: "Threats" },
  { value: "copyright", label: "저작권 침해", labelEn: "Copyright infringement" },
  { value: "other", label: "기타", labelEn: "Other" },
];

function isInboxTab(value: string | null): value is InboxTab {
  return value === "active" || value === "requests" || value === "archived";
}

function mergeSortedMessages(
  base: readonly MessagingMessage[],
  incoming: readonly MessagingMessage[],
): MessagingMessage[] {
  const merged = new Map(base.map((message) => [message.id, message]));
  incoming.forEach((message) => merged.set(message.id, message));
  return [...merged.values()].sort(
    (left, right) => left.createdAt.localeCompare(right.createdAt) || left.id.localeCompare(right.id),
  );
}

export function MessagesPage() {
  const t = useT();
  const lang = useI18n((state) => state.lang) === "en" ? "en" : "ko";
  const bt = useBilingual("domains.messages.MessagesPage");
  const { level: experienceLevel, isExpert } = useStudioUiExperienceLevel();
  useDocumentTitle(bt("메시지 · ToonStudio", "Messages · ToonStudio"));
  const session = useSession();
  const authenticated = session.status === "authenticated";
  const { threadId } = useParams();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const tabParam = searchParams.get("tab");
  const tab: InboxTab = isInboxTab(tabParam) ? tabParam : "active";
  const searchQuery = searchParams.get("q") ?? "";
  const unreadOnly = searchParams.get("unread") === "1";

  const [threads, setThreads] = useState<MessagingThreadSummary[]>([]);
  const [threadsHasMore, setThreadsHasMore] = useState(false);
  const [threadsLoadingMore, setThreadsLoadingMore] = useState(false);
  const [detail, setDetail] = useState<MessagingThreadDetail | null>(null);
  const [listLoading, setListLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [listError, setListError] = useState<string | null>(null);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [reportTarget, setReportTarget] = useState<MessagingMessage | null>(null);
  const [reportReason, setReportReason] = useState<MessagingReportReason>("spam");
  const [reportDetails, setReportDetails] = useState("");
  const [reportNotice, setReportNotice] = useState<string | null>(null);
  const [blockConfirmTarget, setBlockConfirmTarget] = useState<MessagingUser | null>(null);
  const [olderLoading, setOlderLoading] = useState(false);
  const [sessionCheckTimedOut, setSessionCheckTimedOut] = useState(false);
  const messageViewportRef = useRef<HTMLDivElement>(null);
  const blockDialogRef = useRef<HTMLDivElement>(null);
  const blockMenuTriggerRef = useRef<HTMLButtonElement>(null);
  const reportDialogRef = useRef<HTMLFormElement>(null);
  const shouldScrollToLatestRef = useRef(true);

  const refreshThreads = useCallback(async (silent = false) => {
    if (!authenticated) return;
    if (!silent) setListLoading(true);
    setListError(null);
    try {
      const result = await messagingClient.listThreads(tab);
      if (silent) {
        // 조용한 새로고침은 첫 페이지만 다시 읽는다. 더 불러온 대화는 지우지 않는다.
        setThreads((current) => {
          const freshIds = new Set(result.items.map((item) => item.id));
          return [...result.items, ...current.filter((item) => !freshIds.has(item.id))];
        });
      } else {
        setThreads(result.items);
        setThreadsHasMore(result.items.length >= 30);
      }
    } catch (error) {
      if (!silent) setListError(await getApiErrorMessage(error, t("messages.status.page.listLoadFailed", "메시지 목록을 불러오지 못했어요.")));
    } finally {
      if (!silent) setListLoading(false);
    }
  }, [authenticated, tab, t]);

  const loadMoreThreads = useCallback(async () => {
    if (!authenticated || threadsLoadingMore) return;
    setThreadsLoadingMore(true);
    try {
      const result = await messagingClient.listThreads(tab, 30, threads.length);
      setThreads((current) => {
        const known = new Set(current.map((item) => item.id));
        return [...current, ...result.items.filter((item) => !known.has(item.id))];
      });
      setThreadsHasMore(result.items.length >= 30);
    } catch (error) {
      setListError(await getApiErrorMessage(error, t("messages.status.page.listLoadFailed", "메시지 목록을 불러오지 못했어요.")));
    } finally {
      setThreadsLoadingMore(false);
    }
  }, [authenticated, tab, t, threads.length, threadsLoadingMore]);

  const refreshDetail = useCallback(async (silent = false) => {
    if (!authenticated || !threadId) {
      setDetail(null);
      return;
    }
    if (!silent) setDetailLoading(true);
    setDetailError(null);
    try {
      const viewport = messageViewportRef.current;
      if (!silent || !viewport || viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight < 120) {
        shouldScrollToLatestRef.current = true;
      }
      const result = await messagingClient.getThread(threadId);
      setDetail((current) => {
        if (!silent || !current || current.thread.id !== result.thread.id) return result;
        return { ...result, messages: mergeSortedMessages(current.messages, result.messages), nextBefore: current.nextBefore };
      });
      const latest = result.messages.at(-1);
      if (latest && !latest.mine) {
        await messagingClient.markRead(threadId, latest.id).catch(() => undefined);
        setThreads((current) => current.map((thread) => (thread.id === threadId ? { ...thread, unreadCount: 0 } : thread)));
        setDetail((current) => (current ? { ...current, thread: { ...current.thread, unreadCount: 0 } } : current));
      }
    } catch (error) {
      if (!silent) setDetailError(await getApiErrorMessage(error, t("messages.status.page.detailLoadFailed", "대화를 불러오지 못했어요.")));
    } finally {
      if (!silent) setDetailLoading(false);
    }
  }, [authenticated, threadId, t]);

  useEffect(() => {
    if (!authenticated) {
      setListLoading(false);
      return;
    }
    void refreshThreads();
    const interval = window.setInterval(() => {
      if (document.visibilityState === "visible") void refreshThreads(true);
    }, 15_000);
    return () => window.clearInterval(interval);
  }, [authenticated, refreshThreads]);

  useEffect(() => {
    void refreshDetail();
    if (!authenticated || !threadId) return;
    const interval = window.setInterval(() => {
      if (document.visibilityState === "visible") void refreshDetail(true);
    }, 10_000);
    return () => window.clearInterval(interval);
  }, [authenticated, refreshDetail, threadId]);

  useEffect(() => {
    shouldScrollToLatestRef.current = true;
    setOlderLoading(false);
    setBlockConfirmTarget(null);
    setReportNotice(null);
  }, [threadId]);

  useModalFocus(blockDialogRef, blockConfirmTarget !== null, {
    restoreFocusRef: blockMenuTriggerRef,
    onEscape: () => { if (!busy) setBlockConfirmTarget(null); },
  });
  useModalFocus(reportDialogRef, reportTarget !== null, {
    onEscape: () => { if (!busy) setReportTarget(null); },
  });

  const latestMessageId = detail?.messages.at(-1)?.id ?? null;

  useEffect(() => {
    if (!shouldScrollToLatestRef.current || !latestMessageId) return;
    const frame = window.requestAnimationFrame(() => {
      const viewport = messageViewportRef.current;
      if (viewport) viewport.scrollTop = viewport.scrollHeight;
      shouldScrollToLatestRef.current = false;
    });
    return () => window.cancelAnimationFrame(frame);
  }, [latestMessageId, threadId]);

  const selectedThread = detail?.thread ?? threads.find((item) => item.id === threadId) ?? null;
  const showMobileList = !threadId;

  const filteredThreads = useMemo(() => {
    const needle = searchQuery.trim().toLowerCase();
    return threads.filter((thread) => {
      if (unreadOnly && thread.unreadCount <= 0) return false;
      if (!needle) return true;
      const haystack = `${thread.otherUser.name} ${thread.context?.label ?? ""} ${thread.lastMessage?.body ?? ""}`.toLowerCase();
      return haystack.includes(needle);
    });
  }, [searchQuery, threads, unreadOnly]);

  const updateInboxFilter = (patch: { q?: string; unread?: boolean }) => {
    const next = new URLSearchParams(searchParams);
    const nextQ = patch.q ?? searchQuery;
    const nextUnread = patch.unread ?? unreadOnly;
    if (!nextQ.trim()) next.delete("q");
    else next.set("q", nextQ);
    if (!nextUnread) next.delete("unread");
    else next.set("unread", "1");
    setSearchParams(next, { replace: true });
  };

  const setTab = (next: InboxTab) => {
    const params = new URLSearchParams(searchParams);
    if (next === "active") params.delete("tab");
    else params.set("tab", next);
    setSearchParams(params, { replace: true });
    if (threadId) {
      const qs = params.toString();
      navigate(`/messages${qs ? `?${qs}` : ""}`);
    }
  };

  async function loadOlderMessages() {
    const before = detail?.nextBefore;
    if (!threadId || !before || olderLoading) return;
    const viewport = messageViewportRef.current;
    const previousHeight = viewport?.scrollHeight ?? 0;
    const previousTop = viewport?.scrollTop ?? 0;
    setOlderLoading(true);
    setDetailError(null);
    try {
      const page = await messagingClient.getThread(threadId, before);
      setDetail((current) => {
        if (!current || current.thread.id !== page.thread.id) return current;
        return { ...current, thread: page.thread, messages: mergeSortedMessages(page.messages, current.messages), nextBefore: page.nextBefore };
      });
      window.requestAnimationFrame(() => {
        const nextViewport = messageViewportRef.current;
        if (nextViewport) nextViewport.scrollTop = previousTop + nextViewport.scrollHeight - previousHeight;
      });
    } catch (error) {
      setDetailError(await getApiErrorMessage(error, t("messages.status.page.olderLoadFailed", "이전 메시지를 불러오지 못했어요.")));
    } finally {
      setOlderLoading(false);
    }
  }

  async function submitMessage() {
    const normalized = text.trim();
    if (!threadId || !normalized || busy) return;
    setBusy("send");
    setDetailError(null);
    try {
      const message = await messagingClient.sendMessage(threadId, { text: normalized });
      shouldScrollToLatestRef.current = true;
      setDetail((current) => (current ? { ...current, messages: [...current.messages, message] } : current));
      setText("");
      void refreshThreads(true);
    } catch (error) {
      setDetailError(await getApiErrorMessage(error, t("messages.status.page.sendFailed", "메시지를 보내지 못했어요.")));
    } finally {
      setBusy(null);
    }
  }

  function sendMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void submitMessage();
  }

  async function acceptRequest() {
    if (!threadId || busy) return;
    setBusy("accept");
    try {
      setDetail(await messagingClient.acceptRequest(threadId));
      void refreshThreads(true);
    } catch (error) {
      setDetailError(await getApiErrorMessage(error, t("messages.status.page.acceptFailed", "메시지 요청을 수락하지 못했어요.")));
    } finally {
      setBusy(null);
    }
  }

  async function declineRequest() {
    if (!threadId || busy) return;
    setBusy("decline");
    try {
      await messagingClient.declineRequest(threadId);
      navigate("/messages?tab=requests");
      void refreshThreads();
    } catch (error) {
      setDetailError(await getApiErrorMessage(error, t("messages.status.page.declineFailed", "메시지 요청을 거절하지 못했어요.")));
    } finally {
      setBusy(null);
    }
  }

  async function toggleArchive() {
    if (!threadId || !selectedThread || busy) return;
    setBusy("archive");
    try {
      const archived = !selectedThread.archivedAt;
      await messagingClient.archiveThread(threadId, archived);
      navigate(archived ? "/messages" : `/messages/${encodeURIComponent(threadId)}`);
      void refreshThreads();
    } catch (error) {
      setDetailError(await getApiErrorMessage(error, t("messages.status.page.archiveFailed", "대화를 보관하지 못했어요.")));
    } finally {
      setBusy(null);
    }
  }

  async function toggleMute() {
    if (!threadId || !selectedThread || busy) return;
    setBusy("mute");
    try {
      const until = selectedThread.mutedUntil ? null : new Date(Date.now() + 8 * 60 * 60_000).toISOString();
      await messagingClient.muteThread(threadId, until);
      await refreshDetail(true);
    } catch (error) {
      setDetailError(await getApiErrorMessage(error, t("messages.status.page.muteFailed", "알림 설정을 변경하지 못했어요.")));
    } finally {
      setBusy(null);
    }
  }

  function requestBlockOtherUser() {
    const target = selectedThread?.otherUser;
    if (!target || busy || selectedThread?.blocked) return;
    setBlockConfirmTarget(target);
  }

  async function confirmBlockOtherUser() {
    if (!blockConfirmTarget || busy) return;
    const target = blockConfirmTarget;
    setBusy("block");
    try {
      await setCommunityMemberBlocked(target.id, true);
      setBlockConfirmTarget(null);
      await refreshDetail(true);
      void refreshThreads(true);
    } catch (error) {
      setBlockConfirmTarget(null);
      setDetailError(await getApiErrorMessage(error, t("messages.status.page.blockFailed", "회원을 차단하지 못했어요.")));
    } finally {
      setBusy(null);
    }
  }

  async function submitReport(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!reportTarget || busy) return;
    setBusy("report");
    try {
      await messagingClient.reportMessage(reportTarget.id, reportReason, reportDetails.trim());
      setReportTarget(null);
      setReportDetails("");
      setReportNotice(bt("신고가 접수되었어요. 운영팀에서 안전하게 검토할게요.", "Report submitted. Our moderation team will review it."));
    } catch (error) {
      setDetailError(await getApiErrorMessage(error, t("messages.status.page.reportFailed", "메시지를 신고하지 못했어요.")));
    } finally {
      setBusy(null);
    }
  }

  useEffect(() => {
    if (session.ready) {
      setSessionCheckTimedOut(false);
      return;
    }
    const timeoutId = window.setTimeout(() => setSessionCheckTimedOut(true), 4_500);
    return () => window.clearTimeout(timeoutId);
  }, [session.ready]);

  const messages = useMemo(() => detail?.messages ?? [], [detail]);

  const inboxSummary = !listLoading && !listError && threads.length > 0
    ? tab === "requests"
      ? t("messages.status.page.pendingSummary", { pending: threads.filter((thread) => thread.state === "pending").length, total: threads.length }, "수락 대기 중인 요청 {pending}개 · 전체 {total}개")
      : tab === "archived"
        ? bt(`보관한 대화 ${threads.length}개`, `${threads.length} archived conversations`)
        : (() => {
            const unread = threads.reduce((sum, thread) => sum + thread.unreadCount, 0);
            return unread > 0
              ? bt(`읽지 않은 메시지 ${unread}개 · 대화 ${threads.length}개`, `${unread} unread · ${threads.length} conversations`)
              : bt(`모든 대화를 읽었어요 · 대화 ${threads.length}개`, `All caught up · ${threads.length} conversations`);
          })()
    : null;

  if (!session.ready && !sessionCheckTimedOut) {
    return (
      <div data-route-pending="" className="grid min-h-[55dvh] place-items-center px-6 text-center">
        <div>
          <LoadingState variant="pulse" label={t("messages.status.page.sessionChecking", "로그인 상태 확인 중")} className="justify-center" />
          <p className="mt-3 text-sm text-fg-2 [word-break:keep-all]">{bt("로그인 상태를 확인하고 있어요.", "Checking your sign-in status.")}</p>
        </div>
      </div>
    );
  }

  if (!session.ready) {
    return (
      <Container size="prose" className="py-16 sm:py-24">
        <div role="alert" className="rounded-3xl border border-warn/35 bg-card p-8 text-center shadow-sm sm:p-12">
          <Mail size={36} className="mx-auto text-warn" aria-hidden="true" />
          <h1 className="mt-4 text-2xl font-bold">{bt("메시지", "Messages")}</h1>
          <p className="mt-2 text-sm leading-relaxed text-fg-2">{t("messages.status.page.sessionCheckFailed", "로그인 상태를 확인하지 못했어요. 현재 주소는 유지되며 연결이 돌아오면 다시 확인할 수 있어요.")}</p>
          <button type="button" onClick={() => window.location.reload()} className={buttonClass({ size: "sm", variant: "outline", className: "mt-5 h-auto min-h-11 min-w-11 [word-break:keep-all]" })}>{bt("다시 확인", "Check again")}</button>
        </div>
      </Container>
    );
  }

  if (!authenticated) {
    return (
      <Container size="wide" className="py-4 sm:py-8">
        {/* 손님: 바다를 건너는 원고 한 장, 이유 한 줄, 단추 하나. */}
        <SceneHead scene="balloon" title={bt("메시지", "Messages")}
          action={{ label: bt("로그인하기", "Log in"), icon: LogIn, onSelect: () => requestAuthModalOpen({ reason: "protected-action", source: "messages", mode: "login" }) }}>
          <p className="text-sm font-semibold [word-break:keep-all]">{bt("로그인 후 메시지를 확인할 수 있어요.", "Log in to read your messages.")}</p>
        </SceneHead>
      </Container>
    );
  }

  return (
    <Container size="wide" data-ui-experience={experienceLevel} className="py-4 sm:py-6">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold [word-break:keep-all] sm:text-3xl">{bt("메시지", "Messages")}</h1>
          <p className="mt-0.5 text-xs text-fg-2 [word-break:keep-all]">{bt("피드백·협업 제안을 비공개로 주고받아요.", "Private feedback and collaboration threads.")}</p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void Promise.all([refreshThreads(), refreshDetail()])}
            className={buttonClass({ size: "sm", variant: "quiet", className: "h-auto min-h-11 min-w-11 gap-1.5 [word-break:keep-all]" })}
          >
            <RefreshCw size={14} className={(listLoading || detailLoading) ? "animate-spin motion-reduce:animate-none" : ""} aria-hidden="true" />
            {bt("새로고침", "Refresh")}
          </button>
          <button type="button" onClick={() => setSettingsOpen(true)} className={buttonClass({ size: "sm", variant: "outline", className: "h-auto min-h-11 min-w-11 gap-1.5 [word-break:keep-all]" })}>
            <Settings2 size={14} aria-hidden="true" />
            {bt("설정", "Settings")}
          </button>
        </div>
      </div>

      {inboxSummary && (
        <p role="status" data-testid="messages-inbox-summary" className="mb-2 flex items-center gap-2 text-xs font-medium tabular-nums text-fg-2 [word-break:keep-all]">
          <span className="size-1.5 shrink-0 rounded-full bg-accent" aria-hidden="true" />
          <span>{inboxSummary}</span>
        </p>
      )}

      <div className="relative min-h-[26rem] lg:min-h-[620px] overflow-hidden rounded-3xl border border-line bg-panel shadow-sm lg:grid lg:grid-cols-[22rem_minmax(0,1fr)]">
        <aside className={cn("border-r border-line bg-card", showMobileList ? "block" : "hidden lg:block")}>
          <MessagesInboxTabs tab={tab} onChange={setTab} />
          <div id={MESSAGES_INBOX_PANEL_ID} role="tabpanel" aria-labelledby={messagesInboxTabId(tab)} tabIndex={0} className="focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent">
            {listError && threads.length > 0 && (
              <div role="alert" className="m-3 flex flex-wrap items-center gap-2 rounded-xl border border-danger/30 bg-danger-soft px-3 py-2 text-xs text-danger">
                <span>{listError}</span>
                <button type="button" onClick={() => void refreshThreads()} className="ml-auto inline-flex min-h-11 min-w-11 items-center px-2 font-semibold underline underline-offset-2 [word-break:keep-all]">{t("messages.status.page.retry", "다시 시도")}</button>
              </div>
            )}
            {!listLoading && threads.length > 0 && (
              <div className="flex items-center gap-2 border-b border-line p-2.5">
                <div className="relative min-w-0 flex-1">
                  <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-fg-3" aria-hidden="true" />
                  <QueryInput
                    type="search"
                    data-testid="messages-thread-search"
                    value={searchQuery}
                    onChange={(event) => updateInboxFilter({ q: event.target.value })}
                    placeholder={bt("상대·작품·내용 검색", "Search conversations")}
                    aria-label={bt("대화 상대·작품·내용 검색", "Search name, title, or message")}
                    className="min-h-11 w-full rounded-xl border border-line bg-bg pl-8 pr-11 text-base text-fg outline-none focus:border-accent sm:text-xs [&::-webkit-search-cancel-button]:hidden"
                  />
                  {searchQuery ? (
                    <button type="button" onClick={() => updateInboxFilter({ q: "" })} aria-label={bt("검색어 지우기", "Clear search")} className="absolute right-0 top-1/2 grid size-11 -translate-y-1/2 place-items-center rounded-xl text-fg-3 transition-colors duration-150 hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none">
                      <X size={14} aria-hidden="true" />
                    </button>
                  ) : null}
                </div>
                <button
                  type="button"
                  data-testid="messages-unread-only-toggle"
                  aria-pressed={unreadOnly}
                  onClick={() => updateInboxFilter({ unread: !unreadOnly })}
                  className={cn(
                    "min-h-11 min-w-11 shrink-0 rounded-xl border px-3 text-xs font-semibold transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [word-break:keep-all]",
                    unreadOnly ? "border-accent bg-accent-soft text-fg" : "border-line bg-bg text-fg-2 hover:border-accent/45 hover:text-fg",
                  )}
                >
                  {bt("안 읽음만", "Unread")}
                </button>
              </div>
            )}
            {listLoading ? (
              <ThreadListSkeleton />
            ) : threads.length === 0 ? (
              listError ? (
                <div role="alert" className="grid min-h-72 place-items-center p-5 text-center">
                  <div>
                    <ShieldAlert size={30} className="mx-auto text-danger" />
                    <p className="mt-3 text-sm font-medium text-danger">{listError}</p>
                    <p className="mt-1 text-xs text-fg-2">{t("messages.status.page.retryNetworkGuide", "네트워크 상태를 확인한 뒤 다시 시도해 주세요.")}</p>
                    <button type="button" onClick={() => void refreshThreads()} className={buttonClass({ size: "sm", variant: "outline", className: "mt-4 h-auto min-h-11 min-w-11 [word-break:keep-all]" })}>{t("messages.status.page.retry", "다시 시도")}</button>
                  </div>
                </div>
              ) : (
                <EmptyInbox tab={tab} />
              )
            ) : filteredThreads.length === 0 ? (
              <div data-testid="messages-filter-empty" className="grid min-h-56 place-items-center p-5 text-center [word-break:keep-all]">
                <div>
                  <p className="text-sm font-semibold text-fg">{bt("조건에 맞는 대화가 없어요.", "No conversations match these filters.")}</p>
                  <button type="button" onClick={() => updateInboxFilter({ q: "", unread: false })} className={buttonClass({ size: "sm", variant: "outline", className: "mt-3 h-auto min-h-11 min-w-11 [word-break:keep-all]" })}>
                    {bt("필터 초기화", "Reset filters")}
                  </button>
                </div>
              </div>
            ) : (
              <div className="max-h-[660px] overflow-y-auto overscroll-contain">
                {filteredThreads.map((thread) => (
                  <ThreadListItem key={thread.id} thread={thread} selected={thread.id === threadId} tab={tab} />
                ))}
                {threadsHasMore && (
                  <button type="button" disabled={threadsLoadingMore} onClick={() => void loadMoreThreads()} className={buttonClass({ size: "sm", variant: "outline", className: "mx-auto my-3 flex h-auto min-h-11 min-w-11 [word-break:keep-all]" })}>
                    {threadsLoadingMore ? bt("불러오는 중…", "Loading…") : bt("대화 더 보기", "Show more conversations")}
                  </button>
                )}
              </div>
            )}
          </div>
        </aside>

        <div className={cn("relative min-w-0 bg-bg", showMobileList ? "hidden lg:block" : "block")}>
          {!threadId ? (
            <div className="grid min-h-[26rem] lg:min-h-[620px] place-items-center p-8">
              <ActionableEmptyState
                icon={MessageSquareText}
                art="notifications"
                title={bt("대화를 선택해 주세요.", "Select a conversation.")}
                description={t("messages.status.page.noThreadSelectedDescription", "왼쪽 목록에서 대화를 고르면 여기서 이어서 이야기할 수 있어요. 메시지 요청은 수락하기 전까지 추가 메시지가 오지 않아요.")}
                primary={{ href: "/creators", label: bt("창작자 찾아 메시지 보내기", "Find a creator to message") }}
                className="w-full max-w-lg"
              />
            </div>
          ) : detailLoading ? (
            <ConversationSkeleton />
          ) : detailError && !detail ? (
            <div className="grid min-h-[26rem] lg:min-h-[620px] place-items-center p-8 text-center">
              <div>
                <ShieldAlert size={34} className="mx-auto text-danger" aria-hidden="true" />
                <p className="mt-3 text-sm text-danger">{detailError}</p>
                <button type="button" onClick={() => void refreshDetail()} className={buttonClass({ size: "sm", variant: "outline", className: "mt-4 h-auto min-h-11 min-w-11 [word-break:keep-all]" })}>{t("messages.status.page.retry", "다시 시도")}</button>
              </div>
            </div>
          ) : detail && selectedThread ? (
            <div className="flex min-h-[26rem] lg:min-h-[620px] flex-col">
              <MessagesConversationHeader
                thread={selectedThread}
                tab={tab}
                busy={Boolean(busy)}
                onToggleMute={() => void toggleMute()}
                onToggleArchive={() => void toggleArchive()}
                onBlock={requestBlockOtherUser}
                menuTriggerRef={blockMenuTriggerRef}
              />

              {detailError && <p role="alert" className="border-b border-danger/30 bg-danger-soft px-4 py-2 text-xs text-danger">{detailError}</p>}
              {reportNotice && <p role="status" className="border-b border-good/30 bg-good/10 px-4 py-2 text-xs text-fg">{reportNotice}</p>}

              {selectedThread.incomingRequest && (
                <section className="border-b border-line bg-warning-soft/60 px-4 py-4 sm:px-6">
                  <p className="text-sm font-semibold">{bt(`${selectedThread.otherUser.name} 님의 메시지 요청이에요.`, `Message request from ${selectedThread.otherUser.name}.`)}</p>
                  <p className="mt-1 text-xs text-fg-2">{bt("수락한 뒤에만 서로 추가 메시지를 보낼 수 있어요.", "You can exchange additional messages only after accepting.")}</p>
                  <div className="mt-3 flex gap-2">
                    <button type="button" onClick={() => void acceptRequest()} disabled={Boolean(busy)} className={buttonClass({ size: "sm", variant: "solid", className: "h-auto min-h-11 min-w-11 gap-1.5 [word-break:keep-all]" })}>
                      <Check size={14} aria-hidden="true" /> {bt("수락", "Accept")}
                    </button>
                    <button type="button" onClick={() => void declineRequest()} disabled={Boolean(busy)} className={buttonClass({ size: "sm", variant: "outline", className: "h-auto min-h-11 min-w-11 [word-break:keep-all]" })}>{bt("거절", "Decline")}</button>
                  </div>
                </section>
              )}

              {selectedThread.blocked && (
                <div className="flex items-center gap-2 border-b border-danger/20 bg-danger-soft px-4 py-2 text-xs text-danger">
                  <BellOff size={14} aria-hidden="true" /> {t("messages.status.page.blockedBanner", "차단 관계에서는 새 메시지를 보낼 수 없어요.")}
                </div>
              )}

              <div ref={messageViewportRef} className="flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 py-5 sm:px-6">
                {detail.nextBefore ? (
                  <div className="flex justify-center pb-1">
                    <button type="button" onClick={() => void loadOlderMessages()} disabled={olderLoading} className={buttonClass({ size: "sm", variant: "quiet", className: "h-auto min-h-11 min-w-11 gap-1.5 [word-break:keep-all]" })}>
                      {olderLoading ? <LoaderCircle size={14} className="animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <RefreshCw size={14} aria-hidden="true" />}
                      {bt("이전 메시지 불러오기", "Load earlier messages")}
                    </button>
                  </div>
                ) : null}
                {messages.map((message, index) => {
                  const previous = messages[index - 1];
                  const showDivider = !previous || messageDayKey(previous.createdAt) !== messageDayKey(message.createdAt);
                  return (
                    <Fragment key={message.id}>
                      {showDivider && <MessageDayDivider label={messageDayLabel(message.createdAt)} />}
                      <MessageBubble message={message} otherUser={selectedThread.otherUser} onReport={setReportTarget} />
                    </Fragment>
                  );
                })}
              </div>

              <form onSubmit={sendMessage} className="border-t border-line bg-card p-3 sm:p-4">
                <div className="flex items-end gap-2 rounded-2xl border border-line bg-bg p-2 focus-within:border-accent">
                  <textarea
                    value={text}
                    onChange={(event) => setText(event.target.value.slice(0, 2_000))}
                    onKeyDown={(event) => {
                      if ((event.ctrlKey || event.metaKey) && event.key === "Enter" && !event.nativeEvent.isComposing) {
                        event.preventDefault();
                        void submitMessage();
                      }
                    }}
                    disabled={!selectedThread.canReply || Boolean(busy)}
                    rows={2}
                    aria-label={bt("메시지 입력", "Message input")}
                    placeholder={selectedThread.state === "pending" ? bt("요청이 수락되면 답장할 수 있어요.", "You can reply once the request is accepted.") : selectedThread.blocked ? t("messages.status.page.blockedPlaceholder", "차단 관계에서는 메시지를 보낼 수 없어요.") : bt("메시지를 입력하세요.", "Type a message.")}
                    className="min-h-11 flex-1 resize-none bg-transparent px-2 py-2 text-base outline-none placeholder:text-fg-3 disabled:cursor-not-allowed sm:text-sm"
                  />
                  <button
                    type="submit"
                    disabled={!selectedThread.canReply || !text.trim() || Boolean(busy)}
                    className="grid size-11 shrink-0 place-items-center rounded-xl bg-accent text-on-accent transition-colors duration-150 hover:bg-accent-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-40 motion-reduce:transition-none"
                    aria-label={bt("메시지 보내기", "Send message")}
                  >
                    {busy === "send" ? <LoaderCircle size={17} className="animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <Send size={17} aria-hidden="true" />}
                  </button>
                </div>
                <div className="mt-1.5 flex flex-wrap justify-between gap-x-3 gap-y-1 px-1 text-xs text-fg-3">
                  <span>{bt("외부 링크는 열기 전 주소를 확인하세요 · Ctrl/⌘+Enter 전송", "Verify external links before opening · Ctrl/⌘+Enter to send")}</span>
                  <span className="tabular-nums">{text.length.toLocaleString(lang === "en" ? "en-US" : "ko-KR")}/2,000</span>
                </div>
              </form>
            </div>
          ) : null}
        </div>

        {settingsOpen && <MessagingSettingsPanel onClose={() => setSettingsOpen(false)} />}
      </div>

      <details
        key={experienceLevel}
        open={isExpert}
        data-testid="messages-inbox-guide-disclosure"
        className="group/inbox-guide mt-4 rounded-2xl border border-line bg-card/70 px-4 py-1 [word-break:keep-all]"
      >
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-xs font-semibold text-fg-2 transition-colors duration-150 hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none [&::-webkit-details-marker]:hidden">
          <span className="inline-flex min-w-0 items-center gap-2">
            <span>{bt("메시지함 안내 · 대화 현황", "Inbox guide & summary")}</span>
            {!listLoading && !listError && threads.length > 0 ? (
              <span className="rounded-full bg-raised px-2 py-0.5 text-xs font-semibold tabular-nums text-fg">
                {bt(`${threads.length}개`, `${threads.length}`)}
              </span>
            ) : null}
          </span>
          <ChevronDown size={15} aria-hidden="true" className="shrink-0 transition-transform duration-150 group-open/inbox-guide:rotate-180 motion-reduce:transition-none" />
        </summary>
        <div className="space-y-3 divide-y divide-line/60 border-t border-line/70 py-3 [&>*+*]:pt-3">
          <ModuleOnboardingFor moduleId="messages" className="rounded-none border-0 border-transparent bg-transparent p-0 sm:p-0" />
          {!listLoading && !listError && threads.length > 0 ? (
            <MessagesInboxVisualHud threads={threads} tab={tab} className="mb-0 rounded-none border-0 border-transparent bg-transparent p-0 sm:px-0" />
          ) : null}
        </div>
      </details>

      {blockConfirmTarget && (
        <div
          className="fixed inset-0 z-50 grid place-items-center bg-canvas/80 p-4"
          role="presentation"
          onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) setBlockConfirmTarget(null); }}
        >
          <div ref={blockDialogRef} data-testid="messages-block-confirm-dialog" role="dialog" aria-modal="true" aria-labelledby="message-block-confirm-title" className="max-h-[calc(100dvh-2rem)] w-full max-w-md overflow-y-auto overscroll-contain rounded-2xl border border-line bg-card p-5 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-danger-soft text-danger"><CircleSlash2 size={18} aria-hidden="true" /></span>
                <h2 id="message-block-confirm-title" className="text-lg font-bold text-fg break-keep">
                  {bt(`${blockConfirmTarget.name} 님을 차단할까요?`, `Block ${blockConfirmTarget.name}?`)}
                </h2>
              </div>
              <button type="button" disabled={busy === "block"} onClick={() => setBlockConfirmTarget(null)} className="grid size-11 shrink-0 place-items-center rounded-xl transition-colors duration-150 hover:bg-raised motion-reduce:transition-none" aria-label={bt("차단 확인 창 닫기", "Close block confirmation")}>
                <X size={17} aria-hidden="true" />
              </button>
            </div>
            <p className="mt-3 text-sm leading-relaxed text-fg-2 break-keep">
              {bt("차단하면 이후 새 메시지를 주고받을 수 없어요. 설정에서 언제든 차단을 해제할 수 있어요.", "Blocked members can no longer send or receive new messages with you. You can unblock them anytime in settings.")}
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" data-testid="messages-block-cancel" disabled={busy === "block"} onClick={() => setBlockConfirmTarget(null)} className={buttonClass({ size: "sm", variant: "outline", className: "h-auto min-h-11 min-w-11 [word-break:keep-all]" })}>
                {bt("취소", "Cancel")}
              </button>
              <button type="button" data-testid="messages-block-confirm" disabled={busy === "block"} onClick={() => void confirmBlockOtherUser()} className={buttonClass({ size: "sm", variant: "solid", className: "h-auto min-h-11 min-w-11 gap-1.5 [word-break:keep-all]" })}>
                {busy === "block" ? <LoaderCircle size={14} className="animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <CircleSlash2 size={14} aria-hidden="true" />}
                {bt("차단하기", "Block user")}
              </button>
            </div>
          </div>
        </div>
      )}

      {reportTarget && (
        <div
          className="fixed inset-0 z-50 grid place-items-center bg-canvas/80 p-4"
          role="presentation"
          onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) setReportTarget(null); }}
        >
          <form ref={reportDialogRef} onSubmit={submitReport} className="max-h-[calc(100dvh-2rem)] w-full max-w-md overflow-y-auto overscroll-contain rounded-2xl border border-line bg-card p-5 shadow-2xl" role="dialog" aria-modal="true" aria-labelledby="message-report-title">
            <div className="flex items-center justify-between">
              <h2 id="message-report-title" className="text-lg font-bold">{bt("메시지 신고", "Report message")}</h2>
              <button type="button" disabled={busy === "report"} onClick={() => setReportTarget(null)} className="grid size-11 place-items-center rounded-xl transition-colors duration-150 hover:bg-raised motion-reduce:transition-none" aria-label={bt("신고 창 닫기", "Close report dialog")}><X size={17} aria-hidden="true" /></button>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-fg-2">{bt("신고한 메시지와 주변 대화가 운영 검토용 증거로 안전하게 보관돼요.", "The reported message and surrounding conversation are kept securely as evidence for review.")}</p>
            <label className="mt-4 block text-sm font-medium">
              {bt("신고 사유", "Reason")}
              <select value={reportReason} onChange={(event) => setReportReason(event.target.value as MessagingReportReason)} className="mt-2 h-11 w-full rounded-xl border border-line bg-bg px-3 text-base outline-none focus:border-accent sm:text-sm">
                {REPORT_OPTIONS.map((option) => <option key={option.value} value={option.value}>{bt(option.label, option.labelEn)}</option>)}
              </select>
            </label>
            <label className="mt-4 block text-sm font-medium">
              {bt("상세 내용", "Details")} <span className="font-normal text-fg-3">{bt("(선택)", "(optional)")}</span>
              <textarea value={reportDetails} onChange={(event) => setReportDetails(event.target.value.slice(0, 1_000))} rows={4} className="mt-2 w-full resize-none rounded-xl border border-line bg-bg px-3 py-2 text-base outline-none focus:border-accent sm:text-sm" />
            </label>
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" disabled={busy === "report"} onClick={() => setReportTarget(null)} className={buttonClass({ size: "sm", variant: "outline", className: "h-auto min-h-11 min-w-11 [word-break:keep-all]" })}>{bt("취소", "Cancel")}</button>
              <button type="submit" disabled={busy === "report"} className={buttonClass({ size: "sm", variant: "solid", className: "h-auto min-h-11 min-w-11 gap-1.5 [word-break:keep-all]" })}>
                {busy === "report" ? <LoaderCircle size={14} className="animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <Flag size={14} aria-hidden="true" />} {bt("신고 접수", "Submit report")}
              </button>
            </div>
          </form>
        </div>
      )}
    </Container>
  );
}
