import { memo, useCallback, useEffect, useState } from "react";
import { ArrowRight, Clapperboard, ExternalLink, X } from "lucide-react";

import { useI18n } from "@/shared/lib/i18n-core";

import {
  CONTRARIAN_MODE_OPTIONS,
  type ContrarianIntensityMode,
  type FreshIdeaLensCardV2,
  type FreshIdeasRoiRecommendation,
} from "./orthogonal-lenses";
import { deidentifyInternalDraftText } from "../channel-drafts/distribution-quality";
import type {
  FreshIdeasThreeCutStoryboardPacket,
  StoryboardCutCountOption,
} from "../storyboard/cut-seed-packet";
import { StudioStoryboardCanvasBalloonPreview } from "../storyboard/CanvasBalloonPreview";

const MOTION_BTN =
  "transition-[background-color,border-color,color,opacity,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none";

export const FreshIdeasModeALensAndStoryboardPanel = memo(function FreshIdeasModeALensAndStoryboardPanel({
  disabled = false,
  targetWorkId,
  activeLens,
  hasPromotedHybrid = false,
  privacyMaskEnabled = false,
  crossLabsBadgeKo,
  crossLabsTelemetryState,
  targetPersonaKo,
  storyboardCutCount,
  activeStoryboardPacket,
  personalExperienceNoteKo = "",
  roiRecommendation,
  onSelectCutCount,
  onGenerateStoryboard,
  onUpdateStoryboardCutDialogue,
  onReplaceStoryboardPacket,
  onCopyStoryboardScript,
  onApplyPersonalExperience,
  onClearPersonalExperience,
  onSelectContrarianMode,
  onJumpToRecommendedLensModeB,
}: {
  readonly disabled?: boolean;
  readonly targetWorkId?: string;
  readonly activeLens: FreshIdeaLensCardV2;
  readonly hasPromotedHybrid?: boolean;
  readonly privacyMaskEnabled?: boolean;
  readonly crossLabsBadgeKo: string;
  readonly crossLabsTelemetryState: "live" | "missing" | "off";
  readonly targetPersonaKo: string;
  readonly storyboardCutCount: StoryboardCutCountOption;
  readonly activeStoryboardPacket: FreshIdeasThreeCutStoryboardPacket | null;
  readonly personalExperienceNoteKo?: string;
  readonly roiRecommendation?: FreshIdeasRoiRecommendation;
  readonly onSelectCutCount: (count: StoryboardCutCountOption) => void;
  readonly onGenerateStoryboard: () => void;
  readonly onUpdateStoryboardCutDialogue?: (cutNumber: number, nextDialogueKo: string) => void;
  readonly onReplaceStoryboardPacket?: (
    nextPacket: FreshIdeasThreeCutStoryboardPacket,
    noticeKo?: string,
  ) => void;
  readonly onCopyStoryboardScript?: (scriptText: string) => void;
  readonly onApplyPersonalExperience?: (experienceKo: string) => void;
  readonly onClearPersonalExperience?: () => void;
  readonly onSelectContrarianMode: (mode: ContrarianIntensityMode) => void;
  readonly onJumpToRecommendedLensModeB?: (lensIndex: number) => void;
}) {
  const activeLocale = useI18n((state) => state.lang);
  const isEnglishLocale = activeLocale.toLowerCase().startsWith("en");
  const [experienceDraft, setExperienceDraft] = useState(personalExperienceNoteKo);
  useEffect(() => {
    setExperienceDraft(personalExperienceNoteKo);
  }, [personalExperienceNoteKo]);
  const applyMask = useCallback(
    (text: string) => (privacyMaskEnabled ? deidentifyInternalDraftText(text) : text),
    [privacyMaskEnabled],
  );

  const submitExperienceSlot = () => {
    const trimmed = experienceDraft.trim();
    if (!trimmed) return;
    onApplyPersonalExperience?.(trimmed);
  };

  return (
    <div
      data-testid="fresh-ideas-mode-a-panel"
      className="flex flex-col gap-2 rounded-lg border border-line bg-panel p-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-medium text-fg">
          {activeLens.indexTag} · {activeLens.labelKo} ({activeLens.labelEn})
        </span>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-mono text-xs tabular-nums text-fg-3">
            {crossLabsBadgeKo || `Target: ${targetPersonaKo}`}
          </span>
          {([3, 4] as const).map((cnt) => (
            <button
              key={cnt}
              type="button"
              disabled={disabled}
              aria-pressed={storyboardCutCount === cnt}
              data-testid={`fresh-ideas-storyboard-cut-count-${cnt}`}
              onClick={() => onSelectCutCount(cnt)}
              className={`min-h-11 rounded-lg border px-2.5 py-1.5 font-mono text-xs tabular-nums ${
                storyboardCutCount === cnt
                  ? "border-accent bg-raised font-medium text-fg"
                  : "border-line bg-card text-fg-3 hover:bg-raised"
              } ${MOTION_BTN}`}
            >
              {cnt}컷
            </button>
          ))}
          <button
            type="button"
            disabled={disabled}
            data-testid="fresh-ideas-v3-generate-storyboard-btn"
            onClick={onGenerateStoryboard}
            className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-accent bg-raised px-3 py-1.5 text-xs font-medium text-fg hover:bg-card ${MOTION_BTN}`}
          >
            <Clapperboard size={14} strokeWidth={1.5} className="shrink-0 text-accent" aria-hidden />
            <span>{storyboardCutCount}컷 콘티 초안 패킷 생성</span>
          </button>
        </div>
      </div>

      {crossLabsTelemetryState === "missing" && (
        <div
          data-testid="fresh-ideas-cross-labs-measurement-needed"
          className="flex flex-wrap items-center gap-2 rounded-lg border border-warn/40 bg-warn/10 px-3 py-2 text-xs text-fg-2 [word-break:keep-all]"
        >
          <span className="font-mono font-medium text-warn">[측정 필요]</span>
          <span className="min-w-0 flex-1">
            배경 3D·브러시·캐릭터 작업실 실측 수치가 아직 연결되지 않아 임의 점수를 생성하지 않았어요. 현재 원문 기준 5대 렌즈를 그대로 유지하며, 각 작업실 측정을 연결하면 통합 합성이 활성화돼요.
          </span>
        </div>
      )}

      {activeLens.id === "contrarian-take" && !hasPromotedHybrid && crossLabsTelemetryState !== "live" && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-mono text-xs text-fg-3">반론 강도:</span>
          {CONTRARIAN_MODE_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              disabled={disabled}
              data-testid={`fresh-ideas-contrarian-${opt.id}`}
              onClick={() => onSelectContrarianMode(opt.id)}
              className={`min-h-11 rounded-lg border px-2.5 py-1.5 text-xs ${
                activeLens.contrarianMode === opt.id
                  ? "border-accent bg-raised font-medium text-fg"
                  : "border-line bg-card text-fg-3 hover:bg-raised"
              } ${MOTION_BTN}`}
            >
              {opt.labelKo}
            </button>
          ))}
        </div>
      )}

      <p className="text-sm font-medium text-fg">{applyMask(activeLens.headlineKo)}</p>
      <p className="leading-5 text-fg-2">{applyMask(activeLens.angleKo)}</p>

      {activeLens.falsifiableBoundaryKo && (
        <p
          data-testid="fresh-ideas-falsifiable-boundary"
          className="rounded border border-line bg-card px-2.5 py-1.5 font-mono text-xs text-fg-3"
        >
          적용 경계 · {applyMask(activeLens.falsifiableBoundaryKo)}
        </p>
      )}

      {activeLens.lowDensitySkipNoteKo && (
        <p
          data-testid="fresh-ideas-low-density-note"
          className="rounded border border-line bg-card px-2.5 py-1.5 font-mono text-xs text-fg-3"
        >
          {activeLens.lowDensitySkipNoteKo}
        </p>
      )}

      {activeLens.experienceSlotPromptKo && (
        <div className="space-y-2 rounded border border-line bg-card p-2.5">
          <p data-testid="fresh-ideas-experience-slot-status" className="font-mono text-xs text-fg-2">
            {applyMask(activeLens.experienceSlotPromptKo)}
          </p>
          {onApplyPersonalExperience && (
            <div className="flex flex-wrap items-center gap-1.5">
              <input
                type="text"
                disabled={disabled}
                aria-label="02번 렌즈 실제 경험 1줄 입력"
                data-testid="fresh-ideas-experience-slot-input"
                value={experienceDraft}
                placeholder="직접 겪은 마감 지연·검수 반려·규칙 전환 에피소드 1줄 입력"
                onChange={(e) => setExperienceDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                  if (e.key === "Enter") {
                    e.preventDefault();
                    submitExperienceSlot();
                  }
                }}
                className="min-h-11 min-w-[220px] flex-1 rounded-lg border border-line bg-panel px-2.5 text-xs text-fg"
              />
              <button
                type="button"
                disabled={disabled}
                data-testid="fresh-ideas-experience-slot-apply-btn"
                onClick={submitExperienceSlot}
                className={`min-h-11 rounded-lg border border-accent bg-raised px-3 py-1.5 text-xs font-medium text-fg ${MOTION_BTN}`}
              >
                실경험 반영
              </button>
              {activeLens.boundExperienceKo && onClearPersonalExperience && (
                <button
                  type="button"
                  disabled={disabled}
                  data-testid="fresh-ideas-experience-slot-clear-btn"
                  onClick={() => {
                    setExperienceDraft("");
                    onClearPersonalExperience();
                  }}
                  className={`inline-flex min-h-11 items-center gap-1 rounded-lg border border-line bg-panel px-2.5 py-1.5 text-xs text-fg-3 hover:bg-raised ${MOTION_BTN}`}
                >
                  <X size={12} strokeWidth={1.5} aria-hidden />
                  <span>초기화</span>
                </button>
              )}
            </div>
          )}
          {activeLens.fourBeatArcKo && (
            <ol className="list-inside list-decimal space-y-0.5 text-xs text-fg-3">
              {activeLens.fourBeatArcKo.map((beat, i) => (
                <li key={i}>{applyMask(beat)}</li>
              ))}
            </ol>
          )}
        </div>
      )}

      {!activeLens.experienceSlotPromptKo && activeLens.fourBeatArcKo && (
        <ol
          data-testid="fresh-ideas-four-beat-arc"
          className="list-inside list-decimal space-y-0.5 rounded border border-line bg-card p-2.5 text-xs text-fg-3"
        >
          {activeLens.fourBeatArcKo.map((beat, i) => (
            <li key={i}>{applyMask(beat)}</li>
          ))}
        </ol>
      )}

      {activeLens.retrievalPlaceholdersKo && activeLens.retrievalPlaceholdersKo.length > 0 && (
        <div className="rounded border border-line bg-card px-2.5 py-2 font-mono text-xs text-fg-3">
          {activeLens.retrievalPlaceholdersKo.join(" · ")}
        </div>
      )}

      {activeLens.playbookStepsKo && (
        <ol className="list-inside list-decimal space-y-1 text-fg-2">
          {activeLens.playbookStepsKo.map((step, i) => (
            <li key={i}>
              {applyMask(step.actionKo)}{" "}
              <span className="font-mono text-fg-3">({applyMask(step.doneCriteriaKo)})</span>
            </li>
          ))}
        </ol>
      )}

      {activeStoryboardPacket && (
        <StudioStoryboardCanvasBalloonPreview
          targetWorkId={targetWorkId}
          disabled={disabled}
          packet={activeStoryboardPacket}
          privacyMaskEnabled={privacyMaskEnabled}
          onUpdateStoryboardCutDialogue={onUpdateStoryboardCutDialogue}
          onReplaceStoryboardPacket={onReplaceStoryboardPacket}
          onCopyStoryboardScript={onCopyStoryboardScript}
        />
      )}

      {activeLens.preservedUrls.length > 0 && (
        <div className="flex flex-wrap gap-2 pt-1">
          {activeLens.preservedUrls.map((url, idx) => (
            <a
              key={url}
              href={url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-mono text-xs text-accent underline"
            >
              <span>출처 {idx + 1}</span>
              <ExternalLink size={11} strokeWidth={1.5} aria-hidden />
            </a>
          ))}
        </div>
      )}

      {roiRecommendation && (
        <div
          data-testid="fresh-ideas-roi-recommendation"
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-accent/40 bg-card px-3 py-2 text-xs [word-break:keep-all]"
        >
          <div className="min-w-0 flex-1 space-y-0.5">
            <span className="inline-flex items-center gap-1.5 font-mono text-xs tabular-nums text-fg">
              <strong className="text-accent">
                {isEnglishLocale
                  ? `Top ROI · Lens ${roiRecommendation.indexTag} (${roiRecommendation.labelEn})`
                  : `추천 우선순위 · ${roiRecommendation.indexTag} ${roiRecommendation.labelKo}`}
              </strong>
            </span>
            <p className="text-xs leading-5 text-fg-2">
              {isEnglishLocale
                ? roiRecommendation.reasonOneLineEn
                : applyMask(roiRecommendation.reasonOneLineKo)}
            </p>
          </div>
          {onJumpToRecommendedLensModeB && (
            <button
              type="button"
              disabled={disabled}
              data-testid="fresh-ideas-roi-expand-btn"
              onClick={() => onJumpToRecommendedLensModeB(roiRecommendation.lensIndex)}
              className={`inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-lg border border-accent bg-raised px-3 py-1.5 text-xs font-medium text-fg hover:bg-panel ${MOTION_BTN}`}
            >
              <span>{isEnglishLocale ? "Expand This Lens" : "이 렌즈로 바로 확장"}</span>
              <ArrowRight size={13} strokeWidth={1.5} className="shrink-0 text-accent" aria-hidden />
            </button>
          )}
        </div>
      )}
    </div>
  );
});
