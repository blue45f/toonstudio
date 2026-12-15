import type { Scene3dInplaceToolsBridge } from "../scene-3d/core-runtime/integration/scene3d-inplace-contract";
import { createContext, useContext } from "react";

import type { StudioBg3dProductionLookState } from "./studio-bg3d-production-pass-readiness";
import type { StudioBg3dProductionSceneSummary } from "./studio-bg3d-production-workflow";
import type {
  StudioBg3dCameraSettings,
  StudioBg3dShot,
} from "./studio-bg3d-scene-document";
import type { StudioBg3dShotBatchPass } from "./studio-bg3d-shot-batch-pass-catalog";
import type { StudioBg3dShotBatchRecoveryDegradedReason } from "./studio-bg3d-shot-batch-recovery-error";
import type { StudioBg3dProfessionalRuntimeReadiness } from "./studio-bg3d-professional-runtime-readiness";

export interface StudioBg3dProductionBatchProgress {
  readonly stage: "render" | "contact" | "archive";
  readonly completed: number;
  readonly total: number;
  readonly label: string;
}

export interface StudioBg3dProductionBatchRecoverySummary {
  readonly completedShots: number;
  readonly totalShots: number;
  readonly mode: "durable" | "memory";
  readonly downloadRequested?: boolean;
  readonly degradedReason?: StudioBg3dShotBatchRecoveryDegradedReason | null;
}

/**
 * Command-shaped projection of the canonical shot-batch state. Callers cannot mutate editor Sets
 * directly or bypass the batch recovery and archive integrity path.
 */
export interface StudioBg3dProductionBatchRuntime {
  readonly selectedShotIds: readonly string[];
  readonly availablePasses: readonly StudioBg3dShotBatchPass[];
  readonly selectedPasses: readonly StudioBg3dShotBatchPass[];
  readonly passLabels: Readonly<Record<StudioBg3dShotBatchPass, string>>;
  /** Active SceneDocument LT settings used to prevent presets from promising skipped artifacts. */
  readonly look?: StudioBg3dProductionLookState;
  readonly exportHeight: number | "per-shot";
  readonly exportHeightOptions: readonly number[];
  readonly includeLayeredPsd: boolean;
  readonly includeContactSheet: boolean;
  readonly recoveryReady: boolean;
  readonly blockedReason: string | null;
  readonly isRendering: boolean;
  readonly progress: StudioBg3dProductionBatchProgress | null;
  readonly recoverySummary: StudioBg3dProductionBatchRecoverySummary | null;
  readonly selectAllShots: () => void;
  readonly clearShotSelection: () => void;
  readonly setShotSelected: (shotId: string, selected: boolean) => void;
  readonly setSelectedPasses: (passes: readonly StudioBg3dShotBatchPass[]) => void;
  readonly setPassSelected: (pass: StudioBg3dShotBatchPass, selected: boolean) => void;
  readonly setExportHeight: (height: number | "per-shot") => void;
  readonly setIncludeLayeredPsd: (included: boolean) => void;
  readonly setIncludeContactSheet: (included: boolean) => void;
  readonly startExport: () => Promise<void>;
}

/**
 * Runtime-only bridge between the production 3D editor shell and deeply nested Pro Suite tools.
 *
 * The canonical scene document remains owned by the editor. This context only carries the exact
 * read model and commands already exposed by StudioBg3dViewPanel, so specialist panels do not
 * create a second store or bypass undo/redo, capture locks, or AI consent gates.
 */
export interface StudioBg3dProSuiteRuntimeValue {
  readonly outputStyle?: import("./studio-bg3d-output-style-ports").StudioBg3dOutputStylePorts;
  readonly outputPreview?: import("./studio-bg3d-output-preview").StudioBg3dOutputPreviewPorts;
  readonly outputPreviewActive?: boolean;
  readonly renderEffects?: import("./studio-bg3d-render-effects-ports").StudioBg3dRenderEffectsPorts;
  readonly dollyZoom?: import("./useStudioBg3dDollyZoom").StudioBg3dDollyZoom;
  readonly inplaceTools?: Scene3dInplaceToolsBridge;
  readonly disabled: boolean;
  /** 문서·사용자별 설정 보관 키. 안정된 저장 문서에서만 제공한다. */
  readonly characterBookmarkScope?: string;
  /** Actual view-tab visibility; hidden, never-opened specialist tools must not load. */
  readonly proSuiteActive?: boolean;
  readonly baseCamera: StudioBg3dCameraSettings;
  readonly productionShots: readonly StudioBg3dShot[];
  readonly productionBatch?: StudioBg3dProductionBatchRuntime;
  /** Bounded projection used by the connected production workflow UI. */
  readonly sceneSummary?: StudioBg3dProductionSceneSummary;
  readonly professionalReadiness?: StudioBg3dProfessionalRuntimeReadiness;
  readonly onSetLineArtPreview?: (enabled: boolean) => void;
  readonly onSetTransparentBackground?: (transparent: boolean) => void;
  /** Composes from the live viewport at command time; null means the edit was accepted. */
  readonly onComposeLens?: (fovDegrees: number, preserveSubjectSize: boolean) => string | null;
  /** 문서 출력의 캡처 프레임 비율(가로/세로). null 은 뷰포트 비율을 따르는 자동 상태. */
  readonly captureAspectRatio?: number | null;
  /** 캡처 프레임 비율을 바꾼다(null = 자동). 값은 문서 정규화가 한도 안으로 누른다. */
  readonly onSetCaptureAspectRatio?: ((ratio: number | null) => void) | undefined;
  readonly onApplyCameraView: (camera: StudioBg3dCameraSettings) => boolean | void;
  readonly sixPassLt?: import("./studio-bg3d-scene-document-types").StudioBg3dSixPassLtSettings;
  readonly sixPassLtUnavailableReason?: string | null;
  readonly onSetSixPassLt?: (settings: import("./studio-bg3d-scene-document-types").StudioBg3dSixPassLtSettings | null) => boolean;
  readonly onPreviewCameraView?: (camera: StudioBg3dCameraSettings) => void;
  readonly onFinishCameraViewPreview?: () => void;
  readonly onCaptureCurrentShot: () => void;
  readonly onApplyProductionShot: (shotId: string) => void;
  readonly onMoveProductionShot: (shotId: string, targetIndex: number) => void;
  readonly onRemoveProductionShot: (shotId: string) => void;
  readonly onUseCurrentFrameAsAiReference: (() => void) | undefined;
  readonly onOpenPrecisionModeler?: () => void;
  readonly aiReferenceBusy: boolean;
  readonly aiReferenceDisabled: boolean;
}

export const StudioBg3dProSuiteRuntimeContext =
  createContext<StudioBg3dProSuiteRuntimeValue | null>(null);

export function useStudioBg3dProSuiteRuntime(): StudioBg3dProSuiteRuntimeValue | null {
  return useContext(StudioBg3dProSuiteRuntimeContext);
}
