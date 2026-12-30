import { createContext } from "react";

import type { LayerGroup } from "../layer/layers";
import type { StudioEditableRasterCopyInput } from "../render/studio-raster-edit-preparation";
import type { El } from "../studio-element-model";
import type { PixelSelection } from "../studio-selection-tools";
import type { EditorNavigationCrdtSlice } from "./slices/useEditorNavigationCrdtSlice";
import type { RasterFilterDialogSlice } from "./slices/useRasterFilterDialogSlice";

// 도구 창과 속성 패널은 현재 편집기의 선택을 읽기만 한다. 원고 수정 함수는 넘기지 않는다.
export interface StudioArtworkSelection {
  readonly ownerId: string | null;
  readonly documentKey: EditorNavigationCrdtSlice["autosaveKey"];
  readonly pageId: string;
  readonly locked: boolean;
  readonly elements: readonly El[];
  readonly groups: readonly LayerGroup[];
  readonly hidden: ReadonlySet<string>;
  readonly ids: readonly string[];
  readonly pixels: PixelSelection | null;
  readonly pixelOwner: () => string | null;
  readonly rasterContext: (...args: Parameters<RasterFilterDialogSlice["currentStudioEditablePageRasterContext"]>) =>
    { readonly input: StudioEditableRasterCopyInput };
  readonly captureValidity: () => () => boolean;
}

export const StudioArtworkSelectionContext = createContext<StudioArtworkSelection | null>(null);
