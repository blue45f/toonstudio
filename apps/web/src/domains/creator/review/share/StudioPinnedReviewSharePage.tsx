import { preferredScrollBehavior } from "@/shared/lib/preferred-scroll-behavior";
import { AlertTriangle, ChevronLeft, ChevronRight, LoaderCircle, MessageSquareText, RefreshCw, ShieldCheck } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import {
  pinnedShareAccessSchema,
  type PinnedShareAccess,
  type PinnedShareView,
} from "@toonstudio/studio-project-model/pinned-review-share";

import { getApiErrorMessage } from "@/platform/api";
import { creatorSub2StatusText } from "../../status-i18n/studio-sub-extended-status-i18n";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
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
import {
  bodyWithPin,
  pinFromPointer,
  type ReviewPin,
} from "./mobile-review-pin";

const DATE_TIME = new Intl.DateTimeFormat("ko-KR", { dateStyle: "medium", timeStyle: "short" });
const formatDate = (value: string) => {
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? DATE_TIME.format(date) : value;
};

function purposeLabel(purpose: PinnedShareView["purpose"]): string {
  if (purpose === "mentoring") return "멘토링 제출본";
  if (purpose === "showcase") return "공개 전시본";
  return "외부 검토본";
}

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
  return <div className="flex min-h-dvh items-center justify-center bg-canvas p-6 text-fg">
    <section className="w-full max-w-lg rounded-2xl border border-bad/35 bg-card p-7" role="alert">
      <AlertTriangle className="mx-auto size-10 text-bad" aria-hidden="true" />
      <h1 className="mt-4 text-balance break-keep text-center text-xl font-semibold">{creatorSub2StatusText("studio.creatorSub2.status.reviewShare.unavailableTitle", "고정 검수본을 열 수 없어요")}</h1>
      <p className="mt-2 break-keep text-center text-sm leading-6 text-fg-2">{message}</p>
      <ul className="mt-5 space-y-2 rounded-2xl border border-line bg-panel p-4 text-xs leading-5 text-fg-2">
        {reasons.map((reason) => <li key={reason} className="flex gap-2 break-keep"><span aria-hidden="true" className="mt-2 size-1.5 shrink-0 rounded-full bg-fg-3" />{reason}</li>)}
      </ul>
      <p className="mt-3 text-center text-xs text-fg-3">{bt("링크를 보낸 분께 새 검수 링크를 요청해 주세요.", "Ask the sender for a new review link.")}</p>
      <div className="mt-5 flex flex-wrap justify-center gap-2">
        {canRetry ? <button type="button" onClick={onRetry} className={buttonClass({ className: "min-h-11 gap-1.5" })}><RefreshCw className="size-4" aria-hidden="true" />{bt("다시 시도", "Try again")}</button> : null}
        <Link to="/showcase/reviews" className={buttonClass({ variant: "outline", className: "min-h-11" })}>{bt("공개 검수본 전시 보기", "See public reviews")}</Link>
        <Link to="/production/projects/sample-project/episodes/episode-12" className={buttonClass({ variant: "ghost", className: "min-h-11" })}>{bt("샘플 검수 화면 둘러보기", "Explore a sample review")}</Link>
      </div>
    </section>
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
  const [pinArmed, setPinArmed] = useState(false);
  const decisionAttempt = useRef<{ fingerprint: string; id: string } | null>(null);
  const generation = useRef<object>({});
  const authorityRequest = useRef(0);
  const imageAuthority = useRef<object | null>(null);
  const resumeImageAfterVerification = useRef(false);
  const imageRequest = useRef<AbortController | null>(null);
  const submittingRef = useRef(false);
  const feedbackAttempt = useRef<{ fingerprint: string; id: string } | null>(null);
  const [feedbackRetryAvailable, setFeedbackRetryAvailable] = useState(false);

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

    const alreadyRecorded = view.feedback.some(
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
      setNotice("선택한 고정 페이지에 같은 의견이 이미 한 번 기록되어 중복 생성하지 않았어요.");
      return;
    }

    submittingRef.current = true;
    setSubmitting(true); setError(null); setNotice(null);
    try {
      await submitPinnedReviewShareFeedback(access, {
        id: feedbackId,
        pageOrdinal: selectedOrdinal,
        reviewerName: normalizedName,
        body: normalizedBody,
      });
      if (own !== generation.current) return;
      feedbackAttempt.current = null;
      setFeedbackRetryAvailable(false);
      setBody(""); setReviewPin(null); setNotice("선택한 고정 페이지에 의견을 기록했어요.");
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
      setNotice(decision === "approved" ? "승인을 기록했어요." : "수정 요청을 기록했어요.");
      await refresh(true);
    } catch (cause) {
      const message = await getApiErrorMessage(cause, "결정 저장 결과를 확인하지 못했어요.");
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
        <LoaderCircle className="size-5 animate-spin text-accent" aria-hidden="true" /> 고정 검수본을 확인하는 중…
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
    <header className="border-b border-line bg-card">
      <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full border border-accent/35 bg-accent-soft px-2.5 py-1 text-xs font-semibold text-accent">ToonStudio · {purposeLabel(view.purpose)}</span>
              <span className="rounded-full border border-line bg-raised px-2.5 py-1 text-xs font-semibold text-fg-2">{view.role === "commenter" ? "댓글 가능" : "열람 전용"}</span>
            </div>
            <h1 className="mt-3 text-2xl font-semibold tracking-tight [word-break:keep-all] sm:text-3xl">{view.title}</h1>
            {view.instructions ? <p className="mt-2 max-w-3xl whitespace-pre-wrap text-sm leading-6 text-fg-2">{view.instructions}</p> : null}
          </div>
          <div className="rounded-xl border border-line bg-panel px-4 py-3 text-xs text-fg-2">
            <p className="flex items-center gap-2"><ShieldCheck className="size-4 text-good" aria-hidden="true" />현재 원고가 아닌 고정 검수 이미지</p>
            <p className="mt-2 tabular-nums">만료 · {formatDate(view.expiresAt)}</p>
            {view.downloadPolicy === "blocked" ? <p className="mt-1">{bt("앱 내 다운로드가 제한된 링크예요.", "In-app downloads are restricted for this link.")}</p> : null}
            {view.versionPolicy === "latest-only" ? <p className="mt-1">{bt("최신 버전만 보여 주는 링크예요. 새 버전이 공유되면 이 링크는 닫혀요.", "This link shows only the latest version and closes when a newer version is shared.")}</p> : null}
          </div>
        </div>
      </div>
    </header>

    <div className="mx-auto grid max-w-7xl gap-5 px-4 py-6 sm:px-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
      <section className="min-w-0 rounded-2xl border border-line bg-card p-3 sm:p-5" aria-label="고정 검수 이미지">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-semibold tabular-nums">{currentPage ? `${currentPage.ordinal + 1}페이지` : "페이지"}</h2>
            {currentPage ? <p className="mt-1 text-xs tabular-nums text-fg-3">{currentPage.width}×{currentPage.height}px</p> : null}
          </div>
          <div className="flex gap-2">
            <button type="button" className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11" })} disabled={currentIndex <= 0}
              onClick={() => selectShareOrdinal(view.pages[currentIndex - 1]!.ordinal)} aria-label="이전 페이지"><ChevronLeft className="size-4" aria-hidden="true" />이전</button>
            <button type="button" className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11" })} disabled={currentIndex < 0 || currentIndex >= view.pages.length - 1}
              onClick={() => selectShareOrdinal(view.pages[currentIndex + 1]!.ordinal)} aria-label="다음 페이지">다음<ChevronRight className="size-4" aria-hidden="true" /></button>
          </div>
        </div>
        {pageMismatch ? (
          <p role="alert" data-pinned-share-page-mismatch="true" className="mt-3 rounded-xl border border-bad/35 bg-bad/10 px-3 py-2 text-xs font-semibold text-fg">
            {bt(
              "검수 링크의 페이지 번호가 이 고정 공유본에 없어 첫 페이지로 조용히 바꾸지 않았어요. 아래 번호에서 확인할 페이지를 선택하세요.",
              "The page requested in the link is not in this pinned share; did not silently substitute page 1. Choose a page below.",
            )}
          </p>
        ) : null}
        <div className="relative mt-4 min-h-[18rem] rounded-2xl border border-line bg-panel p-2 sm:min-h-[32rem]">
          {imageLoading ? <p className="flex items-center gap-2 text-sm" role="status"><LoaderCircle className="size-4 animate-spin" aria-hidden="true" />{creatorSub2StatusText("studio.creatorSub2.status.reviewShare.imageChecking", "이미지 확인 중…")}</p> : null}
          {currentPage ? <StudioReviewImageViewport key={`${view.revisionFingerprint}:${currentPage.ordinal}:${currentPage.sha256}`}
            renderWidth={currentPage.width} renderHeight={currentPage.height}
            label={bt(`${currentPage.ordinal + 1}페이지 검수 이미지 이동 영역`, `Page ${currentPage.ordinal + 1} review image viewport`)}>
            <div className="relative">
              {pinArmed && view.role === "commenter" ? <button type="button" aria-label="핀 위치 찍기" className="absolute inset-0 z-20 cursor-crosshair" onClick={(event) => {
                const rect = event.currentTarget.getBoundingClientRect();
                const pin = event.clientX === 0 && event.clientY === 0
                  ? { xRatio: 0.5, yRatio: 0.5 }
                  : pinFromPointer({ clientX: event.clientX, clientY: event.clientY, rect });
                if (pin) { setReviewPin(pin); setPinArmed(false); document.getElementById("pinned-review-comment")?.scrollIntoView({ behavior: preferredScrollBehavior() }); }
              }} /> : null}
              {reviewPin ? <span aria-hidden="true" className="pointer-events-none absolute z-10 grid size-8 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border-2 border-accent bg-accent-soft text-xs font-bold text-accent" style={{ left: `${reviewPin.xRatio * 100}%`, top: `${reviewPin.yRatio * 100}%` }}>핀</span> : null}
              {imageUrl ? <img src={imageUrl} alt={`${currentPage.ordinal + 1}페이지 고정 검수 이미지`} className="block h-auto w-full max-w-none"
                draggable={view.downloadPolicy !== "blocked"}
                onContextMenu={view.downloadPolicy === "blocked" ? (event) => event.preventDefault() : undefined} /> : null}
              {view.watermark && imageUrl ? <div className="pointer-events-none absolute inset-0 grid place-items-center overflow-hidden" aria-hidden="true">
                <span className="rotate-[-22deg] select-none text-5xl font-semibold tracking-[0.3em] text-fg/10 sm:text-7xl">REVIEW</span>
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
        <div className="mt-3 flex flex-wrap gap-2" aria-label="페이지 선택">
          {view.pages.map((page) => <button key={page.ordinal} type="button" className={cn("min-h-11 min-w-11 rounded-lg border px-3 text-sm tabular-nums", page.ordinal === selectedOrdinal ? "border-accent bg-accent-soft font-semibold text-accent" : "border-line")}
            aria-current={page.ordinal === selectedOrdinal ? "page" : undefined} onClick={() => selectShareOrdinal(page.ordinal)}>{page.ordinal + 1}</button>)}
        </div>
        {view.rightsStatement ? <details className="mt-4 rounded-xl border border-line p-3 text-sm"><summary className="flex min-h-11 cursor-pointer items-center font-semibold">공유 권리 확인</summary><p className="mt-2 whitespace-pre-wrap text-fg-2">{view.rightsStatement}</p></details> : null}
        <details className="mt-3 rounded-xl border border-line bg-panel px-3 py-1.5 text-xs text-fg-3">
          <summary className="flex min-h-11 cursor-pointer items-center font-medium text-fg-2">원본 무결성 정보</summary>
          <div className="mt-1.5 space-y-1 pb-2 font-mono text-xs">
            {currentPage ? <p className="break-all">SHA-256 · {currentPage.sha256}</p> : null}
            <p className="break-all">버전 지문 · {view.revisionFingerprint}</p>
          </div>
        </details>
      </section>

      <aside className="space-y-4 lg:sticky lg:top-4 lg:self-start">
        {view.guestDecision === "approve-or-request-changes" ? (
          <section id="pinned-review-decision" className="scroll-mt-4 rounded-2xl border border-line bg-card p-5" aria-label="승인 결정">
            <h2 className="font-semibold">이 버전을 승인할까요?</h2>
            <label className="mt-4 block text-xs font-semibold text-fg-2">검토자 이름<input className="mt-1.5 min-h-11 w-full rounded-lg border border-line bg-panel px-3 text-sm text-fg" maxLength={120} autoComplete="name" value={reviewerName} onChange={(event) => setReviewerName(event.target.value)} /></label>
            <label className="mt-4 block text-xs font-semibold text-fg-2">수정 요청 사유<textarea className="mt-1.5 min-h-20 w-full rounded-lg border border-line bg-panel px-3 py-2 text-sm text-fg" maxLength={2000} value={decisionNote} onChange={(event) => setDecisionNote(event.target.value)} placeholder="수정 요청일 때만 필요해요" /></label>
            <div className="mt-4 grid grid-cols-2 gap-2">
              <button type="button" className={cn(buttonClass({ className: "min-h-11" }), "w-full")} disabled={deciding || !reviewerName.trim()} onClick={() => void submitDecision("approved")}>승인</button>
              <button type="button" className={cn(buttonClass({ variant: "outline", className: "min-h-11" }), "w-full")} disabled={deciding || !reviewerName.trim() || !decisionNote.trim()} onClick={() => void submitDecision("changes-requested")}>수정 요청</button>
            </div>
            {(view.decisions ?? []).length > 0 ? (
              <ul className="mt-4 space-y-2">
                {(view.decisions ?? []).map((item) => (
                  <li key={item.id} className="rounded-xl border border-line bg-panel p-3 text-xs leading-5">
                    <span className="font-semibold">{item.decision === "approved" ? "승인" : "수정 요청"}</span>
                    {" · "}{item.reviewerName} · <time dateTime={item.createdAt}>{formatDate(item.createdAt)}</time>
                    {item.note ? <span className="mt-1 block whitespace-pre-wrap text-fg-2">{item.note}</span> : null}
                  </li>
                ))}
              </ul>
            ) : null}
          </section>
        ) : null}
        {view.role === "commenter" ? <form id="pinned-review-comment" onSubmit={(event) => void submit(event)} className="scroll-mt-4 rounded-2xl border border-line bg-card p-5">
          <div className="flex items-center gap-2"><MessageSquareText className="size-5 text-accent" aria-hidden="true" /><h2 className="font-semibold">이 페이지에 의견 남기기</h2></div>
          <label className="mt-4 block text-xs font-semibold text-fg-2">검토자 이름<input className="mt-1.5 min-h-11 w-full rounded-lg border border-line bg-panel px-3 text-sm text-fg" maxLength={120} autoComplete="name" value={reviewerName} onChange={(event) => setReviewerName(event.target.value)} /></label>
          <label className="mt-4 block text-xs font-semibold text-fg-2">의견<textarea className="mt-1.5 min-h-32 w-full rounded-lg border border-line bg-panel px-3 py-2 text-sm text-fg" maxLength={4000} value={body} onChange={(event) => setBody(event.target.value)} /></label>
          <button type="submit" className={cn(buttonClass({ className: "min-h-11" }), "mt-4 w-full")} disabled={submitting || selectedOrdinal === null || !reviewerName.trim() || !body.trim()}>{submitting ? <LoaderCircle className="size-4 animate-spin" aria-hidden="true" /> : <MessageSquareText className="size-4" aria-hidden="true" />}{submitting ? creatorSub2StatusText("studio.creatorSub2.status.reviewShare.saving", "저장 중…") : "의견 기록"}</button>
          {reviewPin ? <p className="mt-3 text-xs leading-5 text-fg-2">핀 위치가 의견 앞에 함께 기록돼요. <button type="button" className="min-h-11 font-bold text-accent" onClick={() => setReviewPin(null)}>핀 지우기</button></p> : null}
          <p className="mt-3 text-xs leading-5 text-fg-3">의견은 선택한 고정 페이지에만 연결돼요. 프로젝트의 다른 원고나 팀 공간에는 접근할 수 없어요.</p>
        </form> : <section className="rounded-2xl border border-line bg-card p-5 text-sm text-fg-2"><h2 className="font-semibold text-fg">열람 전용 링크</h2><p className="mt-2">이 링크는 댓글과 원고 수정을 허용하지 않아요.</p></section>}

        <section className="rounded-2xl border border-line bg-card p-5">
          <h2 className="font-semibold">기록된 의견</h2>
          <div className="mt-3 space-y-2">
            {view.feedback.filter((item) => item.pageOrdinal === selectedOrdinal).map((item) => <article key={item.id} className="rounded-xl border border-line bg-panel p-3">
              <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-xs font-semibold">{item.reviewerName}</p><time className="text-xs tabular-nums text-fg-3" dateTime={item.createdAt}>{formatDate(item.createdAt)}</time></div>
              <p className="mt-2 whitespace-pre-wrap break-words text-xs leading-5 text-fg-2">{item.body}</p>
            </article>)}
            {!view.feedback.some((item) => item.pageOrdinal === selectedOrdinal) ? <p className="rounded-xl border border-dashed border-line p-4 text-center text-xs text-fg-3">{creatorSub2StatusText("studio.creatorSub2.status.reviewShare.feedbackEmpty", "이 페이지에는 아직 의견이 없어요.")}</p> : null}
          </div>
        </section>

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
    <div aria-hidden="true" className="h-20 lg:hidden" />
    <StudioMobileReviewBar
      canPrev={currentIndex > 0}
      canNext={currentIndex >= 0 && currentIndex < view.pages.length - 1}
      canComment={view.role === "commenter"}
      canDecide={view.guestDecision === "approve-or-request-changes"}
      pinArmed={pinArmed}
      onPrev={() => selectShareOrdinal(view.pages[currentIndex - 1]!.ordinal)}
      onNext={() => selectShareOrdinal(view.pages[currentIndex + 1]!.ordinal)}
      onTogglePin={() => setPinArmed((armed) => !armed)}
      onGoComment={() => document.getElementById("pinned-review-comment")?.scrollIntoView({ behavior: preferredScrollBehavior() })}
      onGoDecision={() => document.getElementById("pinned-review-decision")?.scrollIntoView({ behavior: preferredScrollBehavior() })}
    />
  </div>
  );
}
