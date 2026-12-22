/**
 * 브러시로 지우는 획을 긋는 동안 본문에 바로 보여 준다.
 *
 * 지우기는 아래 그림과 같은 캔버스에 있어야 보인다. 그래서 다른 초안처럼 위에 얹은 레이어가 아니라 본문 레이어
 * 안에서, 확정된 획과 같은 부품으로 그린다.
 */
import { useCallback, useSyncExternalStore, type ReactElement } from "react";
import { Group } from "react-konva/lib/ReactKonvaCore";

import { isStudioBrushEraseStroke } from "../brush/studio-brush-erase-stroke";
import { StudioDrawElementNode } from "../brush/StudioDrawElementNode";

import type { StudioPaperSurfaceSettings } from "../brush/studio-paper-granulation-runtime";
import type { DrawEl } from "../studio-element-model";
import type { StudioDraftPreviewSource } from "../workspace/draft-preview-store";

export function StudioBrushEraseLiveDraft({
  store,
  paperSurface,
}: {
  readonly store: StudioDraftPreviewSource;
  readonly paperSurface: StudioPaperSurfaceSettings;
}): ReactElement | null {
  const readErasing = useCallback((): DrawEl | null => {
    const { active } = store.getSnapshot();
    return active && isStudioBrushEraseStroke(active) ? active : null;
  }, [store]);
  const erasing = useSyncExternalStore(store.subscribe, readErasing);
  if (!erasing) return null;
  return (
    <Group globalCompositeOperation="destination-out" listening={false}>
      <StudioDrawElementNode el={erasing} activeDraft exposeSceneIdentity={false} paperSurface={paperSurface} />
    </Group>
  );
}
