/**
 * 경쟁사에는 없는 ToonStudio 독자 기술·신기능 전용 페이지 (`/about/technology/exclusive-capabilities`).
 */

import { ArrowRight, Check, CheckCircle2, Compass, Download, FileCode2, Link2, ShieldCheck } from "lucide-react";
import { useEffect, useId, useRef, useState, type ReactElement } from "react";
import { useLocation, useSearchParams } from "react-router-dom";

import type { BilingualText } from "./competitor-benchmark-data";
import {
  ECOSYSTEM_STATUS_LABELS,
  type ToonStudioDeliveryStatus,
} from "./ecosystem-benchmark-data";
import {
  buildExclusiveCapabilitiesCsv,
  downloadExclusiveCapabilitiesCsv,
  parseExclusiveDomainParam,
  parseExclusiveStatusParam,
  type ExclusiveStatusFilter,
} from "./exclusive-capabilities-csv";
import {
  EXCLUSIVE_ARCHITECTURE_LAYERS,
  EXCLUSIVE_CAPABILITY_ITEMS,
  EXCLUSIVE_DOMAIN_TABS,
  filterExclusiveCapabilities,
  type ExclusiveCapabilityDomainId,
} from "./exclusive-capabilities-data";
import { ExclusiveMaturityVisualHud } from "./ExclusiveMaturityVisualHud";

import { OrgScale3dEcosystemSection } from "@/domains/marketing/public/org-scale-3d-ecosystem";
import { PageShell } from "@/shared/components/layout/PageShell";
import { useI18n } from "@/shared/lib/i18n";
import { wrapSvgText } from "@/shared/lib/svg-text-wrap";
import { cn } from "@/shared/lib/utils";
import Link from "@/shared/navigation/router-link";
import { useDocumentTitle, useMetaDescription } from "@/shared/seo/use-document-title";

import "./ecosystem-benchmark-visuals.css";

export interface ExclusiveCapabilitiesPageProps {
  readonly localeOverride?: "ko" | "en";
}

const LAYER_SVG_STYLE_MAP: Readonly<
  Record<
    ToonStudioDeliveryStatus,
    { readonly fill: string; readonly stroke: string; readonly dash?: string; readonly textFill: string }
  >
> = {
  current: { fill: "var(--eb-forest-soft)", stroke: "var(--eb-forest)", textFill: "var(--eb-forest)" },
  "in-progress": { fill: "var(--eb-amber-soft)", stroke: "var(--eb-amber)", dash: "6 3", textFill: "var(--eb-amber)" },
  target: { fill: "var(--eb-terracotta-soft)", stroke: "var(--eb-terracotta)", dash: "3 3", textFill: "var(--eb-terracotta)" },
};

const COPY = {
  ko: {
    docTitle: "ToonStudio 독자 기술·신기능 — 경쟁 도구에 없는 통합 파이프라인",
    metaDescription:
      "7밴드 분광 혼색 + OPFS 정본, OpenSKP + HLR + CAD, Fail-Closed Rights BOM, 비학습 로컬 보조, /devices 버스, 원고 직결 2D 가상 스튜디오, E2EE P2P 홈 GPU 목표 설계를 코드 참조와 함께 공개합니다.",
    eyebrow: "EXCLUSIVE CAPABILITIES · CODE-REFERENCED ARCHITECTURE",
    title: "ToonStudio의 기술 구성",
    subtitle:
      "앱 5~6개를 오가던 제작 공정을 브라우저 한 탭에서 잇는 구성을, 현재 구현·전환 중·향후 목표로 나눠 소개합니다.",
    statCurrent: "현재 구현 완료",
    statProgress: "전환·확장 중",
    statTarget: "향후 목표 (로드맵)",
    statEvidence: "참조 저장소 파일",
    diagramTitle: "단일 브라우저 탭 위에서 연결되는 ToonStudio 독자 5계층 구조",
    diagramNote:
      "로컬 브라우저 정본(1~3층)은 현재 구현, 원고 직결 2D 가상 스튜디오 대규모 실증(4층)은 전환·확장 중, WebRTC E2EE P2P 홈 GPU 오프로드와 월 기본 크레딧 안전핀(5층)은 향후 목표 단계로 구분 표시합니다.",
    diagramRegionAria: "ToonStudio 독자 5계층 아키텍처 다이어그램 스크롤 영역",
    filterDomainAria: "독자 기술 영역 필터",
    filterStatusAria: "구현 상태 필터",
    statusAll: "전체 상태",
    copyLink: "필터 주소 복사",
    copiedLink: "주소 복사됨",
    exportCsv: "독자 기술 CSV",
    whyUniqueLabel: "이 구성에서 맡는 일",
    legacyGapLabel: "기존 멀티 툴 분절 문제",
    coreLabel: "구현 핵심",
    limitLabel: "현재 한계",
    evidenceLabel: "참조 저장소 코드",
    emptyText: "선택한 영역과 구현 상태에 해당하는 항목이 없습니다.",
    resetBtn: "필터 초기화",
    navTitle: "벤치마크·3D 상호 비교·인프라·보조 기기 허브로 이어 보기",
    navBenchmarks: "24개 사이트 벤치마크 허브",
    navThreeDBenchmarks: "3D 서비스 19종 상호 비교",
    navInfra: "인프라·비용 설계",
    navDevices: "보조 기기 허브 (/devices)",
    navStudio: "스튜디오 바로 열기",
  },
  en: {
    docTitle: "ToonStudio Exclusive Capabilities — Architecture Absent in Competing Tools",
    metaDescription:
      "Inspect ToonStudio's browser-native 7-band KM spectral + OPFS authority, OpenSKP + HLR + CAD bridge, fail-closed Rights BOM, zero-training local assist, /devices bus, canvas-linked virtual studio and E2EE home GPU target design.",
    eyebrow: "EXCLUSIVE CAPABILITIES · CODE-REFERENCED ARCHITECTURE",
    title: "ToonStudio Exclusive Capabilities Absent in Competing Suites",
    subtitle:
      "Explains the unified browser-native webtoon architecture that removes 5-to-6 app file handoffs — transparently separating Current, In Progress and Target capabilities.",
    statCurrent: "Current (live)",
    statProgress: "In progress",
    statTarget: "Target (roadmap)",
    statEvidence: "Referenced repo files",
    diagramTitle: "5-Layer Exclusive Architecture Inside One Browser Tab",
    diagramNote:
      "Layers 1-3 (local OPFS/WebGPU, OpenSKP/HLR/CAD, Rights BOM & /devices bus) are Current, Layer 4 (large-scale 2D virtual studio validation) is In Progress, and Layer 5 (E2EE P2P home GPU offload & monthly credit cap) is Target.",
    diagramRegionAria: "Scrollable 5-layer exclusive architecture diagram",
    filterDomainAria: "Filter exclusive capabilities by domain",
    filterStatusAria: "Filter exclusive capabilities by implementation status",
    statusAll: "All statuses",
    copyLink: "Copy filter link",
    copiedLink: "Link copied",
    exportCsv: "Export CSV",
    whyUniqueLabel: "Why absent in competing tools",
    legacyGapLabel: "Legacy multi-tool fragmentation",
    coreLabel: "Technical core",
    limitLabel: "Candid current limit",
    evidenceLabel: "Referenced repository paths",
    emptyText: "No capability matches the selected domain and status filter.",
    resetBtn: "Reset filters",
    navTitle: "Continue to Benchmarks, 3D Peer Matrix, Infrastructure & Multi-Device Hub",
    navBenchmarks: "24-Site Benchmark Hub",
    navThreeDBenchmarks: "3D Services Peer Benchmark (19 Tools)",
    navInfra: "Infrastructure Architecture",
    navDevices: "Multi-Device Hub (/devices)",
    navStudio: "Open Studio",
  },
} as const;

function pick(text: BilingualText, locale: "ko" | "en"): string {
  return locale === "en" ? text.en : text.ko;
}

function statusClass(status: ToonStudioDeliveryStatus): string {
  if (status === "current") return "eb-badge eb-badge-current";
  if (status === "in-progress") return "eb-badge eb-badge-in-progress";
  return "eb-badge eb-badge-target";
}

function statusGlyph(status: ToonStudioDeliveryStatus): string {
  if (status === "current") return "●";
  if (status === "in-progress") return "◐";
  return "◎";
}

function ExclusiveArchitectureSvg(props: { readonly locale: "ko" | "en"; readonly note: string }): ReactElement {
  const { locale, note } = props;
  const uid = useId();
  const width = 680;
  const layerHeight = 56;
  const gap = 12;
  const height = 22 + EXCLUSIVE_ARCHITECTURE_LAYERS.length * (layerHeight + gap) + 10;
  const svgAria =
    locale === "en"
      ? "5-layer diagram of ToonStudio's exclusive browser-native architecture across Current, In Progress and Target stages"
      : "현재 구현·전환 중·향후 목표 5계층 ToonStudio 독자 브라우저 아키텍처 SVG 다이어그램";

  return (
    <>
      <svg
        data-testid="exclusive-architecture-svg"
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={svgAria}
        aria-describedby={`${uid}-layers-sr`}
        className="mx-auto block h-auto min-w-[36rem] w-full max-w-[44rem]"
      >
        <title>{svgAria}</title>
        <desc>{note}</desc>
        {EXCLUSIVE_ARCHITECTURE_LAYERS.map((layer, index) => {
          const y = 14 + index * (layerHeight + gap);
          const style = LAYER_SVG_STYLE_MAP[layer.status];
          const title = pick(layer.title, locale);
          const detail = pick(layer.detail, locale);
          const badgeText = pick(ECOSYSTEM_STATUS_LABELS[layer.status], locale);
          const titleLines = wrapSvgText(title, { maxWidth: 460, fontSize: 12.5, maxLines: 1, bold: true });

          return (
            <g key={layer.id} data-layer-status={layer.status}>
              <title>{`${title} — ${badgeText}: ${detail}`}</title>
              <rect x={16} y={y} width={width - 32} height={layerHeight} rx={12} fill={style.fill} stroke={style.stroke} strokeWidth={1.4} strokeDasharray={style.dash} />
              <text x={32} y={y + 21} fill="var(--eb-ink)" fontSize="12.5" fontWeight="700" dominantBaseline="middle">{titleLines[0]}</text>
              <text x={32} y={y + 40} fill="var(--eb-ink-muted)" fontSize="10.5" fontWeight="600" dominantBaseline="middle">{detail}</text>
              <rect x={width - 134} y={y + 15} width={104} height={26} rx={13} fill="var(--eb-card)" stroke={style.stroke} strokeWidth={1.1} />
              <text x={width - 82} y={y + 28} fill={style.textFill} fontSize="10" fontWeight="700" textAnchor="middle" dominantBaseline="middle">
                {statusGlyph(layer.status)} {badgeText}
              </text>
            </g>
          );
        })}
      </svg>

      <ol id={`${uid}-layers-sr`} className="sr-only">
        {EXCLUSIVE_ARCHITECTURE_LAYERS.map((layer) => (
          <li key={`sr-${layer.id}`}>
            {pick(layer.title, locale)} ({pick(ECOSYSTEM_STATUS_LABELS[layer.status], locale)}): {pick(layer.detail, locale)}
          </li>
        ))}
      </ol>
    </>
  );
}

export function ExclusiveCapabilitiesPage(
  props: ExclusiveCapabilitiesPageProps = {},
): ReactElement {
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const storeLang = useI18n((state) => state.lang);
  const locale: "ko" | "en" = props.localeOverride ?? (storeLang === "en" ? "en" : "ko");
  const copy = COPY[locale];

  useDocumentTitle(copy.docTitle);
  useMetaDescription(copy.metaDescription);

  const domainId = parseExclusiveDomainParam(searchParams.get("domain"));
  const statusFilter = parseExclusiveStatusParam(searchParams.get("status"));
  const [copiedLink, setCopiedLink] = useState(false);
  const firstDomainBtnRef = useRef<HTMLButtonElement | null>(null);
  const pendingResetFocusRef = useRef(false);

  const filteredItems = filterExclusiveCapabilities(domainId, statusFilter);
  const currentCount = EXCLUSIVE_CAPABILITY_ITEMS.filter((item) => item.status === "current").length;
  const progressCount = EXCLUSIVE_CAPABILITY_ITEMS.filter((item) => item.status === "in-progress").length;
  const targetCount = EXCLUSIVE_CAPABILITY_ITEMS.filter((item) => item.status === "target").length;
  const uniqueEvidenceCount = new Set(EXCLUSIVE_CAPABILITY_ITEMS.flatMap((item) => item.evidencePaths)).size;

  const setDomainParam = (nextDomain: ExclusiveCapabilityDomainId) => {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      if (nextDomain === "all") next.delete("domain");
      else next.set("domain", nextDomain);
      return next;
    }, { replace: true });
  };

  const setStatusParam = (nextStatus: ExclusiveStatusFilter) => {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      if (nextStatus === "all") next.delete("status");
      else next.set("status", nextStatus);
      return next;
    }, { replace: true });
  };

  useEffect(() => {
    if (pendingResetFocusRef.current) {
      pendingResetFocusRef.current = false;
      firstDomainBtnRef.current?.focus();
    }
  }, [domainId, statusFilter]);

  const handleResetFilters = () => {
    pendingResetFocusRef.current = true;
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      next.delete("domain");
      next.delete("status");
      return next;
    }, { replace: true });
  };

  const handleCopyExclusiveLink = async () => {
    try {
      await navigator.clipboard?.writeText(`${window.location.origin}${location.pathname}${location.search}${location.hash}`);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      setCopiedLink(false);
    }
  };

  const handleExportExclusiveCsv = () => {
    if (filteredItems.length === 0) return;
    const csv = buildExclusiveCapabilitiesCsv(filteredItems, locale);
    downloadExclusiveCapabilitiesCsv("toonstudio-exclusive-capabilities.csv", csv);
  };

  const resultStatusText =
    locale === "en"
      ? `Showing ${filteredItems.length} of ${EXCLUSIVE_CAPABILITY_ITEMS.length} exclusive capabilities.`
      : `총 ${EXCLUSIVE_CAPABILITY_ITEMS.length}개 독자 기술 중 ${filteredItems.length}개 항목을 표시합니다.`;

  return (
    <PageShell surfaceKind="explanation">
      <div data-testid="exclusive-capabilities-page" lang={props.localeOverride} className="eb-root space-y-8 py-4 sm:py-6">
        <header className="eb-shell rounded-2xl p-6 sm:p-8 space-y-6">
          <div className="space-y-3">
            <p className="eb-eyebrow inline-flex items-center gap-2 font-display text-xs font-bold tracking-wide uppercase">
              <Compass size={15} aria-hidden="true" />
              <span>{copy.eyebrow}</span>
            </p>
            <h1 className="eb-ink max-w-4xl text-2xl font-bold tracking-tight [text-wrap:balance] sm:text-4xl">{copy.title}</h1>
            <p className="eb-muted max-w-3xl text-sm leading-7 sm:text-base">{copy.subtitle}</p>
          </div>

          <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <div className="eb-card flex flex-col-reverse rounded-xl px-4 py-3.5">
              <dt className="eb-subtle mt-1 text-xs font-semibold">{copy.statCurrent}</dt>
              <dd className="eb-eyebrow font-display text-2xl font-bold tabular-nums">{currentCount}</dd>
            </div>
            <div className="eb-card flex flex-col-reverse rounded-xl px-4 py-3.5">
              <dt className="eb-subtle mt-1 text-xs font-semibold">{copy.statProgress}</dt>
              <dd className="eb-ink font-display text-2xl font-bold tabular-nums">{progressCount}</dd>
            </div>
            <div className="eb-card flex flex-col-reverse rounded-xl px-4 py-3.5">
              <dt className="eb-subtle mt-1 text-xs font-semibold">{copy.statTarget}</dt>
              <dd className="eb-ink font-display text-2xl font-bold tabular-nums">{targetCount}</dd>
            </div>
            <div className="eb-card flex flex-col-reverse rounded-xl px-4 py-3.5">
              <dt className="eb-subtle mt-1 text-xs font-semibold">{copy.statEvidence}</dt>
              <dd className="eb-ink font-display text-2xl font-bold tabular-nums">{uniqueEvidenceCount}</dd>
            </div>
          </dl>

          <ExclusiveMaturityVisualHud
            locale={locale}
            currentCount={currentCount}
            progressCount={progressCount}
            targetCount={targetCount}
            filteredCount={filteredItems.length}
          />
        </header>

        <section aria-labelledby="exclusive-architecture-heading" className="eb-shell rounded-2xl p-5 sm:p-6 space-y-4">
          <div className="space-y-1.5">
            <h2 id="exclusive-architecture-heading" className="eb-ink text-lg font-bold sm:text-xl">{copy.diagramTitle}</h2>
            <p className="eb-muted text-xs leading-6 sm:text-sm">{copy.diagramNote}</p>
          </div>
          {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- 좁은 화면에서 가로로 넘치는 아키텍처 SVG를 키보드만으로 스크롤할 수 있어야 한다(WCAG 2.1.1). */}
          <div tabIndex={0} role="region" aria-label={copy.diagramRegionAria} className="eb-svg-frame eb-scroll-panel overflow-x-auto rounded-2xl p-4">
            <ExclusiveArchitectureSvg locale={locale} note={copy.diagramNote} />
          </div>
        </section>

        <section aria-label={copy.filterDomainAria} className="eb-linen rounded-2xl p-4 space-y-3">
          <div className="flex flex-wrap gap-2" role="group" aria-label={copy.filterDomainAria}>
            {EXCLUSIVE_DOMAIN_TABS.map((tab, index) => {
              const isSelected = tab.id === domainId;
              return (
                <button
                  key={tab.id}
                  ref={index === 0 ? firstDomainBtnRef : undefined}
                  type="button"
                  data-testid={`exclusive-domain-${tab.id}`}
                  aria-pressed={isSelected}
                  onClick={() => setDomainParam(tab.id)}
                  className={cn(
                    "eb-interactive min-h-11 rounded-lg px-3.5 py-2 text-xs font-bold motion-safe:enabled:active:scale-[0.98] motion-reduce:active:scale-100",
                    isSelected ? "eb-tab-active" : "eb-chip",
                  )}
                >
                  {pick(tab.label, locale)}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t eb-divider pt-3">
            <div className="flex flex-wrap gap-2" role="group" aria-label={copy.filterStatusAria}>
              {(["all", "current", "in-progress", "target"] as const).map((status) => {
                const isSelected = status === statusFilter;
                const label = status === "all" ? copy.statusAll : pick(ECOSYSTEM_STATUS_LABELS[status], locale);
                return (
                  <button
                    key={status}
                    type="button"
                    data-testid={`exclusive-status-${status}`}
                    aria-pressed={isSelected}
                    onClick={() => setStatusParam(status)}
                    className={cn("eb-interactive min-h-11 rounded-lg px-3 py-1.5 text-xs font-bold", isSelected ? "eb-chip-active" : "eb-chip")}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <p data-testid="exclusive-result-status" role="status" className="eb-subtle text-xs font-semibold tabular-nums">
                {resultStatusText}
              </p>
              <button
                type="button"
                data-testid="exclusive-copy-link"
                onClick={() => void handleCopyExclusiveLink()}
                className="eb-outline-btn eb-interactive inline-flex min-h-11 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold"
              >
                {copiedLink ? <Check size={13} aria-hidden="true" /> : <Link2 size={13} aria-hidden="true" />}
                <span>{copiedLink ? copy.copiedLink : copy.copyLink}</span>
              </button>
              <button
                type="button"
                data-testid="exclusive-export-csv"
                disabled={filteredItems.length === 0}
                onClick={handleExportExclusiveCsv}
                className="eb-outline-btn eb-interactive inline-flex min-h-11 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold disabled:opacity-50"
              >
                <Download size={13} aria-hidden="true" />
                <span>{copy.exportCsv}</span>
              </button>
            </div>
          </div>
        </section>

        {filteredItems.length === 0 ? (
          <div data-testid="exclusive-empty-state" className="eb-card rounded-2xl p-8 text-center space-y-3">
            <p className="eb-muted text-sm font-semibold">{copy.emptyText}</p>
            <button
              type="button"
              data-testid="exclusive-reset-filters"
              onClick={handleResetFilters}
              className="eb-outline-btn eb-interactive inline-flex min-h-11 items-center rounded-lg px-4 py-2 text-xs font-bold"
            >
              {copy.resetBtn}
            </button>
          </div>
        ) : (
          <div className="grid gap-5 lg:grid-cols-2">
            {filteredItems.map((item) => (
              <article key={item.id} data-testid={`exclusive-card-${item.id}`} className="eb-card flex flex-col justify-between gap-4 rounded-2xl p-5 text-xs sm:p-6">
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="eb-linen rounded-full px-3 py-1 font-mono text-xs font-bold eb-ink">{pick(item.badge, locale)}</span>
                    <span className={statusClass(item.status)}>
                      <span aria-hidden="true">{statusGlyph(item.status)}</span>
                      {pick(ECOSYSTEM_STATUS_LABELS[item.status], locale)}
                    </span>
                  </div>
                  <h3 className="eb-ink text-base font-bold tracking-tight sm:text-lg">{pick(item.title, locale)}</h3>
                  <div className="space-y-2.5 leading-6">
                    <p className="eb-muted"><strong className="eb-eyebrow">{copy.whyUniqueLabel}: </strong>{pick(item.whyUnique, locale)}</p>
                    <details className="rounded-xl border border-line/60 bg-panel/45 px-3 py-1.5">
                      <summary className="flex min-h-11 cursor-pointer items-center text-xs font-semibold eb-subtle">
                        {locale === "en" ? "Technical core & limits" : "기존 분절·구현 핵심·한계 보기"}
                      </summary>
                      <div className="space-y-2 pb-1.5 pt-1">
                        <p className="eb-muted"><strong className="eb-ink">{copy.legacyGapLabel}: </strong>{pick(item.legacyFragmentation, locale)}</p>
                        <p className="eb-muted"><strong className="eb-ink">{copy.coreLabel}: </strong>{pick(item.technicalCore, locale)}</p>
                        <div className="eb-linen rounded-xl px-3.5 py-2.5">
                          <p className="eb-muted"><strong className="eb-ink">{copy.limitLabel}: </strong>{pick(item.honestLimit, locale)}</p>
                        </div>
                      </div>
                    </details>
                  </div>
                </div>
                <div className="space-y-3 border-t eb-divider pt-3">
                  <details className="rounded-lg border border-line/60 bg-panel/50 px-3 py-1.5">
                    <summary className="flex min-h-11 cursor-pointer items-center gap-1.5 text-xs font-semibold eb-subtle [word-break:keep-all]">
                      <FileCode2 size={13} aria-hidden="true" />
                      <span>{copy.evidenceLabel}</span>
                    </summary>
                    <ul className="mt-1.5 space-y-0.5 pb-1 font-mono text-xs eb-muted">
                      {item.evidencePaths.map((path) => (
                        <li key={path} className="truncate" title={path}>{path}</li>
                      ))}
                    </ul>
                  </details>
                  <div className="flex justify-end">
                    <Link href={item.relatedRoute} className="eb-outline-btn eb-interactive inline-flex min-h-11 items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold">
                      <span>{pick(item.relatedRouteLabel, locale)}</span>
                      <ArrowRight size={13} aria-hidden="true" />
                    </Link>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}

        <OrgScale3dEcosystemSection locale={locale} />

        <nav aria-label={copy.navTitle} className="eb-shell flex flex-wrap items-center justify-between gap-3 rounded-2xl p-5">
          <div className="flex items-center gap-2 text-sm font-bold eb-ink">
            <ShieldCheck size={18} className="eb-eyebrow shrink-0" aria-hidden="true" />
            <span>{copy.navTitle}</span>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link href="/about/technology/benchmarks" className="eb-outline-btn eb-interactive inline-flex min-h-11 items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold">
              <span>{copy.navBenchmarks}</span>
              <ArrowRight size={13} aria-hidden="true" />
            </Link>
            <Link href="/about/technology/3d-benchmarks" className="eb-outline-btn eb-interactive inline-flex min-h-11 items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold">
              <span>{copy.navThreeDBenchmarks}</span>
              <ArrowRight size={13} aria-hidden="true" />
            </Link>
            <Link href="/about/technology/infrastructure" className="eb-outline-btn eb-interactive inline-flex min-h-11 items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold">
              <span>{copy.navInfra}</span>
              <ArrowRight size={13} aria-hidden="true" />
            </Link>
            <Link href="/devices" className="eb-outline-btn eb-interactive inline-flex min-h-11 items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold">
              <span>{copy.navDevices}</span>
              <ArrowRight size={13} aria-hidden="true" />
            </Link>
            <Link href="/studio/new" className="eb-primary-btn eb-interactive inline-flex min-h-11 items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-bold">
              <CheckCircle2 size={14} aria-hidden="true" />
              <span>{copy.navStudio}</span>
            </Link>
          </div>
        </nav>
      </div>
    </PageShell>
  );
}
