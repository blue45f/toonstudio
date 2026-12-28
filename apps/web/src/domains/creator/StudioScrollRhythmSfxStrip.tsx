/**
 * 스크롤 리듬 띠의 효과음 레인 — 스크롤 리듬 분석(`analyzeStudioScrollRhythm`)의 효과음 지표를
 * 페이지 길이 비례 색띠와 클릭 점프 행으로 보여준다.
 *
 * 판정 문구는 쓰지 않는다. 수치·화면당 개수·최장 무음 구간·페이지 위치만 표시하며,
 * 색띠나 기준 초과 행을 누르면 해당 페이지로 이동만 한다.
 */
import { useMemo, useState, type CSSProperties, type ReactElement } from "react";

import { r3c07StatusText } from "./studio-panel-extended-status-i18n";
import {
  STUDIO_SCROLL_RHYTHM_SFX_DENSE_PER_SCREEN,
  type StudioScrollRhythmAnalysis,
} from "./studio-scroll-rhythm";
import {
  buildScrollRhythmSfxMinimap,
  formatScrollRhythmPixels,
  scrollRhythmSfxBandKindLabel,
} from "./canvas/studio-scroll-rhythm-minimap";

import { cn } from "@/shared/lib/utils";

export interface StudioScrollRhythmSfxStripProps {
  analysis: StudioScrollRhythmAnalysis;
  onSelectPage?: (pageId: string) => void;
}

const SILENT_SFX_HATCH_STYLE: CSSProperties = {
  backgroundImage:
    "repeating-linear-gradient(135deg, transparent 0 3px, color-mix(in oklch, var(--color-fg-3) 22%, transparent) 3px 4px)",
};

export function StudioScrollRhythmSfxStrip({
  analysis,
  onSelectPage,
}: StudioScrollRhythmSfxStripProps): ReactElement {
  const [inspectedPageId, setInspectedPageId] = useState<string | null>(null);
  const minimap = useMemo(() => buildScrollRhythmSfxMinimap(analysis), [analysis]);

  if (analysis.totalSfxCount === 0) {
    return (
      <section aria-label="효과음 리듬" className="rounded-xl border border-line bg-card/40 p-3">
        <div className="flex items-baseline justify-between gap-2">
          <h3 className="break-keep text-xs font-semibold text-fg">효과음 리듬</h3>
          <span className="shrink-0 text-xs tabular-nums text-fg-3">0개</span>
        </div>
        <p className="mt-1.5 break-keep text-xs text-fg-3">
          {r3c07StatusText("studio.panelStatus.r3c07.scrollRhythmSfx.sfxEmpty", "이 회차에는 효과음이 없어요.")}
        </p>
      </section>
    );
  }

  const inspectedPage =
    inspectedPageId !== null
      ? minimap.pages.find((page) => page.pageId === inspectedPageId) ?? null
      : null;

  return (
    <section aria-label="효과음 리듬" className="rounded-xl border border-line bg-card/40 p-3">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="break-keep text-xs font-semibold text-fg">효과음 리듬</h3>
        <span className="shrink-0 text-xs tabular-nums text-fg-3">
          {minimap.pages.length}페이지
        </span>
      </div>

      <dl
        aria-label="효과음 요약 지표"
        className="mt-2.5 grid grid-cols-3 divide-x divide-line border-y border-line py-2"
      >
        <div className="min-w-0 pr-2">
          <dt className="break-keep text-xs text-fg-3">효과음</dt>
          <dd className="mt-0.5 text-sm font-semibold tabular-nums text-fg">
            {analysis.totalSfxCount}개
          </dd>
        </div>
        <div className="min-w-0 px-2">
          <dt className="break-keep text-xs text-fg-3">
            &gt;{STUDIO_SCROLL_RHYTHM_SFX_DENSE_PER_SCREEN}/화면
          </dt>
          <dd className="mt-0.5 text-sm font-semibold tabular-nums text-fg">
            {analysis.sfxDensePageCount}곳
          </dd>
        </div>
        <div className="min-w-0 pl-2">
          <dt className="break-keep text-xs text-fg-3">최장 무음</dt>
          <dd className="mt-0.5 text-sm font-semibold tabular-nums text-fg">
            {analysis.longestSfxGapScreens.toFixed(1)}화면
          </dd>
        </div>
      </dl>

      {analysis.sfxCategoryCounts.length > 0 ? (
        <ul aria-label="효과음 종류별 개수" className="mt-2 flex flex-wrap gap-1.5">
          {analysis.sfxCategoryCounts.map((entry) => (
            <li
              key={entry.category}
              className="inline-flex items-center gap-1 rounded-md bg-raised/70 px-2 py-0.5 text-xs tabular-nums text-fg-2"
            >
              <span className="break-keep">{entry.category}</span>
              <strong className="font-semibold text-fg">{entry.count}</strong>
            </li>
          ))}
        </ul>
      ) : null}

      {minimap.pages.length > 0 ? (
        <>
          <div className="mt-2.5 flex items-baseline justify-between gap-2 text-xs text-fg-3">
            {inspectedPage ? (
              <p className="min-w-0 break-keep tabular-nums text-fg-2" data-sfx-readout="active">
                {`${inspectedPage.pageNumber}p (${inspectedPage.pageId}) · ${scrollRhythmSfxBandKindLabel(inspectedPage.bandKind)} · 효과음 ${inspectedPage.sfxCount}개 · 화면당 ${inspectedPage.sfxPerScreen}개 · 무음 최대 ${inspectedPage.longestSfxGapScreens.toFixed(1)}화면`}
              </p>
            ) : (
              <>
                <span className="break-keep font-medium text-fg-2">페이지별 효과음 색띠</span>
                <span className="shrink-0 tabular-nums text-fg-3">
                  {minimap.pages.length === 1 ? "1p" : `1–${minimap.pages.length}p`}
                </span>
              </>
            )}
          </div>

          <div className="mt-1 overflow-x-auto p-1">
            <div
              className="flex w-full items-stretch gap-0.5"
              role="group"
              aria-label="페이지별 효과음 리듬 색띠. 페이지 막대를 누르면 해당 페이지로 이동해요"
            >
              {minimap.pages.map((page) => {
                const bandLabel = scrollRhythmSfxBandKindLabel(page.bandKind);
                const ariaLabel = `${page.pageId}로 이동, ${bandLabel}, 효과음 ${page.sfxCount}개, 화면당 ${page.sfxPerScreen}개`;
                const title = `${page.pageId} · ${bandLabel} · 효과음 ${page.sfxCount}개 · 화면당 ${page.sfxPerScreen}개 · 무음 최대 ${page.longestSfxGapScreens.toFixed(1)}화면`;

                return (
                  <button
                    key={page.pageId}
                    type="button"
                    disabled={!onSelectPage}
                    onClick={() => onSelectPage?.(page.pageId)}
                    onMouseEnter={() => setInspectedPageId(page.pageId)}
                    onMouseLeave={() =>
                      setInspectedPageId((current) => (current === page.pageId ? null : current))
                    }
                    onFocus={() => setInspectedPageId(page.pageId)}
                    onBlur={() =>
                      setInspectedPageId((current) => (current === page.pageId ? null : current))
                    }
                    data-sfx-band-kind={page.bandKind}
                    title={title}
                    aria-label={ariaLabel}
                    className={cn(
                      "relative flex h-14 min-h-11 min-w-[6px] flex-col justify-end overflow-hidden rounded-sm border transition-colors motion-reduce:transition-none focus-visible:z-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-1 focus-visible:ring-offset-card",
                      page.bandKind === "silent"
                        ? "border-dashed border-fg-3/70 bg-panel/60"
                        : page.bandKind === "dense"
                          ? "border-warn bg-raised/50"
                          : "border-line bg-raised/50",
                      onSelectPage ? "cursor-pointer hover:border-accent" : "cursor-default",
                    )}
                    style={{
                      flexGrow: page.widthWeight,
                      flexBasis: 0,
                      ...(page.bandKind === "silent" ? SILENT_SFX_HATCH_STYLE : undefined),
                    }}
                  >
                    {page.bandKind === "dense" ? (
                      <span
                        aria-hidden
                        data-sfx-marker-dot="dense"
                        className="pointer-events-none absolute left-1/2 top-1 z-10 size-2 -translate-x-1/2 rotate-45 rounded-[1px] bg-warn ring-1 ring-card"
                      />
                    ) : null}

                    {page.fillPercent > 0 ? (
                      <span
                        aria-hidden
                        className={cn(
                          "pointer-events-none absolute inset-x-0 bottom-0",
                          page.bandKind === "dense"
                            ? "border-t-2 border-warn bg-warn/75"
                            : "border-t border-accent bg-accent/55",
                        )}
                        style={{ height: `${page.fillPercent}%` }}
                      />
                    ) : null}

                    {page.showInlinePageNumber ? (
                      <span
                        aria-hidden
                        className="pointer-events-none relative z-10 mb-0.5 self-center rounded-sm bg-card px-1 text-xs font-semibold tabular-nums leading-tight text-fg"
                      >
                        {page.pageNumber}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          </div>

          <ul
            aria-label="효과음 색띠 범례"
            className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-fg-3"
          >
            <li className="inline-flex items-center gap-1.5">
              <span aria-hidden className="inline-block h-2.5 w-2.5 rounded-[2px] border border-accent bg-accent/55" />
              <span className="break-keep">효과음 수(높이)</span>
            </li>
            <li className="inline-flex items-center gap-1.5">
              <span aria-hidden className="inline-block size-2 rotate-45 rounded-[1px] bg-warn" />
              <span className="break-keep">
                &gt;{STUDIO_SCROLL_RHYTHM_SFX_DENSE_PER_SCREEN}/화면
              </span>
            </li>
            <li className="inline-flex items-center gap-1.5">
              <span
                aria-hidden
                className="inline-block size-2.5 rounded-[2px] border border-dashed border-fg-3/80"
                style={SILENT_SFX_HATCH_STYLE}
              />
              <span className="break-keep">무음(0개)</span>
            </li>
          </ul>

          {minimap.densePages.length > 0 ? (
            <ul
              aria-label="화면당 기준 초과 페이지 이동"
              className="mt-2.5 divide-y divide-line border-t border-line"
            >
              {minimap.densePages.map((page) => (
                <li key={page.pageId}>
                  <button
                    type="button"
                    disabled={!onSelectPage}
                    onClick={() => onSelectPage?.(page.pageId)}
                    aria-label={`${page.pageId}로 이동, 효과음 ${page.sfxCount}개, 화면당 ${page.sfxPerScreen}개`}
                    className="flex min-h-11 w-full items-center justify-between gap-2 px-1 py-2 text-left text-xs text-fg-2 transition-colors motion-reduce:transition-none hover:bg-raised/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent disabled:cursor-default"
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <span
                        aria-hidden
                        className="size-2.5 shrink-0 rotate-45 rounded-[2px] bg-warn"
                      />
                      <span className="min-w-0">
                        <strong className="font-semibold tabular-nums text-fg">
                          {page.pageNumber}p · {page.pageId}
                        </strong>
                        <span className="mt-0.5 block tabular-nums text-fg-3">
                          {`효과음 ${page.sfxCount}개 · 화면당 ${page.sfxPerScreen}개 · ${formatScrollRhythmPixels(page.canvasHeight)}`}
                        </span>
                      </span>
                    </span>
                    <span className="shrink-0 tabular-nums text-fg-3" aria-hidden>
                      {page.widthSharePercent}%
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </>
      ) : null}
    </section>
  );
}
