/**
 * 레이어를 화면에서만 한 가지 색으로 보여 주는 그룹.
 *
 * 검은 선은 정한 색이 되고 흰 곳은 흰색으로 남으며, 그 사이는 밝기만큼 옅어진다. 투명도는 그대로다. 파란 밑그림 위에 검은 펜선을 따는 데 쓴다.
 * 내용은 원고의 색 그대로 두고 그린 한 장에만 색을 입힌다. 그래서 원고를 그림으로 뜨는 동안에는 입히지 않는 것만으로 원래 색이 나간다.
 */
import { useLayoutEffect, useRef, type ReactNode } from "react";
import { Group, Shape } from "react-konva/lib/ReactKonvaCore";

import { registerStudioLayerColorPainter } from "../layer/studio-layer-view-color";
import { refreshStudioRasterPresentationCaches, registerStudioRasterCapturePreparation } from "../render/studio-raster-presentation-cache";
import { flattenStudioPlane, layStudioPlane, studioPlaneAreaOf } from "./studio-canvas-planes";

import type Konva from "konva";
import type { Context } from "konva/lib/Context";

/** 지금 그리는 장(격리 그룹의 장)의 그림을 `color`부터 흰색까지의 밝기로 바꾼다. */
function paintLayerColor(context: Context, color: string): void {
  const sheet = studioPlaneAreaOf(context.canvas);
  if (!sheet) return;
  const { plane: layer, area } = sheet;
  const whole = { ...area, x: 0, y: 0 };
  const own = layer._prepareIsolationCanvas();
  const tone = own._prepareIsolationCanvas();
  flattenStudioPlane(own, layer, whole, tone);
  layStudioPlane(tone, "copy", "#000", whole);
  layStudioPlane(tone, "luminosity", own, whole);
  layStudioPlane(tone, "screen", color, whole);
  layStudioPlane(layer, "source-atop", tone, whole);
}

export function StudioLayerColorGroup({ color, composite, children }: {
  readonly color: string;
  /** 레이어의 합성 모드. 내용은 보통으로 그려 넣고, 색을 입힌 한 장에 한 번 건다. */
  readonly composite: string;
  readonly children: ReactNode;
}) {
  const group = useRef<Konva.Group>(null);
  const reading = useRef(false);
  const captureReaders = useRef(0);
  const pickerReading = useRef(false);
  useLayoutEffect(() => {
    const node = group.current;
    if (!node) return;
    const setReading = (next: boolean) => {
      if (reading.current === next) return;
      reading.current = next;
      // 이 레이어를 품고 그려 둔 그림(보정·클리핑)에는 색을 입힌 모습이 들어 있다. 다시 그리지 못한 그림은 지워지거나 스스로 뜨기를 막는다.
      if (!refreshStudioRasterPresentationCaches(node)) {
        reading.current = !next;
        refreshStudioRasterPresentationCaches(node);
        throw new Error("레이어 원래 색의 정확한 캐시를 준비하지 못했어요.");
      }
    };
    const forgetCapture = registerStudioRasterCapturePreparation(node, () => {
      captureReaders.current += 1;
      try { setReading(true); } catch (error) { captureReaders.current -= 1; throw error; }
      let active = true;
      return () => {
        if (!active) return;
        active = false;
        captureReaders.current -= 1;
        setReading(captureReaders.current > 0 || pickerReading.current);
      };
    });
    const forgetPainter = registerStudioLayerColorPainter((ownColor) => {
      const previous = pickerReading.current;
      pickerReading.current = ownColor;
      try { setReading(ownColor || captureReaders.current > 0); }
      catch (error) { pickerReading.current = previous; throw error; }
      node.getLayer()?.draw();
    });
    return () => { forgetCapture(); forgetPainter(); };
  }, []);
  return (
    <Group ref={group} isolated globalCompositeOperation={composite as GlobalCompositeOperation}>
      {children}
      <Shape listening={false} sceneFunc={(context) => { if (!reading.current) paintLayerColor(context, color); }} />
    </Group>
  );
}
