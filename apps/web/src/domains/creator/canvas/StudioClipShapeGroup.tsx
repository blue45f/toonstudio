/**
 * 같은 기준으로 하나씩 자르는 것들이 함께 쓰는 모양.
 *
 * 지우개 획이나 보정이 끼면 클리핑 묶음이 끊기고, 뒤에 남은 것은 하나씩 기준의 모양으로 잘라 얹는다. 저마다 기준의 사본을 그리면 기준이 획 수백 개를 담은
 * 폴더일 때 남은 것의 수만큼 느려진다. 그래서 사본은 하나만 두고, 화면을 그릴 때마다 먼저 한 번 그려 둔 뒤 자를 때마다 그 그림을 얹는다.
 *
 * 그 그림은 이번에 그리는 동안, 사본의 형제를 자를 때만 쓴다. 형제는 같은 바깥 장에 같은 배율로 그리므로 자리만 화소 단위로 옮기면 저마다 그린 것과 같다.
 * 자를 것 하나만 떼어 그릴 때는 사본을 그 자리에 바로 그린다.
 */
import { SceneCanvas } from "konva/lib/Canvas";
import { useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { Group, Shape } from "react-konva/lib/ReactKonvaCore";

import { followStudioClipBase, STUDIO_CLIP_BASE_COPY } from "../layer/studio-clip-base-follow";
import { studioPlaneAreaOf } from "./studio-canvas-planes";

import type Konva from "konva";
import type { Context } from "konva/lib/Context";

/** Konva의 격리한 그룹들은 바깥 장에 딸린 장 하나를 차례로 빌려 쓴다. 그 장을 가리키는 칸이다. */
const LENT = "_isolationCanvas";

/** `group`의 자식을 지금 변환 그대로 `canvas`에 그린다. 조상의 불투명도는 자른 한 장에 걸리므로 여기에는 걸지 않는다. */
function drawCopies(group: Konva.Group, canvas: SceneCanvas, top?: Konva.Node): void {
  const context = canvas.getContext();
  const root = context._opacityRoot;
  context._opacityRoot = group;
  try {
    for (const copy of group.children) copy.drawScene(canvas, top);
  } finally {
    context._opacityRoot = root;
  }
}

function createStudioClipShape() {
  const source: RefObject<Konva.Group | null> = { current: null };
  let drawn: { readonly outer: SceneCanvas; readonly sheet: SceneCanvas } | null = null;

  /** 다 자른 뒤에는 화면만큼, 또는 크게 내보낸 만큼 큰 장을 쥐고 있지 않는다. */
  const release = (): void => {
    drawn?.sheet.setSize(0, 0);
    drawn = null;
  };

  /**
   * 사본을 페이지에 얹지 않고 빌린 장에 그려 둔다. 그 장은 돌려주지 않아, 형제들이 새로 빌려도 그림이 남는다. 새로 빌린 장은 자를 것만큼만 커지므로,
   * 작은 것을 자를 때마다 큰 장을 통째로 옮기지도 않는다.
   */
  const draw = (group: Konva.Group, outer: SceneCanvas, top?: Konva.Node): void => {
    release();
    const sheet = outer._prepareIsolationCanvas(group.getClientRect({ _forDrawing: true, relativeTo: top }));
    Reflect.set(outer, LENT, undefined);
    drawn = { outer, sheet };
    drawCopies(group, sheet, top);
  };

  /** 자를 것을 그릴 장에 모양을 놓는다. */
  const lay = (context: Context): void => {
    const [to, from] = [studioPlaneAreaOf(context.canvas), drawn && studioPlaneAreaOf(drawn.sheet)];
    if (!drawn || !from || !to || Reflect.get(drawn.outer, LENT) !== to.plane) {
      if (source.current && context.canvas instanceof SceneCanvas) drawCopies(source.current, context.canvas, source.current);
      return;
    }
    const { x, y, width, height } = from.area;
    const paint = context._context;
    paint.save();
    paint.setTransform(1, 0, 0, 1, 0, 0);
    paint.imageSmoothingEnabled = false;
    paint.drawImage(from.plane._canvas, 0, 0, width, height, x - to.area.x, y - to.area.y, width, height);
    paint.restore();
  };

  const hold = (group: Konva.Group | null): void => {
    source.current = group;
    release();
    if (!group) return;
    group.drawScene = (canvas, top) => {
      const outer = canvas ?? group.getLayer()?.getCanvas();
      if (outer) draw(group, outer, top);
      return group;
    };
  };
  return { source, hold, lay, release };
}

function useFollowingBase(copies: RefObject<Konva.Group | null>): void {
  useLayoutEffect(() => (copies.current ? followStudioClipBase(copies.current) : undefined), [copies]);
}

/** 하나만 쓰는 기준의 사본. 바탕과 직접 섞는 것처럼 다른 장에 그리는 것을 자를 때 쓴다. */
export function StudioClipShapeCopy({ children }: { readonly children: ReactNode }) {
  const copies = useRef<Konva.Group>(null);
  useFollowingBase(copies);
  return <Group ref={copies} name={STUDIO_CLIP_BASE_COPY} listening={false}>{children}</Group>;
}

export function StudioClipShapeGroup({ shape, children }: {
  /** 자르는 모양으로 쓸 기준의 사본. */
  readonly shape: ReactNode;
  /** 자를 것들. 받은 마스크를 저마다의 `ClipMaskGroup`에 넘긴다. */
  readonly children: (mask: ReactNode) => ReactNode;
}): ReactNode {
  const [{ source, hold, lay, release }] = useState(createStudioClipShape);
  useFollowingBase(source);
  return (
    <>
      {/* 획의 변형 미리보기는 획을 다른 레이어로 옮겨 그리기도 해서 사본이 따라가지 못한다. 기준인 획은 놓을 때 확정한다. */}
      <Group ref={hold} name={STUDIO_CLIP_BASE_COPY} listening={false} studioLiveTransformPreviewBlocked>{shape}</Group>
      {children(<Shape listening={false} sceneFunc={lay} />)}
      <Shape listening={false} sceneFunc={release} />
    </>
  );
}
