/**
 * 6대 축 경쟁사 UI·UX 디자인 비교 + 비교·검수·조명·리듬 7대 구현 쇼케이스 섹션.
 *
 * - Calm / Spectrum Atelier 표면 계층(`bg-panel`, `bg-card`, `border-line`)과
 *   5대 도메인 OKLCH 안료(`--spectrum-pigment-*`)를 적용하고 보라/네온 슬롭·raw hex를 배제한다.
 * - 데스크톱은 접근성 `<table>`, 모바일(`md:hidden`)은 가로 넘침 없는 스택 카드로 렌더링한다.
 * - 영문(`en`) 로케일 전환 시 모든 UI·배지·aria 라벨에 한글이 0자임을 보장한다.
 */

import {
  Activity,
  ArrowRight,
  Box,
  CheckCircle2,
  Clock,
  Columns3,
  FileCode2,
  GitCompareArrows,
  Layers,
  MapPin,
  ShieldCheck,
  SlidersHorizontal,
  SunMedium,
} from "lucide-react";
import { useId, useRef, useState, type KeyboardEvent, type ReactElement } from "react";

import {
  UI_UX_SEVEN_CAPABILITIES,
  UI_UX_SIX_AXIS_ROWS,
  UI_UX_STATUS_LABELS,
  pickUiUxText,
  type UiUxCapabilityId,
  type UiUxComparisonTabId,
  type UiUxLocale,
  type UiUxSpectrumDomain,
  type UiUxStatus,
} from "./ui-ux-design-comparison-data";

import { cn } from "@/shared/lib/utils";
import Link from "@/shared/navigation/router-link";

export interface UiUxDesignComparisonSectionProps {
  readonly locale?: UiUxLocale;
  readonly className?: string;
}

const SECTION_COPY = {
  ko: {
    eyebrow: "UI·UX DESIGN ARCHITECTURE & VISUAL QA BENCHMARK",
    title: "UI/UX 6대 축 경쟁사 비교 · 시각 검수·조명·리듬 7대 구현",
    subtitle:
      "단순 기능 나열이 아니라 창작자가 캔버스에서 매일 마주하는 화면 정갈함, 로컬 우선 안정성, 60컷 조명 일관성, 시각 검수 자동화, 소싱 동선을 사실 기준으로 대조했습니다.",
    tablistAria: "UI/UX 비교 및 7대 구현 전환 탭",
    tabSixAxis: "UI/UX 6대 축 비교",
    tabSevenCapabilities: "비교·검수 · 조명 · 리듬 7대 구현",
    honestyLead: "정직성 분리 원칙",
    honestyBody:
      "실제 코드로 동작하는 항목(현재 구현)과 연동·확장 중인 항목(구현 · 확장 중), 로드맵(향후 목표)을 구분하며 경쟁 도구가 앞서는 강점도 함께 적습니다.",
    tableCaption: "ToonStudio와 주요 경쟁 도구의 UI/UX 6대 축 비교표",
    colAxis: "비교 축 · 대상 도구",
    colToonStudio: "ToonStudio UI/UX 설계",
    colPeer: "경쟁 도구 방식 · 타사 강점",
    colBoundary: "현재 vs 목표 · 코드 근거",
    peerStrengthLabel: "경쟁 도구 강점",
    currentBoundaryLabel: "구현 경계",
    evidenceLabel: "검증 경로",
    capabilityCurrentLabel: "현재 구현",
    capabilityTargetLabel: "향후 목표",
    moduleLabel: "핵심 모듈",
  },
  en: {
    eyebrow: "UI/UX DESIGN ARCHITECTURE & VISUAL QA BENCHMARK",
    title: "6-Axis UI/UX Competitor Matrix & 7 QA, Lighting & Calm UX Capabilities",
    subtitle:
      "Compares daily creator ergonomics—canvas purity, local-first durability, 60-cut lighting DNA, visual QA heatmaps, and sourcing flow—with candid competitor strengths and repo paths.",
    tablistAria: "Switch between 6-axis UI/UX matrix and 7 QA/lighting capabilities",
    tabSixAxis: "6-Axis UI/UX Matrix",
    tabSevenCapabilities: "7 QA, Lighting & Calm UX Capabilities",
    honestyLead: "Candid status separation",
    honestyBody:
      "Distinguishes live repository modules (Current), active integrations (Current + Expanding), and roadmap items (Target) while crediting competitor strengths.",
    tableCaption: "Six-axis UI/UX comparison between ToonStudio and peer creative tools",
    colAxis: "Axis & Peer Tools",
    colToonStudio: "ToonStudio UI/UX Design",
    colPeer: "Peer Pattern & Rival Edge",
    colBoundary: "Current vs Target · Code Ref",
    peerStrengthLabel: "Peer Edge",
    currentBoundaryLabel: "Current vs Target",
    evidenceLabel: "Verified Repo Paths",
    capabilityCurrentLabel: "Current",
    capabilityTargetLabel: "Target",
    moduleLabel: "Core Module",
  },
} as const;

const FOCUS_RING =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

function pigmentVars(domain: UiUxSpectrumDomain): {
  readonly ink: string;
  readonly soft: string;
  readonly border: string;
} {
  return {
    ink: `var(--spectrum-pigment-${domain}, var(--color-accent))`,
    soft: `var(--spectrum-pigment-${domain}-soft, var(--color-accent-soft))`,
    border: `var(--spectrum-pigment-${domain}-border, var(--color-line-strong))`,
  };
}

function StatusPill({
  status,
  locale,
}: {
  readonly status: UiUxStatus;
  readonly locale: UiUxLocale;
}): ReactElement {
  const label = pickUiUxText(UI_UX_STATUS_LABELS[status], locale);
  const toneClass =
    status === "current"
      ? "border-good/40 bg-good/10 text-good"
      : status === "partial"
        ? "border-cool/40 bg-cool/10 text-cool"
        : "border-line bg-raised text-fg-2";

  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[11px] font-bold tabular-nums",
        toneClass,
      )}
    >
      {status === "current" ? (
        <CheckCircle2 size={12} aria-hidden="true" />
      ) : (
        <Clock size={12} aria-hidden="true" />
      )}
      <span>{label}</span>
    </span>
  );
}

function CapabilityIcon({ id }: { readonly id: UiUxCapabilityId }): ReactElement {
  switch (id) {
    case "pixel-sobel-dual-diff":
      return <GitCompareArrows size={18} aria-hidden="true" />;
    case "four-axis-qa-trial-receipt":
      return <ShieldCheck size={18} aria-hidden="true" />;
    case "reader-rhythm-heartbeat":
      return <Activity size={18} aria-hidden="true" />;
    case "lighting-dna-lookbook":
      return <SunMedium size={18} aria-hidden="true" />;
    case "context-strip-jewel-wheel":
      return <SlidersHorizontal size={18} aria-hidden="true" />;
    case "three-d-ink-reprojection":
      return <Box size={18} aria-hidden="true" />;
    case "subway-radar-plaza-warp":
      return <MapPin size={18} aria-hidden="true" />;
  }
}

export function UiUxDesignComparisonSection(
  props: UiUxDesignComparisonSectionProps,
): ReactElement {
  const locale: UiUxLocale = props.locale === "en" ? "en" : "ko";
  const className = props.className ?? "";
  const copy = SECTION_COPY[locale];
  const uid = useId();
  const [activeTab, setActiveTab] = useState<UiUxComparisonTabId>("six-axis");
  const tabRefs = useRef<Partial<Record<UiUxComparisonTabId, HTMLButtonElement | null>>>({});

  const tabs: readonly {
    readonly id: UiUxComparisonTabId;
    readonly label: string;
    readonly icon: ReactElement;
  }[] = [
    {
      id: "six-axis",
      label: copy.tabSixAxis,
      icon: <Columns3 size={15} aria-hidden="true" />,
    },
    {
      id: "seven-capabilities",
      label: copy.tabSevenCapabilities,
      icon: <Layers size={15} aria-hidden="true" />,
    },
  ];

  const handleTabKeyDown = (
    event: KeyboardEvent<HTMLButtonElement>,
    index: number,
  ): void => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    let nextIndex: number | null = null;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") {
      nextIndex = (index + 1) % tabs.length;
    } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
      nextIndex = (index - 1 + tabs.length) % tabs.length;
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = tabs.length - 1;
    }
    if (nextIndex === null) return;
    event.preventDefault();
    const target = tabs[nextIndex];
    if (!target) return;
    setActiveTab(target.id);
    tabRefs.current[target.id]?.focus();
  };

  return (
    <section
      data-testid="uiux-design-comparison-section"
      aria-labelledby={`${uid}-heading`}
      className={cn(
        "rounded-[2rem] border border-line/80 bg-panel p-5 text-fg shadow-sm [word-break:keep-all] sm:p-7",
        className,
      )}
    >
      <div className="spectrum-editorial-hairline mb-5 rounded-full" aria-hidden="true" />

      <header className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-3xl space-y-2">
            <p className="inline-flex items-center gap-2 font-display text-xs font-bold tracking-[0.12em] text-accent uppercase">
              <Columns3 size={14} aria-hidden="true" />
              <span>{copy.eyebrow}</span>
            </p>
            <h2
              id={`${uid}-heading`}
              className="text-xl font-black tracking-tight text-fg [text-wrap:balance] sm:text-2xl lg:text-3xl"
            >
              {copy.title}
            </h2>
            <p className="text-sm leading-6 text-fg-2">{copy.subtitle}</p>
          </div>
        </div>

        <div className="flex items-start gap-2.5 rounded-2xl border border-line/75 bg-card/85 px-4 py-3 text-xs leading-5 text-fg-2">
          <ShieldCheck size={16} className="mt-0.5 shrink-0 text-accent" aria-hidden="true" />
          <p>
            <strong className="font-bold text-fg">{copy.honestyLead}: </strong>
            <span>{copy.honestyBody}</span>
          </p>
        </div>

        <div
          role="tablist"
          aria-label={copy.tablistAria}
          className="inline-flex w-full flex-wrap gap-2 rounded-2xl border border-line/80 bg-raised/70 p-1.5 sm:w-auto"
        >
          {tabs.map((tab, index) => {
            const isSelected = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                ref={(node) => {
                  tabRefs.current[tab.id] = node;
                }}
                id={`${uid}-tab-${tab.id}`}
                type="button"
                role="tab"
                tabIndex={isSelected ? 0 : -1}
                aria-selected={isSelected}
                aria-controls={`${uid}-panel-${tab.id}`}
                data-testid={`uiux-compare-tab-${tab.id}`}
                onClick={() => setActiveTab(tab.id)}
                onKeyDown={(event) => handleTabKeyDown(event, index)}
                className={cn(
                  "inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl border px-4 py-2 text-xs font-bold transition-[background-color,border-color,color,transform] duration-150 enabled:active:scale-[0.98] motion-reduce:transform-none motion-reduce:transition-none sm:flex-initial sm:text-sm",
                  FOCUS_RING,
                  isSelected
                    ? "border-accent bg-accent text-on-accent shadow-sm"
                    : "border-transparent bg-card text-fg-2 hover:border-line-strong hover:text-fg",
                )}
              >
                {tab.icon}
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </header>

      {activeTab === "six-axis" ? (
        <div
          role="tabpanel"
          id={`${uid}-panel-six-axis`}
          aria-labelledby={`${uid}-tab-six-axis`}
          data-testid="uiux-compare-panel-six-axis"
          className="mt-6 space-y-4"
        >
          {/* 데스크톱 접근성 비교표 */}
          <div className="hidden overflow-x-auto rounded-2xl border border-line bg-card md:block">
            <table
              data-testid="uiux-six-axis-table"
              className="w-full min-w-[46rem] border-collapse text-left text-xs leading-5"
            >
              <caption className="sr-only">{copy.tableCaption}</caption>
              <thead>
                <tr className="border-b border-line bg-raised/75 text-fg">
                  <th scope="col" className="w-[22%] px-4 py-3.5 font-bold">
                    {copy.colAxis}
                  </th>
                  <th scope="col" className="w-[28%] px-4 py-3.5 font-bold text-accent">
                    {copy.colToonStudio}
                  </th>
                  <th scope="col" className="w-[27%] px-4 py-3.5 font-bold">
                    {copy.colPeer}
                  </th>
                  <th scope="col" className="w-[23%] px-4 py-3.5 font-bold">
                    {copy.colBoundary}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line/70">
                {UI_UX_SIX_AXIS_ROWS.map((row) => {
                  const pigment = pigmentVars(row.pigmentDomain);
                  return (
                    <tr
                      key={row.id}
                      data-testid={`uiux-axis-row-${row.id}`}
                      data-spectrum-domain={row.pigmentDomain}
                      className="align-top transition-colors hover:bg-panel/60 motion-reduce:transition-none"
                    >
                      <th
                        scope="row"
                        className="px-4 py-4 font-normal"
                        style={{ borderInlineStart: `3px solid ${pigment.ink}` }}
                      >
                        <div className="space-y-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className="inline-flex items-center rounded-full border px-2 py-0.5 font-mono text-[11px] font-bold tabular-nums"
                              style={{
                                borderColor: pigment.border,
                                backgroundColor: pigment.soft,
                                color: pigment.ink,
                              }}
                            >
                              0{row.order}
                            </span>
                            <StatusPill status={row.status} locale={locale} />
                          </div>
                          <p className="text-sm font-black text-fg">
                            {pickUiUxText(row.axisLabel, locale)}
                          </p>
                          <p className="inline-block rounded-lg border border-line/75 bg-panel px-2 py-1 text-[11px] font-semibold text-fg-2">
                            vs {pickUiUxText(row.peerTools, locale)}
                          </p>
                        </div>
                      </th>
                      <td className="px-4 py-4">
                        <p className="text-sm font-bold text-fg">
                          {pickUiUxText(row.toonstudioHeadline, locale)}
                        </p>
                        <p className="mt-1.5 leading-6 text-fg-2">
                          {pickUiUxText(row.toonstudioDetail, locale)}
                        </p>
                      </td>
                      <td className="px-4 py-4">
                        <p className="font-bold text-fg">
                          {pickUiUxText(row.peerPatternHeadline, locale)}
                        </p>
                        <p className="mt-1.5 leading-6 text-fg-2">
                          {pickUiUxText(row.peerPatternDetail, locale)}
                        </p>
                        <p className="mt-2 rounded-xl border border-line/65 bg-panel/80 px-2.5 py-2 text-[11px] leading-5 text-fg-2">
                          <strong className="font-bold text-fg">{copy.peerStrengthLabel}: </strong>
                          {pickUiUxText(row.candidPeerStrength, locale)}
                        </p>
                      </td>
                      <td className="px-4 py-4">
                        <p className="text-[11px] leading-5 text-fg-2">
                          {pickUiUxText(row.boundaryNote, locale)}
                        </p>
                        <ul className="mt-2 space-y-1">
                          {row.verifiedEvidencePaths.map((repoPath) => (
                            <li
                              key={repoPath}
                              className="break-all rounded bg-panel px-1.5 py-0.5 font-mono text-[10px] text-fg-3"
                            >
                              {repoPath}
                            </li>
                          ))}
                        </ul>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* 모바일(<768px) 가로 넘침 0px 스택 카드 */}
          <div
            data-testid="uiux-six-axis-mobile-cards"
            className="grid gap-3.5 md:hidden"
          >
            {UI_UX_SIX_AXIS_ROWS.map((row) => {
              const pigment = pigmentVars(row.pigmentDomain);
              return (
                <article
                  key={row.id}
                  data-testid={`uiux-axis-mobile-card-${row.id}`}
                  data-spectrum-domain={row.pigmentDomain}
                  className="spectrum-gallery-frame min-w-0 space-y-3 rounded-2xl border bg-card p-4"
                  style={{ borderColor: pigment.border }}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span
                      className="inline-flex items-center rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-bold tabular-nums"
                      style={{
                        borderColor: pigment.border,
                        backgroundColor: pigment.soft,
                        color: pigment.ink,
                      }}
                    >
                      0{row.order} · vs {pickUiUxText(row.peerTools, locale)}
                    </span>
                    <StatusPill status={row.status} locale={locale} />
                  </div>

                  <h3 className="text-base font-black text-fg">
                    {pickUiUxText(row.axisLabel, locale)}
                  </h3>

                  <div className="space-y-1.5 rounded-xl border border-line/70 bg-panel/80 p-3">
                    <p className="text-xs font-bold text-accent">ToonStudio</p>
                    <p className="text-sm font-bold text-fg">
                      {pickUiUxText(row.toonstudioHeadline, locale)}
                    </p>
                    <p className="text-xs leading-5 text-fg-2">
                      {pickUiUxText(row.toonstudioDetail, locale)}
                    </p>
                  </div>

                  <div className="space-y-1.5 rounded-xl border border-line/70 bg-raised/55 p-3">
                    <p className="text-xs font-bold text-fg">
                      {pickUiUxText(row.peerPatternHeadline, locale)}
                    </p>
                    <p className="text-xs leading-5 text-fg-2">
                      {pickUiUxText(row.peerPatternDetail, locale)}
                    </p>
                    <p className="text-[11px] leading-5 text-fg-2">
                      <strong className="font-bold text-fg">{copy.peerStrengthLabel}: </strong>
                      {pickUiUxText(row.candidPeerStrength, locale)}
                    </p>
                  </div>

                  <div className="space-y-1.5 border-t border-line/65 pt-2.5 text-[11px]">
                    <p className="leading-5 text-fg-2">
                      <strong className="font-bold text-fg">{copy.currentBoundaryLabel}: </strong>
                      {pickUiUxText(row.boundaryNote, locale)}
                    </p>
                    <ul className="space-y-1">
                      {row.verifiedEvidencePaths.map((repoPath) => (
                        <li
                          key={repoPath}
                          className="rounded bg-panel px-2 py-0.5 font-mono text-[10px] [overflow-wrap:anywhere] text-fg-3"
                        >
                          {repoPath}
                        </li>
                      ))}
                    </ul>
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      ) : (
        <div
          role="tabpanel"
          id={`${uid}-panel-seven-capabilities`}
          aria-labelledby={`${uid}-tab-seven-capabilities`}
          data-testid="uiux-compare-panel-seven-capabilities"
          className="mt-6"
        >
          <div
            data-testid="uiux-seven-capabilities-grid"
            className="grid gap-4 md:grid-cols-2"
          >
            {UI_UX_SEVEN_CAPABILITIES.map((card, index) => {
              const pigment = pigmentVars(card.pigmentDomain);
              const isFullSpanFooter = index === UI_UX_SEVEN_CAPABILITIES.length - 1;
              return (
                <article
                  key={card.id}
                  data-testid={`uiux-capability-card-${card.id}`}
                  data-spectrum-domain={card.pigmentDomain}
                  className={cn(
                    "spectrum-gallery-frame flex min-w-0 flex-col justify-between gap-4 rounded-3xl border bg-card p-5 transition-[border-color,transform] duration-150 hover:-translate-y-0.5 motion-reduce:transform-none motion-reduce:transition-none",
                    isFullSpanFooter && "md:col-span-2",
                  )}
                  style={{ borderColor: pigment.border }}
                >
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span
                          className="grid size-10 shrink-0 place-items-center rounded-2xl border"
                          style={{
                            borderColor: pigment.border,
                            backgroundColor: pigment.soft,
                            color: pigment.ink,
                          }}
                        >
                          <CapabilityIcon id={card.id} />
                        </span>
                        <div className="min-w-0">
                          <span className="font-mono text-[11px] font-bold tabular-nums text-fg-3">
                            0{card.order}
                          </span>
                          <p
                            className="text-xs font-bold"
                            style={{ color: pigment.ink }}
                          >
                            {pickUiUxText(card.categoryBadge, locale)}
                          </p>
                        </div>
                      </div>
                      <StatusPill status={card.status} locale={locale} />
                    </div>

                    <div>
                      <h3 className="text-base font-black leading-snug text-fg sm:text-lg">
                        {pickUiUxText(card.title, locale)}
                      </h3>
                      <p className="mt-1.5 text-xs leading-6 text-fg-2 sm:text-sm">
                        {pickUiUxText(card.summary, locale)}
                      </p>
                    </div>

                    <div className="grid gap-2 rounded-2xl border border-line/70 bg-panel/80 p-3 text-xs leading-5">
                      <p className="text-fg-2">
                        <strong className="font-bold text-good">
                          {copy.capabilityCurrentLabel}:{" "}
                        </strong>
                        {pickUiUxText(card.currentScope, locale)}
                      </p>
                      <p className="text-fg-2">
                        <strong className="font-bold text-cool">
                          {copy.capabilityTargetLabel}:{" "}
                        </strong>
                        {pickUiUxText(card.targetScope, locale)}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line/65 pt-3.5">
                    <span className="inline-flex min-w-0 items-center gap-1.5 rounded-lg border border-line/75 bg-panel px-2.5 py-1 font-mono text-[11px] [overflow-wrap:anywhere] text-fg-3">
                      <FileCode2 size={12} className="shrink-0" aria-hidden="true" />
                      <span className="sr-only">{copy.moduleLabel}: </span>
                      <span>{card.moduleRef}</span>
                    </span>

                    <Link
                      href={card.routeHref}
                      data-testid={`uiux-capability-link-${card.id}`}
                      className={cn(
                        "inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl bg-accent px-4 py-2 text-xs font-bold text-on-accent transition-[background-color,transform] duration-150 hover:bg-accent-2 enabled:active:scale-[0.98] motion-reduce:transform-none motion-reduce:transition-none",
                        FOCUS_RING,
                      )}
                    >
                      <span>{pickUiUxText(card.ctaLabel, locale)}</span>
                      <ArrowRight size={14} aria-hidden="true" />
                    </Link>
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
