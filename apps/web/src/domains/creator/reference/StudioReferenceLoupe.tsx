import { useSyncExternalStore } from "react";
import { StudioEyedropperLoupe } from "../StudioEyedropperLoupe";
import type { StudioEyedropperPreviewStore } from "../studio-eyedropper-preview-store";

/** 레퍼런스 원본 색과 좌표만 표시한다. 브러시 색을 추측하거나 변경하지 않는다. */
export function StudioReferenceLoupe({ store }: { readonly store: StudioEyedropperPreviewStore }) {
  const frame = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getServerSnapshot);
  return frame ? <StudioEyedropperLoupe open {...frame} showTargetColor={false} sampleLabel="원본 픽셀" /> : null;
}
