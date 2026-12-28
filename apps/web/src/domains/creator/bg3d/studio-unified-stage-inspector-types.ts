import type { StudioBg3dLtStylePatch } from "./studio-bg3d-lt-style-edit";
import {
  Box,
  Camera,
  PenTool,
  UsersRound,
} from "lucide-react";

import type { Object3D } from "three";
import type { StudioBg3dLightingSettings, StudioBg3dMorphLayer, StudioBg3dPoseLayer } from "./studio-bg3d-scene-document";
import type { BgViewportApi } from "./studio-bg3d-camera-application";
import { STUDIO_3D_STAGE_LABELS } from "../scene-3d/viewport-ui/studio-3d-terminology";
import type { Bg3dShelfStageId } from "./StudioBg3dAssetShelf";
import type { StudioBg3dSharedCharacterGroundingResult } from "./studio-bg3d-shared-character-grounding";
import type {
  StudioShared3dCharacterRuntimeStatus,
  StudioShared3dCharacterSource,
  StudioShared3dCharacterTransformCommitHandler,
} from "../workspace/shared-3d-scene-bridge";
import type {
  StudioBg3dSharedStageMaterializationKind,
  StudioBg3dSharedStageMutationKind,
} from "./studio-bg3d-shared-stage-editor-session";
import type {
  StudioBg3dWebtoonAtmospherePreset,
  StudioBg3dWebtoonAtmospherePresetId,
} from "./studio-bg3d-lighting-studio";
import type { Bg3dWallCutawayConfig } from "./studio-bg3d-wall-cutaway-runtime";
import type { StudioStageCharacterCaptureHost } from "./StudioStageCharacterCapture";
import type { StudioStageSpawnerHostLike } from "./studio-stage-actor-spawner";

export interface StageCameraLensState {
  readonly fovDegrees?: number;
  readonly [key: string]: unknown;
}

export interface StageSavedShotSummary {
  readonly id: string;
  readonly name?: string;
}

export interface StageMorphTargetLike {
  readonly key: string;
  readonly name: string;
}

export interface StudioUnifiedStageHostLike extends StudioStageSpawnerHostLike, StudioStageCharacterCaptureHost {
  readonly groundSelectedEntity?: () => import("./studio-bg3d-ground-command").StudioBg3dGroundResult;
  readonly commitStageHandProp?: (request: import("./studio-stage-hand-prop").StageHandPropRequest) => boolean;
  readonly commitStagePairGaze?: import("./studio-stage-pair-gaze").StagePairGazeCommand;
  readonly primitives?: ReadonlyArray<{ readonly id: string; readonly name?: string; readonly kind?: string }>;
  readonly sharedCharacters?: readonly StudioShared3dCharacterSource[];
  readonly modelLibrary?: readonly {
    readonly id: string;
    readonly name?: string;
    readonly contentHash?: string | null;
    readonly canUse?: boolean;
  }[];
  readonly readyCloneIds?: ReadonlySet<string>;
  readonly failedCloneIds?: ReadonlySet<string>;
  readonly open?: boolean;
  readonly modelRenderer?: unknown;
  readonly dollyZoom?: { readonly isActive: () => boolean };
  readonly captureInFlightRef?: { readonly current: boolean };
  readonly physicsInteractionLocked?: boolean;
  readonly isTransforming?: boolean;
  readonly selectedIds?: ReadonlySet<string>;
  readonly setSelectedIds?: (ids: Set<string>) => void;
  readonly selectedPrimitive?: { readonly id: string; readonly name?: string; readonly kind?: string } | null;
  readonly effectiveSelectedSharedCharacter?: StudioShared3dCharacterSource | null;
  readonly effectiveSelectedSharedCharacterElementId?: string | null;
  readonly setSelectedSharedCharacterElementId?: (id: string | null) => void;
  readonly sharedCharacterStatuses?: Readonly<Record<string, StudioShared3dCharacterRuntimeStatus | undefined>>;
  readonly sharedCharacterGroundings?: Readonly<Record<string, StudioBg3dSharedCharacterGroundingResult | undefined>>;
  readonly commitSharedCharacterTransform?: StudioShared3dCharacterTransformCommitHandler;
  readonly selectedCustomModel?: NonNullable<StudioStageSpawnerHostLike["selectedCustomModel"]> & {
    readonly pose?: StudioBg3dPoseLayer;
    readonly morph?: StudioBg3dMorphLayer;
  } | null;
  readonly selectedModelMorphTargets?: readonly StageMorphTargetLike[];
  readonly genericModelClassifications?: ReadonlyMap<string, string>;
  readonly isCapturing?: boolean;
  readonly renderingThumbnail?: boolean;
  readonly isRestoringScene?: boolean;
  readonly isUploadingModel?: boolean;
  readonly isBatchRenderingShots?: boolean;
  readonly applyingTemplateId?: string | null;
  readonly deletingModelId?: string | null;
  readonly setPoseJointSelection?: (selection: { readonly modelId: string; readonly key: string }) => void;
  readonly selectedPoseEulerDegrees?: readonly [number, number, number];
  readonly updateCustomModelMorph?: (
    id: string,
    updater: (current: StudioBg3dMorphLayer) =>
      | null
      | StudioBg3dMorphLayer
      | { readonly weights: readonly { readonly key: string; readonly weight: number }[] },
    edit?: "expression" | "expression-drag",
  ) => boolean | void;
  readonly finishStageFaceGesture?: (id: string) => void;
  readonly updateLightingSettings?: (patch: Partial<StudioBg3dLightingSettings>) => void;
  readonly finishLtDocumentGesture?: () => void;
  readonly sceneBaseDocument?: {
    readonly lighting?: StudioBg3dLightingSettings;
    readonly camera?: {
      readonly fovDegrees?: number;
      readonly position?: readonly [number, number, number];
      readonly target?: readonly [number, number, number];
      readonly up?: readonly [number, number, number];
      readonly projection?: "perspective" | "orthographic";
      readonly orthoHalfHeight?: number;
      readonly nearClip?: number;
      readonly lensShift?: readonly [number, number];
    };
    readonly output?: { readonly sixPassLt?: unknown; readonly objectScope?: import("../contracts/studio-bg3d-output-object-scope").StudioBg3dOutputObjectScope | null; readonly exportAspectRatio?: number | null };
  };
  readonly onSyncCameraTo2dPerspective?: (
    sync: import("./studio-bg3d-perspective-sync").StudioBg3dCameraPerspectiveSyncPayload,
  ) => void;
  readonly twoPointPerspectiveActive?: boolean;
  readonly applyTwoPointPerspective?: () => void;
  readonly resetTwoPointPerspective?: () => void;
  readonly primitiveObjectsRef?: { readonly current: ReadonlyMap<string, Object3D> };
  readonly viewportApiRef?: { readonly current: (Pick<BgViewportApi, "readFramingState"> & Partial<Pick<BgViewportApi, "readView">>) | null };
  readonly updateCameraLens?: (updater: (prev: StageCameraLensState) => StageCameraLensState, exportAspectRatio?: number | null) => boolean | void;
  readonly captureCurrentShot?: () => void;
  readonly applyCameraPreset?: (presetId: string) => void;
  readonly savedShots?: readonly StageSavedShotSummary[];
  readonly applySavedShot?: (shotId: string) => void;
  readonly lineArtPreview?: boolean;
  readonly ltLineSettings?: { readonly enabled?: boolean; readonly widthPx?: number; readonly depthEnabled?: boolean; readonly textureLineEnabled?: boolean };
  readonly ltToneSettings?: { readonly mode?: string; readonly type?: string; readonly opacity?: number };
  readonly updateLtStyle?: (patch: StudioBg3dLtStylePatch) => void;
  readonly updateLtLineSettings?: (settings: Record<string, unknown>) => void;
  readonly updateLtToneSettings?: (settings: Record<string, unknown>) => void;
  readonly transformMode?: "translate" | "rotate" | "scale";
  readonly setTransformMode?: (mode: "translate" | "rotate" | "scale") => void;
  readonly groundSelectionDisabledReason?: string | null;
  readonly surfaceSnapArmed?: boolean;
  readonly surfaceSnapDisabledReason?: string | null;
  readonly toggleSurfaceSnap?: () => void;
  readonly focusSelectionDisabledReason?: string | null;
  readonly duplicateSelected?: () => void;
  readonly deleteSelected?: () => void;
  readonly handlePanelTabChange?: (tab: string) => void;
  readonly updateSixPassLt?: (settings: unknown) => void;
  readonly operation?: "insert" | "update";
  readonly initialScene?: { readonly output?: { readonly sixPassLt?: unknown } };
  readonly sixPassLtUnavailableReason?: string | null;
  readonly frozenCut?: boolean;
  readonly cutWorkId?: string | null;
  readonly cutDocumentKey?: string | null;
  readonly sceneRecoveryError?: string | null;
  readonly hasCloneFailure?: boolean;
  readonly readinessState?: { readonly phase?: string; readonly stage?: string };
  readonly engineRuntime?: { readonly plan?: { readonly status?: string } };
  readonly hasPendingClone?: boolean;
  readonly hasPendingSharedCharacter?: boolean;
  readonly hasFilledOutput?: boolean;
  readonly setLtEditorSection?: (section: string) => void;
  readonly sharedStageUpdateBlockedReason?: string | null;
  readonly error?: string | null;
  readonly librarySaveNotice?: string | null;
  readonly placementActive?: boolean;
  readonly insertBlocked?: boolean;
  readonly immersiveSceneActive?: boolean;
  readonly requestUserClose?: () => void;
  readonly handleSaveToLibrary?: () => void;
  readonly sharedCharacterCaptureElementIds?: readonly string[];
  readonly mayApplyEmptySharedStageMutation?: boolean;
  readonly sixPassLtInsertUnavailableReason?: string | null;
  readonly handleInsert?: () => void | Promise<void>;
  readonly sharedStageMutationKind?: StudioBg3dSharedStageMutationKind;
  readonly sharedStageMaterializationKind?: StudioBg3dSharedStageMaterializationKind;
  readonly transparentInsert?: boolean;
  readonly updateBackgroundTransparency?: (transparent: boolean) => void;
  readonly [key: string]: unknown;
}

export interface StudioUnifiedStageInspectorProps {
  readonly initialFullTabsOpen?: boolean;
  readonly h: StudioUnifiedStageHostLike;
  readonly activeStage: Bg3dShelfStageId;
  readonly onSelectStage: (stage: Bg3dShelfStageId) => void;
  readonly wallCutawayConfig?: Bg3dWallCutawayConfig;
  readonly onToggleWallCutaway?: () => void;
  readonly activeAtmosphereId?: StudioBg3dWebtoonAtmospherePresetId | null;
  readonly onApplyAtmosphere?: (preset: StudioBg3dWebtoonAtmospherePreset) => void;
  readonly onBakeToManuscriptCut?: () => void;
}

export const STAGE_NAV_ITEMS: readonly {
  readonly id: Bg3dShelfStageId;
  readonly step: string;
  readonly ko: string;
  readonly en: string;
  readonly icon: typeof Box;
}[] = [
  { id: "build", step: "1", ko: STUDIO_3D_STAGE_LABELS.build.shortKo, en: "Stage", icon: Box },
  { id: "pose", step: "2", ko: STUDIO_3D_STAGE_LABELS.pose.shortKo, en: "Cast & Pose", icon: UsersRound },
  { id: "shot", step: "3", ko: STUDIO_3D_STAGE_LABELS.shot.shortKo, en: "Camera & Light", icon: Camera },
  { id: "ink", step: "4", ko: STUDIO_3D_STAGE_LABELS.ink.shortKo, en: "Live Ink", icon: PenTool },
] as const;

export const QUICK_ROOM_TEMPLATES: readonly {
  readonly id: string;
  readonly ko: string;
  readonly en: string;
  readonly metaKo: string;
  readonly metaEn: string;
}[] = [
  { id: "classroom", ko: "학교 교실", en: "Classroom", metaKo: "학원·청춘 기본", metaEn: "School room" },
  { id: "cafe", ko: "카페 실내", en: "Cafe Interior", metaKo: "일상 대화 컷", metaEn: "Dialogue set" },
  { id: "apartment_room", ko: "원룸·침실", en: "Studio Room", metaKo: "주거 실내", metaEn: "Bedroom set" },
  { id: "office", ko: "오피스·회의실", en: "Modern Office", metaKo: "직장 드라마", metaEn: "Office set" },
  { id: "alley", ko: "도시 골목길", en: "City Alley", metaKo: "추격·야간 컷", metaEn: "Street alley" },
  { id: "rooftop", ko: "학교 옥상", en: "School Rooftop", metaKo: "난간·하늘 구도", metaEn: "Rooftop set" },
] as const;

export const HEIGHT_PRESET_CM = [156, 165, 172, 182, 190] as const;
