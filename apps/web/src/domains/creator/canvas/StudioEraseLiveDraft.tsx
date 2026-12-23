import { Shape } from "react-konva/lib/ReactKonvaCore";

import { drawLiveFreehandDraftToContext } from "../brush/studio-draw-rendering";
import { StudioBrushEraseLiveDraft } from "./StudioBrushEraseLiveDraft";

import type { StudioPaperSurfaceSettings } from "../brush/studio-paper-granulation-runtime";
import type { DrawEl } from "../studio-element-model";
import type { StudioDraftPreviewSource } from "../workspace/draft-preview-store";
import type { ReactElement, RefObject } from "react";

/**
 * 지우는 중인 획. destination-out으로 본문을 직접 지워 보여 주므로, 지울 그림과 같은 캔버스 안에 있어야 한다.
 * 레이어를 고른 채 지울 때는 그 레이어를 한 장으로 합치는 폴더 안에 놓여, 그 레이어만 지워 보인다.
 */
export function StudioEraseLiveDraft({ draftStore, directDraftRef, directRef, paperSurface }: {
  /** 브러시로 지우는 획. */
  readonly draftStore: StudioDraftPreviewSource;
  /** 지우개로 지우는 획. 포인터 프레임마다 React를 거치지 않고 ref에서 바로 읽는다. */
  readonly directDraftRef: RefObject<DrawEl | null>;
  readonly directRef: RefObject<boolean>;
  readonly paperSurface: StudioPaperSurfaceSettings;
}): ReactElement {
  return (
    <>
      <StudioBrushEraseLiveDraft store={draftStore} paperSurface={paperSurface} />
      <Shape
        // This carrier is visible to Konva but paints only while the draw tool is active.
        // The explicit promise keeps select-mode transform z-order preflight from
        // classifying an empty draft carrier as authored artwork above the stroke.
        studioLiveTransformZOrderExempt
        sceneFunc={(context) => {
          const element = directDraftRef.current;
          if (!element || !directRef.current || element.mode !== "eraser") return;
          drawLiveFreehandDraftToContext(context, element);
        }}
        listening={false}
        perfectDrawEnabled={false}
      />
    </>
  );
}
