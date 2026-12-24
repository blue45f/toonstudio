/**
 * 필터 대화상자 캔버스 끌기 조절의 안내 띠(useStudioFilterCanvasScrub 와 짝). 컴포넌트만 내보내 Fast Refresh 경계를 지킨다.
 */
import { STUDIO_FILTER_CANVAS_SCRUB_I18N_KO } from "./studio-filter-canvas-scrub-i18n";
import { studioFilterParamName } from "./studio-filter-names";

import type { StudioFilterCanvasScrubTarget } from "./studio-filter-canvas-scrub";
import type { StudioFilterDraft } from "./studio-filter-menu";
import type { StudioFilterCanvasScrubRect } from "./useStudioFilterCanvasScrub";
import type { ReactElement } from "react";

import { useT } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

/**
 * 캔버스 구멍 위쪽 가운데의 안내·현재 값 띠(Procreate 의 "Slide to adjust" 막대). 스크림 버튼 안이라 화면 읽기에서는
 * 숨고, 포인터 입력은 막지 않는다.
 */
export function StudioFilterCanvasScrubHint({
  cutout,
  draft,
  target,
  readout,
}: {
  readonly cutout: StudioFilterCanvasScrubRect;
  readonly draft: StudioFilterDraft;
  readonly target: StudioFilterCanvasScrubTarget | null;
  readonly readout: string | null;
}): ReactElement | null {
  const t = useT();
  const bt = useBilingual("studio.filterDialog");
  if (!target) return null;
  const hint = draft.kind === "motion-blur"
    ? t("studio.filterCanvasScrub.motionHint", STUDIO_FILTER_CANVAS_SCRUB_I18N_KO["studio.filterCanvasScrub.motionHint"])
    : t("studio.filterCanvasScrub.hint", { label: studioFilterParamName(bt, target.label) }, STUDIO_FILTER_CANVAS_SCRUB_I18N_KO["studio.filterCanvasScrub.hint"]);
  return (
    <span
      data-studio-filter-canvas-scrub-hint={readout ? "value" : "hint"}
      className="pointer-events-none absolute max-w-[min(22rem,90vw)] -translate-x-1/2 truncate rounded-full bg-panel/90 px-3 py-1 text-xs font-semibold text-fg shadow-md ring-1 ring-accent/45"
      style={{ top: cutout.top + 8, left: cutout.left + cutout.width / 2 }}
    >
      {readout ?? hint}
    </span>
  );
}
