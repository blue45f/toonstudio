import React, { Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { HardDrive, RefreshCw, ShieldCheck, Wifi, WifiOff } from "lucide-react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import { registerEditorSummaryNotice, useEditorStatusSlot, useServiceStatusSlot } from "@/shared/lib/modal-status-slot";
import { creatorSub2StatusText } from "../status-i18n/studio-sub-extended-status-i18n";

import {
  inspectStudioOfflineDevice,
  prepareLoadedStudioOfflineResources,
  requestStudioPersistentStorage,
  type StudioOfflineDeviceState,
} from "./studio-offline-client";
import {
  STUDIO_OFFLINE_AUTOMATION_EVENT,
  isStudioOfflineAutomationDetail,
} from "./studio-offline-automation";
import { useStudioConnectivity } from "./use-studio-connectivity";

const OfflineConflictResolverPanel = lazyRetry(
  () => import("./tile-clock-crdt/OfflineConflictResolverPanel"),
  "OfflineConflictResolverPanel",
);

/** 오프라인 상태에서 미캐시 충돌 해결기 청크 로드가 실패해도 저장·백업 안내는 유지한다. */
class OfflineConflictPanelBoundary extends React.Component<
  { readonly children: React.ReactNode; readonly fallbackLabel: string; readonly retryLabel: string },
  { readonly failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }
  render(): React.ReactNode {
    if (!this.state.failed) return this.props.children;
    return (
      <div role="status" className="mt-2 rounded-lg border border-line bg-card/60 p-2.5 text-xs text-fg-2">
        <p>{this.props.fallbackLabel}</p>
        <button
          type="button"
          onClick={() => this.setState({ failed: false })}
          className="mt-2 min-h-11 rounded-lg border border-line px-3 font-semibold text-fg hover:bg-raised"
        >
          {this.props.retryLabel}
        </button>
      </div>
    );
  }
}

function dataSaverEnabled(): boolean {
  try {
    return Boolean((navigator as Navigator & {
      connection?: { readonly saveData?: boolean };
    }).connection?.saveData);
  } catch {
    return false;
  }
}

/** Busy operations disable their controls; keep keyboard focus within the open disclosure. */
function focusOfflineOperationSummary(button: HTMLButtonElement): void {
  if (button.ownerDocument.activeElement !== button) return;
  button.closest("details[open]")?.querySelector<HTMLElement>(":scope > summary")?.focus({ preventScroll: true });
}

/** 오프라인 도구 준비와 실제 원고 저장 완료는 서로 다른 상태로 유지한다. */
export function StudioOfflinePanel() {
  const bt = useBilingual("StudioOfflinePanel");
  const editor = useEditorStatusSlot();
  const activeStatus = useServiceStatusSlot();
  const modalStatusHost = activeStatus?.kind === "modal" ? activeStatus.element : null;
  const connectivity = useStudioConnectivity();
  const [device, setDevice] = useState<StudioOfflineDeviceState | null>(null);
  const [busy, setBusy] = useState(false);
  const [prepared, setPrepared] = useState(false);
  const [preparationIssue, setPreparationIssue] = useState<"partial" | "error" | null>(null);
  const [technicalDetail, setTechnicalDetail] = useState<string | null>(null);
  const [manualResult, setManualResult] = useState("");
  const [customMessage, setCustomMessage] = useState<string | null>(null);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const message = customMessage ?? bt(
    "스튜디오가 열린 뒤 현재 버전의 필수 편집 도구를 이 기기에 자동으로 준비해요.",
    "After Studio opens, its current essential editing tools are prepared on this device automatically.",
  );
  const mounted = useRef(false);
  const operation = useRef(false);

  const refresh = useCallback(async (): Promise<StudioOfflineDeviceState | null> => {
    const value = await inspectStudioOfflineDevice();
    if (!mounted.current) return null;
    setDevice(value);
    if (value.offlineReady !== null) setPrepared(value.offlineReady);
    return value;
  }, []);

  useEffect(() => {
    mounted.current = true;
    void refresh();
    const invalidate = (): void => { void refresh(); };
    const automationChanged = (event: Event): void => {
      const detail = event instanceof CustomEvent ? event.detail : null;
      if (!isStudioOfflineAutomationDetail(detail)) return;
      setBusy(detail.phase === "preparing");
      if (detail.phase === "ready") setPrepared(true);
      if (detail.phase === "partial" || detail.phase === "error") setPrepared(false);
      if (detail.phase === "ready" || detail.phase === "preparing") setPreparationIssue(null);
      if (detail.phase === "partial" || detail.phase === "error") setPreparationIssue(detail.phase);
      setTechnicalDetail(null);
      setCustomMessage(detail.message);
      void refresh();
    };
    window.addEventListener("online", invalidate);
    window.addEventListener("offline", invalidate);
    window.addEventListener(STUDIO_OFFLINE_AUTOMATION_EVENT, automationChanged);
    let workers: ServiceWorkerContainer | undefined;
    try {
      workers = navigator.serviceWorker;
      workers?.addEventListener("controllerchange", invalidate);
    } catch {
      // Restricted frames keep the editor usable without offline preparation.
    }
    return () => {
      mounted.current = false;
      window.removeEventListener("online", invalidate);
      window.removeEventListener("offline", invalidate);
      window.removeEventListener(STUDIO_OFFLINE_AUTOMATION_EVENT, automationChanged);
      workers?.removeEventListener("controllerchange", invalidate);
    };
  }, [refresh]);

  const prepare = useCallback(async (): Promise<void> => {
    if (operation.current) return;
    operation.current = true;
    setBusy(true);
    setManualResult("");
    setPrepared(false);
    setPreparationIssue(null);
    setTechnicalDetail(null);
    setCustomMessage(creatorSub2StatusText("studio.creatorSub2.status.offline.panel.rechecking", "현재 버전의 편집 도구를 다시 확인하고 있어요. 원고를 서버로 보내거나 화면을 새로고침하지 않아요."));
    try {
      const report = await prepareLoadedStudioOfflineResources();
      if (!mounted.current) return;
      setPrepared(report.complete);
      setPreparationIssue(report.complete ? null : "partial");
      setCustomMessage(report.complete
        ? bt(`오프라인 전환 준비가 완료됐어요. 편집 도구 ${report.cached}개를 이 기기에서 확인했어요.`, `Ready to work offline. ${report.cached} editing resources were checked on this device.`)
        : bt(`${report.checked}개 중 ${report.cached}개를 준비했어요. 일부 도구는 연결이 필요할 수 있어 연결 상태가 바뀌면 다시 확인해요.`, `${report.cached} of ${report.checked} resources are ready. Some tools may need a connection; they will be checked again when the connection changes.`));
      await refresh();
      if (mounted.current && report.complete) setManualResult(bt("오프라인 도구 확인을 마쳤어요. 원고 저장 완료와는 별개예요.", "Offline tools were checked. This does not confirm manuscript saving."));
    } catch (cause) {
      if (mounted.current) {
        setPreparationIssue("error");
        setTechnicalDetail(cause instanceof Error ? cause.message : String(cause));
        setCustomMessage(creatorSub2StatusText("studio.creatorSub2.status.offline.panel.prepareFailed", "오프라인 자동 준비에 실패했어요. 연결이 복구되면 다시 시도해요."));
      }
    } finally {
      operation.current = false;
      if (mounted.current) setBusy(false);
    }
  }, [bt, refresh]);

  const persist = async (): Promise<void> => {
    if (operation.current) return;
    operation.current = true;
    setBusy(true);
    setManualResult("");
    setTechnicalDetail(null);
    try {
      const granted = await requestStudioPersistentStorage();
      if (!mounted.current) return;
      setCustomMessage(granted === true
        ? bt("브라우저가 기기 보관 유지 요청을 허용했어요. 원고 저장 완료와는 별개예요. 사이트 데이터를 직접 지우면 원고도 사라지므로 작업 파일 백업도 유지해 주세요.", "The browser allowed the request to keep device storage. This does not confirm that a manuscript was saved. Deleting site data also removes manuscripts, so keep a work-file backup.")
        : creatorSub2StatusText("studio.creatorSub2.status.offline.panel.persistDenied", "브라우저가 지속 저장을 허용하지 않았거나 지원하지 않아요. 로컬 자동 저장은 계속되지만 프로젝트 파일 백업을 권장해요."));
      await refresh();
      if (mounted.current) setManualResult(granted === true
        ? bt("기기 보관 유지 요청이 허용됐어요. 원고 저장 완료는 별도로 확인해 주세요.", "Device-storage retention was allowed. Check manuscript saving separately.")
        : bt("기기 보관 유지 요청이 허용되지 않았어요. 작업 파일 백업을 유지해 주세요.", "Device-storage retention was not allowed. Keep a work-file backup."));
    } catch (cause) {
      if (mounted.current) {
        setCustomMessage(bt("기기 보관 유지 요청을 완료하지 못했어요. 작업 파일로 백업한 뒤 다시 시도해 주세요.", "The device-storage request could not be completed. Back up your work file and try again."));
        setManualResult(bt("기기 보관 유지 요청에 실패했어요. 작업 파일로 백업하고 다시 시도해 주세요.", "Device-storage retention failed. Back up your work file and try again."));
        setTechnicalDetail(cause instanceof Error ? cause.message : String(cause));
      }
    } finally {
      operation.current = false;
      if (mounted.current) setBusy(false);
    }
  };

  const storagePercent = device?.usage !== null && device?.quota
    && device.usage !== undefined
    ? Math.round(device.usage / device.quota * 100)
    : null;
  const ready = preparationIssue === null && (prepared || device?.offlineReady === true);
  const storageWarning = storagePercent !== null && storagePercent >= 90;
  const shouldShowPanel = connectivity.mode !== "online"
    || device?.navigationFallback === true
    || storageWarning || preparationIssue !== null;
  const importantSummary = storageWarning
    ? bt(`저장 공간 약 ${storagePercent}% 사용 · 백업 필요`, `Storage about ${storagePercent}% full · Back up your work`)
    : preparationIssue === "error"
      ? bt("오프라인 도구 준비 실패 · 다시 확인", "Offline tools could not be prepared · Check again")
      : preparationIssue === "partial"
        ? bt("일부 오프라인 도구 준비 필요", "Some offline tools still need preparation") : null;
  const summary = storageWarning
    ? bt("저장 공간 부족 · 백업 권장", "Low device storage · Back up your work")
    : importantSummary ?? (connectivity.mode === "offline"
      ? ready
        ? bt("오프라인 모드 · 로컬 작업 중", "Offline mode · Working locally")
        : bt("오프라인 모드 · 준비된 기능만 사용", "Offline mode · Prepared tools only")
      : connectivity.mode === "server-unavailable"
        ? bt("서버 장애 · 로컬 작업 중", "Server unavailable · Working locally")
        : connectivity.mode === "reconnecting"
          ? creatorSub2StatusText("studio.creatorSub2.status.offline.panel.summaryReconnecting", "서버 연결 확인 중")
          : device?.navigationFallback
            ? bt("저장된 스튜디오 · 로컬 작업 중", "Saved Studio · Working locally")
            : bt("스튜디오 연결 상태", "Studio connection status"));

  const offlineSummaryTarget = editor && importantSummary && !modalStatusHost ? editor.summary : null;
  useLayoutEffect(() => (offlineSummaryTarget ? registerEditorSummaryNotice(offlineSummaryTarget, "offline-panel") : undefined), [offlineSummaryTarget]);

  if (!shouldShowPanel && !editor) return null;

  const isOfflineMode = connectivity.mode === "offline" || connectivity.mode === "server-unavailable";
  const isReconnecting = connectivity.mode === "reconnecting";

  const content = (
    <div className={editor ? "mt-2 space-y-3 leading-relaxed" : "mt-2 max-h-[60dvh] space-y-3 overflow-y-auto overscroll-contain leading-relaxed"}>
      <figure className="rounded-xl border border-line/70 bg-card/85 p-2.5">
        <div className="mb-2 flex items-center gap-2.5">
          <img
            src="/brand/workflow-20260928/recovery-640.webp"
            alt={bt("오프라인 작업 및 복구 준비", "Offline work and recovery readiness")}
            loading="lazy"
            decoding="async"
            className="size-10 shrink-0 rounded-lg border border-line/70 object-cover"
          />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-fg [word-break:keep-all]">
              {isOfflineMode ? (
                <WifiOff className="size-3.5 shrink-0 text-warn" aria-hidden="true" />
              ) : isReconnecting ? (
                <RefreshCw className="size-3.5 shrink-0 text-cool" aria-hidden="true" />
              ) : ready ? (
                <ShieldCheck className="size-3.5 shrink-0 text-good" aria-hidden="true" />
              ) : (
                <Wifi className="size-3.5 shrink-0 text-accent" aria-hidden="true" />
              )}
              <span>{bt("로컬 원고 · 기기 캐시 · 복구 스냅샷", "Local draft · Device cache · Recovery snapshot")}</span>
            </div>
            <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-fg-2 tabular-nums">
              <span className="inline-flex items-center gap-1">
                <HardDrive className="size-3 shrink-0 text-accent" aria-hidden="true" />
                <span>{device?.persisted ? bt("보관 유지됨", "Retention kept") : bt("기기 보관 가능", "Device save ready")}</span>
              </span>
              {storagePercent !== null ? <span>{bt(`사용률 ${storagePercent}%`, `${storagePercent}% used`)}</span> : null}
            </div>
          </div>
        </div>
        <svg
          viewBox="0 0 240 44"
          role="img"
          aria-label={bt("로컬 원고, 기기 캐시, 복구 스냅샷 3단계 동기화 흐름", "Three-stage pipeline for local draft, device cache, and recovery snapshot")}
          className="h-11 w-full rounded-lg border border-line/60 bg-panel"
        >
          <line x1={68} y1={22} x2={86} y2={22} stroke="var(--color-line-strong)" strokeWidth={1.5} strokeDasharray="3 2" />
          <line x1={154} y1={22} x2={172} y2={22} stroke="var(--color-line-strong)" strokeWidth={1.5} strokeDasharray="3 2" />
          <rect x={6} y={9} width={62} height={26} rx={6} fill="var(--color-accent)" fillOpacity={0.14} stroke="var(--color-accent)" strokeWidth={1.2} />
          <text x={37} y={25} textAnchor="middle" fill="var(--color-fg)" fontSize={8.5} fontWeight={600}>
            {bt("로컬 원고", "Local draft")}
          </text>
          <rect x={86} y={9} width={68} height={26} rx={6} fill={ready ? "var(--color-good)" : "var(--color-cool)"} fillOpacity={0.14} stroke={ready ? "var(--color-good)" : "var(--color-cool)"} strokeWidth={1.2} />
          <text x={120} y={25} textAnchor="middle" fill="var(--color-fg)" fontSize={8.5} fontWeight={600}>
            {bt("기기 캐시", "Device cache")}
          </text>
          <rect x={172} y={9} width={62} height={26} rx={6} fill={storageWarning ? "var(--color-warn)" : "var(--color-card)"} fillOpacity={storageWarning ? 0.16 : 1} stroke={storageWarning ? "var(--color-warn)" : "var(--color-line-strong)"} strokeWidth={1.2} />
          <text x={203} y={25} textAnchor="middle" fill="var(--color-fg)" fontSize={8.5} fontWeight={600}>
            {bt("복구 스냅샷", "Recovery")}
          </text>
        </svg>
      </figure>
      <p>
        {connectivity.localOnly
          ? bt("드로잉, 레이어 편집, 기기 자동 저장, 파일 내보내기는 이 화면에서 계속 쓸 수 있어요. 서버 원고 불러오기, 클라우드 저장, 협업, 게시, 온라인 AI는 연결이 돌아올 때까지 멈춰요.", "Drawing, layers, device autosave and file export remain available here. Loading server manuscripts, cloud saves, collaboration, publishing and online AI pause until the connection returns.")
          : bt("연결이 끊기거나 서버가 응답하지 않아도 준비된 편집 도구와 이 기기 저장을 계속 사용할 수 있어요.", "Prepared editing tools and device saving remain available if the connection drops or the server stops responding.")}
      </p>
      {device?.navigationFallback ? (
        <p>{bt("서버 응답 대신 이 기기에 저장된 스튜디오 화면으로 열었어요. 원고의 기기 저장 완료 여부는 저장 상태에서 확인해 주세요.", "Studio opened from this device because the server did not respond. Check the save status to confirm manuscript saving.")}</p>
      ) : null}
      <p role={editor ? undefined : "status"} aria-live={editor ? undefined : "polite"} aria-atomic={editor ? undefined : true}>{message}</p>
      <p className="text-fg-2">
        {device?.persisted === true ? bt("기기 보관 유지 허용", "Device-storage retention allowed") : bt("작업 파일 백업 권장", "Keep a work-file backup")}
        {storagePercent !== null ? bt(` · 저장 공간 약 ${storagePercent}% 사용`, ` · Storage about ${storagePercent}% full`) : ""}
      </p>
      {storageWarning ? (
        <p role={editor ? undefined : "alert"}>{bt("저장 공간이 부족해요. 원고를 파일로 백업하고 저장 상태를 확인해 주세요.", "Device storage is nearly full. Back up the manuscript as a file and check its save status.")}</p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        {(() => {
          const prepareDisabled = busy || !device?.controlled || !device.supported || !connectivity.browserOnline;
          const prepareReason = !prepareDisabled ? undefined
            : busy ? bt("오프라인 준비 상태를 확인하는 중이에요.", "Checking offline preparation status.")
            : !connectivity.browserOnline ? bt("온라인에 연결되면 오프라인 도구를 다시 확인할 수 있어요.", "Reconnect online to check offline tools again.")
            : !device?.supported ? bt("이 브라우저 환경에서는 오프라인 도구 준비를 지원하지 않아요.", "Offline tool preparation is not supported in this browser environment.")
            : bt("온라인에서 스튜디오가 준비된 뒤 사용할 수 있어요.", "Available after Studio finishes preparing while online.");
          const persistDisabled = busy || !device?.supported;
          const persistReason = !persistDisabled ? undefined
            : busy ? bt("다른 확인 작업이 끝난 뒤 다시 시도할 수 있어요.", "Try again after the current check finishes.")
            : bt("이 브라우저 환경에서는 기기 보관 유지 요청을 지원하지 않아요.", "Persistent device storage is not supported in this browser environment.");
          return (
            <>
              <button type="button" onClick={(event) => { focusOfflineOperationSummary(event.currentTarget); void prepare(); }}
                disabled={prepareDisabled}
                title={prepareReason}
                data-unavailable-reason={prepareReason}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line px-3 font-semibold disabled:opacity-50" aria-busy={busy}>
                <RefreshCw className="size-3.5 shrink-0 text-accent" aria-hidden="true" />
                <span>{busy ? creatorSub2StatusText("studio.creatorSub2.status.offline.panel.checking", "확인 중…") : ready ? creatorSub2StatusText("studio.creatorSub2.status.offline.panel.retryReady", "오프라인 준비 다시 확인") : creatorSub2StatusText("studio.creatorSub2.status.offline.panel.retry", "오프라인 준비 다시 시도")}</span>
              </button>
              <button type="button" onClick={(event) => { focusOfflineOperationSummary(event.currentTarget); void persist(); }} disabled={persistDisabled}
                title={persistReason}
                data-unavailable-reason={persistReason}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line px-3 disabled:opacity-50">
                <HardDrive className="size-3.5 shrink-0 text-fg-2" aria-hidden="true" />
                <span>{bt("기기 보관 유지 요청", "Request device-storage retention")}</span>
              </button>
            </>
          );
        })()}
      </div>
      {dataSaverEnabled() && !ready ? (
        <p>{bt("데이터 절약 모드가 켜져 있어 대용량 자동 준비를 건너뛰었어요. 필요할 때 위 버튼으로 직접 준비할 수 있어요.", "Data saver is on, so large automatic preparation was skipped. Use the button above when you need it.")}</p>
      ) : null}
      {device && !device.controlled ? (
        <p>{bt("온라인에서 스튜디오를 한 번 열고 오프라인 도구 준비가 시작될 때까지 연결을 유지해 주세요. 편집과 이 기기 저장은 지원되는 범위에서 계속 쓸 수 있어요.", "Open Studio while online and stay connected until offline-tool preparation starts. Supported editing and device saving remain available.")}</p>
      ) : null}
      <p className="text-fg-2">
        {bt("오프라인 도구 준비는 원고 저장과 별개예요. 이 기기에 원고가 저장됐는지와 서버에 반영됐는지는 저장 상태에서 각각 확인해 주세요.", "Offline-tool preparation is separate from manuscript saving. Check the save status separately for device saving and server updates.")}
      </p>
      {technicalDetail ? <details className="rounded-lg border border-line px-3">
        <summary className="min-h-11 cursor-pointer content-center font-medium">{bt("문제 세부 정보", "Problem details")}</summary>
        <pre className="mb-3 whitespace-pre-wrap break-words font-sans text-xs text-fg-2">{technicalDetail}</pre>
      </details> : null}
      {!editor && detailsOpen ? (
        <OfflineConflictPanelBoundary
          fallbackLabel={bt("오프라인 상태에서는 충돌 해결 도구를 불러올 수 없어요. 연결이 복구되면 다시 시도해 주세요.", "The conflict resolver could not be loaded while offline. Try again once reconnected.")}
          retryLabel={bt("다시 시도", "Try again")}
        >
          <Suspense
            fallback={
              <p className="mt-2 text-fg-2">
                {bt("충돌 해결 엔진을 준비하고 있어요…", "Preparing conflict resolver…")}
              </p>
            }
          >
            <OfflineConflictResolverPanel
              connectivityMode={connectivity.mode}
              localOnly={connectivity.localOnly}
            />
          </Suspense>
        </OfflineConflictPanelBoundary>
      ) : null}
    </div>
  );

  const manualNotice = <span role="status" aria-live="polite" aria-atomic="true" className="sr-only" data-studio-offline-manual-result="true">{manualResult}</span>;
  if (editor) return <>
    {/* 네이티브 대화상자가 열리면 배경은 inert이므로, 같은 알림을 활성 대화상자 안으로 옮긴다. */}
    {modalStatusHost ? createPortal(manualNotice, modalStatusHost) : manualNotice}
    {createPortal(<section aria-label={bt("연결 없이 작업할 준비", "Prepare to work without a connection")}
      className="mt-3 border-t border-line pt-3 text-xs text-fg" data-studio-offline-panel="true"
      data-studio-offline-presentation="status-center" data-studio-local-only={connectivity.localOnly ? "true" : "false"}>
      <h3 className="font-semibold">{bt("연결 없이 작업할 준비", "Prepare to work without a connection")}</h3>{content}
    </section>, editor.element)}
    {importantSummary ? createPortal(<span data-studio-offline-important="true" className="text-warn"
      role={preparationIssue === "partial" && !storageWarning ? "status" : "alert"}>{importantSummary}</span>, modalStatusHost ?? editor.summary) : null}
  </>;

  return (
    <aside
      className="fixed bottom-[max(calc(var(--studio-canvas-bottom-inset,3.25rem)+0.75rem),calc(var(--studio-mobile-dock-measured-height,0px)+0.75rem))] right-[max(0.75rem,env(safe-area-inset-right))] z-40 h-fit max-w-[min(22rem,calc(100vw-max(1.5rem,env(safe-area-inset-left)+env(safe-area-inset-right))))]"
      aria-label={bt("스튜디오 연결 및 오프라인 작업 안내", "Studio connection and offline work guide")}
      data-studio-shell-floating-target="offline-readiness"
      data-studio-shell-force-visible="true"
    >
      <details
        className="rounded-full border border-line/80 bg-panel/92 px-3 py-0.5 text-xs text-fg shadow-md transition-[border-radius,padding,box-shadow] duration-150 open:rounded-2xl open:p-3 open:shadow-xl motion-reduce:transition-none"
        data-studio-offline-panel="true"
        data-studio-local-only={connectivity.localOnly ? "true" : "false"}
        onToggle={(event) => {
          setDetailsOpen(event.currentTarget.open);
        }}
      >
        <summary className="min-h-11 cursor-pointer list-none content-center whitespace-nowrap font-semibold [word-break:keep-all] focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent">
          <span className="inline-flex items-center gap-1.5">
            {isOfflineMode ? (
              <WifiOff className="size-3.5 shrink-0 text-warn" aria-hidden="true" />
            ) : isReconnecting ? (
              <RefreshCw className="size-3.5 shrink-0 text-cool" aria-hidden="true" />
            ) : ready ? (
              <ShieldCheck className="size-3.5 shrink-0 text-good" aria-hidden="true" />
            ) : (
              <Wifi className="size-3.5 shrink-0 text-accent" aria-hidden="true" />
            )}
            <span>{summary}</span>
          </span>
        </summary>
        {content}
      </details>
    </aside>
  );
}
