import { useContext, useEffect, useRef, useState } from "react";

import { StudioNormalMapTransferContext } from "./studio-normal-map-transfer-context";
import { requestStudioShadingAssistOpen } from "./studio-shading-assist-open-request";
import "./studio-depth-normal-map-i18n";

import type { StudioShadingNormalField } from "../studio-shading-assist";
import type { StudioDepthNormalRefinementOptions } from "./studio-depth-normal-refinement";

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
  const [refinement, setRefinement] = useState<StudioDepthNormalRefinementOptions>({ calibration: false, detail: false });
  const job = useRef<AbortController | null>(null);
  const generation = channel?.generation;
  useEffect(() => {
    job.current?.abort(); setBusy(false); setError(null); setSent(false);
    return () => { job.current?.abort(); };
  }, [generation, geometry, natural, refinement]);
  if (!channel) return null;

  async function transfer() {
    if (!channel || !geometry || !natural || busy || disabled) return;
    const controller = new AbortController();
    job.current?.abort(); job.current = controller;
    setBusy(true); setError(null); setSent(false);
    try {
      const { createStudioDepthNormalMap } = await import("./studio-depth-normal-map");
      controller.signal.throwIfAborted();
      const map = refinement.calibration || refinement.detail
        ? await createStudioDepthNormalMap(geometry, natural.width, natural.height, controller.signal, refinement)
        : await createStudioDepthNormalMap(geometry, natural.width, natural.height, controller.signal);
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
    <fieldset disabled={disabled || busy || !geometry || !natural} className="space-y-1 rounded-lg border border-line p-2 disabled:opacity-60">
      <legend className="px-1 text-xs font-semibold text-fg">{t("studio.depthNormal.options", "노멀 생성 옵션")}</legend>
      <label className="flex min-h-11 items-center gap-2 text-xs text-fg">
        <input type="checkbox" className="size-4 shrink-0 accent-accent" checked={refinement.calibration}
          onChange={(event) => { const calibration = event.currentTarget.checked; setRefinement((value) => ({ ...value, calibration })); }} />
        <span>{t("studio.depthNormal.calibration", "노멀 정면 보정")}</span>
      </label>
      <p className="text-xs leading-relaxed text-fg-2">{t("studio.depthNormal.calibrationHint", "평균 기울기를 정면으로 맞춰요. 의도한 전체 기울기도 바뀔 수 있어요.")}</p>
      <label className="flex min-h-11 items-center gap-2 text-xs text-fg">
        <input type="checkbox" className="size-4 shrink-0 accent-accent" checked={refinement.detail}
          onChange={(event) => { const detail = event.currentTarget.checked; setRefinement((value) => ({ ...value, detail })); }} />
        <span>{t("studio.depthNormal.detail", "노멀 디테일 강조")}</span>
      </label>
      <p className="text-xs leading-relaxed text-fg-2">{t("studio.depthNormal.detailHint", "작은 굴곡의 방향 차이를 강조해요. 추정 오차도 함께 강해질 수 있어요.")}</p>
      <p className="text-xs leading-relaxed text-fg-2">{t("studio.depthNormal.optionsHint", "읽은 형태를 기기 안에서 보정해요. AI를 다시 실행하지 않으며 두 옵션을 끄면 기존 노멀맵을 사용해요.")}</p>
    </fieldset>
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
