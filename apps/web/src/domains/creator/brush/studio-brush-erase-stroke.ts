/**
 * 지금 브러시의 모양·질감·필압 그대로 지운 획.
 *
 * 저장은 지우개 획에 표시(`eraseWithBrush`) 하나를 더하는 방식이다. 표시를 모르는 화면·내보내기·옛 클라이언트는
 * 평범한 둥근 지우개로 다루므로, 지우려던 자리에 색이 칠해지는 일은 없다. 그릴 때만 같은 브러시의 펜 획으로
 * 되돌려 그 모양만큼 지운다.
 */
import { parseStudioCrdtBrushEraseExtension } from "@toonstudio/contracts/studio-crdt-authoring/element-projection";

import { resolveStudioBrushPresetOperation } from "./brush";
import { isStudioStrokePaintModelCompatible } from "./studio-stroke-paint-model";

import type { DrawEl } from "../studio-element-model";

export interface StudioBrushEraseStrokeLike {
  readonly mode?: DrawEl["mode"];
  readonly kind?: unknown;
  readonly eraseWithBrush?: unknown;
}

export function isStudioBrushEraseStroke(element: StudioBrushEraseStrokeLike): boolean {
  return (element.kind ?? "freehand") === "freehand"
    && parseStudioCrdtBrushEraseExtension(element.eraseWithBrush, element.mode) !== null;
}

/**
 * 펜처럼 기울기·속도·접촉을 기록하고 자·스냅을 따르는 획인지. 브러시로 지우는 획도 지우개 획이지만 그 모양은
 * 브러시가 정하므로 펜과 같은 입력을 받는다. 둥근 지우개만 빠진다.
 */
export function studioStrokeUsesBrushInput(element: StudioBrushEraseStrokeLike): boolean {
  return element.mode === "pen" || isStudioBrushEraseStroke(element);
}

/**
 * 펜 내리기가 만든 펜 획을 같은 모양의 지우개 획으로 바꾼다. 혼합 모드와 3D 보정 출처는 칠할 때만 뜻이 있어
 * 버리고, 지우개 획의 최상위에 둘 수 없는 칠 모델은 표시 안으로 옮긴다.
 */
export function toStudioBrushEraseStroke(element: DrawEl): DrawEl {
  if (
    element.mode !== "pen"
    || (element.kind ?? "freehand") !== "freehand"
    || resolveStudioBrushPresetOperation(element.brush) === "erase"
  ) return element;
  const { blendMode: _blendMode, linked3dCorrection: _linked3dCorrection, paintModel, ...stroke } = element;
  return {
    ...stroke,
    mode: "eraser",
    eraseWithBrush: paintModel === undefined ? { version: 1 } : { version: 1, paintModel },
  };
}

/** 화면과 내보내기에서만 쓰는 펜 획. 저장하지 않으며, 부르는 쪽이 이 그림의 알파만큼 아래를 지운다. */
export function studioBrushEraseStrokePaintView<T extends StudioBrushEraseStrokeLike>(element: T): T {
  const paintModel = parseStudioCrdtBrushEraseExtension(element.eraseWithBrush, element.mode)?.paintModel;
  const stroke = { ...element, mode: "pen" as const, eraseWithBrush: undefined };
  return {
    ...stroke,
    paintModel: isStudioStrokePaintModelCompatible({ ...stroke, paintModel }) ? paintModel : undefined,
  };
}
