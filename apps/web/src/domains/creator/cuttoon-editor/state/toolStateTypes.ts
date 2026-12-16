import type { DrawMode, DrawShapeKind, Tool } from "../../workspace/editor-tool-model";
import type { NormalizedStudioBrushDynamicsSettings } from "../../brush/studio-brush-dynamics";
import type { StudioBrushEngineProgramSet } from "../../brush/studio-brush-engine-program-set";
import type { StudioBrushStampTuning } from "../../brush/studio-brush-library";
import type { StudioPressureCurvePreset } from "../../studio-cuttoon-editor/studio-live-stroke-foley-bridge";
import type { StudioStabilizerMode } from "../../brush/studio-stroke-stabilizer";
import type { PixelSelection, SelectionToolKind } from "../../studio-selection-tools";
import type { HealCloneMode } from "../../workspace/heal-clone";
import type { NodeEditTool } from "../../workspace/node-edit";

export type StudioViewToolMode = "zoom" | "rotate" | null;

export interface ActiveCatalogBrushInfo {
  readonly id: string;
  readonly name: string;
  readonly sourcePresetId?: string | null;
  readonly sourcePresetName?: string | null;
}

export interface HoverPointerSample {
  readonly x: number;
  readonly y: number;
  readonly pressure: number;
  readonly tiltX: number;
  readonly tiltY: number;
  readonly active: boolean;
}

export interface ToolStateSnapshot {
  readonly tool: Tool;
  readonly drawMode: DrawMode;
  readonly drawShapeKind: DrawShapeKind;
  readonly primaryColor: string;
  readonly secondaryColor: string;
  readonly strokeWidth: number;
  readonly lastNonPixelStrokeWidth: number;
  readonly brushOpacity: number;
  readonly brushId: string;
  readonly activeCatalogBrush: ActiveCatalogBrushInfo;
  readonly stabilizer: number;
  readonly stabilizerMode: StudioStabilizerMode;
  readonly postCorrection: number;
  readonly preserveCorners: boolean;
  readonly pressureCurve: StudioPressureCurvePreset;
  readonly pressureMinSize: number;
  readonly useVelocityPressure: boolean;
  readonly velocitySensitivity: number;
  readonly tiltEnabled: boolean;
  readonly tipAngle: number;
  readonly tipRoundness: number;
  readonly brushDynamics: NormalizedStudioBrushDynamicsSettings;
  readonly brushEnginePrograms: StudioBrushEngineProgramSet | null;
  readonly stampTuning: StudioBrushStampTuning | null;
  readonly viewTool: StudioViewToolMode;
  readonly eyedropperActive: boolean;
  readonly pixelTool: SelectionToolKind | null;
  readonly pixelSelection: PixelSelection | null;
  readonly liquifyActive: boolean;
  readonly smudgeActive: boolean;
  readonly dodgeBurnActive: boolean;
  readonly wetMixActive: boolean;
  readonly healCloneTool: HealCloneMode | null;
  readonly nodeEditTool: NodeEditTool | null;
  readonly puppetWarpActive: boolean;
}

export interface ToolStateStore {
  readonly getState: () => ToolStateSnapshot;
  readonly subscribe: (listener: () => void) => () => void;
  readonly getHoverSample: () => HoverPointerSample;
  readonly setHoverSample: (next: HoverPointerSample) => void;
  readonly setTool: (next: Tool) => void;
  readonly setDrawMode: (next: DrawMode) => void;
  readonly setDrawShapeKind: (next: DrawShapeKind) => void;
  readonly setStrokeWidth: (requested: number) => void;
  readonly setBrushOpacity: (opacity: number) => void;
  readonly setPrimaryColor: (color: string) => void;
  readonly setSecondaryColor: (color: string) => void;
  readonly swapColors: () => void;
  readonly setBrushId: (brushId: string, catalog?: ActiveCatalogBrushInfo) => void;
  readonly setStabilizer: (stabilizer: number, mode?: StudioStabilizerMode) => void;
  readonly setViewTool: (viewTool: StudioViewToolMode) => void;
  readonly setEyedropperActive: (active: boolean) => void;
  readonly setPixelTool: (pixelTool: SelectionToolKind | null) => void;
  readonly patch: (partial: Partial<ToolStateSnapshot>) => void;
}
