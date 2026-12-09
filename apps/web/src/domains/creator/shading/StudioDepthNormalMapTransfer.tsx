import { useContext, useEffect, useRef, useState } from "react";

import { StudioNormalMapTransferContext } from "./studio-normal-map-transfer-context";
import { requestStudioShadingAssistOpen } from "./studio-shading-assist-open-request";
import "./studio-depth-normal-map-i18n";

import type { StudioShadingNormalField } from "../studio-shading-assist";

import { useT } from "@/shared/lib/i18n";

interface Props {
  readonly geometry: StudioShadingNormalField | null;
  readonly natural: { readonly width: number; readonly height: number } | null;
  readonly disabled: boolean;
}
const button = "min-h-11 min-w-11 rounded-lg border border-line bg-card px-3 py-2 text-xs font-semibold text-fg hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-50";

export function StudioDepthNormalMapTransfer({ geometry, natural, disabled }: Props) {
  const t = useT();
  const channel = useContext(StudioNormalMapTransferContext);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const job = useRef<AbortController | null>(null);
  const generation = channel?.generation;
  useEffect(() => {
    job.current?.abort(); setBusy(false); setError(null); setSent(false);
    return () => { job.current?.abort(); };
  }, [generation, geometry, natural]);
  if (!channel) return null;

  async function transfer() {
    if (!channel || !geometry || !natural || busy || disabled) return;
    const controller = new AbortController();
    job.current?.abort(); job.current = controller;
    setBusy(true); setError(null); setSent(false);
    try {
      const { createStudioDepthNormalMap } = await import("./studio-depth-normal-map");
      controller.signal.throwIfAborted();
      const map = await createStudioDepthNormalMap(geometry, natural.width, natural.height, controller.signal);
      controller.signal.throwIfAborted();
      if (job.current !== controller || !channel.publish(channel.generation, map)) return;
      requestStudioShadingAssistOpen("normal-map");
      setSent(true);
    } catch (cause) {
      if (!controller.signal.aborted && job.current === controller) {
        const code = cause instanceof Error ? cause.message : "";
        setError(code === "invalid-image" || code === "normal-file" ? code : "failed");
      }
    } finally {
      if (!controller.signal.aborted && job.current === controller) setBusy(false);
    }
  }
  return <div className="space-y-2 [word-break:keep-all]">
    <button type="button" className={button} disabled={disabled || busy || !geometry || !natural} onClick={() => void transfer()}>
      {busy ? t("studio.depthNormal.creating", "RGB 노멀맵을 만드는 중…") : t("studio.depthNormal.use", "읽은 형태를 노멀맵으로 사용")}
    </button>
    <p className="text-xs text-fg-3">{t("studio.depthNormal.hint", "읽은 형태를 원본 픽셀 크기의 RGB 노멀맵(OpenGL · Y 위)으로 옮겨요. 최대 4,194,304픽셀이며 조명을 적용할 때 문서에 저장돼요.")}</p>
    {busy ? <button type="button" className={button} onClick={() => { job.current?.abort(); setBusy(false); }}>
      {t("studio.depthNormal.cancel", "노멀맵 만들기 취소")}
    </button> : null}
    {error ? <p role="alert" className="text-xs text-bad">{t("studio.depthNormal.error." + error,
      error === "invalid-image" ? "원본이 4,194,304픽셀을 넘어요. 원본 크기를 줄인 뒤 다시 시도해 주세요."
        : error === "normal-file" ? "노멀맵 PNG가 20MB를 넘어요. 원본 크기를 줄인 뒤 다시 시도해 주세요."
          : "노멀맵을 만들지 못했어요. 형태를 다시 읽은 뒤 시도해 주세요.")}</p> : null}
    {sent ? <p role="status" className="text-xs text-fg">{t("studio.depthNormal.sent", "노멀맵 · 다중 광원에서 조명을 확인하고 적용해 주세요.")}</p> : null}
  </div>;
}
