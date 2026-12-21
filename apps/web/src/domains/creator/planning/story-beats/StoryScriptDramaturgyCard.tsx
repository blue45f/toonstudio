/**
 * 대본 입력창 하단 실시간 드라마투르기 게이지(초반 훅 몰입도 · 대사:지문 황금비 · 권장 컷 수),
 * 한국어 음절·모라(받침 하중) 정독 호흡·과밀 말풍선 분할 및 1클릭 Show-Don't-Tell `[컷 N]` 구조화 카드.
 */
import { Activity, Clapperboard, Download, Scissors } from "lucide-react";
import { useMemo } from "react";
import type { PlotrOutputFormat } from "./story-beat-types";
import {
  analyzeKoreanReadabilityAndExposition,
  exportKoreanReadingPaceCueMarkdown,
  splitOverloadedDialogueIntoVisualBeats,
} from "./story-korean-readability-tempo-solver";
import { triggerStoryTextDownload } from "./story-motion-and-layered-export";
import {
  analyzeRawScriptDramaturgy,
  transformProseToVisualCutScript,
} from "./story-script-dramaturgy-analyzer";

export interface StoryScriptDramaturgyCardProps {
  readonly rawScript: string;
  readonly format: PlotrOutputFormat;
  readonly disabled?: boolean;
  readonly onApplyStructuredScript: (nextScript: string, noticeKo: string) => void;
}

const BTN =
  "plotr-btn-tactile inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border px-3 text-xs font-semibold [word-break:keep-all] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-40";

export function StoryScriptDramaturgyCard({
  rawScript,
  format,
  disabled = false,
  onApplyStructuredScript,
}: StoryScriptDramaturgyCardProps) {
  const report = useMemo(
    () => analyzeRawScriptDramaturgy(rawScript, format),
    [rawScript, format],
  );
  const readability = useMemo(
    () => analyzeKoreanReadabilityAndExposition(rawScript, format),
    [rawScript, format],
  );

  if (report.balanceStatus === "empty") return null;

  const needsVisualStructuring =
    report.explicitCutMarkerCount === 0 || report.abstractEmotionMatches.length > 0;
  const hasBalloonOverload =
    readability.overloadedBalloonCount > 0 || readability.expositionDumpCount > 0;

  const handleTransform = () => {
    if (disabled) return;
    const res = transformProseToVisualCutScript(rawScript);
    if (!res.transformedScript.trim() || res.transformedScript === rawScript.trim()) return;
    const emotionNote =
      res.convertedEmotionCount > 0
        ? ` · 추상 감정어 ${res.convertedEmotionCount}곳을 시각 행동 지문으로 구체화`
        : "";
    onApplyStructuredScript(
      res.transformedScript,
      `원고를 ${res.cutCount}컷 시각 연출 대본([컷 1..${res.cutCount}])으로 구조화했어요(대사 원문 보존${emotionNote}).`,
    );
  };

  const handleSplitOverloadedDialogue = () => {
    if (disabled) return;
    const res = splitOverloadedDialogueIntoVisualBeats(rawScript, format);
    if (res.splitTurnCount === 0 || res.transformedScript.trim() === rawScript.trim()) return;
    onApplyStructuredScript(
      res.transformedScript,
      `과밀 말풍선·설명형 독백 ${res.splitTurnCount}곳을 대사 원문 100% 보존 조건으로 나누고 시각 리액션 비트 ${res.insertedBeatCount}개를 삽입했어요.`,
    );
  };

  const handleExportReadingPaceMd = () => {
    if (disabled || readability.totalSyllables === 0) return;
    const md = exportKoreanReadingPaceCueMarkdown("회차 대본", rawScript, format);
    triggerStoryTextDownload(
      `script-reading-pace-${format}.md`,
      md,
      "text/markdown;charset=utf-8",
    );
  };

  return (
    <div
      data-testid="story-script-dramaturgy-card"
      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-panel px-3 py-2 text-xs [word-break:keep-all]"
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1 font-bold text-fg">
          <Clapperboard className="size-3.5 text-accent" aria-hidden="true" />
          <span>드라마투르기 진단</span>
        </span>
        <span
          data-testid="story-dramaturgy-hook-badge"
          className="rounded-md border border-accent/40 bg-accent-soft px-2 py-0.5 font-semibold text-accent tabular-nums"
        >
          초반 훅 {report.hookRetentionScore}점
        </span>
        <span
          data-testid="story-dramaturgy-cut-range"
          className="rounded-md border border-line bg-card px-2 py-0.5 text-fg-2 tabular-nums"
        >
          권장 {report.recommendedCutRange[0]}~{report.recommendedCutRange[1]}컷 · 대사{" "}
          {Math.round(report.dialogueRatio * 100)}%
        </span>
        <span
          data-testid="story-readability-tempo-badge"
          className={`rounded-md border px-2 py-0.5 font-semibold tabular-nums ${
            hasBalloonOverload
              ? "border-warn/45 bg-warn/10 text-warn"
              : "border-good/45 bg-good/10 text-good"
          }`}
        >
          정독 호흡 {readability.estimatedReadDurationSec}초 · 가독성{" "}
          {readability.cognitiveEaseScore}점
          {hasBalloonOverload
            ? ` (과밀 ${readability.overloadedBalloonCount + readability.expositionDumpCount}곳)`
            : ""}
        </span>
        {report.abstractEmotionMatches.length > 0 ? (
          <span className="rounded-md border border-warn/45 bg-warn/10 px-2 py-0.5 font-semibold text-warn tabular-nums">
            추상 감정 서술 {report.abstractEmotionMatches.length}곳
          </span>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {hasBalloonOverload ? (
          <button
            type="button"
            data-testid="story-split-overloaded-dialogue-btn"
            disabled={disabled}
            onClick={handleSplitOverloadedDialogue}
            className={`${BTN} border-warn/50 bg-warn/10 text-warn`}
          >
            <Scissors className="size-3.5" aria-hidden="true" />
            <span>과밀 말풍선 호흡 분할</span>
          </button>
        ) : null}

        <button
          type="button"
          data-testid="story-export-reading-pace-md-btn"
          disabled={disabled || readability.totalSyllables === 0}
          onClick={handleExportReadingPaceMd}
          className={`${BTN} border-line bg-card text-fg hover:bg-raised`}
        >
          <Download className="size-3.5 text-accent" aria-hidden="true" />
          <span>식자·낭독 호흡표(.md)</span>
        </button>

        {needsVisualStructuring ? (
          <button
            type="button"
            data-testid="story-transform-visual-script-btn"
            disabled={disabled}
            onClick={handleTransform}
            className={`${BTN} border-accent/50 bg-accent-soft text-accent`}
          >
            <Activity className="size-3.5" aria-hidden="true" />
            <span>
              {report.explicitCutMarkerCount === 0
                ? "소설·평문 → [컷 N] 시각 대본 변환"
                : "추상 감정어를 시각 연기 지문으로 변환"}
            </span>
          </button>
        ) : null}
      </div>
    </div>
  );
}
