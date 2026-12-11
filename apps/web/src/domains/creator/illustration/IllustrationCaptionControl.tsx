import { useEffect, useRef, useState } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { captionIllustration } from "./illustration-caption";

interface Props {
  readonly disabled: boolean;
  readonly getSource: () => string | undefined;
  readonly onCaption: (caption: string) => void;
  readonly onBusyChange: (busy: boolean) => void;
}

export function IllustrationCaptionControl({ disabled, getSource, onCaption, onBusyChange }: Props) {
  const bt = useBilingual("IllustrationCaptionControl");
  const request = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => () => { request.current?.abort(); onBusyChange(false); }, [onBusyChange]);

  const describe = async () => {
    if (disabled || request.current) return;
    const controller = new AbortController(); request.current = controller;
    setBusy(true); onBusyChange(true); setError(null);
    try {
      const sourceDataUrl = getSource();
      if (!sourceDataUrl) throw new Error(bt("설명할 이미지를 먼저 선택해 주세요.", "Select an image to describe first."));
      const caption = await captionIllustration({ sourceDataUrl, signal: controller.signal });
      if (!controller.signal.aborted && request.current === controller) onCaption(caption);
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : bt("이미지를 설명하지 못했어요.", "Could not describe the image."));
    } finally {
      if (!controller.signal.aborted && request.current === controller) {
        request.current = null; setBusy(false); onBusyChange(false);
      }
    }
  };

  return <div className="space-y-2">
    <button type="button" disabled={disabled || busy} onClick={() => void describe()}
      className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl border border-line bg-panel px-3 text-xs font-semibold text-fg-2 focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-45">
      {busy ? bt("이미지 읽는 중…", "Reading image…") : bt("이미지를 설명으로", "Describe this image")}
    </button>
    {busy ? <button type="button" onClick={() => {
      request.current?.abort(); request.current = null; setBusy(false); onBusyChange(false);
    }} className="ml-2 min-h-11 min-w-11 rounded-xl border border-line px-3 text-xs text-fg-2">{bt("설명 취소", "Cancel description")}</button> : null}
    {error ? <p role="alert" className="text-xs text-fg">{error}</p> : null}
  </div>;
}
