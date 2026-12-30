"use no memo";
/**
 * 단일 통합 3D 스테이지 컨텍스트 인스펙터 (`StudioUnifiedStageInspector`).
 *
 * 기존 6개 탭에 수백 개 옵션을 한꺼번에 노출하던 구조를 Delete-Demote-Defer 및
 * Progressive Disclosure 원칙으로 재설계하여, 현재 작업 단계(1 공간·배치 -> 2 캐릭터·포즈 ->
 * 3 카메라·조명 -> 4 선화·컷 굽기)와 선택된 객체에 꼭 필요한 조작만 평면(1px 헤어라인)으로 제시한다.
 * 고급 전문가 제어(방 빌더·물리·IK·6패스 등)는 하단 프로 디스클로저로 손실 없이 접근할 수 있다.
 */

import { Copy, Focus, Loader2, Magnet, Move3d, MoveDown, Rotate3d, Scaling, SlidersHorizontal, Trash2 } from "lucide-react";
import { useId, useLayoutEffect, useMemo, useRef, useState, type ChangeEvent } from "react";

import { STUDIO_3D_ACTION_LABELS } from "../scene-3d/viewport-ui/studio-3d-terminology";
import { DEFAULT_STUDIO_BG3D_SIX_PASS_LT_SETTINGS } from "../contracts/studio-bg3d-six-pass-settings";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

import { StudioStageCharacterCapture } from "./StudioStageCharacterCapture";
import { Bg3dCharacterHandoffNotice } from "./Bg3dCharacterHandoffNotice";
import { StudioBg3dActionFooter } from "./StudioBg3dActionFooter";
import { useStudioBg3dWebglContextState } from "./useStudioBg3dWebglContextState";
import { StudioBg3dEditorSidebar } from "./StudioBg3dEditorSidebar";
import type { StudioBg3dEditorHostBag } from "./studio-bg3d-editor-host-bag";
import { readStorySceneCues } from "../scene-3d/story-scene-cues";
import { StudioWebtoonStageLibrary } from "./StudioWebtoonStageLibrary";
import { StudioStageTabletopTools } from "./StudioStageTabletopTools";
import { isStageWearableProp } from "./studio-stage-tabletop";
import { StudioUnifiedStageBuildSection } from "./StudioUnifiedStageBuildSection";
import { StudioUnifiedStageInkSection, StudioUnifiedStageShotSection } from "./StudioUnifiedStageCameraAndInkSections";
import { useStageDialoguePair } from "./useStageDialoguePair";
import { StudioUnifiedStageCastSection } from "./StudioUnifiedStageCastSection";
import { StudioUnifiedStageRigAndCroquisSection } from "./StudioUnifiedStageRigAndCroquisSection";
import { STAGE_NAV_ITEMS, type StudioUnifiedStageInspectorProps } from "./studio-unified-stage-inspector-types";
import { isStudioStageCastModel, type StudioStageActorCatalogEntry } from "./studio-stage-actor-catalog";
import {
  applySelectedCharacterHeightMeters,
  arrangeCharactersFaceToFaceOnHost,
  turnStageDialoguePairOnHost,
  spawnDialogueDuoOnHost,
  importStageActors,
  spawnStageActorOnHost,
  stagePlacementHint,
  type StageSpawnSpec,
} from "./studio-stage-actor-spawner";
import { describeStudioBg3dGroundResult } from "./studio-bg3d-ground-command";
import { applyStageActingPose, applyStagePose, editableStageCharacter } from "./studio-stage-character-controls";
import { canEditStageHands, stageArmSide } from "./studio-stage-grip-occupancy";
import { quaternionToEulerDegrees } from "./studio-bg3d-editor-derivations";
import {
  buildStagePoseJointOverrides,
  resolveStageHumanoidJointMap,
  stageEulerDegreesToQuaternion,
  type StageHumanoidBoneSlot,
  type StageJointDescriptorLike,
  type StudioStageActingPosePreset,
} from "./studio-stage-pose-presets";
import {
  applyUnifiedSceneLayoutAction,
  stageDialogueHostWithAccessories,
  bindStagePropToCharacterSocket,
  buildUnifiedSceneGraphTree,
  type UnifiedSceneLayoutAction,
  type UnifiedSceneSocketBinding,
} from "./studio-unified-scene-graph-controller";

export type { StudioUnifiedStageInspectorProps };

export function StudioUnifiedStageInspector({
  h,
  activeStage,
  initialFullTabsOpen = false,
  onSelectStage,
  wallCutawayConfig,
  onToggleWallCutaway,
  activeAtmosphereId,
  onApplyAtmosphere,
  onBakeToManuscriptCut,
}: StudioUnifiedStageInspectorProps) {
  const bt = useBilingual("StudioUnifiedStageInspector");
  const dialoguePair = useStageDialoguePair(h);
  const webglContextState = useStudioBg3dWebglContextState();
  const controlIdPrefix = useId();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [spawningActorId, setSpawningActorId] = useState<string | null>(null);
  const [castTab, setCastTab] = useState<"vrm" | "mannequin">("vrm");
  const [characterSubMode, setCharacterSubMode] = useState<"arrange" | "pose">("pose");
  const [preferredBoneSlot, setSelectedBoneSlot] = useState<StageHumanoidBoneSlot>("head");
  const [stageNotice, setStageNotice] = useState<string | null>(null);
  const [fullTabsStage, setFullTabsStage] = useState(() =>
    initialFullTabsOpen || (activeStage === "shot" && Boolean(readStorySceneCues())) ? activeStage : null,
  );
  if (fullTabsStage !== null && fullTabsStage !== activeStage) setFullTabsStage(null);
  const inspectorToggle = useRef<HTMLButtonElement>(null);
  const pendingFocus = useRef<{ stage: typeof activeStage; preventScroll: boolean } | null>(null);
  const switchInspector = (stage: typeof fullTabsStage, detail: number) => {
    pendingFocus.current = { stage: activeStage, preventScroll: detail > 0 };
    setFullTabsStage(stage);
  };
  useLayoutEffect(() => {
    const request = pendingFocus.current;
    pendingFocus.current = null;
    const button = inspectorToggle.current;
    if (!button || request?.stage !== activeStage || button.ownerDocument.activeElement !== button.ownerDocument.body) return;
    const tab = button.closest("[data-stage-inspector-full]")
      ?.querySelector<HTMLButtonElement>('[aria-controls="bg3d-panel-body"][aria-selected="true"]:enabled');
    (tab && !tab.closest("[inert]") ? tab : button).focus({ preventScroll: request.preventScroll });
  }, [activeStage, fullTabsStage]);
  const [socketBindings, setSocketBindings] = useState<Readonly<Record<string, UnifiedSceneSocketBinding>>>({});

  // 에디터 호스트가 같은 객체의 최신 선택과 로딩 상태를 노출할 수 있다.
  const sceneGraphTree = buildUnifiedSceneGraphTree(h, socketBindings);
  const socketProps = sceneGraphTree.propIds.flatMap(id => {
    const prop = sceneGraphTree.nodes[id];
    return prop?.propAssetId && isStageWearableProp(prop.propAssetId) && !prop.locked && prop.visible !== false ? [prop] : [];
  });
  // 소품이 숨겨지거나 잠겨도 배역과의 연결은 유지된다.
  const attachedActorIds = sceneGraphTree.propIds.flatMap(id => {
    const binding = sceneGraphTree.nodes[id]?.socketBinding;
    return binding ? [binding.actorId] : [];
  });

  const primitives = h.primitives ?? [];
  const rawCustomModels = h.customModels;
  const customModels = useMemo(() => rawCustomModels ?? [], [rawCustomModels]);
  const sharedCharacters = h.sharedCharacters ?? [];
  const selectedIds: ReadonlySet<string> = h.selectedIds ?? new Set();
  const selectedCustomModel = editableStageCharacter(h);
  const selectedPrimitive = h.selectedPrimitive ?? null;
  const selectedSharedCharacter = h.effectiveSelectedSharedCharacter ?? null;
  const rawSelectedModelJoints = h.selectedModelJoints;
  const selectedModelJoints = useMemo<readonly StageJointDescriptorLike[]>(
    () => rawSelectedModelJoints ?? [],
    [rawSelectedModelJoints],
  );
  const selectedModelMorphTargets = h.selectedModelMorphTargets ?? [];
  const rawClassifications = h.genericModelClassifications;
  const classifications = useMemo<ReadonlyMap<string, string>>(
    () => rawClassifications ?? new Map(),
    [rawClassifications],
  );

  const busy = Boolean(
    h.isCapturing
    || h.renderingThumbnail
    || h.isRestoringScene
    || h.isUploadingModel
    || h.isBatchRenderingShots
    || h.applyingTemplateId
    || h.deletingModelId
    || spawningActorId,
  );

  const humanoidSlotMap = useMemo(
    () => resolveStageHumanoidJointMap(selectedModelJoints),
    [selectedModelJoints],
  );

  const selectedBoneSlot = humanoidSlotMap.has(preferredBoneSlot)
    ? preferredBoneSlot : humanoidSlotMap.keys().next().value ?? "head";

  const sceneCastModels = useMemo(
    () => customModels.filter(model => model.id === selectedCustomModel?.id || isStudioStageCastModel(model, classifications)),
    [classifications, customModels, selectedCustomModel?.id],
  );

  const totalCastCount = sceneCastModels.length + sharedCharacters.length;
  const hasAnySelection = selectedIds.size > 0 || Boolean(selectedSharedCharacter);
  const selectedLabel = selectedSharedCharacter
    ? `${selectedSharedCharacter.label} (${bt("원고 연결 캐릭터", "Linked VRM")})`
    : h.selectedCustomModel
      ? `${h.selectedCustomModel.name || bt("3D 모델", "3D Model")}${
          selectedModelJoints.length > 0
            ? ` · ${bt(`관절 ${selectedModelJoints.length}개`, `${selectedModelJoints.length} joints`)}`
            : ""
        }`
      : selectedPrimitive
        ? selectedPrimitive.name || bt("공간 도형", "Stage Shape")
        : null;

  const handleSpawnCatalogEntry = async (entry: StudioStageActorCatalogEntry) => {
    if (busy) return false;
    setSpawningActorId(entry.id);
    setStageNotice(null);
    try {
      const placed = await spawnStageActorOnHost(h, entry);
      if (placed) {
        setStageNotice(
          bt(
            `‘${entry.labelKo}’ 배치를 마쳤어요. 화면에서 바로 옮길 수 있어요.`,
            `Placed "${entry.labelEn}" in the 3D scene.`,
          ),
        );
      } else {
        setStageNotice(stagePlacementHint({ entry }, bt)
          ?? bt("모델을 배치하지 못했어요. 잠시 후 다시 시도해 주세요.", "Could not place the asset into the scene."));
      }
      return placed;
    } catch {
      setStageNotice(
        bt("3D 에셋 파일을 불러오지 못했어요. 네트워크나 파일 상태를 확인해 주세요.", "Failed to load the 3D asset file."),
      );
      return false;
    } finally {
      setSpawningActorId(null);
    }
  };

  const handleAddModels = async (label: string, models: readonly StageSpawnSpec[], isCurrent?: () => boolean) => {
    if (busy) return;
    setSpawningActorId(label);
    setStageNotice(null);
    try {
      const added = await (isCurrent ? importStageActors(h, models, undefined, isCurrent) : importStageActors(h, models));
      if (!added && isCurrent && !isCurrent()) {
        setStageNotice(models[0]?.initialCamera
          ? bt("장면이 바뀌었어요. 묶음을 다시 골라 주세요.", "The scene changed. Select the set again.")
          : bt("배치할 자리가 달라졌어요. 가구를 다시 선택해 주세요.", "The placement changed. Select the furniture again."));
        return;
      }
      if (!added) {
        setStageNotice(stagePlacementHint(models[0], bt)
          ?? bt("장면을 불러오지 못했어요. 연결 상태와 저장 공간을 확인해 주세요.", "Check your connection and storage, then try again."));
        return;
      }
      if (models[0]?.replaceActorId) {
        setStageNotice(bt("위치와 포즈를 유지하고 배역을 바꿨어요.", "Character changed. Placement and pose kept."));
        return;
      }
      if (models[0]?.replaceInstanceId) {
        setStageNotice(bt(`선택한 항목을 ‘${label}’ 배경으로 바꿨어요.`, `Replaced the selected item with “${label}”.`));
        return;
      }
      const hasCast = models.some(model => model.entry.kind === "rigged-character");
      if (hasCast) onSelectStage("pose");
      setStageNotice(bt(
        `‘${label}’ 배치 완료 · 추가한 모델 ${models.length}개를 각각 선택해 움직일 수 있어요.`,
        `Added “${label}”. You can select and move each model individually.`,
      ));
    } catch {
      setStageNotice(bt("모델을 불러오지 못했어요. 장면을 확인한 뒤 다시 시도해 주세요.", "Couldn’t load the models. Check the scene and try again."));
    } finally {
      setSpawningActorId(null);
    }
  };

  const handleSpawnDuo = async () => {
    if (busy) return;
    setSpawningActorId("duo");
    setStageNotice(null);
    try {
      if (await spawnDialogueDuoOnHost(h)) {
        setStageNotice(
          bt(
            "대화 투샷 2인 캐릭터를 1.3m 간격으로 마주 보게 배치했어요.",
            "Spawned two characters facing each other at 1.3m dialogue distance.",
          ),
        );
      } else {
        setStageNotice(bt("두 인물을 함께 불러오지 못했어요. 저장 공간과 연결 상태를 확인해 주세요.", "Couldn’t add the pair. Check storage and your connection."));
      }
    } catch {
      setStageNotice(bt("두 인물의 모델을 불러오지 못했어요. 잠시 후 다시 시도해 주세요.", "Couldn’t load the character files. Try again in a moment."));
    } finally {
      setSpawningActorId(null);
    }
  };

  const handleFaceEachOther = (mode: "align" | "inPlace") => {
    if (busy || h.physicsInteractionLocked || h.isTransforming || !dialoguePair.keys) return;
    const stage = stageDialogueHostWithAccessories(h, socketBindings);
    const aligned = mode === "inPlace"
      ? turnStageDialoguePairOnHost(stage, dialoguePair.keys)
      : arrangeCharactersFaceToFaceOnHost(stage, 1.3, dialoguePair.keys);
    if (aligned) dialoguePair.remember();
    setStageNotice(
      aligned
        ? mode === "inPlace"
          ? bt("두 인물이 제자리에서 서로를 향해 몸을 돌렸어요.", "Both characters turned to face each other in place.")
          : bt("두 캐릭터가 1.3m 간격으로 자연스럽게 마주 보도록 정렬했어요.", "Aligned two characters face-to-face at 1.3m.")
        : bt("정렬하지 못했어요. 두 인물의 위치와 잠금을 확인한 뒤 다시 시도해 주세요.", "Couldn’t align the pair. Check positions and locks, then try again."),
    );
  };

  const handleSceneLayoutAction = (action: UnifiedSceneLayoutAction) => {
    const res = applyUnifiedSceneLayoutAction(h, action, socketBindings);
    setStageNotice(bt(res.summaryKo, res.summaryEn));
  };

  const handleAttachProp = (propModelId: string) => {
    const prop = sceneGraphTree.nodes[propModelId];
    const actorId = selectedCustomModel?.id;
    if (!actorId || !prop?.propAssetId) {
      setStageNotice(bt("인물과 소품을 다시 선택해 주세요.", "Select the character and prop again."));
      return;
    }
    const res = bindStagePropToCharacterSocket(h, prop.propAssetId, actorId, undefined, prop.id);
    if (res.ok) setSocketBindings(prev => ({ ...prev, [res.propModelId]: res.binding }));
    setStageNotice(bt(res.summaryKo, res.summaryEn));
  };

  const handleUploadFiles = async (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.currentTarget.files ?? []);
    event.currentTarget.value = "";
    if (files.length === 0 || typeof h.importMarketplaceModelFiles !== "function") return;
    const ok = await h.importMarketplaceModelFiles(files, {
      status: "owned",
      commercialUse: true,
      attributionRequired: false,
    });
    if (ok) {
      setStageNotice(
        bt(
          `${files.length}개 파일(.glb/.vrm/.skp 등)을 현재 3D 공간에 반입했어요.`,
          `Imported ${files.length} file(s) into the unified 3D stage.`,
        ),
      );
    }
  };

  const handleApplyActingPose = (preset: StudioStageActingPosePreset) => {
    if (!selectedCustomModel || selectedModelJoints.length === 0 || typeof h.updateCustomModelPose !== "function") {
      return;
    }
    const overrides = buildStagePoseJointOverrides(selectedModelJoints, preset);
    if (overrides.length === 0) {
      setStageNotice(
        bt("이 모델에서 표준 인체 관절을 찾지 못했어요.", "No matching humanoid bones found on this model."),
      );
      return;
    }
    if (busy || !applyStageActingPose(h, selectedCustomModel.id, preset, overrides)) {
      setStageNotice(bt("포즈가 바뀌지 않았어요. 현재 값과 잠금을 확인해 주세요.", "Pose unchanged. Check the current value and lock."));
      return;
    }
    setStageNotice(
      bt(`“${preset.labelKo}” 연기 포즈를 적용했어요.`, `Applied "${preset.labelEn}" pose.`),
    );
  };

  const handleResetPose = () => {
    if (!selectedCustomModel || typeof h.updateCustomModelPose !== "function") return;
    if (busy || !applyStagePose(h, selectedCustomModel.id, () => ({ joints: [] }))) {
      setStageNotice(bt("초기화할 포즈가 없거나 인물이 잠겨 있어요.", "There is no pose to reset or the character is locked."));
      return;
    }
    setStageNotice(bt("캐릭터 관절 포즈를 기본 상태로 되돌렸어요.", "Reset character pose to rest state."));
  };

  const handleSelectBoneSlot = (slot: StageHumanoidBoneSlot) => {
    const side = stageArmSide(slot);
    if (!selectedCustomModel || !canEditStageHands(h, selectedCustomModel, side ? [side] : [])) return;
    setSelectedBoneSlot(slot);
    const matched = humanoidSlotMap.get(slot);
    if (matched) h.setPoseJointSelection?.({ modelId: selectedCustomModel.id, key: matched.key });
  };

  const selectedKey = humanoidSlotMap.get(selectedBoneSlot)?.key;
  const rotation = selectedCustomModel?.pose?.joints.find(item => item.jointKey === selectedKey)?.rotationOffset;
  const activeJointEuler: readonly [number, number, number] = rotation ? quaternionToEulerDegrees(rotation) : [0, 0, 0];

  const handleChangeSelectedJointAngle = (axis: 0 | 1 | 2, nextDeg: number) => {
    const side = stageArmSide(selectedBoneSlot);
    if (busy || !selectedCustomModel || !canEditStageHands(h, selectedCustomModel, side ? [side] : [])) return;
    const matched = humanoidSlotMap.get(selectedBoneSlot);
    if (!matched) return;
    const nextEuler: [number, number, number] = [
      axis === 0 ? nextDeg : Math.round(activeJointEuler[0]),
      axis === 1 ? nextDeg : Math.round(activeJointEuler[1]),
      axis === 2 ? nextDeg : Math.round(activeJointEuler[2]),
    ];
    const quat = stageEulerDegreesToQuaternion(nextEuler[0], nextEuler[1], nextEuler[2]);
    if (!applyStagePose(h, selectedCustomModel.id, current => ({
      ...current,
      joints: [...current.joints.filter(item => item.jointKey !== matched.key), { jointKey: matched.key, rotation: quat }],
    }))) setStageNotice(bt("이 관절의 각도가 바뀌지 않았어요.", "This joint angle was not changed."));
    else h.setPoseJointSelection?.({ modelId: selectedCustomModel.id, key: matched.key });
  };

  const handleApplyHeightCm = (cm: number) => {
    if (busy || !selectedCustomModel || h.physicsInteractionLocked || h.isTransforming) return;
    const changed = applySelectedCharacterHeightMeters(h, cm / 100);
    setStageNotice(changed ? null : bt("키를 바꾸지 못했어요. 선택과 잠금, 손에 든 소품과 의자에 맞는 키인지 확인하세요.", "Check the selection, locks, and whether the height fits the held props and seat."));
  };

  const cameraDoc = h.sceneBaseDocument?.camera;
  const currentFov = typeof cameraDoc?.fovDegrees === "number" ? cameraDoc.fovDegrees : 50;
  const twoPointActive = Boolean(h.twoPointPerspectiveActive);
  const lineWidthPx = typeof h.ltLineSettings?.widthPx === "number" ? h.ltLineSettings.widthPx : 1.4;

  if (fullTabsStage === activeStage) {
    return (
      <div data-stage-inspector-full className="flex min-h-0 min-w-0 flex-1 flex-col bg-panel">
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-line bg-raised/60 px-3.5 py-2">
          <span className="text-xs font-semibold text-fg [word-break:keep-all]">
            {bt("전문가 전체 속성 (6탭)", "Full Pro Inspector (6 Tabs)")}
          </span>
          <button
            type="button" ref={inspectorToggle}
            data-testid="unified-stage-return-streamlined-btn"
            onClick={event => switchInspector(null, event.detail)}
            className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-accent bg-accent-soft px-2.5 text-xs font-semibold text-accent transition-colors hover:bg-accent hover:text-on-accent [word-break:keep-all]"
          >
            {bt("통합 간편 인스펙터로 돌아가기", "Back to Unified Inspector")}
          </button>
        </div>
        <div className="flex min-h-0 flex-1">
          <StudioBg3dEditorSidebar h={h as unknown as StudioBg3dEditorHostBag} experienceMode="pro" />
        </div>
      </div>
    );
  }

  return (
    <aside
      aria-label={bt("통합 3D 스테이지 속성 패널", "Unified 3D Stage Inspector")}
      data-testid="studio-unified-stage-inspector"
      data-active-stage={activeStage}
      className="flex min-h-0 min-w-0 w-full flex-1 flex-col border-t border-line bg-panel lg:border-l lg:border-t-0"
    >
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept=".glb,.gltf,.vrm,.skp,.obj,.fbx,.dae,.stl,.ply,.3ds"
        className="sr-only"
        onChange={(event) => void handleUploadFiles(event)}
      />

      {/* 1. 4단계 통합 흐름 탭 (공간 -> 캐릭터·포즈 -> 카메라·조명 -> 선화·굽기) */}
      <nav
        aria-label={bt("3D 스테이지 4단계 작업 흐름", "4-stage 3D workflow")}
        className="grid shrink-0 grid-cols-4 gap-1 border-b border-line bg-panel px-2.5 py-2"
      >
        {STAGE_NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeStage === item.id;
          return (
            <button
              key={item.id}
              type="button"
              aria-pressed={active}
              data-testid={`unified-inspector-stage-${item.id}`}
              onClick={() => onSelectStage(item.id)}
              className={cn(
                "flex min-h-11 flex-col items-center justify-center gap-0.5 rounded-lg border px-1.5 py-1 text-center transition-colors [word-break:keep-all]",
                active
                  ? "border-accent bg-accent-soft text-accent font-bold"
                  : "border-transparent bg-card/70 text-fg-2 hover:border-line hover:bg-raised hover:text-fg font-medium",
              )}
            >
              <span className="inline-flex items-center gap-1 text-xs leading-tight">
                <Icon size={12} aria-hidden />
                <span className="tabular-nums">{item.step}</span>
              </span>
              <span className="truncate text-xs leading-tight">{bt(item.ko, item.en)}</span>
            </button>
          );
        })}
      </nav>

      {/* 2. 상시 컨텍스트 선택·기즈모 바 (배경이든 캐릭터든 동일한 조작 체계) */}
      <div className="shrink-0 border-b border-line bg-panel px-3.5 py-2.5">
        <div className="flex items-center justify-between gap-2">
          <p className="min-w-0 truncate text-xs font-semibold text-fg">
            {selectedLabel
              ? selectedLabel
              : bt("선택된 항목 없음 · 화면에서 클릭하세요", "Nothing selected · Click an object in 3D")}
          </p>
          <span className="shrink-0 text-xs tabular-nums text-fg-3">
            {bt(
              `배경 ${primitives.length} · 인물/모델 ${customModels.length + sharedCharacters.length}`,
              `Stage ${primitives.length} · Cast ${customModels.length + sharedCharacters.length}`,
            )}
          </span>
        </div>

        <div className="mt-2 flex items-stretch gap-1">
          <div className="grid min-w-0 flex-1 grid-cols-3 gap-1" role="group" aria-label={bt("3D 변형 도구", "3D transform mode")}>
            {([
              { id: "translate", ko: "이동 (W)", en: "Move (W)", icon: Move3d },
              { id: "rotate", ko: "회전 (E)", en: "Rotate (E)", icon: Rotate3d },
              { id: "scale", ko: "크기 (R)", en: "Scale (R)", icon: Scaling },
            ] as const).map((tool) => {
              const Icon = tool.icon;
              const active = h.transformMode === tool.id;
              return (
                <button
                  key={tool.id}
                  type="button"
                  aria-pressed={active}
                  disabled={busy}
                  onClick={() => h.setTransformMode?.(tool.id)}
                  className={cn(
                    "inline-flex min-h-11 items-center justify-center gap-1 rounded-lg border px-1 text-xs font-semibold transition-colors [word-break:keep-all]",
                    active
                      ? "border-accent bg-accent-soft text-accent"
                      : "border-line bg-card text-fg-2 hover:bg-raised hover:text-fg",
                  )}
                >
                  <Icon size={13} aria-hidden className="stage-transform-icon" />
                  {bt(tool.ko, tool.en)}
                </button>
              );
            })}
          </div>
          <button
            type="button" ref={inspectorToggle} data-testid="unified-stage-open-full-pro-tabs"
            title={bt("세부 전문가 도구 전체 열기 (방 빌더·물리·IK·6패스)", "Open Full Pro Controls (Room Builder, IK, Physics, 6-Pass)")}
            aria-label={bt("세부 도구 열기", "Open full controls")}
            onClick={event => {
              if (activeStage === "build") h.handlePanelTabChange?.("templates");
              else if (activeStage === "pose") h.handlePanelTabChange?.("shapes");
              else if (activeStage === "shot") h.handlePanelTabChange?.("view");
              else h.handlePanelTabChange?.("lt");
              switchInspector(activeStage, event.detail);
            }}
            className="flex min-h-11 min-w-11 shrink-0 flex-col items-center justify-center gap-0.5 rounded-lg border border-line bg-card px-1 text-xs font-semibold text-fg-2 hover:border-accent hover:text-fg"
          >
            <SlidersHorizontal size={14} className="text-accent" aria-hidden />
            {bt("세부", "Tools")}
          </button>
        </div>

        {hasAnySelection ? (
          <div className="mt-1.5 flex flex-wrap items-center gap-1">
            <button
              type="button"
              disabled={busy || Boolean(h.groundSelectionDisabledReason)}
              title={h.groundSelectionDisabledReason ?? bt("발밑 바닥에 맞추기 (X)", "Snap to floor (X)")}
              onClick={() => setStageNotice(describeStudioBg3dGroundResult(h.groundSelectedEntity?.()))}
              className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-line bg-card px-2.5 text-xs font-medium text-fg-2 hover:bg-raised hover:text-fg disabled:opacity-45 [word-break:keep-all]"
            >
              <MoveDown size={12} aria-hidden />
              {bt(STUDIO_3D_ACTION_LABELS.groundToFloor, "Ground (X)")}
            </button>
            <button
              type="button"
              aria-pressed={Boolean(h.surfaceSnapArmed)}
              disabled={busy || Boolean(h.surfaceSnapDisabledReason)}
              title={h.surfaceSnapDisabledReason ?? bt("책상·의자·계단 표면에 클릭해 올리기", "Snap onto furniture or floor surface")}
              onClick={() => h.toggleSurfaceSnap?.()}
              className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-line bg-card px-2.5 text-xs font-medium text-fg-2 hover:bg-raised hover:text-fg aria-pressed:border-accent aria-pressed:bg-accent-soft aria-pressed:text-accent disabled:opacity-45 [word-break:keep-all]"
            >
              <Magnet size={12} aria-hidden />
              {bt("표면 스냅", "Surface Snap")}
            </button>
            <button
              type="button"
              disabled={busy || Boolean(h.focusSelectionDisabledReason)}
              title={h.focusSelectionDisabledReason ?? bt("선택한 항목으로 카메라 초점 이동", "Focus camera on selection")}
              onClick={() => h.focusSelectedEntity?.()}
              className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-line bg-card px-2.5 text-xs font-medium text-fg-2 hover:bg-raised hover:text-fg disabled:opacity-45 [word-break:keep-all]"
            >
              <Focus size={12} aria-hidden />
              {bt("초점", "Focus")}
            </button>
            {selectedIds.size > 0 ? (
              <>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => h.duplicateSelected?.()}
                  className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-line bg-card px-2 text-xs font-medium text-fg-2 hover:bg-raised hover:text-fg disabled:opacity-45"
                  aria-label={bt("선택 항목 복제", "Duplicate selected")}
                >
                  <Copy size={12} aria-hidden />
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => h.deleteSelected?.()}
                  className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-line bg-card px-2 text-xs font-medium text-fg-2 hover:border-bad/50 hover:text-bad disabled:opacity-45"
                  aria-label={bt("선택 항목 삭제", "Delete selected")}
                >
                  <Trash2 size={12} aria-hidden />
                </button>
              </>
            ) : null}
          </div>
        ) : null}
      </div>

      {/* 3. 단계별 본문 스크롤 영역 (중첩 카드 없이 1px 헤어라인 섹션으로 정돈) */}
      <div data-stage-inspector-body className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        {stageNotice ? (
          <p
            role="status"
            aria-live="polite"
            data-testid="unified-stage-inspector-notice"
            className="border-b border-line bg-accent-soft/45 px-3.5 py-2 text-xs font-medium text-accent [word-break:keep-all]"
          >
            {stageNotice}
          </p>
        ) : null}

        {spawningActorId ? (
          <div role="status" className="flex items-center gap-2 border-b border-line bg-raised px-3.5 py-2.5 text-xs font-medium text-fg-2">
            <Loader2 size={14} className="animate-spin text-accent" aria-hidden />
            <span>{bt("3D 공간에 에셋을 불러와 배치하고 있어요…", "Loading asset into the 3D stage…")}</span>
          </div>
        ) : null}

        {/* ==================== STAGE 1: 공간·배치 ==================== */}
        {activeStage === "build" ? (
          <>
            {h.importMarketplaceModelFiles && (
              <div className="grid gap-4 border-b border-line px-3.5 py-3">
                <StudioStageTabletopTools h={h} busy={busy} onAdd={handleAddModels} />
                <StudioWebtoonStageLibrary h={h} busy={busy} goal="background" onAdd={handleAddModels} />
                <StudioWebtoonStageLibrary h={h} busy={busy} goal="props" onAdd={handleAddModels} />
              </div>
            )}
            <details data-testid="unified-scene-graph-drawer" className="border-b border-line bg-card/60">
              <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-2 px-3.5 py-2 text-xs font-bold text-fg hover:bg-raised/60 [word-break:keep-all]">
                <span>{bt("통합 3D 씬 그래프 · 원클릭 공간 정렬", "Unified 3D Scene Graph · Auto Layout")}</span>
                <span className="tabular-nums text-xs font-semibold text-accent">
                  {bt(`배경 ${sceneGraphTree.environmentIds.length} · 인물 ${sceneGraphTree.characterIds.length} · 소품 ${sceneGraphTree.propIds.length}`, `Env ${sceneGraphTree.environmentIds.length} · Cast ${sceneGraphTree.characterIds.length} · Prop ${sceneGraphTree.propIds.length}`)}
                </span>
              </summary>
              <div className="space-y-2 border-t border-line px-3.5 py-2.5">
                <div className="grid grid-cols-2 gap-1.5">
                  {([
                    { id: "ground-floor", ko: "모두 바닥에 맞추기", en: "Ground all" },
                    { id: "side-by-side", ko: "나란히 정렬", en: "Side-by-Side" },
                    { id: "face-each-other", ko: "마주 보기", en: "Face Each Other" },
                    { id: "bounding-separation", ko: "겹침 충돌 띄우기", en: "Separate Bounds" },
                    { id: "camera-fit", ko: "카메라 프레임 맞춤", en: "Fit Camera" },
                  ] as const).map((act) => (
                    <button key={act.id} type="button" disabled={busy} data-testid={`scene-graph-action-${act.id}`} onClick={() => handleSceneLayoutAction(act.id)} className="min-h-11 rounded-lg border border-line bg-panel px-2 text-xs font-semibold text-fg-2 transition-colors hover:border-accent/55 hover:text-fg disabled:opacity-45 [word-break:keep-all]">
                      {bt(act.ko, act.en)}
                    </button>
                  ))}
                </div>
                <p data-testid="unified-scene-graph-overlap" className="text-xs tabular-nums text-fg-3">
                  {bt(`겹칠 수 있는 배치 ${sceneGraphTree.overlapCount}건 · 연결한 소품 ${attachedActorIds.length}개`, `Potential overlaps ${sceneGraphTree.overlapCount} · Linked props ${attachedActorIds.length}`)}
                </p>
              </div>
            </details>
            <StudioUnifiedStageBuildSection
              h={h}
              busy={busy}
              onNotice={(msg) => setStageNotice(msg)}
              onSpawnProp={handleSpawnCatalogEntry}
              onSpawnBundle={handleAddModels}
              onOpenFilePicker={() => fileInputRef.current?.click()}
            />
          </>
        ) : null}

        {/* ==================== STAGE 2: 캐릭터·포즈 ==================== */}
        {activeStage === "pose" ? (
          <>
            <div className="px-3.5">
              <Bg3dCharacterHandoffNotice busy={busy} />
              <StudioStageCharacterCapture h={h} busy={busy} />
              <StudioWebtoonStageLibrary h={h} busy={busy} goal="character" onAdd={handleAddModels} />
            </div>
            <StudioUnifiedStageCastSection
            key={selectedCustomModel?.id}
            dialoguePair={dialoguePair}
            h={h}
            busy={busy}
            controlIdPrefix={controlIdPrefix}
            totalCastCount={totalCastCount}
            sceneCastModels={sceneCastModels}
            sharedCharacters={sharedCharacters}
            selectedIds={selectedIds}
            selectedSharedCharacter={selectedSharedCharacter}
            selectedCustomModel={selectedCustomModel}
            selectedModelJoints={selectedModelJoints}
            selectedModelMorphTargets={selectedModelMorphTargets}
            humanoidSlotMap={humanoidSlotMap}
            activeJointEuler={activeJointEuler}
            characterSubMode={characterSubMode}
            onCharacterSubModeChange={setCharacterSubMode}
            onApplyHeightCm={handleApplyHeightCm}
            onApplyActingPose={handleApplyActingPose}
            onResetPose={handleResetPose}
            selectedBoneSlot={selectedBoneSlot} onSelectBoneSlot={handleSelectBoneSlot}
            onChangeJointAngle={handleChangeSelectedJointAngle}
            castTab={castTab} onCastTabChange={setCastTab}
            onRecast={models => void handleAddModels(bt("새 배역", "New character"), models)}
            onSpawnDuo={() => void handleSpawnDuo()}
            onFaceEachOther={handleFaceEachOther}
            onOpenFilePicker={() => fileInputRef.current?.click()}
            onSpawnCatalogEntry={(entry) => void handleSpawnCatalogEntry(entry)}
            socketProps={socketProps}
            attachedActorIds={attachedActorIds}
            onAttachProp={handleAttachProp}
            onChooseProps={() => onSelectStage("build")}
            onNotice={(msg) => setStageNotice(msg)}
          />
          <StudioUnifiedStageRigAndCroquisSection
            key={`rig-${selectedCustomModel?.id ?? ""}`}
            h={h}
            busy={busy}
            onNotice={(msg) => setStageNotice(msg)}
          />
          </>
        ) : null}

        {/* ==================== STAGE 3: 카메라·조명 ==================== */}
        {activeStage === "shot" ? (
          <StudioUnifiedStageShotSection
            h={h}
            dialoguePair={dialoguePair}
            busy={busy}
            currentFov={currentFov}
            twoPointActive={twoPointActive}
            wallCutawayConfig={wallCutawayConfig}
            onToggleWallCutaway={onToggleWallCutaway}
            activeAtmosphereId={activeAtmosphereId}
            onApplyAtmosphere={onApplyAtmosphere}
          />
        ) : null}

        {/* ==================== STAGE 4: 선화·원고 굽기 ==================== */}
        {activeStage === "ink" ? (
          <StudioUnifiedStageInkSection
            h={h}
            sceneCastModels={sceneCastModels}
            busy={busy}
            lineWidthPx={lineWidthPx}
            controlIdPrefix={controlIdPrefix}
            onBakeToManuscriptCut={onBakeToManuscriptCut}
          />
        ) : null}

      </div>

      {/* 하단 고정 액션 푸터 (투명 배경 토글 + 원고 컷 삽입/업데이트 + WebGL 복구 배너) */}
      <StudioBg3dActionFooter
        webglContextState={webglContextState}
        onChooseSixPass={(enabled) => h.updateSixPassLt?.(enabled ? DEFAULT_STUDIO_BG3D_SIX_PASS_LT_SETTINGS : null)}
        outputFormatLocked={h.operation === "update" && Boolean(h.initialScene?.output?.sixPassLt)}
        sixPassUnavailableReason={h.sixPassLtUnavailableReason}
        frozenCut={h.frozenCut}
        sixPass={Boolean(h.sceneBaseDocument?.output?.sixPassLt)}
        teamCut={Boolean(h.cutWorkId && h.frozenCut)}
        sceneRecoveryError={h.sceneRecoveryError ?? null}
        hasCloneFailure={Boolean(h.hasCloneFailure)}
        isRestoringScene={Boolean((h.isRestoringScene || h.readinessState?.phase === "initializing") && h.engineRuntime?.plan?.status === "available")}
        hasPendingClone={Boolean(h.hasPendingClone)}
        hasPendingSharedCharacter={Boolean(h.hasPendingSharedCharacter)}
        hasFilledOutput={Boolean(h.hasFilledOutput)}
        onEnableFilledOutput={() => {
          h.updateLtToneSettings?.({ mode: "flat", type: "color", opacity: 1 });
          h.setLtEditorSection?.("tone");
        }}
        sharedStageUpdateBlockedReason={h.sharedStageUpdateBlockedReason ?? null}
        onOpenSharedStage={() => onSelectStage("pose")}
        error={h.error ?? null}
        outputUnavailableReason={
          h.placementActive
            ? bt(
                "장면에서 배치를 확정하거나 배치 도구에서 취소한 뒤 계속하세요.",
                "Finish the placement in the scene or cancel it first.",
              )
            : h.sixPassLtInsertUnavailableReason
        }
        saveNotice={h.librarySaveNotice ?? null}
        isCapturing={Boolean(h.isCapturing)}
        deletingModelInProgress={h.deletingModelId !== null && h.deletingModelId !== undefined}
        saveDisabled={
          (primitives.length === 0 && customModels.length === 0)
          || Boolean(h.isCapturing)
          || Boolean(h.placementActive)
          || Boolean(h.insertBlocked)
          || Boolean(h.immersiveSceneActive)
        }
        onClose={h.requestUserClose ?? (() => undefined)}
        onSave={h.handleSaveToLibrary ?? (() => undefined)}
        insertDisabled={
          (primitives.length === 0
            && customModels.length === 0
            && (h.sharedCharacterCaptureElementIds?.length ?? 0) === 0
            && !h.mayApplyEmptySharedStageMutation)
          || Boolean(h.isCapturing)
          || Boolean(h.placementActive)
          || Boolean(h.insertBlocked)
          || Boolean(h.immersiveSceneActive)
          || (h.sharedStageUpdateBlockedReason !== null && h.sharedStageUpdateBlockedReason !== undefined)
          || Boolean(h.sixPassLtInsertUnavailableReason)
        }
        onInsert={h.handleInsert ?? (() => undefined)}
        operation={h.operation ?? "insert"}
        mutationKind={h.sharedStageMutationKind ?? "background-only"}
        materializationKind={h.sharedStageMaterializationKind ?? "editable-lt-bundle"}
        captureElementCount={h.sharedCharacterCaptureElementIds?.length ?? 0}
        toneOutputType={h.ltToneSettings?.type ?? "color"}
        transparentInsert={Boolean(h.transparentInsert)}
        onTransparentInsertChange={h.updateBackgroundTransparency}
        simpleMode={false}
      />
    </aside>
  );
}
