/**
 * 브러시로 지우는 획을 긋는 동안 본문에 바로 보여 준다.
 *
 * 지우기는 아래 그림과 같은 캔버스에 있어야 보인다. 그래서 다른 초안처럼 위에 얹은 레이어가 아니라 본문 레이어
 * 안에서, 확정된 획과 같은 부품으로 그린다.
 *
 * 유화처럼 획 전체를 다시 섞는 브러시는 획이 길어질수록 한 번 그리는 데 오래 걸린다. 그럴 때는 오래 걸린 만큼 쉬어
 * 커서와 단추가 멈추지 않게 하고, 쉬는 동안 들어온 점은 모아서 마지막 모양으로 그린다.
 */
import { useMemo, useSyncExternalStore, type ReactElement } from "react";
import { Group, Shape } from "react-konva/lib/ReactKonvaCore";

import { isStudioBrushEraseStroke } from "../brush/studio-brush-erase-stroke";
import { StudioDrawElementNode } from "../brush/StudioDrawElementNode";

import type { StudioPaperSurfaceSettings } from "../brush/studio-paper-granulation-runtime";
import type { DrawEl } from "../studio-element-model";
import type { StudioDraftPreviewSource } from "../workspace/draft-preview-store";

/** 이 시간 안에 그려지면 쉬지 않는다. */
const UNPACED_DRAW_MS = 32;
/** 넘긴 시간의 두 배를 쉰다. 아주 무거우면 칠할 때의 유화처럼 시간의 3분의 1만 그리는 데 쓴다. */
const REST_PER_SLOW_MS = 2;

function createEraseDraftFeed(store: StudioDraftPreviewSource) {
  const read = (): DrawEl | null => {
    const { active } = store.getSnapshot();
    return active && isStudioBrushEraseStroke(active) ? active : null;
  };
  let shown = read();
  let drawStartedAt = 0;
  let restUntil = 0;
  let resting: ReturnType<typeof setTimeout> | undefined;
  const stopResting = () => {
    clearTimeout(resting);
    resting = undefined;
  };

  return {
    shown: () => shown,
    subscribe: (notify: () => void) => {
      const show = () => {
        stopResting();
        shown = read();
        if (!shown) restUntil = 0;
        notify();
      };
      const unsubscribe = store.subscribe(() => {
        const rest = read() ? restUntil - performance.now() : 0;
        if (rest <= 0) show();
        else resting ??= setTimeout(show, rest);
      });
      shown = read();
      return () => {
        stopResting();
        unsubscribe();
      };
    },
    drawStarts: () => {
      drawStartedAt = performance.now();
    },
    drawEnds: () => {
      const now = performance.now();
      restUntil = now + REST_PER_SLOW_MS * Math.max(0, now - drawStartedAt - UNPACED_DRAW_MS);
    },
  };
}

export function StudioBrushEraseLiveDraft({
  store,
  paperSurface,
}: {
  readonly store: StudioDraftPreviewSource;
  readonly paperSurface: StudioPaperSurfaceSettings;
}): ReactElement | null {
  const feed = useMemo(() => createEraseDraftFeed(store), [store]);
  const erasing = useSyncExternalStore(feed.subscribe, feed.shown);
  if (!erasing) return null;
  return (
    <Group globalCompositeOperation="destination-out" listening={false}>
      <Shape listening={false} sceneFunc={feed.drawStarts} />
      <StudioDrawElementNode el={erasing} activeDraft exposeSceneIdentity={false} paperSurface={paperSurface} />
      <Shape listening={false} sceneFunc={feed.drawEnds} />
    </Group>
  );
}
