export const STUDIO_ZOOM_PREVIEW_EVENT = "studio:zoom-preview";

export function signalStudioZoomPreview(node: EventTarget, zoom: number): void {
  if (!Number.isFinite(zoom) || typeof CustomEvent !== "function") return;
  node.dispatchEvent(new CustomEvent<number>(STUDIO_ZOOM_PREVIEW_EVENT, { detail: zoom }));
}
