/**
 * StudioDeploySecretMapBoard.tsx — 운영자·크리에이터용 메타데이터 전용 키 지도 & 최소 환경변수 클라우드 배포 보드.
 *
 * - 원문 비밀값은 props·상태·DOM·오류 메시지 어디에도 받지 않으며, 위반 시 정적 사유 코드로 fail-closed 차단한다.
 * - DESIGN.md 의미 토큰, WAI-ARIA 로빙 탭(전 패널 마운트 + tabIndex=0), forced-colors focus-visible/선택 표식,
 *   44px 터치 타깃, keep-all·tabular-nums, 비동기 복사 확인/실패 안내를 준수한다.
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
import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactElement,
} from "react";

import {
  DEFAULT_DEPLOY_SECRET_MAP_SNAPSHOT,
  GUARD_REASON_MESSAGES_KO,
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
  readonly onCopyCommand?: (command: string) => void | Promise<void>;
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

const VALID_TAB_IDS: ReadonlySet<SecretMapFilterTab> = new Set(FILTER_TABS.map((t) => t.id));

const FOCUS_RING_CLASS =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent forced-colors:focus-visible:outline-2 forced-colors:focus-visible:outline-offset-2 forced-colors:focus-visible:outline-[Highlight]";

const TIER_LABELS: Readonly<Record<SecretTierId, string>> = Object.freeze({
  "required-cloud-deploy": "클라우드 필수",
  "required-api-runtime": "런타임 필수",
  "optional-oauth": "선택 연동",
  "optional-local-ai-3d": "선택 AI·3D",
});

function resolveValidTab(tab: SecretMapFilterTab | undefined): SecretMapFilterTab {
  return tab && VALID_TAB_IDS.has(tab) ? tab : "all";
}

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

  const [activeTab, setActiveTab] = useState<SecretMapFilterTab>(() => resolveValidTab(initialTab));
  const [query, setQuery] = useState("");
  const [maskedOnly, setMaskedOnly] = useState(false);
  const [copyFeedback, setCopyFeedback] = useState<{
    readonly id: string;
    readonly state: "copied" | "failed";
  } | null>(null);
  const [liveNotice, setLiveNotice] = useState("");
  const noticeCounterRef = useRef(0);
  const copyResetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const tabButtonRefs = useRef<Partial<Record<SecretMapFilterTab, HTMLButtonElement | null>>>({});

  useEffect(() => {
    return () => {
      if (copyResetTimerRef.current !== null) clearTimeout(copyResetTimerRef.current);
    };
  }, []);

  const validation = useMemo(() => validateMetadataOnlySnapshot(snapshot), [snapshot]);

  const summary = useMemo(
    () => (validation.ok ? computeDeploySecretMapSummary(validation.snapshot) : null),
    [validation],
  );

  const visibleDerived = useMemo(
    () => (validation.ok ? filterDerivedConstants(validation.snapshot.derivedConstants, query) : []),
    [query, validation],
  );

  const visibleEntriesForActiveTab = useMemo(
    () =>
      validation.ok
        ? filterSecretMapEntries(validation.snapshot.entries, { tab: activeTab, query, maskedOnly })
        : [],
    [activeTab, maskedOnly, query, validation],
  );

  const activeResultCount =
    activeTab === "derived-no-env-needed" ? visibleDerived.length : visibleEntriesForActiveTab.length;

  const scheduleCopyReset = () => {
    if (copyResetTimerRef.current !== null) clearTimeout(copyResetTimerRef.current);
    copyResetTimerRef.current = setTimeout(() => {
      setCopyFeedback(null);
      copyResetTimerRef.current = null;
    }, 2000);
  };

  const handleCopyCommand = async (commandId: string, commandText: string, labelKo: string) => {
    noticeCounterRef.current += 1;
    const seq = noticeCounterRef.current;
    try {
      if (onCopyCommand) {
        await onCopyCommand(commandText);
      } else if (typeof navigator !== "undefined" && typeof navigator.clipboard?.writeText === "function") {
        await navigator.clipboard.writeText(commandText);
      } else {
        throw new Error("clipboard-unavailable");
      }
      setCopyFeedback({ id: commandId, state: "copied" });
      setLiveNotice(`${labelKo} 명령을 복사했습니다(비밀값 원문 0바이트 · #${seq}).`);
      scheduleCopyReset();
    } catch {
      setCopyFeedback({ id: commandId, state: "failed" });
      setLiveNotice(`${labelKo} 자동 복사에 실패했습니다. 명령 텍스트를 직접 선택해 복사하세요(#${seq}).`);
      scheduleCopyReset();
    }
  };

  const handleClearSearch = () => {
    setQuery("");
    searchInputRef.current?.focus();
  };

  const handleResetFilters = () => {
    setQuery("");
    setMaskedOnly(false);
    setActiveTab("all");
    searchInputRef.current?.focus();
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
    const blockedCode = validation.ok ? "INVALID_SNAPSHOT_SHAPE" : validation.reasonCode;
    const blockedIndex = !validation.ok && typeof validation.entryIndex === "number" ? validation.entryIndex + 1 : null;
    const blockedSafeEnv = !validation.ok ? validation.safeEnvName : undefined;

    return (
      <section
        data-testid="deploy-secret-map-blocked"
        role="alert"
        className="rounded-2xl border border-bad/40 bg-panel p-5 text-fg [word-break:keep-all]"
      >
        <div className="flex items-start gap-3">
          <ShieldAlert size={20} strokeWidth={1.75} className="mt-0.5 shrink-0 text-bad" aria-hidden="true" />
          <div className="space-y-1.5">
            <h2 className="text-base font-semibold text-fg">메타데이터 보안 가드 차단됨</h2>
            <p data-testid="blocked-reason-text" className="text-sm text-fg-2">
              {GUARD_REASON_MESSAGES_KO[blockedCode]}
            </p>
            <p className="font-mono text-xs text-fg-3 tabular-nums">
              사유 코드: {blockedCode}
              {blockedIndex !== null ? ` · 항목 #${blockedIndex}` : ""}
              {blockedSafeEnv ? ` · ${blockedSafeEnv}` : ""}
            </p>
            <p className="text-xs text-fg-3">
              이 보드는 단방향 지문과 보관 위치 메타데이터만 표시합니다. 실제 토큰이나 DB 비밀번호는 절대 전달하지 마세요.
            </p>
          </div>
        </div>
      </section>
    );
  }

  const safeSnapshot = validation.snapshot;

  const renderEntryItem = (entry: SecretMapEntryMetadata) => {
    const localMeta = localStatusMeta(entry.localStatus);
    const ghMeta = githubSyncMeta(entry.githubSyncStatus);
    const copyKey = `entry-${entry.id}`;
    const isCopied = copyFeedback?.id === copyKey && copyFeedback.state === "copied";
    const isFailed = copyFeedback?.id === copyKey && copyFeedback.state === "failed";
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
          <code className="max-w-full select-all overflow-x-auto rounded-lg bg-raised px-2.5 py-1.5 font-mono text-xs text-fg-2">
            {entry.oneLineSyncCommand}
          </code>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid={`copy-entry-cmd-${entry.id}`}
              aria-label={`${entry.envName} 1줄 복구 명령 복사`}
              onClick={() => void handleCopyCommand(copyKey, entry.oneLineSyncCommand, `${entry.envName} 복구`)}
              className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-raised px-3 text-xs font-medium text-fg transition-colors duration-150 hover:border-line-strong motion-reduce:transition-none ${FOCUS_RING_CLASS}`}
            >
              {isCopied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
              <span>{isCopied ? "복사됨" : isFailed ? "직접 선택 필요" : "1줄 명령 복사"}</span>
            </button>
            <a
              href={entry.reissueConsoleUrl}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`${entry.envName} 재발급 콘솔 열기 (새 창)`}
              className={`inline-flex min-h-11 items-center gap-1 rounded-lg border border-line bg-panel px-3 text-xs font-medium text-fg-2 transition-colors duration-150 hover:border-line-strong hover:text-fg motion-reduce:transition-none ${FOCUS_RING_CLASS}`}
            >
              <span>재발급 콘솔 (새 창)</span>
              <ExternalLink size={13} aria-hidden="true" />
            </a>
          </div>
        </div>
      </li>
    );
  };

  const cloudCopyCopied = copyFeedback?.id === "cloud-deploy" && copyFeedback.state === "copied";
  const cloudCopyFailed = copyFeedback?.id === "cloud-deploy" && copyFeedback.state === "failed";
  const recCopyCopied = copyFeedback?.id === "recommended" && copyFeedback.state === "copied";
  const recCopyFailed = copyFeedback?.id === "recommended" && copyFeedback.state === "failed";

  return (
    <section
      data-testid="studio-deploy-secret-map-board"
      aria-labelledby={headingId}
      className="rounded-2xl border border-line bg-panel p-4 text-fg sm:p-6 [word-break:keep-all]"
    >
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
          aria-label="클라우드 1줄 배포 명령 복사"
          onClick={() =>
            void handleCopyCommand("cloud-deploy", safeSnapshot.cloudDeployCommand, "클라우드 1줄 배포")
          }
          className={`inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-accent px-4 text-xs font-semibold text-on-accent transition-colors duration-150 motion-reduce:transition-none ${FOCUS_RING_CLASS}`}
        >
          {cloudCopyCopied ? (
            <Check size={15} strokeWidth={2} aria-hidden="true" />
          ) : (
            <Cloud size={15} strokeWidth={1.75} aria-hidden="true" />
          )}
          <span>
            {cloudCopyCopied
              ? "클라우드 배포 명령 복사됨"
              : cloudCopyFailed
                ? "자동 복사 실패 · 명령 직접 선택"
                : "1줄 클라우드 배포 명령 복사"}
          </span>
        </button>
      </header>

      {/* 핵심 3대 요약 지표 */}
      <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-line bg-card p-4">
          <p className="text-xs font-medium text-fg-3">클라우드 최소 배포 준비율</p>
          <p data-testid="readiness-percent" className="mt-1 text-2xl font-semibold text-fg tabular-nums">
            {summary.cloudDeployReadinessPercent === null ? "미조회" : `${summary.cloudDeployReadinessPercent}%`}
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
          <code data-testid="recommended-next-command" className="truncate select-all font-mono text-fg-2">
            {summary.recommendedNextCommand}
          </code>
        </div>
        <button
          type="button"
          data-testid="copy-recommended-cmd-btn"
          aria-label="권장 다음 명령 복사"
          onClick={() => void handleCopyCommand("recommended", summary.recommendedNextCommand, "권장 다음")}
          className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-raised px-3 text-xs font-medium text-fg transition-colors duration-150 hover:border-line-strong motion-reduce:transition-none ${FOCUS_RING_CLASS}`}
        >
          {recCopyCopied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
          <span>{recCopyCopied ? "복사됨" : recCopyFailed ? "직접 선택 필요" : "명령 복사"}</span>
        </button>
      </div>

      {/* 드리프트·만료 경보 배너 (오류/주의 구분) */}
      {summary.driftAlerts.length > 0 ? (
        <div
          data-testid="drift-alerts-banner"
          role="region"
          aria-label="드리프트 및 만료 경보"
          className="mt-3 space-y-2 rounded-xl border border-line bg-card p-3.5"
        >
          <div className="flex items-center gap-2 text-xs font-semibold text-fg">
            <AlertTriangle size={15} strokeWidth={1.75} className="text-warn" aria-hidden="true" />
            <span className="tabular-nums">점검이 필요한 경보 {summary.driftAlerts.length}건</span>
          </div>
          <ul className="space-y-2 text-xs">
            {summary.driftAlerts.map((alert) => {
              const isError = alert.severity === "error";
              return (
                <li
                  key={alert.id}
                  data-testid={`drift-alert-${alert.id}`}
                  className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 ${
                    isError ? "border-bad/45 bg-bad/12 text-fg" : "border-warn/45 bg-warn/12 text-fg"
                  }`}
                >
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className={`font-semibold ${isError ? "text-bad" : "text-warn"}`}>
                      {isError ? "[오류]" : "[주의]"}
                    </span>
                    <span>{alert.messageKo}</span>
                  </div>
                  <code className="select-all rounded bg-panel px-2 py-0.5 font-mono text-fg-2">
                    {alert.recommendedCommand}
                  </code>
                </li>
              );
            })}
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
              ref={searchInputRef}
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
                data-testid="clear-search-btn"
                aria-label="검색어 지우기"
                onClick={handleClearSearch}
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
                ? "border-2 border-warn bg-warn/12 text-warn forced-colors:border-[Highlight]"
                : "border-line bg-card text-fg-2 hover:border-line-strong hover:text-fg"
            }`}
          >
            {maskedOnly ? (
              <Check size={14} strokeWidth={2} aria-hidden="true" />
            ) : (
              <EyeOff size={14} strokeWidth={1.75} aria-hidden="true" />
            )}
            <span>{maskedOnly ? "마스킹 주의만 보기 · 켜짐" : "마스킹 주의만 보기"}</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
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
                  className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-3.5 text-xs font-medium transition-colors duration-150 motion-reduce:transition-none ${FOCUS_RING_CLASS} ${
                    selected
                      ? "border-accent bg-card font-semibold text-fg forced-colors:border-2 forced-colors:border-[Highlight]"
                      : "border-transparent text-fg-2 hover:bg-card/60 hover:text-fg"
                  }`}
                >
                  {selected ? <Check size={13} strokeWidth={2} aria-hidden="true" /> : null}
                  <span>{tab.labelKo}</span>
                </button>
              );
            })}
          </div>

          <p
            data-testid="result-count-status"
            role="status"
            aria-live="polite"
            className="text-xs font-medium text-fg-2 tabular-nums"
          >
            표시 중: {activeResultCount}개 항목
          </p>
        </div>
      </div>

      {/* WAI-ARIA 전 탭 패널 마운트(aria-controls 정합성 + tabIndex=0) */}
      <div className="mt-4">
        {FILTER_TABS.map((tab) => {
          const isCurrent = tab.id === activeTab;
          const panelId = `${tabBaseId}-panel-${tab.id}`;
          const tabId = `${tabBaseId}-tab-${tab.id}`;

          return (
            <div
              key={tab.id}
              role="tabpanel"
              id={panelId}
              aria-labelledby={tabId}
              tabIndex={0}
              hidden={!isCurrent}
              className={`rounded-xl ${FOCUS_RING_CLASS}`}
            >
              {!isCurrent ? null : tab.id === "derived-no-env-needed" ? (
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
                          <code className="select-all rounded-md bg-raised px-2 py-0.5 font-mono text-xs text-fg">
                            {item.derivedValue}
                          </code>
                        </div>
                        <p className="mt-1.5 text-sm text-fg-2">{item.reasonKo}</p>
                        <p className="mt-1 font-mono text-xs text-fg-3">파생 출처: {item.derivedFrom}</p>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <div className="rounded-xl border border-line bg-card p-6 text-center">
                    <p className="text-sm text-fg-2">
                      조건에 맞는 자동 파생 상수가 없습니다. 검색어를 비워 전체 목록을 확인하세요.
                    </p>
                    <button
                      type="button"
                      data-testid="reset-filters-btn"
                      onClick={handleResetFilters}
                      className={`mt-3 inline-flex min-h-11 items-center rounded-lg border border-line bg-raised px-4 text-xs font-medium text-fg ${FOCUS_RING_CLASS}`}
                    >
                      필터 초기화
                    </button>
                  </div>
                )
              ) : visibleEntriesForActiveTab.length > 0 ? (
                <ul data-testid="secret-entries-list" className="space-y-2.5">
                  {visibleEntriesForActiveTab.map(renderEntryItem)}
                </ul>
              ) : (
                <div className="rounded-xl border border-line bg-card p-6 text-center">
                  <p className="text-sm text-fg-2">조건에 맞는 키 항목이 없습니다.</p>
                  <button
                    type="button"
                    data-testid="reset-filters-btn"
                    onClick={handleResetFilters}
                    className={`mt-3 inline-flex min-h-11 items-center rounded-lg border border-line bg-raised px-4 text-xs font-medium text-fg ${FOCUS_RING_CLASS}`}
                  >
                    필터 초기화
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>

      <p data-testid="copy-live-notice" role="status" aria-live="polite" className="sr-only">
        {liveNotice}
      </p>
    </section>
  );
}
