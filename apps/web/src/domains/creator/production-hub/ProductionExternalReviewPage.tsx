import "../studio-shell/creator-workflow-surfaces.css";
import {
  CheckCircle2,
  Clock3,
  Download,
  ExternalLink,
  FileCheck2,
  LoaderCircle,
  MapPin,
  MessageSquareText,
  Search,
  ShieldCheck,
  UserRound,
  WifiOff,
  X,
} from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent, type MouseEvent } from "react";
import { useParams, useSearchParams } from "react-router-dom";

import "./extreview-i18n";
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
import { LoadingState } from "@/shared/components/LoadingState";
import { EmptyTeach } from "@/shared/components/library-view-empty";
import { getApiErrorMessage, httpStatus } from "@/platform/api";
import { cn } from "@/shared/lib/utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { getLang, useT } from "@/shared/lib/i18n";
import { NOINDEX_PRIVATE_ROBOTS } from "@/shared/lib/seo-route-policy";
import { useMetaRobots } from "@/shared/seo/use-document-title";

type T = ReturnType<typeof useT>;

type Decision = "comment" | "approve" | "request-changes";

const EXPIRY_WARNING_MS = 3 * 24 * 60 * 60 * 1000;
const PIN_PREFIX_PATTERN = /^\[(?:pin|핀):\s*(?:img(\d{1,3})\s+)?(\d{1,3})%,\s*(\d{1,3})%\]\s*/u;

function parsePinCoordinateFromNote(note: string): { readonly imageIndex: number; readonly xPercent: number; readonly yPercent: number; readonly cleanNote: string } | null {
  const match = PIN_PREFIX_PATTERN.exec(note);
  if (!match) return null;
  // 이미지 번호가 없는 옛 핀은 첫 이미지로 해석한다.
  const imageIndex = match[1] ? Math.max(0, Number(match[1]) - 1) : 0;
  const xPercent = Math.min(96, Math.max(4, Number(match[2])));
  const yPercent = Math.min(96, Math.max(4, Number(match[3])));
  return { imageIndex, xPercent, yPercent, cleanNote: note.slice(match[0].length) };
}

function clampPinPercent(raw: number): number {
  return Number.isFinite(raw) ? Math.round(Math.min(96, Math.max(4, raw))) : 45;
}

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

function submissionStatusTone(status: string): string {
  if (status === "approved") return "border-good/35 bg-good/10 text-good";
  if (status === "rejected" || status === "request-changes" || status === "changes-requested") {
    return "border-bad/35 bg-bad/10 text-bad";
  }
  return "border-line bg-panel text-fg-2";
}

function isWebUrl(value: string): boolean {
  return /^https?:\/\//iu.test(value);
}

function isImageUrl(value: string): boolean {
  return isWebUrl(value) && /\.(png|jpe?g|gif|webp|avif|svg)(\?[^#]*)?(#.*)?$/iu.test(value);
}

function EvidenceImage({ reference, index }: { reference: string; index: number }) {
  const t = useT();
  const [failed, setFailed] = useState(false);
  if (failed) {
    return (
      <span className="grid aspect-video w-full place-items-center p-3 text-center text-xs leading-4 text-fg-3">
        {t("extreview.evidence.failed", { n: index + 1 })}
      </span>
    );
  }
  return (
    <img
      src={reference}
      alt={t("extreview.evidence.alt", { n: index + 1 })}
      loading="lazy"
      onError={() => setFailed(true)}
      className="aspect-video w-full object-cover transition-opacity group-hover:opacity-95"
    />
  );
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
      setError(t("extreview.error.nameRequired"));
      return;
    }
    if (decision !== "approve" && !note.trim()) {
      setError(t("extreview.error.noteRequired"));
      return;
    }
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

  // 키보드만으로도 핀을 찍을 수 있게 한다. 방향키가 핀을 옮기고(Shift는 크게),
  // Enter·Space는 현재 위치로 확정한다. 처음 누르면 가운데에서 시작한다.
  const movePinWithKeyboard = (
    submissionId: string,
    imageIndex: number,
    event: KeyboardEvent<HTMLButtonElement>,
  ) => {
    const step = event.shiftKey ? 10 : 2;
    const current =
      selectedPin?.submissionId === submissionId && selectedPin.imageIndex === imageIndex
        ? selectedPin
        : { submissionId, imageIndex, xPercent: 50, yPercent: 50 };
    const moves: Record<string, { xPercent: number; yPercent: number }> = {
      ArrowLeft: { xPercent: current.xPercent - step, yPercent: current.yPercent },
      ArrowRight: { xPercent: current.xPercent + step, yPercent: current.yPercent },
      ArrowUp: { xPercent: current.xPercent, yPercent: current.yPercent - step },
      ArrowDown: { xPercent: current.xPercent, yPercent: current.yPercent + step },
    };
    const move = moves[event.key];
    if (move) {
      event.preventDefault();
      setSelectedPin({
        submissionId,
        imageIndex,
        xPercent: clampPinPercent(move.xPercent),
        yPercent: clampPinPercent(move.yPercent),
      });
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      setPinPlacementKey(null);
      return;
    }
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      setSelectedPin(current);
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
            <div className="rounded-xl border border-line bg-panel px-4 py-3 text-xs text-fg-2">
              <div className="flex items-center gap-2"><Clock3 className={expiringSoon ? "size-4 text-bad" : "size-4 text-warn"} aria-hidden="true" />{t("extreview.meta.expires")} {view ? formatDate(view.review.expiresAt) : ""}{expiringSoon ? t("extreview.meta.expiringSoon") : ""}</div>
              <div className="mt-2 flex items-center gap-2"><UserRound className="size-4 text-accent" aria-hidden="true" />{t("extreview.meta.permissions")} {permissionSummary(t, view.review.permissions)}</div>
              <div className="mt-2 flex items-center gap-2"><ShieldCheck className="size-4 text-good" aria-hidden="true" />{t("extreview.meta.scopeTitle")}</div>
              <ul className="mt-1.5 space-y-1" aria-label={t("extreview.meta.scopeTitle")}>
                {permissionScopeRows(view.review.permissions).map((row) => (
                  <li key={row.permission} className="flex items-center justify-between gap-3">
                    <span>{permissionRowLabel(t, row.permission)}</span>
                    <span className={row.allowed ? "font-bold text-good" : "font-bold text-fg-3"}>{row.allowed ? t("extreview.meta.allowed") : t("extreview.meta.blocked")}</span>
                  </li>
                ))}
              </ul>
              <p className="mt-2 border-t border-line pt-2 text-xs text-fg-3 tabular-nums [word-break:keep-all]">
                {bt("팀 유료 좌석 0석 차감 · 편집·결제 권한 분리", "0 paid team seats used · Isolated from edit/billing")}
              </p>
            </div>
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-6xl px-4 pt-6 sm:px-6">
        <section aria-label={t("extreview.entry.title")} className="rounded-3xl border border-accent/30 bg-card p-5">
          <h2 className="text-sm font-semibold">{t("extreview.entry.title")}</h2>
          <p className="mt-1.5 text-xs leading-6 text-fg-2">{t("extreview.entry.noSignup")}</p>
          <ol className="mt-3 grid gap-2 text-xs font-semibold text-fg-2 sm:grid-cols-3">
            <li className="rounded-xl border border-line bg-panel px-3 py-2.5">1. {t("extreview.entry.step1")}</li>
            <li className="rounded-xl border border-line bg-panel px-3 py-2.5">2. {t("extreview.entry.step2")}</li>
            <li className="rounded-xl border border-line bg-panel px-3 py-2.5">3. {t("extreview.entry.step3")}</li>
          </ol>
          {needsConnectionFallback(connectionKind) ? (
            <div role="status" className="mt-3 flex items-start gap-2 rounded-xl border border-warn/40 bg-warn/10 p-3 text-xs leading-5 text-fg">
              <WifiOff className="mt-0.5 size-4 shrink-0 text-warn" aria-hidden="true" />
              <p>{connectionKind === "offline" ? t("extreview.connection.offline") : t("extreview.connection.slow")}</p>
            </div>
          ) : null}
          {draftRestored ? <p role="status" className="mt-3 text-xs font-semibold text-accent">{t("extreview.draft.restored")}</p> : null}
        </section>
      </div>

      <div className="mx-auto grid max-w-6xl gap-5 px-4 py-6 sm:px-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="space-y-4">
          <section aria-label={t("extreview.submissions.label")} className="space-y-4">
          {view.submissions.map((submission, index) => (
            <article key={submission.id} className="relative overflow-hidden rounded-3xl border border-line bg-card p-5 sm:p-6">
              {view.review.watermark ? (
                <div
                  data-testid="extreview-dynamic-watermark"
                  className="pointer-events-none absolute -right-6 top-6 rotate-12 select-none text-right opacity-45"
                  aria-hidden="true"
                >
                  <div className="text-4xl font-semibold tracking-wider text-fg-3">REVIEW</div>
                  <div className="mt-0.5 font-mono text-xs font-semibold uppercase tracking-widest text-fg-3">
                    {(reviewerName.trim() || view.projectTitle)} · {view.review.id.slice(0, 8)}
                  </div>
                </div>
              ) : null}
              <div className="relative">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <span className="flex size-10 items-center justify-center rounded-xl bg-accent-soft text-accent"><FileCheck2 className="size-5" aria-hidden="true" /></span>
                    <div><p className="text-xs font-semibold uppercase tracking-[0.12em] text-fg-3">{t("extreview.submission.n", { n: index + 1 })}</p><h2 className="mt-1 text-base font-semibold">{submission.deliverable?.type ?? t("extreview.submission.noDeliverable")}</h2></div>
                  </div>
                  <span className={`rounded-full border px-2.5 py-1 text-xs font-bold ${submissionStatusTone(submission.status)}`}>{submissionStatusLabel(t, submission.status)}</span>
                </div>
                <dl className="mt-4 grid gap-3 text-xs sm:grid-cols-3">
                  <div className="rounded-xl border border-line bg-panel p-3"><dt className="text-fg-3">Revision</dt><dd className="mt-1 font-bold">{submission.revisionRef.lineage} r{submission.revisionRef.revision}</dd></div>
                  <div className="rounded-xl border border-line bg-panel p-3"><dt className="text-fg-3">{t("extreview.submission.format")}</dt><dd className="mt-1 font-bold">{submission.deliverable?.expectedFormat ?? t("extreview.submission.noFormat")}</dd></div>
                  <div className="rounded-xl border border-line bg-panel p-3"><dt className="text-fg-3">{t("extreview.submission.submittedAt")}</dt><dd className="mt-1 font-bold">{formatDate(submission.submittedAt)}</dd></div>
                </dl>
                {submission.deliverable?.completionCriteria.length ? (
                  <div className="mt-4 rounded-xl border border-line bg-panel p-4"><p className="text-xs font-semibold">{t("extreview.submission.criteria")}</p><ul className="mt-2 space-y-1.5 text-xs leading-5 text-fg-2">{submission.deliverable.completionCriteria.map((criterion, criterionIndex) => <li key={`${criterion}-${criterionIndex}`} className="flex gap-2"><CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-good" aria-hidden="true" /><span>{criterion}</span></li>)}</ul></div>
                ) : null}
                {submission.evidenceRefs.length ? (
                  <div className="mt-4"><p className="text-xs font-semibold">{t("extreview.submission.evidence")}</p>
                    {submission.evidenceRefs.some(isImageUrl) ? <div className="mt-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="rounded-full border border-line bg-panel px-2 py-0.5 text-xs font-semibold text-fg-2">{t("extreview.evidence.previewLabel")}</span>
                        <span className="text-xs text-fg-3">{t("extreview.evidence.previewNote")}</span>
                      </div>
                      <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
                      {submission.evidenceRefs.filter(isImageUrl).map((reference, imageIndex) => {
                        const key = `${submission.id}:${imageIndex}`;
                        const placingHere = pinPlacementKey === key;
                        return (
                        <div key={`${reference}-${imageIndex}`} className="flex flex-col overflow-hidden rounded-xl border border-line bg-panel">
                          <div className="relative">
                            <a href={reference} target="_blank" rel="noopener noreferrer"
                              className="group block" aria-label={t("extreview.evidence.openOriginal", { n: imageIndex + 1 })}>
                              <EvidenceImage reference={reference} index={imageIndex} />
                              <span className="flex min-h-11 items-center justify-center gap-1 px-2 py-1.5 text-xs font-bold text-accent">{t("extreview.evidence.originalLabel")} <ExternalLink className="size-3" aria-hidden="true" /></span>
                            </a>
                            {placingHere ? (
                              <button type="button" ref={(node) => node?.focus()} data-extreview-pin-surface={key} aria-label={bt(`이미지 ${imageIndex + 1} 핀 위치 선택. 방향키로 옮기고 Enter로 확정해요`, `Place feedback pin on image ${imageIndex + 1}. Move with arrow keys, confirm with Enter`)} onClick={(event) => placePinOnImage(submission.id, imageIndex, event)} onKeyDown={(event) => movePinWithKeyboard(submission.id, imageIndex, event)} className="absolute inset-0 z-20 cursor-crosshair bg-accent/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent" />
                            ) : null}
                            {parsedPins.filter((pin) => pin.imageIndex === imageIndex).map((pin) => (
                              <span key={pin.responseId} style={{ left: `${pin.xPercent}%`, top: `${pin.yPercent}%` }} title={`${pin.author} · ${pin.xPercent}% ${pin.yPercent}%`} className="pointer-events-none absolute z-10 grid size-6 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border-2 border-card bg-warn text-xs font-bold text-on-accent tabular-nums">{pin.number}</span>
                            ))}
                            {selectedPin?.submissionId === submission.id && selectedPin.imageIndex === imageIndex ? (
                              <span data-extreview-draft-pin-marker="true" style={{ left: `${selectedPin.xPercent}%`, top: `${selectedPin.yPercent}%` }} aria-hidden="true" className="pointer-events-none absolute z-20 grid size-7 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border-2 border-dashed border-accent bg-accent text-xs font-bold text-on-accent">+</span>
                            ) : null}
                          </div>
                          {mayEditDraft ? (
                            <button type="button" aria-pressed={placingHere} onClick={() => setPinPlacementKey((currentKey) => (currentKey === key ? null : key))} className={cn("flex min-h-11 items-center justify-center gap-1 border-t border-line px-2 text-xs font-semibold transition-colors [word-break:keep-all]", placingHere ? "bg-accent text-on-accent" : "bg-card text-fg-2 hover:bg-raised hover:text-fg")}>
                              <MapPin className="size-3.5" aria-hidden="true" />
                              {placingHere ? bt("이미지를 누르거나 방향키로 핀 이동", "Click image or use arrow keys") : bt(`이미지 ${imageIndex + 1} 핀 찍기`, `Pin image ${imageIndex + 1}`)}
                            </button>
                          ) : null}
                        </div>
                        );
                      })}
                      </div>
                    </div> : null}
                    {submission.evidenceRefs.some((reference) => !isImageUrl(reference)) ? <div className="mt-2 flex flex-wrap gap-2">{submission.evidenceRefs.filter((reference) => !isImageUrl(reference)).map((reference, refIndex) => isWebUrl(reference) ? <a key={`${reference}-${refIndex}`} href={reference} target="_blank" rel="noopener noreferrer" className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11" })}>{t("extreview.evidence.open")} <ExternalLink className="size-3.5" aria-hidden="true" /></a> : <span key={`${reference}-${refIndex}`} className="rounded-lg border border-line bg-panel px-3 py-2 font-mono text-xs text-fg-2">{reference}</span>)}</div> : null}
                  </div>
                ) : null}
                {submission.protectedEvidenceCount > 0 ? (
                  <div className="mt-4 flex items-start gap-2 rounded-xl border border-line bg-panel p-3 text-xs leading-5 text-fg-2">
                    <ShieldCheck className="mt-0.5 size-4 shrink-0 text-good" aria-hidden="true" />
                    <p>{t("extreview.protected", { n: submission.protectedEvidenceCount })}</p>
                  </div>
                ) : null}
                <p className="mt-4 text-xs text-fg-3">{t("extreview.submission.digest")} <span className="break-all font-mono" title={submission.revisionRef.digest}>{submission.revisionRef.digest.slice(0, 24)}…</span></p>
              </div>
            </article>
          ))}
          {view.submissions.length === 0 ? <EmptyTeach icon={FileCheck2} title={t("extreview.empty.title")} desc={t("extreview.empty.desc")} /> : null}
          </section>

          <section className="rounded-3xl border border-line bg-card p-5 sm:p-6">
            <h2 className="text-base font-semibold">{t("extreview.responses.title")}</h2>
            {view.review.responses.length > 0 ? (
              <div className="mt-3">
                <div role="group" aria-label={bt("결정 유형 필터", "Decision filter")} className="mb-2.5 flex flex-wrap gap-1.5">
                  {([
                    { id: "all" as const, label: bt("전체 의견", "All responses") },
                    { id: "approve" as const, label: decisionLabel(t, "approve") },
                    { id: "comment" as const, label: decisionLabel(t, "comment") },
                    { id: "request-changes" as const, label: decisionLabel(t, "request-changes") },
                  ]).map((option) => (
                    <button key={option.id} type="button" aria-pressed={decisionFilter === option.id} onClick={() => selectDecisionFilter(option.id)} className={cn("min-h-11 rounded-full border px-3 text-xs font-semibold transition-colors", decisionFilter === option.id ? "border-accent bg-accent text-on-accent" : "border-line bg-panel text-fg-2 hover:text-fg")}>{option.label}</button>
                  ))}
                </div>
                <label className="flex min-h-11 items-center gap-2 rounded-lg border border-line bg-panel px-3 text-fg-3">
                  <Search className="size-4 shrink-0" aria-hidden="true" />
                  <span className="sr-only">{t("extreview.search.label")}</span>
                  <input className="w-full bg-transparent text-sm text-fg outline-none" value={responseQuery} onChange={(event) => setResponseQuery(event.target.value)} placeholder={t("extreview.search.placeholder")} />
                </label>
                {responseTags.length > 0 ? (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {responseTags.map((tag) => (
                      <button key={tag} type="button" onClick={() => setResponseQuery(`#${tag}`)} className={cn("min-h-11 rounded-full border px-3 text-xs font-bold transition-colors", responseQuery === `#${tag}` ? "border-accent/40 bg-accent-soft text-accent" : "border-line bg-panel text-fg-2")}>#{tag}</button>
                    ))}
                  </div>
                ) : null}
                <p className="mt-2 text-xs text-fg-3">{t("extreview.search.count", { n: visibleResponses.length })}</p>
              </div>
            ) : null}
            <div className="mt-3 space-y-2">
              {visibleResponses.map((response) => {
                const parsedPin = parsePinCoordinateFromNote(response.note);
                const bodyText = parsedPin ? parsedPin.cleanNote : response.note;
                return (
                <article key={response.id} className="rounded-xl border border-line bg-panel p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-xs font-semibold">{response.reviewerName}</p>
                      {parsedPin ? (
                        <span className="inline-flex items-center gap-1 rounded-full border border-accent/35 bg-accent-soft px-2 py-0.5 font-mono text-xs font-semibold text-accent tabular-nums">
                          <MapPin className="size-3" aria-hidden="true" />
                          X {parsedPin.xPercent}% · Y {parsedPin.yPercent}%
                        </span>
                      ) : null}
                    </div>
                    <span className={cn("rounded-full border px-2 py-0.5 text-xs font-bold", decisionTone(response.decision))}>{decisionLabel(t, response.decision)}</span>
                  </div>
                  {bodyText ? <p className="mt-2 whitespace-pre-wrap text-xs leading-5 text-fg-2">{bodyText}</p> : null}
                  <p className="mt-2 text-xs text-fg-3">{formatDate(response.createdAt)}</p>
                </article>
                );
              })}
              {view.review.responses.length === 0 ? <p className="rounded-xl border border-dashed border-line p-5 text-center text-xs text-fg-3">{t("extreview.responses.empty")}</p> : null}
              {view.review.responses.length > 0 && visibleResponses.length === 0 ? <p className="rounded-xl border border-dashed border-line p-5 text-center text-xs text-fg-3">{t("extreview.search.noResults")}</p> : null}
            </div>
          </section>
        </div>

        <aside className="lg:sticky lg:top-4 lg:self-start">
          {allowedDecisions.length === 0 ? (
            <div className="rounded-3xl border border-line bg-card p-5">
              <div className="flex items-center gap-2"><ShieldCheck className="size-5 text-accent" aria-hidden="true" /><h2 className="text-base font-semibold">{t("extreview.readonly.title")}</h2></div>
              <p className="mt-3 text-xs leading-6 text-fg-2">{t("extreview.readonly.desc")}</p>
            </div>
          ) : (
          <form onSubmit={(event) => void submit(event)} className="rounded-3xl border border-accent/30 bg-card p-5">
            <fieldset disabled={submitting || expired} className="contents">
            <div className="flex items-center gap-2"><MessageSquareText className="size-5 text-accent" aria-hidden="true" /><h2 className="text-base font-semibold">{t("extreview.form.title")}</h2></div>
            {expired ? <div role="alert" className="mt-3 rounded-lg border border-bad/35 bg-bad/10 p-3 text-xs text-fg">{t("extreview.form.expired")}</div> : null}
            <label className="mt-4 block text-xs font-semibold text-fg-2">{t("extreview.form.name")}<input className="mt-1.5 min-h-11 w-full rounded-lg border border-line bg-panel px-3 text-sm text-fg" value={reviewerName} onChange={(event) => setReviewerName(event.target.value)} autoComplete="name" /></label>
            {selectedPin ? (
              <div data-extreview-selected-pin="true" className="mt-3 flex items-center justify-between gap-2 rounded-xl border border-accent/35 bg-accent-soft px-3 py-2 text-xs font-semibold text-accent tabular-nums">
                <span className="inline-flex items-center gap-1.5" role="status" aria-live="polite">
                  <MapPin className="size-3.5 shrink-0" aria-hidden="true" />
                  {bt(`이미지 ${selectedPin.imageIndex + 1} 선택된 핀 좌표: X ${selectedPin.xPercent}% · Y ${selectedPin.yPercent}%`, `Image ${selectedPin.imageIndex + 1} pinned: X ${selectedPin.xPercent}% · Y ${selectedPin.yPercent}%`)}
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
            <label className="mt-4 block text-xs font-semibold text-fg-2">{t("extreview.form.note")}<textarea className="mt-1.5 min-h-32 w-full rounded-lg border border-line bg-panel px-3 py-2 text-sm text-fg" value={note} onChange={(event) => setNote(event.target.value)} onKeyDown={(event) => { if (event.nativeEvent.isComposing || event.keyCode === 229) return; if ((event.metaKey || event.ctrlKey) && event.key === "Enter") { event.preventDefault(); event.currentTarget.form?.requestSubmit(); } }} placeholder={decision === "approve" ? t("extreview.form.notePlaceholderApprove") : t("extreview.form.notePlaceholderOther")} /></label>
            {success ? <div role="status" className="mt-3 rounded-lg border border-good/35 bg-good/10 p-3 text-xs text-fg">{success}</div> : null}
            {error ? <div role="alert" className="mt-3 rounded-lg border border-bad/35 bg-bad/10 p-3 text-xs text-fg">{error}</div> : null}
            <button type="submit" className={cn(buttonClass({ className: "min-h-11" }), "mt-4 w-full")} disabled={submitting}>{submitting ? <LoaderCircle className="size-4 animate-spin" aria-hidden="true" /> : <FileCheck2 className="size-4" aria-hidden="true" />}{submitting ? t("extreview.form.submitting") : t("extreview.form.record", { decision: decisionLabel(t, decision) })}</button>
            <p className="mt-3 text-xs leading-5 text-fg-3">{t("extreview.form.auditNote")}</p>
            </fieldset>
          </form>
          )}
        </aside>
      </div>
    </div>
  );
}
