import { wakeStudioImageToolInspector } from "../../inspector/studio-inspector-image-tool-channel";

import type { StudioAiDrawingLayerMode } from "./studio-ai-drawing-layer-types";

type Pending = { readonly mode: StudioAiDrawingLayerMode; readonly at: number };
let pending: Pending | null = null;
const listeners = new Set<() => void>();
function publish(value: Pending | null): void { pending = value; for (const listener of listeners) listener(); }
export function subscribeStudioAiDrawingLayerOpen(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
export function getStudioAiDrawingLayerOpen(): Pending | null { return pending; }
export function takeStudioAiDrawingLayerOpen(now = Date.now()): StudioAiDrawingLayerMode | null {
  const value = pending;
  publish(null);
  return value && now - value.at <= 60_000 ? value.mode : null;
}
/** 도구를 여는 요청만 전달한다. 이 함수 자체는 캡처·전송·생성을 실행하지 않는다. */
export function requestStudioAiDrawingLayerOpen(mode: StudioAiDrawingLayerMode): boolean {
  publish({ mode, at: Date.now() });
  return wakeStudioImageToolInspector({ primary: "properties", image: "quick" });
}
