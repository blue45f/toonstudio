import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { studioChosenSizeScale, useStudioWorkWidth } from "./chosen-export-size";

/** 그릴 때 쓰는 좌표와 나가는 크기가 다를 때, 실제로 나가는 크기를 알린다. */
export function StudioChosenSizeNote({ canvasWidth, canvasHeight, className }: {
  readonly canvasWidth: number;
  readonly canvasHeight: number;
  readonly className?: string;
}) {
  const bt = useBilingual("StudioChosenSizeNote");
  const scale = studioChosenSizeScale(useStudioWorkWidth(), canvasWidth) ?? 1;
  if (scale === 1) return null;
  return (
    <p data-studio-chosen-size-note="true" className={className ?? "text-xs leading-5 text-fg-3 [word-break:keep-all]"}>
      {bt("그릴 때 쓰는 좌표예요. 이 기기의 기본 내보내기 크기는", "These are drawing coordinates. The default export size on this device is")}{" "}
      <strong className="whitespace-nowrap tabular-nums text-fg-2">{Math.round(canvasWidth * scale)}×{Math.round(canvasHeight * scale)}px</strong>
      {bt("예요.", ".")}
    </p>
  );
}
