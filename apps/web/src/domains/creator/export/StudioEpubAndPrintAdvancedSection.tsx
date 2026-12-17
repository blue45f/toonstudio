/**
 * 고정 레이아웃 EPUB 3.0 내보내기, 1비트 모노크롬 망점 인쇄, 중철 밀림 보정 고급 설정 섹션.
 *
 * 역공학 근거(REA evidence_id):
 * - ev_ddb41ced2767b5780b22fb835ba93870d61c17a55583bf40f277aef4d9b6ef68
 * - ev_4571415adae1548e2078cdaf17fdc17fc7b43d1c9bdbbb5a58461c885bbdd64d
 */

import { BookOpen, Printer, Scissors } from "lucide-react";

import { computeSaddleStitchSheetCreepMm } from "./studio-imposition-creep";

import type { EpubRenditionSpread } from "./studio-epub-fixed-layout";
import type { StudioEpubAndPrintAdvancedState } from "./studio-export-print-spec";
import type { PrintHalftoneSpotShape } from "./studio-print-monochrome";
import type { ReactElement } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

export type { StudioEpubAndPrintAdvancedState };

export interface StudioEpubAndPrintAdvancedSectionProps {
  readonly value: StudioEpubAndPrintAdvancedState;
  readonly pageCount?: number;
  readonly busy?: boolean;
  readonly onChange: (patch: Partial<StudioEpubAndPrintAdvancedState>) => void;
  readonly onExportEpub?: () => void;
}

const INTERACTIVE_CHIP_CLASS =
  "inline-flex min-h-11 items-center justify-center rounded-lg border px-2.5 py-1.5 text-xs font-semibold [word-break:keep-all] transition-[background-color,border-color,color] duration-150 motion-reduce:transition-none disabled:cursor-not-allowed disabled:opacity-45";

const SUMMARY_CLASS =
  "flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-xs font-semibold text-fg [word-break:keep-all] transition-[background-color,border-color,color] duration-150 motion-reduce:transition-none hover:bg-raised/70";

export function StudioEpubAndPrintAdvancedSection({
  value,
  pageCount = 16,
  busy = false,
  onChange,
  onExportEpub,
}: StudioEpubAndPrintAdvancedSectionProps): ReactElement {
  const bt = useBilingual("studio.exportEpubPrint");
  const sheetCount = Math.max(1, Math.ceil(Math.max(1, pageCount) / 4));
  const innerSheetCreepMm = value.saddleCreepEnabled
    ? computeSaddleStitchSheetCreepMm({
        sheetIndex: sheetCount - 1,
        sheetCount,
        maxCreepMm: value.maxCreepMm,
      })
    : 0;

  return (
    <section
      aria-label={bt("단행본 EPUB 3.0 및 고급 인쇄 설정", "Book EPUB 3.0 and advanced print settings")}
      className="space-y-2.5 rounded-xl border border-line bg-card/50 p-2.5 [word-break:keep-all]"
    >
      {/* 1. 고정 레이아웃 EPUB 3.0 내보내기 */}
      <details className="rounded-lg border border-line/70 bg-panel/60 p-1.5">
        <summary className={SUMMARY_CLASS}>
          <span className="inline-flex items-center gap-2">
            <BookOpen className="size-4 shrink-0 text-accent" aria-hidden />
            <span>{bt("고정 레이아웃 EPUB 3.0 내보내기", "Fixed-layout EPUB 3.0 export")}</span>
          </span>
          <span className="rounded-full border border-line bg-card px-2 py-0.5 text-xs font-medium tabular-nums text-fg-3">
            {value.epubProgressionDirection === "rtl" ? bt("우철 (오른쪽 넘김)", "Right-to-left (turn right)") : bt("좌철 (왼쪽 넘김)", "Left-to-right (turn left)")}
          </span>
        </summary>

        <div className="space-y-2.5 px-2 pb-2 pt-1.5">
          <div className="space-y-1">
            <p className="text-xs font-semibold text-fg-3">{bt("제본·페이지 넘김 방향", "Binding and page-turn direction")}</p>
            <div className="grid grid-cols-2 gap-1.5" role="group" aria-label={bt("EPUB 페이지 넘김 방향", "EPUB page-turn direction")}>
              {(
                [
                  { id: "ltr", label: bt("좌철 (왼쪽 넘김)", "Left-to-right (turn left)") },
                  { id: "rtl", label: bt("우철 (오른쪽 넘김)", "Right-to-left (turn right)") },
                ] as const
              ).map((item) => {
                const active = value.epubProgressionDirection === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-pressed={active}
                    disabled={busy}
                    onClick={() => onChange({ epubProgressionDirection: item.id })}
                    className={cn(
                      INTERACTIVE_CHIP_CLASS,
                      active
                        ? "border-accent bg-accent/15 text-accent"
                        : "border-line bg-card text-fg-2 hover:border-accent/45 hover:text-fg",
                    )}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>
          </div>

          <label className="flex min-h-11 items-center justify-between gap-2 text-xs text-fg-2">
            <span>{bt("양면 펼침 표시", "Two-page spread")}</span>
            <select
              aria-label={bt("양면 펼침 표시", "Two-page spread")}
              disabled={busy}
              value={value.epubSpread}
              onChange={(e) =>
                onChange({ epubSpread: e.currentTarget.value as EpubRenditionSpread })
              }
              className="min-h-11 rounded-lg border border-line bg-card px-2.5 text-xs text-fg transition-[background-color,border-color,color] duration-150 motion-reduce:transition-none focus-visible:border-accent"
            >
              <option value="landscape">{bt("가로 회전 시 양면 펼침", "Spread in landscape")}</option>
              <option value="both">{bt("항상 양면 펼침", "Always spread")}</option>
              <option value="none">{bt("단면 전용", "Single page only")}</option>
              <option value="auto">{bt("뷰어 자동", "Reader decides")}</option>
            </select>
          </label>

          <label className="flex min-h-11 cursor-pointer items-center justify-between gap-2 rounded-lg border border-line/70 bg-card/60 px-2.5 py-1.5 text-xs text-fg-2">
            <span>{bt("Kindle KDP 코믹 호환 메타데이터 포함", "Include Kindle KDP comic metadata")}</span>
            <input
              type="checkbox"
              aria-label={bt("Kindle KDP 코믹 호환 메타데이터 포함", "Include Kindle KDP comic metadata")}
              disabled={busy}
              checked={value.kdpComicCompatible}
              onChange={(e) => onChange({ kdpComicCompatible: e.currentTarget.checked })}
              className="size-4 shrink-0 cursor-pointer accent-accent"
            />
          </label>

          {onExportEpub ? (
            <button
              type="button"
              disabled={busy}
              onClick={onExportEpub}
              className={cn(
                INTERACTIVE_CHIP_CLASS,
                "w-full border-accent/60 bg-accent-soft text-fg hover:border-accent",
              )}
            >
              {bt(`EPUB 3.0 전자책 패키지 생성 (전체 ${pageCount}쪽)`, `Build EPUB 3.0 package (all ${pageCount} pages)`)}
            </button>
          ) : null}
        </div>
      </details>

      {/* 2. 1비트 모노크롬 망점 인쇄 */}
      <details className="rounded-lg border border-line/70 bg-panel/60 p-1.5">
        <summary className={SUMMARY_CLASS}>
          <span className="inline-flex items-center gap-2">
            <Printer className="size-4 shrink-0 text-accent" aria-hidden />
            <span>{bt("1비트 모노크롬·회색조 망점 인쇄", "1-bit monochrome / grayscale halftone print")}</span>
          </span>
          <span className="rounded-full border border-line bg-card px-2 py-0.5 text-xs font-medium tabular-nums text-fg-3">
            {value.monochromeEnabled ? `${value.halftoneLpi}LPI · ${value.halftoneDpi}DPI` : bt("꺼짐", "Off")}
          </span>
        </summary>

        <div className="space-y-2.5 px-2 pb-2 pt-1.5">
          <label className="flex min-h-11 cursor-pointer items-center justify-between gap-2 rounded-lg border border-line/70 bg-card/60 px-2.5 py-1.5 text-xs text-fg-2">
            <span>{bt("흑백 출판 인쇄 래스터화 사용", "Rasterize for black-and-white print")}</span>
            <input
              type="checkbox"
              aria-label={bt("흑백 출판 인쇄 래스터화 사용", "Rasterize for black-and-white print")}
              disabled={busy}
              checked={value.monochromeEnabled}
              onChange={(e) => onChange({ monochromeEnabled: e.currentTarget.checked })}
              className="size-4 shrink-0 cursor-pointer accent-accent"
            />
          </label>

          {value.monochromeEnabled ? (
            <>
              <div className="grid grid-cols-2 gap-1.5" role="group" aria-label={bt("흑백 출력 방식", "Black-and-white output")}>
                {(
                  [
                    { id: "monochrome-1bit", label: bt("1비트 망점 (순흑 먹선)", "1-bit halftone (pure black ink)") },
                    { id: "grayscale", label: bt("회색조 농담 인쇄", "Grayscale tones") },
                  ] as const
                ).map((mode) => {
                  const active = value.monochromeMode === mode.id;
                  return (
                    <button
                      key={mode.id}
                      type="button"
                      aria-pressed={active}
                      disabled={busy}
                      onClick={() => onChange({ monochromeMode: mode.id })}
                      className={cn(
                        INTERACTIVE_CHIP_CLASS,
                        active
                          ? "border-accent bg-accent/15 text-accent"
                          : "border-line bg-card text-fg-2 hover:border-accent/45 hover:text-fg",
                      )}
                    >
                      {mode.label}
                    </button>
                  );
                })}
              </div>

              {value.monochromeMode === "monochrome-1bit" ? (
                <>
                  <label className="flex min-h-11 items-center justify-between gap-2 text-xs text-fg-2">
                    <span>{bt("망점 선수 (LPI)", "Screen ruling (LPI)")}</span>
                    <span className="flex min-h-11 items-center gap-2">
                      <input
                        type="range"
                        aria-label={bt("망점 선수 (LPI)", "Screen ruling (LPI)")}
                        min={30}
                        max={85}
                        step={5}
                        disabled={busy}
                        value={value.halftoneLpi}
                        onChange={(e) => onChange({ halftoneLpi: Number(e.currentTarget.value) })}
                        className="min-h-11 w-24 cursor-pointer accent-accent"
                      />
                      <span className="w-12 text-right tabular-nums text-fg-3">
                        {value.halftoneLpi}LPI
                      </span>
                    </span>
                  </label>

                  <label className="flex min-h-11 items-center justify-between gap-2 text-xs text-fg-2">
                    <span>{bt("출력 해상도 (DPI)", "Output resolution (DPI)")}</span>
                    <select
                      aria-label={bt("출력 해상도 (DPI)", "Output resolution (DPI)")}
                      disabled={busy}
                      value={value.halftoneDpi}
                      onChange={(e) =>
                        onChange({ halftoneDpi: Number(e.currentTarget.value) as 600 | 1200 })
                      }
                      className="min-h-11 rounded-lg border border-line bg-card px-2.5 text-xs tabular-nums text-fg transition-[background-color,border-color,color] duration-150 motion-reduce:transition-none"
                    >
                      <option value={600}>{bt("600 DPI (표준 단행본)", "600 DPI (standard book)")}</option>
                      <option value={1200}>{bt("1200 DPI (고정밀 상업 인쇄)", "1200 DPI (high-precision commercial)")}</option>
                    </select>
                  </label>

                  <label className="flex min-h-11 items-center justify-between gap-2 text-xs text-fg-2">
                    <span>{bt("망점 모양", "Dot shape")}</span>
                    <select
                      aria-label={bt("망점 모양", "Dot shape")}
                      disabled={busy}
                      value={value.halftoneSpotShape}
                      onChange={(e) =>
                        onChange({
                          halftoneSpotShape: e.currentTarget.value as PrintHalftoneSpotShape,
                        })
                      }
                      className="min-h-11 rounded-lg border border-line bg-card px-2.5 text-xs text-fg transition-[background-color,border-color,color] duration-150 motion-reduce:transition-none"
                    >
                      <option value="dot">{bt("원형 점 (표준 45°)", "Round dot (standard 45°)")}</option>
                      <option value="line">{bt("선형 만선", "Line screen")}</option>
                      <option value="cross">{bt("십자 교차", "Cross")}</option>
                    </select>
                  </label>

                  <label className="flex min-h-11 items-center justify-between gap-2 text-xs text-fg-2">
                    <span>{bt("순흑 먹선 보호 임계값", "Pure black line threshold")}</span>
                    <span className="flex min-h-11 items-center gap-2">
                      <input
                        type="range"
                        aria-label={bt("순흑 먹선 보호 임계값", "Pure black line threshold")}
                        min={10}
                        max={110}
                        step={5}
                        disabled={busy}
                        value={value.solidInkThreshold}
                        onChange={(e) =>
                          onChange({ solidInkThreshold: Number(e.currentTarget.value) })
                        }
                        className="min-h-11 w-24 cursor-pointer accent-accent"
                      />
                      <span className="w-10 text-right tabular-nums text-fg-3">
                        {value.solidInkThreshold}
                      </span>
                    </span>
                  </label>
                </>
              ) : null}
            </>
          ) : null}
        </div>
      </details>

      {/* 3. 중철 밀림 보정 */}
      <details className="rounded-lg border border-line/70 bg-panel/60 p-1.5">
        <summary className={SUMMARY_CLASS}>
          <span className="inline-flex items-center gap-2">
            <Scissors className="size-4 shrink-0 text-accent" aria-hidden />
            <span>{bt("중철 밀림 보정", "Saddle-stitch creep")}</span>
          </span>
          <span className="rounded-full border border-line bg-card px-2 py-0.5 text-xs font-medium tabular-nums text-fg-3">
            {value.saddleCreepEnabled ? `${value.maxCreepMm.toFixed(1)}mm` : bt("꺼짐", "Off")}
          </span>
        </summary>

        <div className="space-y-2.5 px-2 pb-2 pt-1.5">
          <label className="flex min-h-11 cursor-pointer items-center justify-between gap-2 rounded-lg border border-line/70 bg-card/60 px-2.5 py-1.5 text-xs text-fg-2">
            <span>{bt("중철 접지 안쪽 밀림 보정 적용", "Compensate saddle-stitch creep")}</span>
            <input
              type="checkbox"
              aria-label={bt("중철 접지 안쪽 밀림 보정 적용", "Compensate saddle-stitch creep")}
              disabled={busy}
              checked={value.saddleCreepEnabled}
              onChange={(e) => onChange({ saddleCreepEnabled: e.currentTarget.checked })}
              className="size-4 shrink-0 cursor-pointer accent-accent"
            />
          </label>

          {value.saddleCreepEnabled ? (
            <>
              <label className="flex min-h-11 items-center justify-between gap-2 text-xs text-fg-2">
                <span>{bt("최대 안쪽 당김 폭", "Maximum inward shift")}</span>
                <span className="flex min-h-11 items-center gap-2">
                  <input
                    type="range"
                    aria-label={bt("최대 안쪽 당김 폭", "Maximum inward shift")}
                    min={0.2}
                    max={5}
                    step={0.1}
                    disabled={busy}
                    value={value.maxCreepMm}
                    onChange={(e) => onChange({ maxCreepMm: Number(e.currentTarget.value) })}
                    className="min-h-11 w-24 cursor-pointer accent-accent"
                  />
                  <span className="w-12 text-right tabular-nums text-fg-3">
                    {value.maxCreepMm.toFixed(1)}mm
                  </span>
                </span>
              </label>

              <p
                role="status"
                className="rounded-lg border border-line/60 bg-card/70 px-2.5 py-1.5 text-xs leading-relaxed tabular-nums text-fg-3"
              >
                {bt(`총 ${sheetCount}장 접지 기준 · 겉장 0.00mm → 가운데장 ${innerSheetCreepMm.toFixed(2)}mm 척추 방향으로 자동 보정해요.`, `Based on ${sheetCount} folded sheets · outer 0.00mm → center ${innerSheetCreepMm.toFixed(2)}mm, shifted toward the spine automatically.`)}
              </p>
            </>
          ) : null}

          <label className="flex min-h-11 cursor-pointer items-center justify-between gap-2 rounded-lg border border-line/70 bg-card/60 px-2.5 py-1.5 text-xs text-fg-2">
            <span>{bt("바깥 여백에 작품명, 회차, 쪽번호 찍기", "Print title, episode and page number in the outer margin")}</span>
            <input
              type="checkbox"
              aria-label={bt("바깥 여백에 작품명, 회차, 쪽번호 찍기", "Print title, episode and page number in the outer margin")}
              disabled={busy}
              checked={value.runningStampEnabled}
              onChange={(e) => onChange({ runningStampEnabled: e.currentTarget.checked })}
              className="size-4 shrink-0 cursor-pointer accent-accent"
            />
          </label>
        </div>
      </details>
    </section>
  );
}
