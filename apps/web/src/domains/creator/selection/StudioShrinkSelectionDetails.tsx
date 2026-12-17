import { useMemo, useState } from "react";
import type { PixelSelection } from "../studio-selection-tools";
import { evaluateShrinkAndReferenceSelectionSummary, type ShrinkTargetBackgroundMode } from "./studio-shrink-selection";

export function StudioShrinkSelectionDetails({ selection, busy }: {
  readonly selection: PixelSelection | null;
  readonly busy: boolean;
}) {
  const [shrinkTargetMode, setShrinkTargetMode] = useState<ShrinkTargetBackgroundMode>("transparent-or-surrounding");
  const [shrinkGapRadius, setShrinkGapRadius] = useState(2);
  const shrinkSummary = useMemo(() => evaluateShrinkAndReferenceSelectionSummary({
    normalizedOuterPoints: selection?.subpaths[0]?.points, targetMode: shrinkTargetMode, closeGapRadius: shrinkGapRadius,
  }), [selection?.subpaths, shrinkGapRadius, shrinkTargetMode]);

  return (
    <details className="rounded-lg border border-line/70 bg-card/45 px-2.5 py-1.5 text-xs [word-break:keep-all]">
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between font-semibold text-fg-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent">
        <span>축소 선택 · 참조 선화 자동 선택 기준</span>
        <span className="tabular-nums text-xs text-fg-3">밀착 {shrinkSummary.shrunkSelectedPx}px · 구멍 {shrinkSummary.preservedHoles}개</span>
      </summary>
      <div className="space-y-2 border-t border-line/50 pt-2">
        <label className="flex min-h-11 items-center justify-between gap-2 text-fg-2">
          <span>배경 판정 기준</span>
          <select aria-label="축소 선택 배경 판정 기준" disabled={busy} value={shrinkTargetMode} onChange={(e) => setShrinkTargetMode(e.target.value as ShrinkTargetBackgroundMode)} className="min-h-11 rounded-lg border border-line bg-card px-2 text-xs text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-45">
            <option value="transparent-or-surrounding">투명 영역 및 시작 테두리 색</option>
            <option value="transparent">투명 영역만 제외</option>
            <option value="surrounding-color">시작 테두리 유사 색 제외</option>
          </select>
        </label>
        <label className="flex min-h-11 items-center justify-between gap-2 text-fg-2">
          <span>참조 선화 틈 닫기</span>
          <select aria-label="참조 선화 틈 닫기" disabled={busy} value={shrinkGapRadius} onChange={(e) => setShrinkGapRadius(Number(e.target.value))} className="min-h-11 rounded-lg border border-line bg-card px-2 text-xs text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-45">
            <option value={0}>사용 안 함 (0px)</option>
            <option value={2}>표준 봉합 (2px)</option>
            <option value={4}>넓은 틈 봉합 (4px)</option>
          </select>
        </label>
        <p className="text-xs leading-relaxed text-fg-3">참조 자동 선택 판정 면적 {shrinkSummary.referenceSelectedPx}px · 닫힌 선화 안쪽 구멍도 함께 보존돼요.</p>
      </div>
    </details>
  );
}
