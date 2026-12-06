/**
 * StoryboardVoiceAndCliffhangerBadges.tsx
 *
 * StudioStoryboardCanvasBalloonPreview 헤더에 표시되는 실시간 컷별 대사 음성 리허설 배지,
 * 엔딩 컷 클리프행어 견인력 배지, 타임코드 .srt 큐시트 저장 및 1클릭 호흡·클리프행어 자동 보강(+ 복원) 컨트롤.
 */
import { useMemo, useState } from "react";
import { RotateCcw, SlidersHorizontal, Volume2 } from "lucide-react";

import { auditStoryboardCliffhangerPull } from "./fresh-ideas-cliffhanger-pull-audit";
import { deidentifyInternalDraftText } from "./fresh-ideas-quality-ecosystem";
import { sharpenStoryboardPacingAndCliffhanger } from "./fresh-ideas-series-arc-and-sharpen";
import type { FreshIdeasThreeCutStoryboardPacket } from "./fresh-ideas-storyboard-seed-packet";
import { evaluateStoryboardVoiceRehearsal } from "./fresh-ideas-voice-rehearsal-meter";

const MOTION_BTN =
  "transition-[background-color,border-color,color,opacity,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none";

export interface StoryboardVoiceAndCliffhangerBadgesProps {
  readonly disabled?: boolean;
  readonly packet: FreshIdeasThreeCutStoryboardPacket;
  readonly privacyMaskEnabled?: boolean;
  readonly onDownloadFile: (filename: string, content: string, mimeType: string) => void;
  readonly onReplaceStoryboardPacket?: (
    nextPacket: FreshIdeasThreeCutStoryboardPacket,
    noticeKo?: string,
  ) => void;
}

export function StoryboardVoiceAndCliffhangerBadges({
  disabled = false,
  packet,
  privacyMaskEnabled = false,
  onDownloadFile,
  onReplaceStoryboardPacket,
}: StoryboardVoiceAndCliffhangerBadgesProps) {
  const [undoSnapshot, setUndoSnapshot] = useState<{
    readonly packetId: string;
    readonly previousPacket: FreshIdeasThreeCutStoryboardPacket;
  } | null>(null);

  const voiceRehearsal = useMemo(
    () =>
      evaluateStoryboardVoiceRehearsal(
        packet.cuts,
        privacyMaskEnabled ? deidentifyInternalDraftText : (raw) => raw,
      ),
    [packet.cuts, privacyMaskEnabled],
  );

  const cliffhangerAudit = useMemo(
    () =>
      auditStoryboardCliffhangerPull(
        packet,
        privacyMaskEnabled ? deidentifyInternalDraftText : (raw) => raw,
      ),
    [packet, privacyMaskEnabled],
  );

  const activeUndo = undoSnapshot?.packetId === packet.packetId ? undoSnapshot.previousPacket : null;
  const needsSharpen =
    !voiceRehearsal.allSingleBreathPassed || cliffhangerAudit.gradeId !== "strong-pull";

  const handleAutoSharpen = () => {
    if (!onReplaceStoryboardPacket) return;
    const result = sharpenStoryboardPacingAndCliffhanger(packet);
    if (result.changedCutNumbers.length > 0) {
      setUndoSnapshot({ packetId: packet.packetId, previousPacket: packet });
      onReplaceStoryboardPacket(result.packet, result.summaryNoticeKo);
    }
  };

  const handleUndoSharpen = () => {
    if (!activeUndo || !onReplaceStoryboardPacket) return;
    setUndoSnapshot(null);
    onReplaceStoryboardPacket(activeUndo, "자동 보강 이전 대사·구도로 복원했어요.");
  };

  return (
    <>
      <span
        data-testid="fresh-ideas-mode-a-voice-summary"
        className={`rounded border px-2 py-0.5 font-mono text-xs tabular-nums ${
          voiceRehearsal.allSingleBreathPassed
            ? "border-line bg-panel text-fg-2"
            : "border-warn/40 bg-warn/10 text-warn"
        }`}
      >
        {voiceRehearsal.summaryBadgeKo}
      </span>
      <span
        data-testid="fresh-ideas-mode-a-cliffhanger-summary"
        title={cliffhangerAudit.rewritePrescriptionKo}
        className={`rounded border px-2 py-0.5 font-mono text-xs tabular-nums ${
          cliffhangerAudit.gradeId === "exposition-heavy"
            ? "border-warn/40 bg-warn/10 text-warn"
            : cliffhangerAudit.gradeId === "strong-pull"
              ? "border-good/40 bg-good/10 text-good"
              : "border-line bg-panel text-fg-2"
        }`}
      >
        {cliffhangerAudit.summaryBadgeKo}
      </span>
      <button
        type="button"
        disabled={disabled}
        data-testid="fresh-ideas-mode-a-download-voice-srt-btn"
        onClick={() => {
          onDownloadFile(
            `voice-rehearsal-${packet.packetId}.srt`,
            voiceRehearsal.rehearsalSrtKo,
            "text/plain;charset=utf-8",
          );
        }}
        className={`inline-flex min-h-11 items-center gap-1 rounded-lg border border-line bg-panel px-2.5 py-1 font-sans text-xs text-fg-2 hover:bg-raised ${MOTION_BTN}`}
      >
        <Volume2 size={12} strokeWidth={1.5} className="shrink-0 text-accent" aria-hidden />
        <span>보이스 .srt 저장</span>
      </button>
      {onReplaceStoryboardPacket && !privacyMaskEnabled && needsSharpen && (
        <button
          type="button"
          disabled={disabled}
          data-testid="fresh-ideas-mode-a-auto-sharpen-btn"
          onClick={handleAutoSharpen}
          className={`inline-flex min-h-11 items-center gap-1 rounded-lg border border-accent bg-raised px-2.5 py-1 font-sans text-xs font-medium text-fg hover:bg-panel ${MOTION_BTN}`}
        >
          <SlidersHorizontal size={12} strokeWidth={1.5} className="shrink-0 text-accent" aria-hidden />
          <span>호흡·엔딩 자동 보강</span>
        </button>
      )}
      {onReplaceStoryboardPacket && !privacyMaskEnabled && activeUndo && (
        <button
          type="button"
          disabled={disabled}
          data-testid="fresh-ideas-mode-a-undo-sharpen-btn"
          onClick={handleUndoSharpen}
          className={`inline-flex min-h-11 items-center gap-1 rounded-lg border border-line bg-panel px-2.5 py-1 font-sans text-xs text-fg-2 hover:bg-raised ${MOTION_BTN}`}
        >
          <RotateCcw size={12} strokeWidth={1.5} className="shrink-0" aria-hidden />
          <span>보강 전 복원</span>
        </button>
      )}
    </>
  );
}
