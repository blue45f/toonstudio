/**
 * Pure schema normalizer and config types for Brush Studio V6 material programs.
 *
 * Kept separate from `stroke-sandbox/brush-studio-material-engine.ts` so preset/program-set
 * normalization does not pull the procedural material, pigment Kubelka-Munk, and surface engines
 * into the startup graph.
 */

import {
  normalizeStudioBrushMaterialProgramContract,
  type StudioBrushMaterialRuntimeContract,
} from "../../../shared/lib/studio-brush-material-program-contract";

import type { BrushStudioV6Program } from "./stroke-sandbox/brush-studio-engine";

/** Portable contact solver config core. It neither loads graph providers nor reads the canvas. */
type BrushStudioV6MaterialProgramCore = Pick<
  BrushStudioV6Program,
  "seed" | "slots" | "tuning" | "input"
>;

export type BrushStudioV6MaterialProgram = BrushStudioV6MaterialProgramCore & {
  /** Omitted means a newly authored in-memory program; persisted receipts always specify a version. */
  readonly version?: 1 | 2;
  readonly runtime?: StudioBrushMaterialRuntimeContract;
};

export type BrushStudioV6MaterialConfig = BrushStudioV6MaterialProgramCore & (
  | { readonly version: 1; readonly runtime?: never }
  | { readonly version: 2; readonly runtime: StudioBrushMaterialRuntimeContract }
);

/** Validate persisted contacts through the schema also used by the collaboration server. */
export function normalizeBrushStudioV6MaterialConfig(
  raw: unknown,
): BrushStudioV6MaterialConfig | null {
  return normalizeStudioBrushMaterialProgramContract(
    raw,
  ) as unknown as BrushStudioV6MaterialConfig | null;
}
