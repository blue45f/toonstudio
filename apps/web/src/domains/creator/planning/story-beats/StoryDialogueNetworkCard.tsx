/**
 * 등장인물 대사 관계망(점유율 · 연결 중심성) · 관계 방향별(A -> B) 존댓말/반말 화계 이탈 자동 교정 및
 * 성우 대본 리딩·영상 프로덕션 표준 `.fountain` 시나리오 내보내기 카드.
 */
import { FileText, MessageCircleWarning, Users } from "lucide-react";
import { useMemo } from "react";
import type { PlotrDocumentState } from "./story-beat-types";
import {
  analyzeCharacterDialogueNetwork,
  buildEpisodeFountainScreenplay,
  harmonizePairwiseKoreanRegisterDrifts,
} from "./story-character-dialogue-network";
import { triggerStoryTextDownload } from "./story-motion-and-layered-export";

export interface StoryDialogueNetworkCardProps {
  readonly document: PlotrDocumentState;
  readonly disabled?: boolean;
  readonly onUpdateDocument: (
    updater: (prev: PlotrDocumentState) => PlotrDocumentState,
    noticeKo?: string,
  ) => boolean | void | Promise<boolean | void>;
}

const BTN =
  "plotr-btn-tactile inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border px-3 text-xs font-semibold [word-break:keep-all] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-40";

export function StoryDialogueNetworkCard({
  document: storyDoc,
  disabled = false,
  onUpdateDocument,
}: StoryDialogueNetworkCardProps) {
  const report = useMemo(() => analyzeCharacterDialogueNetwork(storyDoc), [storyDoc]);

  if (storyDoc.cuts.length === 0) return null;

  const driftCount = report.registerDriftFindings.length;

  const handleHarmonizeRegisters = () => {
    if (disabled || driftCount === 0) return;
    onUpdateDocument(
      (prev) => harmonizePairwiseKoreanRegisterDrifts(prev).nextDocument,
      `등장인물 관계 방향별 말투(존댓말↔반말) 이탈 ${driftCount}건을 평소 화계에 맞춰 정돈했어요.`,
    );
  };

  const handleExportFountain = () => {
    if (disabled) return;
    const fountain = buildEpisodeFountainScreenplay(
      storyDoc.title,
      storyDoc.cuts,
      storyDoc.scenes,
    );
    const safeName = (storyDoc.title.trim() || "story-episode").replace(
      /[^가-힣A-Za-z0-9_-]+/gu,
      "-",
    );
    triggerStoryTextDownload(
      `${safeName}-screenplay.fountain`,
      fountain,
      "text/plain;charset=utf-8",
    );
  };

  return (
    <div
      data-testid="story-dialogue-network-card"
      className="space-y-2 rounded-lg border border-line bg-card p-2.5 text-xs [word-break:keep-all]"
    >
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <span className="inline-flex items-center gap-1 font-bold text-fg">
          <Users className="size-3.5 text-accent" aria-hidden="true" />
          <span>인물 대사 관계망 · 존댓말/반말 일관성</span>
        </span>
        <span
          data-testid="story-dialogue-register-badge"
          className={`font-semibold tabular-nums ${driftCount > 0 ? "text-warn" : "text-good"}`}
        >
          {driftCount > 0 ? `화계 이탈 ${driftCount}건` : "관계별 화계 일관"}
        </span>
      </div>

      <p className="text-fg-2">{report.summaryKo}</p>

      {report.characters.length > 0 ? (
        <div className="flex flex-wrap gap-1.5 tabular-nums">
          {report.characters.slice(0, 4).map((ch) => (
            <span
              key={ch.name}
              className="rounded border border-line bg-panel px-2 py-0.5 text-fg-2"
            >
              <strong className="text-fg">{ch.name}</strong> {ch.sharePct}% ({ch.utteranceCount}회)
            </span>
          ))}
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-1.5">
        {driftCount > 0 ? (
          <button
            type="button"
            data-testid="story-harmonize-register-drift-btn"
            disabled={disabled}
            onClick={handleHarmonizeRegisters}
            className={`${BTN} border-accent/50 bg-accent-soft text-accent`}
          >
            <MessageCircleWarning className="size-3.5" aria-hidden="true" />
            <span>관계별 존댓말·반말 자동 정합 ({driftCount}건)</span>
          </button>
        ) : null}
        <button
          type="button"
          data-testid="story-export-fountain-screenplay-btn"
          disabled={disabled}
          onClick={handleExportFountain}
          className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
        >
          <FileText className="size-3.5 text-accent" aria-hidden="true" />
          <span>시나리오(.fountain)</span>
        </button>
      </div>
    </div>
  );
}
