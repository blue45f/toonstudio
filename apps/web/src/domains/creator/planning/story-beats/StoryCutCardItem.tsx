/**
 * 스토리보드 개별 컷 카드 컴포넌트 (비주얼 프리뷰 · 장면 프롬프트 · 대사 · 효과선 · 이동/분할/병합).
 */
import { ArrowDown, ArrowUp, Layers, Scissors } from "lucide-react";
import type { PlotrCharacterBibleProfile } from "./story-beat-character-sheet-model";
import {
  mergePlotrCutWithNext,
  movePlotrCut,
  splitPlotrCut,
  updateCutDialoguePreservingSource,
} from "./story-beat-script-cut-engine";
import {
  PLOTR_SFX_PRESETS,
  type PlotrCameraFramingId,
  type PlotrCutCard,
  type PlotrDocumentState,
  type PlotrLightingMoodId,
} from "./story-beat-types";
import { PlotrVisualCutPreviewCard } from "./StoryBeatVisualCutPreviewCard";
import { StoryCutImagePreview } from "./StoryCutImagePreview";
import { isStoryAiGeneratedImage, storyImageOriginLabel } from "./story-image-origin";
import {
  enhanceSingleCutVisualPrompt,
  resetCutScenePromptToOriginal,
} from "./story-scene-visual-prompt";
import { StorySceneVisualPromptCard } from "./StorySceneVisualPromptCard";
import { EffectLineVisualCards } from "./StoryVisualControlCards";

export interface StoryCutCardItemProps {
  readonly document: PlotrDocumentState;
  readonly cut: PlotrCutCard;
  readonly index: number;
  readonly isSelected: boolean;
  readonly multiSelectCuts: boolean;
  readonly expertMode: boolean;
  readonly readOnly: boolean;
  readonly imagesBusy: boolean;
  readonly aiPromptBusy: boolean;
  readonly sceneName?: string;
  readonly characterProfiles: readonly PlotrCharacterBibleProfile[];
  readonly hasReverseShotWarning: boolean;
  readonly onToggleSelection: (cutId: string, multi: boolean) => void;
  readonly onChangeFraming: (cutId: string, framing: PlotrCameraFramingId) => void;
  readonly onChangeLightingMood: (cutId: string, mood: PlotrLightingMoodId) => void;
  readonly onGenerateAiImage: (cutId: string) => void;
  readonly onRenderLocalConti: (cutId: string) => void;
  readonly onAiRewritePrompt: (cutId: string) => void;
  readonly onUpdateDocument: (
    updater: (prev: PlotrDocumentState) => PlotrDocumentState,
    noticeKo?: string,
  ) => boolean | void | Promise<boolean | void>;
}

const BTN =
  "plotr-btn-tactile inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border px-3 text-xs font-semibold [word-break:keep-all] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";

export function StoryCutCardItem({
  document,
  cut,
  index,
  isSelected,
  multiSelectCuts,
  expertMode,
  readOnly,
  imagesBusy,
  aiPromptBusy,
  sceneName,
  characterProfiles,
  hasReverseShotWarning,
  onToggleSelection,
  onChangeFraming,
  onChangeLightingMood,
  onGenerateAiImage,
  onRenderLocalConti,
  onAiRewritePrompt,
  onUpdateDocument,
}: StoryCutCardItemProps) {
  return (
    <li
      style={{ ["--plotr-index" as string]: index }}
      data-testid={`plotr-cut-card-${cut.id}`}
      data-selected={isSelected ? "true" : "false"}
      className="plotr-cut-card plotr-stagger-card flex flex-col gap-2.5 rounded-xl p-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          aria-pressed={isSelected}
          onClick={(e) => onToggleSelection(cut.id, multiSelectCuts || e.shiftKey)}
          className="inline-flex min-h-11 items-center gap-2 text-left text-xs font-bold text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          <span className="rounded-md border border-line bg-panel px-2 py-0.5 tabular-nums text-accent">
            {cut.sceneTitle}
          </span>
          <span className="text-fg-2">{cut.cameraShot}</span>
        </button>
        <div className="flex flex-wrap items-center gap-1 text-xs tabular-nums">
          {cut.referencedAssetIds.length > 0 ? (
            <span
              data-testid={`plotr-cut-ref-badge-${cut.id}`}
              className="rounded-md border border-accent/40 bg-accent-soft px-2 py-0.5 font-semibold text-accent"
            >
              소재 {cut.referencedAssetIds.length} 참조
            </span>
          ) : null}
          <span className="rounded-md border border-line bg-panel px-2 py-0.5 text-fg-2">
            {cut.generatedImage
              ? isStoryAiGeneratedImage(cut.generatedImage)
                ? "생성 이미지"
                : storyImageOriginLabel(cut.generatedImage)
              : "구도 미리보기"}
          </span>
        </div>
      </div>

      {cut.productionSceneId ? (
        <p className="break-words text-xs text-fg-2">
          장면: {sceneName ?? "연결을 다시 확인해야 해요"}
        </p>
      ) : null}
      {cut.generatedImage ? <StoryCutImagePreview document={document} cut={cut} /> : null}
      <PlotrVisualCutPreviewCard
        cut={cut}
        worldSettingNote={document.helper.worldSettingNote}
        docMood={document.helper.mood}
        characterProfiles={characterProfiles}
        hasReverseShotWarning={hasReverseShotWarning}
        onChangeFraming={onChangeFraming}
        onChangeLightingMood={onChangeLightingMood}
      />

      <StorySceneVisualPromptCard
        document={document}
        cut={cut}
        disabled={readOnly || imagesBusy}
        aiRewriteBusy={aiPromptBusy}
        onChangeCutFields={(cutId, patch, notice) =>
          onUpdateDocument(
            (prev) => ({
              ...prev,
              cuts: prev.cuts.map((c) => (c.id === cutId ? { ...c, ...patch } : c)),
            }),
            notice,
          )
        }
        onEnhancePrompt={(cutId) =>
          onUpdateDocument(
            (prev) => enhanceSingleCutVisualPrompt(prev, cutId),
            `${cut.sceneTitle}의 장면 프롬프트를 구체 시각 자세·광원 규칙으로 강화했어요.`,
          )
        }
        onAiRewritePrompt={onAiRewritePrompt}
        onResetPrompt={(cutId) =>
          onUpdateDocument(
            (prev) => resetCutScenePromptToOriginal(prev, cutId),
            `${cut.sceneTitle}의 장면 프롬프트를 분석 원본으로 되돌렸어요.`,
          )
        }
        onRenderLocalConti={onRenderLocalConti}
      />

      <button
        type="button"
        className={`${BTN} border-line bg-panel text-fg`}
        disabled={imagesBusy || readOnly}
        onClick={() => onGenerateAiImage(cut.id)}
        data-testid={`story-generate-cut-${cut.id}`}
      >
        {cut.generatedImage ? "이 프롬프트로 AI 이미지 다시 생성" : "이 컷 이미지 생성"}
      </button>
      <p className="text-xs leading-relaxed text-fg [word-break:keep-all]">
        {cut.actionSummary}
      </p>

      {cut.dialogues.length > 0 ? (
        <div className="space-y-1.5">
          {cut.dialogues.map((dlg) => (
            <label
              key={dlg.id}
              className={`block rounded-lg border p-2 text-xs ${
                cut.bubblesApplied ? "border-accent/45 bg-panel" : "border-dashed border-line bg-panel/60"
              }`}
            >
              <span className="text-xs font-semibold text-fg-3">
                {dlg.kind === "narration" ? "나레이션" : dlg.speaker || "화자"}
                {cut.bubblesApplied ? " · 말풍선 배치됨" : " · 대사 미리보기"}
              </span>
              <input
                type="text"
                value={dlg.text}
                data-testid={`plotr-dialogue-input-${cut.id}-${dlg.id}`}
                onChange={(e) =>
                  onUpdateDocument((prev) => ({
                    ...prev,
                    cuts: updateCutDialoguePreservingSource(prev.cuts, cut.id, dlg.id, e.target.value),
                  }))
                }
                className="mt-1 min-h-11 w-full rounded-md border border-line bg-card px-2 text-xs text-fg"
              />
            </label>
          ))}
        </div>
      ) : null}

      <div className="space-y-2 border-t border-line pt-2">
        <EffectLineVisualCards
          cutId={cut.id}
          sceneTitle={cut.sceneTitle}
          activeEffect={cut.effectLine}
          onSelect={(nextEffect) =>
            onUpdateDocument((prev) => ({
              ...prev,
              cuts: prev.cuts.map((c) => (c.id === cut.id ? { ...c, effectLine: nextEffect } : c)),
            }))
          }
        />
        <div className="flex flex-wrap items-center gap-1.5">
          <select
            aria-label={`${cut.sceneTitle} 효과음`}
            value={PLOTR_SFX_PRESETS.includes(cut.sfxText) ? cut.sfxText : ""}
            onChange={(e) => {
              const nextSfx = e.target.value;
              onUpdateDocument((prev) => ({
                ...prev,
                cuts: prev.cuts.map((c) => (c.id === cut.id ? { ...c, sfxText: nextSfx } : c)),
              }));
            }}
            className="min-h-11 rounded-lg border border-line bg-panel px-2 text-xs text-fg"
          >
            <option value="">효과음 없음</option>
            {PLOTR_SFX_PRESETS.map((sfx) => (
              <option key={sfx} value={sfx}>{sfx}</option>
            ))}
          </select>

          <div className="ml-auto flex flex-wrap items-center gap-1">
            <button
              type="button"
              aria-label={`${cut.sceneTitle} 다중 선택 토글`}
              aria-pressed={isSelected}
              onClick={() => onToggleSelection(cut.id, true)}
              className={`${BTN} border-line bg-panel text-fg-2 hover:text-fg`}
            >
              {isSelected ? "선택됨" : "선택"}
            </button>
            {expertMode ? (
              <>
                <button
                  type="button"
                  aria-label={`${cut.sceneTitle} 위로 이동`}
                  disabled={index === 0}
                  title={index === 0 ? "첫 번째 컷이에요" : "위로 옮기기"}
                  onClick={() => onUpdateDocument((prev) => ({ ...prev, cuts: movePlotrCut(prev.cuts, cut.id, -1) }))}
                  className={`${BTN} border-line bg-panel text-fg-2 disabled:opacity-40`}
                >
                  <ArrowUp className="size-3.5" aria-hidden="true" />
                  <span>위로</span>
                </button>
                <button
                  type="button"
                  aria-label={`${cut.sceneTitle} 아래로 이동`}
                  disabled={index === document.cuts.length - 1}
                  title={index === document.cuts.length - 1 ? "마지막 컷이에요" : "아래로 옮기기"}
                  onClick={() => onUpdateDocument((prev) => ({ ...prev, cuts: movePlotrCut(prev.cuts, cut.id, 1) }))}
                  className={`${BTN} border-line bg-panel text-fg-2 disabled:opacity-40`}
                >
                  <ArrowDown className="size-3.5" aria-hidden="true" />
                  <span>아래로</span>
                </button>
                <button
                  type="button"
                  onClick={() => onUpdateDocument((prev) => ({ ...prev, cuts: splitPlotrCut(prev.cuts, cut.id) }), `${cut.sceneTitle}을 두 컷으로 나눴어요.`)}
                  className={`${BTN} border-line bg-panel text-fg-2 hover:text-fg`}
                >
                  <Scissors className="size-3.5" aria-hidden="true" />
                  <span>나누기</span>
                </button>
                <button
                  type="button"
                  disabled={index === document.cuts.length - 1 || cut.productionSceneId !== document.cuts[index + 1]?.productionSceneId}
                  title={
                    index === document.cuts.length - 1
                      ? "뒤에 이어진 컷이 없어요"
                      : cut.productionSceneId !== document.cuts[index + 1]?.productionSceneId
                        ? "같은 장면에 연결된 컷끼리만 합칠 수 있어요"
                        : "다음 컷과 합치기"
                  }
                  onClick={() => onUpdateDocument((prev) => ({ ...prev, cuts: mergePlotrCutWithNext(prev.cuts, cut.id) }), `${cut.sceneTitle}과 다음 컷을 하나로 합쳤어요.`)}
                  className={`${BTN} border-line bg-panel text-fg-2 hover:text-fg disabled:opacity-40`}
                >
                  <Layers className="size-3.5" aria-hidden="true" />
                  <span>합치기</span>
                </button>
              </>
            ) : null}
          </div>
        </div>
      </div>
    </li>
  );
}
