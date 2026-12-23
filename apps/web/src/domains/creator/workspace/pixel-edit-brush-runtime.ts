/**
 * Browser/Worker orchestration for destructive pixel-edit brushes.
 *
 * StudioPage loads this module only after an explicit Magic Wand, Smudge, or Heal/Clone action.
 * Their pure geometry/contracts stay in the eager drawing graph, while image decode and Worker
 * startup code no longer consume the initial Studio route budget.
 */
export { bakeHealCloneStrokeToCanvas } from "./heal-clone-browser";
export { magicWandScanFromImage, sampleImageLuminanceField } from "../studio-magic-wand-browser";
export { quickSelectionScanFromImage } from "../studio-quick-selection-browser";
export {
  encodeStudioRetouchCanvasPng,
  loadStudioRetouchSourceImage,
  studioRetouchSourceDimensions,
} from "./retouch-browser";
export { createStudioLiquifyLive } from "../cuttoon-edit/studio-host-liquify-live";
export { createStudioRetouchLive } from "../cuttoon-edit/studio-host-retouch-live";
export { holdRetouchTool } from "./retouch-stroke-tools";
