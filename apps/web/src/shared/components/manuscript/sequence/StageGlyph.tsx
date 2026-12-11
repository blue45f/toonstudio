import { useId } from "react";

import { PrintDefs } from "../core/PrintDefs";
import type { PlateId } from "../core/print-types";
import type { StageGlyphId, StageGlyphProps } from "./sequence-types";
import { STAGE_GLYPHS_LEARN } from "./stage-glyphs-learn";
import { STAGE_GLYPHS_MAKE } from "./stage-glyphs-make";
import { STAGE_GLYPHS_SHARE } from "./stage-glyphs-share";

const GLYPHS: Readonly<Record<StageGlyphId, (props: StageGlyphProps) => ReturnType<typeof STAGE_GLYPHS_MAKE.plan>>> = {
  ...STAGE_GLYPHS_MAKE,
  ...STAGE_GLYPHS_SHARE,
  ...STAGE_GLYPHS_LEARN,
};

/** 단계 글리프 한 장(160×120 먹 선 그림). 장식이다 — 이름은 곁의 이름표가 말한다. */
export function StageGlyph({ id, plate, className }: { readonly id: StageGlyphId; readonly plate: PlateId; readonly className?: string }) {
  const defsId = `sg${useId().replace(/[^a-zA-Z0-9_-]/gu, "")}`;
  return (
    <svg viewBox="0 0 160 120" className={className} aria-hidden="true" focusable="false" data-glyph={id}>
      <PrintDefs id={defsId} plate={plate} />
      {GLYPHS[id]({ plate, defsId })}
    </svg>
  );
}
