import {
  Activity,
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock3,
  CloudOff,
  Download,
  Link2,
  RefreshCw,
  Search,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";

import "./service-status-page.css";

import { DocumentToneSurface } from "./document-tone-surface";
import { SitePageHeader } from "./public/site-page-header";
import { sitePageHeaderArtFor } from "./public/site-page-header-art";
import {
  buildServiceStatusCsv,
  downloadServiceStatusCsv,
  parseServiceStatusFilterParam,
  parseServiceStatusQueryParam,
  type ServiceCapabilityFilterState,
} from "./service-status-csv";

import {
  requestServiceCapabilityRefresh,
  type ServiceCapabilitiesReport,
  useServiceCapabilityState,
} from "@/platform/service-capability-state";
import { Container } from "@/shared/components/section";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { cn } from "@/shared/lib/utils";
import Link from "@/shared/navigation/router-link";
import { useDocumentTitle } from "@/shared/seo/use-document-title";
import { useI18n } from "@/shared/lib/i18n";
import {
  getActiveI18nLocale,
  translateBilingualValueForActiveLocale,
  useBilingualI18nRevision,
} from "@/shared/lib/i18n-bilingual-copy";

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("ServiceStatusPage", ko, en);

type CapabilityKey = keyof ServiceCapabilitiesReport["capabilities"];
type CapabilityState = ServiceCapabilitiesReport["capabilities"][CapabilityKey];

const CAPABILITY_COPY: Record<
  CapabilityKey,
  { readonly ko: { readonly label: string; readonly description: string }; readonly en: { readonly label: string; readonly description: string } }
> = {
  publicCatalog: {
    ko: { label: "작품 탐색·공개 콘텐츠", description: "정적 카탈로그와 공개 안내 페이지" },
    en: { label: "Discovery & public content", description: "Static catalog and public guide pages" },
  },
  authSession: {
    ko: { label: "로그인 세션", description: "현재 로그인 확인과 계정 상태" },
    en: { label: "Login session", description: "Current sign-in check and account status" },
  },
  communityRead: {
    ko: { label: "커뮤니티 조회", description: "게시글, 댓글, 카페 목록 읽기" },
    en: { label: "Community reading", description: "Reading posts, comments and cafe lists" },
  },
  communityWrite: {
    ko: { label: "커뮤니티 작성", description: "게시글, 댓글, 카페 작성과 운영" },
    en: { label: "Community writing", description: "Writing and managing posts, comments and cafes" },
  },
  marketplaceRead: {
    ko: { label: "마켓 리소스", description: "공유 리소스, 라이선스, 소유 상태 조회" },
    en: { label: "Market resources", description: "Viewing shared resources, licenses and ownership state" },
  },
  studioLocalEditing: {
    ko: { label: "Studio 로컬 편집", description: "드로잉, 레이어, 로컬 자동 저장·파일 내보내기" },
    en: { label: "Studio local editing", description: "Drawing, layers, local autosave and file export" },
  },
  studioProjectRead: {
    ko: { label: "서버 프로젝트 불러오기", description: "서버에 저장된 프로젝트와 버전 조회" },
    en: { label: "Load server projects", description: "Viewing projects and versions saved on the server" },
  },
  studioCloudSave: {
    ko: { label: "클라우드 저장", description: "초안, 버전, 소재의 서버 반영" },
    en: { label: "Cloud save", description: "Syncing drafts, versions and assets to the server" },
  },
  realtimeCollaboration: {
    ko: { label: "실시간 협업", description: "공동 편집, 댓글, 통화 연결" },
    en: { label: "Realtime collaboration", description: "Co-editing, comments and call connections" },
  },
  publishing: {
    ko: { label: "게시·배포", description: "작품 공개와 예약 게시" },
    en: { label: "Publishing", description: "Publishing works and scheduled releases" },
  },
  serverAi: {
    ko: { label: "서버 AI", description: "서버 기반 생성·분석 작업" },
    en: { label: "Server AI", description: "Server-based generation and analysis jobs" },
  },
};

const CORE_LANES: readonly {
  readonly id: string;
  readonly ko: string;
  readonly en: string;
  readonly noteKo: string;
  readonly noteEn: string;
  readonly keys: readonly CapabilityKey[];
}[] = [
  {
    id: "local-studio",
    ko: "로컬 스튜디오 편집",
    en: "Local Studio Editing",
    noteKo: "오프라인·브라우저 내 직접 동작",
    noteEn: "Runs directly in browser",
    keys: ["studioLocalEditing"],
  },
  {
    id: "discover-market",
    ko: "탐색 · 마켓 · 열람",
    en: "Discovery & Market",
    noteKo: "카탈로그 · 커뮤니티 조회 · 소재 탐색",
    noteEn: "Catalog, community read & market",
    keys: ["publicCatalog", "marketplaceRead", "communityRead"],
  },
  {
    id: "account-cloud",
    ko: "계정 · 클라우드 동기화",
    en: "Account & Cloud Sync",
    noteKo: "로그인 세션 · 서버 프로젝트 · 클라우드 저장",
    noteEn: "Session, server projects & cloud save",
    keys: ["authSession", "studioProjectRead", "studioCloudSave"],
  },
  {
    id: "collab-publish",
    ko: "실시간 협업 · 게시",
    en: "Collaboration & Publish",
    noteKo: "공동 편집 · 커뮤니티 작성 · 작품 배포",
    noteEn: "Co-editing, community write & publish",
    keys: ["realtimeCollaboration", "communityWrite", "publishing"],
  },
  {
    id: "server-ai",
    ko: "서버 AI 보조",
    en: "Server AI Assist",
    noteKo: "생성 · 분석 보조 작업",
    noteEn: "Generation & analysis jobs",
    keys: ["serverAi"],
  },
] as const;

const STATE_COPY = {
  available: {
    ko: "정상",
    en: "Operational",
    className: "border-good/35 bg-good/10 text-fg",
    icon: CheckCircle2,
  },
  degraded: {
    ko: "일부 제한",
    en: "Partially limited",
    className: "border-warn/40 bg-warn/10 text-fg",
    icon: AlertTriangle,
  },
  unavailable: {
    ko: "일시 중지",
    en: "Paused",
    className: "border-bad/35 bg-bad/10 text-fg",
    icon: CloudOff,
  },
} as const;

function aggregateLaneState(
  capabilities: ServiceCapabilitiesReport["capabilities"],
  keys: readonly CapabilityKey[],
): CapabilityState {
  const states = keys.map((key) => capabilities[key]);
  if (states.every((item) => item === "available")) return "available";
  if (states.every((item) => item === "unavailable")) return "unavailable";
  return "degraded";
}

function formatCheckedAt(value: string | undefined): string {
  if (!value) return bi("아직 확인하지 못했습니다.", "Not checked yet.");
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp)) return value;
  const locale = getActiveI18nLocale().startsWith("en") ? "en-US" : "ko-KR";
  return new Intl.DateTimeFormat(locale, {
    dateStyle: "medium",
    timeStyle: "medium",
  }).format(timestamp);
}
export function ServiceStatusPage() {
  useBilingualI18nRevision();
  const lang = useI18n((state) => state.lang);
  const locale: "ko" | "en" = lang === "en" ? "en" : "ko";
  useDocumentTitle(bi("서비스 상태", "Service status"));
  const [searchParams, setSearchParams] = useSearchParams();
  const [stateFilter, setStateFilter] = useState<ServiceCapabilityFilterState>(
    () => parseServiceStatusFilterParam(searchParams.get("state")),
  );
  const [query, setQuery] = useState(() => parseServiceStatusQueryParam(searchParams.get("q")));
  const [copiedLink, setCopiedLink] = useState(false);

  const state = useServiceCapabilityState();
  const refreshButton = useRef<HTMLButtonElement>(null);
  const retryButton = useRef<HTMLButtonElement>(null);
  const requestedFrom = useRef<"header" | "retry" | null>(null);
  useEffect(() => {
    if (!requestedFrom.current || state.checking) return;
    const origin = requestedFrom.current;
    requestedFrom.current = null;
    if (document.activeElement === document.body) {
      (origin === "retry" && state.lastError ? retryButton : refreshButton).current?.focus();
    }
  }, [state.checking, state.lastError]);

  const syncUrlParams = (nextState: ServiceCapabilityFilterState, nextQuery: string) => {
    const next = new URLSearchParams(searchParams);
    if (nextState === "all") next.delete("state");
    else next.set("state", nextState);
    if (nextQuery.trim()) next.set("q", nextQuery.trim());
    else next.delete("q");
    setSearchParams(next, { replace: true });
  };

  const handleStateFilter = (nextState: ServiceCapabilityFilterState) => {
    setStateFilter(nextState);
    syncUrlParams(nextState, query);
  };

  const handleQueryChange = (nextValue: string) => {
    const cleaned = nextValue.slice(0, 80);
    setQuery(cleaned);
    syncUrlParams(stateFilter, cleaned);
  };

  const report = state.report;
  const unknown = state.status === "unknown";
  const degraded = state.status === "degraded";
  const entries = report
    ? Object.entries(report.capabilities) as Array<[
        CapabilityKey,
        ServiceCapabilitiesReport["capabilities"][CapabilityKey],
      ]>
    : [];

  const normalizedQuery = query.trim().toLowerCase();
  const visibleEntries = entries.filter(([key, capState]) => {
    if (stateFilter !== "all" && capState !== stateFilter) return false;
    if (!normalizedQuery) return true;
    const c = CAPABILITY_COPY[key];
    return `${key} ${c.ko.label} ${c.ko.description} ${c.en.label} ${c.en.description}`
      .toLowerCase()
      .includes(normalizedQuery);
  });

  const handleCopyStatusLink = async () => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams();
    if (stateFilter !== "all") params.set("state", stateFilter);
    if (query.trim()) params.set("q", query.trim());
    const qs = params.toString();
    const shareUrl = `${window.location.origin}${window.location.pathname}${qs ? `?${qs}` : ""}`;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareUrl);
        setCopiedLink(true);
      }
    } catch {
      setCopiedLink(false);
    }
  };

  const handleExportStatusCsv = () => {
    const rows = visibleEntries.map(([key, capState]) => {
      const c = locale === "en" ? CAPABILITY_COPY[key].en : CAPABILITY_COPY[key].ko;
      const st = locale === "en" ? STATE_COPY[capState].en : STATE_COPY[capState].ko;
      return { key, label: c.label, state: st, description: c.description };
    });
    downloadServiceStatusCsv(
      `toonstudio-service-status-${locale}.csv`,
      buildServiceStatusCsv(rows, report?.checkedAt, locale),
    );
  };

  return (
    <div data-own-control-size="true">
      <DocumentToneSurface kind="explanation">
        <Container size="wide" className="service-status-page py-8 sm:py-12">
          <SitePageHeader
            icon={Activity}
            eyebrow={bi("서비스 운영 상태", "SERVICE STATUS")}
            title={
              unknown
                ? state.checking
                  ? bi("서비스 상태를 확인하고 있습니다.", "Checking the service status.")
                  : bi("서비스 상태를 아직 확인하지 못했습니다.", "The service status has not been checked yet.")
                : degraded
                  ? bi("일부 온라인 기능이 제한되어 있습니다.", "Some online features are limited.")
                  : bi("현재 주요 기능이 정상입니다.", "Key features are currently operational.")
            }
            description={
              unknown
                ? bi("상태를 확인하는 동안 현재 입력과 Studio 로컬 작업은 그대로 유지됩니다.", "Your current input and Studio local work are preserved while the status is being checked.")
                : degraded
                  ? bi("탐색과 Studio 로컬 편집은 계속 사용할 수 있습니다. 제한된 온라인 기능은 복구 전까지 읽기 또는 쓰기가 중지될 수 있습니다.", "Discovery and Studio local editing remain available. Limited online features may stop reading or writing until recovery.")
                  : bi("이 페이지는 사용자가 실제로 이용하는 기능별 상태를 표시합니다. 배포 인프라의 내부 상세 정보는 공개하지 않습니다.", "This page shows the status of the features you actually use. Internal deployment infrastructure details are not published.")
            }
            art={sitePageHeaderArtFor("/status")}
            asideClassName="hidden sm:block"
            actions={
              <>
                <button
                  ref={refreshButton}
                  type="button"
                  onClick={() => {
                    requestedFrom.current = "header";
                    requestServiceCapabilityRefresh();
                  }}
                  disabled={state.checking}
                  className={buttonClass({ size: "md", className: "min-h-12 gap-2" })}
                >
                  <RefreshCw className={cn("size-4", state.checking && "animate-spin motion-reduce:animate-none")} aria-hidden="true" />
                  {state.checking ? bi("상태 확인 중", "Checking…") : bi("지금 다시 확인", "Check again")}
                </button>
                <Link href="/feedback" className={buttonClass({ variant: "ghost", size: "md", className: "min-h-12" })}>
                  {bi("문제 제보하기", "Report a problem")}
                </Link>
              </>
            }
          >
            <div className="service-status-page__metadata">
              <span
                role="status"
                className={cn(
                  "inline-flex min-h-8 items-center gap-1.5 rounded-full border px-3 text-xs font-bold",
                  unknown
                    ? "border-line bg-panel text-fg-2"
                    : degraded
                      ? "border-warn/40 bg-warn/10 text-fg"
                      : "border-good/35 bg-good/10 text-fg",
                )}
              >
                {unknown
                  ? <CloudOff className="size-4" aria-hidden="true" />
                  : degraded
                    ? <AlertTriangle className="size-4" aria-hidden="true" />
                    : <CheckCircle2 className="size-4" aria-hidden="true" />}
                {unknown ? bi("확인 전", "Unchecked") : degraded ? bi("일부 제한", "Partially limited") : bi("정상", "Operational")}
              </span>
              <dl className="service-status-page__reference text-xs">
                <div>
                  <dt className="flex items-center gap-1.5 text-fg-3">
                    <Clock3 className="size-3.5" aria-hidden="true" />
                    {bi("최근 성공한 확인", "Last successful check")}
                  </dt>
                  <dd className="mt-1 text-fg-2">
                    {report?.checkedAt ? (
                      <time dateTime={report.checkedAt}>{formatCheckedAt(report.checkedAt)}</time>
                    ) : formatCheckedAt(undefined)}
                  </dd>
                </div>
                {report?.incidentId ? (
                  <div>
                    <dt className="text-fg-3">{bi("장애 ID", "Incident ID")}</dt>
                    <dd className="mt-1 font-mono text-fg-2">{report.incidentId}</dd>
                  </div>
                ) : null}
              </dl>
            </div>
          </SitePageHeader>

          {state.lastError ? (
            <section
              className="service-status-page__error mt-6 rounded-2xl border border-warn/40 bg-warn/10 p-4 sm:p-5"
              aria-labelledby="status-check-error-title"
            >
              <div role="alert">
                <h2 id="status-check-error-title" className="text-base font-bold text-fg">
                  {bi("마지막 상태 확인에 실패했습니다.", "The last status check failed.")}
                </h2>
                <p className="mt-2 text-sm leading-6 text-fg-2">{state.lastError.message}</p>
                {state.lastError.requestId ? (
                  <p className="mt-2 font-mono text-xs leading-5 text-fg-2">
                    {bi("요청 ID", "Request ID")} {state.lastError.requestId}
                  </p>
                ) : null}
              </div>
              <p className="mt-3 text-sm leading-6 text-fg-2">
                {report
                  ? bi("아래 기능별 상태는 마지막으로 확인된 결과입니다. 최신 상태를 확인하려면 다시 시도해 주십시오.", "The feature states below are the last confirmed results. Try again to check the latest status.")
                  : bi("현재 입력과 로컬 작업은 그대로 있습니다. 연결을 확인한 뒤 다시 시도해 주십시오.", "Check your connection and try again. Your current input and local work are preserved.")}
              </p>
              <div className="mt-4 flex flex-wrap gap-2">
                <button
                  ref={retryButton}
                  type="button"
                  onClick={() => {
                    requestedFrom.current = "retry";
                    requestServiceCapabilityRefresh();
                  }}
                  disabled={state.checking}
                  className={buttonClass({ variant: "outline", size: "md", className: "min-h-12 gap-2" })}
                >
                  <RefreshCw className={cn("size-4", state.checking && "animate-spin motion-reduce:animate-none")} aria-hidden="true" />
                  {state.checking ? bi("상태 확인 중", "Checking…") : bi("상태 확인 다시 시도", "Retry status check")}
                </button>
                <Link href="/help" className={buttonClass({ variant: "ghost", size: "md", className: "min-h-12" })}>
                  {bi("도움말 보기", "Open help")}
                </Link>
              </div>
            </section>
          ) : null}

          {report ? (
            <section
              data-testid="service-status-lane-summary"
              aria-label={bi("5대 핵심 운영 레인 요약", "5 core operational lanes")}
              className="mt-8 rounded-2xl border border-line bg-panel/60 p-4 sm:p-5"
            >
              <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="text-sm font-bold text-fg [word-break:keep-all]">
                  {bi("5대 핵심 영역별 요약", "Summary across 5 core lanes")}
                </h2>
                <p className="text-xs text-fg-3 [word-break:keep-all]">
                  {bi(
                    "온라인 서버가 제한되어도 로컬 스튜디오 편집과 파일 내보내기는 독립 동작합니다.",
                    "Local Studio editing and file export run independently even when online services are limited.",
                  )}
                </p>
              </div>
              <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
                {CORE_LANES.map((lane) => {
                  const laneState = aggregateLaneState(report.capabilities, lane.keys);
                  const statusCopy = STATE_COPY[laneState];
                  const StatusIcon = statusCopy.icon;
                  return (
                    <div
                      key={lane.id}
                      data-testid={`service-lane-${lane.id}`}
                      data-lane-state={laneState}
                      className="flex flex-col justify-between gap-2 rounded-xl border border-line bg-card p-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <strong className="text-xs font-bold leading-5 text-fg [word-break:keep-all]">
                          {bi(lane.ko, lane.en)}
                        </strong>
                        <span
                          className={cn(
                            "inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-bold",
                            statusCopy.className,
                          )}
                        >
                          <StatusIcon className="size-3 shrink-0" aria-hidden="true" />
                          {bi(statusCopy.ko, statusCopy.en)}
                        </span>
                      </div>
                      <p className="text-xs leading-4 text-fg-3 [word-break:keep-all]">
                        {bi(lane.noteKo, lane.noteEn)}
                      </p>
                    </div>
                  );
                })}
              </div>
            </section>
          ) : null}

          <section
            aria-label={bi("로컬 편집과 온라인 기능 분리 구조", "Local browser editing vs online capabilities")}
            className="mt-8 rounded-2xl border border-line bg-panel/55 p-4 sm:p-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-fg [word-break:keep-all]">
                {bi("내 브라우저 로컬 편집 vs 온라인 기능 분리 안내", "Local browser editing vs. online features")}
              </h2>
              <span className="text-xs font-medium text-fg-3 [word-break:keep-all]">
                {bi("서버가 잠시 멈춰도 그림·저장·내보내기는 계속됩니다", "Drawing, local save, and export continue even during server limits")}
              </span>
            </div>
            <svg
              viewBox="0 0 640 120"
              className="mt-3 w-full max-w-3xl text-fg"
              aria-hidden="true"
            >
              <rect x="4" y="10" width="276" height="100" rx="14" fill="var(--color-card)" stroke="var(--color-good)" strokeWidth="2" />
              <text x="22" y="40" fill="var(--color-good)" fontSize="13" fontWeight="700">
                {bi("내 브라우저 로컬 편집 (상시 동작)", "Local Browser Editing (Always On)")}
              </text>
              <text x="22" y="64" fill="var(--color-fg-2)" fontSize="12">
                {bi("캔버스 드로잉 · 기기 저장소 · PNG/PSD 내보내기", "Canvas drawing · Device storage · Export")}
              </text>
              <text x="22" y="88" fill="var(--color-fg-3)" fontSize="11">
                {bi("인터넷 연결이나 서버 장애의 영향을 받지 않음", "Independent of server outages")}
              </text>
              <path d="M294 60h52M336 52l10 8-10 8" fill="none" stroke="var(--color-line-strong)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" strokeDasharray="4 4" />
              <text x="320" y="42" textAnchor="middle" fill="var(--color-fg-3)" fontSize="11" fontWeight="600">
                {bi("선택 연결", "Optional sync")}
              </text>
              <rect x="360" y="10" width="276" height="100" rx="14" fill="var(--color-card)" stroke="var(--color-line-strong)" strokeWidth="1.5" />
              <text x="378" y="40" fill="var(--color-accent)" fontSize="13" fontWeight="700">
                {bi("온라인 기능 (아래 상태 확인 대상)", "Online Features (Monitored Below)")}
              </text>
              <text x="378" y="64" fill="var(--color-fg-2)" fontSize="12">
                {bi("클라우드 동기화 · 공동 작업 · 마켓 · 작품 발행", "Cloud sync · Live collab · Market · Publishing")}
              </text>
              <text x="378" y="88" fill="var(--color-fg-3)" fontSize="11">
                {bi("점검 중일 때만 일시 제한되며 로컬 작업은 안전", "Paused safely during maintenance only")}
              </text>
            </svg>
          </section>

          <section className="mt-8" aria-labelledby="capability-status-title">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <p className="eyebrow text-accent">{bi("기능별 운영 상태", "CAPABILITY STATUS")}</p>
                <h2 id="capability-status-title" className="mt-2 text-2xl font-bold text-fg">
                  {bi("기능별 상태", "Status by feature")}
                </h2>
              </div>
              <p className="max-w-sm text-sm leading-6 text-fg-3">{bi("빈 데이터와 장애를 구분해 표시합니다.", "Empty data and outages are shown differently.")}</p>
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-line bg-card/70 px-3.5 py-2.5">
              <div className="flex flex-wrap items-center gap-1.5">
                {([
                  ["all", bi("전체", "All")],
                  ["available", bi("정상", "Operational")],
                  ["degraded", bi("일부 제한", "Limited")],
                  ["unavailable", bi("일시 중지", "Paused")],
                ] as const).map(([val, label]) => (
                  <button
                    key={val}
                    type="button"
                    aria-pressed={stateFilter === val}
                    onClick={() => handleStateFilter(val)}
                    className={cn(
                      "min-h-11 rounded-xl border px-3 text-xs font-bold transition-colors",
                      stateFilter === val
                        ? "border-accent bg-accent-soft text-accent"
                        : "border-line bg-panel text-fg-2 hover:text-fg",
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <label className="relative flex items-center">
                  <Search size={14} className="pointer-events-none absolute left-3 text-fg-3" aria-hidden="true" />
                  <input
                    type="search"
                    data-testid="service-status-search"
                    value={query}
                    onChange={(event) => handleQueryChange(event.target.value)}
                    placeholder={bi("기능 검색", "Filter features")}
                    aria-label={bi("기능별 상태 검색", "Filter feature status")}
                    className="min-h-11 rounded-xl border border-line bg-panel pl-8 pr-3 text-xs text-fg outline-none focus:border-accent"
                  />
                </label>
                <button
                  type="button"
                  data-testid="service-status-copy-link"
                  onClick={() => void handleCopyStatusLink()}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-panel px-3 text-xs font-bold text-fg-2 hover:border-accent hover:text-fg"
                >
                  {copiedLink ? <Check size={14} className="text-good" aria-hidden="true" /> : <Link2 size={14} aria-hidden="true" />}
                  {copiedLink ? bi("주소 복사됨", "Link copied") : bi("상태 주소 복사", "Copy link")}
                </button>
                <button
                  type="button"
                  data-testid="service-status-export-csv"
                  onClick={handleExportStatusCsv}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-panel px-3 text-xs font-bold text-fg-2 hover:border-accent hover:text-fg"
                >
                  <Download size={14} aria-hidden="true" />
                  {bi("상태 CSV", "Export CSV")}
                </button>
              </div>
            </div>

            {entries.length > 0 ? (
              <>
                {state.checking ? (
                  <p role="status" className="mt-4 text-sm leading-6 text-fg-2">
                    {bi("새 상태를 확인하고 있습니다. 마지막 확인 결과는 그대로 표시됩니다.", "Checking for updates. The last confirmed results remain visible.")}
                  </p>
                ) : null}
                <ul aria-busy={state.checking} className="service-status-page__capabilities mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                  {visibleEntries.map(([key, capabilityState]) => {
                    const copy = bi(CAPABILITY_COPY[key].ko, CAPABILITY_COPY[key].en);
                    const statusCopy = STATE_COPY[capabilityState];
                    const StatusIcon = statusCopy.icon;
                    return (
                      <li key={key} className="rounded-2xl border border-line bg-card/70 p-4">
                        <div className="service-status-page__capability-heading">
                          <h3 className="text-base font-bold leading-6 text-fg">{copy.label}</h3>
                          <span className={cn(
                            "inline-flex min-h-8 items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-bold",
                            statusCopy.className,
                          )}>
                            <StatusIcon className="size-3.5 shrink-0" aria-hidden="true" />
                            {bi(statusCopy.ko, statusCopy.en)}
                          </span>
                        </div>
                        <p className="mt-3 text-sm leading-6 text-fg-2">{copy.description}</p>
                      </li>
                    );
                  })}
                </ul>
              </>
            ) : state.checking ? (
              <div role="status" className="mt-5 rounded-2xl border border-dashed border-line bg-panel/50 p-8 text-center">
                <RefreshCw className="mx-auto size-6 animate-spin motion-reduce:animate-none text-fg-3" aria-hidden="true" />
                <p className="mt-3 text-sm font-bold text-fg">
                  {bi("기능 상태를 확인하고 있습니다.", "Checking feature status.")}
                </p>
                <p className="mt-1 text-xs leading-5 text-fg-3">
                  {bi("현재 입력과 로컬 작업은 그대로 있습니다. 확인이 끝날 때까지 잠시만 기다려 주십시오.", "Please wait while we check. Your current input and local work are preserved.")}
                </p>
              </div>
            ) : (
              <div className="mt-5 rounded-2xl border border-dashed border-line bg-panel/50 p-8 text-center">
                <CloudOff className="mx-auto size-6 text-fg-3" aria-hidden="true" />
                <p className="mt-3 text-sm font-bold text-fg">
                  {bi("기능 상태를 아직 확인하지 못했습니다.", "Feature status has not been checked yet.")}
                </p>
                <p className="mt-1 text-xs leading-5 text-fg-3">
                  {bi("현재 입력과 로컬 작업은 그대로 있습니다. 인터넷 연결을 확인한 뒤 다시 시도해 주십시오.", "Check your connection and try again. Your current input and local work are preserved.")}
                </p>
              </div>
            )}
          </section>
        </Container>
      </DocumentToneSurface>
    </div>
  );
}
