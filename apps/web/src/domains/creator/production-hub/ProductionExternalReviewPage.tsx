import "../studio-shell/creator-workflow-surfaces.css";
import { Clock3, FileText, MapPin, MessageSquareText, ShieldCheck, WifiOff } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent, type MouseEvent } from "react";
import { useParams, useSearchParams } from "react-router-dom";

import "./extreview-i18n";
import { ExternalReviewForm } from "./ExternalReviewForm";
import {
  ExternalReviewProtectedNote,
  ExternalReviewResponsesSection,
  ExternalReviewSubmissionDetails,
} from "./ExternalReviewSections";
import { ExternalReviewStage } from "./ExternalReviewStage";
import { reviewFrames, type ReviewDraftPin } from "./external-review-frames";
import { ProductionGuestSheet } from "./ProductionGuestSheet";
import {
  getProductionExternalReview,
  submitProductionExternalReview,
  type ProductionExternalReviewView,
} from "./production-api";
import {
  classifyReviewConnection,
  externalReviewDraftKey,
  extractReviewTags,
  filterReviewResponses,
  isDraftWorthSaving,
  needsConnectionFallback,
  parseExternalReviewDraft,
  permissionScopeRows,
  serializeExternalReviewDraft,
  type ConnectionInfoLike,
  type ReviewConnectionKind,
} from "./external-review-entry";
import {
  buildExternalReviewSummaryCsv,
  downloadExternalReviewCsv,
  parseExternalReviewDecisionFilterParam,
  type ExternalReviewDecisionFilter,
} from "./production-external-review-csv";
import { useProductionReviewClock } from "./use-production-review-clock";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { ErrorState } from "@/shared/components/feedback/error-state";
import { MoreMenu } from "@/shared/components/scene/MoreMenu";
import { LoadingState } from "@/shared/components/LoadingState";
import { getApiErrorMessage, httpStatus } from "@/platform/api";
import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { getLang, useT } from "@/shared/lib/i18n";
import { NOINDEX_PRIVATE_ROBOTS } from "@/shared/lib/seo-route-policy";
import { useMetaRobots } from "@/shared/seo/use-document-title";
import {
  clampPinPercent,
  parsePinCoordinateFromNote,
  resolveExternalReviewKeyboardPinAction,
} from "./production-external-review-pin";

type T = ReturnType<typeof useT>;

type Decision = "comment" | "approve" | "request-changes";

const EXPIRY_WARNING_MS = 3 * 24 * 60 * 60 * 1000;

function hasCurrentReviewAccess(view: ProductionExternalReviewView, projectId: string, reviewId: string): boolean {
  return view.projectId === projectId
    && view.review.id === reviewId
    && view.review.permissions.includes("view")
    && Date.parse(view.review.expiresAt) > Date.now();
}

function formatDate(value: string): string {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return value;
  return new Intl.DateTimeFormat(getLang(), {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

function decisionLabel(t: T, decision: Decision): string {
  return {
    comment: t("extreview.decision.comment"),
    approve: t("extreview.decision.approve"),
    "request-changes": t("extreview.decision.requestChanges"),
  }[decision];
}

function submissionStatusLabel(t: T, status: string): string {
  return {
    approved: t("extreview.status.approved"),
    rejected: t("extreview.status.rejected"),
    "request-changes": t("extreview.status.requestChanges"),
    "changes-requested": t("extreview.status.requestChanges"),
    pending: t("extreview.status.pending"),
    submitted: t("extreview.status.submitted"),
    "in-review": t("extreview.status.inReview"),
    review: t("extreview.status.inReview"),
  }[status] ?? status
    .split(/[_-]+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

function permissionSummary(t: T, permissions: readonly ("view" | "comment" | "approve" | "download")[]): string {
  if (permissions.includes("approve")) return t("extreview.perm.approve");
  if (permissions.includes("comment")) return t("extreview.perm.comment");
  return t("extreview.perm.view");
}

function permissionRowLabel(t: T, permission: "view" | "comment" | "approve" | "download"): string {
  return {
    view: t("extreview.permRow.view"),
    comment: t("extreview.permRow.comment"),
    approve: t("extreview.permRow.approve"),
    download: t("extreview.permRow.download"),
  }[permission];
}

function useReviewConnection(): ReviewConnectionKind {
  const read = () =>
    classifyReviewConnection({
      online: navigator.onLine,
      connection: (navigator as Navigator & { connection?: ConnectionInfoLike }).connection ?? null,
    });
  const [kind, setKind] = useState<ReviewConnectionKind>(read);
  useEffect(() => {
    const update = () => setKind(read());
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    const connection = (navigator as Navigator & { connection?: ConnectionInfoLike & EventTarget }).connection;
    connection?.addEventListener?.("change", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
      connection?.removeEventListener?.("change", update);
    };
  }, []);
  return kind;
}

export function ProductionExternalReviewPage() {
  useMetaRobots(NOINDEX_PRIVATE_ROBOTS);
  const { projectId = "", reviewId = "" } = useParams<{ projectId: string; reviewId: string }>();
  const [searchParams] = useSearchParams();
  const tokens = searchParams.getAll("token");
  const token = tokens.length === 1 ? tokens[0] ?? "" : "";

  return (
    <ExternalReviewSession
      key={JSON.stringify([projectId, reviewId, token])}
      projectId={projectId}
      reviewId={reviewId}
      token={token}
    />
  );
}

function ExternalReviewSession({ projectId, reviewId, token }: {
  readonly projectId: string;
  readonly reviewId: string;
  readonly token: string;
}) {
  const t = useT();
  const bt = useBilingual("ProductionExternalReviewPage");
  const [searchParams, setSearchParams] = useSearchParams();
  const decisionFilter = parseExternalReviewDecisionFilterParam(searchParams.get("decision"));
  const pinOnlyMode = searchParams.get("mode") === "pin-comment";
  const episodeQueryParam = searchParams.get("episode");
  const [view, setView] = useState<ProductionExternalReviewView | null>(null);
  const [loading, setLoading] = useState(true);
  const [reloadTick, setReloadTick] = useState(0);
  const linkInvalid = !projectId || !reviewId || !token;
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [reviewerName, setReviewerName] = useState("");
  const [decision, setDecision] = useState<Decision>("comment");
  const [note, setNote] = useState("");
  const [pinPlacementKey, setPinPlacementKey] = useState<string | null>(null);
  const [selectedPin, setSelectedPin] = useState<ReviewDraftPin | null>(null);
  // 거른 응답 주소(?decision=)로 들어오면 응답부터 보여 준다.
  const [panel, setPanel] = useState<"verdict" | "responses" | "details" | "scope" | null>(decisionFilter === "all" ? null : "responses");
  const [position, setPosition] = useState(0);
  const connectionKind = useReviewConnection();
  const [responseQuery, setResponseQuery] = useState("");
  const [draftRestored, setDraftRestored] = useState(false);
  const draftLoaded = useRef(false);
  const reviewerNameRef = useRef<HTMLInputElement>(null);
  const noteRef = useRef<HTMLTextAreaElement>(null);
  const [fieldError, setFieldError] = useState<"name" | "note" | null>(null);
  const mayEditDraft = Boolean(view?.review.permissions.some((permission) => permission === "comment" || permission === "approve"));
  const mounted = useRef(false);
  const readGeneration = useRef(0);

  const selectDecisionFilter = useCallback((nextFilter: ExternalReviewDecisionFilter) => {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (nextFilter === "all") next.delete("decision");
        else next.set("decision", nextFilter);
        return next;
      },
      { replace: true },
    );
  }, [setSearchParams]);

  useLayoutEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  useEffect(() => {
    if (!reviewId || !mayEditDraft || draftLoaded.current) return;
    draftLoaded.current = true;
    let raw: string | null;
    try {
      raw = window.localStorage.getItem(externalReviewDraftKey(reviewId));
    } catch {
      raw = null;
    }
    const draft = parseExternalReviewDraft(raw);
    if (draft) {
      setReviewerName((current) => current || draft.reviewerName);
      setNote((current) => current || draft.note);
      if (draft.decision === "comment" || draft.decision === "approve" || draft.decision === "request-changes") {
        setDecision(draft.decision);
      }
      setDraftRestored(true);
    }
  }, [reviewId, mayEditDraft]);

  useEffect(() => {
    if (!reviewId || !mayEditDraft) return;
    const draft = { reviewerName, decision, note };
    if (!isDraftWorthSaving(draft)) return;
    try {
      window.localStorage.setItem(
        externalReviewDraftKey(reviewId),
        serializeExternalReviewDraft({ ...draft, savedAt: new Date().toISOString() }),
      );
    } catch {
      // 저장 실패는 조용히 무시한다 — 제출 동선이 본 경로다.
    }
  }, [reviewId, mayEditDraft, reviewerName, decision, note]);

  const refreshReview = () => {
    readGeneration.current += 1;
    setLoading(true);
    setView(null);
    setSuccess(null);
    setResponseQuery("");
    setReloadTick((tick) => tick + 1);
  };

  useEffect(() => {
    if (linkInvalid) {
      setError(t("extreview.error.invalidLink"));
      setLoading(false);
      return;
    }
    const generation = ++readGeneration.current;
    const current = () => mounted.current && generation === readGeneration.current;
    setLoading(true);
    setView(null);
    setError(null);
    void getProductionExternalReview(projectId, reviewId, token)
      .then((result) => {
        if (!current()) return;
        if (hasCurrentReviewAccess(result, projectId, reviewId)) setView(result);
        else setError(t("extreview.error.linkGone"));
      })
      .catch(async (cause: unknown) => {
        const message = await getApiErrorMessage(cause, t("extreview.error.expiredFallback"));
        if (current()) setError(message);
      })
      .finally(() => {
        if (current()) setLoading(false);
      });
    return () => {
      readGeneration.current += 1;
    };
  }, [linkInvalid, projectId, reviewId, token, reloadTick, t]);

  const allowedDecisions = useMemo<readonly Decision[]>(() => {
    if (!view) return [];
    const values: Decision[] = [];
    if (view.review.permissions.includes("comment")) values.push("comment");
    if (view.review.permissions.includes("approve")) values.push("approve", "request-changes");
    return values;
  }, [view]);

  useEffect(() => {
    if (allowedDecisions.length > 0 && !allowedDecisions.includes(decision)) {
      setDecision(allowedDecisions[0]!);
    }
  }, [allowedDecisions, decision]);

  const expiresAtMs = view ? Date.parse(view.review.expiresAt) : Number.NaN;
  const nowMs = Date.parse(useProductionReviewClock(view && Number.isFinite(expiresAtMs) ? [{
    startsAt: new Date(expiresAtMs - EXPIRY_WARNING_MS).toISOString(),
    endsAt: view.review.expiresAt,
  }] : []));
  const expired = Number.isFinite(expiresAtMs) && expiresAtMs <= nowMs;
  useEffect(() => {
    if (!expired) return;
    readGeneration.current += 1;
    setView(null);
    setLoading(false);
    setError(t("extreview.error.linkGone"));
    setSuccess(null);
    setResponseQuery("");
    selectDecisionFilter("all");
  }, [expired, selectDecisionFilter, t]);

  const responseTags = useMemo(
    () => extractReviewTags((view?.review.responses ?? []).map((response) => response.note)),
    [view],
  );
  const visibleResponses = useMemo(() => {
    if (!view) return [];
    const byDecision =
      decisionFilter === "all"
        ? view.review.responses
        : view.review.responses.filter((response) => response.decision === decisionFilter);
    return filterReviewResponses(byDecision, responseQuery, (itemDecision) => decisionLabel(t, itemDecision));
  }, [view, decisionFilter, responseQuery, t]);

  const frames = useMemo(() => reviewFrames(view?.submissions ?? []), [view]);

  const expiringSoon = Number.isFinite(expiresAtMs) && expiresAtMs - nowMs <= EXPIRY_WARNING_MS;

  const parsedPins = useMemo(() => {
    if (!view) return [];
    return view.review.responses
      .map((response, index) => {
        const parsed = parsePinCoordinateFromNote(response.note);
        return parsed ? { responseId: response.id, number: index + 1, ...parsed, author: response.reviewerName } : null;
      })
      .filter((item): item is NonNullable<typeof item> => item !== null);
  }, [view]);

  const handleExportReviewCsv = () => {
    if (!view) return;
    const csv = buildExternalReviewSummaryCsv(view, visibleResponses);
    downloadExternalReviewCsv("toonstudio-external-review-report.csv", csv);
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (linkInvalid || !view || submitting || !hasCurrentReviewAccess(view, projectId, reviewId) || !allowedDecisions.includes(decision)) return;
    if (!reviewerName.trim()) {
      setFieldError("name");
      setError(t("extreview.error.nameRequired"));
      reviewerNameRef.current?.focus();
      return;
    }
    if (decision !== "approve" && !note.trim()) {
      setFieldError("note");
      setError(t("extreview.error.noteRequired"));
      noteRef.current?.focus();
      return;
    }
    setFieldError(null);
    setSubmitting(true);
    setError(null);
    setSuccess(null);
    const generation = readGeneration.current;
    const current = () => mounted.current && generation === readGeneration.current;
    const formattedNote = selectedPin
      ? `[pin: img${selectedPin.imageIndex + 1} ${selectedPin.xPercent}%, ${selectedPin.yPercent}%] ${note.trim()}`.trim()
      : note.trim();
    try {
      const result = await submitProductionExternalReview(projectId, reviewId, {
        token,
        reviewerName: reviewerName.trim(),
        decision,
        note: formattedNote,
      });
      if (!current()) return;
      if (Date.now() >= expiresAtMs || !hasCurrentReviewAccess(result, projectId, reviewId)) {
        setView(null);
        setError(t("extreview.error.linkGone"));
        return;
      }
      setView(result);
      setNote("");
      setReviewerName("");
      setSelectedPin(null);
      setPinPlacementKey(null);
      try {
        window.localStorage.removeItem(externalReviewDraftKey(reviewId));
      } catch {
        // 초안 삭제 실패는 제출 성공 처리를 막지 않는다.
      }
      setDraftRestored(false);
      setPanel(null);
      setSuccess(t("extreview.success.recorded", { decision: decisionLabel(t, decision) }));
    } catch (cause) {
      if (!current()) return;
      const status = httpStatus(cause);
      if (status === 404 || status === 410) {
        setView(null);
        setResponseQuery("");
        setError(t("extreview.error.linkGone"));
      } else if (status === 401 || status === 403) {
        refreshReview();
      } else {
        const message = await getApiErrorMessage(cause, t("extreview.error.saveFailedFallback"));
        if (current()) setError(message);
      }
    } finally {
      if (mounted.current) setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-canvas p-6 text-fg">
        <div className="w-full max-w-sm rounded-2xl border border-line bg-card px-5 py-4">
          <LoadingState variant="skeleton" label={t("extreview.loading")} />
          <p className="mt-3 text-sm font-semibold [word-break:keep-all]">{t("extreview.loading")}</p>
        </div>
      </div>
    );
  }

  if (!view || expired) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-canvas p-6 text-fg">
        <div className="w-full max-w-lg [word-break:keep-all]">
          <h1 className="sr-only">{t("extreview.error.title")}</h1>
          <ErrorState
            title={t("extreview.error.title")}
            message={error ?? t("extreview.error.linkGone")}
            onRetry={linkInvalid ? undefined : refreshReview}
          />
          {connectionKind === "offline" ? (
            <p role="status" className="mt-3 flex items-start gap-2 rounded-xl border border-warn/40 bg-warn/10 p-3 text-xs leading-5 text-fg [word-break:keep-all]">
              <WifiOff className="mt-0.5 size-4 shrink-0 text-warn" aria-hidden="true" />
              {t("extreview.connection.offlineLoadFailed")}
            </p>
          ) : null}
        </div>
      </div>
    );
  }

  const placePinOnImage = (submissionId: string, imageIndex: number, event: MouseEvent<HTMLButtonElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const xPercent = rect.width > 0 ? clampPinPercent(((event.clientX - rect.left) / rect.width) * 100) : 45;
    const yPercent = rect.height > 0 ? clampPinPercent(((event.clientY - rect.top) / rect.height) * 100) : 38;
    setSelectedPin({ submissionId, imageIndex, xPercent, yPercent });
    setPinPlacementKey(null);
    setPanel("verdict");
  };

  const movePinWithKeyboard = (
    submissionId: string,
    imageIndex: number,
    event: KeyboardEvent<HTMLButtonElement>,
  ) => {
    const action = resolveExternalReviewKeyboardPinAction(
      submissionId,
      imageIndex,
      selectedPin,
      event.key,
      event.shiftKey,
    );
    if (!action) return;
    event.preventDefault();
    if (action.kind === "move") {
      setSelectedPin(action.pin);
    } else if (action.kind === "cancel") {
      setPinPlacementKey(null);
    } else {
      setSelectedPin(action.pin);
      setPinPlacementKey(null);
      setPanel("verdict");
    }
  };

  const at = Math.min(position, Math.max(0, frames.length - 1));
  const frame = frames[at] ?? null;
  const pinKey = frame?.reference ? `${frame.submission.id}:${frame.imageIndex}` : null;
  const placingPin = pinKey !== null && pinPlacementKey === pinKey;
  const guestLabel = !mayEditDraft
    ? bt("읽기 전용 · 무좌석 게스트 (0석)", "Read-only · Zero-seat guest (0 seats)")
    : pinOnlyMode
      ? bt("핀 코멘트 전용 · 무좌석 게스트 (0석)", "Pin-comment only · Zero-seat guest (0 seats)")
      : bt("무좌석 게스트 검수 · 0석", "Zero-seat guest review · 0 seats");
  const closePanel = () => setPanel(null);

  return (
    <div data-creator-workflow="external-review" className="guest-page">
      <header className="guest-page__head">
        <div className="min-w-0">
          <h1 className="truncate text-xl font-bold">{view.review.label}</h1>
          <p className="truncate text-sm text-fg-2"><span>{view.projectTitle}</span>{episodeQueryParam ? <span className="tabular-nums"> · {episodeQueryParam}</span> : null}</p>
        </div>
        <MoreMenu
          label={bt("더보기", "More")}
          items={[
            ...(frame ? [{ id: "details", label: bt("제출본 정보", "Submission details"), icon: FileText, opensPanel: true, onSelect: () => setPanel("details") }] : []),
            { id: "scope", label: bt("이 링크 안내", "About this link"), icon: ShieldCheck, opensPanel: true, onSelect: () => setPanel("scope") },
          ]}
        />
      </header>

      <div className="guest-page__main">
        {needsConnectionFallback(connectionKind) ? (
          <p role="status" className="mb-2 flex items-start gap-2 text-sm text-fg [word-break:keep-all]">
            <WifiOff className="mt-0.5 size-4 shrink-0 text-warn" aria-hidden="true" />
            {connectionKind === "offline" ? t("extreview.connection.offline") : t("extreview.connection.slow")}
          </p>
        ) : null}
        {expiringSoon ? (
          <p className="mb-2 flex items-center gap-2 text-sm font-semibold text-bad tabular-nums [word-break:keep-all]"><Clock3 className="size-4 shrink-0" aria-hidden="true" />{t("extreview.meta.expires")} {formatDate(view.review.expiresAt)}{t("extreview.meta.expiringSoon")}</p>
        ) : null}
        {placingPin ? (
          <div role="status" className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-accent/40 bg-accent-soft px-3.5 py-2.5 text-sm text-fg">
            <span className="font-semibold [word-break:keep-all]">{bt("원하는 위치를 눌러 핀을 찍어 주세요", "Tap anywhere on the image to place a pin")}</span>
            <button type="button" onClick={() => setPinPlacementKey(null)} className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11 shrink-0" })}>
              {bt("핀 찍기 취소", "Cancel pin")}
            </button>
          </div>
        ) : null}
        <ExternalReviewStage
          frames={frames}
          frame={frame}
          position={at}
          watermark={view.review.watermark ? `${reviewerName.trim() || view.projectTitle} · ${view.review.id.slice(0, 8)}` : null}
          placingPin={placingPin}
          selectedPin={selectedPin}
          parsedPins={parsedPins}
          t={t}
          bt={bt}
          statusLabel={frame ? submissionStatusLabel(t, frame.submission.status) : ""}
          onMove={(next) => { setPosition(next); setPinPlacementKey(null); }}
          onPlacePin={placePinOnImage}
          onMovePinWithKeyboard={movePinWithKeyboard}
        />
        {frame ? <ExternalReviewProtectedNote count={frame.submission.protectedEvidenceCount} t={t} /> : null}
        {success ? <p role="status" className="mt-3 text-sm font-semibold text-good [word-break:keep-all]">{success}</p> : null}
        {error && panel !== "verdict" ? <p role="alert" className="mt-3 text-sm font-semibold text-bad [word-break:keep-all]">{error}</p> : null}
      </div>

      <div className="guest-page__bar">
        <button type="button" className="guest-page__icon" onClick={() => setPanel("responses")} aria-label={formatI18nTemplate(bt("응답 {v0}건 보기", "See {v0} responses"), { v0: view.review.responses.length })}>
          <MessageSquareText aria-hidden="true" />
          <span className="whitespace-nowrap text-xs font-semibold [word-break:keep-all]">{bt("응답", "Replies")}</span>
          <span>{view.review.responses.length}</span>
        </button>
        {allowedDecisions.length === 0 ? (
          <h2 className="text-base font-semibold [word-break:keep-all]">{t("extreview.readonly.title")}</h2>
        ) : (
          <>
            {pinKey && frame ? (
              <button type="button" className="guest-page__icon" aria-pressed={placingPin} onClick={() => setPinPlacementKey(placingPin ? null : pinKey)} aria-label={formatI18nTemplate(bt("이미지 {v0} 핀 찍기", "Pin image {v0}"), { v0: String(frame.imageIndex + 1) })}>
                <MapPin aria-hidden="true" />
                <span className="whitespace-nowrap text-xs font-semibold [word-break:keep-all]">{placingPin ? bt("핀 취소", "Cancel") : bt("핀 찍기", "Pin")}</span>
              </button>
            ) : null}
            <button type="button" className={buttonClass({ className: "guest-page__main-action" })} onClick={() => setPanel("verdict")}>
              {draftRestored ? bt("이어서 검수하기", "Continue review") : bt("검수 남기기", "Leave review")}
            </button>
          </>
        )}
      </div>

      {panel === "verdict" && allowedDecisions.length > 0 ? (
        <ProductionGuestSheet title={t("extreview.form.title")} onClose={closePanel}>
          <ExternalReviewForm
            reviewerName={reviewerName}
            decision={decision}
            note={note}
            allowedDecisions={allowedDecisions}
            selectedPin={selectedPin}
            draftRestored={draftRestored}
            submitting={submitting}
            error={error}
            fieldError={fieldError}
            reviewerNameRef={reviewerNameRef}
            noteRef={noteRef}
            t={t}
            bt={bt}
            decisionLabel={decisionLabel}
            onSubmit={(event) => void submit(event)}
            onReviewerName={(value) => { setReviewerName(value); if (fieldError === "name") { setFieldError(null); setError(null); } }}
            onDecision={setDecision}
            onNote={(value) => { setNote(value); if (fieldError === "note") { setFieldError(null); setError(null); } }}
            onClearPin={() => setSelectedPin(null)}
          />
        </ProductionGuestSheet>
      ) : null}
      {panel === "responses" ? (
        <ProductionGuestSheet title={t("extreview.responses.title")} onClose={closePanel}>
          <ExternalReviewResponsesSection
            view={view}
            visibleResponses={visibleResponses}
            decisionFilter={decisionFilter}
            responseQuery={responseQuery}
            responseTags={responseTags}
            t={t}
            bt={bt}
            formatDate={formatDate}
            decisionLabel={decisionLabel}
            onSelectDecisionFilter={selectDecisionFilter}
            onChangeResponseQuery={setResponseQuery}
            onExportCsv={handleExportReviewCsv}
          />
        </ProductionGuestSheet>
      ) : null}
      {panel === "details" && frame ? (
        <ProductionGuestSheet title={bt("제출본 정보", "Submission details")} onClose={closePanel}>
          <ExternalReviewSubmissionDetails submission={frame.submission} number={frame.submissionNumber} t={t} bt={bt} formatDate={formatDate} />
        </ProductionGuestSheet>
      ) : null}
      {panel === "scope" ? (
        <ProductionGuestSheet title={bt("이 링크 안내", "About this link")} onClose={closePanel}>
          <div className="space-y-3 text-sm [word-break:keep-all]">
            <p className="font-semibold">{guestLabel}</p>
            <p className="tabular-nums">{t("extreview.meta.expires")} {formatDate(view.review.expiresAt)}</p>
            <p>{t("extreview.meta.permissions")} {permissionSummary(t, view.review.permissions)}</p>
            <h3 className="font-semibold">{t("extreview.meta.scopeTitle")}</h3>
            <ul className="divide-y divide-line" aria-label={t("extreview.meta.scopeTitle")}>
              {permissionScopeRows(view.review.permissions).map((row) => (
                <li key={row.permission} className="flex items-center justify-between gap-3 py-2">
                  <span>{permissionRowLabel(t, row.permission)}</span>
                  <span className={row.allowed ? "font-bold text-good" : "font-bold text-fg-3"}>{row.allowed ? t("extreview.meta.allowed") : t("extreview.meta.blocked")}</span>
                </li>
              ))}
            </ul>
            {view.review.watermark ? <p>{t("extreview.badge.watermark")}</p> : null}
            <p className="text-fg-2 tabular-nums">{bt("팀 유료 좌석 0석 차감 · 편집·결제 권한 분리", "0 paid team seats used · Isolated from edit/billing")}</p>
            <h3 className="font-semibold">{t("extreview.entry.title")}</h3>
            <p className="text-fg-2">{t("extreview.entry.noSignup")}</p>
            <ol className="list-decimal space-y-1 pl-5 text-fg-2">
              <li>{t("extreview.entry.step1")}</li>
              <li>{t("extreview.entry.step2")}</li>
              <li>{t("extreview.entry.step3")}</li>
            </ol>
            {allowedDecisions.length === 0 ? <p className="text-fg-2">{t("extreview.readonly.desc")}</p> : null}
          </div>
        </ProductionGuestSheet>
      ) : null}
    </div>
  );
}
