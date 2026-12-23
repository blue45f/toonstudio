/**
 * 캔버스에 없는 합성 모드로 바탕에 얹는 그룹.
 *
 * 내용은 보통 합성으로 그려 넣는다. 화면을 그릴 때마다 바탕과 새로 섞으므로 내용이나 바탕을 끌고 고치는 동안에도 맞고, 크게 내보내도 그 해상도로 그린다.
 *
 * 품은 것의 크기로 장을 잡는다. 크기를 알려 주지 않는 획은 `StudioPaintBoundsGroup`으로 감싸서 넣는다.
 */
import { useRef, type ReactNode } from "react";
import { Group, Shape } from "react-konva/lib/ReactKonvaCore";

import { paintStudioBlendPlanes } from "./studio-blend-planes";

import type { StudioExtendedLayerBlendModeId } from "../studio-extended-blend";
import type { Canvas } from "konva/lib/Canvas";

export function StudioBlendPlaneGroup({ mode, children }: { readonly mode: StudioExtendedLayerBlendModeId; readonly children: ReactNode }) {
  const backdrop = useRef<Canvas | null>(null);
  return (
    <Group>
      <Shape listening={false} sceneFunc={(context) => { backdrop.current = context.canvas; }} />
      <Group isolated>
        {children}
        <Shape listening={false} sceneFunc={(context) => paintStudioBlendPlanes(context, backdrop.current, mode)} />
      </Group>
    </Group>
  );
}
