/**
 * Studio Pattern Fill Panel
 * 도형 채우기 패턴 인스펙터 — 검색 가능한 패턴 스와치 그리드(실제 타일 미리보기) +
 * 전경/배경색 + 배율 슬라이더 + 해제. studio-pattern-fill의 순수 헬퍼로만 스펙을
 * 만들어 onChange로 돌려주는 상태 없는(fully-controlled) 프레젠테이션 컴포넌트.
 * value=null이면 미적용 상태. 우선순위 규약: 패턴 > 그라데이션 > 단색 채우기.
 *
 * 심리스 타일 섹션(Krita식): 현재 타일을 픽셀로 래스터해(rasterizeTile 주입,
 * 기본 = 브라우저 캔버스) 3×3 반복 미리보기와 이음새 점수를 보여주고,
 * "이음새 미리보기" 토글 + feather 슬라이더로 변환 전/후를
 * 비교하는 패널 로컬 분석 도구다 — 문서(스펙)에는 아무것도 쓰지 않는다.
 *
 * 라이브 랩 드로잉 섹션(StudioWrapAroundCanvas): 후처리 변환과 별개로,
 * 그리는 동안 3×3 고스트로 이음새를 보며 그리고 경계 교차 획은 타일 안
 * 조각으로 저장하는 패널 로컬 도구다 — 역시 문서에는 쓰지 않는다.
 */
import { r3c07StatusText } from "./studio-panel-extended-status-i18n";
import { Blend, RotateCcw, Search, X } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";

import { PANEL_LABEL_ROW, StudioSliderRow } from "./studio-panel-ui";
import {
  DEFAULT_PATTERN_SPEC,
  PATTERN_SCALE_RANGE,
  normalizePatternSpec,
  patternPreviewCss,
  searchStudioPatterns,
  setPatternBg,
  setPatternFg,
  setPatternId,
  setPatternScale,
  type StudioPatternSpec,
  type StudioPatternDef,
} from "./workspace/pattern-fill";
import {
  DEFAULT_SEAMLESS_FEATHER_PX,
  SEAMLESS_FEATHER_RANGE,
  SEAMLESS_PREVIEW_REPEAT,
  buildSeamlessTilePreview,
  clampSeamlessFeather,
  formatSeamScore,
  makeTileSeamless,
  seamVisibilityScore,
  type SeamlessTileImage,
} from "./workspace/seamless-tile";
import {
  drawSeamlessTileToCanvas,
  rasterizePatternTile,
  type SeamlessTileRasterizer,
} from "./workspace/seamless-tile-raster";
import { patternCopy } from "./workspace/pattern-names";
import { StudioWrapAroundCanvas } from "./StudioWrapAroundCanvas";

import type { ReactElement } from "react";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

export type StudioPatternFillPanelProps = {
  /** 현재 요소의 패턴 스펙 — null이면 미적용(그라데이션/단색 채우기). */
  value: StudioPatternSpec | null;
  /** 스펙 변경/적용 콜백 — null은 해제(그라데이션/단색 복귀). */
  onChange: (spec: StudioPatternSpec | null) => void;
  /** 섹션 제목 — 기본 "패턴 채우기". */
  title?: string;
  /**
   * 심리스 분석용 타일 래스터라이저 — 기본은 브라우저 캔버스(rasterizePatternTile).
   * jsdom 테스트가 합성 픽셀을 주입하는 이음새(seam)이며 null 해석은 "분석 불가".
   */
  rasterizeTile?: SeamlessTileRasterizer;
};

/**
 * 패턴 스와치 그리드 — 각 칸이 실제 타일(data URL)을 반복 렌더한 실미리보기.
 * 적용 중이면 현재 전경/배경색을 스와치에도 반영해 "내 색으로 보이는" 스와치가 된다.
 */
function PatternSwatchGrid({
  current,
  patterns,
  onChange,
}: {
  current: StudioPatternSpec | null;
  patterns: readonly StudioPatternDef[];
  onChange: (spec: StudioPatternSpec) => void;
}): ReactElement {
  const bt = useBilingual("studio.patternFill");
  return (
    <div className="grid max-h-72 grid-cols-3 gap-1.5 overflow-y-auto overscroll-contain pr-0.5 [scrollbar-width:thin]">
      {patterns.map((def) => {
        const active = current?.patternId === def.id;
        const { label, tip } = patternCopy(bt, def);
        // 스와치 미리보기는 판독성을 위해 배율 1 고정(배율은 아래 슬라이더가 담당).
        const preview = normalizePatternSpec({
          ...(current ?? DEFAULT_PATTERN_SPEC),
          patternId: def.id,
          scale: 1,
        });
        return (
          <button
            key={def.id}
            type="button"
            title={tip}
            aria-pressed={active}
            onClick={() => onChange(setPatternId(current ?? DEFAULT_PATTERN_SPEC, def.id))}
            className={cn(
              "group flex flex-col gap-1 rounded-lg border border-line bg-card p-1.5 text-left transition-colors hover:bg-raised",
              active && "border-accent bg-raised"
            )}
          >
            <span aria-hidden className="h-6 w-full rounded-md border border-line/60" style={patternPreviewCss(preview)} />
            <span className={cn("truncate text-xs text-fg-2 group-hover:text-fg", active && "text-fg")}>
              {label}
            </span>
          </button>
        );
      })}
    </div>
  );
}

/**
 * 심리스 타일 섹션 — 현재 타일 픽셀을 비동기 래스터 → 이음새 점수 분석 →
 * 3×3 반복 미리보기 + 변환 토글 + feather 슬라이더(StudioSliderRow 지연 커밋:
 * 드래그는 로컬 미리보기만 다시 그리고, 손을 떼는 순간 한 번 확정).
 * 문서에는 쓰지 않는 패널 로컬 도구라 검색어(query)와 같은 급의 로컬 상태만 가진다.
 */
function SeamlessTileSection({
  spec,
  rasterizeTile,
}: {
  spec: StudioPatternSpec;
  rasterizeTile: SeamlessTileRasterizer;
}): ReactElement {
  const bt = useBilingual("studio.patternFill");
  const say = (ko: string, en: string, values: Readonly<Record<string, string | number>>) => formatI18nTemplate(bt(ko, en), values);
  const { patternId, fg, bg } = spec;
  // 배율(scale)은 이음새와 무관 — 배율 슬라이더 드래그마다 재래스터하지 않도록 필드로만 메모.
  const sourceSpec = useMemo<StudioPatternSpec>(
    () => (bg == null ? { patternId, fg, scale: 1 } : { patternId, fg, bg, scale: 1 }),
    [patternId, fg, bg]
  );

  const [baseTile, setBaseTile] = useState<SeamlessTileImage | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "unavailable">("loading");
  const [seamlessOn, setSeamlessOn] = useState(false);
  const [featherPx, setFeatherPx] = useState(DEFAULT_SEAMLESS_FEATHER_PX);
  // 슬라이더 드래그 중의 일시 미리보기 값 — 커밋/취소 시 null로 돌아간다.
  const [featherDraft, setFeatherDraft] = useState<number | null>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    let cancelled = false;
    setStatus("loading");
    setBaseTile(null);
    rasterizeTile(sourceSpec).then(
      (tile) => {
        if (cancelled) return;
        setBaseTile(tile);
        setStatus(tile == null ? "unavailable" : "ready");
      },
      () => {
        if (cancelled) return;
        setBaseTile(null);
        setStatus("unavailable");
      }
    );
    return () => {
      cancelled = true;
    };
  }, [sourceSpec, rasterizeTile]);

  const effectiveFeather = clampSeamlessFeather(featherDraft ?? featherPx, baseTile ?? undefined);
  const analysis = useMemo(() => {
    if (baseTile == null) return null;
    const before = seamVisibilityScore(baseTile);
    const repeat = { cols: SEAMLESS_PREVIEW_REPEAT, rows: SEAMLESS_PREVIEW_REPEAT };
    if (!seamlessOn) {
      return { before, after: null, preview: buildSeamlessTilePreview(baseTile, repeat) };
    }
    const converted = makeTileSeamless(baseTile, { featherPx: effectiveFeather });
    return { before, after: seamVisibilityScore(converted), preview: buildSeamlessTilePreview(converted, repeat) };
  }, [baseTile, seamlessOn, effectiveFeather]);

  useEffect(() => {
    const canvas = previewCanvasRef.current;
    if (canvas == null || analysis == null) return;
    drawSeamlessTileToCanvas(canvas, analysis.preview);
  }, [analysis]);

  return (
    <div className="space-y-2 border-t border-line/40 pt-2.5">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-semibold text-fg-3 uppercase tracking-wider">{bt("심리스 타일 (미리보기)", "Seamless tile (preview)")}</p>
        <button
          type="button"
          aria-pressed={seamlessOn}
          disabled={baseTile == null}
          onClick={() => setSeamlessOn((on) => !on)}
          className={cn(
            buttonClass({ size: "sm", variant: "quiet" }),
            seamlessOn && "bg-accent-soft/60 text-fg"
          )}
          title={bt("타일을 반 칸씩 밀어 이어 붙이고 이음새를 페더 폭만큼 섞어 반복 경계를 숨겨요. 다시 누르면 원본 타일로 돌아가요.", "Shifts the tile by half and blends its seams so the repeat doesn't show. Press again for the original tile.")}
        >
          <Blend className="size-3.5" aria-hidden />
          {bt("이음새 미리보기", "Preview seams")}
        </button>
      </div>

      {/* 3×3 반복 미리보기 — 가운데 타일의 네 이음새가 전부 보이는 최소 격자 */}
      {status === "ready" ? (
        <canvas
          ref={previewCanvasRef}
          role="img"
          aria-label={seamlessOn ? bt("이음새를 부드럽게 한 3×3 반복 미리보기", "3×3 repeat with softened seams") : bt("타일 3×3 반복 미리보기", "3×3 repeat of the tile")}
          className="block h-28 w-full rounded-lg border border-line/60 bg-card [image-rendering:pixelated]"
        />
      ) : (
        <div className="rounded-lg border border-dashed border-line px-3 py-4 text-center text-xs text-fg-3">
          {status === "loading" ? r3c07StatusText("studio.panelStatus.r3c07.patternFill.tileAnalyzing", "타일 픽셀을 분석하는 중...") : r3c07StatusText("studio.panelStatus.r3c07.patternFill.tileAnalysisUnavailable", "이 환경에서는 타일 픽셀 분석을 사용할 수 없어요.")}
        </div>
      )}

      <StudioSliderRow
        label={bt("번짐 폭", "Blend width")}
        min={SEAMLESS_FEATHER_RANGE.min}
        max={SEAMLESS_FEATHER_RANGE.max}
        step={SEAMLESS_FEATHER_RANGE.step}
        value={featherPx}
        disabled={!seamlessOn || baseTile == null}
        onChange={(next) => setFeatherDraft(next)}
        onCommit={(next) => {
          setFeatherPx(clampSeamlessFeather(next));
          setFeatherDraft(null);
        }}
        formatReadout={(draft) => `${clampSeamlessFeather(draft, baseTile ?? undefined)}px`}
      />

      {/* 변환 전/후 이음새 점수 — 0%면 가장자리가 완전히 이어진 상태 */}
      <p className="text-xs tabular-nums text-fg-3" role="status" aria-live="polite">
        {analysis == null
          ? status === "loading"
            ? r3c07StatusText("studio.panelStatus.r3c07.patternFill.seamComputing", "이음새 점수를 계산하는 중...")
            : r3c07StatusText("studio.panelStatus.r3c07.patternFill.seamUnavailable", "이음새 점수를 계산할 수 없어요.")
          : analysis.after == null
            ? say("이음새 점수 {before} — 미리보기를 켜면 반복 경계가 얼마나 부드러워지는지 볼 수 있어요. 원고 패턴에는 적용되지 않아요.", "Seam score {before}. Turn on the preview to see how much softer the repeat gets. The pattern on your page doesn't change.", { before: formatSeamScore(analysis.before) })
            : say("이음새 점수 {before} → {after} · 미리보기 전용이라 원고 패턴에는 적용되지 않아요.", "Seam score {before} → {after} · Preview only. The pattern on your page doesn't change.", { before: formatSeamScore(analysis.before), after: formatSeamScore(analysis.after) })}
      </p>
    </div>
  );
}

export function StudioPatternFillPanel({
  value,
  onChange,
  title,
  rasterizeTile = rasterizePatternTile,
}: StudioPatternFillPanelProps): ReactElement {
  const bt = useBilingual("studio.patternFill");
  const say = (ko: string, en: string, values: Readonly<Record<string, string | number>>) => formatI18nTemplate(bt(ko, en), values);
  const searchId = useId();
  const [query, setQuery] = useState("");
  // 문서(localStorage)에서 온 값일 수 있으므로 항상 정규화해 다룬다 — 컨트롤이 안전한 값만 본다.
  // 메모: 심리스 섹션의 재래스터 이펙트가 렌더마다 돌지 않도록 value 기준으로 고정한다.
  const current = useMemo(() => (value == null ? null : normalizePatternSpec(value)), [value]);
  const visiblePatterns = searchStudioPatterns(query);

  return (
    <div className="space-y-2">
      {/* 헤더 + 해제(그라데이션/단색 복귀) */}
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-semibold text-fg-3 uppercase tracking-wider">{title ?? bt("패턴 채우기", "Pattern fill")}</p>
        <button
          type="button"
          onClick={() => onChange(null)}
          disabled={current == null}
          className={buttonClass({ size: "sm", variant: "quiet" })}
          title={bt("패턴을 지워요. 그라데이션이 있으면 그라데이션으로, 없으면 단색 채우기로 돌아가요.", "Removes the pattern and goes back to the gradient, or to the solid fill if there is none.")}
        >
          <RotateCcw className="size-3.5" />
          {bt("패턴 해제", "Remove pattern")}
        </button>
      </div>

      {/* 우선순위 규약 힌트 — 패턴 > 그라데이션 > 단색 */}
      <p className="text-xs text-fg-3">
        {current == null
          ? bt("스와치를 고르면 바로 적용돼요. 패턴은 그라데이션이나 단색보다 먼저 적용돼요.", "Pick a swatch to apply it. A pattern shows instead of a gradient or solid fill.")
          : bt("패턴이 그라데이션·단색 채우기보다 우선 적용되고 있어요.", "The pattern is showing instead of the gradient or solid fill.")}
      </p>

      {current != null && (
        <>
          {/* 라이브 미리보기 — 캔버스와 동일 타일·동일 배율(background-size) */}
          <div aria-hidden className="h-8 w-full rounded-lg border border-line/60" style={patternPreviewCss(current)} />

          {/* 전경(잉크)색 */}
          <label className={PANEL_LABEL_ROW}>
            {bt("무늬 색상", "Pattern color")}
            <input
              type="color"
              value={current.fg}
              onChange={(e) => onChange(setPatternFg(current, e.target.value))}
              className="h-7 w-7 cursor-pointer rounded border border-line bg-card"
            />
          </label>

          {/* 배경 — 투명(아래 요소가 비침) 또는 불투명 단색 */}
          <label className={PANEL_LABEL_ROW}>
            {bt("배경 투명", "Clear background")}
            <input
              type="checkbox"
              checked={current.bg == null}
              onChange={(e) => onChange(setPatternBg(current, e.target.checked ? null : "#ffffff"))}
              className="size-4 accent-accent cursor-pointer"
            />
          </label>
          {current.bg != null && (
            <label className={PANEL_LABEL_ROW}>
              {bt("배경 색상", "Background color")}
              <input
                type="color"
                value={current.bg}
                onChange={(e) => onChange(setPatternBg(current, e.target.value))}
                className="h-7 w-7 cursor-pointer rounded border border-line bg-card"
              />
            </label>
          )}

          {/* 배율 — 타일 크기(무늬 밀도). 25%면 촘촘, 400%면 성김. */}
          <StudioSliderRow
            label={bt("배율", "Scale")}
            min={PATTERN_SCALE_RANGE.min}
            max={PATTERN_SCALE_RANGE.max}
            step={PATTERN_SCALE_RANGE.step}
            value={current.scale}
            onChange={(next) => onChange(setPatternScale(current, next))}
            readout={`${Math.round(current.scale * 100)}%`}
          />

          {/* 심리스 타일 — 3×3 반복 미리보기 + 이음새 점수 + 심리스 변환(패널 로컬 분석) */}
          <SeamlessTileSection spec={current} rasterizeTile={rasterizeTile} />

          {/* 라이브 랩 드로잉 — 3×3 고스트를 보며 그리고, 경계 교차 획은 타일 안 조각으로 저장(패널 로컬) */}
          <StudioWrapAroundCanvas />
        </>
      )}

      <div className="relative">
        <label htmlFor={searchId} className="sr-only">{bt("패턴 검색", "Search patterns")}</label>
        <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-fg-3" aria-hidden />
        <input
          id={searchId}
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={bt("패턴 검색 (하프톤, 속도, 물결…)", "Search patterns (halftone, speed, waves…)")}
          className="min-h-10 w-full rounded-lg border border-line bg-card py-1 pl-8 pr-10 text-xs text-fg outline-none placeholder:text-fg-3 focus:border-accent focus:ring-1 focus:ring-accent/35 pointer-coarse:min-h-11"
        />
        {query ? (
          <button
            type="button"
            aria-label={bt("패턴 검색어 지우기", "Clear the pattern search")}
            onClick={() => setQuery("")}
            className="absolute right-0 top-1/2 grid size-10 -translate-y-1/2 place-items-center rounded-lg text-fg-3 hover:bg-raised hover:text-fg pointer-coarse:size-11"
          >
            <X className="size-3.5" aria-hidden />
          </button>
        ) : null}
      </div>

      <p className="text-xs tabular-nums text-fg-3" role="status" aria-live="polite">
        {query ? say("검색 결과 {count}개", "Results: {count}", { count: visiblePatterns.length }) : say("패턴 {count}개", "Patterns: {count}", { count: visiblePatterns.length })}
      </p>

      {visiblePatterns.length > 0 ? (
        <PatternSwatchGrid current={current} patterns={visiblePatterns} onChange={onChange} />
      ) : (
        <div className="rounded-lg border border-dashed border-line px-3 py-4 text-center">
          <p className="text-xs font-semibold text-fg-2">{r3c07StatusText("studio.panelStatus.r3c07.patternFill.patternsEmpty", "일치하는 패턴이 없어요")}</p>
          <p className="mt-1 text-xs text-fg-3">{bt("‘번개’, ‘벽돌’, ‘스파클’처럼 모양으로 찾아보세요.", "Try a shape, such as “lightning”, “bricks”, or “twinkles”.")}</p>
        </div>
      )}
    </div>
  );
}
