import "../studio-shell/creator-workflow-surfaces.css";
import {
  Clock3,
  Download,
  FileCheck2,
  LoaderCircle,
  MapPin,
  MessageSquareText,
  ShieldCheck,
  UserRound,
  WifiOff,
  X,
} from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent, type MouseEvent } from "react";
import { useParams, useSearchParams } from "react-router-dom";

import "./extreview-i18n";
import {
  ExternalReviewResponsesSection,
  ExternalReviewSubmissionsSection,
} from "./ExternalReviewSections";
import { ProductionHubDisclosure } from "./ProductionHubDisclosure";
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

import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { ErrorState } from "@/shared/components/feedback/error-state";
import { LoadingState } from "@/shared/components/LoadingState";
import { getApiErrorMessage, httpStatus } from "@/platform/api";
import { cn } from "@/shared/lib/utils";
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

function decisionTone(decision: Decision): string {
  if (decision === "approve") return "border-good/35 bg-good/10 text-good";
  if (decision === "request-changes") return "border-bad/35 bg-bad/10 text-bad";
  return "border-accent/35 bg-accent-soft text-accent";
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
  const [selectedPin, setSelectedPin] = useState<{
    readonly submissionId: string;
    readonly imageIndex: number;
    readonly xPercent: number;
    readonly yPercent: number;
  } | null>(null);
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
          <p className="mt-3 text-sm font-semibold">{t("extreview.loading")}</p>
        </div>
      </div>
    );
  }

  if (!view || expired) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-canvas p-6 text-fg">
        <div className="w-full max-w-lg">
          <h1 className="sr-only">{t("extreview.error.title")}</h1>
          <ErrorState
            title={t("extreview.error.title")}
            message={error ?? t("extreview.error.linkGone")}
            onRetry={linkInvalid ? undefined : refreshReview}
          />
          {connectionKind === "offline" ? (
            <p role="status" className="mt-3 flex items-start gap-2 rounded-xl border border-warn/40 bg-warn/10 p-3 text-xs leading-5 text-fg">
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
    }
  };

  return (
    <div data-creator-workflow="external-review" className="min-h-dvh bg-canvas text-fg">
      <header className="creator-workflow-topbar border-b border-line bg-card">
        <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-full border border-accent/35 bg-accent-soft px-2.5 py-1 text-xs font-semibold text-accent">{t("extreview.badge.brand")}</span>
                <span data-extreview-guest-seat-badge="true" className="rounded-full border border-good/35 bg-good/10 px-2.5 py-1 text-xs font-semibold text-good tabular-nums [word-break:keep-all]">
                  {!mayEditDraft
                    ? bt("읽기 전용 · 무좌석 게스트 (0석)", "Read-only · Zero-seat guest (0 seats)")
                    : pinOnlyMode
                      ? bt("핀 코멘트 전용 · 무좌석 게스트 (0석)", "Pin-comment only · Zero-seat guest (0 seats)")
                      : bt("무좌석 게스트 검수 · 0석", "Zero-seat guest review · 0 seats")}
                </span>
                {episodeQueryParam ? (
                  <span className="rounded-full border border-line bg-panel px-2.5 py-1 text-xs font-semibold text-fg-2 tabular-nums">
                    {episodeQueryParam}
                  </span>
                ) : null}
                {view.review.watermark ? <span className="rounded-full border border-line bg-raised px-2.5 py-1 text-xs font-bold text-fg-2">{t("extreview.badge.watermark")}</span> : null}
              </div>
              <h1 className="mt-3 text-2xl font-semibold tracking-tight sm:text-3xl">{view.review.label}</h1>
              <p className="mt-2 text-sm text-fg-2">{view.projectTitle}</p>
              <div className="mt-3">
                <button
                  type="button"
                  onClick={handleExportReviewCsv}
                  className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11 gap-1.5" })}
                >
                  <Download className="size-4" aria-hidden="true" />
                  {bt("검수 결과·응답 CSV", "Export review CSV")}
                </button>
              </div>
            </div>
            <div className="min-w-0 rounded-xl border border-line bg-panel px-4 py-3 text-xs text-fg-2">
              <div className="flex items-center gap-2 tabular-nums"><Clock3 className={expiringSoon ? "size-4 shrink-0 text-bad" : "size-4 shrink-0 text-warn"} aria-hidden="true" /><span>{t("extreview.meta.expires")} {view ? formatDate(view.review.expiresAt) : ""}{expiringSoon ? t("extreview.meta.expiringSoon") : ""}</span></div>
              <div className="mt-2 flex items-center gap-2"><UserRound className="size-4 shrink-0 text-accent" aria-hidden="true" /><span>{t("extreview.meta.permissions")} {permissionSummary(t, view.review.permissions)}</span></div>
              <ProductionHubDisclosure
                className="mt-2.5 bg-card"
                label={bt("권한 범위·좌석 분리 상세", "Permission scope & seat isolation")}
                count={permissionScopeRows(view.review.permissions).length}
              >
                <div className="flex items-center gap-2 font-semibold text-fg"><ShieldCheck className="size-4 text-good" aria-hidden="true" />{t("extreview.meta.scopeTitle")}</div>
                <ul className="space-y-1" aria-label={t("extreview.meta.scopeTitle")}>
                  {permissionScopeRows(view.review.permissions).map((row) => (
                    <li key={row.permission} className="flex items-center justify-between gap-3">
                      <span>{permissionRowLabel(t, row.permission)}</span>
                      <span className={row.allowed ? "font-bold text-good" : "font-bold text-fg-3"}>{row.allowed ? t("extreview.meta.allowed") : t("extreview.meta.blocked")}</span>
                    </li>
                  ))}
                </ul>
                <p className="border-t border-line pt-2 text-fg-3 tabular-nums [word-break:keep-all]">
                  {bt("팀 유료 좌석 0석 차감 · 편집·결제 권한 분리", "0 paid team seats used · Isolated from edit/billing")}
                </p>
              </ProductionHubDisclosure>
            </div>
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-6xl space-y-3 px-4 pt-6 sm:px-6">
        <AtelierPageVisualHero
          imageSrc="/brand/atelier-page-heroes/hero-external-review.webp"
          imageAlt={bt("햇살이 드는 마당이 보이는 원목 책상 위에 액자에 담긴 만화 원고와 콘티 용지, 책상 스탠드, 만년필, 찻잔이 놓인 수채화 일러스트", "Watercolor desk facing a sunlit courtyard with framed comic panels, sketch sheets, a desk lamp, a fountain pen, and tea")}
          eyebrow={bt("비가입 외부 검수", "No-signup guest review")}
          title={bt("제출본을 한눈에 확인하고 검수하기", "Inspect submitted pages at a glance")}
          subtitle={bt("원고 이미지를 살펴보고 핀 코멘트나 승인 상태를 기록해요.", "Inspect submitted pages and record pin comments or approval decisions.")}
          chips={[
            { label: bt("제출본", "Submissions"), value: String(view.submissions.length) },
            { label: bt("응답", "Responses"), value: String(view.review.responses.length) },
            { label: bt("유료 좌석", "Paid seats"), value: "0" },
          ]}
          disclosureLabel={t("extreview.entry.title")}
          disclosureCount={3}
        >
          <p>{t("extreview.entry.noSignup")}</p>
          <ol className="grid gap-2 font-semibold text-fg-2 sm:grid-cols-3">
            <li className="rounded-xl border border-line bg-card px-3 py-2.5">1. {t("extreview.entry.step1")}</li>
            <li className="rounded-xl border border-line bg-card px-3 py-2.5">2. {t("extreview.entry.step2")}</li>
            <li className="rounded-xl border border-line bg-card px-3 py-2.5">3. {t("extreview.entry.step3")}</li>
          </ol>
        </AtelierPageVisualHero>
        {needsConnectionFallback(connectionKind) ? (
          <div role="status" className="flex items-start gap-2 rounded-xl border border-warn/40 bg-warn/10 p-3 text-xs leading-5 text-fg">
            <WifiOff className="mt-0.5 size-4 shrink-0 text-warn" aria-hidden="true" />
            <p>{connectionKind === "offline" ? t("extreview.connection.offline") : t("extreview.connection.slow")}</p>
          </div>
        ) : null}
        {draftRestored ? <p role="status" className="rounded-xl border border-accent/30 bg-card px-4 py-2.5 text-xs font-semibold text-accent">{t("extreview.draft.restored")}</p> : null}
      </div>

      <div className="mx-auto grid max-w-6xl gap-5 px-4 py-6 sm:px-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="space-y-4">
          <ExternalReviewSubmissionsSection
            view={view}
            reviewerName={reviewerName}
            mayEditDraft={mayEditDraft}
            pinPlacementKey={pinPlacementKey}
            selectedPin={selectedPin}
            parsedPins={parsedPins}
            t={t}
            bt={bt}
            formatDate={formatDate}
            submissionStatusLabel={submissionStatusLabel}
            onTogglePinPlacement={(key) => setPinPlacementKey((currentKey) => (currentKey === key ? null : key))}
            onPlacePin={placePinOnImage}
            onMovePinWithKeyboard={movePinWithKeyboard}
          />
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
          />
        </div>

        <aside className="lg:sticky lg:top-4 lg:self-start">
          {allowedDecisions.length === 0 ? (
            <div className="rounded-3xl border border-line bg-card p-5">
              <div className="flex items-center gap-2"><ShieldCheck className="size-5 text-accent" aria-hidden="true" /><h2 className="text-base font-semibold">{t("extreview.readonly.title")}</h2></div>
              <ProductionHubDisclosure label={bt("보기 전용 링크 안내", "About read-only links")}>
                <p>{t("extreview.readonly.desc")}</p>
              </ProductionHubDisclosure>
            </div>
          ) : (
          <form noValidate onSubmit={(event) => void submit(event)} className="rounded-3xl border border-accent/30 bg-card p-5">
            <fieldset disabled={submitting || expired} className="contents">
            <div className="flex items-center gap-2"><MessageSquareText className="size-5 text-accent" aria-hidden="true" /><h2 className="text-base font-semibold">{t("extreview.form.title")}</h2></div>
            {expired ? <div role="alert" className="mt-3 rounded-lg border border-bad/35 bg-bad/10 p-3 text-xs text-fg">{t("extreview.form.expired")}</div> : null}
            <label className="mt-4 block text-xs font-semibold text-fg-2">{t("extreview.form.name")}<input ref={reviewerNameRef} required aria-invalid={fieldError === "name"} aria-describedby={fieldError === "name" ? "extreview-form-error" : undefined} className="mt-1.5 min-h-11 w-full rounded-lg border border-line bg-panel px-3 text-sm text-fg" value={reviewerName} onChange={(event) => { setReviewerName(event.target.value); if (fieldError === "name") { setFieldError(null); setError(null); } }} autoComplete="name" /></label>
            {selectedPin ? (
              <div data-extreview-selected-pin="true" className="mt-3 flex items-center justify-between gap-2 rounded-xl border border-accent/35 bg-accent-soft px-3 py-2 text-xs font-semibold text-accent tabular-nums">
                <span className="inline-flex items-center gap-1.5" role="status" aria-live="polite">
                  <MapPin className="size-3.5 shrink-0" aria-hidden="true" />
                  {formatI18nTemplate(bt("이미지 {v0} 선택된 핀 좌표: X {v1}% · Y {v2}%", "Image {v0} pinned: X {v1}% · Y {v2}%"), { v0: String(selectedPin.imageIndex + 1), v1: selectedPin.xPercent, v2: selectedPin.yPercent })}
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedPin(null)}
                  aria-label={bt("선택된 핀 좌표 해제", "Clear selected pin coordinate")}
                  className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg text-accent hover:bg-card/50"
                >
                  <X className="size-4" aria-hidden="true" />
                </button>
              </div>
            ) : null}
            <fieldset className="mt-4"><legend className="text-xs font-semibold text-fg-2">{t("extreview.form.decision")}</legend><div className="mt-2 grid gap-2">{allowedDecisions.map((value) => <label key={value} className={cn("flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border px-3 text-xs font-bold", decision === value ? decisionTone(value) : "border-line bg-panel text-fg-2")}><input type="radio" name="decision" value={value} checked={decision === value} onChange={() => setDecision(value)} />{decisionLabel(t, value)}</label>)}</div></fieldset>
            <label className="mt-4 block text-xs font-semibold text-fg-2">{t("extreview.form.note")}<textarea ref={noteRef} required={decision !== "approve"} aria-invalid={fieldError === "note"} aria-describedby={fieldError === "note" ? "extreview-form-error" : undefined} className="mt-1.5 min-h-32 w-full rounded-lg border border-line bg-panel px-3 py-2 text-sm text-fg" value={note} onChange={(event) => { setNote(event.target.value); if (fieldError === "note") { setFieldError(null); setError(null); } }} onKeyDown={(event) => { if (event.nativeEvent.isComposing || event.keyCode === 229) return; if ((event.metaKey || event.ctrlKey) && event.key === "Enter") { event.preventDefault(); event.currentTarget.form?.requestSubmit(); } }} placeholder={decision === "approve" ? t("extreview.form.notePlaceholderApprove") : t("extreview.form.notePlaceholderOther")} /></label>
            {success ? <div role="status" className="mt-3 rounded-lg border border-good/35 bg-good/10 p-3 text-xs text-fg">{success}</div> : null}
            {error ? <div id="extreview-form-error" role="alert" className="mt-3 rounded-lg border border-bad/35 bg-bad/10 p-3 text-xs text-fg">{error}</div> : null}
            <button type="submit" className={cn(buttonClass({ className: "min-h-11" }), "mt-4 w-full")} disabled={submitting}>{submitting ? <LoaderCircle className="size-4 animate-spin" aria-hidden="true" /> : <FileCheck2 className="size-4" aria-hidden="true" />}{submitting ? t("extreview.form.submitting") : t("extreview.form.record", { decision: decisionLabel(t, decision) })}</button>
            <ProductionHubDisclosure label={bt("기록·감사 안내", "Recording & audit note")}>
              <p>{t("extreview.form.auditNote")}</p>
            </ProductionHubDisclosure>
            </fieldset>
          </form>
          )}
        </aside>
      </div>
    </div>
  );
}
