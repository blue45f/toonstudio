import { Download, Loader2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { STUDIO_COMPOSITION_REFERENCE_COPY } from "../../ai/studio-composition-reference-i18n";
import type { StudioMannequinSceneHandle } from "../studio-mannequin-scene";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { useI18n } from "@/shared/lib/i18n";

interface Props {
  readonly getScene: () => Pick<StudioMannequinSceneHandle, "captureOpenPoseDataUrl"> | null;
  readonly scale: number;
  readonly contextKey: string;
  readonly disabled: boolean;
  readonly onBusyChange: (busy: boolean) => void;
}

/** 저장은 명시 클릭 한 번에만 수행하고 탭·문서·패널 수명 밖의 응답은 버린다. */
export function StudioMannequinOpenPoseExport(props: Props) {
  const locale = useI18n((state) => state.lang.startsWith("ko") ? "ko" : "en");
  const copy = STUDIO_COMPOSITION_REFERENCE_COPY[locale];
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ error: boolean; text: string } | null>(null);
  const activeRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(false);
  const latestRef = useRef(props);
  latestRef.current = props;

  useEffect(() => {
    mountedRef.current = true;
    setBusy(false);
    setNotice(null);
    return () => {
      mountedRef.current = false;
      if (activeRef.current) {
        activeRef.current.abort();
        activeRef.current = null;
        latestRef.current.onBusyChange(false);
      }
    };
  }, [props.contextKey]);

  function cancel() {
    if (!activeRef.current) return;
    activeRef.current.abort();
    activeRef.current = null;
    props.onBusyChange(false);
    setBusy(false);
    setNotice({ error: false, text: copy.openPoseCancelled });
  }

  async function save() {
    const scene = props.getScene();
    if (!scene || props.disabled || activeRef.current) return;
    const controller = new AbortController();
    const context = props.contextKey;
    activeRef.current = controller;
    const current = () => mountedRef.current && !controller.signal.aborted && activeRef.current === controller &&
      latestRef.current.contextKey === context && latestRef.current.getScene() === scene;
    setBusy(true);
    props.onBusyChange(true);
    setNotice(null);
    try {
      const result = await scene.captureOpenPoseDataUrl(props.scale, { signal: controller.signal });
      if (!current()) return;
      const anchor = document.createElement("a");
      anchor.href = result.pngDataUrl;
      anchor.download = "toonstudio-openpose-" + Date.now() + ".png";
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      setNotice({ error: false, text: copy.openPoseSaved + " (" + result.width + "×" + result.height + ")" });
    } catch {
      if (current()) setNotice({ error: true, text: copy.openPoseFailed });
    } finally {
      if (activeRef.current === controller) {
        activeRef.current = null;
        latestRef.current.onBusyChange(false);
        if (mountedRef.current) setBusy(false);
      }
    }
  }

  return (
    <div className="min-w-0 space-y-2 border-t border-line/60 pt-3 [word-break:keep-all]">
      <button type="button" disabled={props.disabled || busy} onClick={() => { void save(); }}
        className={buttonClass({ size: "md", variant: "quiet", className: "min-h-11 w-full gap-1.5 whitespace-normal" })}>
        {busy ? <Loader2 size={15} aria-hidden className="animate-spin" /> : <Download size={15} aria-hidden />}
        {copy.openPoseDownload}
      </button>
      <p className="text-xs leading-5 text-fg-2">{copy.openPoseDownloadHint}</p>
      {busy ? <button type="button" onClick={cancel} className={buttonClass({ size: "sm", variant: "quiet", className: "min-h-11" })}>{copy.openPoseCancel}</button> : null}
      {notice ? <p role={notice.error ? "alert" : "status"} className={notice.error ? "text-xs leading-5 text-bad" : "text-xs leading-5 text-fg-2"}>{notice.text}</p> : null}
    </div>
  );
}
