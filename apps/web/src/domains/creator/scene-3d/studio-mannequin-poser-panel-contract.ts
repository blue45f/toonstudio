import type { Ref } from "react";
import type { StudioMannequinCaptureResult } from "./studio-mannequin-scene";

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
  readonly externalCameraRequest?: { readonly fovDeg: number; readonly nonce: number };
  readonly externalSolverRequest?: {
    readonly solverId: "com-gravity-balance" | "clavicle-auto-twist" | "hand-grip-preset";
    readonly nonce: number;
  };
}
