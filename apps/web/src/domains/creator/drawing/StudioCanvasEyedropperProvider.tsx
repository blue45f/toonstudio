import { Suspense, useEffect, useState, type ReactNode } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import {
  StudioCanvasEyedropperContext,
  type StudioCanvasEyedropperContextValue,
} from "./studio-canvas-eyedropper-context";
import { studioCanvasEyedropperCopy, studioCanvasEyedropperStatusCopy } from "./studio-canvas-eyedropper-copy";

const StudioEyedropperLoupe = lazyRetry(
  () => import("../color/StudioEyedropperLoupe").then(module => ({ default: module.StudioEyedropperLoupe })),
  "StudioEyedropperLoupe",
);

export function StudioCanvasEyedropperProvider(props: {
  value: StudioCanvasEyedropperContextValue;
  children: ReactNode;
}) {
  const bt = useBilingual("studio.canvasEyedropper");
  const { state, preview, settings } = props.value;
  const [dismissedRequest, setDismissedRequest] = useState<number | null>(null);
  useEffect(() => {
    if (state.phase === "idle" || state.phase === "sampling") return;
    const timer = setTimeout(() => setDismissedRequest(state.requestId), 3500);
    return () => clearTimeout(timer);
  }, [state.phase, state.requestId]);
  const visible = state.phase !== "idle" && dismissedRequest !== state.requestId;
  const captured = preview?.result;
  return (
    <StudioCanvasEyedropperContext value={props.value}>
      {props.children}
      <output aria-live="polite" aria-busy={state.phase === "sampling"}
        data-studio-eyedropper-status={state.phase} data-studio-eyedropper-request={state.requestId} data-studio-eyedropper-active={props.value.active}
        className={visible
          ? "pointer-events-none fixed bottom-24 left-3 z-[110] max-w-[min(28rem,calc(100vw-1.5rem))] rounded-lg border border-line bg-panel px-3 py-2 text-xs text-fg shadow-lg"
          : "sr-only"}>
        {studioCanvasEyedropperStatusCopy(state, bt)}
      </output>
      {visible && preview && captured ? (
        <Suspense fallback={null}><StudioEyedropperLoupe open={settings.showLoupe} pointer={preview.pointer}
          capture={captured.capture ?? null} sample={captured.status === "sampled" ? captured.sample : null}
          target={preview.target} currentTargetColor={preview.previousColor}
          referenceLabel={studioCanvasEyedropperCopy(settings.reference, bt)}
          layerName={captured.status === "sampled" ? captured.layerName : null}
          sampleLabel={studioCanvasEyedropperCopy("sampledLabel", bt)}
          transparentLabel={studioCanvasEyedropperCopy("transparent", bt)} /></Suspense>
      ) : null}
    </StudioCanvasEyedropperContext>
  );
}
