/**
 * Public identifiers, budgets, and snapshot/receipt contracts for the V12 VRM surface brush.
 */

import type { executeStudioVrmSurfaceBrushStroke } from "./studio-vrm-surface-brush-provider";
import type {
  StudioVrmTexturePaintRayHit,
  StudioVrmTexturePaintRuntime,
} from "./studio-vrm-texture-paint-runtime";
import type { SurfaceBrushExecutionResult } from "../../../../../../packages/studio-brush-platform/src/brush-composition";
import type { BrushProgramIR, StrokeIR } from "@toonstudio/studio-project-model";

export const STUDIO_VRM_SURFACE_PAINT_TOOL_ID = "studio-vrm-surface-round-v12";
export const STUDIO_VRM_SURFACE_PAINT_PROVIDER_ID = "three-vrm-texture-paint";
export const STUDIO_VRM_SURFACE_PAINT_MAX_SAMPLES = 2_048;
export const STUDIO_VRM_SURFACE_PAINT_MAX_OPERATIONS = 50_000;

export type StudioVrmSurfacePaintToolStatus =
  | "ready"
  | "collecting"
  | "committing"
  | "cancelling"
  | "unavailable"
  | "rejected"
  | "error";

export type StudioVrmSurfacePaintToolErrorCode =
  | "busy"
  | "device-failure"
  | "invalid-input"
  | "memory"
  | "runtime"
  | "runtime-invalid"
  | "runtime-unavailable"
  | "sample-budget"
  | "tool-disposed"
  | "unsupported-face-index"
  | "unsupported-mixing"
  | "unsupported-tip"
  | "upload";

export interface StudioVrmSurfacePaintToolSnapshot {
  readonly status: StudioVrmSurfacePaintToolStatus;
  readonly activePointerId: number | null;
  readonly sampleCount: number;
  readonly message: string;
  readonly errorCode: StudioVrmSurfacePaintToolErrorCode | null;
  readonly lastCommit: Readonly<{
    readonly strokeId: string;
    readonly inputSamples: number;
    readonly runs: number;
    readonly seamBreaks: number;
    readonly operations: number;
    readonly revision: number | null;
  }> | null;
}

export type StudioVrmSurfacePressureMode = "fake" | "real" | "none";
export type StudioVrmSurfaceLineColorMode =
  | "baseLineColor"
  | "baseHairColor"
  | "baseSkinColor"
  | "unique";

export interface StudioVrmSurfacePaintBrushSettings {
  readonly color: string;
  /** Screen-space diameter. The projection provider supplies CSS-pixel to texel density. */
  readonly sizeCssPixels: number;
  readonly opacity: number;
  readonly flow: number;
  readonly hardness: number;
  readonly minSize: number;
  readonly pressureMode?: StudioVrmSurfacePressureMode;
  readonly lineColorMode?: StudioVrmSurfaceLineColorMode;
  readonly resolvedLineColor?: string;
}

export interface StudioVrmSurfacePaintPointerSample {
  readonly pointerId: number;
  readonly pointerType: string;
  readonly clientX: number;
  readonly clientY: number;
  readonly timeStamp: number;
  readonly pressure: number;
  readonly tiltX: number;
  readonly tiltY: number;
  readonly phase: "down" | "move" | "up";
  readonly hit: StudioVrmTexturePaintRayHit;
  /** Analytic camera ray differential at the hit depth; null keeps pair-derived density available. */
  readonly worldUnitsPerCssPixel: number | null;
}

export interface StudioVrmSurfacePaintToolBeginInput {
  /** Null is an explicit unavailable prerequisite, never permission to select another tool. */
  readonly runtime: StudioVrmTexturePaintRuntime | null;
  readonly settings: StudioVrmSurfacePaintBrushSettings;
  readonly sample: StudioVrmSurfacePaintPointerSample;
}

export type StudioVrmSurfacePaintToolBeginFailureReason =
  | "busy"
  | "invalid-input"
  | "runtime-invalid"
  | "runtime-unavailable"
  | "tool-disposed"
  | "unsupported-face-index";

export interface StudioVrmSurfacePaintToolBeginFailureReceiptBase {
  readonly ok: false;
  readonly selectedToolId: typeof STUDIO_VRM_SURFACE_PAINT_TOOL_ID;
  readonly selectedProviderId: typeof STUDIO_VRM_SURFACE_PAINT_PROVIDER_ID;
  readonly reason: StudioVrmSurfacePaintToolBeginFailureReason;
  readonly message: string;
  readonly sourceState: "preserved";
  readonly lastCommit: StudioVrmSurfacePaintToolSnapshot["lastCommit"];
  readonly alternateBrushSelected: false;
  /** A caller may choose a provider/tool only before a later operation, never for this pointerdown. */
  readonly nextOperation: "select-provider-or-tool";
}

export type StudioVrmSurfacePaintToolBeginReceipt =
  | Readonly<{
      readonly ok: true;
      readonly status: "accepted";
      readonly route: "surface-brush";
      readonly selectedToolId: typeof STUDIO_VRM_SURFACE_PAINT_TOOL_ID;
      readonly selectedProviderId: typeof STUDIO_VRM_SURFACE_PAINT_PROVIDER_ID;
    }>
  | Readonly<{
      readonly status: "unavailable" | "rejected";
    } & StudioVrmSurfacePaintToolBeginFailureReceiptBase>;

/** Public compatibility name: the result is the complete admission receipt. */
export type StudioVrmSurfacePaintToolBeginResult = StudioVrmSurfacePaintToolBeginReceipt;

export type StudioVrmSurfacePaintToolFinishResult =
  | Readonly<{
      readonly ok: true;
      readonly brushProgram: BrushProgramIR;
      readonly stroke: StrokeIR;
      readonly execution: SurfaceBrushExecutionResult;
    }>
  | Readonly<{
      readonly ok: false;
      readonly cancelled: boolean;
      readonly error: unknown;
    }>;

export type StudioVrmSurfacePaintCancelReason =
  | "disabled"
  | "device-failure"
  | "lost-capture"
  | "pointer-cancel"
  | "pointer-leave"
  | "tool-change"
  | "unmount"
  | "window-blur";

export interface CreateStudioVrmSurfacePaintToolOptions {
  readonly onSnapshot?: (snapshot: StudioVrmSurfacePaintToolSnapshot) => void;
  /** Deterministic test/host seam. Product callers use the existing bridge by default. */
  readonly executeStroke?: typeof executeStudioVrmSurfaceBrushStroke;
  readonly maxSamples?: number;
  readonly maxOperations?: number;
}
