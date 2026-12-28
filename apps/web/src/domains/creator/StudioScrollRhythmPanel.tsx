/**
 * 스크롤 리듬 진단 표면 — 회차 스크롤을 축소한 색띠 미니맵과 구간 마커를 보여준다.
 *
 * 판정 문구는 쓰지 않는다. 표시되는 것은 수치·자기 평균 대비 배율·구간 위치뿐이며,
 * 색띠 막대나 구간 행을 누르면 해당 컷(비트)으로 이동만 한다.
 */
import { useMemo, useState, type CSSProperties, type ReactElement } from "react";

import { r3c07StatusText } from "./studio-panel-extended-status-i18n";
import {
  deriveScrollRhythmReport,
  type ScrollRhythmEpisodeInput,
} from "./studio-scroll-rhythm";
import {
  buildScrollRhythmMinimap,
  formatCutRangeLabel,
  formatScrollRhythmMultiplier,
  formatScrollRhythmPercent,
  formatScrollRhythmPixels,
  scrollRhythmBandKindLabel,
} from "./canvas/studio-scroll-rhythm-minimap";

import { cn } from "@/shared/lib/utils";

export interface StudioScrollRhythmPanelProps {
  episodes: readonly ScrollRhythmEpisodeInput[];
  episodeId: string;
  onSelectShot?: (episodeId: string, beatId: string) => void;
}

const SILENT_HATCH_STYLE: CSSProperties = {
  backgroundImage:
    "repeating-linear-gradient(135deg, transparent 0 3px, color-mix(in oklch, var(--color-fg-3) 22%, transparent) 3px 4px)",
};

export function StudioScrollRhythmPanel({
  episodes,
  episodeId,
  onSelectShot,
}: StudioScrollRhythmPanelProps): ReactElement {
  const [inspectedShotId, setInspectedShotId] = useState<string | null>(null);

  const report = useMemo(() => deriveScrollRhythmReport(episodes), [episodes]);
  const episode =
    report.episodes.find((entry) => entry.episodeId === episodeId) ?? report.episodes[0];
  const minimap = useMemo(
    () => (episode && episode.source === "planner" ? buildScrollRhythmMinimap(episode) : null),
    [episode],
  );

  if (!episode) {
    return (
      <section aria-label="스크롤 리듬" className="rounded-xl border border-line bg-card/40 p-3">
        <p className="break-keep text-xs text-fg-3">
          {r3c07StatusText("studio.panelStatus.r3c07.scrollRhythm.episodesEmpty", "표시할 회차가 없어요.")}
        </p>
      </section>
    );
  }

  if (episode.source !== "planner" || !minimap) {
    const compactLine =
      episode.source === "page-meta"
        ? `플래너 컷 없음 · 페이지 기준 ${episode.shotCount}컷 · ${formatScrollRhythmPixels(episode.totalHeightPx)}`
        : "플래너 컷 데이터가 없어 리듬 색띠를 표시하지 않아요.";
    return (
      <section aria-label="스크롤 리듬" className="rounded-xl border border-line bg-card/40 p-3">
        <div className="flex items-baseline justify-between gap-2">
          <h3 className="break-keep text-xs font-semibold text-fg">스크롤 리듬 · {episode.label}</h3>
          <span className="shrink-0 text-xs tabular-nums text-fg-3">약식</span>
        </div>
        <p className="mt-1.5 break-keep text-xs tabular-nums text-fg-3">{compactLine}</p>
      </section>
    );
  }

  const inspectedCut =
    inspectedShotId !== null
      ? minimap.cuts.find((cut) => cut.shotId === inspectedShotId) ?? null
      : null;
  const firstCutNumber = minimap.cuts[0]?.cutNumber ?? 1;
  const lastCutNumber = minimap.cuts[minimap.cuts.length - 1]?.cutNumber ?? episode.shotCount;
  const dialogueSubtext =
    episode.dialogueRatioVsBaseline !== null
      ? `이전 ${formatScrollRhythmMultiplier(episode.dialogueRatioVsBaseline)}`
      : episode.shotSizeChangeRate !== null
        ? `샷 변화 ${formatScrollRhythmPercent(episode.shotSizeChangeRate)}`
        : "컷 평균";
  const gapSubtext =
    episode.totalHeightVsBaseline !== null
      ? `길이 ${formatScrollRhythmMultiplier(episode.totalHeightVsBaseline)}`
      : `구간 ${minimap.jumpItems.length}곳`;

  return (
    <section aria-label="스크롤 리듬" className="rounded-xl border border-line bg-card/40 p-3">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="break-keep text-xs font-semibold text-fg">스크롤 리듬 · {episode.label}</h3>
        <span className="shrink-0 text-xs tabular-nums text-fg-3">
          총 {formatScrollRhythmPixels(episode.totalHeightPx)}
        </span>
      </div>

      <dl
        aria-label="핵심 리듬 지표"
        className="mt-2.5 grid grid-cols-3 divide-x divide-line border-y border-line py-2"
      >
        <div className="min-w-0 pr-2">
          <dt className="break-keep text-xs text-fg-3">컷 수</dt>
          <dd className="mt-0.5 text-sm font-semibold tabular-nums text-fg">
            {episode.shotCount}컷
          </dd>
          <dd className="mt-0.5 text-xs tabular-nums text-fg-3">무대사 {episode.emptyCutCount}</dd>
        </div>
        <div className="min-w-0 px-2">
          <dt className="break-keep text-xs text-fg-3">대사 밀도</dt>
          <dd className="mt-0.5 text-sm font-semibold tabular-nums text-fg">
            {formatScrollRhythmPercent(episode.meanDialogueRatio)}
          </dd>
          <dd className="mt-0.5 break-keep text-xs tabular-nums text-fg-3">{dialogueSubtext}</dd>
        </div>
        <div className="min-w-0 pl-2">
          <dt className="break-keep text-xs text-fg-3">평균 간격</dt>
          <dd className="mt-0.5 text-sm font-semibold tabular-nums text-fg">
            {formatScrollRhythmPixels(episode.meanGapPx)}
          </dd>
          <dd className="mt-0.5 break-keep text-xs tabular-nums text-fg-3">{gapSubtext}</dd>
        </div>
      </dl>

      {episode.baseline ? (
        <p className="mt-2 break-keep text-xs tabular-nums text-fg-3">
          {`직전 ${episode.baseline.episodeCount}회차 평균 대비 · 대사 ${formatScrollRhythmMultiplier(episode.dialogueRatioVsBaseline)} · 길이 ${formatScrollRhythmMultiplier(episode.totalHeightVsBaseline)}`}
        </p>
      ) : null}

      <div className="mt-2.5 flex items-baseline justify-between gap-2 text-xs text-fg-3">
        {inspectedCut ? (
          <p className="min-w-0 break-keep tabular-nums text-fg-2" data-rhythm-readout="active">
            {`${inspectedCut.cutNumber}컷 · ${scrollRhythmBandKindLabel(inspectedCut.bandKind)} · 대사 ${formatScrollRhythmPercent(inspectedCut.dialogueRatio)}${inspectedCut.dialogueRatioVsEpisodeMean !== null ? ` (${formatScrollRhythmMultiplier(inspectedCut.dialogueRatioVsEpisodeMean)})` : ""} · 높이 ${formatScrollRhythmPixels(inspectedCut.heightPx)} · 간격 ${formatScrollRhythmPixels(inspectedCut.gapAfterPx)}`}
          </p>
        ) : (
          <>
            <span className="break-keep font-medium text-fg-2">컷 리듬 색띠</span>
            <span className="shrink-0 tabular-nums text-fg-3">
              {formatCutRangeLabel(firstCutNumber, lastCutNumber)}
            </span>
          </>
        )}
      </div>

      <div className="mt-1 overflow-x-auto p-1">
        <div
          className="flex w-full items-stretch gap-0.5"
          role="group"
          aria-label="회차 스크롤 리듬 색띠. 컷 막대를 누르면 해당 컷으로 이동해요"
        >
          {minimap.cuts.map((cut) => {
            const bandLabel = scrollRhythmBandKindLabel(cut.bandKind);
            const ariaLabel = `${cut.cutNumber}컷으로 이동, ${bandLabel}, 대사 비율 ${formatScrollRhythmPercent(cut.dialogueRatio)}, 높이 ${formatScrollRhythmPixels(cut.heightPx)}, 간격 ${formatScrollRhythmPixels(cut.gapAfterPx)}`;
            const title = `${cut.cutNumber}컷 · ${bandLabel} · 대사 ${formatScrollRhythmPercent(cut.dialogueRatio)} · 높이 ${formatScrollRhythmPixels(cut.heightPx)} · 간격 ${formatScrollRhythmPixels(cut.gapAfterPx)}`;

            return (
              <button
                key={cut.shotId}
                type="button"
                disabled={!onSelectShot}
                onClick={() => onSelectShot?.(episode.episodeId, cut.beatId)}
                onMouseEnter={() => setInspectedShotId(cut.shotId)}
                onMouseLeave={() =>
                  setInspectedShotId((current) => (current === cut.shotId ? null : current))
                }
                onFocus={() => setInspectedShotId(cut.shotId)}
                onBlur={() =>
                  setInspectedShotId((current) => (current === cut.shotId ? null : current))
                }
                data-band-kind={cut.bandKind}
                data-segment-marker={cut.segmentMarker ?? "none"}
                title={title}
                aria-label={ariaLabel}
                className={cn(
                  "relative flex h-14 min-h-11 min-w-[6px] flex-col justify-end overflow-hidden rounded-sm border transition-colors motion-reduce:transition-none focus-visible:z-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-1 focus-visible:ring-offset-card",
                  cut.bandKind === "silent"
                    ? "border-dashed border-fg-3/70 bg-panel/60"
                    : cut.bandKind === "above-average"
                      ? "border-warn bg-raised/50"
                      : "border-line bg-raised/50",
                  onSelectShot ? "cursor-pointer hover:border-accent" : "cursor-default",
                )}
                style={{
                  flexGrow: cut.widthWeight,
                  flexBasis: 0,
                  ...(cut.bandKind === "silent" ? SILENT_HATCH_STYLE : undefined),
                }}
              >
                {cut.segmentMarker === "dialogue-above-average" ? (
                  <span
                    aria-hidden
                    data-marker-dot="dialogue-above-average"
                    className="pointer-events-none absolute left-1/2 top-1 z-10 size-2 -translate-x-1/2 rotate-45 rounded-[1px] bg-warn ring-1 ring-card"
                  />
                ) : null}
                {cut.segmentMarker === "empty-run" ? (
                  <span
                    aria-hidden
                    data-marker-dot="empty-run"
                    className="pointer-events-none absolute left-1/2 top-1 z-10 size-2 -translate-x-1/2 rounded-full border-2 border-cool bg-card"
                  />
                ) : null}

                {cut.dialogueFillPercent > 0 ? (
                  <span
                    aria-hidden
                    className={cn(
                      "pointer-events-none absolute bottom-0 left-0",
                      cut.bandKind === "above-average"
                        ? "border-t-2 border-warn bg-warn/70"
                        : "border-t border-accent bg-accent/60",
                    )}
                    style={{
                      height: `${cut.dialogueFillPercent}%`,
                      right: cut.gapSharePercent > 0 ? `${cut.gapSharePercent}%` : "0%",
                    }}
                  />
                ) : null}

                {cut.gapSharePercent > 0 ? (
                  <span
                    aria-hidden
                    data-gap-band="true"
                    className="pointer-events-none absolute inset-y-0 right-0 border-l border-dotted border-cool/70 bg-cool/15"
                    style={{ width: `${cut.gapSharePercent}%` }}
                  />
                ) : null}

                {cut.showInlineCutNumber ? (
                  <span
                    aria-hidden
                    className="pointer-events-none relative z-10 mb-0.5 self-center rounded-sm bg-card px-1 text-xs font-semibold tabular-nums leading-tight text-fg"
                  >
                    {cut.cutNumber}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
      </div>

      <ul
        aria-label="색띠 범례"
        className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-fg-3"
      >
        <li className="inline-flex items-center gap-1.5">
          <span aria-hidden className="inline-block h-2.5 w-2.5 rounded-[2px] border border-accent bg-accent/60" />
          <span className="break-keep">대사 비율(높이)</span>
        </li>
        <li className="inline-flex items-center gap-1.5">
          <span aria-hidden className="inline-block size-2 rotate-45 rounded-[1px] bg-warn" />
          <span className="break-keep">평균 초과</span>
        </li>
        <li className="inline-flex items-center gap-1.5">
          <span
            aria-hidden
            className="inline-block size-2.5 rounded-[2px] border border-dashed border-fg-3/80"
            style={SILENT_HATCH_STYLE}
          />
          <span className="break-keep">무대사(0%)</span>
        </li>
        <li className="inline-flex items-center gap-1.5">
          <span aria-hidden className="inline-block h-2.5 w-1.5 border-l-2 border-dotted border-cool/80 bg-cool/20" />
          <span className="break-keep">간격(px)</span>
        </li>
      </ul>

      {minimap.jumpItems.length > 0 ? (
        <ul aria-label="구간 빠른 이동" className="mt-2.5 divide-y divide-line border-t border-line">
          {minimap.jumpItems.map((item) => {
            const isDialoguePeak = item.kind === "dialogue-above-average";
            const detailText = isDialoguePeak
              ? `대사 ${formatScrollRhythmPercent(item.dialogueRatioMean)} · 평균 ${formatScrollRhythmMultiplier(item.dialogueRatioVsEpisodeMean)} · ${formatScrollRhythmPixels(item.totalPx)}`
              : `대사 0% · ${formatScrollRhythmPixels(item.totalPx)}`;
            const ariaLabel = isDialoguePeak
              ? `${item.rangeLabel}으로 이동, 대사 평균 초과, 대사 비율 ${formatScrollRhythmPercent(item.dialogueRatioMean)}, 회차 평균의 ${formatScrollRhythmMultiplier(item.dialogueRatioVsEpisodeMean)}, 길이 ${formatScrollRhythmPixels(item.totalPx)}`
              : `${item.rangeLabel}으로 이동, 대사 없는 컷 ${item.cutCount}개 연속, 길이 ${formatScrollRhythmPixels(item.totalPx)}`;

            return (
              <li key={item.key}>
                <button
                  type="button"
                  disabled={!onSelectShot}
                  onClick={() => onSelectShot?.(episode.episodeId, item.beatId)}
                  aria-label={ariaLabel}
                  className="flex min-h-11 w-full items-center justify-between gap-2 px-1 py-2 text-left text-xs text-fg-2 transition-colors motion-reduce:transition-none hover:bg-raised/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent disabled:cursor-default"
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <span
                      aria-hidden
                      className={cn(
                        "shrink-0",
                        isDialoguePeak
                          ? "size-2.5 rotate-45 rounded-[2px] bg-warn"
                          : "size-2.5 rounded-full border-2 border-cool bg-card",
                      )}
                    />
                    <span className="min-w-0">
                      <span className="flex flex-wrap items-baseline gap-x-1.5">
                        <strong className="font-semibold tabular-nums text-fg">
                          {item.rangeLabel}
                        </strong>
                        <span className="break-keep text-fg-3">
                          {isDialoguePeak ? "대사 평균 초과" : `무대사 ${item.cutCount}컷 연속`}
                        </span>
                      </span>
                      <span className="mt-0.5 block tabular-nums text-fg-3">{detailText}</span>
                    </span>
                  </span>

                  <span className="flex shrink-0 flex-col items-end gap-1" aria-hidden>
                    <span className="tabular-nums text-fg-3">{item.widthSharePercent}%</span>
                    <span className="block h-1.5 w-10 overflow-hidden rounded-full bg-raised">
                      <span
                        className={cn(
                          "block h-full",
                          isDialoguePeak ? "bg-warn/80" : "bg-cool/70",
                        )}
                        style={{ width: `${Math.max(12, item.widthSharePercent)}%` }}
                      />
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="mt-2.5 border-t border-line pt-2 break-keep text-xs text-fg-3">
          {r3c07StatusText(
            "studio.panelStatus.r3c07.scrollRhythm.segmentsEmpty",
            "회차 평균보다 대사 비율이 두드러진 구간이나, 대사 없는 컷의 연속 구간이 없어요.",
          )}
        </p>
      )}
    </section>
  );
}
