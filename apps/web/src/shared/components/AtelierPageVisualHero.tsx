import { ChevronDown } from "lucide-react";
import type { ReactNode } from "react";

export interface AtelierHeroStatChip {
  readonly label: string;
  readonly value: string;
}

export interface AtelierPageVisualHeroProps {
  readonly imageSrc: string;
  readonly imageAlt: string;
  readonly eyebrow?: string;
  readonly title: string;
  readonly subtitle: string;
  readonly chips?: readonly AtelierHeroStatChip[];
  readonly actions?: ReactNode;
  readonly disclosureLabel?: string;
  readonly disclosureCount?: number;
  readonly children?: ReactNode;
  readonly testId?: string;
}

/**
 * Calm Atelier 시각 우선 페이지 히어로.
 * 16:9 원화 일러스트와 1줄 요약으로 초기 텍스트 밀도를 낮추고,
 * 부가 설명은 필요 시 펼치는 <details> 안에 정리한다.
 */
export function AtelierPageVisualHero({
  imageSrc,
  imageAlt,
  eyebrow,
  title,
  subtitle,
  chips,
  actions,
  disclosureLabel,
  disclosureCount,
  children,
  testId = "atelier-page-visual-hero",
}: AtelierPageVisualHeroProps) {
  return (
    <section
      data-testid={testId}
      className="grid gap-4 rounded-2xl border border-line bg-card p-3 sm:p-4 [word-break:keep-all]"
    >
      <div className="grid items-center gap-4 md:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)]">
        <div className="overflow-hidden rounded-xl bg-panel outline-1 -outline-offset-1 outline-black/10 dark:outline-white/10">
          <img
            src={imageSrc}
            alt={imageAlt}
            width={960}
            height={540}
            loading="eager"
            decoding="async"
            className="aspect-video w-full object-cover"
          />
        </div>

        <div className="grid min-w-0 gap-3 px-1">
          {eyebrow ? (
            <span className="inline-flex w-fit items-center rounded-full border border-line bg-panel px-2.5 py-0.5 text-[11px] font-semibold text-accent">
              {eyebrow}
            </span>
          ) : null}

          <div className="grid gap-1.5">
            <h2 className="m-0 text-xl font-bold tracking-tight text-fg [text-wrap:balance] sm:text-2xl">
              {title}
            </h2>
            <p className="m-0 text-sm leading-relaxed text-fg-2">
              {subtitle}
            </p>
          </div>

          {chips && chips.length > 0 ? (
            <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0" aria-label={title}>
              {chips.slice(0, 3).map((chip) => (
                <li
                  key={`${chip.label}-${chip.value}`}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-panel px-2.5 py-1 text-xs font-medium text-fg tabular-nums"
                >
                  <span className="text-fg-2">{chip.label}</span>
                  <strong className="font-semibold text-fg">{chip.value}</strong>
                </li>
              ))}
            </ul>
          ) : null}

          {actions ? (
            <div className="flex flex-wrap items-center gap-2 pt-0.5">{actions}</div>
          ) : null}
        </div>
      </div>

      {children && disclosureLabel ? (
        <details className="group rounded-xl border border-line bg-panel/70 px-3 py-1">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-xs font-semibold text-fg-2 [&::-webkit-details-marker]:hidden focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
            <span className="inline-flex items-center gap-2">
              <span>{disclosureLabel}</span>
              {typeof disclosureCount === "number" ? (
                <span className="rounded-md border border-line bg-card px-1.5 py-0.5 font-mono text-[11px] font-semibold text-accent tabular-nums">
                  {disclosureCount}
                </span>
              ) : null}
            </span>
            <ChevronDown
              size={15}
              aria-hidden="true"
              className="shrink-0 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none"
            />
          </summary>
          <div className="grid gap-2 border-t border-line/70 py-3 text-xs leading-relaxed text-fg-2">
            {children}
          </div>
        </details>
      ) : null}
    </section>
  );
}
