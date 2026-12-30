import type { MoreItem } from "@/shared/components/scene/MoreMenu";
import type { StudioPoserPageTool } from "../StudioPoserToolRow";
import { Camera, Move3d, PersonStanding, Sliders, UserRound, Wand2 } from "lucide-react";
import type { ReactElement, ReactNode, RefObject } from "react";

import type { Studio3dPoseQuickGizmoBarProps } from "../Studio3dPoseQuickGizmoBar";
import type { AnatomicalPinState, GizmoManipulationMode, HandGripQuickPresetId, QuickBodyRegionId, QuickCameraLensPresetId, QuickExpressionPresetId } from "../studio-3d-tactile-pose-controls";
import type { StudioAsset3dMannequinPosePresetId } from "../studio-asset3d-character-lab-diorama-catalog";
import type { StudioMannequinBodyParams } from "../studio-mannequin-model";
import type { StudioMannequinPersistentState, StudioMannequinPose } from "../studio-mannequin-poses";
import type { StudioMannequinTimeOfDay } from "../studio-mannequin-lighting";
import type { StudioMannequinPoserPanelContract } from "../studio-mannequin-poser-panel-contract";

export type StudioMannequinApplyBody = (patch: Partial<StudioMannequinBodyParams>, presetId?: StudioAsset3dMannequinPosePresetId | (string & {})) => Promise<boolean>;

export type StudioUserPosePresetApplyResult = "blocked" | "applied" | "applied-persistence-unconfirmed";

export interface Studio3dQuickPoseHandle {
  /** A ready native single mannequin only; no external model or partner substitution. */
  readonly readUserPosePreset?: () => (Pick<StudioMannequinPersistentState, "params" | "pose" | "hands"> & {
    readonly expressionId?: QuickExpressionPresetId;
  }) | null;
  readonly applyUserPosePreset?: (
    params: StudioMannequinBodyParams, pose: StudioMannequinPose, applyAppearance: () => void,
    hands?: StudioMannequinPersistentState["hands"],
  ) => Promise<StudioUserPosePresetApplyResult>;
  /** 현재 패널이 캡처한 상태만 복원할 수 있는 일회성 콘티 되돌리기. */
  readonly captureStoryboardUndo?: () => (() => Promise<boolean>) | null;
  /** undefined는 복원 대기, null은 장면에 직접 넣어야 하는 외부 모델이다. */
  readonly readStageFigures?: () => (import("../studio-mannequin-stage-handoff").MannequinStageSource & {
    readonly isCurrent: () => boolean;
  }) | null | undefined;
  readonly setGizmoMode: (mode: GizmoManipulationMode) => void;
  readonly setPins: (pins: AnatomicalPinState) => void;
  readonly selectBodyRegion: (region: QuickBodyRegionId) => void;
  readonly mirrorPose: () => void;
  readonly copySideMirrored: (direction: "left-to-right" | "right-to-left") => void;
  readonly applyHandGrip: (gripId: HandGripQuickPresetId, syncPartner: boolean) => void;
  readonly applyCameraLens: (lensId: QuickCameraLensPresetId) => void;
  readonly applyExpression: (expression: QuickExpressionPresetId) => void;
  readonly applyLightingTimeOfDay: (timeOfDay: StudioMannequinTimeOfDay) => void;
}

export type StudioMannequinPoserPanelProps = StudioMannequinPoserPanelContract<StudioMannequinApplyBody, Studio3dQuickPoseHandle> & {
  /** 독립 화면의 도구도 현재 인형과 편집 기록에서 바로 읽는다. */
  readonly renderPageQuickGizmoBar?: (controls: Studio3dPoseQuickGizmoBarProps) => ReactElement;
  /** 외부 저장소가 최신 포즈를 기록한 직후 재마운트할 때 이전 상태의 언마운트 flush를 건너뛴다. */
  readonly skipUnmountFlushRef?: RefObject<boolean>;
  /** 독립 화면의 머리 한 줄과 아래 이름표 줄. 주면 인형을 크게 두고 고른 도구 하나만 펼친다. */
  readonly pageChrome?: StudioPoserPageChrome;
};

export interface StudioPoserPageChrome {
  readonly leading: ReactNode;
  /** 편집할 원고가 없을 때 캡처 전에 원고 선택을 연다. */
  readonly onChooseDestination?: () => void;
  readonly more: readonly MoreItem[];
  readonly tools: readonly StudioPoserPageTool[];
}

export type MannequinTabId = "shaper" | "body" | "pose" | "magic" | "joint" | "camera";
export type StudioMannequinPersistenceStatus = "idle" | "loading" | "ready" | "saving" | "memory-only";

export interface StudioMannequinPhotoPoseApplyStatus {
  readonly sourceName: string;
  readonly confidencePercent: number;
  readonly appliedJointCount: number;
}

export const STUDIO_MANNEQUIN_PHOTO_MIN_APPLIED_JOINTS = 6;
export const STUDIO_MANNEQUIN_HAND_MAX_FRAME_FAILURES = 20;

export const TABS: readonly { id: MannequinTabId; label: string; icon: ReactElement }[] = Object.freeze([
  { id: "shaper", label: "인형 외형", icon: <Wand2 size={13} aria-hidden /> },
  { id: "body", label: "체형", icon: <UserRound size={13} aria-hidden /> },
  { id: "pose", label: "포즈", icon: <PersonStanding size={13} aria-hidden /> },
  { id: "magic", label: "매직 포저", icon: <Move3d size={13} aria-hidden /> },
  { id: "joint", label: "관절", icon: <Sliders size={13} aria-hidden /> },
  { id: "camera", label: "카메라·캡처", icon: <Camera size={13} aria-hidden /> },
]);

export const isMannequinTab = (id: string | null): id is MannequinTabId => TABS.some((tab) => tab.id === id);
