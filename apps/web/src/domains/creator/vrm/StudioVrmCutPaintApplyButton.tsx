import { useEffect, useRef, useState } from "react";
import type { StudioVrmSurfacePaintSettings } from "./studio-vrm-scene-document";
import type { StudioVrmTexturePaintRuntime } from "./studio-vrm-texture-paint-runtime";
import type { StudioVrmCutPaintSession } from "./studio-vrm-cut-paint-session";
import type { StudioVrmPngWorkerSession } from "./studio-vrm-png-worker-session";
import { surfacePaintErrorNow } from "./studio-vrm-surface-paint-error-i18n";
import { useSurfacePaintText } from "./studio-vrm-surface-paint-i18n";

export function StudioVrmCutPaintApplyButton({session, runtime, disabled, pngSession, onApply}: {
  session: StudioVrmCutPaintSession; runtime: StudioVrmTexturePaintRuntime | null; disabled: boolean;
  pngSession?: StudioVrmPngWorkerSession; onApply: (paint: StudioVrmSurfacePaintSettings, current: () => boolean) => Promise<boolean>;
}) {
  const text = useSurfacePaintText();
  const request = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => () => request.current?.abort(), [runtime, session]);
  async function apply() {
    if (!runtime || disabled || request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError("");
    try {
      const before = runtime.getContentRevision();
      const { persistStudioVrmTexturePaintRuntime } = await import("./studio-vrm-texture-paint-persistence");
      session.resetStaging();
      const paint = await persistStudioVrmTexturePaintRuntime(runtime, {signal:controller.signal, pngSession, dependencies:session.dependencies});
      controller.signal.throwIfAborted();
      const current = () => !controller.signal.aborted && before === runtime.getContentRevision() && runtime.getSnapshot().activeOperation === null;
      if (!current()) throw new Error(text("cutChanged"));
      await onApply(paint, current);
    } catch (cause) {
      if (!controller.signal.aborted) setError(surfacePaintErrorNow(cause) ?? (cause instanceof Error ? cause.message : text("cutFailed")));
    } finally {
      if (request.current === controller) {
        request.current = null;
        if (!controller.signal.aborted) setBusy(false);
      }
    }
  }
  return <div className="text-right">
    {error && <p role="alert" className="mb-1 text-xs text-danger">{error}</p>}
    <button type="button" disabled={!runtime || disabled || busy} onClick={apply}
      className="min-h-11 rounded-lg bg-accent px-4 text-sm font-semibold text-on-accent disabled:opacity-45">
      {text(busy ? "cutApplying" : "cutApply")}
    </button>
  </div>;
}
