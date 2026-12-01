/**
 * StudioDeploySecretMapBoard.tsx — 운영자·크리에이터용 메타데이터 전용 키 지도 & 최소 환경변수 클라우드 배포 보드.
 *
 * - 원문 비밀값은 props·상태·DOM 어디에도 받지 않으며, 유입 시 런타임 가드가 즉시 fail-closed 차단한다.
 * - DESIGN.md 의미 토큰, WAI-ARIA 로빙 탭, forced-colors 포커스, 44px 터치 타깃, keep-all·tabular-nums를 준수한다.
 */

import {
  AlertTriangle,
  Check,
  Cloud,
  Copy,
  ExternalLink,
  EyeOff,
  KeyRound,
  Layers,
  Search,
  ShieldAlert,
  ShieldCheck,
  Terminal,
  X,
} from "lucide-react";
import { useId, useMemo, useRef, useState, type KeyboardEvent, type ReactElement } from "react";

import {
  DEFAULT_DEPLOY_SECRET_MAP_SNAPSHOT,
  computeDeploySecretMapSummary,
  filterDerivedConstants,
  filterSecretMapEntries,
  validateMetadataOnlySnapshot,
  type DeploySecretMapSnapshot,
  type SecretGitHubSyncStatus,
  type SecretLocalStatus,
  type SecretMapEntryMetadata,
  type SecretMapFilterTab,
  type SecretTierId,
} from "./deploy-secret-map-model";

export interface StudioDeploySecretMapBoardProps {
  readonly snapshot?: DeploySecretMapSnapshot;
  readonly initialTab?: SecretMapFilterTab;
  readonly onCopyCommand?: (command: string) => void;
}

interface FilterTabOption {
  readonly id: SecretMapFilterTab;
  readonly labelKo: string;
}

const FILTER_TABS: readonly FilterTabOption[] = Object.freeze([
  { id: "all", labelKo: "전체 키" },
  { id: "required-cloud-deploy", labelKo: "클라우드 배포 필수" },
  { id: "required-api-runtime", labelKo: "API 런타임 필수" },
  { id: "optional", labelKo: "선택 OAuth·AI/3D" },
  { id: "derived-no-env-needed", labelKo: "env 불필요 상수" },
]);

const FOCUS_RING_CLASS =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent forced-colors:outline-2 forced-colors:-outline-offset-2 forced-colors:outline-[Highlight]";

const TIER_LABELS: Readonly<Record<SecretTierId, string>> = Object.freeze({
  "required-cloud-deploy": "클라우드 필수",
  "required-api-runtime": "런타임 필수",
  "optional-oauth": "선택 연동",
  "optional-local-ai-3d": "선택 AI·3D",
});

function localStatusMeta(status: SecretLocalStatus): { readonly labelKo: string; readonly toneClass: string } {
  if (status === "present") {
    return { labelKo: "보관됨", toneClass: "border-good/40 bg-good/12 text-good" };
  }
  if (status === "placeholder") {
    return { labelKo: "예시값 주의", toneClass: "border-warn/40 bg-warn/12 text-warn" };
  }
  return { labelKo: "로컬 미설정", toneClass: "border-line bg-raised text-fg-2" };
}

function githubSyncMeta(status: SecretGitHubSyncStatus): { readonly labelKo: string; readonly toneClass: string } {
  if (status === "synced") return { labelKo: "GH 동기화됨", toneClass: "border-good/40 bg-good/12 text-good" };
  if (status === "missing") return { labelKo: "GH 미등록", toneClass: "border-warn/40 bg-warn/12 text-warn" };
  if (status === "unchecked") return { labelKo: "GH 미조회", toneClass: "border-cool/40 bg-cool/12 text-cool" };
  return { labelKo: "CI 미동기화", toneClass: "border-line bg-raised text-fg-3" };
}

export function StudioDeploySecretMapBoard({
  snapshot = DEFAULT_DEPLOY_SECRET_MAP_SNAPSHOT,
  initialTab = "all",
  onCopyCommand,
}: StudioDeploySecretMapBoardProps): ReactElement {
  const headingId = useId();
  const searchInputId = useId();
  const tabBaseId = useId();

  const [activeTab, setActiveTab] = useState<SecretMapFilterTab>(initialTab);
  const [query, setQuery] = useState("");
  const [maskedOnly, setMaskedOnly] = useState(false);
  const [copiedCommandId, setCopiedCommandId] = useState<string | null>(null);
  const [liveNotice, setLiveNotice] = useState("");
  const tabButtonRefs = useRef<Partial<Record<SecretMapFilterTab, HTMLButtonElement | null>>>({});

  const validation = useMemo(() => validateMetadataOnlySnapshot(snapshot), [snapshot]);

  const summary = useMemo(
    () => (validation.ok ? computeDeploySecretMapSummary(validation.snapshot) : null),
    [validation],
  );

  const visibleEntries = useMemo(
    () =>
      validation.ok
        ? filterSecretMapEntries(validation.snapshot.entries, { tab: activeTab, query, maskedOnly })
        : [],
    [activeTab, maskedOnly, query, validation],
  );

  const visibleDerived = useMemo(
    () => (validation.ok ? filterDerivedConstants(validation.snapshot.derivedConstants, query) : []),
    [query, validation],
  );

  const handleCopyCommand = (commandId: string, commandText: string, labelKo: string) => {
    if (onCopyCommand) {
      onCopyCommand(commandText);
    } else if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(commandText).catch(() => {});
    }
    setCopiedCommandId(commandId);
    setLiveNotice(`${labelKo} 명령을 복사했습니다(비밀값 원문 0바이트).`);
  };

  const handleTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, currentIndex: number) => {
    let nextIndex: number;
    if (event.key === "ArrowRight") nextIndex = (currentIndex + 1) % FILTER_TABS.length;
    else if (event.key === "ArrowLeft") nextIndex = (currentIndex - 1 + FILTER_TABS.length) % FILTER_TABS.length;
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = FILTER_TABS.length - 1;
    else return;

    event.preventDefault();
    const nextTab = FILTER_TABS[nextIndex];
    setActiveTab(nextTab.id);
    tabButtonRefs.current[nextTab.id]?.focus();
  };

  if (!validation.ok || !summary) {
    return (
      <section
        data-testid="deploy-secret-map-blocked"
        role="alert"
        aria-live="assertive"
        className="rounded-2xl border border-bad/40 bg-panel p-5 text-fg [word-break:keep-all]"
      >
        <div className="flex items-start gap-3">
          <ShieldAlert size={20} strokeWidth={1.75} className="mt-0.5 shrink-0 text-bad" aria-hidden="true" />
          <div className="space-y-1.5">
            <h2 className="text-base font-semibold text-fg">원문 시크릿 유입 차단됨</h2>
            <p className="text-sm text-fg-2">{validation.ok ? "" : validation.reasonKo}</p>
            <p className="text-xs text-fg-3">
              이 보드는 SHA-256 지문과 보관 위치 메타데이터만 표시합니다. 실제 토큰이나 DB 비밀번호는 절대 전달하지 마세요.
            </p>
          </div>
        </div>
      </section>
    );
  }

  const safeSnapshot = validation.snapshot;
  const activeTabId = `${tabBaseId}-tab-${activeTab}`;
  const activePanelId = `${tabBaseId}-panel-${activeTab}`;

  const renderEntryItem = (entry: SecretMapEntryMetadata) => {
    const localMeta = localStatusMeta(entry.localStatus);
    const ghMeta = githubSyncMeta(entry.githubSyncStatus);
    const copyKey = `entry-${entry.id}`;
    const isCopied = copiedCommandId === copyKey;
    const isGithubBlocked = entry.neverUploadTo.includes("github-actions");

    return (
      <li
        key={entry.id}
        data-testid={`secret-entry-${entry.id}`}
        className="rounded-xl border border-line bg-card p-4"
      >
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <code className="font-mono text-sm font-semibold text-fg">{entry.envName}</code>
              <span className="rounded-md bg-raised px-2 py-0.5 text-xs font-medium text-fg-2">
                {TIER_LABELS[entry.tier]}
              </span>
              <span className={`rounded-md border px-2 py-0.5 text-xs font-medium tabular-nums ${localMeta.toneClass}`}>
                {entry.fingerprint ? `${localMeta.labelKo} · ${entry.fingerprint}` : localMeta.labelKo}
              </span>
              <span className={`rounded-md border px-2 py-0.5 text-xs font-medium ${ghMeta.toneClass}`}>
                {ghMeta.labelKo}
              </span>
            </div>
            <p className="text-sm text-fg-2 [word-break:keep-all]">{entry.purposeKo}</p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {entry.maskedByPlatform ? (
              <span
                data-testid={`masked-badge-${entry.id}`}
                className="inline-flex items-center gap-1 rounded-md border border-warn/40 bg-warn/12 px-2 py-0.5 text-xs font-medium text-warn"
              >
                <EyeOff size={12} strokeWidth={1.75} aria-hidden="true" />
                플랫폼 마스킹 주의
              </span>
            ) : null}
            {isGithubBlocked ? (
              <span className="inline-flex items-center gap-1 rounded-md border border-bad/40 bg-bad/12 px-2 py-0.5 text-xs font-medium text-bad">
                <ShieldAlert size={12} strokeWidth={1.75} aria-hidden="true" />
                CI 업로드 금지
              </span>
            ) : null}
          </div>
        </div>

        <dl className="mt-3 grid grid-cols-1 gap-2 border-t border-line/60 pt-3 text-xs text-fg-2 sm:grid-cols-3">
          <div>
            <dt className="text-fg-3">원본 보관소</dt>
            <dd className="mt-0.5 font-mono text-fg">{entry.canonicalVault}</dd>
          </div>
          <div>
            <dt className="text-fg-3">동기화 대상</dt>
            <dd className="mt-0.5 font-mono text-fg">{entry.syncedDestinations.join(", ")}</dd>
          </div>
          <div>
            <dt className="text-fg-3">업로드 금지 · 짝 키</dt>
            <dd className="mt-0.5 font-mono text-fg">
              {entry.neverUploadTo.join(", ")}
              {entry.pairedWith ? ` · 짝: ${entry.pairedWith}` : ""}
            </dd>
          </div>
        </dl>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-line/60 pt-3">
          <code className="max-w-full overflow-x-auto rounded-lg bg-raised px-2.5 py-1.5 font-mono text-xs text-fg-2">
            {entry.oneLineSyncCommand}
          </code>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid={`copy-entry-cmd-${entry.id}`}
              onClick={() => handleCopyCommand(copyKey, entry.oneLineSyncCommand, `${entry.envName} 복구`)}
              className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-raised px-3 text-xs font-medium text-fg transition-colors duration-150 hover:border-line-strong motion-reduce:transition-none ${FOCUS_RING_CLASS}`}
            >
              {isCopied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
              <span>{isCopied ? "복사됨" : "1줄 명령 복사"}</span>
            </button>
            <a
              href={entry.reissueConsoleUrl}
              target="_blank"
              rel="noopener noreferrer"
              className={`inline-flex min-h-11 items-center gap-1 rounded-lg border border-line bg-panel px-3 text-xs font-medium text-fg-2 transition-colors duration-150 hover:border-line-strong hover:text-fg motion-reduce:transition-none ${FOCUS_RING_CLASS}`}
            >
              <span>재발급 콘솔</span>
              <ExternalLink size={13} aria-hidden="true" />
            </a>
          </div>
        </div>
      </li>
    );
  };

  return (
    <section
      data-testid="studio-deploy-secret-map-board"
      aria-labelledby={headingId}
      className="rounded-2xl border border-line bg-panel p-4 text-fg sm:p-6 [word-break:keep-all]"
    >
      {/* 상단 헤더 및 제로 평문 보장 배지 */}
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 id={headingId} className="flex items-center gap-2 text-lg font-semibold text-fg">
              <KeyRound size={18} strokeWidth={1.75} className="shrink-0 text-accent" aria-hidden="true" />
              최소 환경변수 키 지도 &amp; 클라우드 배포 보드
            </h2>
            <span
              data-testid="zero-plaintext-badge"
              className="inline-flex items-center gap-1 rounded-md border border-good/40 bg-good/12 px-2 py-0.5 text-xs font-medium text-good"
            >
              <ShieldCheck size={13} strokeWidth={1.75} aria-hidden="true" />
              원문 0바이트 · 메타데이터 전용
            </span>
          </div>
          <p className="text-sm text-fg-2">
            꼭 필요한 최소 시크릿만 보관 위치·지문·재발급 경로로 정리하고, 매니페스트 상수는 env 없이 자동 파생합니다.
          </p>
        </div>

        <button
          type="button"
          data-testid="copy-cloud-deploy-btn"
          onClick={() =>
            handleCopyCommand("cloud-deploy", safeSnapshot.cloudDeployCommand, "클라우드 1줄 배포")
          }
          className={`inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-accent px-4 text-xs font-semibold text-on-accent transition-colors duration-150 motion-reduce:transition-none ${FOCUS_RING_CLASS}`}
        >
          {copiedCommandId === "cloud-deploy" ? (
            <Check size={15} strokeWidth={2} aria-hidden="true" />
          ) : (
            <Cloud size={15} strokeWidth={1.75} aria-hidden="true" />
          )}
          <span>{copiedCommandId === "cloud-deploy" ? "클라우드 배포 명령 복사됨" : "1줄 클라우드 배포 명령 복사"}</span>
        </button>
      </header>

      {/* 핵심 3대 요약 지표 */}
      <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-line bg-card p-4">
          <p className="text-xs font-medium text-fg-3">클라우드 최소 배포 준비율</p>
          <p data-testid="readiness-percent" className="mt-1 text-2xl font-semibold text-fg tabular-nums">
            {summary.cloudDeployReadinessPercent}%
          </p>
          <p className="mt-1 text-xs text-fg-2 tabular-nums">
            필수 키 {summary.requiredCloudReadyCount}/{summary.requiredCloudTotalCount}종 · 모드:{" "}
            {safeSnapshot.mode === "cloud-zero-env" ? "제로-ENV 클라우드" : "로컬 저장소 연동"}
          </p>
        </div>

        <div className="rounded-xl border border-line bg-card p-4">
          <p className="text-xs font-medium text-fg-3">자동 파생으로 제거한 env</p>
          <p data-testid="derived-eliminated-count" className="mt-1 text-2xl font-semibold text-good tabular-nums">
            {summary.derivedEliminatedEnvCount}개 감축
          </p>
          <p className="mt-1 text-xs text-fg-2">
            도메인·R2·GHCR·리전은 매니페스트와 wrangler.jsonc에서 자동 파생
          </p>
        </div>

        <div className="rounded-xl border border-line bg-card p-4">
          <p className="text-xs font-medium text-fg-3">마스킹 주의 &amp; 드리프트 경보</p>
          <p className="mt-1 text-2xl font-semibold text-fg tabular-nums">
            {summary.maskedVaultOnlyCount}종 / {summary.driftAlerts.length}건
          </p>
          <p className="mt-1 text-xs text-fg-2">
            플랫폼 재조회 불가 키는 로컬 .env.infrastructure.local 사본 필수
          </p>
        </div>
      </div>

      {/* 1줄 권장 실행 가이드 */}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-card px-4 py-3">
        <div className="flex min-w-0 items-center gap-2 text-xs text-fg-2">
          <Terminal size={15} strokeWidth={1.75} className="shrink-0 text-accent" aria-hidden="true" />
          <span className="shrink-0 font-medium text-fg">권장 다음 명령:</span>
          <code data-testid="recommended-next-command" className="truncate font-mono text-fg-2">
            {summary.recommendedNextCommand}
          </code>
        </div>
        <button
          type="button"
          data-testid="copy-recommended-cmd-btn"
          onClick={() => handleCopyCommand("recommended", summary.recommendedNextCommand, "권장 다음")}
          className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-raised px-3 text-xs font-medium text-fg transition-colors duration-150 hover:border-line-strong motion-reduce:transition-none ${FOCUS_RING_CLASS}`}
        >
          {copiedCommandId === "recommended" ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
          <span>{copiedCommandId === "recommended" ? "복사됨" : "명령 복사"}</span>
        </button>
      </div>

      {/* 드리프트·만료 경보 배너 */}
      {summary.driftAlerts.length > 0 ? (
        <div
          data-testid="drift-alerts-banner"
          role="region"
          aria-label="드리프트 및 만료 경보"
          className="mt-3 space-y-2 rounded-xl border border-warn/40 bg-warn/12 p-3.5"
        >
          <div className="flex items-center gap-2 text-xs font-semibold text-warn">
            <AlertTriangle size={15} strokeWidth={1.75} aria-hidden="true" />
            <span className="tabular-nums">점검이 필요한 경보 {summary.driftAlerts.length}건</span>
          </div>
          <ul className="space-y-1.5 text-xs text-fg">
            {summary.driftAlerts.map((alert) => (
              <li key={alert.id} className="flex flex-wrap items-center justify-between gap-2">
                <span>{alert.messageKo}</span>
                <code className="rounded bg-card px-2 py-0.5 font-mono text-fg-2">{alert.recommendedCommand}</code>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {/* 검색창 · 마스킹 필터 · WAI-ARIA 로빙 탭 */}
      <div className="mt-4 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-60 flex-1">
            <label htmlFor={searchInputId} className="sr-only">
              키 이름, 용도 또는 보관 위치로 검색
            </label>
            <Search
              size={15}
              strokeWidth={1.75}
              className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-fg-3"
              aria-hidden="true"
            />
            <input
              id={searchInputId}
              data-testid="secret-map-search"
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="키 이름·용도·보관 위치로 1초 검색 (예: ONPOD, R2, 마스킹, 카카오)"
              className={`min-h-11 w-full rounded-xl border border-line bg-card pr-11 pl-10 text-sm text-fg placeholder:text-fg-3 ${FOCUS_RING_CLASS}`}
            />
            {query ? (
              <button
                type="button"
                aria-label="검색어 지우기"
                onClick={() => setQuery("")}
                className={`absolute top-1/2 right-1 inline-flex min-h-11 min-w-11 -translate-y-1/2 items-center justify-center rounded-lg text-fg-3 hover:text-fg ${FOCUS_RING_CLASS}`}
              >
                <X size={15} aria-hidden="true" />
              </button>
            ) : null}
          </div>

          <button
            type="button"
            data-testid="toggle-masked-only-btn"
            aria-pressed={maskedOnly}
            onClick={() => setMaskedOnly((prev) => !prev)}
            className={`inline-flex min-h-11 items-center gap-1.5 rounded-xl border px-3.5 text-xs font-medium transition-colors duration-150 motion-reduce:transition-none ${FOCUS_RING_CLASS} ${
              maskedOnly
                ? "border-warn/50 bg-warn/12 text-warn"
                : "border-line bg-card text-fg-2 hover:border-line-strong hover:text-fg"
            }`}
          >
            <EyeOff size={14} strokeWidth={1.75} aria-hidden="true" />
            <span>마스킹 주의만 보기</span>
          </button>
        </div>

        <div
          role="tablist"
          aria-label="환경변수 분류 탭"
          className="flex flex-wrap gap-1.5 rounded-xl bg-raised p-1.5"
        >
          {FILTER_TABS.map((tab, index) => {
            const selected = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                ref={(node) => {
                  tabButtonRefs.current[tab.id] = node;
                }}
                type="button"
                role="tab"
                id={`${tabBaseId}-tab-${tab.id}`}
                aria-selected={selected}
                aria-controls={`${tabBaseId}-panel-${tab.id}`}
                tabIndex={selected ? 0 : -1}
                data-testid={`secret-tab-${tab.id}`}
                onClick={() => setActiveTab(tab.id)}
                onKeyDown={(event) => handleTabKeyDown(event, index)}
                className={`inline-flex min-h-11 items-center rounded-lg px-3.5 text-xs font-medium transition-colors duration-150 motion-reduce:transition-none ${FOCUS_RING_CLASS} ${
                  selected
                    ? "bg-card text-fg ring-1 ring-inset ring-accent"
                    : "text-fg-2 hover:bg-card/60 hover:text-fg"
                }`}
              >
                {tab.labelKo}
              </button>
            );
          })}
        </div>
      </div>

      {/* 탭 패널 본문 */}
      <div
        role="tabpanel"
        id={activePanelId}
        aria-labelledby={activeTabId}
        className="mt-4"
      >
        {activeTab === "derived-no-env-needed" ? (
          visibleDerived.length > 0 ? (
            <ul data-testid="derived-constants-list" className="space-y-2.5">
              {visibleDerived.map((item) => (
                <li
                  key={item.id}
                  data-testid={`derived-item-${item.id}`}
                  className="rounded-xl border border-line bg-card p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <Layers size={15} strokeWidth={1.75} className="text-good" aria-hidden="true" />
                      <code className="font-mono text-sm font-semibold text-fg">{item.envName}</code>
                      <span className="rounded-md border border-good/40 bg-good/12 px-2 py-0.5 text-xs font-medium text-good">
                        env 불필요
                      </span>
                    </div>
                    <code className="rounded-md bg-raised px-2 py-0.5 font-mono text-xs text-fg">
                      {item.derivedValue}
                    </code>
                  </div>
                  <p className="mt-1.5 text-sm text-fg-2">{item.reasonKo}</p>
                  <p className="mt-1 font-mono text-xs text-fg-3">파생 출처: {item.derivedFrom}</p>
                </li>
              ))}
            </ul>
          ) : (
            <p className="rounded-xl border border-line bg-card p-6 text-center text-sm text-fg-2">
              조건에 맞는 자동 파생 상수가 없습니다. 검색어를 비워 전체 목록을 확인하세요.
            </p>
          )
        ) : visibleEntries.length > 0 ? (
          <ul data-testid="secret-entries-list" className="space-y-2.5">
            {visibleEntries.map(renderEntryItem)}
          </ul>
        ) : (
          <div className="rounded-xl border border-line bg-card p-6 text-center">
            <p className="text-sm text-fg-2">조건에 맞는 키 항목이 없습니다.</p>
            <button
              type="button"
              onClick={() => {
                setQuery("");
                setMaskedOnly(false);
                setActiveTab("all");
              }}
              className={`mt-3 inline-flex min-h-11 items-center rounded-lg border border-line bg-raised px-4 text-xs font-medium text-fg ${FOCUS_RING_CLASS}`}
            >
              필터 초기화
            </button>
          </div>
        )}
      </div>

      <p role="status" aria-live="polite" className="sr-only">
        {liveNotice}
      </p>
    </section>
  );
}
