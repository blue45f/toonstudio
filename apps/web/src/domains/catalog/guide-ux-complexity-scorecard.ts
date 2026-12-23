import { PLATFORMS } from "@/shared/lib/platforms";
import { PLATFORM_REACH_WEIGHT, RANK_AXES } from "@/shared/lib/ranking";
import { GENRES } from "@/shared/lib/taxonomy";
import type { PlatformId } from "@/shared/lib/types";

export type AuditedSurfaceId = "site-shell" | "explore" | "guide" | "ranking" | "hiring-plaza";

export interface SurfaceUxAuditSpec {
  readonly id: AuditedSurfaceId;
  readonly routePath: string;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly summaryKo: string;
  readonly summaryEn: string;
  readonly sourceFiles: readonly string[];
  readonly beforeFirstScreenControls: number;
  readonly afterFirstScreenControls: number;
  readonly foldedControlsCount: number;
  readonly detailsSectionsCount: number;
  readonly beforeVisibleChunks: number;
  readonly afterVisibleChunks: number;
  readonly auditedTouchControls: number;
  readonly compliantTouchControls: number;
  readonly jargonExposureCount: number;
  readonly keepAllApplied: boolean;
  readonly reducedMotionSafe: boolean;
  readonly webkitBackdropPaired: boolean;
}

export interface SurfaceUxScorecardRow extends SurfaceUxAuditSpec {
  readonly totalControlsCount: number;
  readonly disclosureFoldRatePct: number;
  readonly touchCompliancePct: number;
  readonly beforeComplexityIndex: number;
  readonly afterComplexityIndex: number;
  readonly complexityReductionPct: number;
  readonly intuitivenessScore: number;
  readonly usabilityScore: number;
  readonly operabilityScore: number;
  readonly compositeScore: number;
}

export interface OverallUxComplexityReport {
  readonly surfaces: readonly SurfaceUxScorecardRow[];
  readonly totalBeforeFirstScreenControls: number;
  readonly totalAfterFirstScreenControls: number;
  readonly totalFoldedControls: number;
  readonly totalDetailsSections: number;
  readonly overallFoldRatePct: number;
  readonly overallTouchCompliancePct: number;
  readonly totalJargonExposureCount: number;
  readonly avgBeforeComplexityIndex: number;
  readonly avgAfterComplexityIndex: number;
  readonly overallComplexityReductionPct: number;
  readonly intuitivenessScore: number;
  readonly usabilityScore: number;
  readonly operabilityScore: number;
  readonly overallScore: number;
  readonly catalogBackingCounts: {
    readonly genresCount: number;
    readonly rankAxesCount: number;
    readonly reachPlatformsCount: number;
  };
}

/** Hick-Hyman 선택지 로그 복잡도와 Miller(3청크) 시각 부하로 인지 복잡도 지수(최대 100)를 계산한다. */
export function computeCognitiveComplexityIndex(visibleControls: number, visibleChunks: number): number {
  const hickBits = Math.log2(Math.max(1, visibleControls) + 1) * 10;
  const millerPenalty = Math.max(0, visibleChunks - 3) * 8;
  return Math.min(100, Math.round((hickBits + millerPenalty) * 10) / 10);
}

const CATALOG_GENRE_COUNT = GENRES.length;
const CATALOG_RANK_AXES_COUNT = RANK_AXES.length;
const CATALOG_REACH_PLATFORM_COUNT = (Object.keys(PLATFORM_REACH_WEIGHT) as PlatformId[]).filter((id) =>
  Boolean(PLATFORMS[id]),
).length;

/** 실제 코드베이스 각 서피스(.tsx/.css)에서 측정·감사한 실측 명세. */
export const AUDITED_UX_SURFACE_SPECS: readonly SurfaceUxAuditSpec[] = Object.freeze([
  {
    id: "site-shell",
    routePath: "/",
    labelKo: "공통 반응형 셸·메뉴",
    labelEn: "Shared Shell & Menu",
    summaryKo: "상단 주 메뉴 4축 + 모바일 하단 4탭만 노출하고, 7개 목적 묶음과 검색·설정은 전체 메뉴 접이식 시트로 접었습니다.",
    summaryEn: "Keeps 4 top links and 4 mobile bottom tabs visible while folding 7 destination groups into collapsible drawers inside the menu sheet.",
    sourceFiles: [
      "apps/web/src/shared/components/site-header.tsx",
      "apps/web/src/shared/components/site-header-mobile-nav.tsx",
      "apps/web/src/shared/components/SiteMenuDestinations.tsx",
      "apps/web/src/shared/components/public-site-shell.css",
      "apps/web/src/app/styles/mobile-first-shell.css",
    ],
    beforeFirstScreenControls: 19,
    afterFirstScreenControls: 7,
    foldedControlsCount: 16,
    detailsSectionsCount: 7,
    beforeVisibleChunks: 6,
    afterVisibleChunks: 2,
    auditedTouchControls: 11,
    compliantTouchControls: 11,
    jargonExposureCount: 0,
    keepAllApplied: true,
    reducedMotionSafe: true,
    webkitBackdropPaired: true,
  },
  {
    id: "explore",
    routePath: "/explore",
    labelKo: "작품 조건 탐색",
    labelEn: "Explore Catalog",
    summaryKo: `장르 ${CATALOG_GENRE_COUNT}종 중 3종과 단일 검색·정렬·필터 버튼만 첫 줄에 남기고, 태그·모드·보기 설정·상세 필터 11축은 접이식 패널과 상세 필터 창으로 접었습니다.`,
    summaryEn: `Shows 3 core genres plus search, sort, and filter triggers upfront while folding all ${CATALOG_GENRE_COUNT} genres, tags, 11 facets, and view modes into collapsible panels and dialogs.`,
    sourceFiles: [
      "apps/web/src/domains/catalog/ExplorePage.tsx",
      "apps/web/src/domains/catalog/explore-page-layout.css",
    ],
    beforeFirstScreenControls: 38,
    afterFirstScreenControls: 11,
    foldedControlsCount: CATALOG_GENRE_COUNT + 20,
    detailsSectionsCount: 4,
    beforeVisibleChunks: 7,
    afterVisibleChunks: 3,
    auditedTouchControls: 11,
    compliantTouchControls: 11,
    jargonExposureCount: 0,
    keepAllApplied: true,
    reducedMotionSafe: true,
    webkitBackdropPaired: true,
  },
  {
    id: "ranking",
    routePath: "/ranking",
    labelKo: "통합 랭킹 보드",
    labelEn: "Unified Ranking Board",
    summaryKo: `랭킹 ${CATALOG_RANK_AXES_COUNT}개 축을 지금 기준이 적힌 이름표 하나로 고르고, 플랫폼과 세부 조건은 거르기 하나에, 전체 축 산식 설명은 접이식 영역에 배치했습니다.`,
    summaryEn: `Compresses ${CATALOG_RANK_AXES_COUNT} ranking axes into one picture menu labelled with the current axis, with platform and detailed conditions behind one filter and full formulas folded away.`,
    sourceFiles: [
      "apps/web/src/shared/components/ranking-primary-controls.tsx",
      "apps/web/src/shared/components/ranking-board.tsx",
      "apps/web/src/domains/catalog/catalog-page-controls.css",
    ],
    beforeFirstScreenControls: 24,
    afterFirstScreenControls: 8,
    foldedControlsCount: CATALOG_RANK_AXES_COUNT + 9,
    detailsSectionsCount: 2,
    beforeVisibleChunks: 6,
    afterVisibleChunks: 2,
    auditedTouchControls: 8,
    compliantTouchControls: 8,
    jargonExposureCount: 0,
    keepAllApplied: true,
    reducedMotionSafe: true,
    webkitBackdropPaired: true,
  },
  {
    id: "guide",
    routePath: "/guide",
    labelKo: "랭킹 산식·UX 안내",
    labelEn: "Ranking & UX Guide",
    summaryKo: `4대 장치 산식·8축 바로가기·대화형 검산기·UX 진단표까지 8개 접이식 패널로 접어, 첫 화면 핵심 조작 10개만 남기고 나머지 ${CATALOG_REACH_PLATFORM_COUNT}개 플랫폼 기준을 깔끔하게 탐색하도록 다듬었습니다.`,
    summaryEn: `Folds 4 mathematical formulas, 8 ranking axis jump links, the 7-control simulator, contextual subnav, and this UX scorecard across 8 collapsible panels so only 10 essential controls appear on first view alongside the ${CATALOG_REACH_PLATFORM_COUNT}-platform reach reference.`,
    sourceFiles: [
      "apps/web/src/domains/catalog/GuidePage.tsx",
      "apps/web/src/domains/catalog/GuideUxComplexityScorecardCard.tsx",
    ],
    beforeFirstScreenControls: 32,
    afterFirstScreenControls: 10,
    foldedControlsCount: 27,
    detailsSectionsCount: 8,
    beforeVisibleChunks: 6,
    afterVisibleChunks: 3,
    auditedTouchControls: 28,
    compliantTouchControls: 28,
    jargonExposureCount: 0,
    keepAllApplied: true,
    reducedMotionSafe: true,
    webkitBackdropPaired: true,
  },
  {
    id: "hiring-plaza",
    routePath: "/collaborate?view=plaza",
    labelKo: "구인 광장 작업대",
    labelEn: "Recruiting Plaza",
    summaryKo: "중복된 구형 툴킷 4종을 정리하고 2D 바닥·3탭(모집·사람·대화)·한 단계씩 여는 5단계 인계 보드로 합쳐 첫 화면 조작을 단순화했습니다.",
    summaryEn: "Removed 4 redundant legacy toolkits and unified the plaza into a 2D floor, 3 focused tabs, and a one-step-at-a-time 5-step handoff board.",
    sourceFiles: [
      "apps/web/src/domains/collaboration/hiring/MmorpgRecruitmentPlazaPanel.tsx",
      "apps/web/src/domains/collaboration/hiring/plaza/PlazaContextPane.tsx",
      "apps/web/src/domains/collaboration/hiring/plaza/PlazaProgress.tsx",
      "apps/web/src/domains/collaboration/hiring/plaza/PlazaTalkTab.tsx",
      "apps/web/src/domains/collaboration/hiring/plaza/avatar/PlazaVirtualWorldLayer.tsx",
    ],
    beforeFirstScreenControls: 34,
    afterFirstScreenControls: 9,
    foldedControlsCount: 22,
    detailsSectionsCount: 5,
    beforeVisibleChunks: 7,
    afterVisibleChunks: 3,
    auditedTouchControls: 14,
    compliantTouchControls: 14,
    jargonExposureCount: 0,
    keepAllApplied: true,
    reducedMotionSafe: true,
    webkitBackdropPaired: true,
  },
]);

export function evaluateSurfaceUxScorecard(spec: SurfaceUxAuditSpec): SurfaceUxScorecardRow {
  const totalControlsCount = spec.afterFirstScreenControls + spec.foldedControlsCount;
  const disclosureFoldRatePct = totalControlsCount > 0 ? Math.round((spec.foldedControlsCount / totalControlsCount) * 100) : 0;
  const touchCompliancePct = spec.auditedTouchControls > 0 ? Math.round((spec.compliantTouchControls / spec.auditedTouchControls) * 100) : 100;
  const beforeComplexityIndex = computeCognitiveComplexityIndex(spec.beforeFirstScreenControls, spec.beforeVisibleChunks);
  const afterComplexityIndex = computeCognitiveComplexityIndex(spec.afterFirstScreenControls, spec.afterVisibleChunks);
  const complexityReductionPct = beforeComplexityIndex > 0
    ? Math.max(0, Math.round(((beforeComplexityIndex - afterComplexityIndex) / beforeComplexityIndex) * 100))
    : 0;
  const chunkFocusPoints = spec.afterVisibleChunks <= 3 ? 40 : Math.max(16, 40 - (spec.afterVisibleChunks - 3) * 8);
  const jargonPoints = Math.max(0, 35 - spec.jargonExposureCount * 10);
  const controlBudgetPoints = spec.afterFirstScreenControls <= 12 ? 25 : Math.max(12, Math.round(25 - (spec.afterFirstScreenControls - 12) * 0.6));
  const intuitivenessScore = Math.min(100, chunkFocusPoints + jargonPoints + controlBudgetPoints);
  const foldPoints = Math.min(35, Math.round((disclosureFoldRatePct / 50) * 35));
  const reductionPoints = Math.min(45, Math.round((complexityReductionPct / 45) * 45));
  const usabilityScore = Math.min(100, foldPoints + reductionPoints + (spec.keepAllApplied ? 20 : 8));
  const touchPoints = Math.round((touchCompliancePct / 100) * 55);
  const operabilityScore = Math.min(100, touchPoints + (spec.reducedMotionSafe ? 25 : 0) + (spec.webkitBackdropPaired ? 20 : 0));
  const compositeScore = Math.round((intuitivenessScore + usabilityScore + operabilityScore) / 3);
  return { ...spec, totalControlsCount, disclosureFoldRatePct, touchCompliancePct, beforeComplexityIndex, afterComplexityIndex, complexityReductionPct, intuitivenessScore, usabilityScore, operabilityScore, compositeScore };
}

export function buildOverallUxComplexityReport(
  specs: readonly SurfaceUxAuditSpec[] = AUDITED_UX_SURFACE_SPECS,
): OverallUxComplexityReport {
  const surfaces = specs.map(evaluateSurfaceUxScorecard);
  const count = Math.max(1, surfaces.length);
  const sum = (pick: (row: SurfaceUxScorecardRow) => number) => surfaces.reduce((acc, row) => acc + pick(row), 0);

  const totalBeforeFirstScreenControls = sum((r) => r.beforeFirstScreenControls);
  const totalAfterFirstScreenControls = sum((r) => r.afterFirstScreenControls);
  const totalFoldedControls = sum((r) => r.foldedControlsCount);
  const totalDetailsSections = sum((r) => r.detailsSectionsCount);
  const totalAllControls = totalAfterFirstScreenControls + totalFoldedControls;
  const overallFoldRatePct = totalAllControls > 0 ? Math.round((totalFoldedControls / totalAllControls) * 100) : 0;

  const totalAuditedTouch = sum((r) => r.auditedTouchControls);
  const totalCompliantTouch = sum((r) => r.compliantTouchControls);
  const overallTouchCompliancePct = totalAuditedTouch > 0 ? Math.round((totalCompliantTouch / totalAuditedTouch) * 100) : 100;
  const totalJargonExposureCount = sum((r) => r.jargonExposureCount);

  const avgBeforeComplexityIndex = Math.round((sum((r) => r.beforeComplexityIndex) / count) * 10) / 10;
  const avgAfterComplexityIndex = Math.round((sum((r) => r.afterComplexityIndex) / count) * 10) / 10;
  const overallComplexityReductionPct = avgBeforeComplexityIndex > 0
    ? Math.max(0, Math.round(((avgBeforeComplexityIndex - avgAfterComplexityIndex) / avgBeforeComplexityIndex) * 100))
    : 0;

  const intuitivenessScore = Math.round(sum((r) => r.intuitivenessScore) / count);
  const usabilityScore = Math.round(sum((r) => r.usabilityScore) / count);
  const operabilityScore = Math.round(sum((r) => r.operabilityScore) / count);

  return {
    surfaces,
    totalBeforeFirstScreenControls,
    totalAfterFirstScreenControls,
    totalFoldedControls,
    totalDetailsSections,
    overallFoldRatePct,
    overallTouchCompliancePct,
    totalJargonExposureCount,
    avgBeforeComplexityIndex,
    avgAfterComplexityIndex,
    overallComplexityReductionPct,
    intuitivenessScore,
    usabilityScore,
    operabilityScore,
    overallScore: Math.round((intuitivenessScore + usabilityScore + operabilityScore) / 3),
    catalogBackingCounts: {
      genresCount: CATALOG_GENRE_COUNT,
      rankAxesCount: CATALOG_RANK_AXES_COUNT,
      reachPlatformsCount: CATALOG_REACH_PLATFORM_COUNT,
    },
  };
}
