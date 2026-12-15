/**
 * Precision transform façade for the Studio inspector.
 *
 * The legacy module remains authoritative for draw geometry, flips and zoom. The production
 * inspector imports this façade so capability readouts and atomic commits cannot drift apart.
 */

export {
  planStudioSelectionFlip,
  planStudioZoomToSelection,
  selectStudioFigmaDesignTargets,
  unionStudioSelectionBounds,
} from "../workspace/autolayout-selection-ux";
export { resolveStudioFigmaSelectionLayoutMetrics } from "./selection-transform-metrics";
export { planStudioSelectionLayoutPatch } from "./selection-transform-single";
export { planStudioMultiSelectionLayoutPatch } from "./selection-transform-multi";
export type {
  StudioFigmaSelectionLayoutMetrics,
  StudioFigmaSelectionLayoutPatch,
  StudioSelectionResizeAnchor,
  StudioSelectionStrokeWidthPolicy,
} from "./selection-transform-contract";
