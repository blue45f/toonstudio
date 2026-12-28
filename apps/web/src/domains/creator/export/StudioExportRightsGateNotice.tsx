import { AlertTriangle, Info, ShieldAlert } from "lucide-react";

import type { ExportRightsGateMode, ExportRightsGateResult } from "./studio-export-rights-gate";

export interface ExportMetadataEmbedNotice {
  readonly embedded: boolean;
  readonly warningKo?: string | null;
}

export interface StudioExportRightsGateNoticeProps {
  readonly gate?: ExportRightsGateResult | null;
  readonly gateId?: string;
  readonly mode?: ExportRightsGateMode;
  readonly canSwitchMode?: boolean;
  readonly onModeChange?: (mode: ExportRightsGateMode) => void;
  readonly personalBackupAcknowledged?: boolean;
  readonly onPersonalBackupAcknowledgeChange?: (acknowledged: boolean) => void;
  readonly metadataEmbedNotice?: ExportMetadataEmbedNotice | null;
  readonly className?: string;
}

/**
 * 내보내기 주 행동 줄 상단에 붙는 경량 권리 차단·개인 백업 명시 확인 안내.
 * - commercial 차단: 사유 목록과 교체 안내 표시(자동 우회 불가)
 * - personal-backup override: 명시 확인 체크박스 없이는 저장 불가
 * - 메타데이터 0건 / PNG 청크 삽입 실패: 통과로 포장하지 않고 사실을 그대로 알린다.
 */
export function StudioExportRightsGateNotice({
  gate,
  gateId,
  mode,
  canSwitchMode = false,
  onModeChange,
  personalBackupAcknowledged = false,
  onPersonalBackupAcknowledgeChange,
  metadataEmbedNotice,
  className,
}: StudioExportRightsGateNoticeProps) {
  const showEmbedWarning = Boolean(metadataEmbedNotice && !metadataEmbedNotice.embedded);
  const showBlocked = gate?.decision === "block";
  const showOverride = gate?.decision === "require-override";
  const showEmpty = gate?.decision === "allow" && gate.metadataStatus === "empty" && Boolean(gate.emptyNoticeKo);
  const activeMode: ExportRightsGateMode = mode ?? gate?.mode ?? "commercial";
  const showModeSwitch = Boolean(canSwitchMode && onModeChange && (showBlocked || showOverride));

  if (!showBlocked && !showOverride && !showEmpty && !showEmbedWarning) {
    return null;
  }

  const modeSwitch = showModeSwitch && onModeChange ? (
    <div
      role="group"
      aria-label="권리 점검 목적 선택"
      data-testid="export-rights-gate-mode-switch"
      className="mt-2 grid grid-cols-2 gap-1.5"
    >
      <button
        type="button"
        data-testid="export-rights-gate-mode-commercial"
        aria-pressed={activeMode === "commercial"}
        onClick={() => onModeChange("commercial")}
        className={
          activeMode === "commercial"
            ? "min-h-11 rounded-md border border-accent bg-accent-soft px-2.5 text-xs font-semibold text-accent transition-colors motion-reduce:transition-none [word-break:keep-all]"
            : "min-h-11 rounded-md border border-line bg-panel px-2.5 text-xs font-medium text-fg-2 transition-colors hover:border-line-strong hover:text-fg motion-reduce:transition-none [word-break:keep-all]"
        }
      >
        상업 출고 점검
      </button>
      <button
        type="button"
        data-testid="export-rights-gate-mode-personal-backup"
        aria-pressed={activeMode === "personal-backup"}
        onClick={() => onModeChange("personal-backup")}
        className={
          activeMode === "personal-backup"
            ? "min-h-11 rounded-md border border-accent bg-accent-soft px-2.5 text-xs font-semibold text-accent transition-colors motion-reduce:transition-none [word-break:keep-all]"
            : "min-h-11 rounded-md border border-line bg-panel px-2.5 text-xs font-medium text-fg-2 transition-colors hover:border-line-strong hover:text-fg motion-reduce:transition-none [word-break:keep-all]"
        }
      >
        개인 백업
      </button>
    </div>
  ) : null;

  return (
    <div className={className ? `space-y-2 ${className}` : "space-y-2"}>
      {showBlocked && gate ? (
        <div
          id={gateId}
          role="alert"
          data-testid="export-rights-gate-blocked"
          className="rounded-lg border border-bad/40 bg-bad/10 px-3 py-2.5 text-xs text-fg [word-break:keep-all]"
        >
          <p className="flex items-start gap-2 font-semibold text-bad">
            <ShieldAlert size={15} aria-hidden className="mt-0.5 shrink-0" />
            <span>{gate.summaryKo}</span>
          </p>
          {gate.blockedItems.length > 0 ? (
            <ul className="mt-2 space-y-1 border-t border-bad/25 pt-2 text-fg-2" aria-label="출고 차단 소재 목록">
              {gate.blockedItems.map((item) => (
                <li key={item.assetId} className="leading-snug">
                  <strong className="text-fg">{item.name}</strong> ({item.licenseCode}) — {item.reasonsKo.join(" · ")}
                </li>
              ))}
            </ul>
          ) : null}
          {modeSwitch}
        </div>
      ) : null}

      {showOverride && gate ? (
        <div
          id={gateId}
          role="region"
          aria-label="개인 백업 권리 확인"
          data-testid="export-rights-gate-override"
          className="rounded-lg border border-warn/40 bg-warn/10 px-3 py-2.5 text-xs text-fg [word-break:keep-all]"
        >
          <p className="flex items-start gap-2 font-semibold text-fg">
            <AlertTriangle size={15} aria-hidden className="mt-0.5 shrink-0 text-warn" />
            <span>{gate.summaryKo}</span>
          </p>
          {gate.blockedItems.length > 0 ? (
            <ul className="mt-2 space-y-1 border-t border-warn/25 pt-2 text-fg-2" aria-label="확인 필요 소재 목록">
              {gate.blockedItems.map((item) => (
                <li key={item.assetId} className="leading-snug">
                  <strong className="text-fg">{item.name}</strong> ({item.licenseCode}) — {item.reasonsKo.join(" · ")}
                </li>
              ))}
            </ul>
          ) : null}
          {modeSwitch}
          <label
            data-testid="export-rights-gate-ack-label"
            className="mt-2 flex min-h-11 cursor-pointer items-center gap-2.5 rounded-md border border-line bg-panel px-2.5 py-2 text-xs font-medium text-fg focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-accent"
          >
            <input
              type="checkbox"
              data-testid="export-rights-gate-ack-checkbox"
              checked={personalBackupAcknowledged}
              onChange={(event) => onPersonalBackupAcknowledgeChange?.(event.target.checked)}
              className="h-4 w-4 shrink-0 accent-accent"
            />
            <span className="leading-snug">{gate.acknowledgementLabelKo}</span>
          </label>
        </div>
      ) : null}

      {showEmpty && gate?.emptyNoticeKo ? (
        <p
          id={gateId}
          role="status"
          data-testid="export-rights-gate-empty"
          className="flex items-start gap-2 rounded-lg border border-line bg-surface-2 px-3 py-2 text-xs text-fg-2 [word-break:keep-all]"
        >
          <Info size={14} aria-hidden className="mt-0.5 shrink-0 text-fg-2" />
          <span>{gate.emptyNoticeKo}</span>
        </p>
      ) : null}

      {showEmbedWarning ? (
        <p
          role="status"
          data-testid="export-metadata-embed-warning"
          className="flex items-start gap-2 rounded-lg border border-warn/40 bg-warn/10 px-3 py-2 text-xs text-fg [word-break:keep-all]"
        >
          <AlertTriangle size={14} aria-hidden className="mt-0.5 shrink-0 text-warn" />
          <span>
            {metadataEmbedNotice?.warningKo
              || "보조 권리·출처 메타데이터를 파일에 심지 못했어요. 출처·라이선스 확인서를 따로 보관해 주세요."}
          </span>
        </p>
      ) : null}
    </div>
  );
}
