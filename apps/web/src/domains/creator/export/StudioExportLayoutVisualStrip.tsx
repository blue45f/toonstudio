import { Blend, FileImage, Layers2 } from "lucide-react";
import type { ReactElement } from "react";

import { translateBilingualValueForActiveLocale } from "@/shared/lib/i18n-bilingual-copy";

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("StudioExportLayoutVisualStrip", ko, en);

/** 문서 정보와 형식의 지원 범위만 표시한다. 분할·투명도 적용 여부를 추정하지 않는다. */
export function StudioExportLayoutVisualStrip({
  exportFormat,
  exportPresetId,
  pageCount,
}: {
  readonly exportFormat: string;
  readonly exportPresetId: string | null;
  readonly pageCount: number;
}): ReactElement {
  const supportsTransparency = exportFormat === "png" || exportFormat === "webp";
  const rasterFormat = supportsTransparency || exportFormat === "jpg";

  return (
    <details data-testid="export-layout-visual-strip" className="min-w-0 rounded-xl border border-line/70 bg-panel/50 px-3 [word-break:keep-all]">
      <summary className="min-h-11 cursor-pointer py-3 text-xs text-fg-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent">
        <span className="inline-flex max-w-full flex-wrap items-center gap-2 align-middle">
          <FileImage size={16} aria-hidden="true" />
          <span>{bi("파일 형식 안내", "Image format details")}</span>
          <span className="font-semibold tabular-nums text-fg"><span className="sr-only">{bi("문서 전체 페이지 · ", "All document pages · ")}</span>{pageCount}p / {exportFormat.toUpperCase()}</span>
        </span>
      </summary>
      <ul className="space-y-2 border-t border-line/60 py-3 text-xs leading-5 text-fg-2">
        {rasterFormat ? <li className="flex items-start gap-2"><Layers2 size={16} className="mt-0.5 shrink-0" aria-hidden="true" /><span>{bi("레이어를 합친 이미지예요. 편집 레이어는 보존하지 않아요.", "Layers are flattened into an image. Editable layers are not preserved.")}</span></li> : null}
        <li className="flex items-start gap-2" data-format-supports-transparency={supportsTransparency}>
          <Blend size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
          <span>{supportsTransparency
            ? bi("투명 배경 지원 · 적용 여부는 배경 설정에서 확인해요.", "Supports transparency · Check the background setting to enable it.")
            : exportFormat === "jpg"
              ? bi("JPG는 불투명 이미지예요. 투명 배경은 PNG·WebP를 선택하세요.", "JPG is opaque. Choose PNG or WebP for transparency.")
              : bi("이 형식의 지원 범위를 확인하세요.", "Check the capabilities of this format.")}</span>
        </li>
        {exportPresetId ? <li>{bi("선택한 플랫폼 규격과 분할 설정은 ‘게시 준비’에서 확인해요.", "Review the selected platform preset and slicing settings in Prepare to publish.")}</li> : null}
      </ul>
    </details>
  );
}
