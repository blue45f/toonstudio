import { useState } from "react";
import { Clapperboard, Copy, ExternalLink, GitMerge, X } from "lucide-react";

import {
  CONTRARIAN_MODE_OPTIONS,
  type ContrarianIntensityMode,
  type FreshIdeaLensCardV2,
} from "./fresh-ideas-lenses-engine";
import { deidentifyInternalDraftText } from "./fresh-ideas-quality-ecosystem";
import {
  MAX_MOBILE_BALLOON_CHARS,
  type FreshIdeasThreeCutStoryboardPacket,
  type StoryboardCutCountOption,
} from "./fresh-ideas-storyboard-seed-packet";

const MOTION_BTN =
  "transition-[background-color,border-color,color,opacity,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none";

function countNonSpaceChars(text: string): number {
  return text.replace(/\s+/gu, "").length;
}

export function FreshIdeasModeALensAndStoryboardPanel({
  disabled = false,
  activeLens,
  hasPromotedHybrid = false,
  privacyMaskEnabled = false,
  crossLabsBadgeKo,
  crossLabsTelemetryState,
  targetPersonaKo,
  storyboardCutCount,
  activeStoryboardPacket,
  personalExperienceNoteKo = "",
  onSelectCutCount,
  onGenerateStoryboard,
  onUpdateStoryboardCutDialogue,
  onCopyStoryboardScript,
  onApplyPersonalExperience,
  onClearPersonalExperience,
  onSelectContrarianMode,
}: {
  readonly disabled?: boolean;
  readonly activeLens: FreshIdeaLensCardV2;
  readonly hasPromotedHybrid?: boolean;
  readonly privacyMaskEnabled?: boolean;
  readonly crossLabsBadgeKo: string;
  readonly crossLabsTelemetryState: "live" | "missing" | "off";
  readonly targetPersonaKo: string;
  readonly storyboardCutCount: StoryboardCutCountOption;
  readonly activeStoryboardPacket: FreshIdeasThreeCutStoryboardPacket | null;
  readonly personalExperienceNoteKo?: string;
  readonly onSelectCutCount: (count: StoryboardCutCountOption) => void;
  readonly onGenerateStoryboard: () => void;
  readonly onUpdateStoryboardCutDialogue?: (cutNumber: number, nextDialogueKo: string) => void;
  readonly onCopyStoryboardScript?: (scriptText: string) => void;
  readonly onApplyPersonalExperience?: (experienceKo: string) => void;
  readonly onClearPersonalExperience?: () => void;
  readonly onSelectContrarianMode: (mode: ContrarianIntensityMode) => void;
}) {
  const [experienceDraft, setExperienceDraft] = useState(personalExperienceNoteKo);
  const applyMask = (text: string) => (privacyMaskEnabled ? deidentifyInternalDraftText(text) : text);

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
          <span className="font-mono text-[11px] text-fg-3">반론 강도:</span>
          {CONTRARIAN_MODE_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              disabled={disabled}
              data-testid={`fresh-ideas-contrarian-${opt.id}`}
              onClick={() => onSelectContrarianMode(opt.id)}
              className={`min-h-11 rounded-lg border px-2.5 py-1.5 text-[11px] ${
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
          className="rounded border border-line bg-card px-2.5 py-1.5 font-mono text-[11px] text-fg-3"
        >
          적용 경계 · {applyMask(activeLens.falsifiableBoundaryKo)}
        </p>
      )}

      {activeLens.lowDensitySkipNoteKo && (
        <p
          data-testid="fresh-ideas-low-density-note"
          className="rounded border border-line bg-card px-2.5 py-1.5 font-mono text-[11px] text-fg-3"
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
            <ol className="list-inside list-decimal space-y-0.5 text-[11px] text-fg-3">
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
          className="list-inside list-decimal space-y-0.5 rounded border border-line bg-card p-2.5 text-[11px] text-fg-3"
        >
          {activeLens.fourBeatArcKo.map((beat, i) => (
            <li key={i}>{applyMask(beat)}</li>
          ))}
        </ol>
      )}

      {activeLens.retrievalPlaceholdersKo && activeLens.retrievalPlaceholdersKo.length > 0 && (
        <div className="rounded border border-line bg-card px-2.5 py-2 font-mono text-[11px] text-fg-3">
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
        <div
          data-testid="fresh-ideas-v3-storyboard-packet-preview"
          className="mt-1 flex flex-col gap-2 rounded-lg border border-accent/50 bg-card p-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium text-fg">
                {activeStoryboardPacket.cutCountOption}컷 콘티 초안 패킷 · {activeStoryboardPacket.lensIndexTag}{" "}
                {activeStoryboardPacket.v3LensAngleKo} ({activeStoryboardPacket.generationModeLabelKo})
              </span>
              {activeStoryboardPacket.isHybrid4060 && (
                <span
                  data-testid="fresh-ideas-v3-hybrid-splice-badge"
                  className="inline-flex items-center gap-1 rounded border border-accent/50 bg-raised px-2 py-0.5 font-mono text-[11px] text-fg"
                >
                  <GitMerge size={12} strokeWidth={1.5} className="shrink-0 text-accent" aria-hidden />
                  <span>40/60 컷 접합</span>
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] tabular-nums">
              <span
                data-testid="fresh-ideas-v3-mobile-legibility-badge"
                className={activeStoryboardPacket.allCutsMobileLegible ? "text-good" : "text-warn"}
              >
                {activeStoryboardPacket.allCutsMobileLegible ? "모바일 45자 이내 적정" : "말풍선 길이 점검"}
              </span>
              <span className="text-fg-3">
                {activeStoryboardPacket.packetId} · {activeStoryboardPacket.telemetryBasisKo}
              </span>
              {onCopyStoryboardScript && (
                <button
                  type="button"
                  disabled={disabled}
                  data-testid="fresh-ideas-v3-copy-script-btn"
                  onClick={() => onCopyStoryboardScript(applyMask(activeStoryboardPacket.scriptText))}
                  className={`inline-flex min-h-11 items-center gap-1 rounded-lg border border-line bg-panel px-2.5 py-1 text-xs text-fg-2 hover:bg-raised ${MOTION_BTN}`}
                >
                  <Copy size={12} strokeWidth={1.5} aria-hidden />
                  <span>콘티 대본 복사</span>
                </button>
              )}
            </div>
          </div>
          <div
            className={`grid grid-cols-1 gap-2 ${
              activeStoryboardPacket.cutCountOption === 4 ? "sm:grid-cols-4" : "sm:grid-cols-3"
            }`}
          >
            {activeStoryboardPacket.cuts.map((cut) => {
              const nonSpaceCount = countNonSpaceChars(cut.dialogueDraftKo);
              const overLimit = nonSpaceCount > MAX_MOBILE_BALLOON_CHARS;
              return (
                <article
                  key={cut.cutNumber}
                  data-testid={`fresh-ideas-v3-storyboard-cut-${cut.cutNumber}`}
                  className="flex flex-col gap-1.5 rounded-lg border border-line bg-panel p-2.5"
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="font-mono text-[11px] font-medium tabular-nums text-fg">
                      컷 {cut.cutNumber} · {cut.beatRoleKo}
                    </span>
                    <span
                      data-testid={`fresh-ideas-v3-cut-char-meter-${cut.cutNumber}`}
                      className={`rounded border px-1.5 py-0.5 font-mono text-[11px] tabular-nums ${
                        overLimit
                          ? "border-warn/50 bg-warn/10 text-warn"
                          : "border-line bg-card text-fg-2"
                      }`}
                    >
                      {cut.cameraShotCode} · {nonSpaceCount}/{MAX_MOBILE_BALLOON_CHARS}자
                    </span>
                  </div>
                  <p className="text-[11px] leading-4 text-fg-2">
                    <strong className="text-fg">구도:</strong> {cut.compositionKo}
                  </p>
                  {onUpdateStoryboardCutDialogue && !privacyMaskEnabled ? (
                    <label className="flex flex-col gap-1 text-[11px]">
                      <span className="font-medium text-fg-2">대사 초안:</span>
                      <input
                        type="text"
                        disabled={disabled}
                        aria-label={`컷 ${cut.cutNumber} 대사 초안`}
                        data-testid={`fresh-ideas-v3-cut-dialogue-input-${cut.cutNumber}`}
                        value={cut.dialogueDraftKo}
                        onChange={(e) => onUpdateStoryboardCutDialogue(cut.cutNumber, e.target.value)}
                        onKeyDown={(e) => {
                          if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                          if (e.key === "Enter") e.currentTarget.blur();
                        }}
                        className="min-h-11 rounded-lg border border-line bg-card px-2.5 text-xs text-fg"
                      />
                    </label>
                  ) : (
                    <p className="text-[11px] leading-4 text-fg">
                      <strong className="text-fg-2">대사 초안:</strong> {applyMask(cut.dialogueDraftKo)}
                    </p>
                  )}
                  <p className="text-[11px] leading-4 text-fg-3">
                    <strong className="text-fg-2">조명 힌트:</strong> {cut.lightingHintKo}
                  </p>
                </article>
              );
            })}
          </div>
        </div>
      )}

      {activeLens.preservedUrls.length > 0 && (
        <div className="flex flex-wrap gap-2 pt-1">
          {activeLens.preservedUrls.map((url, idx) => (
            <a
              key={url}
              href={url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-mono text-[11px] text-accent underline"
            >
              <span>출처 {idx + 1}</span>
              <ExternalLink size={11} strokeWidth={1.5} aria-hidden />
            </a>
          ))}
        </div>
      )}
    </div>
  );
}
