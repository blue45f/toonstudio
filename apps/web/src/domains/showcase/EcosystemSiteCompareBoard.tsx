/**
 * 5개 영역 · 25개 검증 벤치마킹 사이트 필터형 비교 보드 컴포넌트.
 *
 * - 영역 필터(전체 / 드로잉·3D 데스크톱 / 웹툰 특화 SaaS / 가상 오피스·협업 / 3D 모델링·AI 에셋 / P2P·원격 GPU)
 * - 구현 상태 필터(전체 / 현재 구현 / 전환·확장 중 / 향후 목표)
 * - 검증된 공식 도메인 URL 외부 링크 + 타사 강점·웹툰 공백·ToonStudio 대응 카드
 * - `/about/technology/infrastructure`, `/devices`, `/about/technology/guides` 교차 이동 링크
 */

import { ArrowRight, ExternalLink, ShieldCheck } from "lucide-react";
import { useState, type ReactElement } from "react";

import type { BilingualText } from "./competitor-benchmark-data";
import {
  ECOSYSTEM_CATEGORIES,
  ECOSYSTEM_STATUS_LABELS,
  getEcosystemSiteDisplayName,
  getSitesByCategory,
  type EcosystemSiteCategoryId,
  type EcosystemStatusKind,
  type ToonStudioDeliveryStatus,
} from "./ecosystem-benchmark-data";

import { cn } from "@/shared/lib/utils";
import Link from "@/shared/navigation/router-link";

const BOARD_COPY = {
  ko: {
    title: "5개 영역 · 25개 검증 벤치마킹 사이트 정직 비교 보드",
    note: "검증된 공식 도메인 URL, 타사 강점(정직 인정), 웹툰 제작 시 공백, ToonStudio 구현 상태를 분리해 기록합니다.",
    categoryAria: "벤치마킹 사이트 영역 필터",
    statusAria: "ToonStudio 구현 상태 필터",
    statusAll: "전체 상태",
    rivalLabel: "타사 강점 (정직 인정)",
    gapLabel: "웹툰 제작 시 공백",
    tsLabel: "ToonStudio 대응 현황",
    evidenceLabel: "참조 코드",
    visitLabel: "공식 사이트 (새 창에서 열림)",
    radarAction: "레이더 중첩",
    linksTitle: "관련 기술 아키텍처·기기·가이드 바로가기",
    linkInfra: "인프라·비용 설계",
    linkDevices: "보조 기기 허브 (/devices)",
    linkGuides: "엔지니어링 적용 가이드",
  },
  en: {
    title: "5 Domains · 25 Verified Benchmark Sites Comparison Board",
    note: "Each card separates verified official domain URL, candid competitor strength, webtoon production gap and ToonStudio implementation status.",
    categoryAria: "Filter benchmark sites by domain category",
    statusAria: "Filter benchmark sites by ToonStudio status",
    statusAll: "All Statuses",
    rivalLabel: "Competitor Strength (Candid)",
    gapLabel: "Webtoon Production Gap",
    tsLabel: "ToonStudio Response",
    evidenceLabel: "Repo reference",
    visitLabel: "Official site (opens in a new tab)",
    radarAction: "Radar Overlay",
    linksTitle: "Continue to Infrastructure, Devices & Engineering Guides",
    linkInfra: "Infrastructure & Cost Architecture",
    linkDevices: "Multi-Device Hub (/devices)",
    linkGuides: "Engineering Guides",
  },
} as const;

function pick(text: BilingualText, locale: "ko" | "en"): string {
  return locale === "en" ? text.en : text.ko;
}

function badgeClass(status: EcosystemStatusKind): string {
  if (status === "current") return "eb-badge eb-badge-current";
  if (status === "in-progress") return "eb-badge eb-badge-in-progress";
  if (status === "competitor-strength") return "eb-badge eb-badge-competitor-strength";
  return "eb-badge eb-badge-target";
}

function badgeGlyph(status: EcosystemStatusKind): string {
  if (status === "current") return "●";
  if (status === "in-progress") return "◐";
  if (status === "competitor-strength") return "★";
  return "◎";
}

export function EcosystemSiteBoardView(props: {
  readonly locale: "ko" | "en";
  readonly categoryId: EcosystemSiteCategoryId;
  readonly onSelectCategory: (id: EcosystemSiteCategoryId) => void;
  readonly onInspectInRadar: (siteId: string) => void;
}): ReactElement {
  const { locale, categoryId, onSelectCategory, onInspectInRadar } = props;
  const copy = BOARD_COPY[locale];
  const [statusFilter, setStatusFilter] = useState<"all" | ToonStudioDeliveryStatus>("all");

  const categorySites = getSitesByCategory(categoryId);
  const visibleSites =
    statusFilter === "all"
      ? categorySites
      : categorySites.filter((entry) => entry.toonstudioStatus === statusFilter);

  return (
    <div data-testid="ecosystem-board-view" className="space-y-5">
      <div className="space-y-1.5">
        <h3 className="eb-ink text-lg font-bold tracking-tight sm:text-xl">{copy.title}</h3>
        <p className="eb-muted text-xs leading-6 sm:text-sm">{copy.note}</p>
      </div>

      {/* 영역 필터 + 구현 상태 필터 */}
      <div className="eb-linen rounded-2xl p-3.5 space-y-3">
        <div className="flex flex-wrap gap-2" role="group" aria-label={copy.categoryAria}>
          {ECOSYSTEM_CATEGORIES.map((category) => {
            const count = getSitesByCategory(category.id).length;
            const isSelected = category.id === categoryId;
            return (
              <button
                key={category.id}
                type="button"
                data-testid={`ecosystem-category-${category.id}`}
                aria-pressed={isSelected}
                onClick={() => onSelectCategory(category.id)}
                className={cn(
                  "eb-interactive min-h-11 rounded-lg px-3 py-2 text-xs font-bold motion-safe:enabled:active:scale-[0.98] motion-reduce:active:scale-100",
                  isSelected ? "eb-tab-active" : "eb-chip",
                )}
              >
                {pick(category.label, locale)}{" "}
                <span className="tabular-nums opacity-85">({count})</span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap gap-2 border-t eb-divider pt-3" role="group" aria-label={copy.statusAria}>
          {(["all", "current", "in-progress", "target"] as const).map((status) => {
            const isSelected = statusFilter === status;
            const label =
              status === "all" ? copy.statusAll : pick(ECOSYSTEM_STATUS_LABELS[status], locale);
            return (
              <button
                key={status}
                type="button"
                data-testid={`ecosystem-status-filter-${status}`}
                aria-pressed={isSelected}
                onClick={() => setStatusFilter(status)}
                className={cn(
                  "eb-interactive min-h-11 rounded-lg px-3 py-1.5 text-xs font-bold",
                  isSelected ? "eb-chip-active" : "eb-chip",
                )}
              >
                {label}
              </button>
            );
          })}
        </div>
      </div>

      {/* 25개 검증 사이트 카드 그리드 */}
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {visibleSites.map((entry) => (
          <article
            key={entry.id}
            data-testid={`ecosystem-site-card-${entry.id}`}
            className="eb-card flex flex-col justify-between gap-3 rounded-2xl p-4 text-xs"
          >
            <div className="space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h4 className="eb-ink text-sm font-bold">{getEcosystemSiteDisplayName(entry, locale)}</h4>
                  <a
                    href={entry.officialUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    data-testid={`ecosystem-site-url-${entry.id}`}
                    className="eb-eyebrow eb-interactive inline-flex min-h-11 items-center gap-1 font-mono text-[11px] font-semibold underline underline-offset-2"
                  >
                    <span>{entry.officialDomain}</span>
                    <ExternalLink size={12} aria-hidden="true" />
                    <span className="sr-only">({copy.visitLabel})</span>
                  </a>
                </div>
                <span className={badgeClass(entry.toonstudioStatus)}>
                  <span aria-hidden="true">{badgeGlyph(entry.toonstudioStatus)}</span>
                  {pick(ECOSYSTEM_STATUS_LABELS[entry.toonstudioStatus], locale)}
                </span>
              </div>

              <div className="space-y-2 leading-5">
                <p className="eb-muted">
                  <strong className="eb-ink">{copy.rivalLabel}: </strong>
                  {pick(entry.competitorStrength, locale)}
                </p>
                <p className="eb-muted">
                  <strong className="eb-ink">{copy.gapLabel}: </strong>
                  {pick(entry.webtoonGap, locale)}
                </p>
                <p className="eb-muted">
                  <strong className="eb-eyebrow">{copy.tsLabel}: </strong>
                  {pick(entry.toonstudioResponse, locale)}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t eb-divider pt-3">
              <span className="eb-subtle max-w-[14rem] truncate font-mono text-[10px]" title={entry.evidencePath}>
                {copy.evidenceLabel}: {entry.evidencePath.split("/").pop()}
              </span>
              <button
                type="button"
                data-testid={`ecosystem-compare-in-radar-${entry.id}`}
                onClick={() => onInspectInRadar(entry.id)}
                className="eb-outline-btn eb-interactive inline-flex min-h-11 items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-bold"
              >
                <span>{copy.radarAction}</span>
                <ArrowRight size={12} aria-hidden="true" />
              </button>
            </div>
          </article>
        ))}
      </div>

      {/* 관련 아키텍처·기기·가이드 링크 */}
      <nav
        aria-label={copy.linksTitle}
        className="eb-linen flex flex-wrap items-center justify-between gap-3 rounded-2xl p-4"
      >
        <div className="flex items-center gap-2 text-xs font-bold eb-ink">
          <ShieldCheck size={16} className="eb-eyebrow shrink-0" aria-hidden="true" />
          <span>{copy.linksTitle}</span>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            href="/about/technology/infrastructure"
            data-testid="ecosystem-link-infrastructure"
            className="eb-outline-btn eb-interactive inline-flex min-h-11 items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold"
          >
            <span>{copy.linkInfra}</span>
            <ArrowRight size={13} aria-hidden="true" />
          </Link>
          <Link
            href="/devices"
            data-testid="ecosystem-link-devices"
            className="eb-outline-btn eb-interactive inline-flex min-h-11 items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold"
          >
            <span>{copy.linkDevices}</span>
            <ArrowRight size={13} aria-hidden="true" />
          </Link>
          <Link
            href="/about/technology/guides"
            data-testid="ecosystem-link-guides"
            className="eb-outline-btn eb-interactive inline-flex min-h-11 items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold"
          >
            <span>{copy.linkGuides}</span>
            <ArrowRight size={13} aria-hidden="true" />
          </Link>
        </div>
      </nav>
    </div>
  );
}
