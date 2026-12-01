/**
 * 경쟁사에는 없는 ToonStudio 독자 기술·신기능 전용 페이지 (`/about/technology/exclusive-capabilities`).
 *
 * - 타 트랙과 라우트 충돌을 피하기 위해 독립 페이지 컴포넌트로 export하며,
 *   통합 라우팅 시 `/about/technology/exclusive-capabilities`에 그대로 마운트할 수 있다.
 * - Calm Atelier 토큰 (`ecosystem-benchmark-visuals.css`)과 실제 코드베이스 근거 경로만 사용한다.
 * - 현재 구현(Current) vs 전환·확장 중(In Progress) vs 향후 목표(Target)를 투명하게 분리한다.
 */

import { ArrowRight, CheckCircle2, Compass, FileCode2, ShieldCheck } from "lucide-react";
import { useState, type ReactElement } from "react";

import type { BilingualText } from "./competitor-benchmark-data";
import {
  ECOSYSTEM_STATUS_LABELS,
  type ToonStudioDeliveryStatus,
} from "./ecosystem-benchmark-data";
import {
  EXCLUSIVE_CAPABILITY_ITEMS,
  EXCLUSIVE_DOMAIN_TABS,
  filterExclusiveCapabilities,
  type ExclusiveCapabilityDomainId,
} from "./exclusive-capabilities-data";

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

type StatusFilter = "all" | ToonStudioDeliveryStatus;

const COPY = {
  ko: {
    docTitle: "ToonStudio 독자 기술·신기능 — 경쟁 도구에 없는 통합 파이프라인",
    metaDescription:
      "7밴드 분광 혼색 + OPFS 정본, OpenSKP + HLR + CAD, Fail-Closed Rights BOM, 비학습 로컬 보조, 원고 직결 2D 가상 스튜디오, /devices + E2EE 홈 GPU 구조를 코드 근거와 함께 공개합니다.",
    eyebrow: "EXCLUSIVE CAPABILITIES · CODE-VERIFIED ARCHITECTURE",
    title: "경쟁사에는 없는 ToonStudio 독자 기술·신기능",
    subtitle:
      "개별 기능의 단순 나열이 아니라, 기존에는 5~6개 앱과 파일 왕복으로 끊기던 웹툰 제작 공정을 브라우저 한 탭과 로컬 정본 위에서 연결하는 독자 구조를 현재 구현과 확장 중 단계로 투명하게 분리해 소개합니다.",
    statTotal: "독자 통합 역량",
    statCurrent: "현재 구현 완료",
    statProgress: "전환·확장 중",
    statEvidence: "검증 코드 근거 파일",
    diagramTitle: "단일 브라우저 탭 위에서 연결되는 ToonStudio 독자 4계층 구조",
    diagramNote:
      "로컬 브라우저 정본(OPFS SQLite + WebGPU)을 바닥에 두고 3D/OpenSKP·분광 작화·핀 검수·Rights BOM 출고를 한 번에 연결합니다. P2P 홈 GPU 오프로드와 월 기본 크레딧 안전핀은 전환·확장 중 단계로 구분 표시합니다.",
    filterDomainAria: "독자 기술 영역 필터",
    filterStatusAria: "구현 상태 필터",
    statusAll: "전체 상태",
    whyUniqueLabel: "경쟁 도구에 없는 독자 구조",
    legacyGapLabel: "기존 멀티 툴 분절 문제",
    coreLabel: "구현 핵심",
    limitLabel: "정직한 현재 한계",
    evidenceLabel: "저장소 코드 근거",
    emptyText: "선택한 영역과 구현 상태에 해당하는 항목이 없습니다.",
    resetBtn: "필터 초기화",
    navTitle: "벤치마크·인프라·보조 기기 허브로 이어 보기",
    navBenchmarks: "25개 사이트 벤치마크 허브",
    navInfra: "인프라·비용 설계",
    navDevices: "보조 기기 허브 (/devices)",
    navStudio: "스튜디오 바로 열기",
  },
  en: {
    docTitle: "ToonStudio Exclusive Capabilities — Architecture Absent in Competing Tools",
    metaDescription:
      "Inspect ToonStudio's browser-native 7-band KM spectral + OPFS authority, OpenSKP + HLR + CAD bridge, fail-closed Rights BOM, zero-training local assist, canvas-linked virtual studio and /devices + E2EE home GPU design.",
    eyebrow: "EXCLUSIVE CAPABILITIES · CODE-VERIFIED ARCHITECTURE",
    title: "ToonStudio Exclusive Capabilities Absent in Competing Suites",
    subtitle:
      "Rather than listing isolated features, this page explains the unified browser-native webtoon architecture that removes 5-to-6 app file handoffs — separating Current implementations from In Progress and Target rollouts.",
    statTotal: "Exclusive capabilities",
    statCurrent: "Current (live)",
    statProgress: "In progress",
    statEvidence: "Verified repo files",
    diagramTitle: "4-Layer Exclusive Architecture Inside One Browser Tab",
    diagramNote:
      "Anchored on local browser authority (OPFS SQLite + WebGPU), uniting OpenSKP/3D, spectral drawing, spatial pin QA and Rights BOM delivery. P2P home GPU offload and the monthly credit safety cap remain clearly marked as In Progress.",
    filterDomainAria: "Filter exclusive capabilities by domain",
    filterStatusAria: "Filter exclusive capabilities by implementation status",
    statusAll: "All statuses",
    whyUniqueLabel: "Why absent in competing tools",
    legacyGapLabel: "Legacy multi-tool fragmentation",
    coreLabel: "Technical core",
    limitLabel: "Candid current limit",
    evidenceLabel: "Repository evidence",
    emptyText: "No capability matches the selected domain and status filter.",
    resetBtn: "Reset filters",
    navTitle: "Continue to Benchmarks, Infrastructure & Multi-Device Hub",
    navBenchmarks: "25-Site Benchmark Hub",
    navInfra: "Infrastructure Architecture",
    navDevices: "Multi-Device Hub (/devices)",
    navStudio: "Open Studio",
  },
} as const;

interface DiagramLayerSpec {
  readonly id: string;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly detailKo: string;
  readonly detailEn: string;
  readonly status: ToonStudioDeliveryStatus;
}

const ARCHITECTURE_LAYERS: readonly DiagramLayerSpec[] = [
  {
    id: "layer-authority",
    labelKo: "1층 · 로컬 OPFS SQLite 정본 + WebGPU KM7 분광",
    labelEn: "Layer 1 · Local OPFS SQLite + WebGPU KM7 Spectral",
    detailKo: "설치 0초 · 오프라인 크래시 복구 · 7밴드 안료 혼색",
    detailEn: "Zero-install · offline crash recovery · 7-band pigment",
    status: "current",
  },
  {
    id: "layer-3d-cad",
    labelKo: "2층 · OpenSKP .skp 변환 + HLR 벡터 선화 + 다이렉트 CAD",
    labelEn: "Layer 2 · OpenSKP .skp + HLR Vector Lineart + Direct CAD",
    detailKo: "256 MiB 가드 · VRM 포즈 · 3D↔2D 컷 직결",
    detailEn: "256 MiB guard · VRM posing · direct 3D-to-2D cut",
    status: "current",
  },
  {
    id: "layer-rights-qa",
    labelKo: "3층 · 비학습 로컬 보조 + 10단계 핸드오프 + Fail-Closed Rights BOM",
    labelEn: "Layer 3 · Zero-Training Assist + 10-Stage Handoff + Rights BOM",
    detailKo: "Watershed · PatchMatch · 출고 전 상업 라이선스 감사",
    detailEn: "Watershed · PatchMatch · pre-export license audit",
    status: "current",
  },
  {
    id: "layer-office-p2p",
    labelKo: "4층 · 원고 직결 2D 가상 스튜디오 + /devices + E2EE P2P 홈 GPU",
    labelEn: "Layer 4 · Canvas-Linked 2D Office + /devices + E2EE Home GPU",
    detailKo: "핀 검수·보조기기 현재 구현 · WebRTC MLS/SFrame FastCDC 확장 중",
    detailEn: "Pin QA & /devices live · WebRTC MLS/SFrame FastCDC expanding",
    status: "in-progress",
  },
];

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

function ExclusiveArchitectureSvg(props: { readonly locale: "ko" | "en" }): ReactElement {
  const { locale } = props;
  const width = 680;
  const layerHeight = 56;
  const gap = 14;
  const height = 24 + ARCHITECTURE_LAYERS.length * (layerHeight + gap) + 12;

  return (
    <svg
      data-testid="exclusive-architecture-svg"
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={
        locale === "en"
          ? "4-layer diagram of ToonStudio's exclusive browser-native architecture"
          : "ToonStudio 독자 4계층 브라우저 아키텍처 SVG 다이어그램"
      }
      className="mx-auto block h-auto w-full max-w-[44rem]"
    >
      {ARCHITECTURE_LAYERS.map((layer, index) => {
        const y = 16 + index * (layerHeight + gap);
        const isCurrent = layer.status === "current";
        const title = locale === "en" ? layer.labelEn : layer.labelKo;
        const detail = locale === "en" ? layer.detailEn : layer.detailKo;
        const badgeText = pick(ECOSYSTEM_STATUS_LABELS[layer.status], locale);
        const titleLines = wrapSvgText(title, { maxWidth: 460, fontSize: 12.5, maxLines: 1, bold: true });

        return (
          <g key={layer.id}>
            <rect
              x={16}
              y={y}
              width={width - 32}
              height={layerHeight}
              rx={12}
              fill={isCurrent ? "var(--eb-forest-soft)" : "var(--eb-amber-soft)"}
              stroke={isCurrent ? "var(--eb-forest)" : "var(--eb-amber)"}
              strokeWidth={1.4}
              strokeDasharray={isCurrent ? undefined : "5 3"}
            />
            <text
              x={32}
              y={y + 21}
              fill="var(--eb-ink)"
              fontSize="12.5"
              fontWeight="700"
              dominantBaseline="middle"
            >
              {titleLines[0]}
            </text>
            <text
              x={32}
              y={y + 40}
              fill="var(--eb-ink-muted)"
              fontSize="10.5"
              fontWeight="600"
              dominantBaseline="middle"
            >
              {detail}
            </text>
            <rect
              x={width - 134}
              y={y + 15}
              width={104}
              height={26}
              rx={13}
              fill="var(--eb-card)"
              stroke={isCurrent ? "var(--eb-forest)" : "var(--eb-amber)"}
              strokeWidth={1.1}
            />
            <text
              x={width - 82}
              y={y + 28}
              fill={isCurrent ? "var(--eb-forest)" : "var(--eb-amber)"}
              fontSize="10"
              fontWeight="700"
              textAnchor="middle"
              dominantBaseline="middle"
            >
              {statusGlyph(layer.status)} {badgeText}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

export function ExclusiveCapabilitiesPage(
  props: ExclusiveCapabilitiesPageProps = {},
): ReactElement {
  const storeLang = useI18n((state) => state.lang);
  const locale: "ko" | "en" = props.localeOverride ?? (storeLang === "en" ? "en" : "ko");
  const copy = COPY[locale];

  useDocumentTitle(copy.docTitle);
  useMetaDescription(copy.metaDescription);

  const [domainId, setDomainId] = useState<ExclusiveCapabilityDomainId>("all");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");

  const filteredItems = filterExclusiveCapabilities(domainId, statusFilter);
  const currentCount = EXCLUSIVE_CAPABILITY_ITEMS.filter((item) => item.status === "current").length;
  const progressCount = EXCLUSIVE_CAPABILITY_ITEMS.filter((item) => item.status === "in-progress").length;
  const uniqueEvidenceCount = new Set(
    EXCLUSIVE_CAPABILITY_ITEMS.flatMap((item) => item.evidencePaths),
  ).size;

  return (
    <PageShell surfaceKind="explanation">
      <div
        data-testid="exclusive-capabilities-page"
        className="eb-root space-y-8 py-4 sm:py-6"
      >
        {/* 히어로 헤더 */}
        <header className="eb-shell rounded-2xl p-6 sm:p-8 space-y-6">
          <div className="space-y-3">
            <p className="eb-eyebrow inline-flex items-center gap-2 font-display text-xs font-bold tracking-[0.12em] uppercase">
              <Compass size={15} aria-hidden="true" />
              <span>{copy.eyebrow}</span>
            </p>
            <h1 className="eb-ink max-w-4xl text-2xl font-black tracking-tight [text-wrap:balance] sm:text-4xl">
              {copy.title}
            </h1>
            <p className="eb-muted max-w-3xl text-sm leading-7 sm:text-base">{copy.subtitle}</p>
          </div>

          <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <div className="eb-card rounded-xl px-4 py-3.5">
              <dd className="eb-ink font-display text-2xl font-black tabular-nums">
                {EXCLUSIVE_CAPABILITY_ITEMS.length}
              </dd>
              <dt className="eb-subtle mt-1 text-xs font-semibold">{copy.statTotal}</dt>
            </div>
            <div className="eb-card rounded-xl px-4 py-3.5">
              <dd className="eb-eyebrow font-display text-2xl font-black tabular-nums">
                {currentCount}
              </dd>
              <dt className="eb-subtle mt-1 text-xs font-semibold">{copy.statCurrent}</dt>
            </div>
            <div className="eb-card rounded-xl px-4 py-3.5">
              <dd className="eb-ink font-display text-2xl font-black tabular-nums">
                {progressCount}
              </dd>
              <dt className="eb-subtle mt-1 text-xs font-semibold">{copy.statProgress}</dt>
            </div>
            <div className="eb-card rounded-xl px-4 py-3.5">
              <dd className="eb-ink font-display text-2xl font-black tabular-nums">
                {uniqueEvidenceCount}
              </dd>
              <dt className="eb-subtle mt-1 text-xs font-semibold">{copy.statEvidence}</dt>
            </div>
          </dl>
        </header>

        {/* 독자 4계층 아키텍처 SVG 다이어그램 */}
        <section
          aria-labelledby="exclusive-architecture-heading"
          className="eb-shell rounded-2xl p-5 sm:p-6 space-y-4"
        >
          <div className="space-y-1.5">
            <h2 id="exclusive-architecture-heading" className="eb-ink text-lg font-black sm:text-xl">
              {copy.diagramTitle}
            </h2>
            <p className="eb-muted text-xs leading-6 sm:text-sm">{copy.diagramNote}</p>
          </div>
          <div className="eb-svg-frame rounded-2xl p-4">
            <ExclusiveArchitectureSvg locale={locale} />
          </div>
        </section>

        {/* 도메인 + 구현 상태 필터 */}
        <section aria-label={copy.filterDomainAria} className="eb-linen rounded-2xl p-4 space-y-3">
          <div className="flex flex-wrap gap-2" role="group" aria-label={copy.filterDomainAria}>
            {EXCLUSIVE_DOMAIN_TABS.map((tab) => {
              const isSelected = tab.id === domainId;
              return (
                <button
                  key={tab.id}
                  type="button"
                  data-testid={`exclusive-domain-${tab.id}`}
                  aria-pressed={isSelected}
                  onClick={() => setDomainId(tab.id)}
                  className={cn(
                    "eb-interactive min-h-11 rounded-lg px-3.5 py-2 text-xs font-bold enabled:active:scale-[0.98] motion-reduce:transform-none",
                    isSelected ? "eb-tab-active" : "eb-chip",
                  )}
                >
                  {pick(tab.label, locale)}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap gap-2 border-t eb-divider pt-3" role="group" aria-label={copy.filterStatusAria}>
            {(["all", "current", "in-progress", "target"] as const).map((status) => {
              const isSelected = status === statusFilter;
              const label =
                status === "all" ? copy.statusAll : pick(ECOSYSTEM_STATUS_LABELS[status], locale);
              return (
                <button
                  key={status}
                  type="button"
                  data-testid={`exclusive-status-${status}`}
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
        </section>

        {/* 독자 기술 카드 리스트 */}
        {filteredItems.length === 0 ? (
          <div data-testid="exclusive-empty-state" className="eb-card rounded-2xl p-8 text-center space-y-3">
            <p className="eb-muted text-sm font-semibold">{copy.emptyText}</p>
            <button
              type="button"
              data-testid="exclusive-reset-filters"
              onClick={() => {
                setDomainId("all");
                setStatusFilter("all");
              }}
              className="eb-outline-btn eb-interactive inline-flex min-h-11 items-center rounded-lg px-4 py-2 text-xs font-bold"
            >
              {copy.resetBtn}
            </button>
          </div>
        ) : (
          <div className="grid gap-5 lg:grid-cols-2">
            {filteredItems.map((item) => (
              <article
                key={item.id}
                data-testid={`exclusive-card-${item.id}`}
                className="eb-card flex flex-col justify-between gap-4 rounded-2xl p-5 text-xs sm:p-6"
              >
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="eb-linen rounded-full px-3 py-1 font-mono text-[11px] font-bold eb-ink">
                      {pick(item.badge, locale)}
                    </span>
                    <span className={statusClass(item.status)}>
                      <span aria-hidden="true">{statusGlyph(item.status)}</span>
                      {pick(ECOSYSTEM_STATUS_LABELS[item.status], locale)}
                    </span>
                  </div>

                  <h3 className="eb-ink text-base font-black tracking-tight sm:text-lg">
                    {pick(item.title, locale)}
                  </h3>

                  <div className="space-y-2.5 leading-6">
                    <p className="eb-muted">
                      <strong className="eb-eyebrow">{copy.whyUniqueLabel}: </strong>
                      {pick(item.whyUnique, locale)}
                    </p>
                    <p className="eb-muted">
                      <strong className="eb-ink">{copy.legacyGapLabel}: </strong>
                      {pick(item.legacyFragmentation, locale)}
                    </p>
                    <p className="eb-muted">
                      <strong className="eb-ink">{copy.coreLabel}: </strong>
                      {pick(item.technicalCore, locale)}
                    </p>
                    <div className="eb-linen rounded-xl px-3.5 py-2.5">
                      <p className="eb-muted">
                        <strong className="eb-ink">{copy.limitLabel}: </strong>
                        {pick(item.honestLimit, locale)}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="space-y-3 border-t eb-divider pt-3">
                  <div className="space-y-1">
                    <p className="eb-subtle inline-flex items-center gap-1.5 text-[11px] font-bold">
                      <FileCode2 size={13} aria-hidden="true" />
                      <span>{copy.evidenceLabel}</span>
                    </p>
                    <ul className="space-y-0.5 font-mono text-[10.5px] eb-muted">
                      {item.evidencePaths.map((path) => (
                        <li key={path} className="truncate" title={path}>
                          {path}
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div className="flex justify-end">
                    <Link
                      href={item.relatedRoute}
                      className="eb-outline-btn eb-interactive inline-flex min-h-11 items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold"
                    >
                      <span>{pick(item.relatedRouteLabel, locale)}</span>
                      <ArrowRight size={13} aria-hidden="true" />
                    </Link>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}

        {/* 하단 허브 이동 바 */}
        <nav
          aria-label={copy.navTitle}
          className="eb-shell flex flex-wrap items-center justify-between gap-3 rounded-2xl p-5"
        >
          <div className="flex items-center gap-2 text-sm font-bold eb-ink">
            <ShieldCheck size={18} className="eb-eyebrow shrink-0" aria-hidden="true" />
            <span>{copy.navTitle}</span>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link
              href="/about/technology/benchmarks"
              className="eb-outline-btn eb-interactive inline-flex min-h-11 items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold"
            >
              <span>{copy.navBenchmarks}</span>
              <ArrowRight size={13} aria-hidden="true" />
            </Link>
            <Link
              href="/about/technology/infrastructure"
              className="eb-outline-btn eb-interactive inline-flex min-h-11 items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold"
            >
              <span>{copy.navInfra}</span>
              <ArrowRight size={13} aria-hidden="true" />
            </Link>
            <Link
              href="/devices"
              className="eb-outline-btn eb-interactive inline-flex min-h-11 items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold"
            >
              <span>{copy.navDevices}</span>
              <ArrowRight size={13} aria-hidden="true" />
            </Link>
            <Link
              href="/studio/new"
              className="eb-primary-btn eb-interactive inline-flex min-h-11 items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-bold"
            >
              <CheckCircle2 size={14} aria-hidden="true" />
              <span>{copy.navStudio}</span>
            </Link>
          </div>
        </nav>
      </div>
    </PageShell>
  );
}
