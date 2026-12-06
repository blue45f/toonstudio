/**
 * StoryboardVoiceAndCliffhangerBadges.tsx
 *
 * StudioStoryboardCanvasBalloonPreview 헤더에 표시되는 실시간 컷별 대사 음성 리허설 배지,
 * 엔딩 컷 클리프행어 견인력 배지 및 타임코드 .srt 큐시트 저장 버튼.
 */
import { useMemo } from "react";
import { Volume2 } from "lucide-react";

import { auditStoryboardCliffhangerPull } from "./fresh-ideas-cliffhanger-pull-audit";
import { deidentifyInternalDraftText } from "./fresh-ideas-quality-ecosystem";
import type { FreshIdeasThreeCutStoryboardPacket } from "./fresh-ideas-storyboard-seed-packet";
import { evaluateStoryboardVoiceRehearsal } from "./fresh-ideas-voice-rehearsal-meter";

const MOTION_BTN =
  "transition-[background-color,border-color,color,opacity,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none";

export interface StoryboardVoiceAndCliffhangerBadgesProps {
  readonly disabled?: boolean;
  readonly packet: FreshIdeasThreeCutStoryboardPacket;
  readonly privacyMaskEnabled?: boolean;
  readonly onDownloadFile: (filename: string, content: string, mimeType: string) => void;
}

export function StoryboardVoiceAndCliffhangerBadges({
  disabled = false,
  packet,
  privacyMaskEnabled = false,
  onDownloadFile,
}: StoryboardVoiceAndCliffhangerBadgesProps) {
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
    </>
  );
}
