import { useBilingual, formatI18nTemplate, translateCurrentStaticSourceText } from "@/shared/lib/i18n-bilingual-copy";
import type { Scene3dInplaceToolsBridge } from "../scene3d/integration/scene3d-inplace-contract";
import { CheckCircle2, Cpu, Loader2, RotateCcw, TriangleAlert } from "lucide-react";
import { useId } from "react";
import { StudioBg3dPsdOutputNotice } from "./StudioBg3dPsdOutputNotice";
import { resolveStudioBg3dShotBatchRecoveryDegradedReason } from "../status-i18n/studio-producer-error-i18n-shot-batch-recovery";
import {
  STUDIO_BG3D_CAMERA_DEFAULT_NEAR_CLIP, STUDIO_BG3D_CAMERA_MAX_DUTCH_ROLL_DEGREES,
  STUDIO_BG3D_CAMERA_MAX_NEAR_CLIP, STUDIO_BG3D_CAMERA_MIN_DUTCH_ROLL_DEGREES,
  STUDIO_BG3D_CAMERA_MIN_NEAR_CLIP, createStudioBg3dCameraUpForDutchRoll,
  readStudioBg3dCameraDutchRollDegrees, resolveStudioBg3dCameraNearClip,
} from "./studio-bg3d-camera-orientation";
import {
  STUDIO_BG3D_CONTROL_BUTTON as CONTROL_BUTTON,
  roundStudioBg3dNumber as round,
  studioBg3dClassNames as cx,
} from "./studio-bg3d-editor-ui";
import { StudioBg3dEnginePanel } from "./StudioBg3dEnginePanel";
import { StudioBg3dLensShiftControls } from "./StudioBg3dLensShiftControls";
import { StudioBg3dLightingStudio } from "./StudioBg3dLightingStudio";
import { StudioBg3dMultiAngleCapturePanel } from "./StudioBg3dMultiAngleCapturePanel";
import { StudioBg3dProSuitePanel } from "./StudioBg3dProSuitePanel";
import { StudioBg3dSceneCompositionPresetPanel } from "./StudioBg3dSceneCompositionPresetPanel";
import type { StudioBg3dEnginePreference, StudioBg3dEngineSelectionPlan } from "./studio-bg3d-engine-selection";
import type { StudioBg3dInAppBrowserProfile } from "./studio-bg3d-inapp-browser";
import type { StudioBg3dPhysicsGravityPreset, StudioBg3dPhysicsPhase } from "./studio-bg3d-physics-ui";
import type { StudioBg3dBackgroundSettings, StudioBg3dCameraSettings, StudioBg3dLightingSettings, StudioBg3dSceneDocument } from "./studio-bg3d-scene-document";
import type { StudioBg3dSectionPlaneState } from "./studio-bg3d-section-plane";
import type { StudioBg3dShotBatchRecoveryScope } from "./studio-bg3d-shot-batch-plan";
import type { StudioBg3dProfessionalRuntimeReadiness } from "./studio-bg3d-professional-runtime-readiness";
import type { StudioBg3dSunRigConfig } from "./studio-bg3d-sun-rig";
import type { StudioBg3dWorkbenchHostPorts } from "./studio-bg3d-workbench-host-ports";
import type { ViewEditorSection } from "./StudioBackground3DTypes";
import { formatNumber } from "@toonstudio/core/format";

export type StudioBg3dBabylonDiagnosticBackend = "webgl2" | "webgpu";
export type StudioBg3dBabylonDiagnosticState =
  | { readonly status: "idle"; readonly backend: null }
  | { readonly status: "loading"; readonly backend: StudioBg3dBabylonDiagnosticBackend }
  | { readonly status: "success"; readonly backend: StudioBg3dBabylonDiagnosticBackend; readonly durationMs: number }
  | { readonly status: "error"; readonly backend: StudioBg3dBabylonDiagnosticBackend; readonly message: string };
interface StudioBg3dViewPanelContext {
  readonly VIEW_EDITOR_SECTIONS: readonly [{ readonly id: "camera"; readonly label: "카메라 · 환경"; }, { readonly id: "physics"; readonly label: "물리 배치"; }];
  readonly viewEditorSection: ViewEditorSection;
  readonly setViewEditorSection: import("react").Dispatch<import("react").SetStateAction<ViewEditorSection>>;
  readonly StudioBg3dPhysicsPanel: typeof import("./StudioBg3dPhysicsControls").StudioBg3dPhysicsPanel;
  readonly physicsStartButtonRef: import("react").RefObject<HTMLButtonElement | null>;
  readonly selectedIds: Set<string>;
  readonly physicsDurationSeconds: 2 | 4 | 8;
  readonly physicsGravityPreset: StudioBg3dPhysicsGravityPreset;
  readonly physicsGroundEnabled: boolean;
  readonly physicsPhase: StudioBg3dPhysicsPhase;
  readonly physicsProgress: number;
  readonly physicsSelectionUnavailableReason: string | null;
  readonly physicsError: string | null;
  readonly setPhysicsDurationSeconds: import("react").Dispatch<import("react").SetStateAction<2 | 4 | 8>>;
  readonly setPhysicsGravityPreset: import("react").Dispatch<import("react").SetStateAction<StudioBg3dPhysicsGravityPreset>>;
  readonly setPhysicsGroundEnabled: import("react").Dispatch<import("react").SetStateAction<boolean>>;
  readonly handleStartPhysicsPreview: () => void;
  readonly Camera: typeof import("lucide-react").Camera;
  readonly sceneBaseDocument: StudioBg3dSceneDocument;
  readonly STUDIO_BG3D_SCENE_DOCUMENT_MAX_SHOTS: number;
  readonly shotNameDraft: string;
  readonly isCapturing: boolean;
  readonly isRestoringScene: boolean;
  readonly physicsInteractionLocked: boolean;
  readonly setShotNameDraft: import("react").Dispatch<import("react").SetStateAction<string>>;
  readonly captureCurrentShot: () => void;
  readonly duplicateActiveShot: () => void;
  readonly Copy: typeof import("lucide-react").Copy;
  readonly shotBatchSelectedIds: string[];
  readonly savedShots: readonly import( "./studio-bg3d-scene-document").StudioBg3dShot[];
  readonly setShotBatchExcludedIds: import("react").Dispatch<import("react").SetStateAction<Set<string>>>;
  readonly shotBatchExportHeight: number | "per-shot";
  readonly setShotBatchExportHeight: import("react").Dispatch<import("react").SetStateAction<number | "per-shot">>;
  readonly LT_EXPORT_HEIGHTS: readonly [640, 1080, 1440, 2160, 4096];
  readonly selectedShotBatchPasses: ("color" | "beauty" | "lt-composite" | "tone" | "texture-line" | "main-line" | "depth" | "normal")[];
  readonly STUDIO_BG3D_SHOT_BATCH_PASSES: readonly ["beauty", "lt-composite", "color", "tone", "texture-line", "main-line", "depth", "normal"];
  readonly shotBatchPasses: Set<"color" | "beauty" | "lt-composite" | "tone" | "texture-line" | "main-line" | "depth" | "normal">;
  readonly setShotBatchPasses: import("react").Dispatch<import("react").SetStateAction<Set<"color" | "beauty" | "lt-composite" | "tone" | "texture-line" | "main-line" | "depth" | "normal">>>;
  readonly STUDIO_BG3D_SHOT_BATCH_PASS_LABELS: Readonly<Record<"color" | "beauty" | "lt-composite" | "tone" | "texture-line" | "main-line" | "depth" | "normal", string>>;
  readonly shotBatchIncludeLayeredPsd: boolean;
  readonly setShotBatchIncludeLayeredPsd: import("react").Dispatch<import("react").SetStateAction<boolean>>;
  readonly shotBatchIncludeContactSheet: boolean;
  readonly setShotBatchIncludeContactSheet: import("react").Dispatch<import("react").SetStateAction<boolean>>;
  readonly recoveryScope: StudioBg3dShotBatchRecoveryScope | null;
  readonly shotBatchBlockedReason: string | null;
  readonly exportSavedShotsAsZip: () => Promise<void>;
  readonly isBatchRenderingShots: boolean;
  readonly Loader2: typeof import("lucide-react").Loader2;
  readonly Save: typeof import("lucide-react").Save;
  readonly shotBatchRecoverySummary: { readonly completedShots: number; readonly totalShots: number; readonly mode: "durable" | "memory"; readonly downloadRequested?: boolean; readonly degradedReason?: import("./studio-bg3d-shot-batch-recovery-error").StudioBg3dShotBatchRecoveryDegradedReason | null; } | null;
  readonly shotBatchProgress: { readonly stage: "render" | "contact" | "archive"; readonly completed: number; readonly total: number; readonly label: string; } | null;
  readonly shotBatchExcludedIds: Set<string>;
  readonly applySavedShot: (shotId: string) => void;
  readonly moveSavedShot: (shotId: string, targetIndex: number) => void;
  readonly removeSavedShot: (shotId: string) => void;
  readonly Trash2: typeof import("lucide-react").Trash2;
  readonly CAMERA_PRESETS: Record<string, { label: string; position: [number, number, number]; target: [number, number, number]; }>;
  readonly applyCameraPreset: (presetId: string) => void;
  readonly zoomCameraBy: (distanceFactor: number) => void;
  readonly ZoomIn: typeof import("lucide-react").ZoomIn;
  readonly ZoomOut: typeof import("lucide-react").ZoomOut;
  readonly Aperture: typeof import("lucide-react").Aperture;
  readonly isMainOrtho: boolean;
  readonly LtRangeControl: typeof import("./studio-bg3d-control-fields").LtRangeControl;
  readonly STUDIO_BG3D_LENS_MIN_FOCAL_MM: number;
  readonly STUDIO_BG3D_LENS_MAX_FOCAL_MM: number;
  readonly currentFocalLengthMm: number;
  readonly updateCameraLens: (patch: (view: StudioBg3dCameraSettings) => Partial<StudioBg3dCameraSettings>) => boolean;
  readonly previewCameraLens: (patch: (view: StudioBg3dCameraSettings) => Partial<StudioBg3dCameraSettings>) => void;
  readonly finishCameraLensGesture: () => void;
  readonly studioBg3dFocalLengthToFovDegrees: (focalLengthMm: number) => number;
  readonly STUDIO_BG3D_LENS_PRESETS: readonly import("./studio-bg3d-lens").StudioBg3dLensPreset[];
  readonly LtToggleRow: typeof import("./studio-bg3d-control-fields").LtToggleRow;
  readonly twoPointPerspectiveActive: boolean;
  readonly applyTwoPointPerspective: () => void;
  readonly RotateCcw: typeof import("lucide-react").RotateCcw;
  readonly lineArtPreview: boolean;
  readonly setLineArtPreview: import("react").Dispatch<import("react").SetStateAction<boolean>>;
  readonly transparentInsert: boolean;
  readonly updateBackgroundTransparency: (transparent: boolean) => void;
  readonly SunMoon: typeof import("lucide-react").SunMoon;
  readonly STUDIO_BG3D_MOOD_RIGS: readonly import("./studio-bg3d-mood-rigs").StudioBg3dMoodRig[];
  readonly appliedMoodRig: import("./studio-bg3d-mood-rigs").StudioBg3dMoodRig | null;
  readonly applyMoodRig: (rigId: string) => void;
  readonly updateLightingSettings: (patch: Partial<StudioBg3dLightingSettings>) => void;
  readonly finishLtDocumentGesture: () => void;
  readonly updateRenderExposure: (exposure: number) => void;
  readonly sunLightState: import("./studio-bg3d-sun-rig").StudioBg3dSunLightState;
  readonly STUDIO_BG3D_SUN_TIME_PRESETS: readonly import("./studio-bg3d-sun-rig").StudioBg3dSunTimePreset[];
  readonly sunRigConfig: StudioBg3dSunRigConfig;
  readonly applySunRigConfig: (patch: Partial<StudioBg3dSunRigConfig>) => void; readonly activeWebtoonAtmosphereId?: import("./studio-bg3d-lighting-studio").StudioBg3dWebtoonAtmospherePresetId | null; readonly applyWebtoonAtmospherePreset?: (preset: import("./studio-bg3d-lighting-studio").StudioBg3dWebtoonAtmospherePreset | import("./studio-bg3d-lighting-studio").StudioBg3dWebtoonAtmospherePresetId) => void;
  readonly formatBg3dSunTime: (hours: number) => string;
  readonly Globe: typeof import("lucide-react").Globe;
  readonly BG_SKY_PRESETS: readonly import("../studio-background-3d-sky").BgSkyPreset[];
  readonly skyPresetId: "blank" | "clear_day" | "sunset" | "night";
  readonly updateBackgroundSettings: (patch: Partial<StudioBg3dBackgroundSettings>) => void;
  readonly selectedSky: import("../studio-background-3d-sky").BgSkyPreset;
  readonly panoramaRotation: number;
  readonly normalizePanoramaRotationDegrees: (value: unknown) => number;
  readonly PanoramaRotationNumberField: typeof import("./studio-bg3d-control-fields").PanoramaRotationNumberField;
  readonly CircleDashed: typeof import("lucide-react").CircleDashed;
  readonly STUDIO_BG3D_FOG_PRESETS: readonly [{ readonly id: "air"; readonly label: "공기감"; readonly near: 18; readonly far: 80; }, { readonly id: "depth"; readonly label: "거리감"; readonly near: 8; readonly far: 40; }, { readonly id: "mist"; readonly label: "짙게"; readonly near: 2; readonly far: 22; }];
  readonly getSkyPreset: (id: unknown) => import("../studio-background-3d-sky").BgSkyPreset;
  readonly fogNear: number;
  readonly fogSliderMax: number;
  readonly STUDIO_BG3D_FOG_MIN_GAP: number;
  readonly fogFar: number;
  readonly Scissors: typeof import("lucide-react").Scissors;
  readonly sectionPlane: StudioBg3dSectionPlaneState;
  readonly setSectionPlane: import("react").Dispatch<import("react").SetStateAction<StudioBg3dSectionPlaneState>>;
  readonly STUDIO_BG3D_SECTION_AXES: readonly ["x", "y", "z"];
  readonly STUDIO_BG3D_SECTION_AXIS_LABELS: Record<"x" | "y" | "z", string>;
  readonly STUDIO_BG3D_SECTION_OFFSET_LIMIT: number;
  readonly scaleGuideVisible: boolean;
  readonly setScaleGuideVisible: import("react").Dispatch<import("react").SetStateAction<boolean>>;
  readonly Ruler: typeof import("lucide-react").Ruler;
}
export interface StudioBg3dViewPanelProps extends StudioBg3dWorkbenchHostPorts {
  readonly engineDiagnostics?: import("../scene3d/studio-scene3d-gpu-diagnostics").StudioScene3dGpuDiagnostics;
  readonly inplaceTools?: Scene3dInplaceToolsBridge;
  readonly hidden: boolean;
  readonly context: StudioBg3dViewPanelContext;
  readonly enginePlan: StudioBg3dEngineSelectionPlan;
  readonly enginePreference: StudioBg3dEnginePreference;
  readonly engineInAppBrowser: StudioBg3dInAppBrowserProfile;
  readonly engineProbing: boolean;
  readonly engineDeviceLostMessage: string | null;
  readonly engineFrameTimeMs: number | null;
  readonly professionalReadiness?: StudioBg3dProfessionalRuntimeReadiness;
  readonly onEnginePreferenceChange: (preference: StudioBg3dEnginePreference) => void;
  readonly babylonDiagnosticState: StudioBg3dBabylonDiagnosticState;
  readonly onRunBabylonDiagnostic: (
    backend: StudioBg3dBabylonDiagnosticBackend,
  ) => void;
  readonly onUseCurrentFrameAsAiReference?: () => void;
  readonly aiReferenceBusy?: boolean;
  readonly aiReferenceDisabled?: boolean;
  readonly onOpenPrecisionModeler?: () => void;
  readonly onSyncCameraTo2dPerspective?: (sync: import("./studio-bg3d-perspective-sync").StudioBg3dCameraPerspectiveSyncPayload) => void;
  /** 시네마틱 디렉터의 컷 비율을 문서 캡처 프레임 비율(output.exportAspectRatio)에 잇는 명령. */
  readonly onSetCaptureAspectRatio?: (ratio: number | null) => void;
  /**
   * 임의 각도 일괄 캡처 결과 문서(후보 샷 세트 추가 또는 후보 적용)를 한 번의
   * 커밋으로 반영한다. 없으면 다각도 캡처 패널 자체가 표시되지 않는다.
   */
  readonly onCaptureMultiAngleBatch?: (document: StudioBg3dSceneDocument) => void;
}

export interface StudioBg3dAiReferenceActionProps {
  readonly busy?: boolean;
  readonly disabled?: boolean;
  readonly onUseCurrentFrameAsAiReference: () => void;
  readonly CameraIcon: typeof import("lucide-react").Camera;
  readonly LoaderIcon: typeof import("lucide-react").Loader2;
}

export function StudioBg3dAiReferenceAction({
  busy = false,
  disabled = false,
  onUseCurrentFrameAsAiReference,
  CameraIcon,
  LoaderIcon,
}: StudioBg3dAiReferenceActionProps) {
  const descriptionId = useId();
  const locked = disabled || busy;
  const description = busy
    ? "현재 프레임을 구도 참조로 보내고 있어요. 실제 AI 호출은 다음 검토 화면에서 확인을 마친 뒤에만 시작돼요."
    : disabled
      ? "현재 상태에서는 프레임을 구도 참조로 보낼 수 없어요. 실제 AI 호출은 다음 검토 화면에서 확인을 마친 뒤에만 시작돼요."
      : "현재 프레임을 구도 참조로 보내요. 실제 AI 호출은 다음 검토 화면에서 확인을 마친 뒤에만 시작돼요.";

  return (
    <div className="mt-3 border-t border-line/70 pt-3">
      <button
        type="button"
        aria-label={busy ? translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", "현재 샷으로 AI 시안 준비 중") : translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", "현재 샷으로 AI 시안")}
        aria-busy={busy}
        aria-describedby={descriptionId}
        disabled={locked}
        onClick={onUseCurrentFrameAsAiReference}
        className={cx(
          CONTROL_BUTTON,
          "w-full border-cool/50 bg-card text-fg hover:bg-raised hover:text-cool",
        )}
      >
        {busy ? (
          <LoaderIcon
            size={14}
            className="animate-spin motion-reduce:animate-none"
            aria-hidden
          />
        ) : (
          <CameraIcon size={14} aria-hidden />
        )}
        {translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", "현재 샷으로 AI 시안")}</button>
      <p
        id={descriptionId}
        className="mt-1.5 text-xs leading-relaxed text-fg-3"
      >
        {description}
      </p>
    </div>
  );
}

export interface StudioBg3dBabylonDiagnosticProps {
  readonly state: StudioBg3dBabylonDiagnosticState;
  readonly onRun: (backend: StudioBg3dBabylonDiagnosticBackend) => void;
}

/** 카메라 앵글 프리셋 툴팁(카메라 프리셋 ID → 한줄 설명). */
const CAMERA_PRESET_TOOLTIPS: Readonly<Record<string, string>> = Object.freeze({
  default: "전신이 들어오는 처음 카메라로 되돌려요.",
  front: "캐릭터를 정면에서 봐요. 표정과 의상을 확인할 때 좋아요.",
  top: "위에서 수직으로 내려다봐요. 배치를 확인할 때 좋아요.",
  side: "옆모습 실루엣을 봐요. 자세 균형과 옆선을 확인할 때 좋아요.",
  threeQuarter: "살짝 비스듬히 봐서 입체감이 살아나는 기본 연출 앵글이에요.",
  low: "아래에서 올려다봐요. 위압감이나 영웅다운 느낌을 낼 때 써요.",
  high: "위에서 내려다봐요. 위축되거나 고립된 느낌을 낼 때 써요.",
  wide: "배경 전체를 넓게 담는 샷이에요.",
  close: "얼굴이나 소품처럼 중요한 디테일을 크게 잡아요.",
});

const BABYLON_DIAGNOSTIC_BACKEND_LABELS: Readonly<
  Record<StudioBg3dBabylonDiagnosticBackend, string>
> = Object.freeze({
  webgl2: "WebGL2",
  webgpu: "WebGPU",
});

export function StudioBg3dBabylonDiagnostic({
  state,
  onRun,
}: StudioBg3dBabylonDiagnosticProps) {
  const descriptionId = useId();
  const statusId = useId();
  const running = state.status === "loading";
  const statusBackend =
    state.backend === null ? null : BABYLON_DIAGNOSTIC_BACKEND_LABELS[state.backend];
  const statusText =
    state.status === "idle"
      ? "진단을 실행하기 전에는 Babylon 코드와 GPU 컨텍스트를 불러오지 않아요."
      : state.status === "loading"
        ? `Babylon ${statusBackend} 진단을 준비하고 있어요.`
        : state.status === "success"
          ? `Babylon ${statusBackend} 진단 완료 · ${Math.max(1, Math.round(state.durationMs))}ms`
          : state.message;
  const statusTone =
    state.status === "error"
      ? "border-danger/45 bg-danger/10 text-danger"
      : state.status === "success"
        ? "border-accent/45 bg-accent-soft text-accent"
        : "border-line bg-panel/70 text-fg-3";

  return (
    <section
      aria-labelledby={descriptionId}
      className="mt-5 border-t border-line pt-4"
    >
      <div className="rounded-xl border border-line bg-card/70 p-3 shadow-sm">
        <div className="flex items-start gap-2.5">
          <span
            className="grid size-8 shrink-0 place-items-center rounded-lg border border-accent/30 bg-accent-soft text-accent"
            aria-hidden
          >
            <Cpu size={16} />
          </span>
          <div className="min-w-0">
            <h3 id={descriptionId} className="text-xs font-bold text-fg">
              {translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", "Babylon 렌더 진단")}</h3>
            <p className="mt-1 text-xs leading-relaxed text-fg-3">
              {translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", "64px 캔버스를 따로 만들어 엔진 상태와 컬러, 깊이, 법선, 객체 ID, 재질 ID 패스를 확인해요. 지금 쓰는 3D 편집기나 최종 렌더러는 바꾸지 않아요. 고른 백엔드가 실패해도 다른 백엔드를 대신 실행하지 않아요.")}</p>
          </div>
        </div>

        <div
          className="mt-3 grid grid-cols-1 gap-2 min-[360px]:grid-cols-2"
          role="group"
          aria-label={translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", "Babylon 진단 백엔드")}
          aria-describedby={statusId}
        >
          {(["webgl2", "webgpu"] as const).map((backend) => {
            const backendLabel = BABYLON_DIAGNOSTIC_BACKEND_LABELS[backend];
            const isCurrent = state.backend === backend;
            const isLoading = running && isCurrent;
            const isRetry = state.status === "error" && isCurrent;
            return (
              <button
                key={backend}
                type="button"
                data-testid={formatI18nTemplate(translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "en", "studio-bg3d-babylon-diagnostic-{v0}"), { v0: String(backend) })}
                aria-label={formatI18nTemplate(translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", "Babylon {v0} 진단 실행"), { v0: String(backendLabel) })}
                aria-busy={isLoading}
                disabled={running}
                onClick={() => onRun(backend)}
                className={cx(
                  CONTROL_BUTTON,
                  "min-h-11 w-full border-line bg-panel px-3 text-fg-2 hover:border-accent/50 hover:bg-raised hover:text-fg",
                  state.status === "success" &&
                    isCurrent &&
                    "border-accent/45 bg-accent-soft text-accent",
                  isRetry && "border-danger/45 bg-danger/10 text-danger",
                )}
              >
                {isLoading ? (
                  <Loader2
                    size={14}
                    className="animate-spin motion-reduce:animate-none"
                    aria-hidden
                  />
                ) : isRetry ? (
                  <RotateCcw size={14} aria-hidden />
                ) : (
                  <Cpu size={14} aria-hidden />
                )}
                {isLoading
                  ? formatI18nTemplate(translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", "{v0} 확인 중"), { v0: String(backendLabel) })
                  : isRetry
                    ? formatI18nTemplate(translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", "{v0} 다시 진단"), { v0: String(backendLabel) })
                    : formatI18nTemplate(translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", "{v0} 진단"), { v0: String(backendLabel) })}
              </button>
            );
          })}
        </div>

        <div
          id={statusId}
          data-testid="studio-bg3d-babylon-diagnostic-status"
          role={state.status === "error" ? "alert" : "status"}
          aria-live={state.status === "error" ? "assertive" : "polite"}
          className={cx(
            "mt-2 flex min-h-11 items-start gap-2 rounded-lg border px-2.5 py-2 text-xs leading-relaxed",
            statusTone,
          )}
        >
          {state.status === "success" ? (
            <CheckCircle2 size={14} className="mt-0.5 shrink-0" aria-hidden />
          ) : state.status === "error" ? (
            <TriangleAlert size={14} className="mt-0.5 shrink-0" aria-hidden />
          ) : state.status === "loading" ? (
            <Loader2
              size={14}
              className="mt-0.5 shrink-0 animate-spin motion-reduce:animate-none"
              aria-hidden
            />
          ) : (
            <span className="mt-1 size-1.5 shrink-0 rounded-full bg-fg-3" aria-hidden />
          )}
          <span>{statusText}</span>
        </div>
      </div>
    </section>
  );
}

export function StudioBg3dViewPanel({
  hidden,
  context,
  enginePlan,
  enginePreference,
  engineInAppBrowser,
  engineProbing,
  engineDeviceLostMessage,
  engineFrameTimeMs,
  engineDiagnostics,
  onEnginePreferenceChange,
  babylonDiagnosticState,
  onRunBabylonDiagnostic,
  onUseCurrentFrameAsAiReference,
  aiReferenceBusy = false,
  aiReferenceDisabled = false,
  onOpenPrecisionModeler, onSyncCameraTo2dPerspective,
  onCaptureMultiAngleBatch,
}: StudioBg3dViewPanelProps) {
  const tiledCopy = useBilingual("scene3d-tiled-output");
  const {
    VIEW_EDITOR_SECTIONS,
    viewEditorSection,
    setViewEditorSection,
    StudioBg3dPhysicsPanel,
    physicsStartButtonRef,
    selectedIds,
    physicsDurationSeconds,
    physicsGravityPreset,
    physicsGroundEnabled,
    physicsPhase,
    physicsProgress,
    physicsSelectionUnavailableReason,
    physicsError,
    setPhysicsDurationSeconds,
    setPhysicsGravityPreset,
    setPhysicsGroundEnabled,
    handleStartPhysicsPreview,
    Camera,
    sceneBaseDocument,
    STUDIO_BG3D_SCENE_DOCUMENT_MAX_SHOTS,
    shotNameDraft,
    isCapturing,
    isRestoringScene,
    physicsInteractionLocked,
    setShotNameDraft,
    captureCurrentShot,
    duplicateActiveShot,
    Copy,
    shotBatchSelectedIds,
    savedShots,
    setShotBatchExcludedIds,
    shotBatchExportHeight,
    setShotBatchExportHeight,
    LT_EXPORT_HEIGHTS,
    selectedShotBatchPasses,
    STUDIO_BG3D_SHOT_BATCH_PASSES,
    shotBatchPasses,
    setShotBatchPasses,
    STUDIO_BG3D_SHOT_BATCH_PASS_LABELS,
    shotBatchIncludeLayeredPsd,
    setShotBatchIncludeLayeredPsd,
    shotBatchIncludeContactSheet,
    setShotBatchIncludeContactSheet,
    recoveryScope,
    shotBatchBlockedReason,
    exportSavedShotsAsZip,
    isBatchRenderingShots,
    Loader2,
    Save,
    shotBatchRecoverySummary,
    shotBatchProgress,
    shotBatchExcludedIds,
    applySavedShot,
    moveSavedShot,
    removeSavedShot,
    Trash2,
    CAMERA_PRESETS,
    applyCameraPreset,
    zoomCameraBy,
    ZoomIn,
    ZoomOut,
    Aperture,
    isMainOrtho,
    LtRangeControl,
    STUDIO_BG3D_LENS_MIN_FOCAL_MM,
    STUDIO_BG3D_LENS_MAX_FOCAL_MM,
    currentFocalLengthMm,
    updateCameraLens,
    previewCameraLens,
    finishCameraLensGesture,
    studioBg3dFocalLengthToFovDegrees,
    STUDIO_BG3D_LENS_PRESETS,
    LtToggleRow,
    twoPointPerspectiveActive,
    applyTwoPointPerspective,
    RotateCcw,
    lineArtPreview,
    setLineArtPreview,
    transparentInsert,
    updateBackgroundTransparency,
    SunMoon,
    STUDIO_BG3D_MOOD_RIGS,
    appliedMoodRig,
    applyMoodRig,
    updateLightingSettings,
    finishLtDocumentGesture,
    updateRenderExposure,
    sunLightState,
    STUDIO_BG3D_SUN_TIME_PRESETS,
    sunRigConfig,
    applySunRigConfig,
    formatBg3dSunTime,
    Globe,
    BG_SKY_PRESETS,
    skyPresetId,
    updateBackgroundSettings,
    selectedSky,
    panoramaRotation,
    normalizePanoramaRotationDegrees,
    PanoramaRotationNumberField,
    CircleDashed,
    STUDIO_BG3D_FOG_PRESETS,
    getSkyPreset,
    fogNear,
    fogSliderMax,
    STUDIO_BG3D_FOG_MIN_GAP,
    fogFar,
    Scissors,
    sectionPlane,
    setSectionPlane,
    STUDIO_BG3D_SECTION_AXES,
    STUDIO_BG3D_SECTION_AXIS_LABELS,
    STUDIO_BG3D_SECTION_OFFSET_LIMIT,
    scaleGuideVisible,
    setScaleGuideVisible,
    Ruler,
  } = context;
  const cameraControlsDisabled =
    isCapturing || isBatchRenderingShots || isRestoringScene || physicsInteractionLocked;
  const aiReferenceActionDisabled =
    aiReferenceDisabled || cameraControlsDisabled;
  const currentNearClip = resolveStudioBg3dCameraNearClip(
    sceneBaseDocument.camera.nearClip,
  );
  const currentNearClipLog = Math.log10(currentNearClip);
  const currentDutchRollDegrees = Math.round(
    readStudioBg3dCameraDutchRollDegrees(sceneBaseDocument.camera),
  );

  return (
<section hidden={hidden}>
                <div
                  role="tablist"
                  aria-label={translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", "보기 도구")}
                  className="mb-4 grid grid-cols-3 gap-1 rounded-xl border border-line bg-card/70 p-1"
                >
                  {VIEW_EDITOR_SECTIONS.map((section, sectionIndex) => {
                    const active = viewEditorSection === section.id;
                    return (
                      <button
                        key={section.id}
                        id={formatI18nTemplate(translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "en", "bg3d-view-tab-{v0}"), { v0: String(section.id) })}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        aria-controls={formatI18nTemplate(translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "en", "bg3d-view-section-{v0}"), { v0: String(section.id) })}
                        tabIndex={active ? 0 : -1}
                        onClick={() => setViewEditorSection(section.id)}
                        onKeyDown={(event) => {
                          let nextIndex: number;
                          if (event.key === "ArrowRight" || event.key === "ArrowDown") {
                            nextIndex = (sectionIndex + 1) % VIEW_EDITOR_SECTIONS.length;
                          } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
                            nextIndex = (sectionIndex - 1 + VIEW_EDITOR_SECTIONS.length) % VIEW_EDITOR_SECTIONS.length;
                          } else if (event.key === "Home") {
                            nextIndex = 0;
                          } else if (event.key === "End") {
                            nextIndex = VIEW_EDITOR_SECTIONS.length - 1;
                          } else {
                            return;
                          }
                          event.preventDefault();
                          const nextSection = VIEW_EDITOR_SECTIONS[nextIndex]!;
                          setViewEditorSection(nextSection.id);
                          requestAnimationFrame(() => {
                            document.getElementById(`bg3d-view-tab-${nextSection.id}`)?.focus();
                          });
                        }}
                        className={cx(
                          "min-h-11 rounded-lg px-2 text-xs font-bold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent sm:min-h-9",
                          active
                            ? "bg-accent text-on-accent shadow-sm"
                            : "text-fg-3 hover:bg-raised hover:text-fg",
                        )}
                      >
                        {section.label}
                      </button>
                    );
                  })}
                </div>

                <div
                  id="bg3d-view-section-prosuite"
                  role="tabpanel"
                  aria-labelledby="bg3d-view-tab-prosuite"
                  hidden={viewEditorSection !== "prosuite"}
                >
                  <StudioBg3dProSuitePanel
                    disabled={isCapturing || isRestoringScene}
                    onOpenPrecisionModeler={onOpenPrecisionModeler}
                  />
                </div>

                <div
                  id="bg3d-view-section-physics"
                  role="tabpanel"
                  aria-labelledby="bg3d-view-tab-physics"
                  hidden={viewEditorSection !== "physics"}
                >
                  <StudioBg3dPhysicsPanel
                    startButtonRef={physicsStartButtonRef}
                    selectedCount={selectedIds.size}
                    durationSeconds={physicsDurationSeconds}
                    gravityPreset={physicsGravityPreset}
                    groundEnabled={physicsGroundEnabled}
                    phase={physicsPhase}
                    progress={physicsProgress}
                    unavailableReason={physicsSelectionUnavailableReason}
                    errorMessage={physicsError}
                    onDurationChange={setPhysicsDurationSeconds}
                    onGravityPresetChange={setPhysicsGravityPreset}
                    onGroundEnabledChange={setPhysicsGroundEnabled}
                    onStart={handleStartPhysicsPreview}
                  />
                </div>

                <div
                  id="bg3d-view-section-camera"
                  role="tabpanel"
                  aria-labelledby="bg3d-view-tab-camera"
                  hidden={viewEditorSection !== "camera"}
                >
                  <h3 className="mb-2 flex items-center gap-1.5 text-sm font-bold text-fg">
                  <Camera size={15} className="text-accent" aria-hidden />
                  {translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", "카메라")}</h3>

                <div className="mb-5 rounded-xl border border-line bg-card/60 p-3">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <h4 className="text-xs font-bold text-fg">{translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", "컷 · 샷 보드")}</h4>
                      <p className="mt-0.5 text-xs leading-relaxed text-fg-3">
                        {translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", "카메라 북마크는 카메라와 오브젝트 표시, 조명, 배경, LT 설정을 장면 안에 함께 기록해요. 한 장면에서 여러 웹툰 칸을 빠르게 오갈 수 있어요.")}</p>
                    </div>
                    <span className="shrink-0 rounded-full border border-line bg-raised px-2 py-1 text-xs font-semibold tabular-nums text-fg-3">
                      {sceneBaseDocument.shots?.length ?? 0}/{STUDIO_BG3D_SCENE_DOCUMENT_MAX_SHOTS}
                    </span>
                  </div>

                  <label className="mt-3 block text-xs font-semibold text-fg-2">
                    {translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", "컷 이름")}<input
                      type="text"
                      value={shotNameDraft}
                      maxLength={80}
                      disabled={isCapturing || isRestoringScene || physicsInteractionLocked}
                      placeholder={formatI18nTemplate(translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", "컷 {v0}"), { v0: String((sceneBaseDocument.shots?.length ?? 0) + 1) })}
                      onChange={(event) => setShotNameDraft(event.target.value)}
                      className="mt-1 min-h-11 w-full rounded-lg border border-line bg-card px-3 text-xs text-fg placeholder:text-fg-3 focus-visible:border-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-9"
                    />
                  </label>
                  <div className="mt-2 grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      className={cx(CONTROL_BUTTON, "border-accent bg-accent text-on-accent hover:opacity-90")}
                      disabled={
                        isCapturing ||
                        isRestoringScene ||
                        physicsInteractionLocked ||
                        (sceneBaseDocument.shots?.length ?? 0) >= STUDIO_BG3D_SCENE_DOCUMENT_MAX_SHOTS
                      }
                      onClick={captureCurrentShot}
                    >
                      <Camera size={14} aria-hidden />
                      {translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", "현재 컷 기록")}</button>
                    <button
                      type="button"
                      className={cx(CONTROL_BUTTON, "border-line bg-card text-fg-2 hover:bg-raised hover:text-fg")}
                      disabled={
                        isCapturing ||
                        isRestoringScene ||
                        physicsInteractionLocked ||
                        !sceneBaseDocument.activeShotId ||
                        (sceneBaseDocument.shots?.length ?? 0) >= STUDIO_BG3D_SCENE_DOCUMENT_MAX_SHOTS
                      }
                      onClick={duplicateActiveShot}
                    >
                      <Copy size={14} aria-hidden />
                      {translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", "선택 컷 복제")}</button>
                  </div>
                  {onUseCurrentFrameAsAiReference ? (
                    <StudioBg3dAiReferenceAction
                      busy={aiReferenceBusy}
                      disabled={aiReferenceActionDisabled}
                      onUseCurrentFrameAsAiReference={onUseCurrentFrameAsAiReference}
                      CameraIcon={Camera}
                      LoaderIcon={Loader2}
                    />
                  ) : null}
                  <div className="mt-3 rounded-lg border border-line bg-panel/70 p-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-fg-2">
                        {translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", "배치 대상 ")}{shotBatchSelectedIds.length}/{savedShots.length}{translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", "컷")}</span>
                      <span className="flex gap-1">
                        <button
                          type="button"
                          className="min-h-11 min-w-11 rounded-md border border-line bg-card px-2 text-xs font-semibold text-fg-3 hover:bg-raised hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-40 sm:min-h-8 sm:min-w-0"
                          disabled={isCapturing || savedShots.length === 0}
                          onClick={() => setShotBatchExcludedIds(new Set())}
                        >
                          {translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", "전체")}</button>
                        <button
                          type="button"
                          className="min-h-11 min-w-11 rounded-md border border-line bg-card px-2 text-xs font-semibold text-fg-3 hover:bg-raised hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-40 sm:min-h-8 sm:min-w-0"
                          disabled={isCapturing || savedShots.length === 0}
                          onClick={() => setShotBatchExcludedIds(new Set(savedShots.map(({ id }) => id)))}
                        >
                          {translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", "해제")}</button>
                      </span>
                    </div>
                    <label className="mt-2 flex min-h-10 items-center justify-between gap-2 border-t border-line/70 pt-2 text-xs font-semibold text-fg-3">
                      {translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", "배치 출력 최대 높이")}<select
                        value={String(shotBatchExportHeight)}
                        disabled={isCapturing}
                        onChange={(event) => setShotBatchExportHeight(
                          event.target.value === "per-shot"
                            ? "per-shot"
                            : Number(event.target.value),
                        )}
                        className="min-h-11 rounded-lg border border-line bg-card px-2 text-xs text-fg focus-visible:border-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent sm:min-h-9"
                      >
                        <option value="per-shot">{translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", "컷별 저장 최대값")}</option>
                        {LT_EXPORT_HEIGHTS.map((height) => (
                          <option key={height} value={height}>{formatNumber(height)} {translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", "px 최대")}</option>
                        ))}
                      </select>
                    </label>
                    <p className="mt-2 text-xs leading-relaxed text-fg-3">
                      {tiledCopy("Three 캡처는 큰 PNG를 타일로 분할해 최대 4096px까지 출력해요. 선·톤의 위치와 굵기를 유지해요. 큰 타일 PSD는 지원하지 않으며 출력 형식을 직접 선택해야 해요. 최대 변 길이에 따라 높이는 줄어들 수 있어요. 커스텀 셰이더, 포인트, 화면 기반 굴절은 지원하지 않아요.", "Three capture renders large PNGs in bounded tiles up to 4096 px, preserving line and tone alignment. Large tiled PSD is unsupported and requires an explicit output choice. The maximum edge can still reduce the height. Custom shaders, points and screen-space refraction are unsupported.")}
                    </p>
                    <p className="mt-2 rounded-lg border border-accent/30 bg-accent/5 px-2.5 py-2 text-xs leading-relaxed text-fg-2">
                      {translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", "PNG 렌더 패스에 선화를 넣고, 위 '컷 · 샷 보드'에서 현재 컷을 기록해 배치할 대상을 고른 다음, 아래 버튼으로 ZIP을 내려받으세요.")}
                    </p>
                    <fieldset className="mt-2">
                      <legend className="text-xs font-semibold text-fg-3">
                        {translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", "PNG 렌더 패스 ")}{selectedShotBatchPasses.length}/{STUDIO_BG3D_SHOT_BATCH_PASSES.length}
                      </legend>
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {STUDIO_BG3D_SHOT_BATCH_PASSES.map((pass) => (
                          <label
                            key={pass}
                            className={cx(
                              "flex min-h-11 cursor-pointer items-center gap-1.5 rounded-lg border px-2 text-xs font-semibold sm:min-h-9",
                              shotBatchPasses.has(pass)
                                ? "border-accent/60 bg-accent-soft text-accent"
                                : "border-line bg-card text-fg-3 hover:bg-raised hover:text-fg",
                              isCapturing && "cursor-not-allowed opacity-45",
                            )}
                          >
                            <input
                              type="checkbox"
                              checked={shotBatchPasses.has(pass)}
                              disabled={isCapturing}
                              onChange={(event) => setShotBatchPasses((current) => {
                                const next = new Set(current);
                                if (event.target.checked) next.add(pass);
                                else next.delete(pass);
                                return next;
                              })}
                              className="size-3.5 accent-accent"
                            />
                            {STUDIO_BG3D_SHOT_BATCH_PASS_LABELS[pass]}
                          </label>
                        ))}
                      </div>
                      <label className="mt-2 flex min-h-10 cursor-pointer items-start gap-2 rounded-lg border border-line bg-card px-2.5 py-2 text-xs text-fg-2">
                        <input
                          type="checkbox"
                          checked={shotBatchIncludeLayeredPsd}
                          disabled={isCapturing}
                          onChange={(event) => setShotBatchIncludeLayeredPsd(event.target.checked)}
                          className="mt-0.5 size-3.5 accent-accent"
                        />
                        <span>
                          {translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", "컷별 레이어 PSD도 포함")}<span className="mt-0.5 block font-normal leading-relaxed text-fg-3">
                            {tiledCopy("모든 컷의 PSD가 준비되어야 다운로드해요.", "Every shot must have its PSD ready before download.")}</span>
                        </span>
                      </label>
                      <StudioBg3dPsdOutputNotice includeLayeredPsd={shotBatchIncludeLayeredPsd} disabled={isCapturing} onSelectPng={() => setShotBatchIncludeLayeredPsd(false)} />
                      <label className="mt-2 flex min-h-10 cursor-pointer items-start gap-2 rounded-lg border border-line bg-card px-2.5 py-2 text-xs text-fg-2">
                        <input
                          type="checkbox"
                          checked={shotBatchIncludeContactSheet}
                          disabled={isCapturing}
                          onChange={(event) => setShotBatchIncludeContactSheet(event.target.checked)}
                          className="mt-0.5 size-3.5 accent-accent"
                        />
                        <span>
                          {translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", "컷 검수용 모음 시트 포함")}<span className="mt-0.5 block font-normal leading-relaxed text-fg-3">
                            {translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", "컷마다 선·음영 합성본, 원본, 분리 그림 순으로 대표 PNG를 모으고, 12컷씩 한눈에 보는 검수용 모음 시트를 만들어요. 미지원 브라우저에서는 PNG 패키지만 유지해요.")}</span>
                        </span>
                      </label>
                    </fieldset>
                  </div>
                  <button
                    type="button"
                    className={cx(CONTROL_BUTTON, "mt-2 w-full border-line bg-panel text-fg-2 hover:bg-raised hover:text-fg")}
                    disabled={
                      recoveryScope === null ||
                      shotBatchBlockedReason !== null ||
                      shotBatchSelectedIds.length === 0 ||
                      selectedShotBatchPasses.length === 0
                    }
                    onClick={() => void exportSavedShotsAsZip()}
                  >
                    {isBatchRenderingShots ? (
                      <Loader2 size={14} className="animate-spin motion-reduce:animate-none" aria-hidden />
                    ) : (
                      <Save size={14} aria-hidden />
                    )}
                    {shotBatchRecoverySummary ? translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", "보존 작업 확인 · ") : ""}
                    {translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", "선택 ")}{shotBatchSelectedIds.length}{translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", "컷 · ")}{selectedShotBatchPasses.length}{translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", "패스")}{shotBatchIncludeContactSheet ? translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", " + 콘택트") : ""}
                    {shotBatchIncludeLayeredPsd ? translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "en", " + PSD") : ""} {translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "en", "ZIP")}</button>
                  <p className="mt-1.5 text-xs leading-relaxed text-fg-3 [word-break:keep-all]">
                    {translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", "한 번의 화면 캡처로 원본·선화·음영·깊이 이미지를 함께 만들어요. 끄고 내보낸 레이어는 빠진 이유를 기록하며, 한 번에 최대 64컷(총 384MB 이하, PNG 448장·PSD 64개·모음 시트 6장)까지 내려받을 수 있어요.")}</p>
                  {shotBatchRecoverySummary ? (
                    <p className="mt-1.5 rounded-lg border border-accent/35 bg-accent-soft px-2.5 py-2 text-xs leading-relaxed text-accent [word-break:keep-all]">
                      {tiledCopy("완성된 ", "Prepared ")} {shotBatchRecoverySummary.completedShots}/{shotBatchRecoverySummary.totalShots}{translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", "컷 결과를")}{shotBatchRecoverySummary.mode === "durable"
                        ? translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", " 브라우저 안전 저장소에")
                        : translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", " 현재 탭 메모리에")} {translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", "보관했어요. 장면과 선택·해상도·렌더 설정이 같으면 이미 만든 컷은 다시 그리지 않고 재사용해요.")}{shotBatchRecoverySummary.downloadRequested
                        ? shotBatchRecoverySummary.mode === "durable"
                          ? translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", " 내려받기 요청 후에도 이 브라우저에서 최대 24시간 다시 패키징할 수 있어요.")
                          : translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", " 내려받기 요청 후 현재 탭을 유지하는 동안 최대 24시간 다시 패키징할 수 있어요. 새로고침하거나 탭을 닫으면 사라져요.")
                        : ""}
                      {shotBatchRecoverySummary.degradedReason
                        ? formatI18nTemplate(translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", " {v0} 새로고침 전에 ZIP을 저장해 주세요."), { v0: resolveStudioBg3dShotBatchRecoveryDegradedReason(shotBatchRecoverySummary.degradedReason) })
                        : ""}
                    </p>
                  ) : null}
                  {shotBatchProgress ? (
                    <div className="mt-2 rounded-lg border border-line bg-panel px-2.5 py-2" role="status" aria-live="polite">
                      <div className="flex items-center justify-between gap-2 text-xs text-fg-3">
                        <span className="min-w-0 truncate">
                          {shotBatchProgress.stage === "render"
                            ? translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", "렌더")
                            : shotBatchProgress.stage === "contact"
                              ? translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", "콘택트")
                              : translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", "패키지")} · {shotBatchProgress.label}
                        </span>
                        <span className="shrink-0 tabular-nums">
                          {shotBatchProgress.completed}/{shotBatchProgress.total}
                        </span>
                      </div>
                      <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-raised">
                        <div
                          className="h-full rounded-full bg-accent transition-[width]"
                          style={{
                            width: `${Math.round(
                              (shotBatchProgress.completed / Math.max(1, shotBatchProgress.total)) * 100,
                            )}%`,
                          }}
                        />
                      </div>
                    </div>
                  ) : null}

                  {(sceneBaseDocument.shots?.length ?? 0) > 0 ? (
                    <ul
                      aria-label={translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", "저장된 컷")}
                      className="mt-3 max-h-48 space-y-1 overflow-y-auto overscroll-contain pr-1"
                    >
                      {sceneBaseDocument.shots?.map((shot, index) => {
                        const active = sceneBaseDocument.activeShotId === shot.id;
                        return (
                          <li key={shot.id} className="flex items-stretch gap-1">
                            <label className="grid min-h-11 w-11 shrink-0 cursor-pointer place-items-center rounded-lg border border-transparent hover:border-line hover:bg-raised sm:min-h-9 sm:w-8">
                              <span className="sr-only">{shot.name} {translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", "배치 렌더 선택")}</span>
                              <input
                                type="checkbox"
                                aria-label={formatI18nTemplate(translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", "{v0} 배치 렌더 선택"), { v0: String(shot.name) })}
                                checked={!shotBatchExcludedIds.has(shot.id)}
                                disabled={isCapturing || isRestoringScene || physicsInteractionLocked}
                                onChange={(event) => setShotBatchExcludedIds((current) => {
                                  const next = new Set(current);
                                  if (event.target.checked) next.delete(shot.id);
                                  else next.add(shot.id);
                                  return next;
                                })}
                                className="size-4 accent-accent"
                              />
                            </label>
                            <button
                              type="button"
                              aria-current={active ? "true" : undefined}
                              disabled={isCapturing || isRestoringScene || physicsInteractionLocked}
                              onClick={() => applySavedShot(shot.id)}
                              className={cx(
                                "flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-lg border px-2.5 py-2 text-left text-xs transition-colors sm:min-h-9",
                                active
                                  ? "border-accent/60 bg-accent-soft font-bold text-accent"
                                  : "border-transparent text-fg-2 hover:border-line hover:bg-raised hover:text-fg",
                              )}
                            >
                              <span className="w-5 shrink-0 text-right text-xs tabular-nums text-fg-3">
                                {index + 1}
                              </span>
                              <span className="min-w-0 flex-1 truncate">{shot.name}</span>
                              {active ? (
                                <span className="shrink-0 rounded-full bg-accent px-1.5 py-0.5 text-xs font-bold text-on-accent">
                                  {translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", "마지막 선택")}</span>
                              ) : null}
                            </button>
                            <div className="flex shrink-0 items-stretch overflow-hidden rounded-lg border border-line bg-card">
                              <button
                                type="button"
                                aria-label={formatI18nTemplate(translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", "{v0} 위로 이동"), { v0: String(shot.name) })}
                                title={translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", "위로 이동")}
                                disabled={
                                  index === 0 ||
                                  isCapturing ||
                                  isRestoringScene ||
                                  physicsInteractionLocked
                                }
                                onClick={() => moveSavedShot(shot.id, index - 1)}
                                className="grid min-h-11 w-11 place-items-center border-r border-line text-xs font-bold text-fg-3 hover:bg-raised hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-35 sm:min-h-9 sm:w-9"
                              >
                                ↑
                              </button>
                              <button
                                type="button"
                                aria-label={formatI18nTemplate(translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", "{v0} 아래로 이동"), { v0: String(shot.name) })}
                                title={translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", "아래로 이동")}
                                disabled={
                                  index === (sceneBaseDocument.shots?.length ?? 0) - 1 ||
                                  isCapturing ||
                                  isRestoringScene ||
                                  physicsInteractionLocked
                                }
                                onClick={() => moveSavedShot(shot.id, index + 1)}
                                className="grid min-h-11 w-11 place-items-center border-r border-line text-xs font-bold text-fg-3 hover:bg-raised hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-35 sm:min-h-9 sm:w-9"
                              >
                                ↓
                              </button>
                              <button
                                type="button"
                                aria-label={formatI18nTemplate(translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", "{v0} 삭제"), { v0: String(shot.name) })}
                                title={translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", "삭제 · 실행 취소 가능")}
                                disabled={isCapturing || isRestoringScene || physicsInteractionLocked}
                                onClick={() => removeSavedShot(shot.id)}
                                className="grid min-h-11 w-11 place-items-center text-fg-3 hover:bg-accent-soft hover:text-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-35 sm:min-h-9 sm:w-9"
                              >
                                <Trash2 size={13} aria-hidden />
                              </button>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  ) : (
                    <p className="mt-3 rounded-lg border border-dashed border-line px-3 py-2.5 text-center text-xs leading-relaxed text-fg-3">
                      {translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", "원하는 구도를 만든 뒤 현재 컷을 기록하세요. 같은 3D 장면에서 여러 웹툰 칸을 빠르게 오갈 수 있어요.")}</p>
                  )}
                </div>

                <div className="mb-1">
                  <h4 className="text-xs font-bold text-fg">{translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", "카메라 앵글 프리셋")}</h4>
                  <p className="mt-0.5 text-xs leading-relaxed text-fg-3">
                    {translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", "눌러서 바로 구도를 잡으세요. 마음에 드는 구도는 위 '컷 · 샷 보드'에서 카메라 북마크로 기록해 두면 언제든 돌아올 수 있어요.")}</p>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {Object.entries(CAMERA_PRESETS).map(([id, preset]) => (
                    <button
                      key={id}
                      type="button"
                      className={cx(CONTROL_BUTTON, "border-line bg-card text-fg-2 hover:bg-raised hover:text-fg")}
                      title={translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", CAMERA_PRESET_TOOLTIPS[id] ?? `${preset.label} 구도로 카메라를 이동해요.`)}
                      disabled={isCapturing || isBatchRenderingShots || isRestoringScene || physicsInteractionLocked}
                      onClick={() => applyCameraPreset(id)}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>

                <StudioBg3dSceneCompositionPresetPanel camera={sceneBaseDocument.camera} lighting={sceneBaseDocument.lighting} exposure={sceneBaseDocument.render.exposure} disabled={cameraControlsDisabled}
                  onApplyScenePack={(result) => {
                    updateCameraLens(() => result.camera);
                    updateLightingSettings(result.lighting);
                    updateRenderExposure(result.exposure);
                    applySunRigConfig({ timeOfDayHours: result.sunTimeHours });
                    finishLtDocumentGesture();
                  }} />

                {onCaptureMultiAngleBatch ? (
                  <StudioBg3dMultiAngleCapturePanel
                    document={sceneBaseDocument}
                    disabled={isCapturing || isRestoringScene || physicsInteractionLocked}
                    onBatchCaptured={onCaptureMultiAngleBatch}
                    onInsertCandidate={(appliedDocument) => {
                      // 후보 삽입은 기존 샷 적용 경로를 그대로 쓴다(히스토리·잠금 일원화).
                      if (appliedDocument.activeShotId) {
                        applySavedShot(appliedDocument.activeShotId);
                      }
                    }}
                  />
                ) : null}

                <div className="mt-4 flex items-center gap-2">
                  <button
                    type="button"
                    className={cx(CONTROL_BUTTON, "flex-1 border-line bg-card text-fg-2 hover:bg-raised hover:text-fg")}
                    disabled={isCapturing || isBatchRenderingShots || isRestoringScene || physicsInteractionLocked}
                    onClick={() => zoomCameraBy(0.82)}
                  >
                    <ZoomIn size={14} aria-hidden />
                    {translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", "확대")}</button>
                  <button
                    type="button"
                    className={cx(CONTROL_BUTTON, "flex-1 border-line bg-card text-fg-2 hover:bg-raised hover:text-fg")}
                    disabled={isCapturing || isBatchRenderingShots || isRestoringScene || physicsInteractionLocked}
                    onClick={() => zoomCameraBy(1.22)}
                  >
                    <ZoomOut size={14} aria-hidden />
                    {translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", "축소")}</button>
                </div>

                <div className="mt-5 border-t border-line pt-4">
                  <div className="mb-2 flex items-center justify-between gap-3">
                    <h3 className="flex items-center gap-1.5 text-sm font-bold text-fg">
                      <Aperture size={15} className="text-accent" aria-hidden />
                      {translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", "렌즈 · 투영")}</h3>
                    <span className="rounded-full border border-line bg-card px-2 py-1 text-xs font-semibold text-fg-3">
                      {translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", "35mm 환산")}</span>
                  </div>
                  <div
                    className={cx(
                      "rounded-xl border border-line bg-card/70 px-3 py-2",
                      isMainOrtho && "opacity-45",
                    )}
                  >
                    <LtRangeControl
                      id="bg3d-lens-focal"
                      label={translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", "초점거리")}
                      min={STUDIO_BG3D_LENS_MIN_FOCAL_MM}
                      max={STUDIO_BG3D_LENS_MAX_FOCAL_MM}
                      step={1}
                      value={currentFocalLengthMm}
                      valueText={formatI18nTemplate(translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "en", "{v0}mm · {v1}°"), { v0: String(currentFocalLengthMm), v1: String(Math.round(sceneBaseDocument.camera.fovDegrees)) })}
                      disabled={isCapturing || isBatchRenderingShots || isRestoringScene || physicsInteractionLocked || isMainOrtho}
                      onChange={(focalLengthMm) => previewCameraLens(() => ({
                        fovDegrees: studioBg3dFocalLengthToFovDegrees(focalLengthMm),
                      }))}
                      onChangeEnd={finishCameraLensGesture}
                    />
                    <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label={translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", "렌즈 프리셋")}>
                      {STUDIO_BG3D_LENS_PRESETS.map((preset) => (
                        <button
                          key={preset.focalLengthMm}
                          type="button"
                          aria-pressed={currentFocalLengthMm === preset.focalLengthMm}
                          disabled={isCapturing || isBatchRenderingShots || isRestoringScene || physicsInteractionLocked || isMainOrtho}
                          className={cx(
                            "rounded-full border border-line bg-card px-2.5 py-1 text-xs font-semibold text-fg-3 transition-colors hover:bg-raised hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-45",
                            currentFocalLengthMm === preset.focalLengthMm &&
                              "border-accent/60 bg-accent-soft text-accent",
                          )}
                          onClick={() => updateCameraLens(() => ({
                            fovDegrees: studioBg3dFocalLengthToFovDegrees(preset.focalLengthMm),
                          }))}
                        >
                          {preset.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <LtToggleRow
                    label={translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", "직교 투영(설계도·아이소메트릭)")}
                    checked={isMainOrtho}
                    disabled={cameraControlsDisabled}
                    onChange={(orthographic) => updateCameraLens(() => ({
                      projection: orthographic ? "orthographic" : "perspective",
                    }))}
                  />
                  <div className="mt-1.5 flex items-center gap-2.5 rounded-lg border border-line/70 bg-panel/60 px-2.5 py-1.5 [word-break:keep-all]">
                    <svg viewBox="0 0 88 34" fill="none" aria-hidden="true" className="h-8 w-[88px] shrink-0 text-fg">
                      {/* 원근 투영 */}
                      <rect x="1" y="1" width="40" height="32" rx="3" fill={!isMainOrtho ? "var(--color-accent)" : "currentColor"} fillOpacity={!isMainOrtho ? "0.1" : "0.04"} stroke={!isMainOrtho ? "var(--color-accent)" : "currentColor"} strokeOpacity={!isMainOrtho ? "0.8" : "0.24"} strokeWidth="1.1" />
                      <polygon points="8,26 17,10 25,10 34,26" stroke={!isMainOrtho ? "var(--color-accent)" : "currentColor"} strokeWidth="1.2" fill="none" />
                      <line x1="17" y1="10" x2="21" y2="5" stroke="currentColor" strokeOpacity="0.3" strokeDasharray="2 1.5" strokeWidth="0.9" />
                      <line x1="25" y1="10" x2="21" y2="5" stroke="currentColor" strokeOpacity="0.3" strokeDasharray="2 1.5" strokeWidth="0.9" />
                      {/* 직교 투영 */}
                      <rect x="47" y="1" width="40" height="32" rx="3" fill={isMainOrtho ? "var(--color-accent)" : "currentColor"} fillOpacity={isMainOrtho ? "0.1" : "0.04"} stroke={isMainOrtho ? "var(--color-accent)" : "currentColor"} strokeOpacity={isMainOrtho ? "0.8" : "0.24"} strokeWidth="1.1" />
                      <polygon points="56,24 66,18 78,18 68,24" stroke={isMainOrtho ? "var(--color-accent)" : "currentColor"} strokeWidth="1.1" fill="none" />
                      <polygon points="56,14 66,8 78,8 68,14" stroke={isMainOrtho ? "var(--color-accent)" : "currentColor"} strokeWidth="1.2" fill={isMainOrtho ? "var(--color-accent)" : "currentColor"} fillOpacity="0.12" />
                      <line x1="56" y1="14" x2="56" y2="24" stroke="currentColor" strokeWidth="1.1" />
                      <line x1="68" y1="14" x2="68" y2="24" stroke="currentColor" strokeWidth="1.1" />
                      <line x1="78" y1="8" x2="78" y2="18" stroke="currentColor" strokeWidth="1.1" />
                    </svg>
                    <p className="text-[11px] leading-snug text-fg-3">
                      {isMainOrtho
                        ? translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", "직교 투영: 먼 물체도 크기가 줄지 않아 도면·가구 배치 확인에 좋아요.")
                        : translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", "원근 투영: 눈으로 보는 것처럼 거리감과 소실점이 자연스럽게 잡혀요.")}
                    </p>
                  </div>

                  <div className="mt-2 rounded-xl border border-line bg-card/70 px-3 py-2">
                    <LtRangeControl
                      id="bg3d-camera-near-clip"
                      label={translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", "근접 절단")}
                      min={Math.log10(STUDIO_BG3D_CAMERA_MIN_NEAR_CLIP)}
                      max={Math.log10(STUDIO_BG3D_CAMERA_MAX_NEAR_CLIP)}
                      step={0.01}
                      value={currentNearClipLog}
                      valueText={`${round(currentNearClip, currentNearClip < 1 ? 3 : 2)}m`}
                      disabled={cameraControlsDisabled}
                      onChange={(logValue) => {
                        const nearClip = Math.min(
                          STUDIO_BG3D_CAMERA_MAX_NEAR_CLIP,
                          Math.max(
                            STUDIO_BG3D_CAMERA_MIN_NEAR_CLIP,
                            Number((10 ** logValue).toPrecision(6)),
                          ),
                        );
                        previewCameraLens(() => ({ nearClip }));
                      }}
                      onChangeEnd={finishCameraLensGesture}
                    />
                    <LtRangeControl
                      id="bg3d-camera-dutch-roll"
                      label={translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", "더치 앵글")}
                      min={STUDIO_BG3D_CAMERA_MIN_DUTCH_ROLL_DEGREES}
                      max={STUDIO_BG3D_CAMERA_MAX_DUTCH_ROLL_DEGREES}
                      step={1}
                      value={currentDutchRollDegrees}
                      valueText={`${currentDutchRollDegrees}°`}
                      disabled={cameraControlsDisabled}
                      onChange={(degrees) => previewCameraLens((view) => {
                        const up = createStudioBg3dCameraUpForDutchRoll(view, degrees);
                        return up ? { up } : {};
                      })}
                      onChangeEnd={finishCameraLensGesture}
                    />
                    <div className="mt-1 grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        disabled={
                          cameraControlsDisabled ||
                          currentNearClip === STUDIO_BG3D_CAMERA_DEFAULT_NEAR_CLIP
                        }
                        className={cx(
                          CONTROL_BUTTON,
                          "border-line bg-panel px-2 text-fg-2 hover:bg-raised hover:text-fg",
                        )}
                        onClick={() => updateCameraLens(() => ({
                          nearClip: STUDIO_BG3D_CAMERA_DEFAULT_NEAR_CLIP,
                        }))}
                      >
                        <RotateCcw size={14} aria-hidden />
                        {translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", "절단 초기화")}</button>
                      <button
                        type="button"
                        disabled={cameraControlsDisabled || currentDutchRollDegrees === 0}
                        className={cx(
                          CONTROL_BUTTON,
                          "border-line bg-panel px-2 text-fg-2 hover:bg-raised hover:text-fg",
                        )}
                        onClick={() => updateCameraLens((view) => {
                          const up = createStudioBg3dCameraUpForDutchRoll(view, 0);
                          return up ? { up } : {};
                        })}
                      >
                        <RotateCcw size={14} aria-hidden />
                        {translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", "수평 맞춤")}</button>
                    </div>
                    <p className="mt-2 text-xs leading-relaxed text-fg-3">
                      {translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", "근접 절단은 카메라 앞의 벽과 천장을 잘라 실내 구도를 잡아요. 더치 앵글은 화면만 기울이고, 컷을 저장하거나 실행 취소하거나 LT로 내보내도 그대로 유지돼요.")}</p>
                  </div>

                  <StudioBg3dLensShiftControls
                    lensShift={sceneBaseDocument.camera.lensShift}
                    disabled={cameraControlsDisabled || isMainOrtho}
                    twoPointPerspectiveActive={twoPointPerspectiveActive}
                    onPreviewShift={(lensShift) => previewCameraLens(() => ({ lensShift }))}
                    onFinishShift={finishCameraLensGesture}
                    onResetShift={() => updateCameraLens(() => ({ lensShift: [0, 0] }))}
                    onApplyTwoPointPerspective={applyTwoPointPerspective}
                    camera={sceneBaseDocument.camera} exportAspectRatio={sceneBaseDocument.output.exportAspectRatio ?? null}
                    onSyncCameraTo2dPerspective={onSyncCameraTo2dPerspective}
                  />
                </div>

                <div className="mt-5 border-t border-line pt-4">
                  <label className="flex items-start gap-2.5">
                    <input
                      type="checkbox"
                      checked={lineArtPreview}
                      disabled={isCapturing}
                      onChange={(e) => setLineArtPreview(e.target.checked)}
                      className="mt-0.5 size-4 accent-accent"
                    />
                    <span className="block text-xs font-bold text-fg">
                      {translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", "선화로 보기")}<span className="mt-0.5 block text-xs font-normal leading-relaxed text-fg-3">
                        {translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", "화면용 선화 미리보기예요. 실제 추가 시에는 LT 탭 설정으로 톤, 재질선, 주선을 각각 계산해 별도 레이어로 만들어요.")}</span>
                    </span>
                  </label>
                  <label className="mt-3 flex items-start gap-2.5">
                    <input
                      type="checkbox"
                      checked={transparentInsert}
                      disabled={isCapturing}
                      onChange={(e) => updateBackgroundTransparency(e.target.checked)}
                      className="mt-0.5 size-4 accent-accent"
                    />
                    <span className="block text-xs font-bold text-fg">
                      {translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", "오브젝트 바깥을 투명하게 추출")}<span className="mt-0.5 block text-xs font-normal leading-relaxed text-fg-3">
                        {translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", "하늘색을 LT 입력에서 빼고 건물, 나무, 도형의 알파 외곽을 또렷하게 잡아요. 분리한 선과 톤을 다른 배경 위에 겹칠 때 좋아요.")}</span>
                    </span>
                  </label>
                </div>

                <div className="mt-5 border-t border-line pt-4">
                  <div className="mb-2 flex items-center justify-between gap-3">
                    <h3 className="flex items-center gap-1.5 text-sm font-bold text-fg">
                      <SunMoon size={15} className="text-accent" aria-hidden />
                      {translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", "시간대 · 무드 리그")}</h3>
                    <span className="rounded-full border border-line bg-card px-2 py-1 text-xs font-semibold text-fg-3">
                      {translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", "조명 연동")}</span>
                  </div>
                  <p className="mb-2.5 text-xs leading-relaxed text-fg-3">
                    {translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", "하늘, 안개, 키 조명과 필 조명, 노출을 한 번에 바꿔요. 버튼을 누를 때만 적용되고, 그 뒤에는 값을 하나씩 조정할 수 있어요.")}</p>
                  <div className="grid grid-cols-2 gap-2">
                    {STUDIO_BG3D_MOOD_RIGS.map((rig) => (
                      <button
                        key={rig.id}
                        type="button"
                        aria-pressed={appliedMoodRig?.id === rig.id}
                        disabled={isCapturing || isRestoringScene || physicsInteractionLocked}
                        title={rig.description}
                        className={cx(
                          CONTROL_BUTTON,
                          "justify-start gap-2 border-line bg-card text-left text-fg-2 hover:bg-raised hover:text-fg",
                          appliedMoodRig?.id === rig.id &&
                            "border-accent/60 bg-accent-soft text-accent",
                        )}
                        onClick={() => applyMoodRig(rig.id)}
                      >
                        <span
                          className="inline-block size-4 shrink-0 rounded-full border border-line/50 shadow-inner"
                          style={{ backgroundColor: rig.swatch }}
                          aria-hidden
                        />
                        <span className="truncate">{rig.label}</span>
                      </button>
                    ))}
                  </div>
                  <p className="mt-2 text-xs leading-relaxed text-fg-3" aria-live="polite">
                    {appliedMoodRig?.description ??
                      translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", "현재 하늘, 안개, 조명, 노출 값은 개별 조정된 사용자 설정이에요.")}
                  </p>
                </div>

                <StudioBg3dLightingStudio
                  lighting={sceneBaseDocument.lighting}
                  exposure={sceneBaseDocument.render.exposure}
                  disabled={isCapturing || isBatchRenderingShots || isRestoringScene || physicsInteractionLocked}
                  onUpdateLighting={updateLightingSettings}
                  onUpdateExposure={updateRenderExposure}
                  onCommitLightingHistory={finishLtDocumentGesture}
                  activeWebtoonAtmosphereId={context.activeWebtoonAtmosphereId ?? null}
                  onApplyWebtoonAtmosphere={context.applyWebtoonAtmospherePreset}
                  onApplyHdriSunTime={(sunTimeHours) => applySunRigConfig({ timeOfDayHours: sunTimeHours })}
                />

                <div className="mt-5 border-t border-line pt-4">
                  <div className="mb-2 flex items-center justify-between gap-3">
                    <h3 className="flex items-center gap-1.5 text-sm font-bold text-fg">
                      <SunMoon size={15} className="text-accent" aria-hidden />
                      {translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", "태양 · 시간대 릭")}</h3>
                    <span className="rounded-full border border-line bg-card px-2 py-1 text-xs font-semibold text-fg-3">
                      {sunLightState.mode === "sun" ? translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", "태양광") : translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", "달빛")}
                    </span>
                  </div>
                  <p className="mb-2.5 text-xs leading-relaxed text-fg-3">
                    {translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", "시각과 방위각에서 태양 방향, 색온도, 하늘을 절차 계산해 조명에 기록해요. 무드 리그와 달리 슬라이더로 연속 조정할 수 있어요.")}</p>
                  <div className="mb-2 flex flex-wrap gap-1.5" role="group" aria-label={translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", "시간대 프리셋")}>
                    {STUDIO_BG3D_SUN_TIME_PRESETS.map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        aria-pressed={Math.abs(sunRigConfig.timeOfDayHours - preset.timeOfDayHours) < 0.01}
                        disabled={isCapturing || isRestoringScene || physicsInteractionLocked}
                        className={cx(
                          "rounded-full border border-line bg-card px-2.5 py-1 text-xs font-semibold text-fg-3 transition-colors hover:bg-raised hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-45",
                          Math.abs(sunRigConfig.timeOfDayHours - preset.timeOfDayHours) < 0.01 &&
                            "border-accent/60 bg-accent-soft text-accent",
                        )}
                        onClick={() => applySunRigConfig({ timeOfDayHours: preset.timeOfDayHours })}
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                  <div className="rounded-xl border border-line bg-card/70 px-3 py-2">
                    <LtRangeControl
                      id="bg3d-sun-time"
                      label={translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", "시각")}
                      min={0}
                      max={24}
                      step={0.25}
                      value={sunRigConfig.timeOfDayHours}
                      valueText={formatBg3dSunTime(sunRigConfig.timeOfDayHours)}
                      disabled={isCapturing || isRestoringScene || physicsInteractionLocked}
                      onChange={(timeOfDayHours) => applySunRigConfig({ timeOfDayHours })}
                    />
                    <LtRangeControl
                      id="bg3d-sun-azimuth"
                      label={translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", "방위각")}
                      min={-180}
                      max={180}
                      step={5}
                      value={sunRigConfig.azimuthDeg}
                      valueText={`${sunRigConfig.azimuthDeg}°`}
                      disabled={isCapturing || isRestoringScene || physicsInteractionLocked}
                      onChange={(azimuthDeg) => applySunRigConfig({ azimuthDeg })}
                    />
                    <LtToggleRow
                      label={translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", "태양 그림자(기기 성능에 따라 자동 제한)")}
                      checked={sunRigConfig.shadowsEnabled}
                      disabled={isCapturing || isRestoringScene || physicsInteractionLocked}
                      onChange={(shadowsEnabled) => applySunRigConfig({ shadowsEnabled })}
                    />
                  </div>
                  <p className="mt-1.5 text-xs leading-relaxed text-fg-3" aria-live="polite">
                    {sunLightState.mode === "sun"
                      ? formatI18nTemplate(translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", "태양 고도 {v0}° · 색온도 {v1}K"), { v0: String(Math.round(sunLightState.sunElevationDeg)), v1: String(Math.round(sunLightState.colorTemperatureK)) })
                      : translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", "해가 지평선 아래로 내려가 달빛과 밤하늘로 바뀌었어요.")}
                  </p>
                </div>

                <div className="mt-5 border-t border-line pt-4">
                  <div className="mb-2 flex items-center justify-between gap-3">
                    <h3 className="flex items-center gap-1.5 text-sm font-bold text-fg">
                      <Globe size={15} className="text-accent" aria-hidden />
                      {translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", "360° 환경 배경")}</h3>
                    <span className="rounded-full border border-line bg-card px-2 py-1 text-xs font-semibold text-fg-3">
                      {translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", "절차적 생성")}</span>
                  </div>
                  <p className="mb-2.5 text-xs leading-relaxed text-fg-3">
                    {translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", "외부 이미지 없이 생성되어 장면과 함께 안전하게 재현돼요. 투명 추출에서는 빠지고, 불투명 LT 톤에는 현재 보이는 환경이 포함돼요.")}</p>
                  <div className="grid grid-cols-2 gap-2">
                    {BG_SKY_PRESETS.map((sky) => (
                      <button
                        key={sky.id}
                        type="button"
                        aria-pressed={skyPresetId === sky.id}
                        disabled={isCapturing}
                        title={sky.description}
                        className={cx(
                          CONTROL_BUTTON,
                          "justify-start gap-2 border-line bg-card text-left text-fg-2 hover:bg-raised hover:text-fg",
                          skyPresetId === sky.id && "border-accent/60 bg-accent-soft text-accent"
                        )}
                        onClick={() => {
                          updateBackgroundSettings({
                            mode: transparentInsert ? "transparent" : "sky-preset",
                            color: sky.clearColor,
                            skyPresetId: sky.id,
                          });
                          finishLtDocumentGesture();
                        }}
                      >
                        <span
                          className="inline-block size-4 shrink-0 rounded-full border border-line/50 shadow-inner"
                          style={{ backgroundColor: sky.clearColor }}
                          aria-hidden
                        />
                        <span className="truncate">{sky.label}</span>
                      </button>
                    ))}
                  </div>
                  <p className="mt-2 text-xs leading-relaxed text-fg-3" aria-live="polite">
                    {selectedSky.description}
                  </p>

                  {selectedSky.kind === "procedural-panorama" ? (
                    <div className="mt-3 rounded-xl border border-line bg-card/70 px-3 py-2">
                      <LtRangeControl
                        id="bg3d-panorama-rotation"
                        label={translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", "수평 회전")}
                        min={-180}
                        max={180}
                        step={1}
                        value={panoramaRotation}
                        valueText={`${panoramaRotation}°`}
                        disabled={isCapturing}
                        onChange={(value) => updateBackgroundSettings({
                          panoramaRotation: normalizePanoramaRotationDegrees(value),
                        })}
                        onChangeEnd={finishLtDocumentGesture}
                      />
                      <div className="mt-2 grid grid-cols-[minmax(0,1fr)_auto] gap-2">
                        <PanoramaRotationNumberField
                          disabled={isCapturing}
                          value={panoramaRotation}
                          onCommit={(value) => {
                            updateBackgroundSettings({ panoramaRotation: value });
                            finishLtDocumentGesture();
                          }}
                        />
                        <button
                          type="button"
                          className={cx(
                            CONTROL_BUTTON,
                            "border-line bg-panel px-3 text-fg-2 hover:bg-raised hover:text-fg",
                          )}
                          disabled={isCapturing || panoramaRotation === 0}
                          onClick={() => {
                            updateBackgroundSettings({ panoramaRotation: 0 });
                            finishLtDocumentGesture();
                          }}
                        >
                          <RotateCcw size={14} aria-hidden />
                          {translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", "정면 초기화")}</button>
                      </div>
                    </div>
                  ) : null}
                </div>

                <div className="mt-5 border-t border-line pt-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h3 className="flex items-center gap-1.5 text-sm font-bold text-fg">
                        <CircleDashed size={15} className="text-accent" aria-hidden />
                        {translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", "공간 안개")}</h3>
                      <p className="mt-1 text-xs leading-relaxed text-fg-3">
                        {translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", "멀어지는 건물과 소품을 대기색에 자연스럽게 섞어 웹툰 배경의 깊이감을 만들어요.")}</p>
                    </div>
                    <label className="flex min-h-11 shrink-0 cursor-pointer items-center gap-2 rounded-lg border border-line bg-card px-2.5 text-xs font-semibold text-fg-2 sm:min-h-9">
                      <input
                        type="checkbox"
                        aria-label={translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", "3D 공간 안개 사용")}
                        checked={sceneBaseDocument.background.fogEnabled ?? false}
                        onChange={(event) => {
                          updateBackgroundSettings({ fogEnabled: event.target.checked });
                          finishLtDocumentGesture();
                        }}
                        className="size-4 accent-accent"
                      />
                      {sceneBaseDocument.background.fogEnabled ? translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", "켜짐") : translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", "꺼짐")}
                    </label>
                  </div>

                  <div
                    className={cx(
                      "mt-3 space-y-3 transition-opacity duration-150 motion-reduce:transition-none",
                      !sceneBaseDocument.background.fogEnabled && "pointer-events-none opacity-45",
                    )}
                    aria-disabled={!sceneBaseDocument.background.fogEnabled}
                  >
                    <div className="flex gap-1.5 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                      {STUDIO_BG3D_FOG_PRESETS.map((preset) => (
                        <button
                          key={preset.id}
                          type="button"
                          disabled={!sceneBaseDocument.background.fogEnabled}
                          className={cx(
                            CONTROL_BUTTON,
                            "min-h-10 shrink-0 border-line bg-card px-3 text-fg-2 hover:bg-raised hover:text-fg sm:min-h-9",
                            sceneBaseDocument.background.fogNear === preset.near &&
                              sceneBaseDocument.background.fogFar === preset.far &&
                              "border-accent/60 bg-accent-soft text-accent",
                          )}
                          onClick={() => {
                            updateBackgroundSettings({
                              fogEnabled: true,
                              fogColor: getSkyPreset(skyPresetId).clearColor,
                              fogNear: preset.near,
                              fogFar: preset.far,
                            });
                            finishLtDocumentGesture();
                          }}
                        >
                          {preset.label}
                          <span className="text-xs font-normal text-fg-3">
                            {preset.near}–{preset.far}
                          </span>
                        </button>
                      ))}
                    </div>

                    <label className="grid grid-cols-[1fr_auto] items-center gap-3 text-xs font-semibold text-fg-2">
                      {translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", "대기색")}<input
                        type="color"
                        aria-label={translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", "3D 공간 안개 색")}
                        value={sceneBaseDocument.background.fogColor ?? sceneBaseDocument.background.color}
                        disabled={!sceneBaseDocument.background.fogEnabled}
                        onChange={(event) => updateBackgroundSettings({ fogColor: event.target.value })}
                        onBlur={finishLtDocumentGesture}
                        onPointerUp={finishLtDocumentGesture}
                        className="size-11 cursor-pointer rounded-lg border border-line bg-transparent p-1 sm:size-9"
                      />
                    </label>

                    <label className="block text-xs font-semibold text-fg-2">
                      <span className="flex items-center justify-between gap-3">
                        {translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", "시작 거리")}<output className="tabular-nums text-fg">
                          {round(fogNear, 2)}
                        </output>
                      </span>
                      <input
                        type="range"
                        min="0"
                        max={fogSliderMax}
                        step="0.25"
                        value={fogNear}
                        disabled={!sceneBaseDocument.background.fogEnabled}
                        onChange={(event) => {
                          const fogNear = Number(event.target.value);
                          updateBackgroundSettings({
                            fogNear,
                            fogFar: Math.max(
                              fogNear + STUDIO_BG3D_FOG_MIN_GAP,
                              sceneBaseDocument.background.fogFar ?? 50,
                            ),
                          });
                        }}
                        onPointerUp={finishLtDocumentGesture}
                        onPointerCancel={finishLtDocumentGesture}
                        onBlur={finishLtDocumentGesture}
                        className="mt-2 w-full accent-accent"
                      />
                    </label>

                    <label className="block text-xs font-semibold text-fg-2">
                      <span className="flex items-center justify-between gap-3">
                        {translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", "완전 혼합 거리")}<output className="tabular-nums text-fg">
                          {round(fogFar, 2)}
                        </output>
                      </span>
                      <input
                        type="range"
                        min={fogNear + STUDIO_BG3D_FOG_MIN_GAP}
                        max={fogSliderMax}
                        step="0.25"
                        value={fogFar}
                        disabled={!sceneBaseDocument.background.fogEnabled}
                        onChange={(event) => updateBackgroundSettings({
                          fogFar: Math.max(
                            Number(event.target.value),
                            (sceneBaseDocument.background.fogNear ?? 10) + STUDIO_BG3D_FOG_MIN_GAP,
                          ),
                        })}
                        onPointerUp={finishLtDocumentGesture}
                        onPointerCancel={finishLtDocumentGesture}
                        onBlur={finishLtDocumentGesture}
                        className="mt-2 w-full accent-accent"
                      />
                    </label>
                    <p className="text-xs leading-relaxed text-fg-3">
                      {translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", "안개는 뷰포트와 컬러·톤 캡처에 함께 반영되며 선화 레이어의 투명 배경은 유지돼요.")}</p>
                  </div>
                </div>

                <div className="mt-5 border-t border-line pt-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h3 className="flex items-center gap-1.5 text-sm font-bold text-fg">
                        <Scissors size={15} className="text-accent" aria-hidden />
                        {translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", "단면 컷")}</h3>
                      <p className="mt-1 text-xs leading-relaxed text-fg-3">
                        {translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", "벽이나 천장을 잘라내 바깥에서 실내를 들여다보는 컷을 만들어요. 잘린 상태 그대로 캡처돼요.")}</p>
                    </div>
                    <label className="flex min-h-11 shrink-0 cursor-pointer items-center gap-2 rounded-lg border border-line bg-card px-2.5 text-xs font-semibold text-fg-2 sm:min-h-9">
                      <input
                        type="checkbox"
                        aria-label={translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", "단면 컷 사용")}
                        checked={sectionPlane.enabled}
                        onChange={(event) => setSectionPlane((current) => ({
                          ...current,
                          enabled: event.target.checked,
                        }))}
                        className="size-4 accent-accent"
                      />
                      {sectionPlane.enabled ? translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", "켜짐") : translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", "꺼짐")}
                    </label>
                  </div>
                  <div
                    className={cx(
                      "mt-3 space-y-2 transition-opacity duration-150 motion-reduce:transition-none",
                      !sectionPlane.enabled && "pointer-events-none opacity-45",
                    )}
                    aria-disabled={!sectionPlane.enabled}
                  >
                    <div className="flex gap-1.5" role="group" aria-label={translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", "단면 축")}>
                      {STUDIO_BG3D_SECTION_AXES.map((axis) => (
                        <button
                          key={axis}
                          type="button"
                          aria-pressed={sectionPlane.axis === axis}
                          disabled={!sectionPlane.enabled}
                          className={cx(
                            CONTROL_BUTTON,
                            "flex-1 border-line bg-card text-fg-2 hover:bg-raised hover:text-fg",
                            sectionPlane.axis === axis && "border-accent/60 bg-accent-soft text-accent",
                          )}
                          onClick={() => setSectionPlane((current) => ({ ...current, axis }))}
                        >
                          {STUDIO_BG3D_SECTION_AXIS_LABELS[axis]}
                        </button>
                      ))}
                    </div>
                    <LtRangeControl
                      id="bg3d-section-offset"
                      label={translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", "절단 위치")}
                      min={-STUDIO_BG3D_SECTION_OFFSET_LIMIT}
                      max={STUDIO_BG3D_SECTION_OFFSET_LIMIT}
                      step={0.1}
                      value={sectionPlane.offset}
                      valueText={`${round(sectionPlane.offset, 1)}m`}
                      disabled={!sectionPlane.enabled}
                      onChange={(offset) => setSectionPlane((current) => ({ ...current, offset }))}
                    />
                    <LtToggleRow
                      label={translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", "반대쪽 잘라내기")}
                      checked={sectionPlane.flip}
                      disabled={!sectionPlane.enabled}
                      onChange={(flip) => setSectionPlane((current) => ({ ...current, flip }))}
                    />
                  </div>
                </div>

                <div className="mt-5 border-t border-line pt-4">
                  <label className="flex items-start gap-2.5">
                    <input
                      type="checkbox"
                      checked={scaleGuideVisible}
                      onChange={(event) => setScaleGuideVisible(event.target.checked)}
                      className="mt-0.5 size-4 accent-accent"
                    />
                    <Ruler size={13} className="mt-0.5 shrink-0 text-accent" aria-hidden />
                    <span className="block text-xs font-bold text-fg">
                      {translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", "160cm 인체 스케일 가이드")}<span className="mt-0.5 block text-xs font-normal leading-relaxed text-fg-3">
                        {translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dViewPanelContent", "ko", "기준 인물 실루엣을 원점에 세워 벽 높이·가구 크기를 즉시 가늠해요. 바닥 그리드 한 칸은 1m이며, 가이드는 캡처 결과물에 포함되지 않아요.")}</span>
                    </span>
                  </label>
                </div>
                <StudioBg3dEnginePanel
                  diagnostics={engineDiagnostics}
                  plan={enginePlan}
                  preference={enginePreference}
                  inApp={engineInAppBrowser}
                  probing={engineProbing} rendererReady={!isRestoringScene}
                  deviceLostMessage={engineDeviceLostMessage}
                  frameTimeMs={engineFrameTimeMs}
                  onPreferenceChange={onEnginePreferenceChange}
                />
                <StudioBg3dBabylonDiagnostic
                  state={babylonDiagnosticState}
                  onRun={onRunBabylonDiagnostic}
                />
                </div>
              </section>
  );
}
