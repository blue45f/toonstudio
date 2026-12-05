import { Clapperboard, ExternalLink, RotateCcw } from "lucide-react";

import {
  CONTRARIAN_MODE_OPTIONS,
  type ContrarianIntensityMode,
  type FreshIdeaLensCardV2,
} from "./fresh-ideas-lenses-engine";
import type {
  FreshIdeasThreeCutStoryboardPacket,
  StoryboardCutCountMode,
} from "./fresh-ideas-storyboard-seed-packet";

const MOTION_BTN =
  "transition-[background-color,border-color,color,opacity,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none";

export function StudioFreshIdeasModeAPanel({
  disabled = false,
  activeLens,
  isHybridOverrideActive,
  targetPersonaKo,
  crossLabsBadgeKo,
  crossLabsTelemetryState,
  cutCountMode,
  activeStoryboardPacket,
  onChangeCutCountMode,
  onClearHybridOverride,
  onSelectContrarianMode,
  onCreateStoryboardPacket,
}: {
  readonly disabled?: boolean;
  readonly activeLens: FreshIdeaLensCardV2;
  readonly isHybridOverrideActive: boolean;
  readonly targetPersonaKo: string;
  readonly crossLabsBadgeKo: string;
  readonly crossLabsTelemetryState: "off" | "missing" | "live";
  readonly cutCountMode: StoryboardCutCountMode;
  readonly activeStoryboardPacket: FreshIdeasThreeCutStoryboardPacket | null;
  readonly onChangeCutCountMode: (mode: StoryboardCutCountMode) => void;
  readonly onClearHybridOverride: () => void;
  readonly onSelectContrarianMode: (mode: ContrarianIntensityMode) => void;
  readonly onCreateStoryboardPacket: () => void;
}) {
  return (
    <div
      data-testid="fresh-ideas-mode-a-panel"
      className="flex flex-col gap-2 rounded-lg border border-line bg-panel p-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-medium text-fg">
            {activeLens.indexTag} · {activeLens.labelKo} ({activeLens.labelEn})
          </span>
          {isHybridOverrideActive && (
            <button
              type="button"
              disabled={disabled}
              data-testid="fresh-ideas-clear-hybrid-btn"
              onClick={onClearHybridOverride}
              className={`inline-flex min-h-11 items-center gap-1 rounded-lg border border-line bg-card px-2.5 py-1 text-xs text-fg-2 hover:bg-raised ${MOTION_BTN}`}
            >
              <RotateCcw size={12} strokeWidth={1.5} className="shrink-0" aria-hidden />
              <span>단일 렌즈로 복귀</span>
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-xs tabular-nums text-fg-3">
            {crossLabsBadgeKo || `Target: ${targetPersonaKo}`}
          </span>

          <div
            role="group"
            aria-label="콘티 초안 컷 수 선택"
            className="inline-flex items-center gap-1"
          >
            {([3, 4] as const).map((count) => (
              <button
                key={count}
                type="button"
                disabled={disabled}
                aria-pressed={cutCountMode === count}
                data-testid={`fresh-ideas-storyboard-cut-mode-${count}`}
                onClick={() => onChangeCutCountMode(count)}
                className={`min-h-11 rounded-lg border px-2.5 py-1 font-mono text-xs tabular-nums ${
                  cutCountMode === count
                    ? "border-accent bg-raised font-medium text-fg"
                    : "border-line bg-card text-fg-3 hover:bg-raised"
                } ${MOTION_BTN}`}
              >
                {count === 3 ? "3컷 훅" : "4컷 기승전결"}
              </button>
            ))}
          </div>

          <button
            type="button"
            disabled={disabled}
            data-testid="fresh-ideas-v3-generate-storyboard-btn"
            onClick={onCreateStoryboardPacket}
            className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-accent bg-raised px-3 py-1.5 text-xs font-medium text-fg hover:bg-card ${MOTION_BTN}`}
          >
            <Clapperboard size={14} strokeWidth={1.5} className="shrink-0 text-accent" aria-hidden />
            <span>{cutCountMode}컷 콘티 초안 패킷 생성</span>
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

      {activeLens.id === "contrarian-take" && !isHybridOverrideActive && crossLabsTelemetryState !== "live" && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-mono text-[11px] text-fg-3">반론 강도:</span>
          {CONTRARIAN_MODE_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              disabled={disabled}
              data-testid={`fresh-ideas-contrarian-${opt.id}`}
              onClick={() => onSelectContrarianMode(opt.id)}
              className={`min-h-11 rounded-lg border px-2.5 py-1 text-xs ${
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

      <p className="text-sm font-medium text-fg">{activeLens.headlineKo}</p>
      <p className="leading-5 text-fg-2">{activeLens.angleKo}</p>

      {activeLens.lowDensitySkipNoteKo && (
        <p
          data-testid="fresh-ideas-low-density-note"
          className="rounded border border-line bg-card px-2.5 py-1.5 font-mono text-[11px] text-fg-3"
        >
          {activeLens.lowDensitySkipNoteKo}
        </p>
      )}

      {activeLens.experienceSlotPromptKo && (
        <div className="space-y-1.5 rounded border border-line bg-card p-2.5">
          <p className="font-mono text-xs text-fg-2">{activeLens.experienceSlotPromptKo}</p>
          {activeLens.fourBeatArcKo && (
            <ol className="list-inside list-decimal space-y-0.5 text-[11px] text-fg-3">
              {activeLens.fourBeatArcKo.map((beat, i) => (
                <li key={i}>{beat}</li>
              ))}
            </ol>
          )}
        </div>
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
              {step.actionKo} <span className="font-mono text-fg-3">({step.doneCriteriaKo})</span>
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
            <span className="font-medium text-fg">
              {activeStoryboardPacket.cutCountMode}컷 콘티 초안 패킷 · {activeStoryboardPacket.lensIndexTag}{" "}
              {activeStoryboardPacket.v3LensAngleKo} ({activeStoryboardPacket.generationModeLabelKo})
            </span>
            <span className="font-mono text-[11px] tabular-nums text-fg-3">
              {activeStoryboardPacket.packetId} · {activeStoryboardPacket.telemetryBasisKo}
            </span>
          </div>
          <div
            className={`grid grid-cols-1 gap-2 ${
              activeStoryboardPacket.cutCountMode === 4
                ? "sm:grid-cols-2 lg:grid-cols-4"
                : "sm:grid-cols-3"
            }`}
          >
            {activeStoryboardPacket.cuts.map((cut) => (
              <article
                key={cut.cutNumber}
                data-testid={`fresh-ideas-v3-storyboard-cut-${cut.cutNumber}`}
                className="flex flex-col gap-1.5 rounded-lg border border-line bg-panel p-2.5"
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="font-mono text-[11px] font-medium tabular-nums text-fg">
                    컷 {cut.cutNumber} · {cut.beatRoleKo}
                  </span>
                  <span className="rounded border border-line bg-card px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-fg-2">
                    {cut.cameraShotCode} · {cut.dialogueCharacterCount}자
                  </span>
                </div>
                <p className="text-[11px] leading-4 text-fg-2">
                  <strong className="text-fg">구도:</strong> {cut.compositionKo}
                </p>
                <p className="text-[11px] leading-4 text-fg">
                  <strong className="text-fg-2">대사 초안:</strong> {cut.dialogueDraftKo}
                </p>
                {cut.balloonsKo.length > 1 && (
                  <p className="font-mono text-[10px] leading-4 text-fg-3">
                    분할 말풍선 ({cut.balloonsKo.length}개): {cut.balloonsKo.join(" / ")}
                  </p>
                )}
                <p className="text-[11px] leading-4 text-fg-3">
                  <strong className="text-fg-2">조명 힌트:</strong> {cut.lightingHintKo}
                </p>
              </article>
            ))}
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
