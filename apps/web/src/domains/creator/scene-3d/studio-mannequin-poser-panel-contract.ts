import type { Ref } from "react";
import type { StudioMannequinCaptureResult } from "./studio-mannequin-scene";
import type { StudioMannequinCameraOrbit } from "./perspective/studio-mannequin-camera-presets";
import type { QuickCameraLensPresetId } from "./studio-3d-tactile-pose-controls";

export interface StudioMannequinCameraRequest {
  readonly fovDeg: number;
  readonly nonce: number;
  /** 화각만 변경할 때는 방위를 명시하지 않아 손으로 돌린 시점을 유지한다. */
  readonly orbit?: StudioMannequinCameraOrbit;
  readonly quickLensId?: QuickCameraLensPresetId;
}

export type StudioMannequinCameraReading = StudioMannequinCameraOrbit & { readonly fovDeg: number };

/** 호스트 문서 범위와 포저 도구 핸들을 분리한 공개 패널 계약. */
export interface StudioMannequinPoserPanelContract<ApplyBody, QuickAction> {
  readonly applyBodyRef?: Ref<ApplyBody>;
  readonly quickActionRef?: Ref<QuickAction>;
  readonly showQuickGizmoBar?: boolean;
  readonly isKo?: boolean;
  readonly open: boolean;
  readonly onClose: () => void;
  readonly onInsert: (result: StudioMannequinCaptureResult) => Promise<boolean | void> | boolean | void;
  readonly generationContextKey?: string;
  readonly initialPosePresetId?: string;
  readonly captureTarget?: "canvas" | "download";
  readonly presentation?: "modal" | "page";
  readonly externalCameraRequest?: StudioMannequinCameraRequest;
  readonly onCameraChange?: (reading: StudioMannequinCameraReading) => void;
  readonly externalSolverRequest?: {
    readonly solverId: "com-gravity-balance" | "clavicle-auto-twist" | "hand-grip-preset";
    readonly nonce: number;
  };
}
