"use no memo";
/**
 * 단일 통합 3D 스테이지 컨텍스트 인스펙터 (`StudioUnifiedStageInspector`).
 *
 * 기존 6개 탭에 수백 개 옵션을 한꺼번에 노출하던 구조를 Delete-Demote-Defer 및
 * Progressive Disclosure 원칙으로 재설계하여, 현재 작업 단계(1 공간·배치 -> 2 캐릭터·포즈 ->
 * 3 카메라·조명 -> 4 선화·컷 굽기)와 선택된 객체에 꼭 필요한 조작만 평면(1px 헤어라인)으로 제시한다.
 * 고급 전문가 제어(방 빌더·물리·IK·6패스 등)는 하단 프로 디스클로저로 손실 없이 접근할 수 있다.
 */

import {
  ChevronDown,
  Copy,
  Focus,
  Loader2,
  Magnet,
  Move3d,
  MoveDown,
  Rotate3d,
  Scaling,
  SlidersHorizontal,
  Trash2,
  Upload,
} from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState, type ChangeEvent } from "react";

import { STUDIO_3D_ACTION_LABELS } from "../studio-3d-ui/studio-3d-terminology";
import { DEFAULT_STUDIO_BG3D_SIX_PASS_LT_SETTINGS } from "../contracts/studio-bg3d-six-pass-settings";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

import { Bg3dCharacterHandoffNotice } from "./Bg3dCharacterHandoffNotice";
import { StudioBg3dActionFooter } from "./StudioBg3dActionFooter";
import { useStudioBg3dWebglContextState } from "./useStudioBg3dWebglContextState";
import { StudioBg3dEditorSidebar } from "./StudioBg3dEditorSidebar";
import {
  placeCharacterShaperHandoffOnBg3dHost,
  readPendingCharacterShaperHandoff,
  type Bg3dCharacterHandoffSnapshot,
} from "./studio-bg3d-character-handoff";
import {
  fetchStudioBg3dEssentialGlbAsFile,
  findStudioBg3dEssentialAsset,
} from "./studio-bg3d-essential-pose-prop-catalog";
import { StudioUnifiedStageInkSection, StudioUnifiedStageShotSection } from "./StudioUnifiedStageCameraAndInkSections";
import { StudioUnifiedStageCastSection } from "./StudioUnifiedStageCastSection";
import {
  STAGE_NAV_ITEMS,
  QUICK_ROOM_TEMPLATES,
  type StudioUnifiedStageInspectorProps,
} from "./studio-unified-stage-inspector-types";
import {
  STUDIO_STAGE_QUICK_PROP_CATALOG,
  type StudioStageActorCatalogEntry,
} from "./studio-stage-actor-catalog";
import {
  applySelectedCharacterHeightMeters,
  arrangeCharactersFaceToFaceOnHost,
  spawnDialogueDuoOnHost,
  spawnStageActorOnHost,
} from "./studio-stage-actor-spawner";
import {
  buildStageExpressionMorphWeights,
  buildStagePoseJointOverrides,
  resolveStageHumanoidJointMap,
  stageEulerDegreesToQuaternion,
  type StageHumanoidBoneSlot,
  type StageJointDescriptorLike,
  type StudioStageActingPosePreset,
  type StudioStageExpressionPreset,
} from "./studio-stage-pose-presets";

export type { StudioUnifiedStageInspectorProps };

export function StudioUnifiedStageInspector({
  h,
  activeStage,
  onSelectStage,
  wallCutawayConfig,
  onToggleWallCutaway,
  activeAtmosphereId,
  onApplyAtmosphere,
  onBakeToManuscriptCut,
}: StudioUnifiedStageInspectorProps) {
  const bt = useBilingual("StudioUnifiedStageInspector");
  const webglContextState = useStudioBg3dWebglContextState();
  const controlIdPrefix = useId();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [spawningActorId, setSpawningActorId] = useState<string | null>(null);
  const [castTab, setCastTab] = useState<"vrm" | "mannequin">("vrm");
  const [characterSubMode, setCharacterSubMode] = useState<"arrange" | "pose">("pose");
  const [selectedBoneSlot, setSelectedBoneSlot] = useState<StageHumanoidBoneSlot>("head");
  const [activePosePresetId, setActivePosePresetId] = useState<string | null>(null);
  const [activeExpressionId, setActiveExpressionId] = useState<string>("neutral");
  const [heightDraftCm, setHeightDraftCm] = useState<number>(170);
  const [stageNotice, setStageNotice] = useState<string | null>(null);
  const [proFullTabsOpen, setProFullTabsOpen] = useState(false);
  const [pendingHandoff, setPendingHandoff] = useState<Bg3dCharacterHandoffSnapshot | null>(() => readPendingCharacterShaperHandoff());

  useEffect(() => {
    if (activeStage === "pose") {
      setPendingHandoff(readPendingCharacterShaperHandoff());
    }
  }, [activeStage]);

  const primitives = h.primitives ?? [];
  const rawCustomModels = h.customModels;
  const customModels = useMemo(() => rawCustomModels ?? [], [rawCustomModels]);
  const sharedCharacters = h.sharedCharacters ?? [];
  const selectedIds: ReadonlySet<string> = h.selectedIds ?? new Set();
  const selectedCustomModel = h.selectedCustomModel ?? null;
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

  const sceneCastModels = useMemo(
    () =>
      customModels.filter((model) => {
        const cls = model.modelId ? classifications.get(model.modelId) : undefined;
        if (cls === "character" || cls === "creature") return true;
        return /루미|에리카|로버트|시온|로즈|오리온|인형|포즈|캐릭터|vrm|pose|character|avatar/iu.test(
          model.name ?? "",
        );
      }),
    [classifications, customModels],
  );

  const totalCastCount = sceneCastModels.length + sharedCharacters.length;
  const hasAnySelection = selectedIds.size > 0 || Boolean(selectedSharedCharacter);
  const selectedLabel = selectedSharedCharacter
    ? `${selectedSharedCharacter.label} (${bt("원고 연결 캐릭터", "Linked VRM")})`
    : selectedCustomModel
      ? `${selectedCustomModel.name || bt("3D 모델", "3D Model")}${
          selectedModelJoints.length > 0
            ? ` · ${bt(`관절 ${selectedModelJoints.length}개`, `${selectedModelJoints.length} joints`)}`
            : ""
        }`
      : selectedPrimitive
        ? selectedPrimitive.name || bt("공간 도형", "Stage Shape")
        : null;

  const handleSpawnCatalogEntry = async (entry: StudioStageActorCatalogEntry) => {
    if (busy) return;
    setSpawningActorId(entry.id);
    setStageNotice(null);
    try {
      const placed = await spawnStageActorOnHost(h, entry);
      if (placed) {
        setStageNotice(
          bt(
            `“${entry.labelKo}”을(를) 현재 3D 공간 바닥(Y=0)에 배치했어요. 화면에서 바로 옮기거나 포즈를 바꾸세요.`,
            `Placed "${entry.labelEn}" on the 3D stage floor (Y=0).`,
          ),
        );
        if (entry.defaultHeightMeters) {
          setHeightDraftCm(Math.round(entry.defaultHeightMeters * 100));
        }
      } else {
        setStageNotice(
          bt("모델을 배치하지 못했어요. 잠시 후 다시 시도해 주세요.", "Could not place the asset into the scene."),
        );
      }
    } catch {
      setStageNotice(
        bt("3D 에셋 파일을 불러오지 못했어요. 네트워크나 파일 상태를 확인해 주세요.", "Failed to load the 3D asset file."),
      );
    } finally {
      setSpawningActorId(null);
    }
  };

  const handleSpawnDuo = async () => {
    if (busy) return;
    setSpawningActorId("duo");
    setStageNotice(null);
    try {
      const ok = await spawnDialogueDuoOnHost(h);
      if (ok) {
        setStageNotice(
          bt(
            "대화 투샷 2인 캐릭터를 1.3m 간격으로 마주 보게 배치했어요.",
            "Spawned two characters facing each other at 1.3m dialogue distance.",
          ),
        );
      }
    } finally {
      setSpawningActorId(null);
    }
  };

  const handleFaceEachOther = () => {
    const aligned = arrangeCharactersFaceToFaceOnHost(h, 1.3);
    setStageNotice(
      aligned
        ? bt("두 캐릭터가 1.3m 간격으로 자연스럽게 마주 보도록 정렬했어요.", "Aligned two characters face-to-face at 1.3m.")
        : bt("마주 보게 정렬하려면 공간에 최소 2명의 캐릭터가 있어야 해요.", "Place at least 2 characters in the stage first."),
    );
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
    h.updateCustomModelPose(selectedCustomModel.id, () => ({ joints: overrides }));
    setActivePosePresetId(preset.id);
    setStageNotice(
      bt(`“${preset.labelKo}” 연기 포즈를 적용했어요.`, `Applied "${preset.labelEn}" pose.`),
    );
  };

  const handleResetPose = () => {
    if (!selectedCustomModel || typeof h.updateCustomModelPose !== "function") return;
    h.updateCustomModelPose(selectedCustomModel.id, () => ({ joints: [] }));
    setActivePosePresetId(null);
    setStageNotice(bt("캐릭터 관절 포즈를 기본 상태로 되돌렸어요.", "Reset character pose to rest state."));
  };

  const handlePlaceHandedOffCharacter = async () => {
    if (busy || !pendingHandoff) return;
    setSpawningActorId("shaper-handoff");
    setStageNotice(null);
    try {
      const neutralPose = findStudioBg3dEssentialAsset("pose-neutral-3d");
      await placeCharacterShaperHandoffOnBg3dHost({
        importMarketplaceModelFiles: h.importMarketplaceModelFiles,
        addPrimitive: (kind) => {
          h.addPrimitive?.(kind);
        },
        applyWebtoonAtmospherePreset: h.applyWebtoonAtmospherePreset,
        setLineArtPreview: (enabled) => h.setLineArtPreview?.(enabled),
        loadPoseFile: () => (neutralPose ? fetchStudioBg3dEssentialGlbAsFile(neutralPose) : Promise.resolve(null)),
        pendingHandoff,
        onApplyHeightMeters: (meters) => {
          applySelectedCharacterHeightMeters(h, meters);
        },
      });
      setHeightDraftCm(Math.round(pendingHandoff.metricHeightMeters * 100));
      setStageNotice(
        bt(
          `“${pendingHandoff.labelKo}” 캐릭터를 3D 무대 바닥에 배치했어요 (${pendingHandoff.metricHeightMeters.toFixed(2)}m · ${pendingHandoff.headRatio.toFixed(1)}등신).`,
          `Placed "${pendingHandoff.labelKo}" on stage (${pendingHandoff.metricHeightMeters.toFixed(2)}m).`,
        ),
      );
      setPendingHandoff(null);
    } finally {
      setSpawningActorId(null);
    }
  };

  const handleSelectBoneSlot = (slot: StageHumanoidBoneSlot) => {
    setSelectedBoneSlot(slot);
    const matched = humanoidSlotMap.get(slot);
    if (matched && selectedCustomModel && typeof h.setPoseJointSelection === "function") {
      h.setPoseJointSelection({ modelId: selectedCustomModel.id, key: matched.key });
    }
  };

  const activeJointEuler: readonly [number, number, number] = h.selectedPoseEulerDegrees ?? [0, 0, 0];

  const handleChangeSelectedJointAngle = (axis: 0 | 1 | 2, nextDeg: number) => {
    if (!selectedCustomModel) return;
    const matched = humanoidSlotMap.get(selectedBoneSlot);
    if (!matched) return;
    const nextEuler: [number, number, number] = [
      axis === 0 ? nextDeg : Math.round(activeJointEuler[0]),
      axis === 1 ? nextDeg : Math.round(activeJointEuler[1]),
      axis === 2 ? nextDeg : Math.round(activeJointEuler[2]),
    ];
    const quat = stageEulerDegreesToQuaternion(nextEuler[0], nextEuler[1], nextEuler[2]);
    if (typeof h.setPoseJointSelection === "function") {
      h.setPoseJointSelection({ modelId: selectedCustomModel.id, key: matched.key });
    }
    if (typeof h.updateCustomModelPose === "function") {
      h.updateCustomModelPose(selectedCustomModel.id, (current) => {
        const rest = (current?.joints ?? []).filter((item) => item.jointKey !== matched.key);
        return {
          ...current,
          joints: [...rest, { jointKey: matched.key, rotation: quat }],
        };
      });
    }
  };

  const handleApplyExpression = (preset: StudioStageExpressionPreset) => {
    if (!selectedCustomModel || typeof h.updateCustomModelMorph !== "function") return;
    const weights = buildStageExpressionMorphWeights(selectedModelMorphTargets, preset);
    h.updateCustomModelMorph(selectedCustomModel.id, () => ({ weights }));
    setActiveExpressionId(preset.id);
  };

  const handleApplyHeightCm = (cm: number) => {
    setHeightDraftCm(cm);
    applySelectedCharacterHeightMeters(h, cm / 100);
  };

  const cameraDoc = h.sceneBaseDocument?.camera;
  const currentFov = typeof cameraDoc?.fovDegrees === "number" ? cameraDoc.fovDegrees : 50;
  const twoPointActive = Boolean(h.twoPointPerspectiveActive);
  const lineWidthPx = typeof h.ltLineSettings?.widthPx === "number" ? h.ltLineSettings.widthPx : 1.4;

  if (proFullTabsOpen) {
    return (
      <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-panel">
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-line bg-raised/60 px-3.5 py-2">
          <span className="text-xs font-semibold text-fg [word-break:keep-all]">
            {bt("전문가 전체 속성 (6탭)", "Full Pro Inspector (6 Tabs)")}
          </span>
          <button
            type="button"
            data-testid="unified-stage-return-streamlined-btn"
            onClick={() => setProFullTabsOpen(false)}
            className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-accent bg-accent-soft px-2.5 text-xs font-semibold text-accent transition-colors hover:bg-accent hover:text-on-accent [word-break:keep-all]"
          >
            {bt("통합 간편 인스펙터로 돌아가기", "Back to Unified Inspector")}
          </button>
        </div>
        <div className="flex min-h-0 flex-1">
          <StudioBg3dEditorSidebar h={h} experienceMode="pro" />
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
              <span className="inline-flex items-center gap-1 text-[11px] leading-tight">
                <Icon size={12} aria-hidden />
                <span className="tabular-nums">{item.step}</span>
              </span>
              <span className="truncate text-[11px] leading-tight">{bt(item.ko, item.en)}</span>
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
          <span className="shrink-0 text-[11px] tabular-nums text-fg-3">
            {bt(
              `배경 ${primitives.length} · 인물/모델 ${customModels.length + sharedCharacters.length}`,
              `Stage ${primitives.length} · Cast ${customModels.length + sharedCharacters.length}`,
            )}
          </span>
        </div>

        <div className="mt-2 grid grid-cols-3 gap-1" role="group" aria-label={bt("3D 변형 도구", "3D transform mode")}>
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
                  "inline-flex min-h-9 items-center justify-center gap-1 rounded-lg border px-2 text-xs font-semibold transition-colors [word-break:keep-all]",
                  active
                    ? "border-accent bg-accent-soft text-accent"
                    : "border-line bg-card text-fg-2 hover:bg-raised hover:text-fg",
                )}
              >
                <Icon size={13} aria-hidden />
                {bt(tool.ko, tool.en)}
              </button>
            );
          })}
        </div>

        {hasAnySelection ? (
          <div className="mt-1.5 flex flex-wrap items-center gap-1">
            <button
              type="button"
              disabled={busy || Boolean(h.groundSelectionDisabledReason)}
              title={h.groundSelectionDisabledReason ?? bt("바닥(Y=0)에 즉시 착지 (단축키 X)", "Snap to floor (X)")}
              onClick={() => h.groundSelectedEntity?.()}
              className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-line bg-card px-2.5 text-xs font-medium text-fg-2 hover:bg-raised hover:text-fg disabled:opacity-45 [word-break:keep-all]"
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
              className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-line bg-card px-2.5 text-xs font-medium text-fg-2 hover:bg-raised hover:text-fg aria-pressed:border-accent aria-pressed:bg-accent-soft aria-pressed:text-accent disabled:opacity-45 [word-break:keep-all]"
            >
              <Magnet size={12} aria-hidden />
              {bt("표면 스냅", "Surface Snap")}
            </button>
            <button
              type="button"
              disabled={busy || Boolean(h.focusSelectionDisabledReason)}
              title={h.focusSelectionDisabledReason ?? bt("선택한 항목으로 카메라 초점 이동", "Focus camera on selection")}
              onClick={() => h.focusSelectedEntity?.()}
              className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-line bg-card px-2.5 text-xs font-medium text-fg-2 hover:bg-raised hover:text-fg disabled:opacity-45 [word-break:keep-all]"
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
                  className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-line bg-card px-2 text-xs font-medium text-fg-2 hover:bg-raised hover:text-fg disabled:opacity-45"
                  aria-label={bt("선택 항목 복제", "Duplicate selected")}
                >
                  <Copy size={12} aria-hidden />
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => h.deleteSelected?.()}
                  className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-line bg-card px-2 text-xs font-medium text-fg-2 hover:border-bad/50 hover:text-bad disabled:opacity-45"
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
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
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
          <div className="divide-y divide-line">
            <section className="px-3.5 py-3.5" aria-labelledby="unified-stage-rooms-heading">
              <div className="mb-2 flex items-center justify-between gap-2">
                <h3 id="unified-stage-rooms-heading" className="text-xs font-bold text-fg [word-break:keep-all]">
                  {bt("배경 공간 세트 바로 놓기", "Quick Stage Environments")}
                </h3>
                <span className="text-[11px] text-fg-3">{bt("인물·소품 유지", "Keeps cast")}</span>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {QUICK_ROOM_TEMPLATES.map((room) => (
                  <button
                    key={room.id}
                    type="button"
                    disabled={busy}
                    data-testid={`unified-room-preset-${room.id}`}
                    onClick={() => {
                      const created = h.addSceneTemplate?.(room.id);
                      if (created) {
                        setStageNotice(
                          bt(
                            `“${room.ko}” 배경을 세팅했어요. 이제 2단계(캐릭터·포즈)에서 인물을 같은 공간에 올려보세요.`,
                            `Loaded "${room.en}". Switch to Step 2 to place characters in the same space.`,
                          ),
                        );
                      }
                    }}
                    className="flex min-h-11 flex-col items-start justify-center rounded-lg border border-line bg-card px-2.5 py-2 text-left transition-colors hover:border-accent/55 hover:bg-raised disabled:opacity-45 [word-break:keep-all]"
                  >
                    <span className="text-xs font-semibold text-fg">{bt(room.ko, room.en)}</span>
                    <span className="text-[11px] text-fg-3">{bt(room.metaKo, room.metaEn)}</span>
                  </button>
                ))}
              </div>
            </section>

            <section className="px-3.5 py-3.5" aria-labelledby="unified-stage-props-heading">
              <div className="mb-2 flex items-center justify-between gap-2">
                <h3 id="unified-stage-props-heading" className="text-xs font-bold text-fg [word-break:keep-all]">
                  {bt("캐릭터 연동 가구·소품 추가", "Interactive Furniture & Props")}
                </h3>
                <span className="text-[11px] text-fg-3">{bt("바닥 스냅", "Floor snap")}</span>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {STUDIO_STAGE_QUICK_PROP_CATALOG.map((prop) => (
                  <button
                    key={prop.id}
                    type="button"
                    disabled={busy}
                    data-testid={`unified-prop-item-${prop.id}`}
                    onClick={() => void handleSpawnCatalogEntry(prop)}
                    className="flex min-h-11 flex-col items-start justify-center rounded-lg border border-line bg-card px-2.5 py-2 text-left transition-colors hover:border-accent/55 hover:bg-raised disabled:opacity-45 [word-break:keep-all]"
                  >
                    <span className="text-xs font-semibold text-fg">{bt(prop.labelKo, prop.labelEn)}</span>
                    <span className="text-[11px] text-fg-3">{bt(prop.badgeKo, prop.badgeEn)}</span>
                  </button>
                ))}
              </div>
            </section>

            <section className="px-3.5 py-3.5" aria-labelledby="unified-stage-import-heading">
              <h3 id="unified-stage-import-heading" className="mb-1.5 text-xs font-bold text-fg [word-break:keep-all]">
                {bt("외부 3D 배경·소품·VRM 파일 불러오기", "Import 3D Files (.GLB / .VRM / .SKP / .OBJ)")}
              </h3>
              <p className="mb-2.5 text-[11px] leading-relaxed text-fg-3 [word-break:keep-all]">
                {bt(
                  "SketchUp(.skp), Blender(.glb/.obj/.fbx), 캐릭터(.vrm) 파일을 같은 3D 공간으로 바로 가져옵니다.",
                  "Import SketchUp (.skp), Blender (.glb/.obj/.fbx), and VRM (.vrm) files directly into this stage.",
                )}
              </p>
              <button
                type="button"
                disabled={busy}
                data-testid="unified-stage-upload-btn"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg border border-line bg-card px-3 text-xs font-semibold text-fg transition-colors hover:border-accent/60 hover:bg-raised disabled:opacity-45 [word-break:keep-all]"
              >
                <Upload size={14} className="text-accent" aria-hidden />
                {bt("내 컴퓨터에서 3D 파일 선택", "Choose 3D / VRM File")}
              </button>
            </section>
          </div>
        ) : null}

        {/* ==================== STAGE 2: 캐릭터·포즈 ==================== */}
        {activeStage === "pose" ? (
          <>
            {pendingHandoff ? (
              <div className="px-3.5 pt-3.5">
                <Bg3dCharacterHandoffNotice
                  pendingHandoff={pendingHandoff}
                  busy={busy}
                  onPlace={() => {
                    void handlePlaceHandedOffCharacter();
                  }}
                />
              </div>
            ) : null}
            <StudioUnifiedStageCastSection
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
            heightDraftCm={heightDraftCm}
            onApplyHeightCm={handleApplyHeightCm}
            activePosePresetId={activePosePresetId}
            onApplyActingPose={handleApplyActingPose}
            onResetPose={handleResetPose}
            selectedBoneSlot={selectedBoneSlot}
            onSelectBoneSlot={handleSelectBoneSlot}
            onChangeJointAngle={handleChangeSelectedJointAngle}
            activeExpressionId={activeExpressionId}
            onApplyExpression={handleApplyExpression}
            castTab={castTab}
            onCastTabChange={setCastTab}
            onSpawnDuo={() => void handleSpawnDuo()}
            onFaceEachOther={handleFaceEachOther}
            onOpenFilePicker={() => fileInputRef.current?.click()}
            onSpawnCatalogEntry={(entry) => void handleSpawnCatalogEntry(entry)}
          />
          </>
        ) : null}

        {/* ==================== STAGE 3: 카메라·조명 ==================== */}
        {activeStage === "shot" ? (
          <StudioUnifiedStageShotSection
            h={h}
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
            busy={busy}
            lineWidthPx={lineWidthPx}
            controlIdPrefix={controlIdPrefix}
            onBakeToManuscriptCut={onBakeToManuscriptCut}
          />
        ) : null}

        {/* 전문가 전체 탭 전환 버튼 (Progressive Disclosure) */}
        <div className="border-t border-line px-3.5 py-3">
          <button
            type="button"
            data-testid="unified-stage-open-full-pro-tabs"
            onClick={() => {
              if (activeStage === "build") h.handlePanelTabChange?.("templates");
              else if (activeStage === "pose") h.handlePanelTabChange?.("shapes");
              else if (activeStage === "shot") h.handlePanelTabChange?.("view");
              else h.handlePanelTabChange?.("lt");
              setProFullTabsOpen(true);
            }}
            className="flex min-h-11 w-full items-center justify-between gap-2 rounded-lg border border-line bg-card px-3 text-xs font-semibold text-fg-2 transition-colors hover:border-accent/55 hover:bg-raised hover:text-fg [word-break:keep-all]"
          >
            <span className="inline-flex items-center gap-1.5">
              <SlidersHorizontal size={13} className="text-accent" aria-hidden />
              {bt("세부 전문가 도구 전체 열기 (방 빌더·물리·IK·6패스)", "Open Full Pro Controls (Room Builder, IK, Physics, 6-Pass)")}
            </span>
            <ChevronDown size={14} className="-rotate-90 shrink-0 text-fg-3" aria-hidden />
          </button>
        </div>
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
