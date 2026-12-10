import type { StudioInspectorRoute } from "../studio-inspector-layout";

const requestOrder = new WeakMap<object, number>();
let nextRequestOrder = 0;
/** 같은 밀리초에 누른 도구도 실제 클릭 순서대로 마지막 요청을 선택한다. */
export function registerStudioImageToolRequest(request: object): void {
  requestOrder.set(request, ++nextRequestOrder);
}
export function studioImageToolRequestOrder(request: object): number {
  return requestOrder.get(request) ?? 0;
}

export const STUDIO_INSPECTOR_IMAGE_TOOL_WAKE_EVENT = "studio-inspector-image-tool-wake";
export const STUDIO_INSPECTOR_IMAGE_TOOL_OPENING_COPY = ["studio.inspectorImageTool.opening", "속성 패널을 여는 중이에요. 선택한 그림을 확인한 뒤 도구로 이동해요."] as const;
export interface StudioInspectorImageToolWakeDetail {
  readonly route: StudioInspectorRoute;
  handled?: boolean;
}
export function isStudioInspectorImageToolWakeDetail(value: unknown): value is StudioInspectorImageToolWakeDetail {
  if (typeof value !== "object" || value === null || !("route" in value)) return false;
  const route = value.route;
  return typeof route === "object" && route !== null && "primary" in route
    && (route.primary === "layers" || (route.primary === "properties" && "image" in route && (route.image === "quick" || route.image === "fill")));
}

/** 닫힌 호스트는 레이어 목록으로만 깨운다. 실제 이미지 도구 진입은 마운트된 인스펙터의 검사가 맡는다. */
export function wakeStudioImageToolInspector(route: StudioInspectorRoute = { primary: "layers" }): boolean {
  if (typeof window === "undefined") return false;
  const detail: StudioInspectorImageToolWakeDetail = { route };
  window.dispatchEvent(new CustomEvent<StudioInspectorImageToolWakeDetail>(STUDIO_INSPECTOR_IMAGE_TOOL_WAKE_EVENT, { detail }));
  return detail.handled === true;
}
