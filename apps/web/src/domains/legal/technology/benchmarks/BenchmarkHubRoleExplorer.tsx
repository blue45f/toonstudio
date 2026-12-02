/**
 * 벤치마크 허브 통합 커버리지 요약 스트립 + 창작자 직군 포커스 필터 + 11대 상호 비교 도메인 그리드.
 */

import { ArrowRight, CheckCircle2, Compass, Layers3, Users, Workflow } from "lucide-react";
import { useState, type ReactElement } from "react";

import {
  BENCHMARK_PEER_DOMAIN_CATALOG,
  BENCHMARK_TOTAL_HUB_PAGES,
  BENCHMARK_TOTAL_OVERVIEW_PAGES,
  CREATOR_BENCHMARK_ROLES,
  PRODUCTION_LIFECYCLE_STAGES,
  type CreatorBenchmarkRoleId,
  type ProductionLifecycleStageId,
} from "./benchmark-hub-roles-data";
import { pickBenchmarkText, type BenchmarkLocale } from "./benchmark-types";

import { cn } from "@/shared/lib/utils";
import Link from "@/shared/navigation/router-link";

export interface BenchmarkHubRoleExplorerProps {
  readonly locale: BenchmarkLocale;
  readonly granularSuiteCount: number;
  readonly selectedRoleId: CreatorBenchmarkRoleId;
  readonly onSelectRole: (roleId: CreatorBenchmarkRoleId) => void;
}

const COPY = {
  ko: {
    coverageAria: "벤치마크 전체 커버리지 요약",
    covPeerDomains: "상호 비교 도메인",
    covPeerProfiles: "비교 서비스 평가 프로필",
    covGranular: "코드 실측 세부 스위트",
    covTotalPages: "전용 벤치마크 페이지",
    roleEyebrow: "CREATOR ROLE FOCUS FILTER",
    roleTitle: "내 창작 직군에 가장 영향이 큰 벤치마크 먼저 보기",
    roleSubtitle:
      "직군을 고르면 아래 11대 서비스 상호 비교와 5대 코드 실측 카드에서 해당 역할에 핵심적인 벤치마크를 강조해 표시합니다.",
    roleGroupAria: "창작자 직군 포커스 필터",
    peerEyebrow: "11 PEER-TO-PEER DOMAIN BENCHMARKS",
    peerTitle: "영역별 서비스 상호 비교 · 다축 레이더 대시보드 11종",
    peerSubtitle:
      "각 페이지에서 실제 경쟁 서비스 2~4종을 자유 조합해 다축 레이더 차트, 막대 그래프, 전체 축 매트릭스로 비교할 수 있습니다.",
    roleMatchBadge: "직군 핵심 추천",
    stageMatchBadge: "선택 공정",
    lifecycleEyebrow: "7-STAGE FULL PRODUCTION LIFECYCLE MAP",
    lifecycleTitle: "웹툰 전 프로덕션 라이프사이클 7대 공정별 벤치마크 지도",
    lifecycleSubtitle:
      "기획·대본부터 작화/3D, 실시간 광장·소싱, Rights BOM 검수, 식자·현지화, 납품·연재·이슈 관리, 운영·팬덤 분석·수익화·자동화까지 누락 없이 연결합니다.",
    lifecycleAllBtn: "7대 공정 전체 보기",
    servicesUnit: "종",
    axesUnit: "축",
    openPeer: "상호 비교 열기",
  },
  en: {
    coverageAria: "Benchmark suite total coverage summary",
    covPeerDomains: "Peer comparison domains",
    covPeerProfiles: "Service profiles compared",
    covGranular: "Granular code suites",
    covTotalPages: "Dedicated benchmark pages",
    roleEyebrow: "CREATOR ROLE FOCUS FILTER",
    roleTitle: "Focus benchmarks by your creative role",
    roleSubtitle:
      "Pick a role to highlight the highest-impact peer comparisons and code-grounded suites across all 20 benchmark pages.",
    roleGroupAria: "Creator role focus filter",
    peerEyebrow: "11 PEER-TO-PEER DOMAIN BENCHMARKS",
    peerTitle: "11 Interactive Multi-Axis Radar Peer Comparison Domains",
    peerSubtitle:
      "Mix and match 2 to 4 real services on each page with interactive OKLCH radar charts, grouped bars and candid Current vs Target boundaries.",
    roleMatchBadge: "Role Top Pick",
    stageMatchBadge: "Selected Stage",
    lifecycleEyebrow: "7-STAGE FULL PRODUCTION LIFECYCLE MAP",
    lifecycleTitle: "7-Stage End-to-End Webtoon Production Lifecycle Map",
    lifecycleSubtitle:
      "Covers every stage without gaps: Story/Script, Drawing & 3D, Collab Plaza & Global Sourcing, QA & Rights BOM, Lettering & L10n, Delivery/Serialization/Issue Ops, and Ops/Fandom Analytics/Monetization/Automation.",
    lifecycleAllBtn: "Show all 7 stages",
    servicesUnit: "peers",
    axesUnit: "axes",
    openPeer: "Open peer matrix",
  },
} as const;

export function BenchmarkHubRoleExplorer(
  props: BenchmarkHubRoleExplorerProps,
): ReactElement {
  const { locale, granularSuiteCount, selectedRoleId, onSelectRole } = props;
  const copy = COPY[locale];
  const [selectedStageId, setSelectedStageId] = useState<ProductionLifecycleStageId | "all">("all");

  const totalPeerDomains = BENCHMARK_PEER_DOMAIN_CATALOG.length;
  const totalPeerProfiles = BENCHMARK_PEER_DOMAIN_CATALOG.reduce(
    (sum, item) => sum + item.serviceCount,
    0,
  );
  const totalBenchmarkPages =
    BENCHMARK_TOTAL_HUB_PAGES +
    totalPeerDomains +
    granularSuiteCount +
    BENCHMARK_TOTAL_OVERVIEW_PAGES;

  const activeRole =
    CREATOR_BENCHMARK_ROLES.find((role) => role.id === selectedRoleId) ??
    CREATOR_BENCHMARK_ROLES[0];

  return (
    <div className="mt-8 space-y-8">
      {/* 전체 벤치마크 커버리지 요약 스트립 (11대 상호 비교 · 96건 프로필 · 5종 코드 실측 · 20페이지) */}
      <section
        aria-label={copy.coverageAria}
        data-testid="benchmark-total-coverage-strip"
        className="rounded-3xl border border-line/80 bg-panel/85 p-5 shadow-sm sm:p-6"
      >
        <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <div className="rounded-2xl border border-line/75 bg-card px-4 py-3.5">
            <dd className="font-display text-2xl font-black tabular-nums text-fg sm:text-3xl">
              {totalPeerDomains}
            </dd>
            <dt className="mt-1 break-keep text-xs font-semibold text-fg-3">
              {copy.covPeerDomains}
            </dt>
          </div>
          <div className="rounded-2xl border border-line/75 bg-card px-4 py-3.5">
            <dd className="font-display text-2xl font-black tabular-nums text-accent sm:text-3xl">
              {totalPeerProfiles}
            </dd>
            <dt className="mt-1 break-keep text-xs font-semibold text-fg-3">
              {copy.covPeerProfiles}
            </dt>
          </div>
          <div className="rounded-2xl border border-line/75 bg-card px-4 py-3.5">
            <dd className="font-display text-2xl font-black tabular-nums text-fg sm:text-3xl">
              {granularSuiteCount}
            </dd>
            <dt className="mt-1 break-keep text-xs font-semibold text-fg-3">
              {copy.covGranular}
            </dt>
          </div>
          <div className="rounded-2xl border border-line/75 bg-card px-4 py-3.5">
            <dd className="font-display text-2xl font-black tabular-nums text-good sm:text-3xl">
              {totalBenchmarkPages}
            </dd>
            <dt className="mt-1 break-keep text-xs font-semibold text-fg-3">
              {copy.covTotalPages}
            </dt>
          </div>
        </dl>
      </section>

      {/* 창작자 직군 포커스 필터 */}
      <section
        aria-labelledby="benchmark-role-focus-heading"
        data-testid="benchmark-role-filter"
        className="rounded-3xl border border-line/80 bg-card p-5 shadow-sm sm:p-6 space-y-4"
      >
        <div className="space-y-1.5">
          <p className="inline-flex items-center gap-1.5 font-display text-xs font-bold tracking-[0.12em] text-accent uppercase">
            <Users size={14} aria-hidden="true" />
            <span>{copy.roleEyebrow}</span>
          </p>
          <h2 id="benchmark-role-focus-heading" className="break-keep text-xl font-black text-fg sm:text-2xl">
            {copy.roleTitle}
          </h2>
          <p className="max-w-3xl break-keep text-sm leading-6 text-fg-2">{copy.roleSubtitle}</p>
        </div>

        <div
          role="group"
          aria-label={copy.roleGroupAria}
          className="flex flex-wrap gap-2"
        >
          {CREATOR_BENCHMARK_ROLES.map((role) => {
            const isActive = role.id === selectedRoleId;
            return (
              <button
                key={role.id}
                type="button"
                data-testid={`benchmark-role-btn-${role.id}`}
                aria-pressed={isActive}
                onClick={() => onSelectRole(role.id)}
                className={cn(
                  "inline-flex min-h-11 flex-col items-start justify-center rounded-xl border px-3.5 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
                  isActive
                    ? "border-accent bg-accent text-on-accent"
                    : "border-line bg-panel text-fg-2 hover:border-line-strong hover:text-fg",
                )}
              >
                <span className="text-xs font-bold">{pickBenchmarkText(role.label, locale)}</span>
                <span className={cn("text-[10px]", isActive ? "opacity-90" : "text-fg-3")}>
                  {pickBenchmarkText(role.shortHint, locale)}
                </span>
              </button>
            );
          })}
        </div>

        <p
          role="status"
          aria-live="polite"
          data-testid="benchmark-role-status"
          className="rounded-xl border border-line/70 bg-panel/75 px-4 py-2.5 text-xs font-semibold text-fg-2 break-keep"
        >
          {pickBenchmarkText(activeRole.summary, locale)}
        </p>
      </section>

      {/* 웹툰 전 프로덕션 7대 라이프사이클 공정 지도 */}
      <section
        aria-labelledby="benchmark-lifecycle-map-heading"
        data-testid="benchmark-lifecycle-map"
        className="rounded-3xl border border-line/80 bg-panel/80 p-5 shadow-sm sm:p-6 space-y-4"
      >
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="space-y-1">
            <p className="inline-flex items-center gap-1.5 font-display text-xs font-bold tracking-[0.12em] text-accent uppercase">
              <Workflow size={14} aria-hidden="true" />
              <span>{copy.lifecycleEyebrow}</span>
            </p>
            <h2 id="benchmark-lifecycle-map-heading" className="break-keep text-xl font-black text-fg sm:text-2xl">
              {copy.lifecycleTitle}
            </h2>
            <p className="max-w-3xl break-keep text-xs leading-5 text-fg-2 sm:text-sm">{copy.lifecycleSubtitle}</p>
          </div>
          {selectedStageId !== "all" ? (
            <button
              type="button"
              data-testid="benchmark-lifecycle-reset"
              onClick={() => setSelectedStageId("all")}
              className="inline-flex min-h-11 items-center rounded-xl border border-line-strong bg-card px-3.5 text-xs font-bold text-fg hover:border-accent hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              {copy.lifecycleAllBtn}
            </button>
          ) : null}
        </div>

        <ol className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
          {PRODUCTION_LIFECYCLE_STAGES.map((stage) => {
            const isStageActive = selectedStageId === stage.id;
            return (
              <li key={stage.id} className="flex">
                <button
                  type="button"
                  data-testid={`benchmark-lifecycle-stage-${stage.id}`}
                  aria-pressed={isStageActive}
                  onClick={() => setSelectedStageId((curr) => (curr === stage.id ? "all" : stage.id))}
                  className={cn(
                    "flex min-h-11 w-full flex-col justify-between gap-2 rounded-2xl border p-3.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
                    isStageActive
                      ? "border-accent bg-accent-soft text-fg ring-1 ring-accent/40"
                      : "border-line/80 bg-card text-fg hover:border-line-strong",
                  )}
                >
                  <div className="space-y-1">
                    <span className="inline-flex items-center gap-1 rounded-full border border-line bg-panel px-2 py-0.5 font-display text-[10px] font-black tabular-nums text-accent">
                      0{stage.stepNumber}
                    </span>
                    <p className="break-keep text-xs font-black text-fg">
                      {pickBenchmarkText(stage.label, locale)}
                    </p>
                    <p className="break-keep text-[11px] leading-4 text-fg-3">
                      {pickBenchmarkText(stage.scope, locale)}
                    </p>
                  </div>
                </button>
              </li>
            );
          })}
        </ol>
      </section>

      {/* 11대 영역별 서비스 상호 비교 도메인 그리드 */}
      <section aria-labelledby="benchmark-peer-domains-heading" className="space-y-4">
        <div className="space-y-1">
          <p className="inline-flex items-center gap-1.5 font-display text-xs font-bold tracking-[0.12em] text-accent uppercase">
            <Compass size={14} aria-hidden="true" />
            <span>{copy.peerEyebrow}</span>
          </p>
          <h2 id="benchmark-peer-domains-heading" className="break-keep text-2xl font-black text-fg sm:text-3xl">
            {copy.peerTitle}
          </h2>
          <p className="max-w-3xl break-keep text-sm leading-6 text-fg-2">{copy.peerSubtitle}</p>
        </div>

        <ul
          data-testid="benchmark-peer-domains-grid"
          className="grid gap-3.5 sm:grid-cols-2 xl:grid-cols-3"
        >
          {BENCHMARK_PEER_DOMAIN_CATALOG.map((domain) => {
            const isRoleMatch =
              selectedRoleId !== "all" && domain.roleIds.includes(selectedRoleId);
            const isStageMatch =
              selectedStageId !== "all" && domain.lifecycleStageIds.includes(selectedStageId);
            const hasActiveFilter = selectedRoleId !== "all" || selectedStageId !== "all";
            const isDimmed =
              (selectedRoleId !== "all" && !isRoleMatch) ||
              (selectedStageId !== "all" && !isStageMatch);
            const isHighlighted = hasActiveFilter && !isDimmed;

            return (
              <li key={domain.id} className="flex">
                <article
                  data-testid={`benchmark-peer-domain-card-${domain.id}`}
                  data-role-highlighted={isRoleMatch ? "true" : "false"}
                  data-stage-highlighted={isStageMatch ? "true" : "false"}
                  data-spectrum-domain={domain.spectrumDomain}
                  className={cn(
                    "spectrum-gallery-frame flex w-full flex-col justify-between gap-3.5 rounded-3xl border p-5 transition-[border-color,opacity,transform] duration-150 motion-reduce:transition-none",
                    isHighlighted
                      ? "border-accent bg-card ring-1 ring-accent/40"
                      : "border-line/80 bg-card hover:border-line-strong",
                    isDimmed && "opacity-55",
                  )}
                >
                  <div className="space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1 rounded-full border border-line bg-panel px-2.5 py-0.5 text-[11px] font-bold tabular-nums text-fg-2">
                        <Layers3 size={11} aria-hidden="true" />
                        {domain.serviceCount} {copy.servicesUnit} · {domain.axisCount} {copy.axesUnit}
                      </span>
                      {isHighlighted ? (
                        <span
                          data-testid={`benchmark-peer-role-badge-${domain.id}`}
                          className="inline-flex items-center gap-1 rounded-full border border-accent bg-accent-soft px-2.5 py-0.5 text-[11px] font-bold text-accent"
                        >
                          <CheckCircle2 size={11} aria-hidden="true" />
                          {isStageMatch ? copy.stageMatchBadge : copy.roleMatchBadge}
                        </span>
                      ) : null}
                    </div>
                    <h3 className="break-keep text-base font-black text-fg">
                      {pickBenchmarkText(domain.label, locale)}
                    </h3>
                    <p className="break-keep text-xs leading-5 text-fg-2">
                      {pickBenchmarkText(domain.summary, locale)}
                    </p>
                    <p className="text-[11px] font-medium text-fg-3">{domain.samplePeers}</p>
                  </div>

                  <div className="flex items-center justify-end border-t border-line/60 pt-3">
                    <Link
                      href={domain.path}
                      className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line-strong bg-panel px-3.5 text-xs font-bold text-fg transition-colors hover:border-accent hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                    >
                      <span>{copy.openPeer}</span>
                      <ArrowRight size={13} aria-hidden="true" />
                    </Link>
                  </div>
                </article>
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}
