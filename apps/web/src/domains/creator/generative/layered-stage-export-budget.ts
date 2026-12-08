import {
  assertLayeredPsdExportFits,
  type LayeredPsdSizeNode,
} from "@toonstudio/studio-format-gateway/layered-psd-roundtrip";

import type { WorkbenchDocumentState } from "./layered-stage-canvas-engine";
import { workbenchLayersToPsdNodes } from "./layered-stage-layer-tree";

/** 합성 미리보기와 레이어 메타데이터까지 포함해 PSD·PSB로 다시 열 수 있는 크기만 허용한다. */
export function assertWorkbenchLayeredExportFits(
  document: Pick<WorkbenchDocumentState, "canvasWidth" | "canvasHeight" | "layers">,
  additionalLayers: readonly LayeredPsdSizeNode[] = [],
): number {
  return assertLayeredPsdExportFits({
    format: "psb", canvasWidth: document.canvasWidth, canvasHeight: document.canvasHeight,
    layers: [...workbenchLayersToPsdNodes(document.layers), ...additionalLayers],
  });
}
