import { Suspense, useSyncExternalStore } from "react";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import { useStudioReferenceLoupeText } from "./studio-reference-loupe-i18n";
import type { StudioEyedropperPreviewStore } from "../color/eyedropper-preview-store";

const StudioEyedropperLoupe = lazyRetry(() => import("../color/StudioEyedropperLoupe").then(module => ({ default: module.StudioEyedropperLoupe })), "StudioEyedropperLoupe");

/** 레퍼런스 원본 색과 좌표만 표시한다. 브러시 색을 추측하거나 변경하지 않는다. */
export function StudioReferenceLoupe({ store }: { readonly store: StudioEyedropperPreviewStore }) {
  const text = useStudioReferenceLoupeText();
  const frame = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getServerSnapshot);
  return frame ? <Suspense fallback={null}><StudioEyedropperLoupe open {...frame} showTargetColor={false} sampleLabel={text.sample} transparentLabel={text.transparent} /></Suspense> : null;
}
