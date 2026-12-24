/**
 * Studio Magic Wand Panel
 * 마술봉(자동 선택) 도구 컨트롤 — 켜면 메인 캔버스에서 이미지를 클릭할 때마다 studio-magic-wand
 * 의 색상 연결 스캔 결과가 기존 픽셀 선택(StudioSelectionToolsPanel 이 소유하는 pixelSel)에
 * 더해진다. 이 패널 자신은 클릭도 스캔도 하지 않는 순수 컨트롤(무장 토글 + 허용 오차 슬라이더)
 * 이다 — 실제 클릭 처리·비동기 스캔·선택 병합은 StudioPage 의 onStageDown/runMagicWandSelect 가
 * 담당한다(크롭·픽셀 선택 도구와 동일하게 "패널은 상태만 보여주고 캔버스 제스처는 상위가 처리").
 *
 * 결합 모드(합치기/빼기)·페더·반전·되돌리기·선택 해제·밝기/색조/삭제 적용은 모두 이미
 * StudioSelectionToolsPanel 이 제공한다(같은 pixelSel/pixelCombine 상태를 공유) — 마술봉이 만든
 * 선택도 결국 같은 PixelSelection 이므로 여기서 중복 컨트롤을 두지 않는다(의도적 설계).
 */
import { Loader2, Minimize2, Wand2 } from "lucide-react";
import { useState } from "react";

import { MAGIC_WAND_TOLERANCE_RANGE } from "../studio-magic-wand";
import { StudioSliderRow, StudioToggleChip } from "../studio-panel-ui";

import type { ReactElement } from "react";
import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";

export type StudioMagicWandPanelProps = {
  /** 마술봉이 무장(켜짐) 상태인지 — 켜지면 이미지 위 클릭이 자동 선택으로 처리된다. */
  active: boolean;
  /** 색 허용 오차(MAGIC_WAND_TOLERANCE_RANGE 범위, studio-flood-fill 의 tolerance 와 동일 단위). */
  tolerance: number;
  /** 스캔(비동기) 진행 중 — 진행 표시만 하고 컨트롤을 잠그지는 않는다(다른 픽셀 도구와 동일 관례). */
  busy?: boolean;
  onToggleActive: () => void;
  onToleranceChange: (value: number) => void;
  /** CSP 축소 선택(`Shrink selection`, var 151) 무장 상태(선택 연결). */
  shrinkSelectionActive?: boolean;
  onToggleShrinkSelection?: () => void;
  /** CSP 참조 레이어 선 틈 닫기 반경(px, 0..16, vars 22/23/459). */
  closeGapRadius?: number;
  onCloseGapRadiusChange?: (radiusPx: number) => void;
  /** 참조 레이어 전용 자동 선택 토글. */
  referenceLayerOnly?: boolean;
  onToggleReferenceLayerOnly?: () => void;
};

export function StudioMagicWandPanel({
  active,
  tolerance,
  busy = false,
  onToggleActive,
  onToleranceChange,
  shrinkSelectionActive,
  onToggleShrinkSelection,
  closeGapRadius,
  onCloseGapRadiusChange,
  referenceLayerOnly,
  onToggleReferenceLayerOnly,
}: StudioMagicWandPanelProps): ReactElement {
  const bt = useBilingual("studio.magicWand");
  const say = (ko: string, en: string, values: Readonly<Record<string, string | number>>) => formatI18nTemplate(bt(ko, en), values);
  const [fallbackShrinkActive, setFallbackShrinkActive] = useState(false);
  const [fallbackCloseGapRadius, setFallbackCloseGapRadius] = useState(2);
  const [fallbackReferenceOnly, setFallbackReferenceOnly] = useState(false);

  const effectiveShrinkActive = shrinkSelectionActive ?? fallbackShrinkActive;
  const effectiveCloseGapRadius = closeGapRadius ?? fallbackCloseGapRadius;
  const effectiveReferenceOnly = referenceLayerOnly ?? fallbackReferenceOnly;

  const handleToggleShrink = (): void => {
    if (shrinkSelectionActive === undefined) {
      setFallbackShrinkActive((prev) => !prev);
    }
    onToggleShrinkSelection?.();
  };

  const handleCloseGapChange = (next: number): void => {
    if (closeGapRadius === undefined) {
      setFallbackCloseGapRadius(next);
    }
    onCloseGapRadiusChange?.(next);
  };

  const handleToggleReferenceOnly = (): void => {
    if (referenceLayerOnly === undefined) {
      setFallbackReferenceOnly((prev) => !prev);
    }
    onToggleReferenceLayerOnly?.();
  };

  return (
    <div className="mt-2.5 space-y-2 rounded-xl border border-line bg-card/45 p-2.5 [word-break:keep-all]">
      <div className="flex items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-xs font-semibold text-fg-3 tracking-wider">
          <Wand2 size={12} aria-hidden />
          {bt("마술봉 자동 선택", "Magic wand")}
        </p>
        {busy && <Loader2 size={13} className="animate-spin text-accent" aria-hidden />}
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <StudioToggleChip
          active={active}
          onClick={onToggleActive}
          title={bt("켠 뒤 이미지를 클릭하면 비슷한 색으로 이어진 영역이 자동으로 선택돼요.", "Turn it on, then click the image to select a connected area of a similar color.")}
        >
          <span className="inline-flex items-center gap-1">
            <Wand2 className="size-3" aria-hidden />
            {bt("마술봉으로 선택", "Select with the wand")}
          </span>
        </StudioToggleChip>

        <StudioToggleChip
          active={effectiveShrinkActive}
          onClick={handleToggleShrink}
          title={bt("피사체 바깥을 느슨하게 둘러싸면 배경을 따라 안쪽으로 줄어들며 외곽선에 딱 맞게 선택해요.", "Draw loosely around a subject, and the selection shrinks in to fit its outline.")}
        >
          <span className="inline-flex items-center gap-1">
            <Minimize2 className="size-3" aria-hidden />
            {bt("축소 선택", "Shrink to fit")}
          </span>
        </StudioToggleChip>
      </div>

      <StudioSliderRow
        label={bt("허용 오차", "Tolerance")}
        min={MAGIC_WAND_TOLERANCE_RANGE.min}
        max={MAGIC_WAND_TOLERANCE_RANGE.max}
        step={MAGIC_WAND_TOLERANCE_RANGE.step}
        value={tolerance}
        onChange={onToleranceChange}
        readout={String(tolerance)}
      />

      <details className="rounded-lg border border-line/70 bg-card/60 px-2.5 py-1.5">
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between text-xs font-semibold text-fg-2 transition-[background-color,border-color,color,transform] duration-150 motion-reduce:transition-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent">
          <span>{bt("참조 레이어 · 선 틈 닫기", "Reference layer · close gaps")}</span>
          <span className="tabular-nums text-xs text-fg-3">{effectiveCloseGapRadius}px</span>
        </summary>
        <div className="space-y-2 pt-1.5 pb-1">
          <StudioToggleChip
            active={effectiveReferenceOnly}
            onClick={handleToggleReferenceOnly}
            title={bt("참조로 지정한 선화 레이어의 닫힌 경계만 기준으로 선택 영역을 계산해요.", "Finds the area using only the closed lines of your reference line art.")}
          >
            {bt("참조 선화 레이어 기준", "Use the reference line art")}
          </StudioToggleChip>
          <StudioSliderRow
            label={bt("선 틈 닫기", "Close gaps")}
            min={0}
            max={16}
            step={1}
            value={effectiveCloseGapRadius}
            onChange={handleCloseGapChange}
            readout={`${effectiveCloseGapRadius}px`}
          />
          <div className="flex items-center gap-2.5 rounded-lg border border-line/70 bg-panel/70 px-2.5 py-1.5">
            <svg viewBox="0 0 64 64" width={36} height={36} aria-hidden="true" className="shrink-0 rounded border border-line/60 bg-card">
              <circle
                cx={32}
                cy={32}
                r={effectiveCloseGapRadius > 0 ? 20 : 25}
                fill="var(--color-accent, #0ea5e9)"
                fillOpacity={effectiveCloseGapRadius > 0 ? 0.24 : 0.14}
              />
              <path d="M 45.5 14.5 A 22 22 0 1 0 51.2 21.5" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round" />
              {effectiveCloseGapRadius > 0 ? (
                <line
                  x1={45.5}
                  y1={14.5}
                  x2={51.2}
                  y2={21.5}
                  className="stroke-cool"
                  strokeWidth={Math.min(4.5, 1.5 + effectiveCloseGapRadius * 0.2)}
                  strokeLinecap="round"
                />
              ) : null}
            </svg>
            <p className="text-xs text-fg-3 [word-break:keep-all]">
              {effectiveCloseGapRadius > 0
                ? say("끊긴 선 사이 {gap}px 틈까지 막아 선택이 밖으로 새지 않아요.", "Closes gaps up to {gap}px, so the selection doesn't leak out.", { gap: effectiveCloseGapRadius })
                : bt("틈 메우기 끔 — 열려 있는 선 바깥까지 함께 선택될 수 있어요.", "Gap closing is off, so the selection can spill past open lines.")}
            </p>
          </div>
        </div>
      </details>

      <p className="text-xs leading-relaxed text-fg-3" role="status">
        {busy
          ? bt("선택 영역을 계산하는 중...", "Finding the area...")
          : effectiveShrinkActive
            ? bt("피사체 둘레를 느슨하게 감싸 그리면 선화 윤곽에서 멈추며 딱 맞게 선택돼요.", "Draw loosely around the subject. The selection stops at the line art.")
            : active
              ? bt("이미지 위 지점을 클릭하면 그 지점과 이어진 비슷한 색 영역이 선택돼요. 허용 오차가 클수록 더 넓게 선택돼요. 합치기와 빼기는 위 픽셀 선택 패널의 설정을 그대로 따라요.", "Click the image to select a connected area of a similar color. A higher tolerance selects more. Add and Subtract follow the pixel selection panel above.")
              : bt("켠 뒤 이미지 위를 클릭하면 클릭한 지점과 이어진 비슷한 색 영역이 자동으로 선택돼요.", "Turn it on, then click the image to select a connected area of a similar color.")}
      </p>
    </div>
  );
}
