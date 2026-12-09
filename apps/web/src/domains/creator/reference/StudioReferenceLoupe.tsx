import { useSyncExternalStore } from "react";
import { useStudioReferenceLoupeText } from "./studio-reference-loupe-i18n";
import { StudioEyedropperLoupe } from "../StudioEyedropperLoupe";
import type { StudioEyedropperPreviewStore } from "../studio-eyedropper-preview-store";

/** 레퍼런스 원본 색과 좌표만 표시한다. 브러시 색을 추측하거나 변경하지 않는다. */
export function StudioReferenceLoupe({ store }: { readonly store: StudioEyedropperPreviewStore }) {
  const text = useStudioReferenceLoupeText();
  const frame = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getServerSnapshot);
  return frame ? <StudioEyedropperLoupe open {...frame} showTargetColor={false} sampleLabel={text.sample} transparentLabel={text.transparent} /> : null;
}
