/**
 * 프로 웹툰 연출 킷 탭 본문 패널 (`StudioDirectingKitSection` 하위 패널 모음).
 */

import { CheckCircle2, Contrast, Copy, Layers, SmilePlus } from "lucide-react";
import type { ReactElement } from "react";

import type { ActionFxPresetId } from "../action-fx-procedural-lab/action-fx-vector-engine";
import {
  CINEMATIC_MONTAGE_PRESETS,
  MAX_MOBILE_GUTTER_PX,
  MIN_MOBILE_GUTTER_PX,
  type CinematicMontagePlan,
  type CinematicMontagePresetId,
} from "./cinematic-montage-presets";
import {
  HALFTONE_SCREENTONE_PRESETS,
  PANEL_BREAKOUT_PRESETS,
  buildHalftoneScreentoneSvgSpec,
  computePanelBreakoutRule,
  type HalftoneScreentonePresetId,
  type HalftoneScreentoneSvgSpec,
  type PanelBreakoutMode,
  type PanelBreakoutPlan,
} from "./comic-directing-fx";
import {
  getComicEmotionSymbol,
  renderComicSymbolSvg,
  resolveComicSymbolAnchor,
  type ComicEmotionSymbolId,
  type ComicEmotionSymbolSpec,
  type ComicSymbolCategory,
} from "./comic-emotion-symbols";

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-1 focus-visible:ring-offset-canvas";
export const DIRECTING_CHIP_BTN = `inline-flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-line bg-card px-3 py-2 text-xs font-semibold text-fg transition-colors motion-reduce:transition-none hover:border-line-strong hover:bg-raised ${FOCUS_RING} [word-break:keep-all]`;
export const DIRECTING_CHIP_ACTIVE = `inline-flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-accent bg-accent-soft px-3 py-2 text-xs font-semibold text-accent transition-colors motion-reduce:transition-none ${FOCUS_RING} [word-break:keep-all]`;
const PRIMARY_BTN = `inline-flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-accent px-3.5 py-2 text-xs font-semibold text-on-accent transition-colors motion-reduce:transition-none hover:bg-accent-2 ${FOCUS_RING} [word-break:keep-all]`;

const SYMBOL_FILTERS: readonly { readonly id: ComicSymbolCategory | "all"; readonly labelKo: string }[] = [
  { id: "all", labelKo: "전체 12종" },
  { id: "tension", labelKo: "긴장" },
  { id: "emotion", labelKo: "감정" },
  { id: "romance", labelKo: "로맨스" },
  { id: "comedy", labelKo: "유머" },
];

export function DirectingMontageTabPanel({
  montagePresetId,
  onSelectPresetId,
  gutterScale,
  onChangeGutterScale,
  reverseZFlow,
  onToggleReverseZ,
  montagePlan,
  montageSvgString,
  hasAnimaticApply,
  onApplyMontage,
  onSelectFxPreset,
  onCopyText,
  onStatus,
}: {
  readonly montagePresetId: CinematicMontagePresetId;
  readonly onSelectPresetId: (id: CinematicMontagePresetId) => void;
  readonly gutterScale: number;
  readonly onChangeGutterScale: (scale: number) => void;
  readonly reverseZFlow: boolean;
  readonly onToggleReverseZ: () => void;
  readonly montagePlan: CinematicMontagePlan;
  readonly montageSvgString: string;
  readonly hasAnimaticApply: boolean;
  readonly onApplyMontage: () => void;
  readonly onSelectFxPreset?: (presetId: ActionFxPresetId) => void;
  readonly onCopyText: (text: string, msg: string) => void;
  readonly onStatus: (msg: string) => void;
}): ReactElement {
  return (
    <div
      data-testid="directing-kit-panel-montage"
      className="grid gap-4 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)]"
    >
      <div className="space-y-3">
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {CINEMATIC_MONTAGE_PRESETS.map((preset) => {
            const selected = preset.id === montagePresetId;
            return (
              <button
                key={preset.id}
                type="button"
                data-testid={`montage-preset-${preset.id}`}
                aria-pressed={selected}
                onClick={() => onSelectPresetId(preset.id)}
                className={`flex min-h-11 flex-col items-start rounded-xl border p-3 text-left transition-colors motion-reduce:transition-none ${FOCUS_RING} [word-break:keep-all] ${
                  selected ? "border-accent bg-accent-soft" : "border-line bg-card hover:bg-raised"
                }`}
              >
                <span className="text-xs font-bold text-fg">{preset.titleKo}</span>
                <span className="mt-0.5 text-xs text-fg-2">{preset.rhythmSummaryKo}</span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-line bg-card p-3">
          <label className="flex min-w-44 flex-1 flex-col gap-1 text-xs font-semibold text-fg">
            <span className="flex items-center justify-between gap-2">
              <span>390px 세로 호흡 여백 배율</span>
              <span className="tabular-nums text-fg-2">
                평균 {montagePlan.averageGutterPx}px ({MIN_MOBILE_GUTTER_PX}~{MAX_MOBILE_GUTTER_PX}px)
              </span>
            </span>
            <input
              type="range"
              aria-label="390px 세로 호흡 여백 배율"
              data-testid="montage-gutter-scale-slider"
              min={0.5}
              max={1.8}
              step={0.1}
              value={gutterScale}
              onChange={(event) => onChangeGutterScale(Number(event.currentTarget.value))}
              className="h-2 w-full accent-accent"
            />
          </label>

          <button
            type="button"
            data-testid="montage-reverse-z-btn"
            aria-pressed={reverseZFlow}
            onClick={onToggleReverseZ}
            className={reverseZFlow ? DIRECTING_CHIP_ACTIVE : DIRECTING_CHIP_BTN}
          >
            Z시선 반전
          </button>
        </div>

        <ol className="space-y-2">
          {montagePlan.cuts.map((cut) => (
            <li
              key={cut.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-card px-3 py-2 text-xs"
            >
              <div className="min-w-0 space-y-0.5 [word-break:keep-all]">
                <p className="font-semibold text-fg">
                  {cut.cutOrder}컷 · {cut.titleKo}
                </p>
                <p className="text-fg-2 tabular-nums">
                  {cut.cameraNoteKo} · 세로 여백 {cut.gutterAfterPx}px
                </p>
              </div>
              {onSelectFxPreset ? (
                <button
                  type="button"
                  data-testid={`montage-apply-fx-${cut.cutOrder}`}
                  onClick={() => {
                    onSelectFxPreset(cut.recommendedFxPreset);
                    onStatus(`${cut.cutOrder}컷 추천 효과선으로 전환했어요.`);
                  }}
                  className={DIRECTING_CHIP_BTN}
                >
                  효과선 연결
                </button>
              ) : null}
            </li>
          ))}
        </ol>

        <div className="flex flex-wrap gap-2">
          {hasAnimaticApply ? (
            <button
              type="button"
              data-testid="montage-apply-animatic-btn"
              onClick={onApplyMontage}
              className={PRIMARY_BTN}
            >
              애니매틱 타임라인에 {montagePlan.cuts.length}컷 추가
            </button>
          ) : null}
          <button
            type="button"
            data-testid="montage-copy-svg-btn"
            onClick={() => onCopyText(montageSvgString, "390px 3컷 몽타주 가이드 SVG를 복사했어요.")}
            className={DIRECTING_CHIP_BTN}
          >
            <Copy className="h-3.5 w-3.5" aria-hidden="true" />
            3컷 가이드 SVG 복사
          </button>
        </div>
      </div>

      <div className="flex flex-col items-center justify-between gap-2 rounded-xl border border-line bg-card p-3">
        <div className="flex w-full items-center justify-between text-xs text-fg-2 tabular-nums">
          <span>모바일 {montagePlan.mobileViewportWidth}px 스크롤 미리보기</span>
          <span>
            {montagePlan.screenCount}화면 · 약 {montagePlan.estimatedScrollSeconds}초
          </span>
        </div>
        <svg
          data-testid="montage-z-sightline-svg"
          viewBox={montagePlan.viewBox}
          role="img"
          aria-label={`${montagePlan.preset.titleKo} Z자 시선 유도선 프리뷰`}
          className="max-h-72 w-full rounded-lg border border-line bg-canvas"
        >
          {montagePlan.cuts.map((cut) => (
            <g key={cut.id}>
              <rect
                x={cut.x}
                y={cut.y}
                width={cut.width}
                height={cut.height}
                rx={8}
                fill="var(--color-panel)"
                stroke="var(--color-line-strong)"
                strokeWidth={3}
              />
              <text x={cut.x + 14} y={cut.y + 28} fontSize={16} fontWeight={700} fill="var(--color-fg)">
                {cut.cutOrder}컷 ({cut.focalLengthMm}mm)
              </text>
              <text x={cut.x + 14} y={cut.y + cut.height - 14} fontSize={13} fill="var(--color-fg-2)">
                여백 +{cut.gutterAfterPx}px
              </text>
            </g>
          ))}
          <path
            d={montagePlan.sightlineCubicPathD}
            fill="none"
            stroke="var(--color-accent)"
            strokeWidth={4}
            strokeDasharray="10 6"
            strokeLinecap="round"
          />
          {montagePlan.sightlinePoints.map((pt, idx) => (
            <g key={`${pt.x}-${pt.y}-${idx}`}>
              <circle cx={pt.x} cy={pt.y} r={12} fill="var(--color-accent)" stroke="var(--color-canvas)" strokeWidth={3} />
              <text x={pt.x} y={pt.y + 4} textAnchor="middle" fontSize={12} fontWeight={700} fill="var(--color-canvas)">
                {idx + 1}
              </text>
            </g>
          ))}
        </svg>
      </div>
    </div>
  );
}

export function DirectingBreakoutTabPanel({
  effectiveBreakoutMode,
  breakoutProtrusionPx,
  breakoutPlan,
  onToggleBreakout,
  onChangeProtrusion,
  onCopyText,
}: {
  readonly effectiveBreakoutMode: PanelBreakoutMode | null;
  readonly breakoutProtrusionPx: number;
  readonly breakoutPlan: PanelBreakoutPlan | null;
  readonly onToggleBreakout: (mode: PanelBreakoutMode | null) => void;
  readonly onChangeProtrusion: (nextPx: number) => void;
  readonly onCopyText: (text: string, msg: string) => void;
}): ReactElement {
  return (
    <div data-testid="directing-kit-panel-breakout" className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          data-testid="breakout-mode-off"
          aria-pressed={effectiveBreakoutMode === null}
          onClick={() => onToggleBreakout(null)}
          className={effectiveBreakoutMode === null ? DIRECTING_CHIP_ACTIVE : DIRECTING_CHIP_BTN}
        >
          돌출 끄기
        </button>
        {PANEL_BREAKOUT_PRESETS.map((item) => (
          <button
            key={item.id}
            type="button"
            data-testid={`breakout-mode-${item.id}`}
            aria-pressed={effectiveBreakoutMode === item.id}
            onClick={() => onToggleBreakout(item.id)}
            className={effectiveBreakoutMode === item.id ? DIRECTING_CHIP_ACTIVE : DIRECTING_CHIP_BTN}
          >
            <Layers className="h-3.5 w-3.5" aria-hidden="true" />
            {item.labelKo}
          </button>
        ))}
      </div>

      <label className="flex flex-col gap-1 rounded-xl border border-line bg-card p-3 text-xs font-semibold text-fg">
        <span className="flex items-center justify-between">
          <span>컷 밖 돌출 깊이(px)</span>
          <span className="tabular-nums text-fg-2">{breakoutProtrusionPx}px</span>
        </span>
        <input
          type="range"
          aria-label="컷 밖 돌출 깊이"
          min={16}
          max={160}
          step={4}
          value={breakoutProtrusionPx}
          onChange={(event) => onChangeProtrusion(Number(event.currentTarget.value))}
          className="h-2 w-full accent-accent"
        />
      </label>

      {breakoutPlan ? (
        <div className="space-y-2 rounded-xl border border-line bg-card p-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 tabular-nums">
            <span className="font-semibold text-fg">
              합집합 클립 영역(breakoutBounds): {breakoutPlan.breakoutBounds.width}×{breakoutPlan.breakoutBounds.height}px
            </span>
            <span className="text-fg-2">
              상 {breakoutPlan.protrusionEdges.top} · 우 {breakoutPlan.protrusionEdges.right} · 하 {breakoutPlan.protrusionEdges.bottom} · 좌 {breakoutPlan.protrusionEdges.left}
            </span>
          </div>
          <ul className="grid gap-1.5 sm:grid-cols-2">
            {breakoutPlan.layerRules.map((rule) => (
              <li
                key={rule.role}
                className="flex items-center justify-between rounded-lg border border-line bg-panel px-2.5 py-1.5 text-fg-2"
              >
                <span className="font-medium text-fg">
                  Z{rule.zOrder}. {rule.labelKo}
                </span>
                <span className="text-xs">
                  {rule.clipMode === "frame-rect"
                    ? "컷 내부 고정"
                    : rule.clipMode === "breakout-bounds"
                      ? "돌출 허용"
                      : "전체 해방"}
                </span>
              </li>
            ))}
          </ul>
          <button
            type="button"
            data-testid="breakout-copy-clip-btn"
            onClick={() => onCopyText(breakoutPlan.svgClipDefinition, "컷 돌출 SVG clipPath 규칙을 복사했어요.")}
            className={DIRECTING_CHIP_BTN}
          >
            <Copy className="h-3.5 w-3.5" aria-hidden="true" />
            SVG clipPath 정의 복사
          </button>
        </div>
      ) : (
        <p className="rounded-xl border border-line bg-card p-3 text-xs text-fg-2 [word-break:keep-all]">
          위 5종 돌출 모드 중 하나를 고르면 배경·효과선은 네모 컷 안에 두고 전경 인물·말풍선만 컷 밖으로 꺼내는 클리핑 규칙을 생성해요.
        </p>
      )}
    </div>
  );
}

export function DirectingSymbolsTabPanel({
  symbolFilter,
  onChangeFilter,
  visibleSymbols,
  effectiveSymbolId,
  onToggleSymbol,
  onCopyText,
}: {
  readonly symbolFilter: ComicSymbolCategory | "all";
  readonly onChangeFilter: (cat: ComicSymbolCategory | "all") => void;
  readonly visibleSymbols: readonly ComicEmotionSymbolSpec[];
  readonly effectiveSymbolId: ComicEmotionSymbolId | null;
  readonly onToggleSymbol: (id: ComicEmotionSymbolId | null) => void;
  readonly onCopyText: (text: string, msg: string) => void;
}): ReactElement {
  const selectedSymbolSpec = effectiveSymbolId ? getComicEmotionSymbol(effectiveSymbolId) : null;
  const selectedSymbolAnchor = effectiveSymbolId
    ? resolveComicSymbolAnchor(effectiveSymbolId, { cx: 400, cy: 450, radius: 138 })
    : null;

  return (
    <div data-testid="directing-kit-panel-symbols" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5">
          {SYMBOL_FILTERS.map((filter) => (
            <button
              key={filter.id}
              type="button"
              aria-pressed={symbolFilter === filter.id}
              onClick={() => onChangeFilter(filter.id)}
              className={symbolFilter === filter.id ? DIRECTING_CHIP_ACTIVE : DIRECTING_CHIP_BTN}
            >
              {filter.labelKo}
            </button>
          ))}
        </div>
        {effectiveSymbolId ? (
          <button
            type="button"
            data-testid="comic-symbol-clear-btn"
            onClick={() => onToggleSymbol(null)}
            className={DIRECTING_CHIP_BTN}
          >
            기호 끄기
          </button>
        ) : null}
      </div>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4">
        {visibleSymbols.map((sym) => {
          const selected = effectiveSymbolId === sym.id;
          return (
            <button
              key={sym.id}
              type="button"
              data-testid={`comic-symbol-${sym.id}`}
              aria-pressed={selected}
              onClick={() => onToggleSymbol(selected ? null : sym.id)}
              className={`flex min-h-11 items-center gap-2 rounded-xl border p-2.5 text-left transition-colors motion-reduce:transition-none ${FOCUS_RING} [word-break:keep-all] ${
                selected ? "border-accent bg-accent-soft" : "border-line bg-card hover:bg-raised"
              }`}
            >
              <svg viewBox={sym.viewBox} className="h-8 w-8 shrink-0" aria-hidden="true">
                {sym.elements.map((el, idx) =>
                  el.kind === "path" ? (
                    <path key={idx} d={el.d} fill={el.fill} stroke={el.stroke} strokeWidth={el.strokeWidth ?? 2} strokeLinecap="round" strokeLinejoin="round" />
                  ) : el.kind === "circle" ? (
                    <circle key={idx} cx={el.cx} cy={el.cy} r={el.r} fill={el.fill} stroke={el.stroke} strokeWidth={el.strokeWidth ?? 2} />
                  ) : (
                    <line key={idx} x1={el.x1} y1={el.y1} x2={el.x2} y2={el.y2} stroke={el.stroke} strokeWidth={el.strokeWidth} strokeLinecap="round" />
                  ),
                )}
              </svg>
              <span className="min-w-0">
                <span className="block text-xs font-semibold text-fg">{sym.labelKo}</span>
                <span className="block text-xs text-fg-2">{sym.usageKo}</span>
              </span>
            </button>
          );
        })}
      </div>

      {selectedSymbolSpec && selectedSymbolAnchor ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-card px-3 py-2 text-xs">
          <span className="inline-flex items-center gap-1.5 text-fg tabular-nums">
            <SmilePlus className="h-4 w-4 text-accent" aria-hidden="true" />
            <strong>{selectedSymbolSpec.labelKo}</strong> · 추천 위치 ({selectedSymbolAnchor.x}, {selectedSymbolAnchor.y})
          </span>
          <button
            type="button"
            data-testid="comic-symbol-copy-svg-btn"
            onClick={() =>
              onCopyText(renderComicSymbolSvg(selectedSymbolSpec.id, 96), `${selectedSymbolSpec.labelKo} SVG 코드를 복사했어요.`)
            }
            className={DIRECTING_CHIP_BTN}
          >
            <Copy className="h-3.5 w-3.5" aria-hidden="true" />
            기호 SVG 복사
          </button>
        </div>
      ) : null}
    </div>
  );
}

export function DirectingHalftoneTabPanel({
  effectiveHalftoneId,
  halftoneLpi,
  halftoneDensity,
  halftoneSpec,
  onSelectHalftone,
  onChangeLpi,
  onChangeDensity,
}: {
  readonly effectiveHalftoneId: HalftoneScreentonePresetId;
  readonly halftoneLpi: number;
  readonly halftoneDensity: number;
  readonly halftoneSpec: HalftoneScreentoneSvgSpec;
  readonly onSelectHalftone: (id: HalftoneScreentonePresetId) => void;
  readonly onChangeLpi: (lpi: number) => void;
  readonly onChangeDensity: (density: number) => void;
}): ReactElement {
  return (
    <div data-testid="directing-kit-panel-halftone" className="space-y-3">
      <div className="flex flex-wrap gap-2">
        {HALFTONE_SCREENTONE_PRESETS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            data-testid={`halftone-preset-${preset.id}`}
            aria-pressed={effectiveHalftoneId === preset.id}
            onClick={() => onSelectHalftone(preset.id)}
            className={effectiveHalftoneId === preset.id ? DIRECTING_CHIP_ACTIVE : DIRECTING_CHIP_BTN}
          >
            <Contrast className="h-3.5 w-3.5" aria-hidden="true" />
            {preset.labelKo}
          </button>
        ))}
      </div>

      {halftoneSpec.preset.enabled ? (
        <div className="grid gap-3 rounded-xl border border-line bg-card p-3 sm:grid-cols-2">
          <label className="flex flex-col gap-1 text-xs font-semibold text-fg">
            <span className="flex justify-between">
              <span>망점 선 수 (LPI)</span>
              <span className="tabular-nums text-fg-2">{halftoneSpec.preset.lpi} LPI</span>
            </span>
            <input
              type="range"
              aria-label="망점 선 수"
              min={25}
              max={85}
              step={5}
              value={halftoneLpi}
              onChange={(event) => onChangeLpi(Number(event.currentTarget.value))}
              className="h-2 w-full accent-accent"
            />
          </label>

          <label className="flex flex-col gap-1 text-xs font-semibold text-fg">
            <span className="flex justify-between">
              <span>망점 농도 (%)</span>
              <span className="tabular-nums text-fg-2">{halftoneSpec.preset.densityPercent}%</span>
            </span>
            <input
              type="range"
              aria-label="망점 농도"
              min={10}
              max={85}
              step={5}
              value={halftoneDensity}
              onChange={(event) => onChangeDensity(Number(event.currentTarget.value))}
              className="h-2 w-full accent-accent"
            />
          </label>

          <p className="sm:col-span-2 flex flex-wrap items-center justify-between gap-2 text-xs text-fg-2 tabular-nums">
            <span>
              300DPI 피치 {halftoneSpec.dotPitchPxAt300Dpi.toFixed(1)}px · 반지름 {halftoneSpec.dotRadiusPxAt300Dpi.toFixed(1)}px · 각도 {halftoneSpec.preset.angleDeg}°
            </span>
            <span className="inline-flex items-center gap-1 font-medium text-fg">
              <CheckCircle2 className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
              프리뷰 캔버스에 즉시 흑백 망점 적용됨
            </span>
          </p>
        </div>
      ) : (
        <p className="rounded-xl border border-line bg-card p-3 text-xs text-fg-2 [word-break:keep-all]">
          현재 웹툰 풀컬러 원화 상태예요. 위 망점 프리셋 중 하나를 누르면 미리보기를 즉시 흑백 출판 톤으로 전환해 인쇄 대비를 확인해요.
        </p>
      )}
    </div>
  );
}

export type DirectingKitUnusedReexport = typeof computePanelBreakoutRule | typeof buildHalftoneScreentoneSvgSpec;
