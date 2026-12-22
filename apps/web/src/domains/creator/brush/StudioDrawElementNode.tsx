/**
 * 문서와 초안이 획을 그릴 때 거치는 입구.
 *
 * 브러시로 지우는 획만 다르게 다룬다. 같은 브러시의 펜 획을 따로 한 장 그린 뒤, 바깥 그룹이 건 합성을 그 한 장에 한 번만
 * 쓴다. 도장마다 따로 지우면 겹친 자리가 두 번 지워져 칠했을 때와 모양이 달라진다. 합성을 여기서 정하지 않는 까닭은
 * 아래 그림 모양으로 자를 때는 지우기 대신 겹친 만큼 남기는 합성이 걸려야 해서다.
 *
 * 따로 그리는 일은 Konva 그룹의 `isolated`가 맡는다. 화면을 그릴 때마다 새로 그려 획마다 그림을 쥐고 있지 않고,
 * 확대하거나 크게 내보내도 그 해상도로 그린다.
 */
import { memo, useMemo, type ComponentProps } from "react";
import { Group, Rect } from "react-konva/lib/ReactKonvaCore";

import { isStudioBrushEraseStroke, studioBrushEraseStrokePaintView } from "./studio-brush-erase-stroke";
import { studioDrawPaintBounds } from "./studio-draw-paint-bounds";
import { StudioDrawNode } from "./StudioDrawNode";

export const StudioDrawElementNode = memo(function StudioDrawElementNode({ pageWidth, pageHeight, ...props }:
  ComponentProps<typeof StudioDrawNode> & {
    /** 바깥 그룹이 그림을 쥐고 있을 때 준다. 큰 브러시의 넉넉한 여백이 페이지 밖까지 메모리를 쓰지 않게 한다. */
    readonly pageWidth?: number;
    readonly pageHeight?: number;
  },
) {
  const { el } = props;
  const erase = useMemo(() => {
    if (!isStudioBrushEraseStroke(el)) return null;
    const painted = studioBrushEraseStrokePaintView(el);
    const page = pageWidth && pageHeight ? { width: pageWidth, height: pageHeight } : undefined;
    return { painted, bounds: studioDrawPaintBounds(painted, page) };
  }, [el, pageWidth, pageHeight]);
  if (!erase) return <StudioDrawNode {...props} />;
  return (
    <Group isolated>
      <StudioDrawNode {...props} el={erase.painted} />
      {/* 색이 없어 아무것도 칠하지 않는다. 따로 그릴 자리의 크기만 그룹에 알린다. */}
      <Rect {...erase.bounds} listening={false} />
    </Group>
  );
});
