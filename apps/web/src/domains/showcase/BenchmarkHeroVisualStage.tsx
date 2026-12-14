import {
  BENCHMARK_STATUS_COVERAGE_SCORE,
  BENCHMARK_STATUS_META,
  type BenchmarkAxis,
  type BenchmarkAxisId,
  type BenchmarkDeviceCard,
  type BenchmarkStatus,
} from "./competitor-benchmark-data";

import { usePointerTilt } from "@/shared/hooks/use-pointer-tilt";
import { cn } from "@/shared/lib/utils";

export type BenchmarkSpectrumDomain = "draw" | "3d" | "character" | "market" | "collab";

const AXIS_DOMAINS: Readonly<Record<BenchmarkAxisId, BenchmarkSpectrumDomain>> = {
  "install-device": "draw",
  "drawing-pigment": "draw",
  "scene3d-vrm": "3d",
  "webtoon-animatic": "character",
  "collab-local-db": "collab",
  "rights-delivery": "market",
  "pricing-interop": "market",
  "brush-tactile-perf": "character",
  "nondestructive-assist": "3d",
};

const DEVICE_DOMAINS: Readonly<Record<string, BenchmarkSpectrumDomain>> = {
  digitizer: "draw",
  "dial-pad": "character",
  watch: "market",
  "smart-tv": "collab",
  "ar-glasses": "3d",
  "vr-headset": "3d",
};

const STATUS_DOTS: Readonly<Record<BenchmarkStatus, number>> = {
  current: 5,
  "native-strength": 5,
  partial: 3,
  limited: 2,
  target: 1,
  none: 0,
};

export function BenchmarkHeroVisualStage({
  locale,
  axes,
  activeAxisId,
}: {
  readonly locale: "ko" | "en";
  readonly axes: readonly BenchmarkAxis[];
  readonly activeAxisId: BenchmarkAxisId;
}) {
  const emblemTilt = usePointerTilt<HTMLDivElement>({
    maxTilt: 5,
    perspectivePx: 900,
    enableSpecularRim: true,
  });

  const sevenCoreAxes = axes.slice(0, 7);

  return (
    <div
      data-testid="benchmark-hero-visual-stage"
      data-spectrum-domain="draw"
      className="atelier-chromatic-card flex flex-col gap-4 rounded-2xl p-4 sm:p-5"
    >
      <div className="flex items-center gap-4">
        <div
          ref={emblemTilt.ref}
          {...emblemTilt.handlers}
          data-spectrum-domain="draw"
          className="atelier-emblem-stage size-22 shrink-0 p-2 sm:size-24"
        >
          <img
            src="/assets/studio/vibrant-sprites/emblem-benchmark.webp"
            alt={locale === "ko" ? "천칭과 스펙트럼 막대 벤치마크 엠블럼" : "Balance scale and spectrum bars benchmark emblem"}
            width={256}
            height={256}
            decoding="async"
            className="size-full object-contain"
          />
        </div>
        <div className="min-w-0">
          <p className="font-display text-xs font-bold text-fg-3">7 TOOLS · 7+2 AXES</p>
          <p className="mt-0.5 text-sm font-bold text-fg [word-break:keep-all] sm:text-base">
            {locale === "ko" ? "7대 비교 축 컬러 스펙트럼" : "7-axis capability spectrum"}
          </p>
          <p className="mt-1 text-xs leading-5 text-fg-2 [word-break:keep-all]">
            {locale === "ko"
              ? "공개 공식 스펙 기준 ToonStudio 현재 지원 폭을 7축 막대로 요약해요."
              : "Summarizes verified ToonStudio public-spec breadth across 7 core axes."}
          </p>
        </div>
      </div>

      <ul
        data-testid="benchmark-hero-spectrum-bars"
        aria-label={locale === "ko" ? "7대 비교 축 컬러 스펙트럼 미니 바" : "7-axis color spectrum mini bars"}
        className="space-y-1.5 border-t border-line/60 pt-3"
      >
        {sevenCoreAxes.map((axis) => {
          const score = BENCHMARK_STATUS_COVERAGE_SCORE[axis.cells.toonstudio.status];
          const domain = AXIS_DOMAINS[axis.id];
          const isActive = axis.id === activeAxisId;
          return (
            <li
              key={axis.id}
              data-spectrum-domain={domain}
              data-active={isActive ? "true" : "false"}
              className={cn(
                "grid grid-cols-[minmax(0,7.5rem)_minmax(0,1fr)_2.75rem] items-center gap-2 rounded-lg px-2 py-1 text-xs",
                isActive ? "bg-raised" : "bg-transparent",
              )}
            >
              <span className="truncate font-semibold text-fg-2">
                {axis.order}. {locale === "ko" ? axis.shortLabel.ko : axis.shortLabel.en}
              </span>
              <div className="h-2 w-full overflow-hidden rounded-full bg-panel" aria-hidden="true">
                <div
                  className="h-full rounded-full bg-[var(--spectrum-domain-pigment,var(--color-accent))] transition-[width] duration-200 motion-reduce:transition-none"
                  style={{ width: `${Math.max(12, score)}%` }}
                />
              </div>
              <span className="text-right font-display font-bold tabular-nums text-fg">
                {score}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function BenchmarkToolScoreMatrix({
  status,
  locale,
}: {
  readonly status: BenchmarkStatus;
  readonly locale: "ko" | "en";
}) {
  const filled = STATUS_DOTS[status];
  const score = BENCHMARK_STATUS_COVERAGE_SCORE[status];
  return (
    <div className="mt-2.5 flex items-center justify-between gap-2">
      <div
        className="inline-flex items-center gap-1"
        role="img"
        aria-label={
          locale === "ko"
            ? `지원 지수 5단계 중 ${filled}단계 (${score}/100)`
            : `Support level ${filled} of 5 (${score}/100)`
        }
      >
        {[0, 1, 2, 3, 4].map((index) => (
          <span
            key={index}
            aria-hidden="true"
            className={cn(
              "size-2 rounded-full",
              index < filled
                ? "bg-[var(--spectrum-domain-pigment,var(--color-accent))]"
                : "border border-line bg-raised",
            )}
          />
        ))}
      </div>
      <span className="font-display text-[0.6875rem] font-bold tabular-nums text-fg-3">
        {score}/100
      </span>
    </div>
  );
}

export function BenchmarkDeviceSpriteCard({
  device,
  locale,
}: {
  readonly device: BenchmarkDeviceCard;
  readonly locale: "ko" | "en";
}) {
  const meta = BENCHMARK_STATUS_META[device.maturity];
  const domain = DEVICE_DOMAINS[device.id] ?? "3d";
  return (
    <article
      data-testid={`benchmark-device-card-${device.id}`}
      data-spectrum-domain={domain}
      className="atelier-chromatic-card flex items-start gap-3.5 rounded-2xl p-4"
    >
      <span
        aria-hidden="true"
        data-spectrum-domain={domain}
        className="atelier-emblem-stage size-14 shrink-0 p-1.5"
      >
        <img
          src={device.spritePath}
          alt=""
          width={192}
          height={192}
          loading="lazy"
          decoding="async"
          className="size-full object-contain"
        />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <h3 className="text-sm font-bold text-fg [word-break:keep-all]">
            {locale === "ko" ? device.name.ko : device.name.en}
          </h3>
          <span className={cn("ts-status-pill shrink-0 whitespace-nowrap", meta.toneClass)}>
            {locale === "ko" ? meta.label.ko : meta.label.en}
          </span>
        </div>
        <p className="mt-1 font-mono text-xs text-cool">{device.webApi}</p>
        <p className="mt-1.5 text-xs leading-5 text-fg-2 [word-break:keep-all]">
          {locale === "ko" ? device.role.ko : device.role.en}
        </p>
      </div>
    </article>
  );
}
