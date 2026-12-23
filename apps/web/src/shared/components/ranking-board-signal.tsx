import { FunctionSquare, ShieldAlert, ShieldCheck } from "lucide-react";

import { CountUp } from "./count-up";
import { confidenceTone } from "./ranking-board-utils";
import { rankingSignalEn } from "./ranking-signal-copy";
import { PlatformMark } from "./visual-marks";

import type { RankingInsights, RankingMeta } from "./ranking-board-types";

import { genreEn, PLATFORM_EN } from "@/shared/lib/catalog-names-en";
import { genreColor, genreTint, spectrumGradient } from "@/shared/lib/genre-color";
import { useI18n } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { PLATFORMS } from "@/shared/lib/platforms";
import { cn } from "@/shared/lib/utils";


export function SignalWorkbench({
  insights,
  meta,
}: {
  insights: RankingInsights | null;
  meta: RankingMeta | null;
}) {
  const bt = useBilingual("SignalWorkbench");
  const korean = useI18n((state) => state.lang).startsWith("ko");
  const signalText = (text: string) => (korean ? text : rankingSignalEn(text));
  const topGenres = insights?.topGenres ?? [];
  const platformMix = insights?.platformMix ?? [];
  const basis = meta?.reliability?.basis ?? [];
  const gradient = spectrumGradient(topGenres.map((genre) => genre.name));
  const reliability = meta?.reliability;
  const TrustIcon = reliability?.level === "low" ? ShieldAlert : ShieldCheck;
  const trustTone = confidenceTone(reliability?.level);

  return (
    <section className="relative overflow-hidden rounded-2xl border border-line bg-gradient-to-br from-card to-panel p-4 surface-hl">
      <div className="absolute inset-x-0 top-0 h-1" style={{ background: gradient }} />
      <div className="mb-3 inline-flex items-center gap-1.5 rounded-full border border-line/70 bg-canvas/55 px-2.5 py-1 text-xs font-medium text-fg-2">
        <FunctionSquare size={12} className="text-accent" />
        <span>{bt("신호 관측대", "Ranking signals")}</span>
      </div>

      <div className="grid gap-3 md:grid-cols-4">
        <div className="min-w-0 rounded-lg border border-line bg-canvas/35 p-3">
          <p className="eyebrow text-xs text-fg-3">{bt("신뢰도", "Confidence")}</p>
          <div className="mt-1 flex items-end gap-2">
            <TrustIcon size={18} className={cn("mb-0.5 shrink-0", trustTone)} />
            <p className={cn("font-display text-2xl font-bold leading-none tnum", trustTone)}>
              {/* 신뢰도 카운트업 — 값이 바뀔 때만 재카운트(폴링 시 동일 값이면 정지 상태 유지). */}
              <CountUp value={reliability?.confidence ?? 0} duration={0.9} />
            </p>
            <span className="pb-0.5 text-xs text-fg-3">/100</span>
          </div>
          <p className="mt-1 text-xs text-fg-3">{reliability?.label ? signalText(reliability.label) : bt("신호 대기", "Waiting for signals")}</p>
        </div>
        <div className="min-w-0">
          <p className="eyebrow text-xs text-fg-3">{bt("출처", "Source")}</p>
          {/* 스냅샷 산식 전용 운영 — 외부 실시간 소스는 폐기됨. */}
          <p className="mt-1 truncate text-sm font-semibold text-fg">{bt("스냅샷 산식", "Snapshot formula")}</p>
          <p className="mt-0.5 text-xs text-fg-3">{reliability?.fallbackReason ? signalText(reliability.fallbackReason) : bt("산식 기반 폴백", "Formula only")}</p>
        </div>
        {insights?.rising ? (
          <div className="min-w-0">
            <p className="eyebrow text-xs text-fg-3">{bt("급상승", "Rising fast")}</p>
            <p className="mt-1 truncate text-sm font-semibold text-fg">{insights.rising.title}</p>
            <p className="mt-0.5 text-xs text-fg-3">
              {`#${insights.rising.rank} · ${insights.rising.delta > 0 ? "+" : ""}${insights.rising.delta}`}
            </p>
          </div>
        ) : null}
        {insights?.scoreSpread != null ? (
          <div className="min-w-0">
            <p className="eyebrow text-xs text-fg-3">{bt("점수 간격", "Score gap")}</p>
            <p className="mt-1 font-display text-xl font-bold text-fg tnum">
              <CountUp value={insights.scoreSpread} duration={0.9} />
            </p>
            <p className="mt-0.5 text-xs text-fg-3">{bt("1위와 하위권 점수 간격", "Between #1 and the lowest title")}</p>
          </div>
        ) : null}
      </div>

      {basis.length > 0 ? (
        <div className="mt-4 border-t border-line pt-4">
          <p className="eyebrow mb-2 text-xs text-fg-3">{bt("근거", "Basis")}</p>
          <div className="flex flex-wrap gap-1.5">
            {basis.map((item) => (
              <span key={item} className="rounded-md border border-line/80 bg-canvas/55 px-2 py-1 text-xs text-fg-2">
                {signalText(item)}
              </span>
            ))}
          </div>
        </div>
      ) : null}

      {topGenres.length > 0 || platformMix.length > 0 ? (
        <div className="mt-4 grid gap-3 lg:grid-cols-[1.15fr_0.85fr]">
          {topGenres.length > 0 ? (
            <div>
              <div className="flex h-2 overflow-hidden rounded-full bg-raised">
                {topGenres.map((genre) => (
                  <span
                    key={genre.name}
                    className="h-full"
                    style={{ width: `${Math.max(genre.share, 6)}%`, backgroundColor: genreColor(genre.name, 0.72) }}
                  />
                ))}
              </div>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {topGenres.slice(0, 5).map((genre) => (
                  <span
                    key={genre.name}
                    className="rounded-md border px-2 py-1 text-xs text-fg-2"
                    style={{ borderColor: genreColor(genre.name, 0.42), backgroundColor: genreTint(genre.name, 0.14) }}
                  >
                    {korean ? genre.name : genreEn(genre.name)} {genre.share}%
                  </span>
                ))}
              </div>
            </div>
          ) : null}
          <div className="mt-1 flex flex-wrap items-start gap-1.5 lg:justify-end">
            {platformMix.map((platform) => (
              <span
                key={platform.id}
                className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-canvas/50 px-2 py-1 text-xs text-fg-2"
              >
                <PlatformMark platform={PLATFORMS[platform.id]} size="sm" title={korean ? undefined : PLATFORM_EN[platform.id]} />
                {korean ? platform.label : PLATFORM_EN[platform.id] ?? platform.label} {platform.share}%
              </span>
            ))}
          </div>
        </div>
      ) : null}
    </section>
  );
}
