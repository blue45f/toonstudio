import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { downloadCreativeImage, type CreativeImageInput } from "./creative-image-files";
import { canSelectCreativeRegion } from "./creative-region-limits";
import { CreativeMaskEditor } from "./creative-tools/CreativeMaskEditor";
import type { CreativeReference } from "./creative-tools/creative-provider-schema";

const BUTTON = "min-h-11 min-w-11 rounded-xl border border-line bg-card px-3 py-2 text-sm font-semibold text-fg hover:bg-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-50";

interface Props {
  readonly source: CreativeImageInput;
  readonly disabled: boolean;
  /** null이면 전체 편집, 빈 문자열이면 영역 선택이 끝날 때까지 생성을 보류한다. */
  readonly value: string | null;
  readonly onChange: (mask: string | null) => void;
}

export function CreativeRegionEditor({ source, disabled, value, onChange }: Props) {
  const t = useBilingual("studio.creativeRegion");
  const available = useMemo(() => canSelectCreativeRegion(source), [source]);
  const reference = useMemo<CreativeReference>(() => ({
    id: source.resultId ?? "editing-source", role: "source", kind: "image",
    dataUrl: source.dataUrl, width: source.width, height: source.height, name: source.name,
  }), [source]);
  const controller = useRef<AbortController | null>(null);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useLayoutEffect(() => {
    return () => { controller.current?.abort(); };
  }, [source, value, disabled]);

  const exportPart = async (part: "selection" | "remainder") => {
    if (controller.current || disabled || !value) return;
    const active = new AbortController(); controller.current = active;
    setExporting(true); setError(null);
    try {
      const { prepareCreativeRegion, exportCreativeRegion } = await import("./creative-region");
      const region = await prepareCreativeRegion(source.dataUrl, value, source, active.signal);
      const output = await exportCreativeRegion(region, part, active.signal);
      active.signal.throwIfAborted();
      const filename = source.name.replace(/\.[^.]*$/u, "").slice(0, 76) || "image";
      downloadCreativeImage(output, filename + "-" + part);
    } catch (cause) {
      if (!active.signal.aborted) setError(cause instanceof Error ? cause.message : t("영역을 분리하지 못했어요.", "Could not extract the selected area."));
    } finally {
      if (controller.current === active) { controller.current = null; setExporting(false); }
    }
  };

  return <div className="min-w-0 space-y-3 [word-break:keep-all]">
    <button type="button" className={BUTTON} disabled={disabled || exporting || (!available && value === null)}
      aria-pressed={value !== null} onClick={() => { setError(null); onChange(value === null ? "" : null); }}>
      {t("선택 영역만 편집", "Edit selected area only")}
    </button>
    {!available ? <p className="text-xs leading-5 text-fg-2">{t("영역 편집은 8MiB 이하, 288만 픽셀 이내 원본에서 사용할 수 있어요.", "Area editing supports images up to 8 MiB and 2.88 megapixels.")}</p> : null}
    {available && value !== null ? <>
      <CreativeMaskEditor source={reference} allowRectangle disabled={disabled || exporting}
        onMaskChange={(mask) => { setError(null); onChange(mask?.dataUrl ?? ""); }} />
      <p className="text-xs leading-5 text-fg-2">{t("생성할 때 원본 전체와 선택 범위의 좌표를 AI에 보내요. 받은 이미지를 원본 크기에 맞춘 뒤 이 기기에서 칠한 부분만 교체해요.", "Generation sends the full source and selection bounds to AI. The result is resized to the source and only painted pixels are replaced on this device.")}</p>
      <div role="group" aria-label={t("투명 PNG 분리", "Extract transparent PNGs")} className="flex flex-wrap gap-2">
        <button type="button" className={BUTTON} disabled={!value || disabled || exporting}
          onClick={() => void exportPart("selection")}>{t("선택 부분 PNG", "Selection PNG")}</button>
        <button type="button" className={BUTTON} disabled={!value || disabled || exporting}
          onClick={() => void exportPart("remainder")}>{t("나머지 PNG", "Remainder PNG")}</button>
      </div>
      <p className="text-xs leading-5 text-fg-2">{t("PNG 분리는 AI 요청 없이 원본에서 바로 내려받아요.", "PNG extraction uses the original on this device without an AI request.")}</p>
      {exporting ? <p role="status" className="text-sm text-fg">{t("영역을 분리하고 있어요.", "Extracting the area…")}</p> : null}
      {error ? <p role="alert" className="text-sm text-fg [overflow-wrap:anywhere]">{error}</p> : null}
    </> : null}
  </div>;
}
