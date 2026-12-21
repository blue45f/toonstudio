/**
 * 대본 입력창 하단 실시간 드라마투르기 게이지(초반 훅 몰입도 · 대사:지문 황금비 · 권장 컷 수),
 * 한국어 음절·모라(받침 하중) 정독 호흡·과밀 말풍선 분할,
 * 웹소설 원작 각색 내면 독백(캡션 벽) 인서트 시각 연기 외현화(`.md`),
 * 5감각 영화적 묘사(하얀 방 증후군 진단·대사 보존 다감각 지문 보강·5축 레이더 `.svg`) 및 `[컷 N]` 구조화 카드.
 */
import { Activity, BookOpenCheck, Clapperboard, Download, Eye, MessageSquareCode, Radar, Scissors } from "lucide-react";
import { useMemo } from "react";
import type { PlotrOutputFormat } from "./story-beat-types";
import {
  analyzeScriptTurnTakingCadence,
  exportDialogueTurnCadenceChartSvg,
  interleaveCounterReactionBeatsInMonologues,
} from "./story-dialogue-stichomythia-turntaking-solver";
import {
  annotateIntentionalRegisterShifts,
  auditKoreanHonorificRegisterMatrix,
  exportKoreanHonorificMatrixTsv,
} from "./story-korean-honorific-register-matrix";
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
import {
  auditScriptSensoryModalities,
  enrichWhiteRoomSensoryStageDirections,
  exportSensoryModalityRadarSvg,
} from "./story-sensory-modality-cinematic-enricher";
import {
  auditWebnovelMonologueDensity,
  exportWebnovelAdaptationDiffReportMd,
  externalizeInnerMonologueToVisualActing,
} from "./story-webnovel-monologue-externalizer";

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
  const sensory = useMemo(
    () => auditScriptSensoryModalities(rawScript, format),
    [rawScript, format],
  );
  const monologue = useMemo(
    () => auditWebnovelMonologueDensity(rawScript, format),
    [rawScript, format],
  );
  const turnCadence = useMemo(
    () => analyzeScriptTurnTakingCadence(rawScript, format),
    [rawScript, format],
  );
  const honorific = useMemo(
    () => auditKoreanHonorificRegisterMatrix(rawScript, format),
    [rawScript, format],
  );

  if (report.balanceStatus === "empty") return null;

  const needsVisualStructuring =
    report.explicitCutMarkerCount === 0 || report.abstractEmotionMatches.length > 0;
  const hasBalloonOverload =
    readability.overloadedBalloonCount > 0 || readability.expositionDumpCount > 0;
  const whiteRoomCount = sensory.whiteRoomCutNumbers.length;
  const captionWallCount = monologue.captionWallBlockNumbers.length;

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

  const handleExternalizeMonologue = () => {
    if (disabled || captionWallCount === 0) return;
    const res = externalizeInnerMonologueToVisualActing(rawScript, format);
    if (res.externalizedBlockCount === 0 || res.transformedScript.trim() === rawScript.trim()) return;
    onApplyStructuredScript(
      res.transformedScript,
      `대사 원문은 100% 보존하고 내면 독백 캡션 벽 ${res.externalizedBlockCount}구간을 인서트 클로즈업 시각 연기 지문으로 분해했어요.`,
    );
  };

  const handleExportMonologueReportMd = () => {
    if (disabled || monologue.blocks.length === 0) return;
    const md = exportWebnovelAdaptationDiffReportMd("회차 대본", rawScript, format);
    triggerStoryTextDownload(
      `webnovel-adaptation-audit-${format}.md`,
      md,
      "text/markdown;charset=utf-8",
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

  const handleEnrichSensoryDirections = () => {
    if (disabled || whiteRoomCount === 0) return;
    const res = enrichWhiteRoomSensoryStageDirections(rawScript, format);
    if (res.enrichedCutCount === 0 || res.transformedScript.trim() === rawScript.trim()) return;
    onApplyStructuredScript(
      res.transformedScript,
      `대사 원문은 그대로 보존하고 감각 단서가 비어 있던 ${res.enrichedCutCount}컷에 명암·폴리·온도·공간감 지문을 보강했어요.`,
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

  const handleExportSensoryRadarSvg = () => {
    if (disabled || sensory.cutCount === 0) return;
    const svg = exportSensoryModalityRadarSvg("회차 대본", sensory);
    triggerStoryTextDownload(
      `script-sensory-radar-${format}.svg`,
      svg,
      "image/svg+xml;charset=utf-8",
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
        <span
          data-testid="story-sensory-modality-badge"
          className={`rounded-md border px-2 py-0.5 font-semibold tabular-nums ${
            whiteRoomCount > 0
              ? "border-warn/45 bg-warn/10 text-warn"
              : "border-accent/40 bg-accent-soft text-accent"
          }`}
        >
          5감각 {sensory.immersionScore}점{whiteRoomCount > 0 ? ` (공백 ${whiteRoomCount}컷)` : ""}
        </span>
        <span
          data-testid="story-monologue-showdonttell-badge"
          className={`rounded-md border px-2 py-0.5 font-semibold tabular-nums ${
            captionWallCount > 0
              ? "border-warn/45 bg-warn/10 text-warn"
              : "border-good/45 bg-good/10 text-good"
          }`}
        >
          시각 외현화 {monologue.showDontTellScore}점{captionWallCount > 0 ? ` (캡션 벽 ${captionWallCount})` : ""}
        </span>
        <span
          data-testid="story-turntaking-cadence-badge"
          className={`rounded-md border px-2 py-0.5 font-semibold tabular-nums ${
            turnCadence.needsTurnPacingBreak
              ? "border-warn/45 bg-warn/10 text-warn"
              : "border-good/45 bg-good/10 text-good"
          }`}
        >
          티키타카 {turnCadence.stichomythiaScore}점
          {turnCadence.needsTurnPacingBreak ? ` (독점 ${turnCadence.monologueStreaks.length})` : ""}
        </span>
        <span
          data-testid="story-honorific-register-badge"
          className={`rounded-md border px-2 py-0.5 font-semibold tabular-nums ${
            honorific.needsRegisterAnnotation
              ? "border-warn/45 bg-warn/10 text-warn"
              : "border-good/45 bg-good/10 text-good"
          }`}
        >
          존비어 {honorific.registerConsistencyScore}점
          {honorific.needsRegisterAnnotation ? ` (급변 ${honorific.drifts.length})` : ""}
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {captionWallCount > 0 ? (
          <button
            type="button"
            data-testid="story-externalize-monologue-btn"
            disabled={disabled}
            onClick={handleExternalizeMonologue}
            className={`${BTN} border-warn/50 bg-warn/10 text-warn`}
          >
            <Eye className="size-3.5" aria-hidden="true" />
            <span>내면 독백 시각 연기 변환 ({captionWallCount}구간)</span>
          </button>
        ) : null}

        {whiteRoomCount > 0 ? (
          <button
            type="button"
            data-testid="story-enrich-sensory-directions-btn"
            disabled={disabled}
            onClick={handleEnrichSensoryDirections}
            className={`${BTN} border-accent/50 bg-accent-soft text-accent`}
          >
            <BookOpenCheck className="size-3.5" aria-hidden="true" />
            <span>5감각 연출 지문 보강 ({whiteRoomCount}컷)</span>
          </button>
        ) : null}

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
          data-testid="story-export-monologue-audit-md-btn"
          disabled={disabled || monologue.blocks.length === 0}
          onClick={handleExportMonologueReportMd}
          className={`${BTN} border-line bg-card text-fg hover:bg-raised`}
        >
          <BookOpenCheck className="size-3.5 text-accent" aria-hidden="true" />
          <span>각색 압축표(.md)</span>
        </button>

        <button
          type="button"
          data-testid="story-export-sensory-radar-svg-btn"
          disabled={disabled || sensory.cutCount === 0}
          onClick={handleExportSensoryRadarSvg}
          className={`${BTN} border-line bg-card text-fg hover:bg-raised`}
        >
          <Radar className="size-3.5 text-accent" aria-hidden="true" />
          <span>5감각 레이더(.svg)</span>
        </button>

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

        {turnCadence.needsTurnPacingBreak ? (
          <button
            type="button"
            data-testid="story-break-monologue-streak-btn"
            disabled={disabled}
            onClick={() => {
              if (disabled) return;
              const res = interleaveCounterReactionBeatsInMonologues(rawScript, format);
              if (res.insertedReactionCount === 0) return;
              onApplyStructuredScript(
                res.transformedScript,
                `대사 원문은 100% 보존하고 연속 독점 발화 구간에 상대 리액션 비트 ${res.insertedReactionCount}개를 교차 삽입했어요.`,
              );
            }}
            className={`${BTN} border-warn/50 bg-warn/10 text-warn`}
          >
            <MessageSquareCode className="size-3.5" aria-hidden="true" />
            <span>독점 발화 리액션 교차</span>
          </button>
        ) : null}

        <button
          type="button"
          data-testid="story-export-turntaking-svg-btn"
          disabled={disabled || turnCadence.turns.length === 0}
          onClick={() => {
            if (disabled || turnCadence.turns.length === 0) return;
            triggerStoryTextDownload(
              `script-turntaking-cadence-${format}.turntaking.svg`,
              exportDialogueTurnCadenceChartSvg("회차 대본", turnCadence),
              "image/svg+xml;charset=utf-8",
            );
          }}
          className={`${BTN} border-line bg-card text-fg hover:bg-raised`}
        >
          <MessageSquareCode className="size-3.5 text-accent" aria-hidden="true" />
          <span>대사 티키타카 파형(.svg)</span>
        </button>
        {honorific.needsRegisterAnnotation ? (
          <button
            type="button"
            data-testid="story-annotate-honorific-shifts-btn"
            disabled={disabled}
            onClick={() => {
              if (disabled) return;
              const res = annotateIntentionalRegisterShifts(rawScript, format);
              if (res.annotatedCount === 0) return;
              onApplyStructuredScript(
                res.transformedScript,
                `대사 원문은 100% 보존하고 존비어 급변 ${res.annotatedCount}곳에 감정 전환 연기 지문을 주석으로 보강했어요.`,
              );
            }}
            className={`${BTN} border-warn/50 bg-warn/10 text-warn`}
          >
            <span>존비어 전환 지문 보강 ({honorific.drifts.length}곳)</span>
          </button>
        ) : null}
        <button
          type="button"
          data-testid="story-export-honorific-tsv-btn"
          disabled={disabled || honorific.totalClassifiedUtterances === 0}
          onClick={() => {
            if (disabled || honorific.totalClassifiedUtterances === 0) return;
            triggerStoryTextDownload(
              `script-honorific-register-${format}.register.tsv`,
              exportKoreanHonorificMatrixTsv(rawScript, format),
              "text/tab-separated-values;charset=utf-8",
            );
          }}
          className={`${BTN} border-line bg-card text-fg hover:bg-raised`}
        >
          <Download className="size-3.5 text-accent" aria-hidden="true" />
          <span>높임법 호응표(.tsv)</span>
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
