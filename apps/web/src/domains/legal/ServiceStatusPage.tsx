import {
  AlertTriangle,
  CheckCircle2,
  Clock3,
  CloudOff,
  Download,
  Link2,
  MessageSquarePlus,
  RefreshCw,
  Search,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";

import "./service-status-page.css";

import { DocumentToneSurface } from "./document-tone-surface";
import { useFoldOpen } from "./use-fold-open";
import "./legal-scene.css";
import {
  buildServiceStatusCsv,
  downloadServiceStatusCsv,
  parseServiceStatusFilterParam,
  parseServiceStatusQueryParam,
  type ServiceCapabilityFilterState,
} from "./service-status-csv";
import { copyPageAddress } from "./copy-page-address";

import {
  requestServiceCapabilityRefresh,
  type ServiceCapabilitiesReport,
  useServiceCapabilityState,
} from "@/platform/service-capability-state";
import { resolveAtelierHorizonHeroLocale } from "@/shared/audio/atelier-horizon-media-packs";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import type { MoreItem } from "@/shared/components/scene/MoreMenu";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import { SurfaceTelemetryAudioHud } from "@/shared/components/SurfaceTelemetryAudioHud";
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

const LANE_TONE = { available: "good", degraded: "warn", unavailable: "bad" } as const;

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
  const { chips: statusHeroChips, ...statusHeroCopy } = resolveAtelierHorizonHeroLocale("service-status", lang);
  useDocumentTitle(bi("서비스 상태", "Service status"));
  const [searchParams, setSearchParams] = useSearchParams();
  const [stateFilter, setStateFilter] = useState<ServiceCapabilityFilterState>(
    () => parseServiceStatusFilterParam(searchParams.get("state")),
  );
  const [query, setQuery] = useState(() => parseServiceStatusQueryParam(searchParams.get("q")));

  const state = useServiceCapabilityState();
  const headWrap = useRef<HTMLDivElement>(null);
  const retryButton = useRef<HTMLButtonElement>(null);
  const requestedFrom = useRef<"header" | "retry" | null>(null);
  useEffect(() => {
    if (!requestedFrom.current || state.checking) return;
    const origin = requestedFrom.current;
    requestedFrom.current = null;
    if (document.activeElement === document.body) {
      (origin === "retry" && state.lastError ? retryButton.current : headWrap.current?.querySelector<HTMLElement>(".scene-action"))?.focus();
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
  /** 서버가 정상이라고 답해도 아래 다섯 줄 가운데 막힌 것이 있으면 정상이라고 말하지 않는다. */
  const degraded = state.status === "degraded"
    || (report !== null && CORE_LANES.some((lane) => aggregateLaneState(report.capabilities, lane.keys) !== "available"));
  /** 방금 확인이 실패했으면 이전 결과가 좋았더라도 지금 상태를 말하지 않는다. */
  const outdated = report !== null && state.lastError !== null;
  const entries = report
    ? Object.entries(report.capabilities) as Array<[
        CapabilityKey,
        ServiceCapabilitiesReport["capabilities"][CapabilityKey],
      ]>
    : [];

  const featureFold = useFoldOpen(stateFilter !== "all" || Boolean(query.trim()));
  const normalizedQuery = query.trim().toLowerCase();
  const visibleEntries = entries.filter(([key, capState]) => {
    if (stateFilter !== "all" && capState !== stateFilter) return false;
    if (!normalizedQuery) return true;
    const c = CAPABILITY_COPY[key];
    return `${key} ${c.ko.label} ${c.ko.description} ${c.en.label} ${c.en.description}`
      .toLowerCase()
      .includes(normalizedQuery);
  });
  const availableCount = visibleEntries.filter(([, capState]) => capState === "available").length;
  const degradedCount = visibleEntries.filter(([, capState]) => capState === "degraded").length;
  const unavailableCount = visibleEntries.filter(([, capState]) => capState === "unavailable").length;

  const handleCopyStatusLink = async () => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams();
    if (stateFilter !== "all") params.set("state", stateFilter);
    if (query.trim()) params.set("q", query.trim());
    const qs = params.toString();
    const shareUrl = `${window.location.origin}${window.location.pathname}${qs ? `?${qs}` : ""}`;
    await copyPageAddress(shareUrl);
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

  const overallTone = unknown || outdated ? "neutral" : degraded ? "warn" : "good";
  const statusSentence = unknown
    ? state.checking
      ? bi("서비스 상태를 확인하고 있습니다.", "Checking the service status.")
      : bi("서비스 상태를 아직 확인하지 못했습니다.", "The service status has not been checked yet.")
    : outdated
      ? bi("지금 상태는 확인하지 못했습니다.", "The current status could not be checked.")
    : degraded
      ? bi("일부 온라인 기능이 제한되어 있습니다.", "Some online features are limited.")
      : bi("현재 주요 기능이 정상입니다.", "Key features are currently operational.");
  const more: MoreItem[] = [
    { id: "report", label: bi("문제 제보하기", "Report a problem"), to: "/feedback", icon: MessageSquarePlus },
    { id: "copy", label: bi("상태 주소 복사", "Copy link"), icon: Link2, onSelect: () => void handleCopyStatusLink() },
    { id: "csv", label: bi("상태 CSV", "Export CSV"), icon: Download, onSelect: handleExportStatusCsv },
  ];

  return (
    <div data-own-control-size="true">
      <DocumentToneSurface kind="explanation">
        <div className="legal-scene service-status-page">
          <div ref={headWrap}>
            <SceneHead
              scene="signallamps"
              size="strip"
              title={bi("서비스 상태", "Service status")}
              action={{
                label: state.checking ? bi("확인 중", "Checking") : bi("다시 확인", "Recheck"),
                icon: RefreshCw,
                disabled: state.checking,
                onSelect: () => {
                  requestedFrom.current = "header";
                  requestServiceCapabilityRefresh();
                },
              }}
              more={more}
              moreLabel={bi("더보기", "More")}
            />
          </div>

          <div role="status" className="service-status-bar" data-tone={overallTone}>
            {unknown || outdated
              ? <CloudOff className="size-5" aria-hidden="true" />
              : degraded
                ? <AlertTriangle className="size-5" aria-hidden="true" />
                : <CheckCircle2 className="size-5" aria-hidden="true" />}
            <strong>{statusSentence}</strong>
            {unknown ? <span className="service-status-bar__badge">{bi("확인 전", "Unchecked")}</span> : null}
            {!unknown && outdated ? <span className="service-status-bar__badge">{bi("이전 결과", "Last result")}</span> : null}
          </div>
          <PageExtra>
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
          </PageExtra>

          <AtelierPageVisualHero
            {...statusHeroCopy}
            testId="service-status-hero"
            actions={
              <div className="flex flex-wrap gap-1.5 [word-break:keep-all]">
                {statusHeroChips.slice(0, 3).map((chip) => (
                  <span
                    key={`${chip.label}-${chip.value}`}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-panel px-2.5 py-1 text-xs font-medium text-fg tabular-nums"
                  >
                    <span className="text-fg-2">{chip.label}</span>
                    <strong className="font-semibold text-fg">{chip.value}</strong>
                  </span>
                ))}
              </div>
            }
          />

          {state.lastError ? (
            <section
              className="service-status-page__error rounded-lg border border-warn/40 bg-warn/10 p-4"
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
            <>
              <div
                data-testid="service-status-lane-summary"
                role="group"
                aria-label={bi("5대 핵심 운영 레인 요약", "5 core operational lanes")}
                className="service-status-lanes"
              >
                {CORE_LANES.map((lane) => {
                  const laneState = aggregateLaneState(report.capabilities, lane.keys);
                  const statusCopy = STATE_COPY[laneState];
                  return (
                    <div
                      key={lane.id}
                      data-testid={`service-lane-${lane.id}`}
                      data-lane-state={laneState}
                      title={bi(lane.noteKo, lane.noteEn)}
                      className="service-status-lane"
                    >
                      <span className="legal-dots__dot" data-tone={LANE_TONE[laneState]} aria-hidden="true" />
                      <strong>{bi(lane.ko, lane.en)}</strong>
                      <span className={laneState === "available" ? "sr-only" : "service-status-lane__state"}>{bi(statusCopy.ko, statusCopy.en)}</span>
                    </div>
                  );
                })}
              </div>
              <SurfaceTelemetryAudioHud
                testId="service-status-telemetry-hud"
                audioButtonTestId="service-status-audio-btn"
                locale={locale}
                className="mt-3"
                title={bi("기능 가동률 분포", "Capability availability split")}
                summaryBadge={bi(`${visibleEntries.length}개 항목`, `${visibleEntries.length} capabilities`)}
                segments={[
                  { id: "available", label: bi("정상 기능", "Operational items"), value: availableCount, tone: "good" },
                  { id: "degraded", label: bi("제한 기능", "Limited items"), value: degradedCount, tone: "warn" },
                  { id: "unavailable", label: bi("중지 기능", "Paused items"), value: unavailableCount, tone: "muted" },
                ]}
              />
            </>
          ) : null}

          <section aria-labelledby="capability-status-title" className="service-status-features">
            <details className="legal-fold" {...featureFold}>
            <summary>
              <h2 id="capability-status-title" className="text-base font-bold">{bi("기능별 상태", "Status by feature")}</h2>
              <span className="legal-fold__count">{visibleEntries.length}</span>
            </summary>
            <div className="legal-doc-fold__body grid gap-3">
            <div className="service-status-filters" role="group" aria-label={bi("상태 거르기", "Filter by state")}>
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
                  className="service-status-filters__chip"
                >
                  {label}
                </button>
              ))}
            </div>
                <label className="legal-scene__search">
                  <Search size={18} aria-hidden="true" />
                  <input
                    type="search"
                    data-testid="service-status-search"
                    value={query}
                    onChange={(event) => handleQueryChange(event.target.value)}
                    placeholder={bi("기능 검색", "Filter features")}
                    aria-label={bi("기능별 상태 검색", "Filter feature status")}
                  />
                </label>

            {entries.length > 0 ? (
              <>
                {state.checking ? (
                  <p role="status" className="text-sm leading-6 text-fg-2">
                    {bi("새 상태를 확인하고 있습니다. 마지막 확인 결과는 그대로 표시됩니다.", "Checking for updates. The last confirmed results remain visible.")}
                  </p>
                ) : null}
                <ul aria-busy={state.checking} className="legal-dots service-status-page__capabilities">
                  {visibleEntries.map(([key, capabilityState]) => {
                    const copy = bi(CAPABILITY_COPY[key].ko, CAPABILITY_COPY[key].en);
                    const statusCopy = STATE_COPY[capabilityState];
                    return (
                      <li key={key} title={copy.description}>
                        <span className="legal-dots__dot" data-tone={LANE_TONE[capabilityState]} aria-hidden="true" />
                        <h3 className="min-w-0 flex-1 text-base font-bold leading-6 text-fg">{copy.label}</h3>
                        <span className="text-sm font-semibold text-fg-2">{bi(statusCopy.ko, statusCopy.en)}</span>
                      </li>
                    );
                  })}
                </ul>
              </>
            ) : state.checking ? (
              <div role="status" className="rounded-lg border border-dashed border-line bg-panel p-6 text-center">
                <RefreshCw className="mx-auto size-6 animate-spin motion-reduce:animate-none text-fg-3" aria-hidden="true" />
                <p className="mt-3 text-sm font-bold text-fg">
                  {bi("기능 상태를 확인하고 있습니다.", "Checking feature status.")}
                </p>
              </div>
            ) : (
              <div className="rounded-lg border border-dashed border-line bg-panel p-6 text-center">
                <CloudOff className="mx-auto size-6 text-fg-3" aria-hidden="true" />
                <p className="mt-3 text-sm font-bold text-fg">
                  {bi("기능 상태를 아직 확인하지 못했습니다.", "Feature status has not been checked yet.")}
                </p>
              </div>
            )}
            </div>
            </details>
          </section>

          <details className="legal-fold">
            <summary>{bi("로컬 편집은 계속돼요", "Local editing continues")}</summary>
            <div className="legal-doc-fold__body">
              <svg viewBox="0 0 640 120" className="w-full max-w-3xl text-fg" role="img" aria-label={bi("로컬 편집과 온라인 기능 분리 구조", "Local browser editing vs online capabilities")}>
                <rect x="4" y="10" width="276" height="100" rx="8" fill="var(--color-card)" stroke="var(--color-good)" strokeWidth="2" />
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
                <rect x="360" y="10" width="276" height="100" rx="8" fill="var(--color-card)" stroke="var(--color-line-strong)" strokeWidth="1.5" />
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
            </div>
          </details>
        </div>
      </DocumentToneSurface>
    </div>
  );
}
