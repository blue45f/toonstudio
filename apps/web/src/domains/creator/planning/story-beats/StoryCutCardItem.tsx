/**
 * 스토리보드 개별 컷 카드 (선택 컷 포커스 확장 + 비선택 컷 슬림 요약 + 소재 드래그 앤 드롭 참조 + 부분 편집·즉시 채색).
 *
 * - 선택되지 않은 컷(`!isSelected`)은 썸네일·지문·대사 요약·빠른 생성만 노출해 다중 컷 스크롤 과밀과 3중 카드 중첩을 해소한다.
 * - 상단 일관성 소재 칩을 카드로 끌어다 놓으면(`onDrop`) 해당 컷의 `referencedAssetIds`에 즉시 연결된다.
 */
import { ArrowDown, ArrowUp, ChevronDown, Crop, Layers, Paintbrush, Scissors } from "lucide-react";
import { useState, type DragEvent } from "react";
import { resolveJosa } from "@/shared/lib/resolve-josa";
import type { PlotrCharacterBibleProfile } from "./story-beat-character-sheet-model";
import {
  mergePlotrCutWithNext,
  movePlotrCut,
  splitPlotrCut,
  toggleCutAssetReference,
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
import { StoryCutQuickEditModal } from "./StoryCutQuickEditModal";
import { applyPreparedStoryCutEdit, type LocalCutEditCommit } from "./story-cut-local-raster-preparation";
import { useLocalStoryCutEdit } from "./use-local-story-cut-edit";
import { colorizeCutLineartOnDevice } from "./story-cut-canvas-edit-engine";
import { isStoryAiGeneratedImage, storyImageOriginLabel } from "./story-image-origin";
import {
  enhanceSingleCutVisualPrompt,
  resetCutScenePromptToOriginal,
} from "./story-scene-visual-prompt";
import { StorySceneVisualPromptCard } from "./StorySceneVisualPromptCard";
import { EffectLineVisualCards } from "./StoryVisualControlCards";

export const STORY_ASSET_DRAG_MIME = "application/x-toonstudio-story-asset-id";

export interface StoryCutCardItemProps {
  readonly document: PlotrDocumentState;
  readonly cut: PlotrCutCard;
  readonly index: number;
  readonly isSelected: boolean;
  readonly isDetailOpen?: boolean;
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
  readonly onUpdateDocument: LocalCutEditCommit;
}

const BTN =
  "plotr-btn-tactile inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border px-3 text-xs font-semibold [word-break:keep-all] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";

function extractDraggedAssetId(event: DragEvent<HTMLElement>): string | null {
  const custom = event.dataTransfer?.getData(STORY_ASSET_DRAG_MIME)?.trim();
  if (custom) return custom;
  const plain = event.dataTransfer?.getData("text/plain")?.trim() ?? "";
  return plain.startsWith("story-asset:") ? plain.slice("story-asset:".length).trim() : null;
}

export function StoryCutCardItem({
  document,
  cut,
  index,
  isSelected,
  isDetailOpen,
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
  const expanded = isDetailOpen ?? isSelected;
  const [dropActive, setDropActive] = useState(false);
  const [showQuickEdit, setShowQuickEdit] = useState(false);
  const localColor = useLocalStoryCutEdit(`${document.projectId}:${cut.id}`, readOnly || imagesBusy || !expanded);


  const handleDropAsset = (event: DragEvent<HTMLLIElement>) => {
    event.preventDefault();
    setDropActive(false);
    if (readOnly || imagesBusy) return;
    const assetId = extractDraggedAssetId(event);
    if (!assetId) return;
    const asset = document.assets.find((a) => a.id === assetId);
    if (!asset) return;
    const alreadyLinked = cut.referencedAssetIds.includes(assetId);
    if (alreadyLinked) return;
    onUpdateDocument(
      (prev) => ({
        ...prev,
        cuts: toggleCutAssetReference(prev.cuts, cut.id, assetId),
      }),
      `'${asset.name}' 소재를 ${cut.sceneTitle}에 드래그해 연결했어요.`,
    );
  };

  return (
    <li
      style={{ ["--plotr-index" as string]: index }}
      data-testid={`plotr-cut-card-${cut.id}`}
      data-selected={isSelected ? "true" : "false"}
      data-compact={expanded ? "false" : "true"}
      data-drop-active={dropActive ? "true" : "false"}
      onDragOver={(e) => {
        if (readOnly || imagesBusy) return;
        e.preventDefault();
        if (!dropActive) setDropActive(true);
      }}
      onDragLeave={() => setDropActive(false)}
      onDrop={handleDropAsset}
      className={`plotr-cut-card plotr-stagger-card flex flex-col gap-2.5 rounded-xl p-3 ${
        dropActive ? "ring-2 ring-accent" : ""
      }`}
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
          장면: {sceneName ?? "연결을 다시 확인해 주세요"}
        </p>
      ) : null}

      {cut.generatedImage ? <StoryCutImagePreview document={document} cut={cut} /> : null}

      {/* 비선택 카드는 슬림 요약으로 노출해 3중 테두리 중첩과 컨트롤 반복을 제거한다 */}
      {!expanded ? (
        <div className="space-y-2 border-t border-line pt-2 text-xs">
          <p className="line-clamp-2 leading-relaxed text-fg [word-break:keep-all]">
            {cut.actionSummary}
          </p>
          {cut.dialogues[0] ? (
            <p className="truncate text-fg-2">
              {cut.dialogues[0].kind === "narration"
                ? `(나레이션) ${cut.dialogues[0].text}`
                : `${cut.dialogues[0].speaker || "화자"}: “${cut.dialogues[0].text}”`}
            </p>
          ) : null}
          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
                disabled={imagesBusy || readOnly}
                onClick={() => onGenerateAiImage(cut.id)}
                data-testid={`story-generate-cut-${cut.id}`}
              >
                {cut.generatedImage ? "AI 다시 생성" : "이 컷 이미지 생성"}
              </button>
              <button
                type="button"
                onClick={() => onToggleSelection(cut.id, false)}
                className={`${BTN} border-accent/45 bg-accent-soft text-accent`}
              >
                <ChevronDown className="size-3.5" aria-hidden="true" />
                <span>구도·프롬프트 편집</span>
              </button>
            </div>
            <button
              type="button"
              aria-label={`${cut.sceneTitle} 다중 선택 토글`}
              aria-pressed={isSelected}
              onClick={() => onToggleSelection(cut.id, true)}
              className={`${BTN} border-line bg-panel text-fg-2 hover:text-fg`}
            >
              선택
            </button>
          </div>
        </div>
      ) : (
        <>
          <PlotrVisualCutPreviewCard
            cut={cut}
            worldSettingNote={document.helper.worldSettingNote}
            docMood={document.helper.mood}
            characterProfiles={characterProfiles}
            hasReverseShotWarning={hasReverseShotWarning}
            onChangeFraming={onChangeFraming}
            onChangeLightingMood={onChangeLightingMood}
          />

          <div className="border-t border-line pt-2.5">
            <StorySceneVisualPromptCard
              document={document}
              cut={cut}
              flatChrome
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
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              className={`${BTN} flex-1 border-accent bg-accent text-on-accent`}
              disabled={imagesBusy || readOnly}
              onClick={() => onGenerateAiImage(cut.id)}
              data-testid={`story-generate-cut-${cut.id}`}
            >
              {cut.generatedImage ? "이 프롬프트로 AI 이미지 다시 생성" : "이 컷 이미지 생성"}
            </button>

            <button
              type="button"
              data-testid={`story-quick-autocolor-cut-${cut.id}`}
              disabled={imagesBusy || readOnly || localColor.busy}
              onClick={() => localColor.run(signal => applyPreparedStoryCutEdit({
                snapshot: document, targetIds: [cut.id], lineartOnly: true, commit: onUpdateDocument, signal,
                edit: (prev, sources) => colorizeCutLineartOnDevice(prev, cut.id, { sourceBuffer: sources.get(cut.id) }),
                notice: `${cut.sceneTitle} 선화에 인물 팔레트·조명 셀 채색을 바로 반영했어요.`,
              }))}
              className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
            >
              <Paintbrush className="size-3.5 text-accent" aria-hidden="true" />
              <span>선화 즉시 채색</span>
            </button>

            <button
              type="button"
              data-testid={`story-open-region-edit-${cut.id}`}
              aria-expanded={showQuickEdit}
              disabled={imagesBusy || readOnly}
              onClick={() => setShowQuickEdit((v) => !v)}
              className={`${BTN} ${
                showQuickEdit
                  ? "border-accent bg-accent-soft text-accent"
                  : "border-line bg-panel text-fg hover:bg-raised"
              }`}
            >
              <Crop className="size-3.5 text-accent" aria-hidden="true" />
              <span>{showQuickEdit ? "부분 편집 닫기" : "부분 편집 · 배경 분리"}</span>
            </button>
          </div>

          {showQuickEdit ? (
            <StoryCutQuickEditModal
              document={document}
              cut={cut}
              disabled={imagesBusy || readOnly}
              onUpdateDocument={onUpdateDocument}
              onClose={() => setShowQuickEdit(false)}
            />
          ) : null}

          <p className="text-xs leading-relaxed text-fg [word-break:keep-all]">
            {cut.actionSummary}
          </p>

          {cut.dialogues.length > 0 ? (
            <div className="space-y-1.5">
              {cut.dialogues.map((dlg) => (
                <label key={dlg.id} className="block text-xs">
                  <span className="font-semibold text-fg-3">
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
                    className="mt-1 min-h-11 w-full rounded-lg border border-line bg-panel px-2.5 text-xs text-fg"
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
                  선택됨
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
                      onClick={() => onUpdateDocument((prev) => ({ ...prev, cuts: splitPlotrCut(prev.cuts, cut.id) }), resolveJosa(`${cut.sceneTitle}을(를) 두 컷으로 나눴어요.`))}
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
                      onClick={() => onUpdateDocument((prev) => ({ ...prev, cuts: mergePlotrCutWithNext(prev.cuts, cut.id) }), resolveJosa(`${cut.sceneTitle}과(와) 다음 컷을 하나로 합쳤어요.`))}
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
        </>
      )}
    </li>
  );
}
