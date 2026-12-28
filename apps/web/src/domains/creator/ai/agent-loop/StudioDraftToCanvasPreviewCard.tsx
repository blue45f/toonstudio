import { FileText, Layers, MapPin, ShieldCheck, Undo2, UserCheck } from "lucide-react";

import type { StoryboardAssemblyMode } from "../storyboard-canvas-assembler";
import type { StudioAgentDryRunPreview } from "./studio-agent-plan-runner";
import {
  extractStoryboardPreview,
  type StoryboardAssemblyPreviewData,
} from "./studio-agent-storyboard-step";

import { cn } from "@/shared/lib/utils";

export interface StudioDraftToCanvasPreviewCardProps {
  readonly preview: StoryboardAssemblyPreviewData;
  readonly diffLines: readonly string[];
  readonly mode: StoryboardAssemblyMode;
  readonly onChangeMode?: (mode: StoryboardAssemblyMode) => void;
  readonly disabled?: boolean;
}

/**
 * 초안 → 캔버스 콘티 조립 실행 전 컷별 변경 내역(Diff)을 한눈에 검토하는 미리보기 카드.
 */
export function StudioDraftToCanvasPreviewCard({
  preview,
  diffLines,
  mode,
  onChangeMode,
  disabled = false,
}: StudioDraftToCanvasPreviewCardProps) {
  return (
    <div
      data-testid="studio-draft-to-canvas-preview-card"
      className="mt-2 rounded-lg border border-line bg-canvas/70 p-2.5 text-xs text-fg [word-break:keep-all]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-2">
        <div className="flex flex-wrap items-center gap-1.5 font-semibold text-fg">
          <Layers size={13} className="shrink-0 text-accent" aria-hidden="true" />
          <span className="tabular-nums">
            컷 {preview.addedFrameCount}개 · 말풍선 {preview.addedBubbleCount}개
          </span>
          <span className="text-fg-3 tabular-nums">
            · 배경 {preview.matchedLocationCount}컷 · 포즈 {preview.matchedPoseCount}컷
          </span>
        </div>
        {preview.rightsTrackedImageCount > 0 ? (
          <span className="inline-flex items-center gap-1 rounded-md bg-good/15 px-1.5 py-0.5 text-[11px] font-semibold text-good tabular-nums">
            <ShieldCheck size={12} aria-hidden="true" />
            권리 BOM {preview.rightsTrackedImageCount}건 추적
          </span>
        ) : null}
      </div>

      {onChangeMode ? (
        <div
          role="group"
          aria-label="콘티 적용 방식 고르기"
          className="mt-2 flex flex-wrap gap-1.5"
        >
          <button
            type="button"
            disabled={disabled}
            aria-pressed={mode === "append"}
            onClick={() => onChangeMode("append")}
            className={cn(
              "inline-flex min-h-11 items-center rounded-lg border px-2.5 text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50",
              mode === "append"
                ? "border-accent bg-accent/15 text-accent"
                : "border-line bg-raised text-fg-2 hover:text-fg",
            )}
          >
            아래에 이어 붙이기
          </button>
          <button
            type="button"
            disabled={disabled}
            aria-pressed={mode === "replace"}
            onClick={() => onChangeMode("replace")}
            className={cn(
              "inline-flex min-h-11 items-center rounded-lg border px-2.5 text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50",
              mode === "replace"
                ? "border-accent bg-accent/15 text-accent"
                : "border-line bg-raised text-fg-2 hover:text-fg",
            )}
          >
            현재 페이지 교체
          </button>
        </div>
      ) : null}

      <ul
        aria-label="조립 예정 컷 미리보기"
        className="mt-2 max-h-56 divide-y divide-line overflow-y-auto overscroll-contain rounded-md border border-line bg-panel"
      >
        {preview.cutPreviews.map((cut) => (
          <li key={cut.frameId} className="space-y-1 px-2.5 py-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="rounded bg-raised px-1.5 py-0.5 font-semibold text-fg tabular-nums">
                {cut.cutIndex}컷
              </span>
              <span className="rounded bg-accent/15 px-1.5 py-0.5 font-semibold text-accent">
                {cut.beatLabelKo}
              </span>
              {cut.locationName ? (
                <span className="inline-flex items-center gap-1 text-fg-2">
                  {cut.locationPaletteHex ? (
                    <span
                      aria-hidden="true"
                      className="inline-block size-2.5 rounded-full border border-line"
                      style={{ backgroundColor: cut.locationPaletteHex }}
                    />
                  ) : (
                    <MapPin size={11} className="shrink-0 text-fg-3" aria-hidden="true" />
                  )}
                  <span>{cut.locationName}</span>
                  {cut.rightsTracked ? (
                    <span className="text-[11px] font-semibold text-good">(권리 연동)</span>
                  ) : null}
                </span>
              ) : null}
              <span className="text-fg-3 tabular-nums">· 말풍선 {cut.bubbleCount}개</span>
            </div>

            <p className="text-fg-2 leading-relaxed">{cut.summary}</p>

            {cut.posePresetName ? (
              <p className="flex items-center gap-1 text-[11px] text-fg-2">
                <UserCheck size={11} className="shrink-0 text-accent" aria-hidden="true" />
                <span>{cut.poseSummaryKo ?? `포즈 · ${cut.posePresetName}`}</span>
              </p>
            ) : null}

            {cut.dialoguePreview ? (
              <p className="text-[11px] text-fg-3">
                {cut.speakers.length > 0 ? `${cut.speakers.join(", ")}: ` : ""}
                “{cut.dialoguePreview}”
              </p>
            ) : null}
          </li>
        ))}
      </ul>

      {diffLines.length > 0 ? (
        <div className="mt-2 space-y-0.5 text-[11px] text-fg-3">
          {diffLines.slice(0, 2).map((line) => (
            <p key={line}>- {line}</p>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export interface StudioGeneratedDraftReviewBoxProps {
  readonly generatedText: string;
  readonly onAssembleFromDraft: (draftText: string) => void;
  readonly disabled?: boolean;
}

/**
 * `studio.account.generate_text` 가 반환한 실제 장면 초안을 작가가 검토하고
 * 원클릭으로 콘티 컷 조립 단계에 넘길 수 있는 검토 영역.
 */
export function StudioGeneratedDraftReviewBox({
  generatedText,
  onAssembleFromDraft,
  disabled = false,
}: StudioGeneratedDraftReviewBoxProps) {
  return (
    <div
      data-testid="studio-agent-generated-draft-review"
      className="mt-2 space-y-2 rounded-lg border border-line bg-canvas/70 p-2.5 text-xs text-fg [word-break:keep-all]"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1 font-semibold text-fg">
          <FileText size={13} className="shrink-0 text-accent" aria-hidden="true" />
          생성된 장면 초안 (적용 전 검토)
        </span>
        <span className="text-[11px] text-fg-3 tabular-nums">{generatedText.length}자</span>
      </div>

      <div className="max-h-48 overflow-y-auto overscroll-contain whitespace-pre-wrap rounded-md border border-line bg-panel px-2.5 py-2 text-xs leading-relaxed text-fg">
        {generatedText}
      </div>

      <button
        type="button"
        disabled={disabled}
        data-testid="studio-agent-assemble-from-draft-button"
        onClick={() => onAssembleFromDraft(generatedText)}
        className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-accent/45 bg-accent/10 px-3 text-xs font-semibold text-accent transition-colors hover:bg-accent/15 disabled:cursor-not-allowed disabled:opacity-50"
      >
        <Layers size={13} aria-hidden="true" />
        이 초안으로 콘티 컷 조립 추가
      </button>
    </div>
  );
}

export interface StudioStoryboardRollbackBannerProps {
  readonly addedFrameCount: number;
  readonly onRollback: () => void;
}

export function StudioStoryboardRollbackBanner({
  addedFrameCount,
  onRollback,
}: StudioStoryboardRollbackBannerProps) {
  return (
    <div
      data-testid="studio-agent-rollback-banner"
      className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-accent/10 px-3 py-2 text-xs [word-break:keep-all]"
    >
      <span className="font-semibold text-fg tabular-nums">
        방금 콘티 {addedFrameCount}컷을 반영했어요.
      </span>
      <button
        type="button"
        onClick={onRollback}
        data-testid="studio-agent-rollback-storyboard-button"
        className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-accent bg-panel px-3 text-xs font-semibold text-accent transition-colors hover:bg-accent/15"
      >
        <Undo2 size={13} aria-hidden="true" />
        방금 조립 되돌리기
      </button>
    </div>
  );
}

export interface StudioAgentStepPreviewBodyProps {
  readonly toolName: string;
  readonly dryRunPreview: StudioAgentDryRunPreview;
  readonly mode: StoryboardAssemblyMode;
  readonly onChangeMode?: (mode: StoryboardAssemblyMode) => void;
  readonly disabled?: boolean;
}

export function StudioAgentStepPreviewBody({
  toolName,
  dryRunPreview,
  mode,
  onChangeMode,
  disabled = false,
}: StudioAgentStepPreviewBodyProps) {
  const storyboardPreview =
    toolName === "studio.local.assemble_storyboard_cuts"
      ? extractStoryboardPreview(dryRunPreview.previewData)
      : null;
  if (storyboardPreview) {
    return (
      <StudioDraftToCanvasPreviewCard
        preview={storyboardPreview}
        diffLines={dryRunPreview.diffLines}
        mode={mode}
        onChangeMode={onChangeMode}
        disabled={disabled}
      />
    );
  }
  return (
    <div className="mt-1.5 space-y-0.5 text-xs text-fg-2 [word-break:keep-all]">
      <p>{dryRunPreview.summaryKo}</p>
      {dryRunPreview.diffLines.map((line) => (
        <p key={line} className="text-fg-3">- {line}</p>
      ))}
    </div>
  );
}
