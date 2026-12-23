import { STUDIO_FILTER_MASK_REFERENCE_EDIT_KEYS, isStudioFilterMaskReferenceProps } from "../studio-filter-mask-surface-contract";
/** 지금 브러시의 모양·질감·필압으로 지운 획. `mode: "eraser"` 자유곡선에 붙고, 없으면 평범한 둥근 지우개다. */
export interface StudioCrdtBrushEraseExtension {
  readonly version: 1;
  /** 지우개 획의 최상위에는 둘 수 없는 칠 모델을 여기에 보관한다. */
  readonly paintModel?: "layered-flow-v1" | "bounded-flow-v2";
}

/**
 * 웹의 쓰기·읽기와 서버 투영이 함께 쓰는 유일한 해석기다. 모르는 판·모르는 키·잘못된 값은 읽지 않으므로
 * 그 획은 색을 칠하지 않고 둥근 지우개로 남는다.
 */
export function parseStudioCrdtBrushEraseExtension(value: unknown, mode: unknown): StudioCrdtBrushEraseExtension | null {
  if (mode !== "eraser" || typeof value !== "object" || value === null || Array.isArray(value)) return null;
  if (Object.keys(value).some((key) => key !== "version" && key !== "paintModel")) return null;
  if (!("version" in value) || value.version !== 1) return null;
  if (!("paintModel" in value) || value.paintModel === undefined) return { version: 1 };
  return value.paintModel === "layered-flow-v1" || value.paintModel === "bounded-flow-v2"
    ? { version: 1, paintModel: value.paintModel } : null;
}

export function isStudioCrdtProjectionTopologyReference(payload: { type: string; props: Record<string, unknown> }): boolean {
  if (payload.type !== "reference") return false;
  const keys = Object.keys(payload.props), elementType = payload.props.elementType;
  if (keys.length === 1 && typeof elementType === "string" && elementType !== "draw" &&
    !["text", "bubble", "sticker", "frame", "focusLines", "speedLines", "reference"].includes(elementType)) return true;
  if (elementType !== "image" || keys.length <= 1 || keys.some((key) => key !== "elementType" && key !== "hidden" && key !== "frameClipId" && !(STUDIO_FILTER_MASK_REFERENCE_EDIT_KEYS as readonly string[]).includes(key))) return false;
  if (Object.hasOwn(payload.props, "frameClipId") && (typeof payload.props.frameClipId !== "string" || !payload.props.frameClipId || payload.props.frameClipId.length > 160)) return false;
  if (Object.hasOwn(payload.props, "hidden") && typeof payload.props.hidden !== "boolean") return false;
  const filterProps = Object.fromEntries(STUDIO_FILTER_MASK_REFERENCE_EDIT_KEYS.flatMap((key) => Object.hasOwn(payload.props, key) ? [[key, payload.props[key]]] : []));
  return Object.keys(filterProps).length === 0 || isStudioFilterMaskReferenceProps(filterProps);
}
export { studioCrdtProjectionGroupKey } from "./group-key";
