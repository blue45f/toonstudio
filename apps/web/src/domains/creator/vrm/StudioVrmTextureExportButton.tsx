import { useEffect, useRef, useState } from "react";
import { downloadBlob } from "../export/studio-export";

import { useT } from "@/shared/lib/i18n";
import "../studio-vrm-panel-status-i18n";
import { useSurfacePaintText } from "./studio-vrm-surface-paint-i18n";
import type { StudioVrmTexturePaintRuntime } from "./studio-vrm-texture-paint-runtime";

export function StudioVrmTextureExportButton({ runtime, disabled }: {
  readonly runtime: StudioVrmTexturePaintRuntime | null;
  readonly disabled: boolean;
}) {
  const t = useT();
  const text = useSurfacePaintText();
  const active = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => () => {
    active.current?.abort();
    setError("");
  }, [runtime]);
  const run = async () => {
    if (!runtime || disabled || active.current) return;
    const controller = new AbortController();
    active.current = controller; setBusy(true); setError("");
    try {
      const { exportStudioVrmTexturePaintArchive } = await import("./studio-vrm-texture-paint-export");
      const blob = await exportStudioVrmTexturePaintArchive(runtime, { signal: controller.signal });
      if (!controller.signal.aborted) downloadBlob(blob, "surface-textures.zip");
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : t("studio.vrmPanelStatus.textureExport.exportFailed", "텍스처를 내보내지 못했어요."));
    } finally {
      if (active.current === controller) { active.current = null; setBusy(false); }
    }
  };
  return <div className="flex min-w-0 flex-wrap items-center gap-2">
    <button type="button" disabled={disabled || !runtime || busy} onClick={() => { void run(); }}
      className="min-h-11 rounded-lg border border-line bg-card px-3 text-xs font-semibold focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-45">
      {busy ? t("studio.vrmPanelStatus.textureExport.exporting", "텍스처 내보내는 중…") : text("exportZip")}
    </button>
    {busy ? <button type="button" onClick={() => active.current?.abort()} aria-label={text("exportCancelLabel")}
      className="min-h-11 rounded-lg border border-line px-3 text-xs focus-visible:outline-2 focus-visible:outline-accent">{text("exportCancel")}</button> : null}
    {error ? <p role="alert" className="basis-full text-xs text-bad">{error}</p> : null}
  </div>;
}
