import { AlertTriangle, CheckCircle2, CloudOff, Loader2, X } from "lucide-react";
import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react";

import { EMPTY_STUDIO_SAVE_SYNC_SIGNALS, type StudioSaveSyncSignalStore } from "../workspace/save-sync-signals";
import type { StudioWorkMode } from "../project/work-mode";
import { STUDIO_FIVE_WORKFLOW_STAGES, deriveStudioSaveProof, stageIdForWorkMode } from "./studio-save-proof";

export interface StudioStageLensProps {
  readonly workMode: StudioWorkMode;
  readonly locale?: string;
  readonly isDrawingStroke?: boolean;
  readonly saveSyncStore?: StudioSaveSyncSignalStore;
  readonly saving?: boolean;
  readonly readOnly?: boolean;
  readonly rejectedStrokeCount?: number;
  readonly onSelectWorkMode: (mode: StudioWorkMode) => void;
  readonly onRequestSave?: () => void;
}

/**
 * 5단계 제작 나침반(Stage-Lens)과 정직한 저장 증빙 칩 팝오버.
 * 단계 전환 시 문서 ID/오픈 상태를 유지하며, 내부 저장소 용어를 노출하지 않는다.
 */
export function StudioStageLens({
  workMode,
  locale = "ko",
  isDrawingStroke = false,
  saveSyncStore,
  saving = false,
  readOnly = false,
  rejectedStrokeCount = 0,
  onSelectWorkMode,
  onRequestSave,
}: StudioStageLensProps) {
  const isKo = locale.startsWith("ko");
  const activeStageId = stageIdForWorkMode(workMode);
  const [proofOpen, setProofOpen] = useState(false);
  const popoverId = useId();
  const proofWrapRef = useRef<HTMLDivElement | null>(null);
  const proofChipRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!proofOpen || typeof window === "undefined") return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      setProofOpen(false);
      proofChipRef.current?.focus();
    };
    const onPointerDown = (event: PointerEvent) => {
      const wrap = proofWrapRef.current;
      if (!wrap || !(event.target instanceof Node) || wrap.contains(event.target)) return;
      setProofOpen(false);
    };
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("pointerdown", onPointerDown, true);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("pointerdown", onPointerDown, true);
    };
  }, [proofOpen]);

  const signals = useSyncExternalStore(
    saveSyncStore ? saveSyncStore.subscribe : () => () => undefined,
    saveSyncStore ? saveSyncStore.getSignals : () => EMPTY_STUDIO_SAVE_SYNC_SIGNALS,
    saveSyncStore ? saveSyncStore.getSignals : () => EMPTY_STUDIO_SAVE_SYNC_SIGNALS,
  );

  const proof = deriveStudioSaveProof(signals, { saving, readOnly, rejectedStrokeCount, locale });

  const renderStatusIcon = () => {
    if (proof.state === "local-saved") return <CheckCircle2 size={14} aria-hidden="true" />;
    if (proof.state === "offline-queued") return <CloudOff size={14} aria-hidden="true" />;
    if (proof.state === "saving") return <Loader2 size={14} aria-hidden="true" />;
    return <AlertTriangle size={14} aria-hidden="true" />;
  };

  return (
    <div className="relative inline-flex h-11 max-h-11 items-center gap-1" data-studio-stage-lens-wrap="true">
      <nav aria-label={isKo ? "5단계 작업 흐름" : "5-stage workflow"} className="studio-stage-lens">
        {STUDIO_FIVE_WORKFLOW_STAGES.map((step) => {
          const isCurrent = step.id === activeStageId;
          const label = isKo ? step.labelKo : step.labelEn;
          return (
            <button
              key={step.id}
              type="button"
              aria-current={isCurrent ? "step" : undefined}
              data-studio-stage-step={step.id}
              data-tooltip={label}
              disabled={isDrawingStroke}
              onClick={() => onSelectWorkMode(step.workMode)}
              className="studio-stage-lens-step"
            >
              <span className="tabular-nums opacity-75">{step.code}</span>
              <span>{label}</span>
            </button>
          );
        })}
      </nav>

      <div ref={proofWrapRef} className="relative inline-flex h-11 max-h-11 items-center">
        <button
          ref={proofChipRef}
          type="button"
          aria-expanded={proofOpen}
          aria-controls={proofOpen ? popoverId : undefined}
          data-studio-save-proof-chip="true"
          data-tooltip={proof.chipLabel}
          data-save-state={proof.state}
          onClick={() => setProofOpen((prev) => !prev)}
          className="studio-save-proof-chip"
        >
          {renderStatusIcon()}
          <span>{proof.chipLabel}</span>
        </button>

        {proofOpen ? (
          <div
            id={popoverId}
            role="dialog"
            aria-label={isKo ? "저장 상태 안내" : "Save status details"}
            data-studio-save-proof-popover="true"
            className="absolute right-0 top-[calc(100%+0.375rem)] z-[70] w-72 rounded-xl border border-line bg-panel p-3 text-xs text-fg shadow-md [word-break:keep-all]"
          >
            <div className="flex items-start justify-between gap-2">
              <p className="font-semibold text-fg leading-5 pt-2">{proof.chipLabel}</p>
              <button
                type="button"
                aria-label={isKo ? "저장 상태 안내 닫기" : "Close save status details"}
                data-studio-save-proof-close="true"
                onClick={() => {
                  setProofOpen(false);
                  proofChipRef.current?.focus();
                }}
                className="studio-action-btn -mr-1 -mt-1 shrink-0 border-0 bg-transparent text-fg-2 hover:bg-raised hover:text-fg"
              >
                <X size={16} aria-hidden="true" />
              </button>
            </div>
            <p className="mt-1 text-fg-2 leading-5">{proof.detailMessage}</p>
            {proof.lastSavedTimeLabel ? (
              <p className="mt-1.5 text-fg-2 tabular-nums">
                {isKo ? `마지막 확인 · ${proof.lastSavedTimeLabel}` : `Last verified ${proof.lastSavedTimeLabel}`}
              </p>
            ) : null}
            {onRequestSave ? (
              <div className="mt-2.5 flex justify-end">
                <button
                  type="button"
                  disabled={saving || readOnly}
                  onClick={() => {
                    onRequestSave();
                    setProofOpen(false);
                    proofChipRef.current?.focus();
                  }}
                  className="studio-action-btn px-3"
                >
                  {isKo ? "지금 저장" : "Save now"}
                </button>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}
