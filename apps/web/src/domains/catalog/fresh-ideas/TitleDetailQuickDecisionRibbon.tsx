/**
 * TitleDetailQuickDecisionRibbon.tsx — /title/:slug 3초 작품 결정 & 페이스 리본.
 *
 * 실제 작품 메타(회차 수·장르·연재 상태·무료 감상처)만을 바탕으로 완독 예상 시간(회당 3분 추정),
 * 추천 읽기 페이스(출퇴근 10분 / 주말 정주행), 1클릭 1화 읽기·3컷 리믹스 브리지를 한눈에 제공한다.
 */

import { ArrowRight, ArrowUpRight, BookOpen, Clapperboard, Clock, Layers } from "lucide-react";
import { useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import type { ThreeCutRemixBlueprint } from "@/shared/lib/title-to-three-cut-remix-bridge";
import type { Title } from "@/shared/lib/types";
import Link from "@/shared/navigation/router-link";

import type { TitleEpisode } from "../title-episodes";
import "./catalog-wave4-fresh-ideas.css";
import {
  buildTitleQuickDecision,
  type TitleReadingPaceId,
} from "./title-detail-decision-model";

export interface TitleDetailQuickDecisionRibbonProps {
  readonly title: Pick<Title, "slug" | "genres" | "status" | "totalEpisodes" | "availability">;
  readonly episodes?: readonly TitleEpisode[];
  readonly showAvailability: boolean;
  readonly firstEpisodeHref: string | null;
  readonly remixBlueprint: ThreeCutRemixBlueprint;
}

export function TitleDetailQuickDecisionRibbon({
  title,
  episodes,
  showAvailability,
  firstEpisodeHref,
  remixBlueprint,
}: TitleDetailQuickDecisionRibbonProps) {
  const bt = useBilingual("TitleDetailQuickDecisionRibbon");
  const paceBtnRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const model = useMemo(
    () =>
      buildTitleQuickDecision({
        title,
        episodes,
        showAvailability,
        firstEpisodeHref,
        remixBlueprint,
      }),
    [title, episodes, showAvailability, firstEpisodeHref, remixBlueprint],
  );

  const [paceOverride, setPaceOverride] = useState<{
    readonly slug: string;
    readonly paceId: TitleReadingPaceId;
  } | null>(null);

  const activePaceId: TitleReadingPaceId =
    paceOverride?.slug === title.slug ? paceOverride.paceId : model.recommendedPaceId;
  const activePlan =
    model.pacePlans.find((plan) => plan.id === activePaceId) ?? model.pacePlans[0];

  const handlePaceKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const total: number = model.pacePlans.length;
    if (total === 0) return;
    let nextIdx: number | null = null;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") nextIdx = (index + 1) % total;
    else if (event.key === "ArrowLeft" || event.key === "ArrowUp") nextIdx = (index - 1 + total) % total;
    else if (event.key === "Home") nextIdx = 0;
    else if (event.key === "End") nextIdx = total - 1;
    if (nextIdx === null) return;
    event.preventDefault();
    const nextPlan = model.pacePlans[nextIdx];
    if (!nextPlan) return;
    setPaceOverride({ slug: title.slug, paceId: nextPlan.id });
    paceBtnRefs.current[nextIdx]?.focus();
  };

  const freeBadgeTone =
    model.freeEntryKind === "free" || model.freeEntryKind === "wait-free"
      ? "border-line-strong bg-raised text-fg-2"
      : "border-line bg-card text-fg-3";

  return (
    <section
      aria-labelledby="title-quick-decision-heading"
      data-testid="title-quick-decision-ribbon"
      style={{ "--w4-spectrum": model.spectrumCss } as CSSProperties}
      className="catalog-w4-card mt-5 p-4 sm:p-5"
    >
      <span aria-hidden="true" className="catalog-w4-spectrum-strip" />

      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        {/* 좌측: 3초 핵심 판단 정보 + 페이스 선택 */}
        <div className="min-w-0 flex-1 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <h2
              id="title-quick-decision-heading"
              className="flex items-center gap-1.5 text-sm font-semibold text-fg [word-break:keep-all]"
            >
              <Clock size={15} strokeWidth={1.6} className="shrink-0 text-accent" aria-hidden="true" />
              {bt("3초 작품 결정 · 읽기 페이스", "3-second read check & pace")}
            </h2>
            <span className="inline-flex items-center rounded-md border border-line bg-card px-2 py-0.5 text-xs font-medium text-fg-2">
              {bt(model.statusBadgeKo, model.statusBadgeEn)}
            </span>
            <span
              data-testid="title-decision-free-badge"
              className={`inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-medium ${freeBadgeTone}`}
            >
              {bt(model.freeEntryLabelKo, model.freeEntryLabelEn)}
            </span>
          </div>

          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <p
              data-testid="title-decision-duration"
              className="text-base font-semibold tabular-nums text-fg [word-break:keep-all]"
            >
              {bt(model.durationLabelKo, model.durationLabelEn)}
            </p>
            <p className="text-xs tabular-nums text-fg-3 [word-break:keep-all]">
              {bt(model.episodeMetaKo, model.episodeMetaEn)}
            </p>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
            <div
              role="group"
              aria-label={bt("추천 읽기 페이스 선택", "Choose reading pace")}
              className="flex flex-wrap items-center gap-2"
            >
              {model.pacePlans.map((plan, idx) => {
                const pressed = plan.id === activePaceId;
                return (
                  <button
                    key={plan.id}
                    ref={(el) => {
                      paceBtnRefs.current[idx] = el;
                    }}
                    type="button"
                    data-testid={`title-pace-option-${plan.id}`}
                    aria-pressed={pressed}
                    onClick={() => setPaceOverride({ slug: title.slug, paceId: plan.id })}
                    onKeyDown={(event) => handlePaceKeyDown(event, idx)}
                    style={{
                      "--w4-tone": plan.id === "commute-10m" ? "var(--color-cool)" : "var(--color-accent)",
                    } as CSSProperties}
                    className="catalog-w4-chip inline-flex min-h-11 items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold [word-break:keep-all]"
                  >
                    <span>{bt(plan.labelKo, plan.labelEn)}</span>
                    {plan.recommended ? (
                      <span className="rounded-md border border-line bg-raised px-1.5 py-0.5 text-xs font-medium text-fg-2">
                        {bt("추천", "Pick")}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>
            <p
              data-testid="title-decision-pace-summary"
              className="text-xs leading-relaxed tabular-nums text-fg-2 [word-break:keep-all]"
            >
              {bt(activePlan.summaryKo, activePlan.summaryEn)}
            </p>
          </div>
        </div>

        {/* 우측: 경량 아웃라인 보조 1화 이동 + 3컷 리믹스 브리지 (히어로 단일 주 CTA와 경쟁하지 않음) */}
        <div className="flex flex-wrap items-center gap-2 lg:shrink-0">
          {model.readFirstAction.kind === "internal" ? (
            <Link
              href={model.readFirstAction.href}
              data-testid="title-decision-read-first"
              className="catalog-w4-action inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-accent/55 bg-accent-soft/65 px-4 py-2 text-xs font-semibold text-accent hover:border-accent hover:bg-accent-soft [word-break:keep-all]"
            >
              <BookOpen size={15} strokeWidth={1.6} aria-hidden="true" />
              {bt(model.readFirstAction.labelKo, model.readFirstAction.labelEn)}
              <ArrowRight size={14} strokeWidth={1.6} aria-hidden="true" />
            </Link>
          ) : model.readFirstAction.kind === "external" ? (
            <a
              href={model.readFirstAction.href}
              target="_blank"
              rel="noopener noreferrer"
              data-testid="title-decision-read-first"
              aria-label={
                model.readFirstAction.platformName
                  ? `${bt(model.readFirstAction.labelKo, model.readFirstAction.labelEn)} (${model.readFirstAction.platformName})`
                  : bt(model.readFirstAction.labelKo, model.readFirstAction.labelEn)
              }
              className="catalog-w4-action inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-accent/55 bg-accent-soft/65 px-4 py-2 text-xs font-semibold text-accent hover:border-accent hover:bg-accent-soft [word-break:keep-all]"
            >
              <BookOpen size={15} strokeWidth={1.6} aria-hidden="true" />
              {bt(model.readFirstAction.labelKo, model.readFirstAction.labelEn)}
              <ArrowUpRight size={14} strokeWidth={1.6} aria-hidden="true" />
            </a>
          ) : (
            <a
              href={model.readFirstAction.href}
              data-testid="title-decision-read-first"
              className="catalog-w4-action inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-accent/55 bg-accent-soft/65 px-4 py-2 text-xs font-semibold text-accent hover:border-accent hover:bg-accent-soft [word-break:keep-all]"
            >
              <Layers size={15} strokeWidth={1.6} aria-hidden="true" />
              {bt(model.readFirstAction.labelKo, model.readFirstAction.labelEn)}
            </a>
          )}

          <Link
            href={model.remixHref}
            data-testid="title-decision-three-cut-remix"
            className="catalog-w4-action inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-line-strong bg-card px-3.5 py-2 text-xs font-semibold text-fg hover:border-accent hover:text-accent [word-break:keep-all]"
          >
            <Clapperboard size={14} strokeWidth={1.6} aria-hidden="true" />
            {bt(model.remixLabelKo, model.remixLabelEn)}
            <ArrowRight size={14} strokeWidth={1.6} aria-hidden="true" />
          </Link>
        </div>
      </div>
    </section>
  );
}
