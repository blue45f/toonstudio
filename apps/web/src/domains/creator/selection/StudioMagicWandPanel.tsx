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
 * 틈 닫기와 참조 선화는 magic-wand-options 에 적고, 스캔이 그 값을 읽는다.
 */
import { Loader2, Wand } from "lucide-react";

import { ActionIcon } from "@/shared/components/icons/ActionIcon";

import { MAGIC_WAND_TOLERANCE_RANGE } from "../studio-magic-wand";
import { StudioSliderRow, StudioToggleChip } from "../studio-panel-ui";
import { changeMagicWandOptions, MAGIC_WAND_CLOSE_GAP_RANGE, useMagicWandOptions } from "./magic-wand-options";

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
  /** 참조할 선화(참조로 지정한 그림이나 펜 선)가 이 페이지에 있는지. */
  hasReference?: boolean;
};

export function StudioMagicWandPanel({
  active,
  tolerance,
  busy = false,
  onToggleActive,
  onToleranceChange,
  hasReference = true,
}: StudioMagicWandPanelProps): ReactElement {
  const bt = useBilingual("studio.magicWand");
  const say = (ko: string, en: string, values: Readonly<Record<string, string | number>>) => formatI18nTemplate(bt(ko, en), values);
  const { closeGapPx, referenceOnly } = useMagicWandOptions();

  return (
    <div className="mt-2.5 space-y-2 rounded-xl border border-line bg-card/45 p-2.5 [word-break:keep-all]">
      <div className="flex items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-xs font-semibold text-fg-3 tracking-wider">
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
            <ActionIcon icon={Wand} size={20} />
            {bt("마술봉으로 선택", "Select with the wand")}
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
          <span className="tabular-nums text-xs text-fg-3">{closeGapPx}px</span>
        </summary>
        <div className="space-y-2 pt-1.5 pb-1">
          <StudioToggleChip
            active={referenceOnly}
            onClick={() => changeMagicWandOptions({ referenceOnly: !referenceOnly })}
            title={bt("참조로 지정한 선화 레이어의 닫힌 경계만 기준으로 선택 영역을 계산해요.", "Finds the area using only the closed lines of your reference line art.")}
          >
            {bt("참조 선화 레이어 기준", "Use the reference line art")}
          </StudioToggleChip>
          {referenceOnly && !hasReference ? (
            <p role="status" className="text-xs leading-relaxed text-warning">
              {bt("참조할 선화가 없어요. 레이어 목록에서 선화 레이어를 «채우기 참조»로 지정해 주세요.", "There's no reference line art here. Mark your line art as a fill reference in the layer list.")}
            </p>
          ) : null}
          <StudioSliderRow
            label={bt("선 틈 닫기", "Close gaps")}
            min={MAGIC_WAND_CLOSE_GAP_RANGE.min}
            max={MAGIC_WAND_CLOSE_GAP_RANGE.max}
            step={MAGIC_WAND_CLOSE_GAP_RANGE.step}
            value={closeGapPx}
            onChange={(next) => changeMagicWandOptions({ closeGapPx: next })}
            readout={`${closeGapPx}px`}
          />
          <div className="flex items-center gap-2.5 rounded-lg border border-line/70 bg-panel/70 px-2.5 py-1.5">
            <svg viewBox="0 0 64 64" width={36} height={36} aria-hidden="true" className="shrink-0 rounded border border-line/60 bg-card">
              <circle
                cx={32}
                cy={32}
                r={closeGapPx > 0 ? 20 : 25}
                fill="var(--color-accent, #0ea5e9)"
                fillOpacity={closeGapPx > 0 ? 0.24 : 0.14}
              />
              <path d="M 45.5 14.5 A 22 22 0 1 0 51.2 21.5" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round" />
              {closeGapPx > 0 ? (
                <line
                  x1={45.5}
                  y1={14.5}
                  x2={51.2}
                  y2={21.5}
                  className="stroke-cool"
                  strokeWidth={Math.min(4.5, 1.5 + closeGapPx * 0.2)}
                  strokeLinecap="round"
                />
              ) : null}
            </svg>
            <p className="text-xs text-fg-3 [word-break:keep-all]">
              {closeGapPx > 0
                ? say("끊긴 선 사이 {gap}px 틈까지 막아 선택이 밖으로 새지 않아요.", "Closes gaps up to {gap}px, so the selection doesn't leak out.", { gap: closeGapPx })
                : bt("틈 메우기 끔 — 열려 있는 선 바깥까지 함께 선택될 수 있어요.", "Gap closing is off, so the selection can spill past open lines.")}
            </p>
          </div>
        </div>
      </details>

      <p className="text-xs leading-relaxed text-fg-3" role="status">
        {busy
          ? bt("선택 영역을 계산하는 중...", "Finding the area...")
          : active
            ? bt("이미지 위 지점을 클릭하면 그 지점과 이어진 비슷한 색 영역이 선택돼요. 허용 오차가 클수록 더 넓게 선택돼요. 합치기와 빼기는 위 픽셀 선택 패널의 설정을 그대로 따라요.", "Click the image to select a connected area of a similar color. A higher tolerance selects more. Add and Subtract follow the pixel selection panel above.")
            : bt("켠 뒤 이미지 위를 클릭하면 클릭한 지점과 이어진 비슷한 색 영역이 자동으로 선택돼요.", "Turn it on, then click the image to select a connected area of a similar color.")}
      </p>
    </div>
  );
}
