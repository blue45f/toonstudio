/**
 * 클리핑 묶음을 한 장으로 합쳐 페이지에 얹는 그룹.
 *
 * 클립 스튜디오와 포토샵은 기준 레이어를 빈 장에 그리고 그 위에 클리핑된 레이어를 차례로 섞은 뒤, 완성한 한 장을 기준의 합성 모드로 바탕에
 * 얹는다. 요소마다 페이지에 바로 얹으면 기준의 반투명한 가장자리에서 기준의 색과 클리핑된 색이 겹쳐 비치고, 기준의 합성 모드가 클리핑된
 * 요소에는 걸리지 않는다.
 *
 * 클리핑된 요소는 기준의 색만 바꾸고 투명도는 바꾸지 않는다. 모두 일반 합성이면 클리핑된 것끼리 먼저 합쳐 기준 안에 한 번 얹어도 결과가
 * 같다. 다른 합성 모드가 섞이면 기준의 색을 불투명하게 편 판(`paintStudioClipPlane`)을 먼저 깔고 그 위에서 섞는다.
 *
 * 합치는 일은 Konva 그룹의 `isolated`가 맡는다. 화면을 그릴 때마다 새로 합치므로 기준이나 클리핑된 요소를 끌고 변형하는 동안에도 맞고,
 * 확대하거나 크게 내보내도 그 해상도로 그린다.
 */
import { useRef, type ReactNode } from "react";
import { Group, Shape } from "react-konva/lib/ReactKonvaCore";

import { paintStudioClipPlane } from "./studio-clip-plane";

import type { Canvas } from "konva/lib/Canvas";

export function StudioClipRunGroup({ composite, base, isBlended, children }: {
  /** 완성한 한 장을 페이지에 얹을 합성 모드. */
  readonly composite: string;
  /** 일반 합성으로 그린 기준. 요소 하나이거나 폴더를 합친 한 장이다. */
  readonly base: ReactNode;
  /** 클리핑된 것 가운데 일반 합성이 아닌 것이 있는지. */
  readonly isBlended: boolean;
  /** 클리핑된 것. 저마다의 합성 모드로 그린다. */
  readonly children: ReactNode;
}) {
  const baseCanvas = useRef<Canvas | null>(null);
  return (
    <Group isolated globalCompositeOperation={composite as GlobalCompositeOperation}>
      {base}
      {isBlended ? <Shape listening={false} sceneFunc={(context) => { baseCanvas.current = context.canvas; }} /> : null}
      <Group isolated globalCompositeOperation="source-atop">
        {isBlended ? (
          <Shape listening={false} sceneFunc={(context) => {
            paintStudioClipPlane(context, baseCanvas.current);
            // 이번에 그린 장은 다시 쓰지 않는다. 쥐고 있으면 크게 내보낸 장이 남는다.
            baseCanvas.current = null;
          }} />
        ) : null}
        {children}
      </Group>
    </Group>
  );
}
