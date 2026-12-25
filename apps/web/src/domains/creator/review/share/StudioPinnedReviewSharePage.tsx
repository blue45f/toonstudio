import { MoreMenu } from "@/shared/components/scene/MoreMenu";
import { PageExtrasDock } from "@/shared/components/scene/PageExtras";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import { SiteDisclosure } from "@/domains/legal/public/site-disclosure";
import { preferredScrollBehavior } from "@/shared/lib/preferred-scroll-behavior";
import {
  BookOpen,
  ChevronLeft,
  ChevronRight,
  GalleryHorizontal,
  LoaderCircle,
  MapPin,
  MessageSquareText,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import {
  pinnedShareAccessSchema,
  type PinnedShareAccess,
  type PinnedShareView,
} from "@toonstudio/studio-project-model/pinned-review-share";

import { getApiErrorMessage } from "@/platform/api";
import { creatorSub2StatusText } from "../../status-i18n/studio-sub-extended-status-i18n";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";
import { normalizeReviewCommentText } from "../../production-hub/production-comment-retry-guard";
import { StudioReviewImageViewport } from "../../virtual-space/StudioReviewImageViewport";
import {
  loadPinnedReviewSharePage,
  submitPinnedReviewShareDecision,
  submitPinnedReviewShareFeedback,
  viewPinnedReviewShare,
} from "./studio-pinned-review-share-client";
import { StudioMobileReviewBar } from "./mobile-review-bar";
import { bodyWithPin, pinFromPointer, REVIEW_COMMENT_MAX_LENGTH, type ReviewPin } from "./mobile-review-pin";
import { readOwnPinnedFeedback, rememberOwnPinnedFeedback } from "./own-pinned-feedback";
import { pinnedFeedbackByPage, pinnedSpotFocus, type PinnedFeedbackNote, type PinnedShareFeedback, type PinnedSpotFocus } from "./pinned-feedback-notes";
import { pinnedReviewDate } from "./pinned-review-date";
import { PinnedFeedbackList, PinnedFeedbackPins } from "./PinnedFeedbackNotes";

function purposeLabel(purpose: PinnedShareView["purpose"], bt: ReturnType<typeof useBilingual>): string {
  if (purpose === "mentoring") return bt("멘토링 제출본", "Mentoring copy");
  if (purpose === "showcase") return bt("공개 전시본", "Public showcase copy");
  return bt("외부 검토본", "External review copy");
}

/** 서버가 손님에게 다른 검토자의 이름 대신 적어 보내는 말. */
const HIDDEN_REVIEWER_NAME = "외부 검수자";

function accessFromLocation(shareId: string | undefined, token: string): PinnedShareAccess | null {
  if (shareId && token) return null;
  const candidate = token ? { token } : shareId ? { publicId: shareId } : null;
  if (!candidate) return null;
  const parsed = pinnedShareAccessSchema.safeParse(candidate);
  return parsed.success ? parsed.data : null;
}

function resolveRequestedShareOrdinal(
  search: string,
  pages: PinnedShareView["pages"],
): { readonly explicit: boolean; readonly ordinal: number | null; readonly mismatch: boolean } {
  const params = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  if (params.getAll("ordinal").length > 1 || params.getAll("page").length > 1) {
    return { explicit: true, ordinal: null, mismatch: true };
  }
  if (params.has("ordinal")) {
    const raw = params.get("ordinal")?.trim() ?? "";
    const parsed = /^\d+$/u.test(raw) ? Number(raw) : Number.NaN;
    const matched = Number.isInteger(parsed) ? pages.find((page) => page.ordinal === parsed) ?? null : null;
    return { explicit: true, ordinal: matched?.ordinal ?? null, mismatch: matched === null };
  }
  if (params.has("page")) {
    const raw = params.get("page")?.trim() ?? "";
    const parsed = /^\d+$/u.test(raw) ? Number(raw) : Number.NaN;
    const matched = Number.isInteger(parsed) && parsed >= 1
      ? pages.find((page) => page.ordinal + 1 === parsed) ?? null
      : null;
    return { explicit: true, ordinal: matched?.ordinal ?? null, mismatch: matched === null };
  }
  return { explicit: false, ordinal: pages[0]?.ordinal ?? null, mismatch: false };
}

/** 검수 링크를 열 수 없을 때: 이유를 추측할 수 있게 알려 주고, 막다른 화면 대신 다음 행동을 제시한다. */
function PinnedReviewUnavailable({ message, canRetry, onRetry }: {
  readonly message: string;
  readonly canRetry: boolean;
  readonly onRetry: () => void;
}) {
  const bt = useBilingual("StudioPinnedReviewSharePage");
  const reasons = [
    bt("링크 끝부분(#token=…)이 복사 중에 잘렸을 수 있어요.", "The end of the link (#token=…) may have been cut off."),
    bt("공유 기간이 끝났거나 공유한 사람이 링크를 폐기했을 수 있어요.", "The share may have expired or been revoked."),
    bt("검수본이 새 버전으로 바뀌어 새 링크가 필요할 수 있어요.", "A newer review version may need a new link."),
  ];
  return <div className="min-h-dvh bg-canvas px-4 py-4 text-fg sm:py-6">
    <div className="mx-auto w-full max-w-5xl">
      <SceneHead
        scene="lost"
        size="strip"
        title={bt("검수 링크", "Review link")}
        action={canRetry
          ? { label: bt("다시 시도", "Try again"), icon: RefreshCw, onSelect: onRetry }
          : { label: bt("공개 검수본 보기", "See public reviews"), icon: GalleryHorizontal, to: "/showcase/reviews" }}
        moreLabel={bt("더보기", "More")}
        more={[
          ...(canRetry ? [{ label: bt("공개 검수본 보기", "See public reviews"), icon: GalleryHorizontal, to: "/showcase/reviews" }] : []),
          { label: bt("샘플 검수 화면 둘러보기", "Explore a sample review"), icon: BookOpen, to: "/production/projects/sample-project/episodes/episode-12" },
        ]}
      />
      <section role="alert" className="mt-8 text-center">
        <h2 className="text-balance break-keep text-base font-semibold">{creatorSub2StatusText("studio.creatorSub2.status.reviewShare.unavailableTitle", "고정 검수본을 열 수 없어요")}</h2>
        <p className="mt-1 break-keep text-sm leading-6 text-fg-2">{message}</p>
      </section>
      <SiteDisclosure title={bt("이유와 해결", "Why and what to do")} className="mt-6">
        <ul className="space-y-2 text-sm leading-6 text-fg-2">
          {reasons.map((reason) => <li key={reason} className="flex gap-2 break-keep"><span aria-hidden="true" className="mt-2.5 size-1.5 shrink-0 rounded-full bg-fg-3" />{reason}</li>)}
        </ul>
        <p className="mt-3 text-sm text-fg-2">{bt("링크를 보낸 분께 새 검수 링크를 요청해 주세요.", "Ask the sender for a new review link.")}</p>
      </SiteDisclosure>
    </div>
  </div>;
}

export function StudioPinnedReviewSharePage() {
  const bt = useBilingual("StudioPinnedReviewSharePage");
  const { shareId } = useParams<{ shareId?: string }>();
  const { hash, pathname, search } = useLocation();
  const navigate = useNavigate();
  const searchRef = useRef(search);
  searchRef.current = search;
  const token = new URLSearchParams(hash.startsWith("#") ? hash.slice(1) : hash).get("token") ?? "";
  const access = useMemo(() => accessFromLocation(shareId, token), [shareId, token]);
  const accessKey = JSON.stringify(access);
  const [view, setView] = useState<PinnedShareView | null>(null);
  const [selectedOrdinal, setSelectedOrdinal] = useState<number | null>(null);
  const [pageMismatch, setPageMismatch] = useState(false);
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [imageReloadTick, setImageReloadTick] = useState(0);
  const [loading, setLoading] = useState(true);
  const [imageLoading, setImageLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [reviewerName, setReviewerName] = useState("");
  const [body, setBody] = useState("");
  const [decisionNote, setDecisionNote] = useState("");
  const [deciding, setDeciding] = useState(false);
  const [reviewPin, setReviewPin] = useState<ReviewPin | null>(null);
  const pictureRef = useRef<HTMLElement>(null);
  const [pinArmed, setPinArmed] = useState(false);
  const [commentOpen, setCommentOpen] = useState(false);
  const decisionAttempt = useRef<{ fingerprint: string; id: string } | null>(null);
  const generation = useRef<object>({});
  const authorityRequest = useRef(0);
  const imageAuthority = useRef<object | null>(null);
  const resumeImageAfterVerification = useRef(false);
  const imageRequest = useRef<AbortController | null>(null);
  const submittingRef = useRef(false);
  const feedbackAttempt = useRef<{ fingerprint: string; id: string } | null>(null);
  const [feedbackRetryAvailable, setFeedbackRetryAvailable] = useState(false);
  /** 이 화면에서 방금 보낸 의견. 저장소가 막힌 브라우저에서도 화면을 닫을 때까지 보인다. */
  const [justSent, setJustSent] = useState<readonly PinnedShareFeedback[]>([]);
  const [activeNoteId, setActiveNoteId] = useState<string | null>(null);
  const [spotFocus, setSpotFocus] = useState<PinnedSpotFocus | undefined>(undefined);

  const refresh = useCallback(async (retainPage = false) => {
    const own = generation.current;
    const request = ++authorityRequest.current;
    if (!access || document.visibilityState === "hidden") {
      setLoading(false);
      if (!access) setError(creatorSub2StatusText("studio.creatorSub2.status.reviewShare.invalidLink", "검토 링크가 올바르지 않아요."));
      return;
    }
    setLoading(true); setError(null);
    try {
      const next = await viewPinnedReviewShare(access);
      if (own !== generation.current || request !== authorityRequest.current) return;
      setView(next);
      imageAuthority.current = own;
      const requested = resolveRequestedShareOrdinal(searchRef.current, next.pages);
      setPageMismatch(!retainPage && requested.mismatch);
      setSelectedOrdinal((current) => retainPage && current !== null && next.pages.some((page) => page.ordinal === current)
        ? current : requested.ordinal);
      if (resumeImageAfterVerification.current) {
        resumeImageAfterVerification.current = false;
        setImageReloadTick((current) => current + 1);
      }
    } catch (cause) {
      if (own === generation.current && request === authorityRequest.current) {
        imageRequest.current?.abort();
        imageAuthority.current = null;
        setImageUrl((current) => { if (current) URL.revokeObjectURL(current); return null; });
        setView(null);
        const message = await getApiErrorMessage(cause, creatorSub2StatusText("studio.creatorSub2.status.reviewShare.linkExpired", "링크가 만료되었거나 접근이 철회됐어요."));
        if (own === generation.current && request === authorityRequest.current) setError(message);
      }
    } finally {
      if (own === generation.current && request === authorityRequest.current) setLoading(false);
    }
  }, [access]);

  useEffect(() => {
    generation.current = {};
    feedbackAttempt.current = null;
    imageRequest.current?.abort();
    imageAuthority.current = null;
    resumeImageAfterVerification.current = false;
    setView(null); setSelectedOrdinal(null); setImageUrl(null); setError(null); setNotice(null); setLoading(true);
    setJustSent([]); setActiveNoteId(null); setSpotFocus(undefined);
    void refresh();
    const focus = () => { void refresh(true); };
    const visibility = () => {
      if (document.visibilityState === "hidden") {
        generation.current = {}; imageRequest.current?.abort(); imageAuthority.current = null;
        setImageUrl((current) => { if (current) URL.revokeObjectURL(current); return null; });
      } else {
        generation.current = {}; resumeImageAfterVerification.current = true; void refresh(true);
      }
    };
    globalThis.addEventListener("focus", focus);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      generation.current = {};
      imageRequest.current?.abort();
      globalThis.removeEventListener("focus", focus);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [accessKey, refresh]);

  useEffect(() => {
    if (!view) return;
    const delay = Math.max(1_000, Date.parse(view.leaseExpiresAt) - Date.now() - 1_000);
    const timer = setTimeout(() => { void refresh(true); }, delay);
    return () => clearTimeout(timer);
  }, [refresh, view]);

  useEffect(() => {
    const own = generation.current;
    const controller = new AbortController();
    imageRequest.current = controller;
    setImageUrl((current) => { if (current) URL.revokeObjectURL(current); return null; });
    // 복귀한 화면은 같은 페이지라도 새 권한 확인이 끝난 세대에서만 이미지를 읽는다.
    if (!access || selectedOrdinal === null || imageAuthority.current !== own || document.visibilityState === "hidden") return () => controller.abort();
    setImageLoading(true); setError(null);
    void loadPinnedReviewSharePage(access, selectedOrdinal, controller.signal)
      .then((blob) => {
        if (own !== generation.current || controller.signal.aborted) return;
        setImageUrl(URL.createObjectURL(blob));
      })
      .catch(async (cause) => {
        if (own !== generation.current || controller.signal.aborted) return;
        const message = await getApiErrorMessage(cause, creatorSub2StatusText("studio.creatorSub2.status.reviewShare.imageLoadFailed", "선택한 검수 이미지를 불러오지 못했어요."));
        if (own === generation.current && !controller.signal.aborted) setError(message);
      })
      .finally(() => { if (own === generation.current && !controller.signal.aborted) setImageLoading(false); });
    return () => controller.abort();
  }, [access, selectedOrdinal, imageReloadTick]);

  useEffect(() => () => { if (imageUrl) URL.revokeObjectURL(imageUrl); }, [imageUrl]);

  const remembered = useMemo(() => view ? readOwnPinnedFeedback(view.id) : [], [view]);
  // 서버는 손님에게 의견을 돌려주지 않는다. 보낸 사람은 이 브라우저에 남긴 자기 글을 본다.
  const sentFeedback = useMemo(() => [...(view?.feedback ?? []), ...remembered, ...justSent], [justSent, remembered, view?.feedback]);
  const sentPages = useMemo(() => pinnedFeedbackByPage(sentFeedback), [sentFeedback]);
  const currentNotes = sentPages.find((page) => page.ordinal === selectedOrdinal)?.notes ?? [];
  const currentIndex = view?.pages.findIndex((page) => page.ordinal === selectedOrdinal) ?? -1;
  const currentPage = currentIndex >= 0 ? view?.pages[currentIndex] ?? null : null;

  const selectShareOrdinal = (nextOrdinal: number) => {
    setReviewPin(null); setPinArmed(false);
    setPageMismatch(false);
    setSelectedOrdinal(nextOrdinal);
    const nextParams = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
    nextParams.delete("ordinal");
    nextParams.set("page", String(nextOrdinal + 1));
    navigate({ pathname, search: `?${nextParams.toString()}`, hash }, { replace: true });
  };

  const showSentNote = (ordinal: number, note: PinnedFeedbackNote) => {
    if (ordinal !== selectedOrdinal) selectShareOrdinal(ordinal);
    setActiveNoteId(note.id);
    setSpotFocus((current) => pinnedSpotFocus(note, (current?.request ?? 0) + 1));
  };

  const submitFeedback = async () => {
    if (!access || !view || view.role !== "commenter" || selectedOrdinal === null || !reviewerName.trim() || !body.trim() || submitting || submittingRef.current) return;
    const own = generation.current;
    const normalizedName = reviewerName.trim();
    const normalizedBody = bodyWithPin(body.trim(), reviewPin);
    const fingerprint = JSON.stringify({ pageOrdinal: selectedOrdinal, reviewerName: normalizedName, body: normalizeReviewCommentText(normalizedBody) });
    if (feedbackAttempt.current?.fingerprint !== fingerprint) {
      feedbackAttempt.current = { fingerprint, id: crypto.randomUUID() };
    }
    const feedbackId = feedbackAttempt.current.id;

    const alreadyRecorded = sentFeedback.some(
      (item) =>
        item.id === feedbackId
        || (item.pageOrdinal === selectedOrdinal
          && item.reviewerName === normalizedName
          && normalizeReviewCommentText(item.body) === normalizeReviewCommentText(normalizedBody)),
    );
    if (alreadyRecorded) {
      feedbackAttempt.current = null;
      setFeedbackRetryAvailable(false);
      setError(null);
      setBody("");
      setNotice(bt("이 페이지에 같은 의견을 이미 보냈어요. 한 번 더 보내지 않았어요.", "You already sent the same comment for this page, so it was not sent again."));
      return;
    }

    submittingRef.current = true;
    setSubmitting(true); setError(null); setNotice(null);
    try {
      const recorded = await submitPinnedReviewShareFeedback(access, {
        id: feedbackId,
        pageOrdinal: selectedOrdinal,
        reviewerName: normalizedName,
        body: normalizedBody,
      });
      rememberOwnPinnedFeedback(view.id, view.expiresAt, recorded);
      if (own !== generation.current) return;
      setJustSent((current) => [...current, recorded]);
      feedbackAttempt.current = null;
      setFeedbackRetryAvailable(false);
      setBody(""); setReviewPin(null);
      setNotice(bt("의견을 보냈어요. 링크를 보낸 사람이 볼 수 있어요.", "Comment sent. The person who shared this link can read it."));
      await refresh(true);
    } catch (cause) {
      const message = await getApiErrorMessage(cause, creatorSub2StatusText("studio.creatorSub2.status.reviewShare.feedbackConfirmFailed", "의견 저장 결과를 확인하지 못했어요."));
      if (own === generation.current) {
        setFeedbackRetryAvailable(true);
        setError(`${message}${creatorSub2StatusText("studio.creatorSub2.status.reviewShare.feedbackRetrySuffix", " 같은 내용으로 다시 시도하면 중복 의견을 만들지 않아요.")}`);
      }
    } finally {
      submittingRef.current = false;
      if (own === generation.current) setSubmitting(false);
    }
  };

  const submitDecision = async (decision: "approved" | "changes-requested") => {
    if (!access || !view || view.guestDecision !== "approve-or-request-changes" || deciding) return;
    const name = reviewerName.trim();
    const note = decisionNote.trim();
    if (!name || (decision === "changes-requested" && !note)) return;
    const fingerprint = JSON.stringify({ decision, reviewerName: name, note });
    if (decisionAttempt.current?.fingerprint !== fingerprint) {
      decisionAttempt.current = { fingerprint, id: crypto.randomUUID() };
    }
    setDeciding(true); setError(null); setNotice(null);
    try {
      await submitPinnedReviewShareDecision(access, {
        id: decisionAttempt.current.id,
        reviewerName: name,
        decision,
        note,
      });
      decisionAttempt.current = null;
      setDecisionNote("");
      setNotice(decision === "approved" ? bt("승인을 기록했어요.", "Approval recorded.") : bt("수정 요청을 기록했어요.", "Change request recorded."));
      await refresh(true);
    } catch (cause) {
      const message = await getApiErrorMessage(cause, bt("결정이 저장됐는지 확인하지 못했어요.", "Could not confirm that your decision was saved."));
      setError(message);
    } finally {
      setDeciding(false);
    }
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    await submitFeedback();
  };

  if (loading && !view) {
    return <div className="flex min-h-dvh items-center justify-center bg-canvas p-6 text-fg">
      <p className="flex items-center gap-3 rounded-2xl border border-line bg-card px-5 py-4 text-sm font-semibold" role="status">
        <LoaderCircle className="size-5 animate-spin text-accent" aria-hidden="true" /> {bt("고정 검수본을 확인하는 중…", "Checking the pinned review…")}
      </p>
    </div>;
  }

  if (!view) {
    return <PinnedReviewUnavailable
      message={error ?? creatorSub2StatusText("studio.creatorSub2.status.reviewShare.linkExpiredOrRevoked", "링크가 만료되었거나 접근 권한이 철회됐어요.")}
      canRetry={Boolean(access)}
      onRetry={() => void refresh()}
    />;
  }

  return (
    <div className="min-h-dvh bg-canvas text-fg">
    <header className="scene-head mx-auto max-w-7xl px-4 pt-3 sm:px-6">
      <div className="pr-14">
        <h1 className="m-0 break-keep text-2xl font-extrabold tracking-tight sm:text-3xl">{view.title}</h1>
        {view.instructions ? <p className="mt-1 max-w-3xl whitespace-pre-wrap text-base text-fg-2">{view.instructions}</p> : null}
      </div>
      <PageExtrasDock>
        <div className="grid gap-1.5 text-sm text-fg-2">
          <p className="font-bold text-fg">ToonStudio · {purposeLabel(view.purpose, bt)}</p>
          <p>{view.role === "commenter" ? bt("의견을 남길 수 있어요", "You can comment") : bt("보기만 할 수 있어요", "View only")}</p>
          <p className="flex items-center gap-2"><ShieldCheck className="size-4 text-good" aria-hidden="true" />{bt("현재 원고가 아닌 고정 검수 이미지", "Pinned review images, not the live manuscript")}</p>
          <p className="tabular-nums">{bt("만료", "Expires")} · {pinnedReviewDate(view.expiresAt)}</p>
          {view.downloadPolicy === "blocked" ? <p>{bt("앱 내 다운로드가 제한된 링크예요.", "In-app downloads are restricted for this link.")}</p> : null}
          {view.versionPolicy === "latest-only" ? <p>{bt("최신 버전만 보여 주는 링크예요. 새 버전이 공유되면 이 링크는 닫혀요.", "This link shows only the latest version and closes when a newer version is shared.")}</p> : null}
          {view.role === "commenter" ? <p>{bt("의견은 고른 쪽에만 남고, 다른 원고나 팀 공간은 열리지 않아요.", "Comments stay on the chosen page. Other manuscripts and team spaces stay closed.")}</p> : null}
        </div>
        {view.rightsStatement ? <p className="whitespace-pre-wrap text-sm text-fg-2">{view.rightsStatement}</p> : null}
        <div className="space-y-1 break-all font-mono text-xs text-fg-3">
          {currentPage ? <p>{currentPage.width}×{currentPage.height}px · SHA-256 {currentPage.sha256}</p> : null}
          <p>{bt("버전 지문", "Version fingerprint")} · {view.revisionFingerprint}</p>
        </div>
      </PageExtrasDock>
    </header>

    <div className="mx-auto grid max-w-7xl gap-6 px-4 py-4 sm:px-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <section ref={pictureRef} className="min-w-0 scroll-mt-4" aria-label={bt("고정 검수 이미지", "Pinned review image")}>
        {pageMismatch ? (
          <p role="alert" data-pinned-share-page-mismatch="true" className="mt-3 rounded-xl border border-bad/35 bg-bad/10 px-3 py-2 text-xs font-semibold text-fg">
            {bt(
              "검수 링크의 페이지 번호가 이 고정 공유본에 없어 첫 페이지로 조용히 바꾸지 않았어요. 아래 번호에서 확인할 페이지를 선택하세요.",
              "The page requested in the link is not in this pinned share; did not silently substitute page 1. Choose a page below.",
            )}
          </p>
        ) : null}
        <div className="relative min-h-[14rem]">
          {imageLoading ? <p className="flex items-center gap-2 text-sm" role="status"><LoaderCircle className="size-4 animate-spin" aria-hidden="true" />{creatorSub2StatusText("studio.creatorSub2.status.reviewShare.imageChecking", "이미지 확인 중…")}</p> : null}
          {currentPage ? <StudioReviewImageViewport pictureFirst key={`${view.revisionFingerprint}:${currentPage.ordinal}:${currentPage.sha256}`}
            renderWidth={currentPage.width} renderHeight={currentPage.height} focusPoint={spotFocus}
            label={bt(`${currentPage.ordinal + 1}페이지 검수 이미지 이동 영역`, `Page ${currentPage.ordinal + 1} review image viewport`)}>
            <div className="relative">
              {pinArmed && view.role === "commenter" ? <button type="button" aria-label={bt("핀 위치 찍기", "Place a pin")} className="absolute inset-0 z-20 cursor-crosshair" onClick={(event) => {
                const rect = event.currentTarget.getBoundingClientRect();
                const pin = event.clientX === 0 && event.clientY === 0
                  ? { xRatio: 0.5, yRatio: 0.5 }
                  : pinFromPointer({ clientX: event.clientX, clientY: event.clientY, rect });
                if (pin) { setReviewPin(pin); setPinArmed(false); document.getElementById("pinned-review-comment")?.scrollIntoView({ behavior: preferredScrollBehavior() }); }
              }} /> : null}
              {reviewPin ? <span aria-hidden="true" className="pointer-events-none absolute z-10 grid size-8 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border-2 border-accent bg-accent-soft text-xs font-bold text-accent" style={{ left: `${reviewPin.xRatio * 100}%`, top: `${reviewPin.yRatio * 100}%` }}><MapPin className="size-4" /></span> : null}
              {imageUrl ? <img src={imageUrl} alt={formatI18nTemplate(bt("{n}페이지 고정 검수 이미지", "Page {n}, pinned review image"), { n: currentPage.ordinal + 1 })} className="block h-auto w-full max-w-none"
                draggable={view.downloadPolicy !== "blocked"}
                onContextMenu={view.downloadPolicy === "blocked" ? (event) => event.preventDefault() : undefined} /> : null}
              {imageUrl ? <PinnedFeedbackPins notes={currentNotes} activeId={activeNoteId} onSelect={(note) => setActiveNoteId(note.id)} /> : null}
              {view.watermark && imageUrl ? <div className="pointer-events-none absolute inset-0 grid place-items-center overflow-hidden" aria-hidden="true">
                <span className="rotate-[-22deg] select-none text-5xl font-semibold tracking-wide text-fg/10 sm:text-7xl">REVIEW</span>
              </div> : null}
            </div>
          </StudioReviewImageViewport> : null}
          {!imageLoading && !imageUrl && view.pages.length === 0 ? (
            <p className="p-6 text-center text-sm text-fg-3">{creatorSub2StatusText("studio.creatorSub2.status.reviewShare.pagesEmpty", "아직 등록된 검수 페이지가 없어요.")}</p>
          ) : null}
          {!imageLoading && !imageUrl && view.pages.length > 0 && error ? (
            <div className="p-6 text-center" role="alert">
              <p className="text-sm text-fg-2">{creatorSub2StatusText("studio.creatorSub2.status.reviewShare.imageLoadFailed", "선택한 검수 이미지를 불러오지 못했어요.")}</p>
              <button
                type="button"
                className={buttonClass({ variant: "outline", size: "sm", className: "mt-3 min-h-11" })}
                onClick={() => setImageReloadTick((tick) => tick + 1)}
              >
                {creatorSub2StatusText("studio.creatorSub2.status.reviewShare.imageRetry", "이미지 다시 불러오기")}
              </button>
            </div>
          ) : null}
        </div>
        {view.pages.length > 1 ? (
          <div className="mt-3 flex items-center justify-center gap-2">
            <button type="button" className={buttonClass({ variant: "quiet", size: "icon", className: "hidden size-11 lg:inline-grid" })} disabled={currentIndex <= 0}
              onClick={() => selectShareOrdinal(view.pages[currentIndex - 1]!.ordinal)} aria-label={bt("이전 페이지", "Previous page")}><ChevronLeft className="size-5" aria-hidden="true" /></button>
            <MoreMenu
              label={bt("페이지 선택", "Choose page")}
              text={currentPage ? bt(`${currentPage.ordinal + 1}페이지`, `Page ${currentPage.ordinal + 1}`) : bt("페이지", "Pages")}
              items={view.pages.map((page) => ({
                id: String(page.ordinal),
                label: bt(`${page.ordinal + 1}페이지`, `Page ${page.ordinal + 1}`),
                active: page.ordinal === selectedOrdinal,
                onSelect: () => selectShareOrdinal(page.ordinal),
              }))}
            />
            <button type="button" className={buttonClass({ variant: "quiet", size: "icon", className: "hidden size-11 lg:inline-grid" })} disabled={currentIndex < 0 || currentIndex >= view.pages.length - 1}
              onClick={() => selectShareOrdinal(view.pages[currentIndex + 1]!.ordinal)} aria-label={bt("다음 페이지", "Next page")}><ChevronRight className="size-5" aria-hidden="true" /></button>
          </div>
        ) : null}
      </section>

      <aside className="space-y-4 lg:sticky lg:top-4 lg:self-start">
        {view.guestDecision === "approve-or-request-changes" ? (
          <section id="pinned-review-decision" className="scroll-mt-4" aria-label={bt("승인 결정", "Approval decision")}>
            <h2 className="font-semibold">{bt("이 버전을 승인할까요?", "Approve this version?")}</h2>
            <label className="mt-4 block text-xs font-semibold text-fg-2">{bt("검토자 이름", "Your name")}<input className="mt-1.5 min-h-11 w-full rounded-lg border border-line bg-panel px-3 text-sm text-fg" maxLength={120} autoComplete="name" value={reviewerName} onChange={(event) => setReviewerName(event.target.value)} /></label>
            <label className="mt-4 block text-xs font-semibold text-fg-2">{bt("수정 요청 사유", "What needs to change")}<textarea className="mt-1.5 min-h-20 w-full rounded-lg border border-line bg-panel px-3 py-2 text-sm text-fg" maxLength={2000} value={decisionNote} onChange={(event) => setDecisionNote(event.target.value)} placeholder={bt("수정 요청일 때만 필요해요", "Only needed when requesting changes")} /></label>
            <div className="mt-4 grid grid-cols-2 gap-2">
              <button type="button" className={cn(buttonClass({ className: "min-h-11" }), "w-full")} disabled={deciding || !reviewerName.trim()} onClick={() => void submitDecision("approved")}>{bt("승인", "Approve")}</button>
              <button type="button" className={cn(buttonClass({ variant: "outline", className: "min-h-11" }), "w-full")} disabled={deciding || !reviewerName.trim() || !decisionNote.trim()} onClick={() => void submitDecision("changes-requested")}>{bt("수정 요청", "Request changes")}</button>
            </div>
            {(view.decisions ?? []).length > 0 ? (
              <ul className="mt-4 space-y-2">
                {(view.decisions ?? []).map((item) => (
                  <li key={item.id} className="rounded-xl border border-line bg-panel p-3 text-xs leading-5">
                    <span className="font-semibold">{item.decision === "approved" ? bt("승인", "Approved") : bt("수정 요청", "Changes requested")}</span>
                    {" · "}{item.reviewerName === HIDDEN_REVIEWER_NAME ? bt("외부 검수자", "External reviewer") : item.reviewerName} · <time dateTime={item.createdAt}>{pinnedReviewDate(item.createdAt)}</time>
                    {item.note ? <span className="mt-1 block whitespace-pre-wrap text-fg-2">{item.note}</span> : null}
                  </li>
                ))}
              </ul>
            ) : null}
          </section>
        ) : null}
        {view.role === "commenter" ? <details id="pinned-review-comment" className="scroll-mt-4" open={commentOpen} onToggle={(event) => setCommentOpen(event.currentTarget.open)}>
          <summary className={cn(buttonClass({ variant: commentOpen ? "quiet" : "solid" }), "hidden min-h-11 w-full cursor-pointer list-none lg:flex [&::-webkit-details-marker]:hidden")}>
            <MessageSquareText className="size-4" aria-hidden="true" />
            {commentOpen ? bt("의견 접기", "Close comment") : bt("의견 쓰기", "Comment")}
          </summary>
          <form onSubmit={(event) => void submit(event)} className="lg:mt-4">
          <h2 className="sr-only">{bt("이 페이지에 의견 남기기", "Comment on this page")}</h2>
          <label className="block text-xs font-semibold text-fg-2">{bt("검토자 이름", "Your name")}<input className="mt-1.5 min-h-11 w-full rounded-lg border border-line bg-panel px-3 text-sm text-fg" maxLength={120} autoComplete="name" value={reviewerName} onChange={(event) => setReviewerName(event.target.value)} /></label>
          <label className="mt-4 block text-xs font-semibold text-fg-2">{bt("의견", "Comment")}<textarea className="mt-1.5 min-h-28 w-full rounded-lg border border-line bg-panel px-3 py-2 text-sm text-fg" maxLength={REVIEW_COMMENT_MAX_LENGTH} value={body} onChange={(event) => setBody(event.target.value)} /></label>
          <button type="submit" className={cn(buttonClass({ className: "min-h-11" }), "mt-4 w-full")} disabled={submitting || selectedOrdinal === null || !reviewerName.trim() || !body.trim()}>{submitting ? <LoaderCircle className="size-4 animate-spin" aria-hidden="true" /> : <MessageSquareText className="size-4" aria-hidden="true" />}{submitting ? creatorSub2StatusText("studio.creatorSub2.status.reviewShare.saving", "저장 중…") : bt("의견 기록", "Send comment")}</button>
          <button type="button" className={buttonClass({ variant: "quiet", className: "mt-2 min-h-11 w-full gap-2" })} aria-pressed={pinArmed} onClick={() => {
            if (reviewPin) { setReviewPin(null); return; }
            setPinArmed((armed) => !armed);
            if (!pinArmed) pictureRef.current?.scrollIntoView({ behavior: preferredScrollBehavior(), block: "start" });
          }}>
            <MapPin className="size-4" aria-hidden="true" />
            {reviewPin ? bt("핀 지우기", "Remove pin") : pinArmed ? bt("그림에서 자리 고르기", "Pick a spot on the picture") : bt("자리 찍기", "Mark a spot")}
          </button>
        </form></details> : <h2 className="text-base font-semibold text-fg-2">{bt("열람 전용 링크", "View-only link")}</h2>}

        {sentPages.length > 0 ? <section>
          <h2 className="font-semibold">{bt("이 브라우저에서 보낸 의견", "Comments sent from this browser")}</h2>
          <p className="mt-1 text-xs text-fg-3">{bt("작품을 관리하는 사람만 읽을 수 있고, 다른 검토자에게는 보이지 않아요.", "Only people who manage this work can read them. Other reviewers cannot.")}</p>
          {sentPages.map((page) => {
            const label = formatI18nTemplate(bt("{n}페이지 의견", "Comments on page {n}"), { n: page.ordinal + 1 });
            return <div key={page.ordinal} role="group" aria-label={label} className="mt-3">
              <p className="text-sm font-semibold text-fg-2">{label} <span className="tabular-nums text-fg-3">{page.notes.length}</span></p>
              <PinnedFeedbackList notes={page.notes} activeId={activeNoteId} onSelect={(note) => showSentNote(page.ordinal, note)} />
            </div>;
          })}
        </section> : null}

        {notice ? <p className="rounded-xl border border-good/35 bg-good/10 p-3 text-sm" role="status">{notice}</p> : null}
        {error ? (
          <div className="rounded-xl border border-bad/35 bg-bad/10 p-3 text-sm" role="alert">
            <p>{error}</p>
            {feedbackRetryAvailable && !submitting && reviewerName.trim() && body.trim() ? (
              <button
                type="button"
                data-testid="pinned-review-retry-feedback-btn"
                onClick={() => void submitFeedback()}
                className={buttonClass({ variant: "outline", size: "sm", className: "mt-2.5 min-h-11 w-full gap-1.5 text-xs" })}
              >
                <RefreshCw className="size-3.5" aria-hidden="true" />
                {bt("같은 의견 다시 보내기", "Retry sending same feedback")}
              </button>
            ) : null}
          </div>
        ) : null}
      </aside>
    </div>
    <StudioMobileReviewBar
      canPrev={currentIndex > 0}
      canNext={currentIndex >= 0 && currentIndex < view.pages.length - 1}
      canComment={view.role === "commenter"}
      canDecide={view.guestDecision === "approve-or-request-changes"}
      onPrev={() => selectShareOrdinal(view.pages[currentIndex - 1]!.ordinal)}
      onNext={() => selectShareOrdinal(view.pages[currentIndex + 1]!.ordinal)}
      onGoComment={() => {
        setCommentOpen(true);
        requestAnimationFrame(() => document.getElementById("pinned-review-comment")?.scrollIntoView({ behavior: preferredScrollBehavior() }));
      }}
      onGoDecision={() => document.getElementById("pinned-review-decision")?.scrollIntoView({ behavior: preferredScrollBehavior() })}
    />
  </div>
  );
}
