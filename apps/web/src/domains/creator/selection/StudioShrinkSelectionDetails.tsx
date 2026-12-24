import { useMemo, useState } from "react";
import type { PixelSelection } from "../studio-selection-tools";
import { evaluateShrinkAndReferenceSelectionSummary, type ShrinkTargetBackgroundMode } from "./studio-shrink-selection";

import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";

export function StudioShrinkSelectionDetails({ selection, busy }: {
  readonly selection: PixelSelection | null;
  readonly busy: boolean;
}) {
  const bt = useBilingual("studio.shrinkSelection");
  const say = (ko: string, en: string, values: Readonly<Record<string, string | number>>) => formatI18nTemplate(bt(ko, en), values);
  const [shrinkTargetMode, setShrinkTargetMode] = useState<ShrinkTargetBackgroundMode>("transparent-or-surrounding");
  const [shrinkGapRadius, setShrinkGapRadius] = useState(2);
  const shrinkSummary = useMemo(() => evaluateShrinkAndReferenceSelectionSummary({
    normalizedOuterPoints: selection?.subpaths[0]?.points, targetMode: shrinkTargetMode, closeGapRadius: shrinkGapRadius,
  }), [selection?.subpaths, shrinkGapRadius, shrinkTargetMode]);

  return (
    <details className="rounded-lg border border-line/70 bg-card/45 px-2.5 py-1.5 text-xs [word-break:keep-all]">
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between font-semibold text-fg-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent">
        <span>{bt("축소 선택 · 참조 선화 자동 선택 기준", "Shrink and auto-select rules")}</span>
        <span className="tabular-nums text-xs text-fg-3">{say("밀착 {fitted}px · 구멍 {holes}개", "Fitted {fitted}px · holes {holes}", { fitted: shrinkSummary.shrunkSelectedPx, holes: shrinkSummary.preservedHoles })}</span>
      </summary>
      <div className="space-y-2 border-t border-line/50 pt-2">
        <label className="flex min-h-11 items-center justify-between gap-2 text-fg-2">
          <span>{bt("배경 판정 기준", "Count as background")}</span>
          <select aria-label={bt("축소 선택 배경 판정 기준", "Count as background when shrinking the selection")} disabled={busy} value={shrinkTargetMode} onChange={(e) => setShrinkTargetMode(e.target.value as ShrinkTargetBackgroundMode)} className="min-h-11 rounded-lg border border-line bg-card px-2 text-xs text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-45">
            <option value="transparent-or-surrounding">{bt("투명 영역 및 시작 테두리 색", "Clear areas and edge color")}</option>
            <option value="transparent">{bt("투명 영역만 제외", "Clear areas only")}</option>
            <option value="surrounding-color">{bt("시작 테두리 유사 색 제외", "Colors like the edge")}</option>
          </select>
        </label>
        <label className="flex min-h-11 items-center justify-between gap-2 text-fg-2">
          <span>{bt("참조 선화 틈 닫기", "Close line art gaps")}</span>
          <select aria-label={bt("참조 선화 틈 닫기", "Close line art gaps")} disabled={busy} value={shrinkGapRadius} onChange={(e) => setShrinkGapRadius(Number(e.target.value))} className="min-h-11 rounded-lg border border-line bg-card px-2 text-xs text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-45">
            <option value={0}>{bt("사용 안 함 (0px)", "Off (0px)")}</option>
            <option value={2}>{bt("표준 봉합 (2px)", "Standard (2px)")}</option>
            <option value={4}>{bt("넓은 틈 봉합 (4px)", "Wide gaps (4px)")}</option>
          </select>
        </label>
        <p className="text-xs leading-relaxed text-fg-3">{say("참조 자동 선택 판정 면적 {area}px · 닫힌 선화 안쪽 구멍도 함께 보존돼요.", "Auto-select area {area}px · holes inside closed lines are kept too.", { area: shrinkSummary.referenceSelectedPx })}</p>
      </div>
    </details>
  );
}
