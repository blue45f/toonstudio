/**
 * 도움말 센터 — §15.3 Help 의 다섯 표면을 한 창에 담는다.
 *
 * 이 창의 유일한 규율: **화면의 모든 숫자는 방금 잰 값이다.** 프로브를 돌리지
 * 않았거나 브라우저가 값을 숨겼으면 "확인 못 함"이라고 쓴다. 비싼 프로브
 * (4MB 대 WebGPU 어댑터 모듈)는 사용자가 누르기 전에는 돌지 않는다.
 */

import { BookOpen, Copy, Download, RefreshCw, Stethoscope, X } from "lucide-react";
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { checkBrowserCompatibility, getBrowserInfo } from "../../platform/browser/browser-check";

import {
  HelpCenterCallout as Callout,
  HelpCenterDiagnosticsReportView as DiagnosticsReportView,
  HelpCenterLicensePanel as LicensePanel,
  HelpCenterSectionHeading as SectionHeading,
  HelpCenterTerminologyPanel as TerminologyPanel,
} from "./keymap-glossary/StudioHelpCenterSubpanels";
import {
  PANEL_TITLE,
  SECTION_META,
  type StudioHelpCenterDialogProps,
} from "./keymap-glossary/help-center-meta";
import { DiagnosticsProbeGaugeCard, StudioWorkspaceMiniMapCard } from "./manual/HelpDialogVisualCards";
import { getStudioRenderBackend } from "./render/render-backend-beacon";
import { getStudioGpuFabricCapabilities } from "./render/studio-gpu-fabric";
import { scanStudioRecoveryStorage, studioRecoveryActions } from "./storage/recovery-guide";
import { reclaimStudioStorage } from "./storage/storage-recovery-runtime";
import { frozenStatus3Text } from "./studio-authoring-tools-status-i18n";
import { classifyStudioCapabilityTier } from "./studio-capability-tier";
import { buildStudioToolHelp } from "./studio-current-tool-help";
import { STUDIO_HELP_CENTER_SECTIONS } from "./studio-help-center-channel";
import { studioBrowserStorageEstimator } from "./workspace/browser-storage-estimator";
import {
  STUDIO_BUG_REPORT_EXCLUDED,
  STUDIO_BUG_REPORT_INCLUDED,
  buildStudioBugReportPackage,
  formatStudioBugReportJson,
  formatStudioBugReportMarkdown,
} from "./workspace/bug-report-package";
import {
  buildStudioDiagnosticsReport,
  formatStudioDiagnosticsText,
} from "./workspace/device-diagnostics";
import { readStudioErrorJournal } from "./workspace/error-journal";
import { bugReportLine, recoveryActionCopy } from "./workspace/help-center-names";
import { STUDIO_TERMINOLOGY_VENDOR_LABELS } from "./workspace/terminology-dictionary";
import { useStudioReliabilityStatus } from "./workspace/use-studio-reliability-status";
import { copyStudioText } from "./workspace/workbench-clipboard";
import { STUDIO_Z_CLASS } from "./workspace/z-index";

import type { StudioRecoveryScan } from "./storage/recovery-guide";
import type { StudioBugReportPackage } from "./workspace/bug-report-package";
import type {
  StudioDiagnosticsAdapterInput,
  StudioDiagnosticsInput,
  StudioDiagnosticsReport,
} from "./workspace/device-diagnostics";

import { useI18n } from "@/shared/lib/i18n";
import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";

export type { StudioHelpCenterDialogProps };

/* --------------------------------------------------------- diagnostics */

interface DiagnosticsState {
  readonly report: StudioDiagnosticsReport | null;
  readonly running: boolean;
}

function useStudioDiagnostics(active: boolean) {
  const bt = useBilingual("studio.helpCenter");
  const reliability = useStudioReliabilityStatus();
  const [adapter, setAdapter] = useState<StudioDiagnosticsAdapterInput | null>(null);
  const [adapterBusy, setAdapterBusy] = useState(false);
  const [state, setState] = useState<DiagnosticsState>({ report: null, running: false });
  const [nonce, setNonce] = useState(0);
  const reliabilityRef = useRef(reliability);
  reliabilityRef.current = reliability;
  const adapterRef = useRef(adapter);
  adapterRef.current = adapter;

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    setState((current) => ({ ...current, running: true }));
    const collect = async () => {
      const { probeStudioCapabilitySnapshot, studioCapabilityProbeInputFromGlobals } =
        await import("./studio-capability-probe");
      const [snapshot, sqlite, storage] = await Promise.all([
        probeStudioCapabilitySnapshot(studioCapabilityProbeInputFromGlobals()).catch(
          () => null,
        ),
        import("./workspace/local-database-runtime")
          .then((module) => module.probeStudioLocalDatabaseRuntime())
          .catch(() => null),
        import("./storage/opfs-asset-store")
          .then((module) =>
            module.estimateStudioOpfsQuota(studioBrowserStorageEstimator()),
          )
          .catch(() => null),
      ]);
      if (cancelled) return;
      const browserInfo = getBrowserInfo();
      const compatibility = checkBrowserCompatibility();
      const input: StudioDiagnosticsInput = {
        collectedAt: Date.now(),
        browser: {
          name: browserInfo.name,
          version: browserInfo.version,
          os: browserInfo.os,
          isSupported: compatibility.isSupported,
          isLegacy: compatibility.isLegacy,
          missingFeatures: compatibility.missingFeatures,
        },
        capability: snapshot ? classifyStudioCapabilityTier(snapshot) : null,
        gpuFabric: getStudioGpuFabricCapabilities(),
        adapter: adapterRef.current,
        sqlite,
        storage,
        reliability: reliabilityRef.current,
        renderBackend: getStudioRenderBackend(),
        appVersion: import.meta.env.MODE,
        secureContext:
          typeof globalThis.isSecureContext === "boolean"
            ? globalThis.isSecureContext
            : null,
      };
      setState({ report: buildStudioDiagnosticsReport(input, bt), running: false });
    };
    void collect().catch(() => {
      if (!cancelled) setState({ report: null, running: false });
    });
    return () => {
      cancelled = true;
    };
  }, [active, bt, nonce]);

  const probeAdapter = useCallback(() => {
    setAdapterBusy(true);
    void import("@toonstudio/studio-engine-vello")
      .then((module) => module.probeWebGpu())
      .then((result) => {
        setAdapter(
          result.supported
            ? {
                supported: true,
                name: result.adapter.name,
                backend: result.adapter.backend,
                deviceType: result.adapter.deviceType,
                driver: result.adapter.driver,
                driverInfo: result.adapter.driverInfo,
              }
            : { supported: false, reason: result.reason },
        );
      })
      .catch((cause: unknown) => {
        setAdapter({
          supported: false,
          reason: cause instanceof Error ? cause.message : frozenStatus3Text("studio.frozenStatus3.help.adapterProbeFailed", "어댑터 프로브 실패"),
        });
      })
      .finally(() => {
        setAdapterBusy(false);
        setNonce((value) => value + 1);
      });
  }, []);

  return {
    ...state,
    adapterBusy,
    probeAdapter,
    refresh: () => setNonce((value) => value + 1),
  };
}

/* ------------------------------------------------------------- sections */

function CurrentToolPanel({ toolCommandId }: { toolCommandId: string | null }) {
  const help = useMemo(
    () => (toolCommandId ? buildStudioToolHelp(toolCommandId) : null),
    [toolCommandId],
  );

  if (!help) {
    return (
      <Callout tone="warn">{frozenStatus3Text("studio.frozenStatus3.help.toolUnknown", "지금 어떤 도구가 캔버스를 쥐고 있는지 확인하지 못했어요. 도구를 한 번 누른 뒤 다시 열어 주세요.")}</Callout>
    );
  }

  return (
    <div className="space-y-3 text-sm text-fg">
      <div className="rounded-xl border border-line bg-card p-3">
        <div className="flex flex-wrap items-baseline gap-2">
          <span className="text-base font-semibold">{help.label}</span>
          {help.labelEn ? <span className="text-xs text-fg-3">{help.labelEn}</span> : null}
          {help.shortcut ? <kbd className="rounded border border-line bg-panel px-1.5 py-px text-xs text-fg-3">{help.shortcut}</kbd> : null}
        </div>
        <p className="mt-1 text-xs leading-relaxed text-fg-3">{help.description ?? frozenStatus3Text("studio.frozenStatus3.help.toolDescriptionMissing", "카탈로그에 이 도구의 한 줄 설명이 아직 없어요.")}</p>
      </div>
      <StudioWorkspaceMiniMapCard toolCommandId={toolCommandId} compact />

      <Callout tone="warn">
        이 도구는 <b>아직 설명 문서가 없어요</b>(도움말 노드{" "}
        <code className="text-xs">{help.helpNodeId}</code> 가 비어 있어요).
        대신 카탈로그에 실제로 등록된 이름, 단축키, 별칭과 통합 검색이 이 이름으로
        찾아 주는 항목을 보여 드려요.
      </Callout>

      {help.aliases.length > 0 ? (
        <>
          <SectionHeading>다른 프로그램에서 부르던 이름</SectionHeading>
          <ul className="flex flex-wrap gap-1.5">
            {help.aliases.map((alias) => (
              <li
                key={`${alias.vendor}:${alias.term}`}
                className="rounded-full border border-line bg-card px-2 py-0.5 text-xs text-fg-3"
              >
                <span className="font-medium text-fg">{alias.term}</span>
                {" · "}
                {STUDIO_TERMINOLOGY_VENDOR_LABELS[alias.vendor] ?? alias.vendor}
              </li>
            ))}
          </ul>
        </>
      ) : null}

      <SectionHeading>관련 명령 · 속성 · 패널</SectionHeading>
      {help.related.length === 0 ? (
        <p className="text-xs text-fg-3">{frozenStatus3Text("studio.frozenStatus3.help.noRelatedItems", "검색 색인이 찾은 관련 항목이 없어요.")}</p>
      ) : (
        <ul className="space-y-1">
          {help.related.map((item) => (
            <li
              key={item.id}
              className="flex items-center justify-between gap-3 rounded-lg border border-line bg-card px-2.5 py-1.5"
            >
              <span className="min-w-0">
                <span className="block truncate text-xs text-fg">{item.label}</span>
                <span className="block truncate text-xs text-fg-3">
                  {item.location}
                </span>
              </span>
              {item.shortcut ? (
                <kbd className="shrink-0 rounded border border-line bg-panel px-1.5 py-px text-xs text-fg-3">
                  {item.shortcut}
                </kbd>
              ) : null}
            </li>
          ))}
        </ul>
      )}

      {help.tutorialIds.length > 0 ? (
        <p className="text-xs text-fg-3">
          관련 튜토리얼: {help.tutorialIds.join(", ")}. 도움말 ▸ 사용법 · 기능
          튜토리얼에서 열 수 있어요.
        </p>
      ) : null}
    </div>
  );
}

function RecoveryPanel() {
  const bt = useBilingual("studio.helpCenter");
  const say = (ko: string, en: string, values: Readonly<Record<string, string | number>>) => formatI18nTemplate(bt(ko, en), values);
  const locale = useI18n((state) => state.lang);
  const reliability = useStudioReliabilityStatus();
  const [scan, setScan] = useState<StudioRecoveryScan | null>(null);
  const [checkpointCount, setCheckpointCount] = useState<number | null>(null);
  const [reclaiming, setReclaiming] = useState(false);

  useEffect(() => {
    const storage =
      typeof window === "undefined" ? null : (window.localStorage ?? null);
    const result = scanStudioRecoveryStorage(storage, bt);
    setScan(result);
    let cancelled = false;
    void import("./studio-checkpoints")
      .then(async (module) => {
        const total = await module.countDurableStudioCheckpoints();
        if (!cancelled) setCheckpointCount(total);
      })
      .catch(() => {
        if (!cancelled) setCheckpointCount(null);
      });
    return () => {
      cancelled = true;
    };
  }, [bt]);

  const actions = useMemo(
    () =>
      scan
        ? studioRecoveryActions({ scan, reliability, checkpointCount })
        : [],
    [checkpointCount, reliability, scan],
  );

  return (
    <div className="space-y-3 text-sm text-fg">
      <SectionHeading>{bt("지금 남아 있는 것", "What is left on this device")}</SectionHeading>
      {!scan ? (
        <p className="text-xs text-fg-3">{frozenStatus3Text("studio.frozenStatus3.help.storageReading", "브라우저 저장소를 읽는 중이에요…")}</p>
      ) : scan.storageUnavailable ? (
        <Callout tone="warn">{frozenStatus3Text("studio.frozenStatus3.help.storageReadFailed", "브라우저 저장소를 읽지 못했어요(사생활 보호 모드일 수 있어요). 이 상태에서는 임시저장이 남지 않으니 작업을 파일로 내보내 두세요.")}</Callout>
      ) : (
        <dl className="divide-y divide-line overflow-hidden rounded-lg border border-line bg-card">
          <div className="flex gap-3 px-2.5 py-1.5">
            <dt className="w-36 shrink-0 text-xs text-fg-3">{bt("임시저장", "Autosaves")}</dt>
            <dd className="min-w-0 flex-1 text-xs text-fg">
              {scan.autosaves.length === 0
                ? bt("없음", "None")
                : say("{count}건", "{count}", { count: scan.autosaves.length })}
              {scan.autosaves.slice(0, 4).map((record) => (
                <span key={record.key} className="mt-0.5 block text-xs text-fg-3">
                  {record.documentLabel} · {say("페이지 {count}개", "Pages: {count}", { count: record.pageCount })} ·{" "}
                  {record.savedAt
                    ? new Date(record.savedAt).toLocaleString(locale)
                    : bt("시각 미상", "time unknown")}
                  {record.hasContent ? "" : bt(" · 내용 없음", " · empty")}
                </span>
              ))}
            </dd>
          </div>
          <div className="flex gap-3 px-2.5 py-1.5">
            <dt className="w-36 shrink-0 text-xs text-fg-3">{bt("체크포인트", "Checkpoints")}</dt>
            <dd className="min-w-0 flex-1 text-xs tabular-nums text-fg">
              {checkpointCount === null ? bt("확인 못 함", "Couldn't check") : say("{count}건 (문서당 최대 10개 보관)", "{count} (up to 10 kept per document)", { count: checkpointCount })}
            </dd>
          </div>
          <div className="flex gap-3 px-2.5 py-1.5">
            <dt className="w-36 shrink-0 text-xs text-fg-3">{bt("저장 권위", "Saving")}</dt>
            <dd className="min-w-0 flex-1 text-xs text-fg">
              {reliability.save === null
                ? frozenStatus3Text("studio.frozenStatus3.help.noSaveFailureReport", "최근 저장 실패·강등 보고 없음")
                : `${reliability.save.level} · ${reliability.save.title}`}
              {reliability.save?.detail ? (
                <span className="mt-0.5 block text-xs text-fg-3">
                  {reliability.save.detail}
                </span>
              ) : null}
            </dd>
          </div>
          <div className="flex gap-3 px-2.5 py-1.5">
            <dt className="w-36 shrink-0 text-xs text-fg-3">{bt("안전 모드", "Safe mode")}</dt>
            <dd className="min-w-0 flex-1 text-xs text-fg">
              {reliability.safeMode.active ? bt("켜짐", "On") : bt("꺼짐", "Off")}
            </dd>
          </div>
        </dl>
      )}

      <SectionHeading>{bt("지금 할 수 있는 조치", "What you can do now")}</SectionHeading>
      <ul className="space-y-2">
        {actions.map((action) => ({ ...action, ...recoveryActionCopy(bt, action) })).map((action) => (
          <li
            key={action.id}
            className={
              action.urgent
                ? "rounded-lg border border-warn/40 bg-warn/10 px-3 py-2"
                : "rounded-lg border border-line bg-card px-3 py-2"
            }
          >
            <p className="text-xs font-semibold text-fg">{action.title}</p>
            <p className="mt-0.5 text-xs leading-relaxed text-fg-3">
              {action.body}
            </p>
            {action.id === "reclaim-storage" ? (
              <button
                type="button"
                disabled={reclaiming}
                onClick={() => {
                  setReclaiming(true);
                  void reclaimStudioStorage().finally(() => setReclaiming(false));
                }}
                className="mt-1.5 inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-panel px-3 text-xs text-fg transition-colors hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-60"
              >
                <RefreshCw size={13} aria-hidden />
                {reclaiming ? bt("회수하는 중…", "Freeing up storage…") : bt("지금 공간 회수", "Free up storage now")}
              </button>
            ) : null}
          </li>
        ))}
      </ul>
      <Callout tone="info">
        {bt("복구 센터(파일 ▸ 복구 센터)는 아직 없어요. 위 조치는 모두 지금 화면에서 바로 할 수 있는 것만 적었어요.", "There is no recovery center in the File menu yet. Everything above can be done from this screen now.")}
      </Callout>
    </div>
  );
}

function BugReportPanel({
  report,
  running,
}: {
  report: StudioDiagnosticsReport | null;
  running: boolean;
}) {
  const bt = useBilingual("studio.helpCenter");
  const [copied, setCopied] = useState<"markdown" | "json" | null>(null);
  const packaged: StudioBugReportPackage | null = useMemo(() => {
    if (!report) return null;
    return buildStudioBugReportPackage({
      diagnostics: report,
      errors: readStudioErrorJournal(),
      appVersion: import.meta.env.MODE,
      href: typeof window === "undefined" ? null : window.location.href,
      locale: typeof navigator === "undefined" ? null : navigator.language,
    });
  }, [report]);

  const copy = useCallback(
    (kind: "markdown" | "json") => {
      if (!packaged) return;
      const text =
        kind === "markdown"
          ? formatStudioBugReportMarkdown(packaged, bt)
          : formatStudioBugReportJson(packaged);
      void navigator.clipboard
        ?.writeText(text)
        .then(() => setCopied(kind))
        .catch(() => setCopied(null));
    },
    [bt, packaged],
  );

  const download = useCallback(() => {
    if (!packaged) return;
    const blob = new Blob([formatStudioBugReportMarkdown(packaged, bt)], {
      type: "text/markdown;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `toonstudio-bug-report-${packaged.createdAt.replace(/[:.]/gu, "-")}.md`;
    anchor.click();
    URL.revokeObjectURL(url);
  }, [bt, packaged]);

  return (
    <div className="space-y-3 text-sm text-fg">
      <div className="grid gap-2 sm:grid-cols-2">
        <div className="rounded-lg border border-line bg-card p-3">
          <p className="text-xs font-semibold text-fg">{bt("담기는 것", "What is included")}</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-4 text-xs leading-relaxed text-fg-3">
            {STUDIO_BUG_REPORT_INCLUDED.map((row) => (
              <li key={row}>{bugReportLine(bt, row)}</li>
            ))}
          </ul>
        </div>
        <div className="rounded-lg border border-line bg-card p-3">
          <p className="text-xs font-semibold text-fg">{bt("담기지 않는 것", "What is not included")}</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-4 text-xs leading-relaxed text-fg-3">
            {STUDIO_BUG_REPORT_EXCLUDED.map((row) => (
              <li key={row}>{bugReportLine(bt, row)}</li>
            ))}
          </ul>
        </div>
      </div>

      {running || !packaged ? (
        <p className="text-xs text-fg-3">{bt("진단 값을 재고 있어요…", "Measuring…")}</p>
      ) : (
        <>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => copy("markdown")} className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-panel px-3 text-xs text-fg transition-colors hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
              <Copy size={13} aria-hidden />{bt("마크다운 복사", "Copy as Markdown")}
            </button>
            <button type="button" onClick={() => copy("json")} className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-panel px-3 text-xs text-fg transition-colors hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
              <Copy size={13} aria-hidden />{bt("JSON 복사", "Copy as JSON")}
            </button>
            <button type="button" onClick={download} className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-panel px-3 text-xs text-fg transition-colors hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
              <Download size={13} aria-hidden />{bt("파일로 저장", "Save as a file")}
            </button>
            <span role="status" aria-live="polite" className="self-center text-xs tabular-nums text-fg-3">
              {copied === null
                ? frozenStatus3Text("studio.frozenStatus3.help.bugReportSummary", { errors: packaged.errors.length, measured: packaged.diagnostics.measuredCount }, "오류 {errors}건 · 진단 {measured}항목 실측")
                : frozenStatus3Text("studio.frozenStatus3.help.copiedToClipboard", "클립보드에 복사했어요.")}
            </span>
          </div>
          <details className="rounded-lg border border-line bg-card">
            <summary className="flex min-h-11 cursor-pointer items-center px-3 py-2 text-xs text-fg">
              {bt("보낼 내용 미리 보기", "Preview what will be sent")}
            </summary>
            <pre className="max-h-[40dvh] overflow-auto whitespace-pre-wrap break-words border-t border-line px-2.5 py-2 text-xs leading-relaxed text-fg-3">
              {formatStudioBugReportMarkdown(packaged, bt)}
            </pre>
          </details>
        </>
      )}
    </div>
  );
}

/* --------------------------------------------------------------- dialog */

export function StudioHelpCenterDialog({
  open,
  section,
  toolCommandId,
  onSectionChange,
  onClose,
}: StudioHelpCenterDialogProps) {
  const bt = useBilingual("studio.helpCenter");
  const say = (ko: string, en: string, values: Readonly<Record<string, string | number>>) => formatI18nTemplate(bt(ko, en), values);
  const locale = useI18n((state) => state.lang);
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const diagnosticsActive = section === "diagnostics" || section === "bug-report";
  const diagnostics = useStudioDiagnostics(open && diagnosticsActive);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      event.preventDefault();
      onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose, open]);

  useLayoutEffect(() => {
    if (!open) return;
    dialogRef.current?.focus({ preventScroll: true });
  }, [open]);

  if (!open || typeof document === "undefined") return null;

  return createPortal(
    <div
      className={`fixed inset-0 ${STUDIO_Z_CLASS.help} flex items-center justify-center bg-scrim/45 px-4 py-[6dvh]`}
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        data-testid="studio-help-center"
        className="flex max-h-full w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-line bg-panel shadow-2xl outline-none [word-break:keep-all]"
      >
        <div className="flex items-center gap-2 border-b border-line px-3 py-2">
          <h2 id={titleId} className="min-w-0 flex-1 truncate text-sm font-semibold text-fg">
            {bt("도움말", "Help")} · {bt(PANEL_TITLE[section][0], PANEL_TITLE[section][1])}
          </h2>
          <a href="/studio/manual" target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-card px-2.5 text-xs font-medium text-fg-2 transition-colors hover:bg-raised hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
            <BookOpen size={13} aria-hidden />{bt("매뉴얼 열기", "Open the manual")}
          </a>
          {diagnosticsActive ? (
            <button type="button" onClick={diagnostics.refresh} className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-card px-2.5 text-xs text-fg-3 transition-colors hover:bg-raised hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
              <RefreshCw size={13} aria-hidden />{bt("다시 측정", "Measure again")}
            </button>
          ) : null}
          <button type="button" onClick={onClose} title={bt("닫기 (Esc)", "Close (Esc)")} className="flex size-11 min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg text-fg-3 transition-colors hover:bg-raised hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
            <X size={16} aria-hidden />
            <span className="sr-only">{bt("도움말 닫기", "Close help")}</span>
          </button>
        </div>

        <div className="flex min-h-0 flex-1 flex-col sm:flex-row">
          <nav
            aria-label={bt("도움말 구역", "Help sections")}
            className="flex shrink-0 gap-1 overflow-x-auto border-b border-line p-2 sm:w-44 sm:flex-col sm:overflow-x-visible sm:overflow-y-auto sm:border-b-0 sm:border-r"
          >
            {STUDIO_HELP_CENTER_SECTIONS.map((id) => {
              const meta = SECTION_META[id];
              const Icon = meta.icon;
              return (
                <button
                  key={id}
                  type="button"
                  aria-current={id === section ? "page" : undefined}
                  onClick={() => onSectionChange(id)}
                  className={`inline-flex min-h-11 shrink-0 items-center gap-2 rounded-lg px-2.5 text-left text-xs transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
                    id === section
                      ? "bg-raised text-fg"
                      : "text-fg-3 hover:bg-raised hover:text-fg"
                  }`}
                >
                  <Icon size={14} aria-hidden className="shrink-0" />
                  <span className="whitespace-nowrap">{bt(meta.label[0], meta.label[1])}</span>
                </button>
              );
            })}
          </nav>

          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-3">
            {section === "current-tool" ? (
              <CurrentToolPanel toolCommandId={toolCommandId} />
            ) : section === "terminology" ? (
              <TerminologyPanel emptyMessage={frozenStatus3Text("studio.frozenStatus3.help.noMatchingTerm", "맞는 용어를 찾지 못했어요.")} />
            ) : section === "recovery" ? (
              <RecoveryPanel />
            ) : section === "license" ? (
              <LicensePanel />
            ) : section === "bug-report" ? (
              <BugReportPanel report={diagnostics.report} running={diagnostics.running} />
            ) : (
              <div className="space-y-3 text-sm text-fg">
                {diagnostics.report === null ? (
                  <p className="text-xs text-fg-3">
                    {diagnostics.running
                      ? frozenStatus3Text("studio.frozenStatus3.help.measuring", "기기 능력을 측정하는 중이에요…")
                      : frozenStatus3Text("studio.frozenStatus3.help.measureFailed", "측정 결과를 만들지 못했어요. ‘다시 측정’을 눌러 주세요.")}
                  </p>
                ) : (
                  <>
                    <DiagnosticsProbeGaugeCard report={diagnostics.report} locale={locale} />
                    <Callout tone="info">
                      <span className="tabular-nums">{say("{time} 기준 실측 {measured}항목 · 확인 못 한 항목 {unmeasured}개. 확인 못 한 항목은 추정하지 않고 그대로 둬요.", "Measured at {time}: {measured} · couldn't check: {unmeasured}. Nothing is guessed.", { time: new Date(diagnostics.report.collectedAt).toLocaleString(locale), measured: diagnostics.report.measuredCount, unmeasured: diagnostics.report.unmeasuredCount })}</span>
                    </Callout>
                    <div className="flex flex-wrap gap-2">
                      <button type="button" disabled={diagnostics.adapterBusy} onClick={diagnostics.probeAdapter} className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-card px-3 text-xs text-fg transition-colors hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-60">
                        <Stethoscope size={13} aria-hidden />
                        {diagnostics.adapterBusy ? bt("어댑터 조회 중…", "Looking up the GPU…") : bt("GPU 어댑터 신원 조회(약 4MB 내려받음)", "Look up the GPU name (downloads about 4 MB)")}
                      </button>
                      <button type="button" onClick={() => { void copyStudioText(formatStudioDiagnosticsText(diagnostics.report as StudioDiagnosticsReport, bt)); }} className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-card px-3 text-xs text-fg transition-colors hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
                        <Copy size={13} aria-hidden />{bt("진단 복사", "Copy the results")}
                      </button>
                    </div>
                    <DiagnosticsReportView report={diagnostics.report} />
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
