import { CheckCircle2, PackageCheck, Smartphone } from "lucide-react";
import type { CSSProperties } from "react";

import { cn } from "@/shared/lib/utils";

import type { StudioProjectFormat } from "../project/project-definition";
import type { StudioProjectFormatProfile, StudioProjectFormatVisual as StudioProjectFormatVisualKind } from "../project/project-format-catalog";

type FormatPigmentDomain = "draw" | "character" | "market" | "3d";

const FORMAT_PIGMENT_DOMAIN: Readonly<Record<StudioProjectFormat, FormatPigmentDomain>> = {
  "vertical-webtoon": "draw",
  cuttoon: "character",
  "page-comic": "draw",
  "motion-toon": "market",
  illustration: "3d",
};

const FORMAT_PIGMENT_VAR: Readonly<Record<StudioProjectFormat, string>> = {
  "vertical-webtoon": "var(--spectrum-pigment-draw, var(--color-accent))",
  cuttoon: "var(--spectrum-pigment-character, var(--color-accent-2, var(--color-accent)))",
  "page-comic": "var(--spectrum-pigment-draw, var(--color-accent))",
  "motion-toon": "var(--spectrum-pigment-market, var(--color-good, var(--color-accent)))",
  illustration: "var(--spectrum-pigment-3d, var(--color-cool, var(--color-accent)))",
};

function formatPigmentStyle(formatId: StudioProjectFormat): CSSProperties {
  return { "--format-pigment": FORMAT_PIGMENT_VAR[formatId] } as CSSProperties;
}

function VisualFrame({ visual }: { readonly visual: StudioProjectFormatVisualKind }) {
  if (visual === "vertical-scroll") {
    return (
      <div
        className="studio-format-frame mx-auto flex h-36 w-20 flex-col gap-1.5 rounded-[1.1rem] border-2 p-2 shadow-sm"
        aria-hidden="true"
      >
        <span className="mx-auto h-1 w-6 rounded-full bg-line-strong" />
        <span className="relative h-8 overflow-hidden rounded-md border border-line bg-card">
          <i className="studio-format-frame-chip absolute right-1.5 top-1 h-2 w-6 rounded-full" />
        </span>
        <span className="relative h-12 overflow-hidden rounded-md border border-line bg-panel">
          <i className="studio-format-frame-chip absolute bottom-1.5 left-1.5 h-2 w-8 rounded-full" />
        </span>
        <span className="h-6 rounded-md border border-line bg-raised" />
      </div>
    );
  }
  if (visual === "card-sequence") {
    return (
      <div className="grid h-36 grid-cols-2 gap-2 p-2" aria-hidden="true">
        {[1, 2, 3, 4].map((number) => (
          <span
            key={number}
            className="studio-format-frame relative overflow-hidden rounded-lg border border-line-strong shadow-sm"
          >
            <span className="studio-format-frame-badge absolute left-1.5 top-1.5 grid size-5 place-items-center rounded-full text-xs font-semibold leading-none tabular-nums">
              {number}
            </span>
            <span className="absolute inset-x-2 bottom-2 h-2 rounded bg-card" />
          </span>
        ))}
      </div>
    );
  }
  if (visual === "page-spread") {
    return (
      <div className="flex h-36 items-center justify-center gap-1.5 p-2" aria-hidden="true">
        {["left", "right"].map((side) => (
          <span
            key={side}
            className="relative h-28 w-20 rounded-md border border-line-strong bg-card p-2 shadow-sm"
          >
            <span className="studio-format-frame-chip block h-10 rounded border border-line" />
            <span className="mt-2 block h-4 rounded border border-line bg-panel" />
            <span className="mt-2 block h-8 rounded border border-line bg-raised" />
            <span className={cn("absolute inset-y-1 w-px bg-line", side === "left" ? "right-1" : "left-1")} />
          </span>
        ))}
      </div>
    );
  }
  if (visual === "timeline") {
    return (
      <div className="flex h-36 flex-col gap-2 p-2" aria-hidden="true">
        <span className="grid flex-1 place-items-center rounded-lg border border-line-strong bg-canvas">
          <span className="studio-format-frame-play grid size-10 place-items-center rounded-full border border-line bg-card text-xs font-semibold">
            ▶
          </span>
        </span>
        <span className="space-y-1 rounded-md border border-line bg-card p-1.5">
          <span className="flex gap-1"><i className="studio-format-frame-chip h-2 w-8 rounded" /><i className="h-2 flex-1 rounded bg-raised" /></span>
          <span className="flex gap-1"><i className="h-2 w-12 rounded bg-raised" /><i className="h-2 flex-1 rounded bg-panel" /></span>
          <span className="flex gap-1"><i className="h-2 w-6 rounded bg-raised" /><i className="studio-format-frame-chip h-2 flex-1 rounded" /></span>
        </span>
      </div>
    );
  }
  return (
    <div className="grid h-36 grid-cols-[1fr_3.5rem] gap-2 p-2" aria-hidden="true">
      <span className="relative rounded-lg border border-line-strong bg-canvas shadow-inner">
        <span className="studio-format-frame-orb absolute inset-[16%] rounded-full border-2" />
      </span>
      <span className="space-y-2 rounded-lg border border-line bg-card p-2">
        <i className="studio-format-frame-chip block h-5 rounded" />
        <i className="block h-5 rounded bg-panel" />
        <i className="block h-5 rounded bg-raised" />
        <i className="block h-5 rounded bg-panel" />
      </span>
    </div>
  );
}

export function StudioProjectFormatVisual({
  profile,
  active = false,
  className,
}: {
  readonly profile: StudioProjectFormatProfile;
  readonly active?: boolean;
  readonly className?: string;
}) {
  return (
    <div
      style={formatPigmentStyle(profile.id)}
      className={cn(
        "studio-format-visual-surface overflow-hidden rounded-xl border bg-panel/55 transition-colors",
        active ? "is-active" : "border-line",
        className,
      )}
      data-studio-format-visual={profile.id}
      data-format-pigment={FORMAT_PIGMENT_DOMAIN[profile.id]}
    >
      <VisualFrame visual={profile.visual} />
    </div>
  );
}

export function StudioProjectFormatPreview({
  profile,
  locale,
}: {
  readonly profile: StudioProjectFormatProfile;
  readonly locale: "ko" | "en";
}) {
  const hierarchy = locale === "ko" ? profile.hierarchyKo : profile.hierarchyEn;
  const workflow = locale === "ko" ? profile.workflowKo : profile.workflowEn;
  const checks = locale === "ko" ? profile.checksKo : profile.checksEn;
  const outputs = locale === "ko" ? profile.outputsKo : profile.outputsEn;

  return (
    <section
      style={formatPigmentStyle(profile.id)}
      className="studio-format-preview-card overflow-hidden rounded-2xl border border-line bg-panel/45"
      data-studio-format-preview={profile.id}
      data-format-pigment={FORMAT_PIGMENT_DOMAIN[profile.id]}
    >
      <div className="grid gap-4 p-4 sm:grid-cols-[11rem_minmax(0,1fr)] sm:p-5">
        <StudioProjectFormatVisual profile={profile} active className="min-h-40" />
        <div className="min-w-0">
          <p className="studio-format-preview-eyebrow inline-flex items-center gap-1.5 text-xs font-semibold tracking-wide">
            <Smartphone size={13} aria-hidden="true" />
            {locale === "ko" ? "독자 화면 미리보기 · 선택한 결과물" : "Reader screen preview · Selected outcome"}
          </p>
          <h3 className="mt-1 text-lg font-semibold text-fg [word-break:keep-all]">
            {locale === "ko" ? profile.titleKo : profile.titleEn}
          </h3>
          <p className="mt-1 text-sm leading-6 text-fg-2 [word-break:keep-all]">
            {locale === "ko" ? profile.descriptionKo : profile.descriptionEn}
          </p>

          <div className="mt-3">
            <p className="text-xs font-semibold tracking-wide text-fg-2">
              {locale === "ko" ? "작품 구조" : "Content structure"}
            </p>
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              {hierarchy.map((item, index) => (
                <span key={item} className="contents">
                  <span className="rounded-full border border-line bg-card px-2.5 py-1 text-xs font-semibold text-fg-2">{item}</span>
                  {index < hierarchy.length - 1 ? <span className="text-xs text-accent">›</span> : null}
                </span>
              ))}
            </div>
          </div>

          <div className="mt-3">
            <p className="text-xs font-semibold tracking-wide text-fg-2">
              {locale === "ko" ? "제작 흐름" : "Production flow"}
            </p>
            <p className="mt-1.5 text-xs leading-5 text-fg-2">{workflow.join(" → ")}</p>
          </div>
        </div>
      </div>

      <div className="grid gap-3 border-t border-line bg-card/55 p-4 sm:grid-cols-2">
        <div>
          <p className="flex items-center gap-1.5 text-xs font-semibold text-fg-2">
            <CheckCircle2 size={14} className="text-accent" aria-hidden="true" />
            {locale === "ko" ? "형식별 자동 검사" : "Format-specific checks"}
          </p>
          <p className="mt-1.5 text-xs leading-5 text-fg-2">{checks.join(" · ")}</p>
        </div>
        <div>
          <p className="flex items-center gap-1.5 text-xs font-semibold text-fg-2">
            <PackageCheck size={14} className="text-accent" aria-hidden="true" />
            {locale === "ko" ? "최종 출력" : "Final outputs"}
          </p>
          <p className="mt-1.5 text-xs leading-5 text-fg-2">{outputs.join(" · ")}</p>
        </div>
      </div>
    </section>
  );
}
