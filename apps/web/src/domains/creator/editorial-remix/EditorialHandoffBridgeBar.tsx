import { CalendarClock, Compass, Film, X } from "lucide-react";
import { memo } from "react";

import type {
  FreshIdeasCrossSurfaceBridgeEnvelope,
  MotionToFreshIdeasHandoffPacket,
  PaceToFreshIdeasHandoffPacket,
  SparkToFreshIdeasHandoffPacket,
} from "./pacing/spark-pace-motion-bridge";

const MOTION_BTN =
  "transition-[background-color,border-color,color,opacity,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none";

export const FreshIdeasCrossSurfaceBridgeBar = memo(function FreshIdeasCrossSurfaceBridgeBar({
  disabled = false,
  envelope,
  onImportSpark,
  onDismissSpark,
  onImportPace,
  onDismissPace,
  onImportMotion,
  onDismissMotion,
}: {
  readonly disabled?: boolean;
  readonly envelope: FreshIdeasCrossSurfaceBridgeEnvelope;
  readonly onImportSpark: (packet: SparkToFreshIdeasHandoffPacket) => void;
  readonly onDismissSpark: () => void;
  readonly onImportPace: (packet: PaceToFreshIdeasHandoffPacket) => void;
  readonly onDismissPace: () => void;
  readonly onImportMotion?: (packet: MotionToFreshIdeasHandoffPacket) => void;
  readonly onDismissMotion?: () => void;
}) {
  const motionHandoff = envelope.motionHandoff;
  const hasMotion = Boolean(motionHandoff && onImportMotion);
  if (!envelope.sparkHandoff && !envelope.paceHandoff && !hasMotion) return null;

  return (
    <div
      data-testid="fresh-ideas-inbound-bridge-banner"
      className="flex flex-col gap-2 rounded-lg border border-accent/50 bg-panel p-2.5"
    >
      {envelope.sparkHandoff && (
        <div
          data-testid="fresh-ideas-inbound-spark-row"
          className="flex flex-wrap items-center justify-between gap-2"
        >
          <div className="flex min-w-0 flex-1 items-center gap-2 text-xs text-fg-2">
            <Compass size={14} strokeWidth={1.5} className="shrink-0 text-accent" aria-hidden />
            <span className="truncate">
              챌린지 스파크 수신: <strong className="text-fg">{envelope.sparkHandoff.challengeTitle}</strong> ·{" "}
              {envelope.sparkHandoff.moodLabelKo} ({envelope.sparkHandoff.cameraLabelKo})
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={disabled}
              data-testid="fresh-ideas-import-spark-btn"
              onClick={() => onImportSpark(envelope.sparkHandoff!)}
              className={`min-h-11 rounded-lg border border-accent bg-raised px-3 py-1.5 text-xs font-medium text-fg ${MOTION_BTN}`}
            >
              챌린지 3컷 스파크 불러오기
            </button>
            <button
              type="button"
              disabled={disabled}
              aria-label="챌린지 스파크 수신 알림 닫기"
              data-testid="fresh-ideas-dismiss-spark-btn"
              onClick={onDismissSpark}
              className={`inline-flex size-11 items-center justify-center rounded-lg border border-line bg-card text-fg-3 hover:bg-raised ${MOTION_BTN}`}
            >
              <X size={13} strokeWidth={1.5} aria-hidden />
            </button>
          </div>
        </div>
      )}

      {envelope.paceHandoff && (
        <div
          data-testid="fresh-ideas-inbound-pace-row"
          className="flex flex-wrap items-center justify-between gap-2"
        >
          <div className="flex min-w-0 flex-1 items-center gap-2 text-xs text-fg-2">
            <CalendarClock size={14} strokeWidth={1.5} className="shrink-0 text-accent" aria-hidden />
            <span className="truncate">{envelope.paceHandoff.prescriptionKo}</span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={disabled}
              data-testid="fresh-ideas-import-pace-btn"
              onClick={() => onImportPace(envelope.paceHandoff!)}
              className={`min-h-11 rounded-lg border border-accent bg-raised px-3 py-1.5 text-xs font-medium text-fg ${MOTION_BTN}`}
            >
              연재 마감 페이스 시드 불러오기
            </button>
            <button
              type="button"
              disabled={disabled}
              aria-label="연재 페이스 시드 수신 알림 닫기"
              data-testid="fresh-ideas-dismiss-pace-btn"
              onClick={onDismissPace}
              className={`inline-flex size-11 items-center justify-center rounded-lg border border-line bg-card text-fg-3 hover:bg-raised ${MOTION_BTN}`}
            >
              <X size={13} strokeWidth={1.5} aria-hidden />
            </button>
          </div>
        </div>
      )}

      {motionHandoff && onImportMotion && (
        <div
          data-testid="fresh-ideas-inbound-motion-row"
          className="flex flex-wrap items-center justify-between gap-2"
        >
          <div className="flex min-w-0 flex-1 items-center gap-2 text-xs text-fg-2">
            <Film size={14} strokeWidth={1.5} className="shrink-0 text-accent" aria-hidden />
            <span className="truncate">{motionHandoff.prescriptionKo}</span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={disabled}
              data-testid="fresh-ideas-import-motion-btn"
              onClick={() => onImportMotion(motionHandoff)}
              className={`min-h-11 rounded-lg border border-accent bg-raised px-3 py-1.5 text-xs font-medium text-fg ${MOTION_BTN}`}
            >
              모션 회차 리믹스·홍보 시드 불러오기
            </button>
            <button
              type="button"
              disabled={disabled}
              aria-label="모션 회차 수신 알림 닫기"
              data-testid="fresh-ideas-dismiss-motion-btn"
              onClick={() => onDismissMotion?.()}
              className={`inline-flex size-11 items-center justify-center rounded-lg border border-line bg-card text-fg-3 hover:bg-raised ${MOTION_BTN}`}
            >
              <X size={13} strokeWidth={1.5} aria-hidden />
            </button>
          </div>
        </div>
      )}
    </div>
  );
});
