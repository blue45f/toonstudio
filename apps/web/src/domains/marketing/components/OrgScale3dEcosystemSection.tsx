/**
 * 4단계 조직 규모별 3D 에셋·세계관 공유 생태계 & 멀티-툴 3D 파이프라인 인터랙티브 섹션.
 *
 * - Calm Atelier 토큰(#FAF8F3 -> #F3F0E8 -> #FFFFFF, Botanical Forest #1F4435) 준수
 * - WAI-ARIA 4단계 조직 세그먼트 탭(ArrowLeft/Right/Up/Down + Home/End + 수정키 가드)
 * - 320px~1440px 가로 넘침 없는 인라인 고대비·인쇄 대응 파이프라인 SVG 다이어그램
 * - 현재 적용(Current) vs 단계 확장(Roadmap) 정직 구분 및 5대 크로스-엔진 3D 레시피
 */

import {
  Building2,
  FileCode2,
  Layers,
  ShieldCheck,
  User,
  Users,
  Workflow,
} from "lucide-react";
import { useId, useRef, useState, type KeyboardEvent, type ReactElement } from "react";

import {
  CROSS_ENGINE_3D_RECIPES,
  MATURITY_LABELS,
  MULTI_TOOL_PIPELINE_STAGES,
  ORG_SCALE_TIERS,
  getOrgTierById,
  resolveOrgTierId,
  type CapabilityMaturity,
  type OrgScaleLocale,
  type OrgScaleText,
  type OrgTierId,
  type PipelineStageId,
} from "./org-scale-3d-ecosystem-data";

import { wrapSvgText } from "@/shared/lib/svg-text-wrap";
import { cn } from "@/shared/lib/utils";

import "./org-scale-3d-ecosystem.css";

export interface OrgScale3dEcosystemSectionProps {
  readonly locale?: OrgScaleLocale;
  readonly initialTier?: OrgTierId;
  readonly className?: string;
}

const COPY = {
  ko: {
    eyebrow: "ORG-SCALE 3D ECOSYSTEM · 4-TIER COLLABORATION & MULTI-TOOL PIPELINE",
    title: "1인 작가부터 500인 IP 기업까지 — 4단계 3D 에셋·세계관 공유 생태계",
    subtitle:
      "조직 규모가 커져도 3D 배경·캐릭터 Canon·상업 권리 검사가 끊기지 않도록 4단계 운영 체계와 5단계 멀티-툴 3D 파이프라인을 한 화면에서 확인합니다.",
    tablistAria: "조직 규모 4단계 선택 탭",
    honestyLead: "현재 적용과 단계 확장 분리 원칙",
    honestyBody:
      "실제 저장소 코드로 동작하는 기능만 '현재 적용'으로, 설계·기반 구축 뒤 순차 투입하는 기능은 '단계 확장'으로 나누어 표시합니다.",
    statCurrent: "선택 조직 현재 적용",
    statRoadmap: "선택 조직 단계 확장",
    statAssetModel: "에셋 공유 구조",
    statCanonModel: "세계관 Canon 운영",
    capabilitiesHeading: "핵심 협업·공유 기능 구성",
    honestScopeLabel: "적용 범위",
    evidenceLabel: "참조 코드",
    pipelineHeading: "멀티-툴 3D 고품질 파이프라인 흐름",
    pipelineNote:
      "작가 원화 1장에서 0원 전처리·스마트 토폴로지·Blender 5.3 VRM 1.0/VRMA를 거쳐 KTX2+Meshopt+LOD 및 Rights BOM 자동 게이트로 이어집니다.",
    pipelineLegendPrimary: "선택 조직 핵심 적용 구간",
    pipelineLegendShared: "공통 파이프라인 구간",
    recipesHeading: "5대 크로스-엔진 고품질 3D 레시피",
    recipesSubtitle:
      "웹툰 실무에서 반복 소요가 큰 캐릭터 30컷, 한국 배경 컷어웨이, 5계절 스킨, 화이트모델 채색, 모션·실물 굿즈 공정을 표준 레시피로 묶었습니다.",
    recipeMatched: "선택 조직 추천",
    recipeScopeLabel: "구현 범위",
  },
  en: {
    eyebrow: "ORG-SCALE 3D ECOSYSTEM · 4-TIER COLLABORATION & MULTI-TOOL PIPELINE",
    title: "Solo Creators to 500+ IP Houses — 4-Tier 3D Asset & Worldview Ecosystem",
    subtitle:
      "Inspect how ToonStudio scales 3D scene sharing, canonical worldviews, rights enforcement and its 5-stage multi-tool 3D pipeline across four organization tiers.",
    tablistAria: "Select organization scale tier",
    honestyLead: "Current vs Roadmap separation",
    honestyBody:
      "Features backed by live repository modules are marked Current; staged expansions built atop existing foundations are marked Roadmap.",
    statCurrent: "Current in this tier",
    statRoadmap: "Roadmap in this tier",
    statAssetModel: "Asset sharing model",
    statCanonModel: "Canon governance",
    capabilitiesHeading: "Core Collaboration & Sharing Capabilities",
    honestScopeLabel: "Scope",
    evidenceLabel: "Code ref",
    pipelineHeading: "Multi-Tool High-Quality 3D Pipeline Flow",
    pipelineNote:
      "Connects creator art through zero-cost prep, smart topology & part splitting, Blender 5.3 cutaway + VRM 1.0/VRMA, into KTX2+Meshopt+LOD and the Rights BOM gate.",
    pipelineLegendPrimary: "Priority stage for selected tier",
    pipelineLegendShared: "Shared pipeline stage",
    recipesHeading: "Five Cross-Engine High-Quality 3D Recipes",
    recipesSubtitle:
      "Standardizes recurring webtoon production tasks across 30-cut VRM characters, modular Korean interiors, 5-season skins, UV white models and motion/merch output.",
    recipeMatched: "Matched to tier",
    recipeScopeLabel: "Scope",
  },
} as const;

function pick(text: OrgScaleText, locale: OrgScaleLocale): string {
  return locale === "en" ? text.en : text.ko;
}

function maturityClass(maturity: CapabilityMaturity): string {
  return maturity === "current" ? "ose-badge ose-badge-current" : "ose-badge ose-badge-roadmap";
}

function maturityGlyph(maturity: CapabilityMaturity): string {
  return maturity === "current" ? "●" : "◎";
}

function renderTierIcon(tierId: OrgTierId): ReactElement {
  if (tierId === "solo") return <User size={15} aria-hidden="true" />;
  if (tierId === "duo") return <Users size={15} aria-hidden="true" />;
  if (tierId === "small-studio") return <Layers size={15} aria-hidden="true" />;
  return <Building2 size={15} aria-hidden="true" />;
}

interface PipelineNodeLayout {
  readonly id: PipelineStageId;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

const PIPELINE_NODE_LAYOUTS: readonly PipelineNodeLayout[] = Object.freeze([
  { id: "concept-input", x: 16, y: 18, width: 212, height: 112 },
  { id: "zero-cost-prep", x: 254, y: 18, width: 212, height: 112 },
  { id: "topology-parts", x: 492, y: 18, width: 212, height: 112 },
  { id: "blender-vrm", x: 36, y: 174, width: 304, height: 112 },
  { id: "optimize-rights-gate", x: 380, y: 174, width: 304, height: 112 },
]);

function MultiToolPipelineSvg(props: {
  readonly locale: OrgScaleLocale;
  readonly activeTierLabel: string;
  readonly highlightedStages: readonly PipelineStageId[];
  readonly note: string;
}): ReactElement {
  const { locale, activeTierLabel, highlightedStages, note } = props;
  const uid = useId();
  const arrowMarkerId = `${uid}-arrow`;
  const highlightedSet = new Set(highlightedStages);
  const svgAria =
    locale === "en"
      ? `5-stage multi-tool 3D pipeline diagram highlighted for ${activeTierLabel}`
      : `${activeTierLabel} 기준 5단계 멀티-툴 3D 파이프라인 흐름 SVG 다이어그램`;

  return (
    <>
      {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- 가로 스크롤 영역의 키보드 접근성(WCAG 2.1.1 / scrollable-region-focusable) 보장 */}
      <div tabIndex={0} role="region" aria-label={svgAria} className="overflow-x-auto focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
      <svg
        data-testid="org-scale-pipeline-svg"
        viewBox="0 0 720 304"
        role="img"
        aria-label={svgAria}
        aria-describedby={`${uid}-pipeline-sr`}
        className="mx-auto block h-auto w-full min-w-[45rem] max-w-[48rem]"
      >
        <title>{svgAria}</title>
        <desc>{note}</desc>
        <defs>
          <marker
            id={arrowMarkerId}
            viewBox="0 0 10 10"
            refX="8"
            refY="5"
            markerWidth="6"
            markerHeight="6"
            orient="auto-start-reverse"
          >
            <path d="M 0 1 L 10 5 L 0 9 z" fill="var(--ose-forest)" />
          </marker>
        </defs>

        {/* Row 1 connectors: 01 -> 02 -> 03 */}
        <line
          x1="228"
          y1="74"
          x2="250"
          y2="74"
          stroke="var(--ose-forest)"
          strokeWidth="2"
          markerEnd={`url(#${arrowMarkerId})`}
        />
        <line
          x1="466"
          y1="74"
          x2="488"
          y2="74"
          stroke="var(--ose-forest)"
          strokeWidth="2"
          markerEnd={`url(#${arrowMarkerId})`}
        />
        {/* Serpentine connector: 03 -> 04 */}
        <path
          d="M 598 130 L 598 152 L 188 152 L 188 170"
          fill="none"
          stroke="var(--ose-forest)"
          strokeWidth="2"
          strokeLinejoin="round"
          markerEnd={`url(#${arrowMarkerId})`}
        />
        {/* Row 2 connector: 04 -> 05 */}
        <line
          x1="340"
          y1="230"
          x2="376"
          y2="230"
          stroke="var(--ose-forest)"
          strokeWidth="2"
          markerEnd={`url(#${arrowMarkerId})`}
        />

        {MULTI_TOOL_PIPELINE_STAGES.map((stage, index) => {
          const layout = PIPELINE_NODE_LAYOUTS[index]!;
          const isHighlighted = highlightedSet.has(stage.id);
          const title = pick(stage.shortLabel, locale);
          const detail = pick(stage.detail, locale);
          const textMaxWidth = layout.width - 24;
          const titleLines = wrapSvgText(title, {
            maxWidth: textMaxWidth,
            fontSize: 12.5,
            maxLines: 2,
            bold: true,
          });
          const detailLines = wrapSvgText(detail, {
            maxWidth: textMaxWidth,
            fontSize: 10.5,
            maxLines: 2,
          });
          const titleStartY = titleLines.length > 1 ? layout.y + 46 : layout.y + 52;
          const detailStartY = layout.y + 84;

          return (
            <g
              key={stage.id}
              data-testid={`pipeline-stage-node-${stage.id}`}
              data-stage-highlighted={isHighlighted ? "true" : "false"}
            >
              <title>{`${stage.stepNumber}. ${title} — ${detail}`}</title>
              <rect
                x={layout.x}
                y={layout.y}
                width={layout.width}
                height={layout.height}
                rx={12}
                fill={isHighlighted ? "var(--ose-canvas)" : "var(--ose-card)"}
                stroke={isHighlighted ? "var(--ose-forest)" : "var(--ose-border-strong)"}
                strokeWidth={isHighlighted ? 2 : 1.2}
              />
              <rect
                x={layout.x + 12}
                y={layout.y + 11}
                width={32}
                height={20}
                rx={10}
                fill={isHighlighted ? "var(--ose-forest)" : "var(--ose-linen)"}
              />
              <text
                x={layout.x + 28}
                y={layout.y + 21}
                fill={isHighlighted ? "var(--ose-on-forest)" : "var(--ose-ink)"}
                fontSize="10"
                fontWeight="700"
                textAnchor="middle"
                dominantBaseline="middle"
              >
                {stage.stepNumber}
              </text>
              {isHighlighted ? (
                <text
                  x={layout.x + layout.width - 12}
                  y={layout.y + 21}
                  fill="var(--ose-forest)"
                  fontSize="9.5"
                  fontWeight="700"
                  textAnchor="end"
                  dominantBaseline="middle"
                >
                  {locale === "en" ? "● Priority" : "● 핵심"}
                </text>
              ) : null}
              <text
                x={layout.x + 12}
                y={titleStartY}
                fill="var(--ose-ink)"
                fontSize="12.5"
                fontWeight="700"
              >
                {titleLines.map((line, lineIdx) => (
                  <tspan key={`${stage.id}-t-${lineIdx}`} x={layout.x + 12} dy={lineIdx === 0 ? 0 : 15}>
                    {line}
                  </tspan>
                ))}
              </text>
              <text
                x={layout.x + 12}
                y={detailStartY}
                fill="var(--ose-ink-muted)"
                fontSize="10.5"
                fontWeight="500"
              >
                {detailLines.map((line, lineIdx) => (
                  <tspan key={`${stage.id}-d-${lineIdx}`} x={layout.x + 12} dy={lineIdx === 0 ? 0 : 13}>
                    {line}
                  </tspan>
                ))}
              </text>
            </g>
          );
        })}
      </svg>
      </div>

      <ol id={`${uid}-pipeline-sr`} className="sr-only">
        {MULTI_TOOL_PIPELINE_STAGES.map((stage) => (
          <li key={`sr-${stage.id}`}>
            {stage.stepNumber}. {pick(stage.shortLabel, locale)} — {pick(stage.detail, locale)}
          </li>
        ))}
      </ol>
    </>
  );
}

export function OrgScale3dEcosystemSection(
  props: OrgScale3dEcosystemSectionProps = {},
): ReactElement {
  const locale: OrgScaleLocale = props.locale === "en" ? "en" : "ko";
  const copy = COPY[locale];
  const uid = useId();

  const [activeTierId, setActiveTierId] = useState<OrgTierId>(() => resolveOrgTierId(props.initialTier));
  const tabRefs = useRef<Partial<Record<OrgTierId, HTMLButtonElement | null>>>({});

  const activeTier = getOrgTierById(activeTierId);
  const tierCurrentCount = activeTier.capabilities.filter((item) => item.maturity === "current").length;
  const tierRoadmapCount = activeTier.capabilities.filter((item) => item.maturity === "roadmap").length;

  const liveAnnouncement =
    locale === "en"
      ? `Selected tier: ${activeTier.label.en} — ${tierCurrentCount} Current, ${tierRoadmapCount} Roadmap capabilities.`
      : `선택한 조직 단계: ${activeTier.label.ko} — 현재 적용 ${tierCurrentCount}건, 단계 확장 ${tierRoadmapCount}건.`;

  const handleTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const count = ORG_SCALE_TIERS.length;
    let nextIndex: number | null = null;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") nextIndex = (index + 1) % count;
    else if (event.key === "ArrowLeft" || event.key === "ArrowUp") nextIndex = (index - 1 + count) % count;
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = count - 1;
    if (nextIndex === null) return;

    event.preventDefault();
    const nextTier = ORG_SCALE_TIERS[nextIndex];
    if (!nextTier) return;
    setActiveTierId(nextTier.id);
    tabRefs.current[nextTier.id]?.focus();
  };

  return (
    <section
      data-testid="org-scale-3d-ecosystem-section"
      aria-labelledby={`${uid}-heading`}
      className={cn("ose-root ose-shell rounded-2xl p-5 sm:p-7 space-y-6", props.className)}
    >
      <header className="space-y-4">
        <div className="space-y-2">
          <p className="ose-eyebrow inline-flex items-center gap-2 font-display text-xs font-bold tracking-[0.025em]">
            <Workflow size={15} aria-hidden="true" />
            <span>{copy.eyebrow}</span>
          </p>
          <h2 id={`${uid}-heading`} className="ose-ink text-xl font-bold tracking-tight [text-wrap:balance] sm:text-2xl">
            {copy.title}
          </h2>
          <p className="ose-muted max-w-4xl text-sm leading-6">{copy.subtitle}</p>
        </div>

        <div className="ose-linen flex items-start gap-2.5 rounded-xl px-4 py-3 text-xs leading-5 ose-muted">
          <ShieldCheck size={16} className="ose-eyebrow mt-0.5 shrink-0" aria-hidden="true" />
          <p>
            <strong className="ose-ink font-bold">{copy.honestyLead}: </strong>
            {copy.honestyBody}
          </p>
        </div>
      </header>

      {/* 4단계 조직 규모 세그먼트 셀렉터 (외부 rounded-2xl p-2 -> 내부 rounded-lg 동심원 곡률) */}
      <div
        role="tablist"
        aria-label={copy.tablistAria}
        className="ose-linen grid grid-cols-1 gap-2 rounded-2xl p-2 sm:grid-cols-2 lg:grid-cols-4"
      >
        {ORG_SCALE_TIERS.map((tier, index) => {
          const isSelected = tier.id === activeTier.id;
          const tabId = `${uid}-tab-${tier.id}`;
          const panelId = `${uid}-panel-${tier.id}`;
          return (
            <button
              key={tier.id}
              ref={(node) => {
                tabRefs.current[tier.id] = node;
              }}
              id={tabId}
              type="button"
              role="tab"
              aria-selected={isSelected}
              aria-controls={panelId}
              tabIndex={isSelected ? 0 : -1}
              data-testid={`org-tier-tab-${tier.id}`}
              onClick={() => setActiveTierId(tier.id)}
              onKeyDown={(event) => handleTabKeyDown(event, index)}
              className={cn(
                "ose-interactive flex min-h-11 flex-col items-start justify-center rounded-lg px-3.5 py-2.5 text-left motion-safe:enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:active:scale-100",
                isSelected ? "ose-tab-active" : "ose-tab",
              )}
            >
              <span className="inline-flex items-center gap-1.5 text-xs font-bold sm:text-sm">
                {renderTierIcon(tier.id)}
                <span>{pick(tier.label, locale)}</span>
              </span>
              <span className="mt-0.5 text-xs opacity-85">
                {pick(tier.headcountBadge, locale)}
              </span>
            </button>
          );
        })}
      </div>

      <p
        data-testid="org-scale-live-status"
        aria-live="polite"
        aria-atomic="true"
        className="ose-linen rounded-xl px-3.5 py-2 text-xs font-semibold ose-muted"
      >
        {liveAnnouncement}
      </p>

      {/* 활성 조직 단계 상세 패널 */}
      <div
        id={`${uid}-panel-${activeTier.id}`}
        role="tabpanel"
        aria-labelledby={`${uid}-tab-${activeTier.id}`}
        data-testid={`org-tier-panel-${activeTier.id}`}
        className="space-y-5"
      >
        <div className="ose-card rounded-2xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="ose-ink text-lg font-bold tracking-tight">
              {pick(activeTier.label, locale)}
            </h3>
            <span className="ose-linen rounded-full px-3 py-1 text-xs font-bold ose-ink">
              {pick(activeTier.headcountBadge, locale)}
            </span>
          </div>
          <p className="ose-muted text-sm leading-6">{pick(activeTier.summary, locale)}</p>

          <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="ose-linen flex flex-col-reverse rounded-xl px-3.5 py-3">
              <dt className="ose-subtle mt-1 text-xs font-semibold">{copy.statCurrent}</dt>
              <dd className="ose-eyebrow font-display text-2xl font-bold tabular-nums">
                {tierCurrentCount}
              </dd>
            </div>
            <div className="ose-linen flex flex-col-reverse rounded-xl px-3.5 py-3">
              <dt className="ose-subtle mt-1 text-xs font-semibold">{copy.statRoadmap}</dt>
              <dd className="ose-ink font-display text-2xl font-bold tabular-nums">
                {tierRoadmapCount}
              </dd>
            </div>
            <div className="ose-linen rounded-xl px-3.5 py-3">
              <dt className="ose-subtle text-xs font-semibold">{copy.statAssetModel}</dt>
              <dd className="ose-ink mt-1 text-xs font-bold leading-5">
                {pick(activeTier.assetSharingModel, locale)}
              </dd>
            </div>
            <div className="ose-linen rounded-xl px-3.5 py-3">
              <dt className="ose-subtle text-xs font-semibold">{copy.statCanonModel}</dt>
              <dd className="ose-ink mt-1 text-xs font-bold leading-5">
                {pick(activeTier.canonGovernanceModel, locale)}
              </dd>
            </div>
          </dl>
        </div>

        <div className="space-y-3">
          <h3 className="ose-ink text-base font-bold tracking-tight">
            {copy.capabilitiesHeading}
          </h3>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {activeTier.capabilities.map((cap) => (
              <article
                key={cap.id}
                data-testid={`org-capability-${cap.id}`}
                data-maturity={cap.maturity}
                className="ose-card flex flex-col justify-between gap-3 rounded-2xl p-4 sm:p-5"
              >
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="ose-linen rounded-full px-2.5 py-0.5 text-xs font-bold ose-ink">
                      {pick(cap.category, locale)}
                    </span>
                    <span className={maturityClass(cap.maturity)}>
                      <span aria-hidden="true">{maturityGlyph(cap.maturity)}</span>
                      {pick(MATURITY_LABELS[cap.maturity], locale)}
                    </span>
                  </div>
                  <h4 className="ose-ink text-sm font-bold leading-5 sm:text-base">
                    {pick(cap.title, locale)}
                  </h4>
                  <p className="ose-muted text-xs leading-6">{pick(cap.detail, locale)}</p>
                </div>

                <div className="space-y-2 border-t ose-divider pt-3 text-xs">
                  <p className="ose-muted leading-5">
                    <strong className="ose-ink">{copy.honestScopeLabel}: </strong>
                    {pick(cap.honestNote, locale)}
                  </p>
                  {cap.evidencePath ? (
                    <p className="ose-subtle flex items-center gap-1.5 font-mono text-xs">
                      <FileCode2 size={13} className="shrink-0" aria-hidden="true" />
                      <span className="truncate" title={cap.evidencePath}>
                        {copy.evidenceLabel}: {cap.evidencePath}
                      </span>
                    </p>
                  ) : null}
                </div>
              </article>
            ))}
          </div>
        </div>
      </div>

      {/* 멀티-툴 3D 고품질 파이프라인 인라인 SVG 다이어그램 */}
      <div className="ose-card rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <h3 className="ose-ink text-base font-bold tracking-tight sm:text-lg">
              {copy.pipelineHeading}
            </h3>
            <p className="ose-muted max-w-3xl text-xs leading-5 sm:text-sm">
              {copy.pipelineNote}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
            <span className="ose-badge ose-badge-current">
              <span aria-hidden="true">●</span>
              {copy.pipelineLegendPrimary}
            </span>
            <span className="ose-badge ose-muted">{copy.pipelineLegendShared}</span>
          </div>
        </div>

        <div className="ose-svg-frame rounded-xl p-3 sm:p-4">
          <MultiToolPipelineSvg
            locale={locale}
            activeTierLabel={pick(activeTier.label, locale)}
            highlightedStages={activeTier.activePipelineStageIds}
            note={copy.pipelineNote}
          />
        </div>
      </div>

      {/* 5대 크로스-엔진 고품질 3D 레시피 카드 */}
      <div className="space-y-3">
        <div className="space-y-1">
          <h3 className="ose-ink text-base font-bold tracking-tight sm:text-lg">
            {copy.recipesHeading}
          </h3>
          <p className="ose-muted max-w-3xl text-xs leading-5 sm:text-sm">
            {copy.recipesSubtitle}
          </p>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {CROSS_ENGINE_3D_RECIPES.map((recipe, index) => {
            const isMatched = recipe.recommendedTiers.includes(activeTier.id);
            const isFullWidthFooterCard = index === CROSS_ENGINE_3D_RECIPES.length - 1;
            return (
              <article
                key={recipe.id}
                data-testid={`cross-engine-recipe-${recipe.id}`}
                data-maturity={recipe.maturity}
                data-tier-matched={isMatched ? "true" : "false"}
                className={cn(
                  "flex flex-col justify-between gap-3 rounded-2xl p-4 sm:p-5",
                  isMatched ? "ose-card-featured" : "ose-card",
                  isFullWidthFooterCard && "md:col-span-2",
                )}
              >
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="ose-linen rounded-full px-2.5 py-0.5 font-mono text-xs font-bold ose-ink">
                        {pick(recipe.badge, locale)}
                      </span>
                      {isMatched ? (
                        <span className="ose-badge ose-badge-match">{copy.recipeMatched}</span>
                      ) : null}
                    </div>
                    <span className={maturityClass(recipe.maturity)}>
                      <span aria-hidden="true">{maturityGlyph(recipe.maturity)}</span>
                      {pick(MATURITY_LABELS[recipe.maturity], locale)}
                    </span>
                  </div>

                  <h4 className="ose-ink text-sm font-bold leading-5 sm:text-base">
                    {pick(recipe.title, locale)}
                  </h4>
                  <p className="ose-muted text-xs leading-6">{pick(recipe.summary, locale)}</p>

                  <ul className="flex flex-wrap gap-1.5" aria-label={pick(recipe.title, locale)}>
                    {recipe.outputFormats.map((format) => (
                      <li
                        key={`${recipe.id}-${format}`}
                        className="ose-linen rounded-md px-2 py-0.5 font-mono text-xs font-semibold ose-ink"
                      >
                        {format}
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="space-y-1.5 border-t ose-divider pt-3 text-xs">
                  <p className="ose-muted leading-5">
                    <strong className="ose-ink">{copy.recipeScopeLabel}: </strong>
                    {pick(recipe.honestScope, locale)}
                  </p>
                  <p className="ose-subtle flex items-center gap-1.5 font-mono text-xs">
                    <FileCode2 size={13} className="shrink-0" aria-hidden="true" />
                    <span className="truncate" title={recipe.evidencePath}>
                      {recipe.evidencePath}
                    </span>
                  </p>
                </div>
              </article>
            );
          })}
        </div>
      </div>
    </section>
  );
}
