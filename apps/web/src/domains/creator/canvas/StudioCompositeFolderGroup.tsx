/**
 * 합성 폴더의 내용을 한 장으로 합쳐 바탕에 얹는 그룹.
 *
 * 내용은 빈 장 위에서 저희끼리 먼저 섞인다. 그래서 폴더 안의 곱하기는 폴더 밖의 그림에 닿지 않고, 폴더의 합성 모드와 불투명도는 완성한 한 장에 한 번만
 * 걸린다. 화면을 그릴 때마다 새로 합치므로 내용을 끌거나 고치는 동안에도 맞고, 크게 내보내도 그 해상도로 그린다.
 *
 * 품은 것의 크기로 장을 잡는다. 크기를 알려 주지 않는 획은 `StudioPaintBoundsGroup`으로 감싸서 넣는다.
 */
import { Group, Shape } from "react-konva/lib/ReactKonvaCore";

import type { Context } from "konva/lib/Context";
import type { ReactNode } from "react";

/** 지금까지 그린 한 장을 통째로 옅게 한다. */
function fade(context: Context, opacity: number): void {
  const paint = context._context;
  const { width, height } = context.canvas._canvas;
  paint.save();
  paint.setTransform(1, 0, 0, 1, 0, 0);
  paint.globalCompositeOperation = "destination-in";
  paint.globalAlpha = opacity;
  paint.fillStyle = "#000";
  paint.fillRect(0, 0, width, height);
  paint.restore();
}

export function StudioCompositeFolderGroup({ composite, opacity = 1, children }: {
  /** 완성한 한 장을 바탕에 얹을 합성 모드. */
  readonly composite: string;
  readonly opacity?: number | undefined;
  readonly children: ReactNode;
}) {
  return (
    <Group isolated studioCompositeFolder globalCompositeOperation={composite as GlobalCompositeOperation}>
      {children}
      {/* 그룹의 `opacity`를 쓰지 않는다. 레이어를 하나씩 떼어 내보낼 때는 요소마다 조상의 불투명도까지 걸려, 폴더의 불투명도가 두 번 들어간다. */}
      {opacity < 1 ? <Shape listening={false} sceneFunc={(context) => fade(context, opacity)} /> : null}
    </Group>
  );
}
