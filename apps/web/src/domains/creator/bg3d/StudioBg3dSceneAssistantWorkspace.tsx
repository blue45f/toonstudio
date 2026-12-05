"use no memo";
// 호스트 객체의 참조를 유지한 채 값이 바뀌면 도우미와 공용 뷰포트를 함께 갱신한다.

import { ArrowLeft, ArrowRight, Box, CircleUserRound, Compass, ImagePlus, Loader2, SlidersHorizontal, Upload, UserPlus } from "lucide-react";
import { lazy, Suspense, useEffect, useLayoutEffect, useReducer, useRef, useState } from "react";

import type { ReactNode } from "react";

import { StudioScene3dBg3dCutPanel } from "../scene3d/StudioScene3dBg3dCutPanel";
import { StudioBg3dAssistantFinishStep } from "./StudioBg3dAssistantFinishStep";
import { StudioBg3dAssistantFrameStep } from "./StudioBg3dAssistantFrameStep";
import { useScrollClippedControls } from "../studio-shell/studio-scroll-clip-visibility";
import { StudioBg3dAssistantHostReadinessBanner, type StudioBg3dAssistantReadinessHostLike } from "./StudioBg3dAssistantReadinessBanner";
import { StudioBg3dAssistantScenePicker } from "./StudioBg3dAssistantScenePicker";
import { Bg3dCharacterHandoffNotice } from "./Bg3dCharacterHandoffNotice";
import { StudioSafeRouterLink } from "../studio-3d-ui/StudioSafeRouterLink";
import { placeCharacterShaperHandoffOnBg3dHost, readPendingCharacterShaperHandoff, type Bg3dCharacterHandoffSnapshot } from "./studio-bg3d-character-handoff";
import { applySelectedCharacterHeightMeters } from "./studio-stage-actor-spawner";
import { fetchStudioBg3dEssentialGlbAsFile, findStudioBg3dEssentialAsset } from "./studio-bg3d-essential-pose-prop-catalog";
import { getStudioBg3dEnvironmentAsset } from "./studio-bg3d-environment-catalog";
import { studioBg3dAssistantLocationId, type StudioBg3dSceneChoice } from "./studio-bg3d-assistant-location";
import type { StudioBg3dWebtoonAtmospherePreset, StudioBg3dWebtoonAtmospherePresetId } from "./studio-bg3d-lighting-studio";
import { fetchHeroGlbAsVerifiedFile } from "./studio-bg3d-webtoon-asset-normalizer";
import {
  STUDIO_STAGE_POSE_MANNEQUIN_CATALOG,
  STUDIO_STAGE_QUICK_PROP_CATALOG,
  STUDIO_STAGE_VRM_CHARACTER_CATALOG,
  type StudioStageActorCatalogEntry,
} from "./studio-stage-actor-catalog";
import { SceneAssistantArrangeStep } from "./StudioBg3dSceneAssistantArrangeStep";
import {
  STUDIO_BG3D_ASSISTANT_STEPS,
  STUDIO_BG3D_ASSISTANT_TRANSFORM_LABELS,
  nextStudioBg3dAssistantStep,
  previousStudioBg3dAssistantStep,
  resolveStudioBg3dAssistantInsertLineOverride,
  studioBg3dAssistantLineSettings,
  studioBg3dAssistantOutputSettings,
  studioBg3dAssistantStepIndex,
} from "./studio-bg3d-scene-assistant";
import { StudioBg3dEditorViewport } from "./StudioBg3dEditorViewport";
import { spawnDialogueDuoOnHost, spawnStageActorOnHost, type StudioStageSpawnerHostLike } from "./studio-stage-actor-spawner";
import { AssetCard, AssistantStepper, GoalPicker, SceneAssistantTouchGuide, SheetHandle, type StudioBg3dAssistantAssetItem as AssistantAsset } from "./StudioBg3dSceneAssistantChrome";
import { frozenStatus5Text } from "../status-i18n/studio-frozen5-status-i18n";
import type { StudioBg3dAssistantGoal, StudioBg3dAssistantOutputStyle, StudioBg3dAssistantSheetState, StudioBg3dAssistantStep } from "./studio-bg3d-scene-assistant";

import "./studio-bg3d-scene-assistant.css";
import "../studio-3d-ui/studio-3d-illustrated-chrome.css";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

const LazyStudio3dWebtoonProPanel = lazy(() => import("../studio-3d-pro/Studio3dWebtoonProPanel"));

type AssistantSceneNode = { readonly id: string; readonly modelId?: string };
type AssistantBooleanSetter = (next: boolean | ((current: boolean) => boolean)) => void;

export interface StudioBg3dSceneAssistantHost extends StudioBg3dAssistantReadinessHostLike {
  readonly open: boolean;
  readonly operation?: "insert" | "update";
  readonly primitives?: readonly AssistantSceneNode[];
  readonly customModels?: StudioStageSpawnerHostLike["customModels"];
  readonly sharedCharacters?: StudioStageSpawnerHostLike["sharedCharacters"];
  readonly selectedCustomModel?: StudioStageSpawnerHostLike["selectedCustomModel"];
  readonly selectedModelJoints?: StudioStageSpawnerHostLike["selectedModelJoints"];
  readonly updateCustomModelPose?: StudioStageSpawnerHostLike["updateCustomModelPose"];
  readonly updateCustomModelTransform?: StudioStageSpawnerHostLike["updateCustomModelTransform"];
  readonly changeSelectedGenericModelClassification?: StudioStageSpawnerHostLike["changeSelectedGenericModelClassification"];
  readonly addComposite?: StudioStageSpawnerHostLike["addComposite"];
  readonly commitSharedCharacterTransform?: StudioStageSpawnerHostLike["commitSharedCharacterTransform"];
  readonly sharedCharacterCaptureElementIds?: readonly string[];
  readonly selectedIds?: ReadonlySet<string>;
  readonly setSelectedIds?: (ids: Set<string>) => void;
  readonly modelLibrary?: readonly AssistantAsset[];
  readonly genericModelClassifications?: ReadonlyMap<string, string>;
  readonly transformMode?: "translate" | "rotate" | "scale";
  readonly lineArtPreview?: boolean;
  readonly ltLineSettings?: { readonly enabled?: boolean; readonly depthEnabled?: boolean; readonly textureLineEnabled?: boolean };
  readonly ltToneSettings?: { readonly mode?: string; readonly type?: string };
  readonly transparentInsert?: boolean;
  readonly updateBackgroundTransparency?: (transparent: boolean) => void;
  readonly ltExportAspectRatio?: number | null;
  readonly updateLtExportAspectRatio?: (aspectRatio: number | null) => void;
  readonly placementActive?: boolean;
  readonly placementSession?: { readonly phase?: string };
  readonly isCapturing?: boolean;
  readonly isRestoringScene?: boolean;
  readonly isUploadingModel?: boolean;
  readonly isBatchRenderingShots?: boolean;
  readonly applyingTemplateId?: string | null;
  readonly deletingModelId?: string | null;
  readonly insertBlocked?: boolean;
  readonly immersiveSceneActive?: boolean;
  readonly sharedStageUpdateBlockedReason?: string | null;
  readonly groundSelectionDisabledReason?: string | null;
  readonly focusSelectionDisabledReason?: string | null;
  readonly error?: string | null; readonly sixPassLtInsertUnavailableReason?: string | null;
  readonly librarySaveNotice?: string | null;
  readonly addSceneTemplate: (templateId: string) => boolean;
  readonly addCustomModelToScene: (modelId: string) => Promise<boolean>;
  readonly addPrimitive: (kind: "box" | "cylinder" | "plane" | "sphere") => void;
  readonly applyCameraPreset: (presetId: string) => void;
  readonly zoomCameraBy: (factor: number) => void;
  readonly setTransformMode: (mode: "translate" | "rotate" | "scale") => void;
  readonly setLineArtPreview: AssistantBooleanSetter;
  readonly updateLtLineSettings?: (settings: Record<string, unknown>) => void;
  readonly updateLtToneSettings: (settings: Record<string, unknown>) => void;
  readonly groundSelectedEntity: () => void;
  readonly focusSelectedEntity: () => void;
  readonly duplicateSelected: () => void;
  readonly deleteSelected: () => void;
  readonly handleSaveToLibrary: () => void;
  readonly handleInsert: () => void | Promise<void>;
  readonly insertWithOutputLine?: (settings: Record<string, unknown>) => void | Promise<void>;
  readonly activeWebtoonAtmosphereId?: StudioBg3dWebtoonAtmospherePresetId | null;
  readonly applyWebtoonAtmospherePreset?: (
    preset: StudioBg3dWebtoonAtmospherePreset | StudioBg3dWebtoonAtmospherePresetId,
  ) => void;
  readonly importMarketplaceModelFiles?: (
    files: readonly File[],
    rights?: {
      readonly status?: "owned" | "licensed" | "public-domain" | "unknown";
      readonly commercialUse?: boolean;
      readonly attributionRequired?: boolean;
      readonly licenseName?: string;
    },
  ) => Promise<boolean>;
  readonly setActivePanelTab: (tab: string) => void;
  readonly setModelsPanelActivated: (active: boolean) => void;
  readonly setViewEditorSection: (section: string) => void;
  readonly setLtEditorSection: (section: string) => void;
  readonly [key: string]: unknown;
}

interface StudioBg3dSceneAssistantWorkspaceProps {
  readonly h: StudioBg3dSceneAssistantHost;
  readonly onOpenProfessional: () => void;
  readonly viewport?: ReactNode;
  readonly onHostChange?: () => void;
}

function readAssistantHostSnapshot(h: StudioBg3dSceneAssistantHost): string {
  return [
    h.open ? 1 : 0,
    h.isCapturing ? 1 : 0,
    h.isRestoringScene ? 1 : 0,
    h.isUploadingModel ? 1 : 0,
    h.isBatchRenderingShots ? 1 : 0,
    h.applyingTemplateId ?? "",
    h.deletingModelId ?? "",
    h.insertBlocked ? 1 : 0,
    h.immersiveSceneActive ? 1 : 0,
    h.sharedStageUpdateBlockedReason ?? "",
    h.primitives?.length ?? 0,
    (h.primitives ?? []).map((node) => node.id).join(","),
    h.customModels?.length ?? 0,
    (h.customModels ?? []).map((node) => node.id).join(","),
    h.sharedCharacterCaptureElementIds?.length ?? 0,
    h.selectedIds?.size ?? 0,
    [...(h.selectedIds ?? [])].sort().join(","),
    h.modelLibrary?.length ?? 0,
    h.genericModelClassifications?.size ?? 0,
    h.transformMode ?? "",
    h.lineArtPreview ? 1 : 0,
    h.transparentInsert ? 1 : 0,
    h.ltExportAspectRatio ?? "",
    h.placementActive ? 1 : 0,
    h.placementSession?.phase ?? "",
    h.groundSelectionDisabledReason ?? "",
    h.focusSelectionDisabledReason ?? "",
    h.error ?? h.sixPassLtInsertUnavailableReason ?? "",
    h.readinessState?.phase ?? "",
    h.readinessState?.stage ?? "",
    h.readinessState?.selectedEngine ?? "",
  ].join("|");
}

function classifyAssistantAsset(
  entry: AssistantAsset,
  classifications: ReadonlyMap<string, string> | undefined,
): StudioBg3dAssistantGoal | null {
  const declared = classifications?.get(entry.id);
  if (declared === "character" || declared === "creature") return "character";
  if (declared === "environment") return "background";
  if (declared === "prop") return "props";
  if (getStudioBg3dEnvironmentAsset(entry.id)) return "background";
  const name = entry.name.toLocaleLowerCase();
  if (/character|avatar|girl|boy|woman|man|person|fairy|knight|witch|캐릭터|인물/u.test(name)) {
    return "character";
  }
  if (/background|environment|room|street|classroom|cafe|배경|공간/u.test(name)) return "background";
  return "props";
}

function assistantSceneHasContent(h: StudioBg3dSceneAssistantHost): boolean {
  return (h.primitives?.length ?? 0) > 0
    || (h.customModels?.length ?? 0) > 0
    || (h.sharedCharacterCaptureElementIds?.length ?? 0) > 0;
}

function studioAssistantSurfaceHref(surface: "poser" | "character"): string {
  if (typeof window === "undefined") return `/studio/${surface}`;
  const nextPathname = /\/bg3d$/u.test(window.location.pathname)
    ? window.location.pathname.replace(/\/bg3d$/u, `/${surface}`)
    : `/studio/${surface}`;
  return `${nextPathname}${window.location.search}`;
}

function stepActionLabel(step: StudioBg3dAssistantStep): string {
  if (step === "choose") return "다음: 배치하기";
  if (step === "arrange") return "다음: 구도 잡기";
  if (step === "frame") return "다음: 작화 스타일";
  return "현재 컷에 적용";
}
function ChooseStep({
  goal,
  selectedSceneId,
  assets,
  busy,
  hasScene,
  canSpawnStageCatalog,
  onGoalChange,
  onSceneSelect,
  onAssetAdd,
  onStageCatalogSpawn,
  onSpawnDialogueDuo,
  onOpenProfessional,
}: {
  readonly goal: StudioBg3dAssistantGoal;
  readonly selectedSceneId: string | null;
  readonly assets: readonly AssistantAsset[];
  readonly busy: boolean;
  readonly hasScene: boolean;
  readonly canSpawnStageCatalog: boolean;
  readonly onGoalChange: (goal: StudioBg3dAssistantGoal) => void;
  readonly onSceneSelect: (preset: StudioBg3dSceneChoice) => void;
  readonly onAssetAdd: (asset: AssistantAsset) => void;
  readonly onStageCatalogSpawn: (entry: StudioStageActorCatalogEntry) => void;
  readonly onSpawnDialogueDuo: () => void;
  readonly onOpenProfessional: () => void;
}) {
  const bt = useBilingual("StudioBg3dSceneAssistantIllustration");
  const [query, setQuery] = useState("");
  const [visibleCount, setVisibleCount] = useState(8);
  const terms = query.trim().normalize("NFKC").toLowerCase().split(/\s+/u).filter(Boolean);
  const matches = goal === "background" && terms.length ? assets.filter(asset => {
    const entry = getStudioBg3dEnvironmentAsset(asset.id);
    const text = [asset.name, entry?.description, entry?.detailCamera?.subject.ko, entry?.detailCamera?.subject.en, ...(entry?.tags ?? [])]
      .join(" ").normalize("NFKC").toLowerCase();
    return terms.every(term => text.includes(term));
  }) : assets;
  return (
    <div className="scene-assistant__step-body" data-step="choose">
      <div className="scene-assistant__section-title compact">
        <h3>3D 장면 구성</h3>
        <span>{bt("배경, 인물, 소품 선택", "Select stage, cast, or props")}</span>
      </div>

      <GoalPicker goal={goal} onChange={onGoalChange} />

      {goal === "background" ? (
        <StudioBg3dAssistantScenePicker
          selectedTemplateId={selectedSceneId}
          busy={busy}
          hasScene={hasScene}
          onSelect={onSceneSelect}
        />
      ) : null}
      {goal === "background" && assets.length > 0 ? (
        <section aria-labelledby="scene-assistant-env-assets-title">
          <div className="scene-assistant__section-title">
            <h4 id="scene-assistant-env-assets-title">준비된 3D 환경 모델</h4>
          </div>
          <input type="search" aria-label={bt("배경 모델 검색", "Search environment models")}
            placeholder={bt("장소나 소품 검색", "Search by location or prop")} value={query}
            className="mb-2 min-h-11 w-full rounded-lg border border-line bg-card px-3 text-sm text-fg"
            onChange={event => { setQuery(event.target.value); setVisibleCount(8); }} />
          <div className="scene-assistant__asset-grid" data-testid="scene-assistant-env-asset-grid">
            {matches.slice(0, visibleCount).map((asset) => (
              <AssetCard key={asset.id} asset={asset} disabled={busy} onAdd={onAssetAdd} />
            ))}
          </div>
          {matches.length === 0 && <p role="status">{bt("검색한 배경이 없어요.", "No matching environments.")}</p>}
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
              {goal === "character" ? "인물·포즈 소재" : "바로 놓는 소품"}
            </h4>
            <span>선택 후 화면에서 위치만 정하세요</span>
          </div>
          {canSpawnStageCatalog ? (
            <div className="mb-2.5 space-y-2" data-testid="scene-assistant-unified-stage-cast">
              {goal === "character" ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={onSpawnDialogueDuo}
                  className="flex min-h-11 w-full items-center justify-between rounded-lg border border-accent/45 bg-accent-soft/35 px-3 py-2 text-left text-xs font-semibold text-accent transition-colors hover:bg-accent hover:text-on-accent disabled:opacity-45 [word-break:keep-all]"
                >
                  <span>2인 대화 투샷 바로 배치 (1.3m 마주 보기)</span>
                  <ArrowRight size={14} aria-hidden />
                </button>
              ) : null}
              <div className="grid grid-cols-2 gap-1.5">
                {(goal === "character"
                  ? [...STUDIO_STAGE_VRM_CHARACTER_CATALOG.slice(0, 4), ...STUDIO_STAGE_POSE_MANNEQUIN_CATALOG.slice(0, 2)]
                  : STUDIO_STAGE_QUICK_PROP_CATALOG
                ).map((item) => (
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
            </div>
          ) : null}
          {goal === "character" ? (
            <div className="scene-assistant__tool-links" aria-label="인물 제작 도구">
              <StudioSafeRouterLink to={studioAssistantSurfaceHref("poser")}>
                <CircleUserRound size={18} aria-hidden />
                <span><strong>포즈 편집기</strong><small>프로젝트 캐릭터의 표정, 포즈, 의상 조정</small></span>
                <ArrowRight size={15} aria-hidden />
              </StudioSafeRouterLink>
              <StudioSafeRouterLink to={studioAssistantSurfaceHref("character")}>
                <UserPlus size={18} aria-hidden />
                <span><strong>새 캐릭터 만들기</strong><small>외형을 만들고 프로젝트 소재로 재사용</small></span>
                <ArrowRight size={15} aria-hidden />
              </StudioSafeRouterLink>
            </div>
          ) : null}
          {assets.length > 0 ? (
            <div className="scene-assistant__asset-grid">
              {assets.map((asset) => (
                <AssetCard key={asset.id} asset={asset} disabled={busy} onAdd={onAssetAdd} />
              ))}
            </div>
          ) : (
            <div className="scene-assistant__empty-state">
              <Box size={24} aria-hidden />
              <strong>{frozenStatus5Text("studio.frozenStatus5.bg3dAssistant.assetsEmpty", "표시할 준비된 소재가 없어요.")}</strong>
              <span>정밀 편집에서 모델을 가져오거나 전체 라이브러리를 확인할 수 있어요.</span>
              <button type="button" onClick={onOpenProfessional}><SlidersHorizontal size={15} aria-hidden /> 전체 라이브러리 열기</button>
            </div>
          )}
        </section>
      ) : null}

      <section className="scene-assistant__handoff" aria-label="이미지에서 3D 만들기">
        <div><Upload size={18} aria-hidden /><span><strong>이미지에서 3D 만들기</strong><small>캐릭터, 소품, 배경 이미지를 입체 장면으로 변환</small></span></div>
        <StudioSafeRouterLink to="/studio/lift3d">이미지 선택</StudioSafeRouterLink>
      </section>
    </div>
  );
}
export function StudioBg3dSceneAssistantWorkspace({
  h, onOpenProfessional, viewport, onHostChange,
}: StudioBg3dSceneAssistantWorkspaceProps) {
  const bt = useBilingual("StudioBg3dSceneAssistantWorkspace");
  const [preparingModel, setPreparingModel] = useState<string | null>(null);
  const [, refreshMutableHost] = useReducer((revision: number) => revision + 1, 0);
  const initialContent = assistantSceneHasContent(h);
  const [step, setStep] = useState<StudioBg3dAssistantStep>(initialContent ? "arrange" : "choose");
  const [goal, setGoal] = useState<StudioBg3dAssistantGoal>("background");
  const [sheetState, setSheetState] = useState<StudioBg3dAssistantSheetState>("half");
  const [activeCameraPreset, setActiveCameraPreset] = useState("threeQuarter");
  const [outputStyle, setOutputStyle] = useState<StudioBg3dAssistantOutputStyle>("color");
  const [proLabOpen, setProLabOpen] = useState(false);
  const [pendingHandoff, setPendingHandoff] = useState<Bg3dCharacterHandoffSnapshot | null>(() =>
    readPendingCharacterShaperHandoff(),
  );
  const [sceneFramingRequest, requestSceneFraming] = useReducer((revision: number) => revision + 1, 0);
  const hydratedRef = useRef(false);
  const completedSceneFramingRequestRef = useRef(0);
  const sheetHandleRef = useRef<HTMLButtonElement>(null), panelScrollRef = useRef<HTMLDivElement>(null);
  useScrollClippedControls(panelScrollRef, { axis: "y", mode: "partial" });
  const aspectSelectRef = useRef<HTMLSelectElement>(null);
  const cropPreviewReturnRef = useRef<{ sheet: "half" | "full"; scrollTop: number } | null>(null);

  useEffect(() => {
    if (!h.open) return undefined;
    let previous = readAssistantHostSnapshot(h);
    const interval = window.setInterval(() => {
      const next = readAssistantHostSnapshot(h);
      if (next === previous) return;
      previous = next;
      (onHostChange ?? refreshMutableHost)();
    }, 180);
    return () => window.clearInterval(interval);
  }, [h, onHostChange]);

  const objectCount = (h.primitives?.length ?? 0)
    + (h.customModels?.length ?? 0)
    + (h.sharedCharacterCaptureElementIds?.length ?? 0);
  const hasScene = objectCount > 0;
  const modalOpen = h.open;
  useLayoutEffect(() => {
    const previous = cropPreviewReturnRef.current;
    if (!previous) return;
    if (!modalOpen || step !== "finish") {
      cropPreviewReturnRef.current = null;
    } else if (sheetState === "peek") {
      sheetHandleRef.current?.focus({ preventScroll: true });
    } else {
      cropPreviewReturnRef.current = null;
      const select = aspectSelectRef.current;
      if (select && !select.disabled) select.focus({ preventScroll: true });
      if (panelScrollRef.current) panelScrollRef.current.scrollTop = previous.scrollTop;
    }
  }, [modalOpen, sheetState, step]);
  const readinessPhase = h.readinessState?.phase ?? (h.isRestoringScene ? "initializing" : "ready");
  const restoringScene = Boolean(h.isRestoringScene) && readinessPhase !== "error";
  const selectedCount = h.selectedIds?.size ?? 0;
  const placementActive = h.placementSession?.phase === "preview" || Boolean(h.placementActive);
  const activeTaskBusy = Boolean(
    h.isCapturing
    || restoringScene
    || readinessPhase === "initializing"
    || h.isUploadingModel
    || h.isBatchRenderingShots
    || h.applyingTemplateId
    || h.deletingModelId,
  );
  const busy = activeTaskBusy || readinessPhase === "error" || preparingModel !== null;
  const insertDisabled = !hasScene
    || busy
    || placementActive
    || Boolean(h.insertBlocked)
    || Boolean(h.immersiveSceneActive)
    || Boolean(h.sharedStageUpdateBlockedReason) || Boolean(h.sixPassLtInsertUnavailableReason);
  const selectableSceneIds = [
    ...(h.primitives ?? []).map((node) => node.id),
    ...(h.customModels ?? []).map((node) => node.id),
  ];
  const selectableSceneIdSignature = [...selectableSceneIds].sort().join("|");
  const selectedSceneIdSignature = [...(h.selectedIds ?? [])].sort().join("|");

  useEffect(() => {
    if (
      sceneFramingRequest === 0
      || completedSceneFramingRequestRef.current === sceneFramingRequest
      || busy
      || h.focusSelectionDisabledReason
      || selectableSceneIdSignature.length === 0
    ) return undefined;
    if (h.setSelectedIds && selectedSceneIdSignature !== selectableSceneIdSignature) {
      h.setSelectedIds(new Set(selectableSceneIdSignature.split("|").filter(Boolean)));
      return undefined;
    }

    const frame = window.requestAnimationFrame(() => {
      completedSceneFramingRequestRef.current = sceneFramingRequest;
      h.focusSelectedEntity();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [
    busy,
    h,
    h.focusSelectionDisabledReason,
    sceneFramingRequest,
    selectableSceneIdSignature,
    selectedSceneIdSignature,
  ]);

  useEffect(() => {
    if (!modalOpen) {
      hydratedRef.current = false;
      setStep("choose");
      setSheetState("half");
      return;
    }
    if (restoringScene || readinessPhase !== "ready" || hydratedRef.current) return;
    hydratedRef.current = true;
    if (hasScene) setStep("arrange");
    if (h.lineArtPreview) {
      setOutputStyle(h.ltToneSettings?.mode === "none" ? "line" : "tone");
    }
  }, [h.lineArtPreview, h.ltToneSettings?.mode, hasScene, modalOpen, readinessPhase, restoringScene]);
  const assistantAssets = ((h.modelLibrary ?? []) as readonly AssistantAsset[])
    .filter((entry) => classifyAssistantAsset(entry, h.genericModelClassifications) === goal);

  const changeStep = (next: StudioBg3dAssistantStep) => {
    if (next === "finish" && placementActive) return;
    if (studioBg3dAssistantStepIndex(next) > 0 && !hasScene) {
      setStep("choose");
      setSheetState("full");
      return;
    }
    setStep(next);
    setSheetState(next === "choose" ? "full" : "half");
  };

  const frameWholeScene = () => {
    requestSceneFraming();
  };

  const replaceWithScene = (preset: StudioBg3dSceneChoice) => {
    if (busy) return;
    if (hasScene) {
      let accepted: boolean;
      try {
        accepted = window.confirm(
          `현재 배경을 “${preset.title}” 장면으로 바꿀까요? 배치한 인물과 소품은 유지돼요.`,
        );
      } catch {
        accepted = true;
      }
      if (!accepted) return;
    }
    const created = h.addSceneTemplate(preset.templateId);
    if (!created) return;
    if (preset.cameraPreset) {
      h.applyCameraPreset(preset.cameraPreset);
      setActiveCameraPreset(preset.cameraPreset);
    }
    frameWholeScene();
    setStep("arrange");
    setSheetState("half");
  };

  const addAsset = async (asset: AssistantAsset) => {
    if (busy || !asset.canUse) return;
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

  const selectCameraPreset = (presetId: string) => {
    h.applyCameraPreset(presetId);
    frameWholeScene();
    setActiveCameraPreset(presetId);
  };

  const selectOutputStyle = (style: StudioBg3dAssistantOutputStyle) => {
    const settings = studioBg3dAssistantOutputSettings(style);
    setOutputStyle(style);
    h.setLineArtPreview(settings.lineArtPreview);
    h.updateLtToneSettings(settings.tone);
    h.updateLtLineSettings?.(studioBg3dAssistantLineSettings(style));
  };
  const toggleTransparentInsert = (transparent: boolean) => { h.updateBackgroundTransparency?.(transparent); (onHostChange ?? refreshMutableHost)(); };
  const selectAspectRatio = (aspectRatio: number | null) => { h.updateLtExportAspectRatio?.(aspectRatio); (onHostChange ?? refreshMutableHost)(); };
  const viewCrop = () => {
    if (sheetState === "peek") return;
    cropPreviewReturnRef.current = { sheet: sheetState, scrollTop: panelScrollRef.current?.scrollTop ?? 0 };
    setSheetState("peek");
  };
  const openInsertSettings = () => setSheetState(cropPreviewReturnRef.current?.sheet ?? "half");
  const advance = () => {
    if (step === "finish") {
      if (insertDisabled) return;
      const lineOverride = resolveStudioBg3dAssistantInsertLineOverride(outputStyle, h.ltLineSettings);
      if (h.insertWithOutputLine && lineOverride) void h.insertWithOutputLine(lineOverride);
      else void h.handleInsert();
      return;
    }
    const next = nextStudioBg3dAssistantStep(step);
    if (next) changeStep(next);
  };

  const goBack = () => {
    const previous = previousStudioBg3dAssistantStep(step);
    if (previous) changeStep(previous);
  };

  const returnToChoose = (nextGoal: StudioBg3dAssistantGoal) => {
    setGoal(nextGoal);
    setStep("choose");
    setSheetState("full");
  };

  const placeHandedOffCharacter = async () => {
    if (busy || !pendingHandoff) return;
    setPreparingModel(pendingHandoff.labelKo);
    try {
      const neutralPose = findStudioBg3dEssentialAsset("pose-neutral-3d");
      await placeCharacterShaperHandoffOnBg3dHost({
        importMarketplaceModelFiles: h.importMarketplaceModelFiles,
        addPrimitive: h.addPrimitive,
        applyWebtoonAtmospherePreset: h.applyWebtoonAtmospherePreset,
        setLineArtPreview: h.setLineArtPreview,
        loadPoseFile: () => (neutralPose ? fetchStudioBg3dEssentialGlbAsFile(neutralPose) : Promise.resolve(null)),
        pendingHandoff,
        onApplyHeightMeters: (meters) => applySelectedCharacterHeightMeters(h, meters),
      });
      setPendingHandoff(null);
      setStep("arrange");
      setSheetState("half");
      frameWholeScene();
    } finally {
      setPreparingModel(null);
    }
  };

  let stepContent: ReactNode;
  const canSpawnStageCatalog = typeof h.importMarketplaceModelFiles === "function"
    || typeof h.addComposite === "function";
  const spawnStageCatalogItem = async (entry: StudioStageActorCatalogEntry) => {
    if (busy) return;
    setPreparingModel(entry.labelKo);
    try {
      if (await spawnStageActorOnHost(h, entry)) {
        setStep("arrange");
        setSheetState("half");
        frameWholeScene();
      }
    } finally {
      setPreparingModel(null);
    }
  };
  const spawnStageDuo = async () => {
    if (busy) return;
    setPreparingModel("2인 대화 투샷");
    try {
      if (await spawnDialogueDuoOnHost(h)) {
        setStep("arrange");
        setSheetState("half");
        frameWholeScene();
      }
    } finally {
      setPreparingModel(null);
    }
  };

  if (step === "choose") {
    stepContent = (
      <ChooseStep
        goal={goal}
        selectedSceneId={studioBg3dAssistantLocationId(h.primitives ?? [])}
        assets={goal === "background" ? assistantAssets : assistantAssets.slice(0, 8)}
        busy={busy}
        hasScene={hasScene}
        canSpawnStageCatalog={canSpawnStageCatalog}
        onGoalChange={setGoal}
        onSceneSelect={replaceWithScene}
        onAssetAdd={addAsset}
        onStageCatalogSpawn={(entry) => { void spawnStageCatalogItem(entry); }}
        onSpawnDialogueDuo={() => { void spawnStageDuo(); }}
        onOpenProfessional={() => {
          h.setActivePanelTab("models");
          h.setModelsPanelActivated(true);
          onOpenProfessional();
        }}
      />
    );
  } else if (step === "arrange") {
    stepContent = (
      <SceneAssistantArrangeStep
        h={h}
        selectedCount={selectedCount}
        objectCount={objectCount}
        placementActive={placementActive}
        busy={busy}
        onReturnToChoose={returnToChoose}
      />
    );
  } else if (step === "frame") {
    stepContent = (
      <StudioBg3dAssistantFrameStep
        activeCameraPreset={activeCameraPreset}
        activeAtmosphereId={h.activeWebtoonAtmosphereId ?? null}
        lineArtPreview={Boolean(h.lineArtPreview)}
        busy={busy}
        onCameraPreset={selectCameraPreset}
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
      <StudioBg3dAssistantFinishStep
        outputStyle={outputStyle}
        busy={busy}
        hasScene={hasScene}
        onOutputStyle={selectOutputStyle}
        aspectRatio={h.ltExportAspectRatio ?? null}
        aspectRatioDisabled={insertDisabled}
        aspectSelectRef={aspectSelectRef}
        onAspectRatio={h.updateLtExportAspectRatio ? selectAspectRatio : undefined}
        onViewCrop={placementActive || sheetState === "peek" ? undefined : viewCrop}
        transparentInsert={Boolean(h.transparentInsert)}
        onTransparentInsertChange={h.updateBackgroundTransparency ? toggleTransparentInsert : undefined}
        saveDisabled={placementActive}
        onSaveToLibrary={h.handleSaveToLibrary}
      />
    );
  }
  const detailTab = goal !== "background" ? "models" : step === "frame" ? "view" : step === "finish" ? "lt" : "templates";
  const detailLabel = {
    models: bt("모델 라이브러리", "Model library"), view: bt("카메라 세부 조정", "Camera settings"),
    lt: bt("선화 세부 조정", "Line settings"), templates: bt("장면 템플릿", "Scene templates"),
  }[detailTab];
  const openProfessionalForContext = () => {
    h.setActivePanelTab(detailTab);
    if (detailTab === "models") h.setModelsPanelActivated(true);
    if (detailTab === "view") h.setViewEditorSection("camera");
    if (detailTab === "lt") h.setLtEditorSection("line");
    onOpenProfessional();
  };

  const placementBlocksAdvance = placementActive && (step === "frame" || step === "finish");
  const primaryDisabled = busy || !hasScene || placementBlocksAdvance || (step === "finish" && insertDisabled);
  const primaryLabel = placementBlocksAdvance
    ? bt("배치를 먼저 확정하거나 취소하세요", "Confirm or cancel the placement first")
    : step === "finish" && h.operation === "update"
    ? "현재 컷에 다시 적용"
    : stepActionLabel(step);

  return (
    <div
      className="scene-assistant"
      data-sheet-state={sheetState}
      data-step={step}
      data-assistant-busy={busy || undefined}
      data-assistant-readiness={readinessPhase}
      data-assistant-has-scene={hasScene || undefined}
      data-assistant-primary-disabled={primaryDisabled || undefined}
      data-assistant-restoring={restoringScene || undefined}
      data-assistant-uploading={h.isUploadingModel || undefined}
      data-assistant-applying-template={h.applyingTemplateId || undefined}
      data-assistant-deleting={h.deletingModelId || undefined}
      data-testid="studio-bg3d-scene-assistant"
    >
      <div className="scene-assistant__viewport">
        {viewport ?? <StudioBg3dEditorViewport h={h} simplified />}
        <div className={placementActive ? "sr-only" : "scene-assistant__viewport-status"} aria-live="polite">
          {placementActive
            ? null
            : selectedCount > 0
              ? `${selectedCount}개 선택 · ${h.transformMode ? STUDIO_BG3D_ASSISTANT_TRANSFORM_LABELS[h.transformMode] : "위치 조정"}`
              : hasScene
                ? "물체를 누르면 바로 조정할 수 있어요"
                : "시작점 선택에서 장면을 골라 주세요"}
        </div>
      </div>

      <aside className="scene-assistant__panel" aria-label="장면 도우미">
        <SheetHandle state={sheetState} onChange={setSheetState} buttonRef={sheetHandleRef} placementActive={placementActive}
          onOpenInsertSettings={step === "finish" && sheetState === "peek" ? openInsertSettings : undefined} />
        <div className="scene-assistant__panel-head">
          <div className="scene-assistant__panel-title">
            <span><Compass size={15} aria-hidden /></span>
            <div><h3>{STUDIO_BG3D_ASSISTANT_STEPS[studioBg3dAssistantStepIndex(step)]?.label}</h3></div>
          </div>
          <button type="button" className="scene-assistant__precision" onClick={openProfessionalForContext}>
            <SlidersHorizontal size={14} aria-hidden /> {detailLabel}
          </button>
        </div>

        <AssistantStepper step={step} onStepChange={changeStep} finishDisabled={placementActive} />
        <div className="scene-assistant__panel-scroll" ref={panelScrollRef}>
          <StudioBg3dAssistantHostReadinessBanner host={h} hasDraftScene={hasScene} />
          <Bg3dCharacterHandoffNotice pendingHandoff={pendingHandoff} busy={busy} onPlace={() => { void placeHandedOffCharacter(); }} />
          <StudioScene3dBg3dCutPanel host={h} preferredExpanded={false} />
          <SceneAssistantTouchGuide />
          {preparingModel && <p role="status" className="scene-assistant__notice">
            {bt(`${preparingModel} 배치 준비 중…`, `Preparing ${preparingModel} for placement…`)}
          </p>}
          {stepContent}
          <details className="mt-2 rounded-lg border border-line bg-card px-3 py-2" open={proLabOpen} onToggle={(e) => setProLabOpen(e.currentTarget.open)}>
            <summary className="flex min-h-11 cursor-pointer items-center text-xs font-semibold text-fg">한국 웹툰 3D 프로 랩</summary>
            {proLabOpen ? (
              <Suspense fallback={<p role="status" className="py-2 text-xs">{frozenStatus5Text("studio.frozenStatus5.bg3dAssistant.proLabLoading", "3D 프로 랩 불러오는 중…")}</p>}>
                <LazyStudio3dWebtoonProPanel
                  onApplyCelContract={(p) => {
                    h.setLineArtPreview(true);
                    h.updateLtToneSettings({ mode: "cel", levels: p.toneBandCount, opacity: 0.92 });
                    h.updateLtLineSettings?.({
                      enabled: true,
                      widthPx: p.inkPx,
                      depthEnabled: true,
                      depthOutlineOnly: true,
                      textureLineEnabled: false,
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
        {h.error || h.sharedStageUpdateBlockedReason || h.sixPassLtInsertUnavailableReason ? (
          <div className="scene-assistant__notice" role="alert">
            {h.error ?? h.sharedStageUpdateBlockedReason ?? h.sixPassLtInsertUnavailableReason}
          </div>
        ) : null}

        <footer className="scene-assistant__footer">
          <div className="scene-assistant__footer-secondary">
            {step !== "choose" && (
              <button type="button" onClick={goBack}>
                <ArrowLeft size={15} aria-hidden /> {step === "frame" ? bt("배치로 돌아가기", "Back to placement") : "이전"}
              </button>
            )}
          </div>
          <button
            type="button"
            className="scene-assistant__primary"
            disabled={primaryDisabled}
            onClick={advance}
          >
            {activeTaskBusy ? <Loader2 className="animate-spin motion-reduce:animate-none" size={17} aria-hidden /> : step === "finish" ? <ImagePlus size={17} aria-hidden /> : null}
            <span>{primaryLabel}</span>
            {!activeTaskBusy && step !== "finish" ? <ArrowRight size={16} aria-hidden /> : null}
          </button>
        </footer>
      </aside>
    </div>
  );
}
