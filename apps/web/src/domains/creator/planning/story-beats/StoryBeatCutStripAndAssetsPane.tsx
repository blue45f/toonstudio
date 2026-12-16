/**
 * Plotr 컷 스트립 · 선택 개수 반응형 프롬프트 바 · 빈 컷 일괄 조립 큐(Esc 중단) ·
 * 말풍선/효과선/효과음 · 텐션 곡선 · 프로젝트 그림체 패널.
 */
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Layers,
  MessageSquare,
  Play,
  Scissors,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import {
  resolveContextPromptMode,
} from "./story-beat-consistency-and-batch";
import { auditCharacterConsistencyAcrossCuts } from "./story-beat-character-sheet-model";
import {
  applyGlobalPanelBorder,
  auditReverseShotAxis,
  batchToggleCutBubbles,
  fixReverseShotAxisOnCut,
  mergePlotrCutWithNext,
  movePlotrCut,
  splitPlotrCut,
  updateCutDialoguePreservingSource,
} from "./story-beat-script-cut-engine";
import {
  PLOTR_CAMERA_FRAMING_PRESETS,
  PLOTR_LIGHTING_MOOD_PRESETS,
  applyCutFramingPreset,
  applyCutLightingMood,
} from "./story-beat-visual-cut-renderer";
import {
  PLOTR_SFX_PRESETS,
  type PlotrCameraFramingId,
  type PlotrCutCard,
  type PlotrDocumentState,
  type PlotrLightingMoodId,
} from "./story-beat-types";
import { PlotrCharacterConsistencySheet } from "./StoryBeatCharacterConsistencySheet";
import { PlotrConsistencyAssetStrip } from "./StoryBeatConsistencyAssetStrip";
import { PlotrTensionAndStylePanel } from "./StoryBeatTensionAndStylePanel";
import { PlotrVisualCutPreviewCard } from "./StoryBeatVisualCutPreviewCard";
import { StoryThreeDBlockingStrip } from "./StoryThreeDBlockingStrip";
import { storyEmptyCutsForBatch, useStoryImageGeneration } from "./use-story-image-generation";
import { StorySceneBatchControls } from "./StorySceneBatchControls";
import { assignStoryCutsToScene, storyProductionScenes } from "./story-scene-batch";
import { StoryImageGenerationStatus } from "./StoryImageGenerationStatus";
import { StoryStyleReferencePanel } from "./StoryStyleReferencePanel";
import { StoryColorControls } from "./StoryColorControls";
import { StoryCutSketchImport } from "./StoryCutSketchImport";
import { StoryCutImageAnalysisPanel } from "./StoryCutImageAnalysisPanel";
import { StoryNativeStageCutControl } from "./StoryNativeStageCutControl";
import { StoryProductionControls } from "./StoryProductionControls";
import { isStoryAiGeneratedImage, storyImageOriginLabel } from "./story-image-origin";
import { StoryCutImagePreview } from "./StoryCutImagePreview";
import { createStoryPromptCut, storyPromptReferences } from "./story-prompt-cut";
import type { StoryCutImageOptions } from "./story-image-generation";
import type { DerivedThreeDBlockingSpec } from "./story-atelier-presets-and-blocking";
import {
  EffectLineVisualCards,
  StoryContextPromptBar,
} from "./StoryVisualControlCards";

export interface PlotrCutStripAndAssetsPaneProps {
  readonly document: PlotrDocumentState;
  readonly expertMode: boolean;
  readonly initialSceneId?: string;
  readonly readOnly?: boolean;
  readonly readCurrent?: () => PlotrDocumentState;
  readonly onUpdateDocument: (
    updater: (prev: PlotrDocumentState) => PlotrDocumentState,
    noticeKo?: string,
    guard?: () => boolean,
  ) => boolean | void | Promise<boolean | void>;
}

const BTN =
  "plotr-btn-tactile inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border px-3 text-xs font-semibold [word-break:keep-all] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";

export function PlotrCutStripAndAssetsPane(props: PlotrCutStripAndAssetsPaneProps) {
  return <ProjectCutStripAndAssetsPane key={props.document.projectId} {...props} />;
}

function ProjectCutStripAndAssetsPane({
  document,
  expertMode,
  initialSceneId,
  readOnly = false,
  onUpdateDocument,
  readCurrent,
}: PlotrCutStripAndAssetsPaneProps) {
  const [selectedCutIds, setSelectedCutIds] = useState<readonly string[]>(() =>
    document.cuts[0] ? [document.cuts[0].id] : [],
  );
  const [promptInput, setPromptInput] = useState("");
  const [multiSelectCuts, setMultiSelectCuts] = useState(false);
  const images = useStoryImageGeneration({ document, onChange: (next, guard) => onUpdateDocument(() => next, undefined, guard), readOnly, readCurrent });
  const generateCut = images.generateCut;
  const [pendingCut, setPendingCut] = useState<{ id: string; options: StoryCutImageOptions } | null>(null);
  useEffect(() => {
    if (!pendingCut || !document.cuts.some((cut) => cut.id === pendingCut.id)) return;
    setPendingCut(null);
    void generateCut(pendingCut.id, pendingCut.options);
  }, [pendingCut, document.cuts, generateCut]);

  const validSelectedIds = useMemo(() => {
    const existing = new Set(document.cuts.map((c) => c.id));
    return selectedCutIds.filter((id) => existing.has(id));
  }, [document.cuts, selectedCutIds]);

  const primaryCut: PlotrCutCard | null = useMemo(() => {
    const firstId = validSelectedIds[0];
    return document.cuts.find((c) => c.id === firstId) ?? document.cuts[0] ?? null;
  }, [document.cuts, validSelectedIds]);

  const selectedAssetIds = useMemo(
    () => storyPromptReferences(document.cuts, validSelectedIds).referencedAssetIds,
    [document.cuts, validSelectedIds],
  );
  const promptMode = resolveContextPromptMode(
    validSelectedIds,
    validSelectedIds.length >= 2 ? selectedAssetIds : [],
  );
  const characterAssets = useMemo(
    () => document.assets.filter((asset) => asset.category === "character"),
    [document.assets],
  );
  const previousBlocking = useMemo(() => {
    if (!primaryCut) return null;
    const idx = document.cuts.findIndex((c) => c.id === primaryCut.id);
    const previous = idx > 0 ? document.cuts[idx - 1] : undefined;
    return previous?.locationName === primaryCut.locationName ? previous.blocking3d ?? null : null;
  }, [document.cuts, primaryCut]);

  const handleApplyThreeDBlocking = (
    cutId: string,
    derived: DerivedThreeDBlockingSpec,
  ) => {
    if (readOnly || images.busy || primaryCut?.id !== cutId) return;
    onUpdateDocument(
      (prev) => prev.projectId !== document.projectId || !prev.cuts.some((cut) => cut.id === cutId) ? prev : ({
        ...prev,
        cuts: prev.cuts.map((cut) =>
          cut.id === cutId
            ? {
                ...cut,
                blocking3d: derived.blocking3d,
                cameraSide: derived.cameraSide,
                framingPreset: derived.framingPreset,
                cameraShot: derived.cameraShot,
                compositionBrief: `[3D 콘티] ${derived.cameraShot} · ${cut.actionSummary}`,
              }
            : cut,
        ),
      }),
      `${primaryCut?.sceneTitle ?? "선택 컷"}에 3D 구도(${derived.cameraShot})를 반영했어요.`,
    );
  };
  const reverseShotWarnings = useMemo(
    () => auditReverseShotAxis(document.cuts),
    [document.cuts],
  );
  const reverseShotWarningCutIds = useMemo(
    () => new Set(reverseShotWarnings.map((w) => w.cutId)),
    [reverseShotWarnings],
  );
  const characterAudit = useMemo(
    () =>
      auditCharacterConsistencyAcrossCuts(
        document.assets,
        document.cuts,
        document.codexEntries,
      ),
    [document.assets, document.cuts, document.codexEntries],
  );

  const handleChangeCutFraming = (cutId: string, framing: PlotrCameraFramingId) => {
    const label = PLOTR_CAMERA_FRAMING_PRESETS[framing].labelKo;
    onUpdateDocument(
      (prev) => ({ ...prev, cuts: applyCutFramingPreset(prev.cuts, cutId, framing) }),
      `카메라 구도를 '${label}'으로 바로 전환했어요.`,
    );
  };

  const handleChangeCutLightingMood = (cutId: string, mood: PlotrLightingMoodId) => {
    const label = PLOTR_LIGHTING_MOOD_PRESETS[mood].labelKo;
    onUpdateDocument(
      (prev) => ({ ...prev, cuts: applyCutLightingMood(prev.cuts, cutId, mood) }),
      `조명 분위기를 '${label}' 무드로 바꿨어요.`,
    );
  };

  const handleToggleCutSelection = (cutId: string, multi: boolean) => {
    setSelectedCutIds((prev) => {
      if (!multi) {
        return prev.length === 1 && prev[0] === cutId ? [] : [cutId];
      }
      return prev.includes(cutId)
        ? prev.filter((id) => id !== cutId)
        : [...prev, cutId];
    });
  };

  const handleContextPromptSubmit = () => {
    const instruction = promptInput.trim();
    if (!instruction || images.busy || readOnly) return;
    if (promptMode.mode === "edit" && primaryCut) {
      void images.generateCut(primaryCut.id, { mode: primaryCut.generatedImage ? "edit" : "generate", instruction });
    } else {
      const created = createStoryPromptCut(document, instruction, validSelectedIds);
      onUpdateDocument((previous) => ({ ...previous, cuts: [...previous.cuts, created] }), "새 컷의 생성 요청을 준비했어요.");
      setSelectedCutIds([created.id]);
      setPendingCut({ id: created.id, options: { mode: "generate", instruction, referenceCutIds: validSelectedIds } });
    }
    setPromptInput("");
  };
  const handleStyleOnlyRestyle = () => {
    if (primaryCut?.generatedImage && !images.busy) void images.generateCut(primaryCut.id, { mode: "restyle" });
  };
  const sceneNames = new Map(storyProductionScenes(document).map((scene) => [scene.id, scene.titleKo || "이름 없는 장면"]));
  const emptyCutCount = storyEmptyCutsForBatch(document.cuts).length;
  const selectedEmptyCutCount = storyEmptyCutsForBatch(document.cuts, validSelectedIds).length;
  const activeRefCount = selectedAssetIds.length;

  return (
    <div className="space-y-4">
      <PlotrConsistencyAssetStrip
        document={document}
        primaryCut={primaryCut}
        onUpdateDocument={onUpdateDocument}
        onGenerateAsset={(id) => { void images.generateAsset(id); }}
        imageBusy={images.busy}
      />

      <PlotrCharacterConsistencySheet
        document={document}
        audit={characterAudit}
        onUpdateDocument={onUpdateDocument}
      />

      {/* 빈 컷 일괄 조립 · 말풍선 한꺼번에 올리기 · 컷선 */}
      <section
        aria-label="컷 일괄 작업 도구"
        className="flex flex-wrap items-center gap-2 rounded-xl border border-line bg-panel p-3"
      >
        {document.cuts.length > 0 ? (
          <div className="flex w-full min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-fg-2">
            <span className="font-semibold text-fg">생성에 쓸 화풍</span>
            <span className="min-w-0 break-words">{document.artStyle.labelKo}</span>
            <span>· 화풍 참조 {document.artStyle.referenceImages?.length ?? 0}장</span>
          </div>
        ) : null}
        <button
          type="button"
          data-testid="plotr-batch-assemble-btn"
          onClick={() => { void images.generateAll(); }}
          disabled={readOnly || images.busy || emptyCutCount === 0}
          title={document.cuts.length === 0 ? "먼저 대본을 컷으로 나눠 주세요" : undefined}
          className={`${BTN} border-accent bg-accent text-on-accent disabled:opacity-40`}
        >
          <Play className="size-3.5" aria-hidden="true" />
          <span className="tabular-nums">빈 컷 이미지 생성 ({emptyCutCount}컷)</span>
        </button>
        {document.cuts.length > 1 ? (
          <button type="button" aria-pressed={multiSelectCuts}
            onClick={() => {
              if (multiSelectCuts) setSelectedCutIds((ids) => ids.slice(0, 1));
              setMultiSelectCuts(!multiSelectCuts);
            }}
            className={`${BTN} border-line bg-card text-fg hover:bg-raised aria-pressed:border-accent aria-pressed:bg-accent-soft`}>
            여러 컷 선택
          </button>
        ) : null}
        {validSelectedIds.length > 0 ? (
          <button
            type="button"
            onClick={() => { void images.generateEmptyCuts(validSelectedIds); }}
            disabled={readOnly || images.busy || selectedEmptyCutCount === 0}
            className={`${BTN} border-line bg-card text-fg hover:bg-raised disabled:opacity-40`}
          >
            <Play className="size-3.5" aria-hidden="true" />
            선택한 빈 컷만 생성 ({selectedEmptyCutCount}컷)
          </button>
        ) : null}

        <button
          type="button"
          data-testid="plotr-batch-bubbles-btn"
          onClick={() =>
            onUpdateDocument(
              (prev) => ({ ...prev, cuts: batchToggleCutBubbles(prev.cuts, true) }),
              "모든 컷에 대사·나레이션 말풍선을 올렸어요(수정한 대사는 그대로 유지돼요).",
            )
          }
          disabled={document.cuts.length === 0}
          title={document.cuts.length === 0 ? "먼저 컷을 만들어 주세요" : undefined}
          className={`${BTN} border-line bg-card text-fg hover:bg-raised disabled:opacity-40`}
        >
          <MessageSquare className="size-3.5" aria-hidden="true" />
          <span>말풍선 올리기</span>
        </button>

        <button
          type="button"
          data-testid="plotr-clear-bubbles-btn"
          onClick={() =>
            onUpdateDocument(
              (prev) => ({ ...prev, cuts: batchToggleCutBubbles(prev.cuts, false) }),
              "전체 말풍선을 지웠어요(수정해 둔 원본 대사와 효과선·효과음은 보존돼요).",
            )
          }
          disabled={document.cuts.length === 0}
          title={document.cuts.length === 0 ? "지울 컷이 없어요" : undefined}
          className={`${BTN} border-line bg-card text-fg-2 hover:bg-raised hover:text-fg disabled:opacity-40`}
        >
          말풍선 지우기
        </button>

        {expertMode ? (
          <label className="ml-auto inline-flex min-h-11 items-center gap-2 rounded-lg border border-line bg-card px-3 text-xs text-fg-2">
            <input
              type="checkbox"
              checked={document.panelBorderEnabled}
              onChange={(e) =>
                onUpdateDocument((prev) => ({
                  ...prev,
                  panelBorderEnabled: e.target.checked,
                  cuts: applyGlobalPanelBorder(
                    prev.cuts,
                    e.target.checked,
                    prev.panelBorderWidthPx,
                  ),
                }))
              }
            />
            <span>컷선</span>
            <input
              type="range"
              min={1}
              max={8}
              value={document.panelBorderWidthPx}
              aria-label="컷선 굵기"
              onChange={(e) => {
                const widthPx = Number(e.target.value);
                onUpdateDocument((prev) => ({
                  ...prev,
                  panelBorderWidthPx: widthPx,
                  cuts: applyGlobalPanelBorder(prev.cuts, prev.panelBorderEnabled, widthPx),
                }));
              }}
              className="w-16 accent-accent"
            />
            <span className="tabular-nums">{document.panelBorderWidthPx}px</span>
          </label>
        ) : null}
      </section>

      <StorySceneBatchControls
        document={document}
        initialSceneId={initialSceneId}
        selectedCutIds={validSelectedIds}
        disabled={readOnly || images.busy}
        onAssign={(sceneId) => onUpdateDocument((previous) => previous.projectId !== document.projectId
          ? previous : assignStoryCutsToScene(previous, validSelectedIds, sceneId))}
        onGenerate={(sceneId) => { void images.generateScene(sceneId); }}
      />

      <StoryImageGenerationStatus status={images.status} busy={images.busy} onCancel={images.cancel} onRetry={() => { void images.retryFailed(); }} disabled={readOnly} />

      {reverseShotWarnings.length > 0 ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-warn/45 bg-warn/10 px-3 py-2.5 text-xs text-warn"
        >
          <span className="inline-flex items-center gap-1.5">
            <AlertTriangle className="size-4 shrink-0" aria-hidden="true" />
            <span>{reverseShotWarnings[0]!.messageKo}</span>
          </span>
          <button
            type="button"
            onClick={() =>
              onUpdateDocument(
                (prev) => ({
                  ...prev,
                  cuts: fixReverseShotAxisOnCut(prev.cuts, reverseShotWarnings[0]!.cutId),
                }),
                "180° 리버스 샷 시선 축을 반대편으로 바로잡았어요.",
              )
            }
            className={`${BTN} border-warn/50 bg-panel text-warn`}
          >
            시선 축 바로잡기
          </button>
        </div>
      ) : null}

      {primaryCut && !primaryCut.generatedImage ? (
        <StoryCutSketchImport key={`sketch:${primaryCut.id}`} projectId={document.projectId} cut={primaryCut}
          disabled={readOnly || images.busy} onUpdateDocument={onUpdateDocument} />
      ) : null}
      {primaryCut?.generatedImage ? (
        <StoryCutImageAnalysisPanel
          document={document}
          cutId={primaryCut.id}
          disabled={readOnly || images.busy}
          onUpdateDocument={onUpdateDocument}
        />
      ) : null}
      {primaryCut ? (
        <StoryNativeStageCutControl
          document={document}
          cut={primaryCut}
          readOnly={readOnly}
          busy={images.busy}
          readCurrent={readCurrent}
          onUpdateDocument={onUpdateDocument}
        />
      ) : null}

      {/* 제로 비용 인라인 3D 구도 선행 배치(3D 콘티) 무대 */}
      <StoryThreeDBlockingStrip
        key={`blocking:${primaryCut?.id ?? "empty"}`}
        activeCut={primaryCut}
        disabled={readOnly || images.busy}
        previousBlocking={previousBlocking}
        actorALabel={characterAssets[0]?.name ?? "주인공 A"}
        actorBLabel={characterAssets[1]?.name ?? "상대역 B"}
        onApplyBlocking={handleApplyThreeDBlocking}
      />

      {/* 컷 스트립 보드 */}
      {document.cuts.length === 0 ? (
        <p className="rounded-xl border border-dashed border-line bg-card px-4 py-8 text-center text-xs text-fg-2">
          아직 나뉜 컷이 없어요. 위에서 장르 샘플을 고르거나 대본을 넣고 ‘대본을 컷으로 나누기’를 눌러 보세요.
        </p>
      ) : (
        <ol
          aria-label="스토리보드 컷 목록"
          data-testid="plotr-cut-strip-list"
          className="grid gap-3 md:grid-cols-2"
        >
          {document.cuts.map((cut, index) => {
            const isSelected = validSelectedIds.includes(cut.id);
            return (
              <li
                key={cut.id}
                style={{ ["--plotr-index" as string]: index }}
                data-testid={`plotr-cut-card-${cut.id}`}
                data-selected={isSelected ? "true" : "false"}
                className="plotr-cut-card plotr-stagger-card flex flex-col gap-2.5 rounded-xl p-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    aria-pressed={isSelected}
                    onClick={(e) => handleToggleCutSelection(cut.id, multiSelectCuts || e.shiftKey)}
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
                      {cut.generatedImage ? (isStoryAiGeneratedImage(cut.generatedImage) ? "생성 이미지" : storyImageOriginLabel(cut.generatedImage)) : "구도 미리보기"}
                    </span>
                  </div>
                </div>

                {cut.productionSceneId ? (
                  <p className="break-words text-xs text-fg-2">장면: {sceneNames.get(cut.productionSceneId) ?? "연결을 다시 확인해야 해요"}</p>
                ) : null}
                {cut.generatedImage ? <StoryCutImagePreview document={document} cut={cut} /> : null}
                <PlotrVisualCutPreviewCard
                  cut={cut}
                  worldSettingNote={document.helper.worldSettingNote}
                  docMood={document.helper.mood}
                  characterProfiles={characterAudit.profiles}
                  hasReverseShotWarning={reverseShotWarningCutIds.has(cut.id)}
                  onChangeFraming={handleChangeCutFraming}
                  onChangeLightingMood={handleChangeCutLightingMood}
                />

                <button type="button" className={`${BTN} border-line bg-panel text-fg`} disabled={images.busy || readOnly} onClick={() => { void images.generateCut(cut.id, { mode: "generate" }); }} data-testid={`story-generate-cut-${cut.id}`}>{cut.generatedImage ? "이미지 새로 생성" : "이 컷 이미지 생성"}</button>
                <p className="text-xs leading-relaxed text-fg [word-break:keep-all]">
                  {cut.actionSummary}
                </p>

                {cut.dialogues.length > 0 ? (
                  <div className="space-y-1.5">
                    {cut.dialogues.map((dlg) => (
                      <label
                        key={dlg.id}
                        className={`block rounded-lg border p-2 text-xs ${
                          cut.bubblesApplied
                            ? "border-accent/45 bg-panel"
                            : "border-dashed border-line bg-panel/60"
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
                              cuts: updateCutDialoguePreservingSource(
                                prev.cuts,
                                cut.id,
                                dlg.id,
                                e.target.value,
                              ),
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
                        cuts: prev.cuts.map((c) =>
                          c.id === cut.id ? { ...c, effectLine: nextEffect } : c,
                        ),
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
                        cuts: prev.cuts.map((c) =>
                          c.id === cut.id ? { ...c, sfxText: nextSfx } : c,
                        ),
                      }));
                    }}
                    className="min-h-11 rounded-lg border border-line bg-panel px-2 text-xs text-fg"
                  >
                    <option value="">효과음 없음</option>
                    {PLOTR_SFX_PRESETS.map((sfx) => (
                      <option key={sfx} value={sfx}>
                        {sfx}
                      </option>
                    ))}
                  </select>

                  <div className="ml-auto flex flex-wrap items-center gap-1">
                    <button
                      type="button"
                      aria-label={`${cut.sceneTitle} 다중 선택 토글`}
                      aria-pressed={isSelected}
                      onClick={() => handleToggleCutSelection(cut.id, true)}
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
                          onClick={() =>
                            onUpdateDocument((prev) => ({
                              ...prev,
                              cuts: movePlotrCut(prev.cuts, cut.id, -1),
                            }))
                          }
                          className={`${BTN} border-line bg-panel text-fg-2 disabled:opacity-40`}
                        >
                          <ArrowUp className="size-3.5" aria-hidden="true" />
                          <span>위로</span>
                        </button>
                        <button
                          type="button"
                          aria-label={`${cut.sceneTitle} 아래로 이동`}
                          disabled={index === document.cuts.length - 1}
                          title={
                            index === document.cuts.length - 1
                              ? "마지막 컷이에요"
                              : "아래로 옮기기"
                          }
                          onClick={() =>
                            onUpdateDocument((prev) => ({
                              ...prev,
                              cuts: movePlotrCut(prev.cuts, cut.id, 1),
                            }))
                          }
                          className={`${BTN} border-line bg-panel text-fg-2 disabled:opacity-40`}
                        >
                          <ArrowDown className="size-3.5" aria-hidden="true" />
                          <span>아래로</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateDocument(
                              (prev) => ({
                                ...prev,
                                cuts: splitPlotrCut(prev.cuts, cut.id),
                              }),
                              `${cut.sceneTitle}을 두 컷으로 나눴어요.`,
                            )
                          }
                          className={`${BTN} border-line bg-panel text-fg-2 hover:text-fg`}
                        >
                          <Scissors className="size-3.5" aria-hidden="true" />
                          <span>나누기</span>
                        </button>
                        <button
                          type="button"
                          disabled={index === document.cuts.length - 1
                            || cut.productionSceneId !== document.cuts[index + 1]?.productionSceneId}
                          title={
                            index === document.cuts.length - 1
                              ? "뒤에 이어진 컷이 없어요"
                              : cut.productionSceneId !== document.cuts[index + 1]?.productionSceneId
                                ? "같은 장면에 연결된 컷끼리만 합칠 수 있어요"
                                : "다음 컷과 합치기"
                          }
                          onClick={() =>
                            onUpdateDocument(
                              (prev) => ({
                                ...prev,
                                cuts: mergePlotrCutWithNext(prev.cuts, cut.id),
                              }),
                              `${cut.sceneTitle}과 다음 컷을 하나로 합쳤어요.`,
                            )
                          }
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
          })}
        </ol>
      )}

      {/* 선택 개수 반응형 하단 액션 바 (0=생성 / 1=수정·화풍변경 / 2+=참조합성) */}
      <fieldset disabled={images.busy || readOnly} className="min-w-0 border-0 p-0">
      <StoryContextPromptBar
        mode={promptMode.mode}
        badgeKo={promptMode.badgeKo}
        labelKo={promptMode.labelKo}
        hintKo={promptMode.hintKo}
        buttonLabelKo={promptMode.buttonLabelKo}
        activeRefCount={activeRefCount}
        artStyleLabelKo={document.artStyle.labelKo}
        promptInput={promptInput}
        canRestyleOnly={promptMode.mode === "edit" && Boolean(primaryCut?.generatedImage)}
        onPromptInputChange={setPromptInput}
        onSubmit={handleContextPromptSubmit}
        onRestyleOnly={handleStyleOnlyRestyle}
      />

      </fieldset>
      <StoryStyleReferencePanel document={document} readCurrent={readCurrent} onChange={(next, guard) => onUpdateDocument((current) => ({ ...current, artStyle: next.artStyle, updatedAtIso: next.updatedAtIso }), undefined, guard)} disabled={images.busy || readOnly} />
      <StoryColorControls document={document} disabled={images.busy || readOnly} />
      <StoryProductionControls
        document={document}
        readCurrent={readCurrent ?? (() => document)}
        readOnly={readOnly}
        onUpdateDocument={onUpdateDocument}
        selectedCutIds={validSelectedIds}
        primaryCutId={primaryCut?.id ?? null}
        generationBusy={images.busy}
        onGenerateCut={images.generateCut}
        onCancelGeneration={images.cancel}
      />
      <PlotrTensionAndStylePanel
        document={document}
        expertMode={expertMode}
        onUpdateDocument={onUpdateDocument}
      />
    </div>
  );
}

export default PlotrCutStripAndAssetsPane;
