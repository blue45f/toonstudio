import { createContext } from "react";
import type { StudioCanvasEyedropperSurfaceRegistry } from "./studio-canvas-eyedropper-surface";
import type { StudioEyedropperSettings, StudioEyedropperTarget } from "../color/eyedropper";
import type { StudioEyedropperPoint } from "../color/eyedropper-capture";
import type { StudioEyedropperPointerAnchor } from "../color/eyedropper-loupe";
import type { StudioEyedropperDisplaySample } from "../color/StudioEyedropperPanel";
import type { StudioCanvasEyedropperResult } from "./studio-canvas-eyedropper";

export type StudioCanvasEyedropperPhase =
  | "idle" | "sampling" | "sampled" | "empty" | "unsupported" | "unavailable" | "cancelled";

export interface StudioCanvasEyedropperState {
  readonly phase: StudioCanvasEyedropperPhase;
  readonly requestId: number;
  readonly result?: StudioCanvasEyedropperResult;
}

export interface StudioCanvasEyedropperPickOptions {
  readonly temporary?: boolean;
  readonly pointer?: StudioEyedropperPointerAnchor;
}

export type StudioCanvasEyedropperPick = (
  point: StudioEyedropperPoint,
  options?: StudioCanvasEyedropperPickOptions,
) => Promise<void>;

export interface StudioCanvasEyedropperContextValue {
  readonly surfaceRegistry?: StudioCanvasEyedropperSurfaceRegistry;
  readonly active: boolean;
  readonly settings: StudioEyedropperSettings;
  readonly primaryColor: string;
  readonly secondaryColor: string;
  readonly activeLayerName: string | null;
  readonly state: StudioCanvasEyedropperState;
  readonly lastSample: StudioEyedropperDisplaySample | null;
  readonly preview: {
    readonly pointer: StudioEyedropperPointerAnchor;
    readonly result: Extract<StudioCanvasEyedropperResult, { status: "sampled" | "empty" }>;
    readonly target: StudioEyedropperTarget;
    readonly previousColor: string;
  } | null;
  readonly changeSettings: (settings: StudioEyedropperSettings) => void;
  readonly pickRecentColor: (hex: string, target: StudioEyedropperTarget) => void;
  readonly pick: StudioCanvasEyedropperPick;
}

export const StudioCanvasEyedropperContext = createContext<StudioCanvasEyedropperContextValue | null>(null);
