/** 캔버스 패널의 재단선 한 줄: 페이지가 지닌 재단선·도련선·기본 틀을 화면에 보일지 고르고, 선마다의 뜻을 알려 준다. */

import { useSyncExternalStore } from "react";

import { localizeText } from "../canvas/studio-canvas-viewport-primitives";
import { readStudioPrintFramesVisible, setStudioPrintFramesVisible, subscribeStudioPrintFramesVisible } from "../canvas/studio-print-frame-visibility";

import { useT } from "@/shared/lib/i18n";

import "../localization/studio-panel-labels-i18n";

export interface StudioPrintFrameRowProps {
  readonly checkboxClass: string;
  readonly rowClass: string;
}

/** 보는 화면만 바꾸고 문서는 고치지 않으므로, 문서 설정이 잠겨 있어도 쓸 수 있다. */
export function StudioPrintFrameRow({ checkboxClass, rowClass }: StudioPrintFrameRowProps) {
  const t = useT();
  const isVisible = useSyncExternalStore(subscribeStudioPrintFramesVisible, readStudioPrintFramesVisible, readStudioPrintFramesVisible);
  return (
    <>
      <label className={rowClass}>
        {localizeText(t, "재단선 보기", "studio.canvas.printFrames")}
        <input
          type="checkbox"
          checked={isVisible}
          onChange={(event) => setStudioPrintFramesVisible(event.currentTarget.checked)}
          className={checkboxClass}
        />
      </label>
      {isVisible && (
        <p className="rounded-md border border-line bg-card px-2 py-1.5 text-xs leading-snug text-fg-3">
          {localizeText(
            t,
            "실선은 재단선, 긴 점선은 도련선, 짧은 점선은 기본 틀이에요. 화면에만 보이고 내보내는 그림에는 나오지 않아요.",
            "studio.canvas.printFramesLegend",
          )}
        </p>
      )}
    </>
  );
}
