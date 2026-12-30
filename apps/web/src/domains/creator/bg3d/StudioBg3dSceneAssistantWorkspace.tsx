"use no memo";
// 호스트 객체의 참조를 유지한 채 값이 바뀌면 도우미와 공용 뷰포트를 함께 갱신한다.

import { useMediaQuery } from "@/shared/hooks/use-media-query";
import type { StudioStagePreviewSurface } from "./StudioStageScenePreview";
import { useStagePreviewClosed } from "./use-stage-preview-closed";
import { ArrowLeft, ArrowRight, CircleUserRound, ImagePlus, Loader2, LockKeyhole, LockKeyholeOpen, Redo2, Undo2, Upload, UserPlus } from "lucide-react";
import { lazy, Suspense, useContext, useEffect, useLayoutEffect, useReducer, useRef, useState, type ReactNode } from "react";
import { StudioGeneratedModelContext } from "../ai/studio-generated-3d-product-bridge";

import { StudioScene3dBg3dCutPanel } from "../scene-3d/core-runtime/StudioScene3dBg3dCutPanel";
import { StudioBg3dAssistantFinishStep } from "./StudioBg3dAssistantFinishStep";
import { useStudioStageOutputDestination } from "./StudioStageOutputDestination";
import { StudioStageShotFile } from "./StudioStageShotFile";
import { readAssistantHostSnapshot, type StudioBg3dDetailTab, type StudioBg3dSceneAssistantHost } from "./studio-bg3d-assistant-host";
import { startsWithLinkedCast } from "./studio-stage-linked-cast";
import { StudioStageSourceRefresh } from "./StudioStageCharacterEdit";
import { StageReturnToView } from "./StudioStageActorDetailView";
import { useStageActorDetailView, type StageActorDetailMemory } from "./useStageActorDetailView";
import { useStageAssistantSheet } from "./useStageAssistantSheet";
import { StudioStageAssistantPanel } from "./StudioStageAssistantPanel";
import { StudioStageSavedFraming } from "./StudioStageSavedFraming";
import { useStageFramingSelection } from "./useStageFramingNavigation";
import { useStageDialoguePair } from "./useStageDialoguePair";
import { StudioBg3dAssistantCrop } from "./StudioBg3dAssistantCrop";
import { StudioStageDialogueShots, type StageActorFraming } from "./StudioStageDialogueShots";
import { webtoonStageModel, type WebtoonStageCast } from "./studio-stage-webtoon-scenes";
import { chooseStageAssetProfile } from "./studio-stage-asset-profile";
import { StudioStageGuidePicker } from "./StudioStageGuidePicker";
import { findStageAlley } from "./studio-stage-location-light";
import { StudioStageBackdropPicker } from "./StudioStageBackdropPicker";
import { StudioBg3dAssistantFrameStep } from "./StudioBg3dAssistantFrameStep";
import { StudioBg3dAssistantHostReadinessBanner } from "./StudioBg3dAssistantReadinessBanner";
import { StudioBg3dAssistantScenePicker } from "./StudioBg3dAssistantScenePicker";
import { StudioStageCharacterCapture } from "./StudioStageCharacterCapture";
import { Bg3dCharacterEditorLink, Bg3dCharacterHandoffNotice } from "./Bg3dCharacterHandoffNotice";
import { StudioSafeRouterLink } from "../scene-3d/viewport-ui/StudioSafeRouterLink";
import { getStudioBg3dEnvironmentAsset } from "./studio-bg3d-environment-catalog";
import { useStudioBg3dLocationChange } from "./useStudioBg3dLocationChange";
import { classifyAssistantAsset, describeStudioBg3dEnvironmentUse, orderStudioBg3dEnvironmentCards } from "./studio-bg3d-environment-display";
import { studioBg3dAssistantLocationId, type StudioBg3dSceneChoice } from "./studio-bg3d-assistant-location";
import { fetchHeroGlbAsVerifiedFile } from "./studio-bg3d-webtoon-asset-normalizer";
import { STUDIO_STAGE_QUICK_PROP_CATALOG, type StudioStageActorCatalogEntry } from "./studio-stage-actor-catalog";
import { SceneAssistantArrangeStep } from "./StudioBg3dSceneAssistantArrangeStep";
import {
  STUDIO_BG3D_ASSISTANT_STEPS, STUDIO_BG3D_ASSISTANT_TRANSFORM_LABELS, nextStudioBg3dAssistantStep, previousStudioBg3dAssistantStep,
  resolveStudioBg3dAssistantInsertLineOverride, studioBg3dAssistantLineSettings, studioBg3dAssistantOutputSettings,
  studioBg3dMatchedOutputStyle, studioBg3dAssistantStepIndex, studioBg3dAssistantStepAction as stepActionLabel,
  type StudioBg3dAssistantGoal, type StudioBg3dAssistantOutputStyle, type StudioBg3dAssistantStep,
} from "./studio-bg3d-scene-assistant";
import { StudioBg3dEditorViewport } from "./StudioBg3dEditorViewport";
import { Bg3dLayoutFlag } from "./StudioBg3dLayoutFlags";
import { StudioBg3dSelectionCamera } from "./StudioBg3dEnvironmentCameraButton";
import type { StudioBg3dEditorHostBag } from "./studio-bg3d-editor-host-bag";
import { StudioStageCastShelf, StudioStagePageCast } from "./StudioStageCastShelf";
import { StudioWebtoonStageLibrary } from "./StudioWebtoonStageLibrary";
import { StudioStageAssistantLibrary } from "./StudioStageAssistantLibrary";
import type { StageGenreChoice } from "./studio-stage-genre";
import { StudioStageRoomDisclosure, StudioStageRoomNotice } from "./StudioStageRoomDisclosure";
import { useStageStatus } from "./use-stage-status";
import type { StageRoomTarget } from "./StudioStageRoomLayout";
import { StudioStagePrivateAssets } from "./StudioStagePrivateAssets";
import type { AddStudioStageModels } from "./StudioStageCatalogPlacement";
import { stageRecastFailure } from "./studio-stage-recast-target";
import { importStageActors, spawnDialogueDuoOnHost, spawnStageActorOnHost, stagePlacementHint, usesStageActorOpeningView } from "./studio-stage-actor-spawner";
import { AssetCard, AssistantStepper, GoalPicker, GoalToggle, SceneAssistantTouchGuide, SheetHandle, type StudioBg3dAssistantAssetItem as AssistantAsset } from "./StudioBg3dSceneAssistantChrome";
import { frozenStatus5Text } from "../status-i18n/studio-viewport-chrome-status-i18n";

import "./studio-bg3d-scene-assistant.css";
import "../scene-3d/viewport-ui/studio-3d-illustrated-chrome.css";
import { useStageCameraChoice, useStudioStageFraming } from "./useStudioStageFraming";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

export type { StudioBg3dDetailTab, StudioBg3dSceneAssistantHost } from "./studio-bg3d-assistant-host";

const LazyStudio3dWebtoonProPanel = lazy(() => import("../scene-3d/dcc-rig-interop/Studio3dWebtoonPanel"));

interface StudioBg3dSceneAssistantWorkspaceProps {
  readonly pendingPose?: boolean;
  readonly roomPlacement?: StageRoomTarget;
  readonly detailMemory?: StageActorDetailMemory;
  readonly h: StudioBg3dSceneAssistantHost;
  readonly onOpenProfessional: (tab: StudioBg3dDetailTab) => void;
  readonly viewport?: ReactNode;
  readonly onHostChange?: () => void;
}

function ChooseStep({
  h, preview, onAddModels, cast, onCastChange, genre, onGenreChange, goal, showGoals, roomPicker,
  selectedSceneId, assets, busy, replacesScene, canSpawnStageCatalog,
  onGoalChange, onSceneSelect, onAssetAdd, onArrange, onBrowsePlaces,
  onStageCatalogSpawn, onSpawnDialogueDuo, onOpenProfessional,
}: {
  readonly h: StudioBg3dSceneAssistantHost;
  readonly onAddModels: AddStudioStageModels;
  readonly preview: StudioStagePreviewSurface | null;
  readonly genre: StageGenreChoice | null;
  readonly onGenreChange: (next: StageGenreChoice | null) => void;
  readonly cast: WebtoonStageCast | null;
  readonly onCastChange: (next: WebtoonStageCast | null) => void;
  readonly goal: StudioBg3dAssistantGoal;
  readonly showGoals: boolean;
  readonly roomPicker: ReactNode;
  readonly selectedSceneId: string | null;
  readonly assets: readonly AssistantAsset[];
  readonly busy: boolean;
  readonly replacesScene: boolean;
  readonly canSpawnStageCatalog: boolean;
  readonly onGoalChange: (goal: StudioBg3dAssistantGoal) => void;
  readonly onSceneSelect: (preset: StudioBg3dSceneChoice) => void;
  readonly onArrange: (first: boolean) => void;
  readonly onBrowsePlaces: () => void;
  readonly onAssetAdd: (asset: AssistantAsset) => void;
  readonly onStageCatalogSpawn: (entry: StudioStageActorCatalogEntry) => void;
  readonly onSpawnDialogueDuo: () => void;
  readonly onOpenProfessional: () => void;
}) {
  const bt = useBilingual("StudioBg3dSceneAssistantIllustration");
  const [query, setQuery] = useState("");
  const [visibleCount, setVisibleCount] = useState(8);
  const places = useRef<HTMLElement>(null);
  const change = useStudioBg3dLocationChange(h.locationChange, busy, onArrange, h.initialLocation);
  const available = change.fitting && goal === "background" ? assets.filter(asset => change.fits(asset.id)) : assets;
  const terms = query.trim().normalize("NFKC").toLowerCase().split(/\s+/u).filter(Boolean);
  const matches = goal === "background" && terms.length ? available.filter(asset => {
    const entry = getStudioBg3dEnvironmentAsset(asset.id);
    const text = [
      asset.name, entry?.description, describeStudioBg3dEnvironmentUse(asset, bt),
      entry?.detailCamera?.subject.ko, entry?.detailCamera?.subject.en, ...(entry?.tags ?? []),
    ]
      .join(" ").normalize("NFKC").toLowerCase();
    return terms.every(term => text.includes(term));
  }) : available;
  return (
    <div className="scene-assistant__step-body" data-step="choose">
      {showGoals && <GoalPicker goal={goal} onChange={next => { if (next !== goal) change.cancel(); onGoalChange(next); }} />}
      {roomPicker}
      <StudioStageAssistantLibrary key={goal} h={h} goal={goal} genre={genre} onGenreChange={onGenreChange} busy={busy || change.pending}
        preview={preview} onBrowse={() => { change.cancel(); onBrowsePlaces(); }} onAdd={onAddModels} onFilePlaced={() => onArrange(true)}>
        {goal === "background" && assets.length > 0 && (h.initialLocation || h.locationChange?.keepLinkedActor) ? (
          <div className="scene-assistant__section-title compact" data-has-action="true">
            <h4>{bt("장소", "Location")}</h4><Bg3dLayoutFlag flag="locationBrowser" />
            <button type="button" data-stage-location-browser="" className="flex min-h-11 items-center gap-1 rounded-lg border border-line bg-card px-3 text-xs font-bold text-fg hover:bg-raised"
              onClick={() => {
                onBrowsePlaces();
                places.current?.focus({ preventScroll: true });
                places.current?.scrollIntoView?.({ block: "start" });
              }}>
              {bt("장소 찾기", "Find a location")}<ArrowRight size={14} aria-hidden />
            </button>
          </div>
        ) : null}
        {goal === "character" && <StudioStagePageCast h={h} busy={busy || change.pending} onArrange={() => onArrange(true)} />}
        <StudioWebtoonStageLibrary preview={preview} h={h} busy={busy || change.pending} goal={goal} genre={genre}
          onAdd={onAddModels} cast={cast} onCastChange={onCastChange} />

        {goal === "background" && <StudioBg3dAssistantScenePicker selectedTemplateId={selectedSceneId}
          busy={busy || change.pending} hasScene={replacesScene} onSelect={onSceneSelect} />}
        {goal === "background" && assets.length > 0 ? (
          <section ref={places} tabIndex={-1} aria-labelledby="scene-assistant-env-assets-title">
            <div className="scene-assistant__section-title">
              <h4 id="scene-assistant-env-assets-title">준비된 3D 환경 모델</h4>
            </div>
            {change.controls}
            <input type="search" aria-label={bt("배경 모델 검색", "Search environment models")}
              placeholder={bt("장소나 소품 검색", "Search by location or prop")} value={query}
              className="mb-2 min-h-11 w-full rounded-lg border border-line bg-card px-3 text-sm text-fg"
              onChange={event => { setQuery(event.target.value); setVisibleCount(8); }} />
            <div className="scene-assistant__asset-grid" data-testid="scene-assistant-env-asset-grid">
              {orderStudioBg3dEnvironmentCards(matches).slice(0, visibleCount).map((asset) => (
                <AssetCard key={asset.id} asset={asset} replacing={change.active} fitting={change.fitting}
                  disabled={busy || change.disabled(asset.id)}
                  onAdd={change.active || change.fitting ? item => { void change.select(item.id, item.name); } : onAssetAdd} />
              ))}
            </div>
            {matches.length === 0 && <p role="status">{change.fitting
              ? bt("맞는 장소가 없어요. 다른 검색어나 ‘직접 놓기’를 이용해 주세요.", "No matches. Try another term or Place manually.")
              : bt("검색한 배경이 없어요.", "No matching environments.")}</p>}
            {matches.length > visibleCount && <button type="button"
              className="mt-2 min-h-11 w-full rounded-lg border border-line bg-card px-3 text-sm text-fg"
              onClick={() => setVisibleCount(count => count + 8)}>
              {bt(`배경 더 보기 (${visibleCount}/${matches.length})`, `More environments (${visibleCount}/${matches.length})`)}
            </button>}
          </section>
        ) : null}
        {goal !== "background" ? (
          <section aria-labelledby="scene-assistant-assets-title">
            <div className="scene-assistant__section-title">
              <h4 id="scene-assistant-assets-title">
                {goal === "character" ? bt("인물·포즈 소재", "Characters and poses") : bt("바로 놓는 소품", "Quick props")}
              </h4>
              <span>{goal === "character" ? bt("같은 장면에 추가", "Add to scene") : bt("선택 후 화면에서 위치만 정하세요", "Select and place in the scene")}</span>
            </div>
            {canSpawnStageCatalog ? (
              <div className="mb-2.5 space-y-2" data-testid="scene-assistant-unified-stage-cast">
                {goal === "character" ? (
                  <StudioStageCastShelf busy={busy} partner={webtoonStageModel(cast?.[0] ?? "seoyun", chooseStageAssetProfile(h))}
                    onDialogue={onSpawnDialogueDuo} onActor={onStageCatalogSpawn} onAdd={onAddModels} />
                ) : (
                  <div className="grid grid-cols-2 gap-1.5">
                    {STUDIO_STAGE_QUICK_PROP_CATALOG.filter(item => !item.besideCast).map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        disabled={busy}
                        onClick={() => onStageCatalogSpawn(item)}
                        className="flex min-h-12 flex-col items-start justify-center rounded-lg border border-line bg-card px-2.5 py-1.5 text-left transition-colors hover:border-accent/55 hover:bg-raised disabled:opacity-45 [word-break:keep-all]"
                      >
                        <span className="text-xs font-semibold text-accent">{item.badgeKo}</span>
                        <span className="text-xs font-bold text-fg">{item.labelKo}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ) : null}
            {goal === "character" ? (
              <div className="scene-assistant__tool-links" role="group" aria-label={bt("인물 제작 도구", "Character tools")}>
                <Bg3dCharacterEditorLink surface="poser">
                  <CircleUserRound size={18} aria-hidden />
                  <span><strong>{bt("포즈 편집기", "Pose editor")}</strong>
                    <small>{bt("원고 인물의 표정, 포즈, 의상 조정", "Adjust the expression, pose and outfit of a page character")}</small></span>
                  <ArrowRight size={15} aria-hidden />
                </Bg3dCharacterEditorLink>
                <Bg3dCharacterEditorLink>
                  <UserPlus size={18} aria-hidden />
                  <span><strong>{bt("새 캐릭터 만들기", "Create a character")}</strong>
                    <small>{bt("외형을 만들고 프로젝트 소재로 재사용", "Design a character to reuse in this project")}</small></span>
                  <ArrowRight size={15} aria-hidden />
                </Bg3dCharacterEditorLink>
              </div>
            ) : null}
            <StudioStagePrivateAssets key={goal} h={h} onTemplatePreview={() => onLocationChanged(true)} assets={assets} goal={goal} busy={busy}
              onAdd={onAssetAdd} onOpenProfessional={onOpenProfessional} />
          </section>
        ) : null}
      </StudioStageAssistantLibrary>

      <section className="scene-assistant__handoff" aria-label="이미지에서 3D 만들기">
        <div><Upload size={18} aria-hidden /><span><strong>이미지에서 3D 만들기</strong><small>캐릭터, 소품, 배경 이미지를 입체 장면으로 변환</small></span></div>
        <StudioSafeRouterLink to="/studio/lift3d">이미지 선택</StudioSafeRouterLink>
      </section>
    </div>
  );
}
export function StudioBg3dSceneAssistantWorkspace({
  h, onOpenProfessional, viewport, onHostChange, detailMemory, roomPlacement, pendingPose = false,
}: StudioBg3dSceneAssistantWorkspaceProps) {
  const bt = useBilingual("StudioBg3dSceneAssistantWorkspace");
  const editor = h as unknown as StudioBg3dEditorHostBag;
  const dialoguePair = useStageDialoguePair(h);
  const framingSelection = useStageFramingSelection(h);
  const [preparingModel, setPreparingModel] = useState<string | null>(null);
  const [placingRoom, setPlacingRoom] = useState(false);
  const { message: roomMessage, setMessage: setRoomMessage, announceRoom } = useStageStatus(roomPlacement);
  const [, refreshMutableHost] = useReducer((revision: number) => revision + 1, 0);
  const incomingModel = Boolean(useContext(StudioGeneratedModelContext)?.incoming) || pendingPose;
  const startWithCast = startsWithLinkedCast(h);
  // 원고에서 넘어온 인물은 복원 직후 촬영 대상에 등록된다. 그 사이에 빈 장면용 전체 목록을 펼치지 않는다.
  const waitingForCast = h.operation === "insert" && Boolean(h.liveSharedSceneSession?.enteringElementId);
  const objectCount = (h.primitives?.length ?? 0) + (h.customModels?.length ?? 0) + (h.sharedCharacterCaptureElementIds?.length ?? 0);
  const hasScene = Boolean(objectCount || (h.operation === "update" && editor.mayApplyEmptySharedStageMutation));
  const replacesScene = hasScene && !startWithCast;
  const [step, setStep] = useState<StudioBg3dAssistantStep>(replacesScene ? "arrange" : "choose");
  const setAssistantStep = h.setAssistantStep;
  useLayoutEffect(() => {
    setAssistantStep?.(step);
    return () => setAssistantStep?.(null);
  }, [setAssistantStep, step]);
  const [previewTarget, setPreviewTarget] = useState<HTMLDivElement | null>(null);
  const { previewClosed, setPreviewClosed, togglePreview } = useStagePreviewClosed();
  const narrow = useMediaQuery("(max-width: 1023px)");
  const [genre, setGenre] = useState<StageGenreChoice | null>(null);
  const [cast, setCast] = useState<WebtoonStageCast | null>(null);
  const [goal, setGoal] = useState<StudioBg3dAssistantGoal>("background");
  const [goalsOpen, setGoalsOpen] = useState(false);
  const goalToggle = useRef<HTMLButtonElement>(null);
  const [startSlot, setStartSlot] = useState<HTMLDivElement | null>(null);
  // 첫 화면에는 장면 그림과 시작 단추 하나만 남긴다.
  const picking = step === "choose" && !hasScene;
  const { sheetState, setSheetState, panelScrollRef, sheetHandleRef, aspectSelectRef, viewCrop, viewSelection, openPanel }
    = useStageAssistantSheet(h, step, narrow);
  const { readFraming, setCameraChoice, preset: cameraPreset } = useStageCameraChoice(h, framingSelection.scope);
  const currentFraming = readFraming();
  const [proLabOpen, setProLabOpen] = useState(false);
  const [placementError, setPlacementError] = useState<string | null>(null);
  const placementRequest = useRef<{ reveal: boolean; cancel?: () => void } | null>(null);
  const foldedInsert = useRef<{ previous: typeof h.error; reveal: boolean } | null>(null);
  const panelAlert = useRef<HTMLDivElement>(null);
  const hydratedRef = useRef(false);

  useEffect(() => {
    if (!h.open) return undefined;
    let previous = readAssistantHostSnapshot(h);
    let pose = h.selectedCustomModel?.pose, joints = h.selectedModelJoints;
    let morph = h.selectedCustomModel?.morph, targets = h.selectedModelMorphTargets;
    const interval = window.setInterval(() => {
      const next = readAssistantHostSnapshot(h);
      // 연속 실행 취소 때도 선택 연기를 갱신하되 전체 관절 배열을 주기마다 직렬화하지 않는다.
      if (next === previous && currentFraming === readFraming() && pose === h.selectedCustomModel?.pose && joints === h.selectedModelJoints
        && morph === h.selectedCustomModel?.morph && targets === h.selectedModelMorphTargets) return;
      previous = next;
      pose = h.selectedCustomModel?.pose;
      joints = h.selectedModelJoints;
      morph = h.selectedCustomModel?.morph; targets = h.selectedModelMorphTargets;
      (onHostChange ?? refreshMutableHost)();
    }, 180);
    return () => window.clearInterval(interval);
  }, [h, onHostChange, currentFraming, readFraming]);

  const modalOpen = h.open;
  const readinessPhase = h.readinessState?.phase ?? (h.isRestoringScene ? "initializing" : "ready");
  const restoringScene = Boolean(h.isRestoringScene) && readinessPhase !== "error";
  const selectedCount = h.selectedIds?.size ?? 0;
  const placementActive = h.placementSession?.phase === "preview" || Boolean(h.placementActive);
  const activeTaskBusy = Boolean(
    h.isCapturing || h.renderingThumbnail || restoringScene || readinessPhase === "initializing" || h.isUploadingModel
    || h.isBatchRenderingShots || h.applyingTemplateId || h.deletingModelId,
  );
  const busy = incomingModel || activeTaskBusy || readinessPhase === "error" || preparingModel !== null || placingRoom;
  const canPreview = step === "choose" && goal === "background" && !hasScene && !placementActive && !busy && !h.error
    && !waitingForCast && !h.sharedCharacters?.length && !h.canRedo && Boolean(h.importMarketplaceModelFiles)
    && !h.immersiveSceneActive && readinessPhase === "ready";
  const compact: StudioStagePreviewSurface["compact"] = narrow && sheetState !== "peek"
    ? { sheet: sheetState, start: startSlot, onExpand: () => { setPreviewClosed(false); setSheetState("peek"); } }
    : null;
  const preview = canPreview && previewTarget && (!previewClosed || compact)
    ? { target: previewTarget, compact, onClose: () => togglePreview(true) } : null;
  const preparingText = preparingModel ? bt(`${preparingModel} 배치 준비 중…`, `Preparing ${preparingModel} for placement…`) : null;
  const foldedNotice = narrow && sheetState === "peek" && (step === "choose" || step === "arrange") && !preview && !placementActive
    ? preparingText || h.error || placementError : null;
  const previewError = narrow && picking ? placementError : null;
  const panelError = h.error || previewError || h.sharedStageUpdateBlockedReason || h.sixPassLtInsertUnavailableReason;
  const { scope } = framingSelection;
  useLayoutEffect(() => {
    setPlacementError(null);
    if (!modalOpen || step !== "arrange") setRoomMessage(null);
    return () => {
      const request = placementRequest.current;
      placementRequest.current = null;
      foldedInsert.current = null;
      if (request) { request.cancel?.(); setPreparingModel(null); }
    };
  }, [modalOpen, step, goal, scope, setRoomMessage]);
  // 접은 채 적용한 요청만 처리한다. 시트가 비율 선택란을 복원한 뒤 오류에 초점을 둔다.
  useLayoutEffect(() => {
    const request = foldedInsert.current;
    if (!request) return;
    if (narrow && sheetState === "peek") {
      if (h.isCapturing) { request.previous = null; return; }
      if (h.error && h.error !== request.previous) { request.reveal = true; openPanel(); return; }
    } else if (narrow && request.reveal && h.error) panelAlert.current?.focus();
    foldedInsert.current = null;
  });
  // 큰 미리보기의 시작 단추는 준비 중 사라진다. 직접 패널을 열거나 다른 도구로 이동했다면 초점을 지킨다.
  useLayoutEffect(() => {
    const request = placementRequest.current;
    if (!request?.reveal || (narrow && sheetState === "peek")) return;
    request.reveal = false;
    if (narrow && placementError && document.activeElement === document.body) panelAlert.current?.focus();
  }, [narrow, sheetState, placementError]);
  const historyLocked = busy || placementActive || h.physicsInteractionLocked;
  const cameraControls = { h, readFraming, busy: Boolean(historyLocked || h.immersiveSceneActive), onApplied: (framing?: StageActorFraming) => {
    setCameraChoice(framing ?? "");
    (onHostChange ?? refreshMutableHost)();
  } };
  const insertDisabled = !hasScene || busy || placementActive || Boolean(h.insertBlocked || h.immersiveSceneActive
    || h.sharedStageUpdateBlockedReason || h.sixPassLtInsertUnavailableReason);
  const framing = useStudioStageFraming(h, cameraControls.busy, setCameraChoice);
  const revealStage = () => { if (narrow && sheetState === "full") setSheetState("half"); };
  const actorDetail = useStageActorDetailView(h, cameraControls.busy, () => { revealStage(); cameraControls.onApplied(); }, detailMemory);

  useEffect(() => {
    if (!modalOpen) {
      hydratedRef.current = false;
      setCast(null);
      setCameraChoice("threeQuarter");
      setPreviewClosed(false);
      setStep("choose");
      setSheetState("half");
      return;
    }
    if (restoringScene || readinessPhase !== "ready" || hydratedRef.current || incomingModel) return;
    hydratedRef.current = true;
    if (startWithCast || (waitingForCast && !hasScene)) setStep("choose");
    else if (hasScene) setStep("arrange");
    else if (window.matchMedia?.("(max-width: 1023px)")?.matches) setSheetState("full");
  }, [hasScene, incomingModel, startWithCast, waitingForCast, modalOpen,
    readinessPhase, restoringScene, setCameraChoice, setPreviewClosed, setSheetState]);
  const assistantAssets = ((h.modelLibrary ?? []) as readonly AssistantAsset[])
    .filter((entry) => classifyAssistantAsset(entry, h.genericModelClassifications) === goal);

  const changeStep = (next: StudioBg3dAssistantStep | null) => {
    if (!next || (next === "finish" && placementActive)) return;
    const target = hasScene ? next : "choose";
    setStep(target);
    setSheetState(target === "choose" ? "full" : "half");
  };

  const replaceWithScene = (preset: StudioBg3dSceneChoice) => {
    if (busy) return;
    if (replacesScene) {
      let accepted: boolean;
      try {
        accepted = window.confirm(bt(
          `현재 배경을 “${preset.title}” 장면으로 바꿀까요? 배치한 인물과 소품은 유지돼요.`,
          `Switch to “${preset.title}”? Placed characters and props will stay in the scene.`,
        ));
      } catch {
        accepted = true;
      }
      if (!accepted) return;
    }
    const created = h.addSceneTemplate(preset.templateId);
    if (!created) return;
    actorDetail.clear();
    if (!replacesScene) framing.frameScene(preset.cameraPreset);
    setStep("arrange");
    setSheetState("half");
  };

  const addAsset = async (asset: AssistantAsset) => {
    if (busy || !asset.canUse) return;
    placementRequest.current = null;
    setPlacementError(null);
    setPreparingModel(asset.name);
    try {
      if (await h.addCustomModelToScene(asset.id)) {
        setStep("arrange");
        setSheetState("peek");
      }
    } finally {
      setPreparingModel(null);
    }
  };

  const selectOutputStyle = (style: StudioBg3dAssistantOutputStyle) => {
    if (h.physicsInteractionLocked) return;
    const settings = studioBg3dAssistantOutputSettings(style);
    h.setLineArtPreview(settings.lineArtPreview);
    h.updateLtStyle({ tone: settings.tone, line: studioBg3dAssistantLineSettings(style) });
    (onHostChange ?? refreshMutableHost)();
  };
  const toggleTransparentInsert = (transparent: boolean) => { h.updateBackgroundTransparency?.(transparent); (onHostChange ?? refreshMutableHost)(); };
  const selectAspectRatio = (aspectRatio: number | null) => { h.updateLtExportAspectRatio?.(aspectRatio); (onHostChange ?? refreshMutableHost)(); };
  const destination = useStudioStageOutputDestination(editor, step === "finish", busy || placementActive, selectAspectRatio);
  const aspectControls = <StudioBg3dAssistantCrop {...cameraControls} selectRef={aspectSelectRef} destinationCut={destination.bounds}
    selection={dialoguePair.selection}
    compact={step === "frame"} disabled={insertDisabled || destination.stale} onChange={destination.setAspect} />;
  const advance = () => {
    if (step === "finish") {
      if (insertDisabled || destination.blocked) return;
      if (narrow && sheetState === "peek") foldedInsert.current = { previous: h.error, reveal: false };
      if (destination.add) return destination.add();
      // 새 컷의 기본 외곽선만 정리한다. 다시 연 컷은 이미 고른 재질선·깊이선 설정을 그대로 사용한다.
      const lineOverride = resolveStudioBg3dAssistantInsertLineOverride(h);
      if (h.insertWithOutputLine && lineOverride) void h.insertWithOutputLine(lineOverride);
      else void h.handleInsert();
      return;
    }
    changeStep(nextStudioBg3dAssistantStep(step));
  };

  const returnToChoose = (nextGoal: StudioBg3dAssistantGoal) => {
    setGoal(nextGoal);
    setStep("choose");
    setSheetState("full");
  };
  const openDetail = (tab: StudioBg3dDetailTab) => {
    if (h.handlePanelTabChange) h.handlePanelTabChange(tab);
    else {
      h.setActivePanelTab(tab);
      if (tab === "models") h.setModelsPanelActivated(true);
    }
    if (tab === "view") h.setViewEditorSection("camera");
    if (tab === "lt") h.setLtEditorSection("line");
    onOpenProfessional(tab);
  };
  let stepContent: ReactNode;
  const canSpawnStageCatalog = typeof h.importMarketplaceModelFiles === "function" || typeof h.addComposite === "function";
  const spawnCast = async (label: string, insert: () => Promise<boolean>, autoFrame = true, errorMessage?: string) => {
    if (busy) return;
    const request: NonNullable<typeof placementRequest.current> = { reveal: Boolean(preview && narrow && sheetState === "peek") };
    placementRequest.current = request;
    const fail = (message: string) => {
      if (placementRequest.current !== request) return;
      setPlacementError(message);
      if (request.reveal) setSheetState("full");
    };
    setPlacementError(null);
    setPreparingModel(label);
    try {
      const task = h.trackStageImport?.(insert);
      if (task) request.cancel = task.cancel;
      const placed = await (task?.pending ?? insert());
      if (placementRequest.current !== request) return;
      if (!placed) return fail(errorMessage ?? bt(
        "배치하지 못했어요. 연결 상태와 저장 공간을 확인하고 다시 시도해 주세요.",
        "Couldn’t add the model. Check your connection and storage, then try again."));
      setStep("arrange");
      setSheetState("half");
      if (autoFrame && !hasScene && !h.sharedCharacters?.length) framing.frameScene();
    } catch {
      fail(bt("모델을 불러오지 못했어요. 연결 상태를 확인하고 다시 시도해 주세요.", "Couldn’t load the model. Check your connection and try again."));
    } finally {
      delete request.cancel;
      if (placementRequest.current === request) setPreparingModel(null);
    }
  };
  const addPair = () => {
    void spawnCast(bt("2인 대화 투샷", "Dialogue pair"), () => {
      if (!cast) return spawnDialogueDuoOnHost(h);
      const profile = chooseStageAssetProfile(h);
      return importStageActors(h, cast.map(actor => ({ entry: webtoonStageModel(actor, profile) })));
    });
  };

  if (step === "choose") {
    stepContent = (
      <ChooseStep h={h} preview={preview} genre={genre} onGenreChange={setGenre} cast={cast} onCastChange={setCast}
        roomPicker={modalOpen && goal === "props" && roomPlacement && !placementActive ? (
          <StudioStageRoomDisclosure key={JSON.stringify([scope, roomPlacement.sessionKey])} roomPlacement={roomPlacement} busy={busy && !placingRoom}
            onOpen={() => setSheetState("full")} onPendingChange={setPlacingRoom}
            onStatusMessage={message => { announceRoom(message); setStep("arrange"); setSheetState("half"); }} />
        ) : null}
        onAddModels={(label, models, isCurrent) => spawnCast(label, () => isCurrent
          ? importStageActors(h, models, undefined, isCurrent) : importStageActors(h, models),
          !models[0]?.initialCamera && !(models.length === 1 && usesStageActorOpeningView(models[0].entry)),
          stagePlacementHint(models[0], bt))}
        goal={goal} showGoals={!picking || goalsOpen}
        selectedSceneId={studioBg3dAssistantLocationId(h.primitives ?? [])}
        assets={assistantAssets} busy={busy} replacesScene={replacesScene} canSpawnStageCatalog={canSpawnStageCatalog}
        onGoalChange={next => { setGoal(next); setGoalsOpen(false); goalToggle.current?.focus({ preventScroll: true }); }}
        onSceneSelect={replaceWithScene}
        onBrowsePlaces={() => setSheetState("full")} onAssetAdd={addAsset}
        onArrange={first => { setStep("arrange"); setSheetState(first ? "half" : "peek"); }}
        onStageCatalogSpawn={(entry) => {
          void spawnCast(bt(entry.labelKo, entry.labelEn), () => spawnStageActorOnHost(h, entry), !usesStageActorOpeningView(entry));
        }}
        onSpawnDialogueDuo={addPair} onOpenProfessional={() => openDetail("models")}
      />
    );
  } else if (step === "arrange") {
    stepContent = (
      <SceneAssistantArrangeStep
        h={h} dialoguePair={dialoguePair} detail={actorDetail} onFocusSelection={viewSelection}
        onFrameAll={() => { revealStage(); framing.chooseAngle(); }}
        onExpressionChange={onHostChange ?? refreshMutableHost}
        floor={previewTarget && !editor.effectiveIsQuadView && editor.mainViewTrackRef ? {
          target: previewTarget, track: editor.mainViewTrackRef,
          onOpen: revealStage,
        } : undefined}
        selectedCount={selectedCount} objectCount={objectCount} placementActive={placementActive} busy={busy}
        onRecast={items => void spawnCast(bt("새 배역", "New character"), () => importStageActors(h, items), false, stageRecastFailure(items[0], bt))}
        onAddFurniture={(label, models, isCurrent) => void spawnCast(label, () => importStageActors(h, models, undefined, isCurrent), false)}
        onReturnToChoose={returnToChoose}
      />
    );
  } else if (step === "frame") {
    stepContent = (
      <StudioBg3dAssistantFrameStep
        lightingHost={h}
        dialogueControls={<>
          <StudioStageDialogueShots {...cameraControls} dialoguePair={dialoguePair} />
          <StudioStageSavedFraming {...cameraControls} dialoguePair={dialoguePair} selection={framingSelection} />
        </>}
        guideControls={h.setCompositionGuideMode && (
          <StudioStageGuidePicker active={h.compositionGuideMode ?? "none"} busy={busy}
            key={scope}
            onChange={mode => {
              h.setCompositionGuideMode?.(mode);
              (onHostChange ?? refreshMutableHost)();
            }} />
        )}
        backdropControls={h.sceneBaseDocument?.background && h.sceneBaseDocument.lighting && h.updateBackgroundSettings ? (
          <StudioStageBackdropPicker scene={h.sceneBaseDocument} busy={busy}
            showAlley={Boolean(!h.sceneBaseDocument.output?.objectScope && findStageAlley(h, h.sceneBaseDocument.background))}
            lineArt={Boolean(h.lineArtPreview)} transparent={Boolean(h.transparentInsert)}
            onApply={(patch) => {
              h.updateBackgroundSettings?.(patch);
              h.finishLtDocumentGesture?.();
              (onHostChange ?? refreshMutableHost)();
            }} />
        ) : null}
        aspectControls={aspectControls}
        activeCameraPreset={cameraPreset}
        activeAtmosphereId={h.activeWebtoonAtmosphereId ?? null}
        lineArtPreview={Boolean(h.lineArtPreview)}
        busy={busy}
        onCameraPreset={framing.chooseAngle}
        onZoomCameraBy={h.zoomCameraBy}
        onToggleLineArtPreview={() => h.setLineArtPreview((current: boolean) => !current)}
        onApplyAtmosphere={h.applyWebtoonAtmospherePreset
          ? (preset) => {
            h.applyWebtoonAtmospherePreset?.(preset);
            (onHostChange ?? refreshMutableHost)();
          }
          : undefined}
      />
    );
  } else {
    stepContent = (
      <StudioBg3dAssistantFinishStep key={scope} preview={h.outputPreview}
        outputStyle={studioBg3dMatchedOutputStyle(h)}
        busy={busy} physicsLocked={Boolean(h.physicsInteractionLocked)}
        hasScene={hasScene}
        onOutputStyle={selectOutputStyle}
        aspectControls={aspectControls}
        fileControls={h.open && <StudioStageShotFile key={scope} h={h} disabled={insertDisabled
          || Boolean(h.isTransforming || h.physicsInteractionLocked || editor.immersiveTransitionActive
            || editor.objectClipboard?.busy || editor.objectClipboard?.preview || editor.dollyZoom?.isActive())} />}
        onViewCrop={placementActive || sheetState === "peek" ? undefined : viewCrop}
        transparentInsert={Boolean(h.transparentInsert)}
        onTransparentInsertChange={h.updateBackgroundTransparency ? toggleTransparentInsert : undefined}
        hasLinkedCharacters={Boolean(h.sharedCharacterCaptureElementIds?.length)}
        saveDisabled={placementActive || Boolean(h.insertBlocked || h.physicsInteractionLocked || h.immersiveSceneActive
          || editor.objectClipboard?.busy || editor.objectClipboard?.preview || editor.dollyZoom?.isActive())
          || !(h.primitives?.length || h.customModels?.length)}
        onSaveToLibrary={h.handleSaveToLibrary}
      />
    );
  }
  const detailTab = step === "frame" ? "view" : step === "finish" ? "lt" : goal !== "background" ? "models" : "templates";
  const detailLabel = {
    models: bt("모델 라이브러리", "Model library"), view: bt("카메라 세부 조정", "Camera settings"),
    lt: bt("선화 세부 조정", "Line settings"), templates: bt("장면 템플릿", "Scene templates"),
  }[detailTab];
  const placementBlocksAdvance = placementActive && (step === "frame" || step === "finish");
  const primaryDisabled = busy || !hasScene || placementBlocksAdvance || (step === "finish" && (insertDisabled || destination.blocked));
  const primaryLabel = placementBlocksAdvance
    ? bt("배치를 먼저 확정하거나 취소하세요", "Confirm or cancel the placement first")
    : step === "finish" && (h.operation === "update" || destination.label)
    ? destination.label ?? bt("현재 컷에 다시 적용", "Update current panel")
    : stepActionLabel(step);

  return (
    <div
      className="scene-assistant"
      data-sheet-state={sheetState}
      data-step={step}
      data-assistant-busy={busy || undefined}
      data-assistant-readiness={readinessPhase}
      data-actor-detail={actorDetail.restore ? "" : undefined}
      data-assistant-has-scene={hasScene || undefined}
      data-assistant-primary-disabled={primaryDisabled || undefined}
      data-assistant-restoring={restoringScene || undefined}
      data-assistant-uploading={h.isUploadingModel || undefined}
      data-assistant-applying-template={h.applyingTemplateId || undefined}
      data-assistant-deleting={h.deletingModelId || undefined}
      data-testid="studio-bg3d-scene-assistant"
    >
      <div className="scene-assistant__viewport">
        <div className="contents" inert={preview ? true : undefined}>
          {viewport ?? <StudioBg3dEditorViewport h={editor} simplified />}
        </div>
        <div ref={setPreviewTarget} className="contents" />
        {canPreview && !compact && previewClosed && (
          <button type="button" data-stage-preview-open onClick={() => togglePreview(false)}
            className="absolute bottom-14 left-1/2 z-20 min-h-11 -translate-x-1/2 rounded-xl border border-line bg-panel px-3 text-sm font-semibold text-fg shadow-sm focus-visible:ring-2 focus-visible:ring-accent">
            {bt("미리보기 열기", "Open preview")}
          </button>
        )}
        {!preview && (h.doUndo || h.doRedo || actorDetail.restore) && (hasScene || h.canUndo || h.canRedo) && !h.isCapturing && !h.immersiveSceneActive && (
          <div role="group" aria-label={bt("장면 편집 기록", "Scene history")}
            className="scene-assistant__history z-40 flex gap-0.5 rounded-xl border border-line bg-panel p-0.5 shadow-sm">
            <button type="button" aria-label={bt("장면 실행 취소", "Undo scene edit")}
              disabled={historyLocked || !h.canUndo || !h.doUndo} onClick={() => h.doUndo?.()}
              className="grid size-11 place-items-center rounded-lg text-fg hover:bg-raised focus-visible:ring-2 focus-visible:ring-accent disabled:text-fg-3">
              <Undo2 size={18} aria-hidden />
            </button>
            <button type="button" aria-label={bt("장면 다시 실행", "Redo scene edit")}
              disabled={historyLocked || !h.canRedo || !h.doRedo} onClick={() => h.doRedo?.()}
              className="grid size-11 place-items-center rounded-lg text-fg hover:bg-raised focus-visible:ring-2 focus-visible:ring-accent disabled:text-fg-3">
              <Redo2 size={18} aria-hidden />
            </button>
            {h.setCameraFrameLocked && hasScene && (
              <button type="button" aria-pressed={Boolean(h.cameraFrameLocked)}
                aria-label={bt("구도 고정", "Lock framing")}
                title={h.cameraFrameLocked
                  ? bt("고정을 풀고 카메라를 움직입니다.", "Unlock to move the camera.")
                  : bt("인물을 옮길 때 카메라가 돌아가지 않게 고정합니다.", "Prevent camera drags while moving characters.")}
                disabled={historyLocked} onClick={() => {
                  h.setCameraFrameLocked?.(!h.cameraFrameLocked);
                  (onHostChange ?? refreshMutableHost)();
                }}
                className="flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-lg px-2 text-xs font-semibold text-fg hover:bg-raised focus-visible:ring-2 focus-visible:ring-accent aria-pressed:bg-accent aria-pressed:text-on-accent">
                {h.cameraFrameLocked ? <LockKeyhole size={17} aria-hidden /> : <LockKeyholeOpen size={17} aria-hidden />}
                <span className="hidden whitespace-nowrap sm:inline">{h.cameraFrameLocked ? bt("고정 중", "Locked") : bt("구도 고정", "Lock framing")}</span>
              </button>
            )}
            <StageReturnToView detail={actorDetail} />
            {!placementActive && !actorDetail.restore && <StudioBg3dSelectionCamera h={editor} compact
              addPair={step === "arrange" && h.importMarketplaceModelFiles ? { onAdd: addPair, disabled: busy } : undefined} />}
          </div>
        )}
        <div hidden={Boolean(preview)} className={placementActive ? "sr-only" : "scene-assistant__viewport-status"}
          data-placement-feedback={foldedNotice ? "" : undefined} aria-live={foldedNotice && !preparingText ? "assertive" : "polite"}>
          {foldedNotice ?? (placementActive
            ? null
            : selectedCount > 0
              ? `${selectedCount}개 선택 · ${h.transformMode ? STUDIO_BG3D_ASSISTANT_TRANSFORM_LABELS[h.transformMode] : "위치 조정"}`
              : hasScene
                ? "물체를 누르면 바로 조정할 수 있어요"
                : "그림을 누르면 장면이 놓여요")}
        </div>
      </div>

      <StudioStageAssistantPanel
        title={STUDIO_BG3D_ASSISTANT_STEPS[studioBg3dAssistantStepIndex(step)]?.label}
        arrange={step === "arrange" && !placementActive} finish={step === "finish"}
        detail={detailLabel}
        steps={<AssistantStepper picking={picking} step={step} onStepChange={changeStep} finishDisabled={placementActive} />}
        onDetail={picking && detailTab === "templates" ? undefined : () => openDetail(detailTab)}
        action={picking ? <GoalToggle buttonRef={goalToggle} goal={goal} open={goalsOpen} onToggle={() => setGoalsOpen(value => !value)} /> : undefined}
        handle={<SheetHandle state={sheetState} onChange={setSheetState} buttonRef={sheetHandleRef} placementActive={placementActive}
          onOpenTools={step === "arrange" && sheetState === "peek" && !placementActive ? openPanel : undefined}
          onOpenInsertSettings={step === "finish" && sheetState === "peek" ? openPanel : undefined} />}
      >
        {inlineSteps => <>
        <div className="scene-assistant__panel-scroll" ref={panelScrollRef}>
          {inlineSteps}
          {step === "arrange" && roomMessage && <StudioStageRoomNotice message={roomMessage} />}
          <StudioBg3dAssistantHostReadinessBanner host={h} hasDraftScene={hasScene} />
          {destination.control}
          <StudioStageSourceRefresh disabled={insertDisabled} onApply={step === "finish" || h.cutCopy ? undefined : () => h.handleInsert()} />
          <Bg3dCharacterHandoffNotice busy={busy} />
          {framing.status === "waiting" && <p className="scene-assistant__notice" role="status">
            {bt("인물과 배경을 불러온 뒤 화면에 맞출게요.", "Framing once the cast and scenery are ready.")}
          </p>}
          {framing.status === "unavailable" && !h.error && <p className="scene-assistant__notice" role="alert">
            {bt("화면에 보이는 물체를 확인한 뒤 구도를 다시 골라 주세요.", "Check which objects are visible and choose an angle again.")}
          </p>}
          <StudioStageCharacterCapture h={h} busy={busy}
            sceneActors={dialoguePair.cast.actors.filter(actor => actor.model)} />
          {!foldedNotice && placementError && !previewError && !h.error && <p role="alert" className="scene-assistant__notice">{placementError}</p>}
          {!foldedNotice && preparingText && <p role="status" className="scene-assistant__notice">{preparingText}</p>}
          {stepContent}
          <StudioScene3dBg3dCutPanel host={h} preferredExpanded={false} onEditStage={busy ? undefined : () => changeStep("arrange")} />
          <SceneAssistantTouchGuide />
          <details className="mt-2 rounded-lg border border-line bg-card px-3 py-2" open={proLabOpen} onToggle={(e) => setProLabOpen(e.currentTarget.open)}>
            <summary className="flex min-h-11 cursor-pointer items-center text-xs font-semibold text-fg">한국 웹툰 3D 프로 랩</summary>
            {proLabOpen ? (
              <Suspense fallback={<p role="status" className="py-2 text-xs">{frozenStatus5Text("studio.frozenStatus5.bg3dAssistant.proLabLoading", "3D 프로 랩 불러오는 중…")}</p>}>
                <LazyStudio3dWebtoonProPanel
                  onApplyCelContract={(p) => {
                    h.setLineArtPreview(true);
                    h.updateLtStyle({
                      tone: { mode: "cel", levels: p.toneBandCount, opacity: 0.92 },
                      line: { ...studioBg3dAssistantLineSettings("tone"), widthPx: p.inkPx },
                    });
                  }}
                  onPlaceHeroAsset={async (a) => {
                    const placed = await h.addCustomModelToScene(a.id);
                    if (placed) return true;
                    if (!h.importMarketplaceModelFiles) return false;
                    const file = await fetchHeroGlbAsVerifiedFile(a);
                    return h.importMarketplaceModelFiles([file], {
                      status: "owned",
                      commercialUse: true,
                      attributionRequired: false,
                    });
                  }}
                />
              </Suspense>
            ) : null}
          </details>
        </div>
        {h.librarySaveNotice ? (
          <div className="scene-assistant__notice scene-assistant__notice--success" role="status">
            {h.librarySaveNotice}
          </div>
        ) : null}
        {!foldedNotice && panelError ? (
          <div className="scene-assistant__notice" role="alert" tabIndex={-1} ref={panelAlert}>
            {panelError}
          </div>
        ) : null}

        {picking ? preview?.compact
          && <footer className="scene-assistant__footer"><div ref={setStartSlot} className="contents" /></footer> : <footer className="scene-assistant__footer">
          <div className="scene-assistant__footer-secondary">
            {step !== "choose" && (
              <button type="button" onClick={() => changeStep(previousStudioBg3dAssistantStep(step))}>
                <ArrowLeft size={15} aria-hidden /> {step === "frame" ? bt("배치로 돌아가기", "Back to placement") : "이전"}
              </button>
            )}
          </div>
          <button type="button" className="scene-assistant__primary" disabled={primaryDisabled} onClick={advance}>
            {activeTaskBusy ? <Loader2 className="animate-spin motion-reduce:animate-none" size={17} aria-hidden /> : step === "finish" ? <ImagePlus size={17} aria-hidden /> : null}
            <span>{primaryLabel}</span>
            {!activeTaskBusy && step !== "finish" ? <ArrowRight size={16} aria-hidden /> : null}
          </button>
        </footer>}
        </>}
      </StudioStageAssistantPanel>
    </div>
  );
}
