/**
 * 대본 입력창 하단 실시간 드라마투르기 게이지(초반 훅 몰입도 · 대사:지문 황금비 · 권장 컷 수) 및
 * 1클릭 Show-Don't-Tell 시각 연출 `[컷 N]` 구조화 카드.
 */
import { Clapperboard, Sparkles } from "lucide-react";
import { useMemo } from "react";
import type { PlotrOutputFormat } from "./story-beat-types";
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

  if (report.balanceStatus === "empty") return null;

  const needsVisualStructuring =
    report.explicitCutMarkerCount === 0 || report.abstractEmotionMatches.length > 0;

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
        {report.abstractEmotionMatches.length > 0 ? (
          <span className="rounded-md border border-warn/45 bg-warn/10 px-2 py-0.5 font-semibold text-warn tabular-nums">
            추상 감정 서술 {report.abstractEmotionMatches.length}곳
          </span>
        ) : null}
      </div>

      {needsVisualStructuring ? (
        <button
          type="button"
          data-testid="story-transform-visual-script-btn"
          disabled={disabled}
          onClick={handleTransform}
          className={`${BTN} border-accent/50 bg-accent-soft text-accent`}
        >
          <Sparkles className="size-3.5" aria-hidden="true" />
          <span>
            {report.explicitCutMarkerCount === 0
              ? "소설·평문 → [컷 N] 시각 대본 변환"
              : "추상 감정어를 시각 연기 지문으로 변환"}
          </span>
        </button>
      ) : (
        <span className="text-fg-2">명시적 [컷 N] 구조와 시각 지문이 잘 갖춰져 있어요.</span>
      )}
    </div>
  );
}
