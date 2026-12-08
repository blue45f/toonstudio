import {
  CheckCircle2,
  Cpu,
  FolderSync,
  Laptop,
  ShieldAlert,
  Smartphone,
  Square,
} from "lucide-react";
import { useEffect, useRef, useState, type ReactElement } from "react";

import {
  FIELD_DEVICE_TIER_ORDER,
  FIELD_DEVICE_TIER_POLICIES,
  probeFieldDeviceGuard,
  startLocalPsdFolderWatch,
  type FieldDeviceGuardGlobalsLike,
  type FieldDeviceGuardReport,
  type FieldDeviceTierId,
  type LocalPsdFolderWatcherHandle,
  type LocalPsdWatchChangeEvent,
} from "./studio-field-device-guard";

export interface StudioFieldDeviceGuardCardProps {
  /** 테스트에서 브라우저 전역 기능을 주입하기 위한 선택 prop */
  readonly probeGlobals?: FieldDeviceGuardGlobalsLike;
  readonly onGuardResolved?: (report: FieldDeviceGuardReport) => void;
  readonly onObservedPsdSave?: (event: LocalPsdWatchChangeEvent) => void;
}

function tierToneClass(tierId: FieldDeviceTierId, isActive: boolean): string {
  if (!isActive) return "border-line bg-panel/70 text-fg-2";
  if (tierId === "high-performance-pc") return "border-good/50 bg-good/10 text-fg";
  if (tierId === "standard-desktop-tablet") return "border-accent/50 bg-accent/10 text-fg";
  return "border-warn/55 bg-warn/10 text-fg";
}

function TierIcon({ tierId }: { readonly tierId: FieldDeviceTierId }): ReactElement {
  if (tierId === "high-performance-pc") {
    return <Cpu className="size-4 shrink-0 text-good" strokeWidth={1.6} aria-hidden="true" />;
  }
  if (tierId === "standard-desktop-tablet") {
    return <Laptop className="size-4 shrink-0 text-accent" strokeWidth={1.6} aria-hidden="true" />;
  }
  return <Smartphone className="size-4 shrink-0 text-warn" strokeWidth={1.6} aria-hidden="true" />;
}

export function StudioFieldDeviceGuardCard({
  probeGlobals,
  onGuardResolved,
  onObservedPsdSave,
}: StudioFieldDeviceGuardCardProps): ReactElement {
  const [guardReport, setGuardReport] = useState<FieldDeviceGuardReport | null>(null);
  const [qualityFirstOverride, setQualityFirstOverride] = useState<boolean>(false);
  const [watchHandle, setWatchHandle] = useState<LocalPsdFolderWatcherHandle | null>(null);
  const [watchEvents, setWatchEvents] = useState<readonly LocalPsdWatchChangeEvent[]>([]);
  const [watchStatusKo, setWatchStatusKo] = useState<string | null>(null);
  const watchHandleRef = useRef<LocalPsdFolderWatcherHandle | null>(null);

  useEffect(() => {
    let active = true;
    void probeFieldDeviceGuard(probeGlobals).then((report) => {
      if (!active) return;
      setGuardReport(report);
      onGuardResolved?.(report);
    });
    return () => {
      active = false;
    };
  }, [probeGlobals, onGuardResolved]);

  useEffect(() => {
    return () => {
      watchHandleRef.current?.stop();
      watchHandleRef.current = null;
    };
  }, []);

  const handleStartWatch = async () => {
    watchHandleRef.current?.stop();
    watchHandleRef.current = null;
    setWatchHandle(null);

    const result = await startLocalPsdFolderWatch({
      globals: probeGlobals,
      onPsdChanged: (event) => {
        setWatchEvents((prev) => [event, ...prev].slice(0, 6));
        setWatchStatusKo(
          `${event.fileName} 저장을 감지해 규격을 자동 재검증했어요${event.detectedCutId ? ` (${event.detectedCutId})` : ""}.`,
        );
        onObservedPsdSave?.(event);
      },
      onError: (msg) => {
        setWatchStatusKo(msg);
      },
    });

    if (!result.supported) {
      setWatchStatusKo(result.reasonKo);
      return;
    }

    watchHandleRef.current = result;
    setWatchHandle(result);
    setWatchStatusKo(`"${result.directoryName}" 폴더의 .psd/.psb 저장 이벤트를 실시간 감시 중이에요.`);
  };

  const handleStopWatch = () => {
    watchHandleRef.current?.stop();
    watchHandleRef.current = null;
    setWatchHandle(null);
    setWatchStatusKo("로컬 .psd 폴더 감시를 멈췄어요.");
  };

  const activeTierId: FieldDeviceTierId = guardReport?.deviceTierId ?? "mobile-low-memory-safe";
  const activePolicy = FIELD_DEVICE_TIER_POLICIES[activeTierId];

  return (
    <div
      data-testid="studio-field-device-guard-card"
      className="flex flex-col gap-3 rounded-xl border border-line bg-panel/60 p-3.5 sm:p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <TierIcon tierId={activeTierId} />
          <h3 className="text-sm font-semibold text-fg [text-wrap:balance] [word-break:keep-all]">
            내 기기 성능 맞춤 보호
          </h3>
        </div>
        <span
          data-testid="device-guard-active-tier-badge"
          data-device-tier={activeTierId}
          className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-semibold ${tierToneClass(activeTierId, true)}`}
        >
          {guardReport ? activePolicy.labelKo : "기기 성능 확인 중…"}
          {guardReport ? (
            <span className="tabular-nums opacity-80">
              ({guardReport.supportedApiCount}/6 기능)
            </span>
          ) : null}
        </span>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <p data-testid="device-guard-headline" className="text-xs leading-5 text-fg-2 [word-break:keep-all]">
          {qualityFirstOverride
            ? "최대 품질 우선 모드가 켜져 있어요. 발열·배터리 절약 축소를 끄고 고화질 선화·입체 음영과 고해상도 출력을 우선 유지하며, 기기 메모리가 꽉 차 강제 종료되지 않도록 최소 안전선만 보호해요."
            : activePolicy.headlineKo}
        </p>
        <button
          type="button"
          data-testid="device-guard-quality-first-toggle"
          aria-pressed={qualityFirstOverride}
          onClick={() => setQualityFirstOverride((prev) => !prev)}
          className={`inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
            qualityFirstOverride
              ? "border-accent bg-accent text-on-accent"
              : "border-line bg-card text-fg-2 hover:border-accent/50 hover:text-fg"
          }`}
        >
          {qualityFirstOverride ? "최대 품질 우선 ON" : "최대 품질 우선 켜기"}
        </button>
      </div>

      {/* 3단계 기기 적응형 정책 카드 */}
      <div className="grid gap-2.5 lg:grid-cols-3">
        {FIELD_DEVICE_TIER_ORDER.map((tierId) => {
          const policy = FIELD_DEVICE_TIER_POLICIES[tierId];
          const isActive = guardReport !== null && tierId === activeTierId;
          return (
            <article
              key={tierId}
              data-testid={`device-tier-policy-${tierId}`}
              data-active={isActive ? "true" : "false"}
              className={`flex flex-col gap-1.5 rounded-xl border p-3 ${tierToneClass(tierId, isActive)}`}
            >
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <div className="flex items-center gap-1.5">
                  <TierIcon tierId={tierId} />
                  <h4 className="text-xs font-semibold text-fg">{policy.labelKo}</h4>
                </div>
                <span className="rounded bg-card px-1.5 py-0.5 text-xs font-semibold text-fg-2">
                  {isActive ? "현재 기기 적용" : policy.badgeKo}
                </span>
              </div>
              <ul className="mt-1 space-y-1 text-xs leading-4 text-fg-2">
                {policy.policiesKo.map((line) => (
                  <li key={line} className="flex gap-1.5">
                    <span aria-hidden="true" className="text-accent">•</span>
                    <span>{line}</span>
                  </li>
                ))}
              </ul>
            </article>
          );
        })}
      </div>

      {/* 최신 웹 기능 지원 진단 (기본 접힘) */}
      <details className="rounded-xl border border-line bg-card p-3">
        <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-2 text-xs font-semibold text-fg [word-break:keep-all]">
          <span>내 브라우저 지원 기능 상세 보기 (6대 최신 웹 API 진단 · OOM 안전선)</span>
          <span className="rounded bg-panel px-2 py-0.5 text-xs tabular-nums text-fg-2">
            지원 {guardReport?.supportedApiCount ?? 0}/6
          </span>
        </summary>
        <p className="mt-2 text-xs leading-4 text-fg-3 [word-break:keep-all]">
          실제 기능 지원 여부를 직접 측정하며, 최대 품질 우선 모드에서도 OS 메모리 강제 종료(OOM) 직전 안전선을 넘기지 않도록 감시해요.
        </p>
        <div
          data-testid="device-guard-web-api-grid"
          className="mt-2.5 grid gap-2 sm:grid-cols-2 lg:grid-cols-3"
        >
          {(guardReport?.webApis ?? []).map((api) => (
            <div
              key={api.id}
              data-testid={`web-api-card-${api.id}`}
              data-supported={api.supported ? "true" : "false"}
              className="flex flex-col gap-1 rounded-lg border border-line bg-panel/70 p-2.5"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-xs font-semibold text-fg">{api.name}</span>
                <span
                  className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs font-semibold ${
                    api.supported
                      ? "bg-good/15 text-good"
                      : "bg-card text-fg-3 border border-line"
                  }`}
                >
                  {api.supported ? (
                    <CheckCircle2 className="size-3" aria-hidden="true" />
                  ) : (
                    <ShieldAlert className="size-3" aria-hidden="true" />
                  )}
                  {api.supported ? "지원" : "폴백"}
                </span>
              </div>
              <p className="text-xs leading-4 text-fg-2">
                {api.supported ? api.roleKo : api.fallbackKo}
              </p>
            </div>
          ))}
        </div>
      </details>

      {/* 로컬 .psd 폴더 자동 감시 */}
      <div
        data-testid="local-psd-folder-watcher-bar"
        className="flex flex-col gap-2 rounded-xl border border-line bg-card p-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <FolderSync className="size-4 shrink-0 text-accent" strokeWidth={1.6} aria-hidden="true" />
            <div>
              <h4 className="text-xs font-semibold text-fg [word-break:keep-all]">
                내 컴퓨터 .psd 작업 폴더 자동 감지
              </h4>
              <p className="text-xs leading-4 text-fg-3 [word-break:keep-all]">
                {guardReport?.folderWatchReasonKo
                  ?? "로컬 폴더 감시 지원 여부를 확인하는 중이에요."}
              </p>
              <details className="mt-1 text-xs text-fg-3">
                <summary className="cursor-pointer font-medium text-fg-2 [word-break:keep-all]">연결 기술 상세 보기</summary>
                <p className="mt-1 [word-break:keep-all]">브라우저 파일 선택기(showDirectoryPicker)와 변경 감시(FileSystemObserver)를 사용해요.</p>
              </details>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {watchHandle ? (
              <button
                type="button"
                data-testid="stop-psd-folder-watch-btn"
                onClick={handleStopWatch}
                style={{ minHeight: "44px", minWidth: "44px" }}
                className="inline-flex min-h-11 min-w-11 cursor-pointer items-center gap-1.5 rounded-lg border border-warn/50 bg-warn/10 px-3.5 text-xs font-semibold text-warn transition-[background-color,border-color,color,transform] duration-150 motion-safe:enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                <Square className="size-3.5" aria-hidden="true" />
                감시 중지 ({watchHandle.directoryName})
              </button>
            ) : (
              <button
                type="button"
                data-testid="start-psd-folder-watch-btn"
                onClick={() => void handleStartWatch()}
                disabled={guardReport !== null && !guardReport.folderWatchSupported}
                style={{ minHeight: "44px", minWidth: "44px" }}
                className="inline-flex min-h-11 min-w-11 cursor-pointer items-center gap-1.5 rounded-lg bg-accent px-3.5 text-xs font-semibold text-on-accent transition-[background-color,border-color,color,transform] duration-150 enabled:hover:opacity-90 motion-safe:enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                <FolderSync className="size-3.5" aria-hidden="true" />
                {guardReport?.folderWatchSupported
                  ? "로컬 .psd 폴더 감시 시작"
                  : "수동 드래그&드롭 폴백 사용 중"}
              </button>
            )}
          </div>
        </div>

        {watchStatusKo ? (
          <p data-testid="psd-folder-watch-status" role="status" className="text-xs font-medium text-fg-2">
            {watchStatusKo}
          </p>
        ) : null}

        {watchEvents.length > 0 ? (
          <ul
            data-testid="psd-folder-watch-events"
            className="space-y-1 rounded-lg border border-line bg-panel p-2 text-xs"
          >
            {watchEvents.map((ev) => (
              <li
                key={`${ev.observedAtIso}-${ev.relativePath}`}
                className="flex flex-wrap items-center justify-between gap-2 text-fg-2"
              >
                <span className="font-mono font-semibold text-fg">{ev.relativePath}</span>
                <span className="tabular-nums text-fg-3">
                  {ev.inspection?.validHeader ? ev.inspection.summaryKo : `변경 감지(${ev.changeType})`}
                </span>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </div>
  );
}
