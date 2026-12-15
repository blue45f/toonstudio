/**
 * 4대 셸 서브라우터 분해 레지스트리 및 인메모리 유계 LRU 스크롤·필터 복원 저장소.
 *
 * 실제 저장소에서 실측한 장문 스크롤 페이지 6개 군을 URL 보존형 서브라우트로 분해하고,
 * 뒤로가기 복원 시 브라우저 Web Storage를 쓰지 않는 인메모리 LRU 캐시로
 * 스크롤 좌표와 필터 상태를 정확히 복구한다.
 */

import {
  classifyAppShell,
  normalizeTransitionPath,
  type AppShellId,
} from "./view-transition-policy";

export type SubRoutePreloadPriority = "immediate" | "hover-intent" | "on-demand";

export interface SubRouteEntry {
  readonly id: string;
  readonly shellId: AppShellId;
  readonly pathPattern: string;
  readonly examplePath: string;
  readonly label: string;
  readonly summary: string;
  readonly preserveScroll: boolean;
  readonly preserveFilters: boolean;
  readonly preloadPriority: SubRoutePreloadPriority;
}

export type SubRouteTarget = SubRouteEntry;

interface RawSubRouteEntry extends Omit<SubRouteEntry, "shellId"> {
  readonly shellId?: AppShellId;
}

interface RawBloatedPageSplitSpec extends Omit<BloatedPageSplitSpec, "subRoutes"> {
  readonly subRoutes: readonly RawSubRouteEntry[];
}

function finalizeManifest(
  rawSpecs: readonly RawBloatedPageSplitSpec[],
): readonly BloatedPageSplitSpec[] {
  return rawSpecs.map((spec) => ({
    ...spec,
    subRoutes: spec.subRoutes.map((entry) => ({
      ...entry,
      shellId: entry.shellId ?? classifyAppShell(entry.examplePath),
    })),
  }));
}

export interface BloatedPageSplitSpec {
  readonly id: string;
  readonly title: string;
  readonly shellId: AppShellId;
  /** 저장소 소스 파일 경로와 실제 wc -l 실측 합산 줄 수 */
  readonly sourceFiles: readonly { readonly path: string; readonly measuredLines: number }[];
  readonly measuredTotalLines: number;
  readonly legacyPath: string;
  /** 분해 전 모바일 스크롤 높이 추정(화면 배수) */
  readonly estimatedMobileScreensBefore: number;
  /** 분해 후 모바일 스크롤 높이 목표(화면 배수) */
  readonly targetMobileScreensAfter: number;
  readonly decompositionStrategy: string;
  readonly subRoutes: readonly SubRouteEntry[];
}

export const BLOATED_PAGE_SPLIT_MANIFEST: readonly BloatedPageSplitSpec[] = finalizeManifest([
  {
    id: "studio-tools-companion",
    title: "스튜디오 보조 도구 · 컴패니언",
    shellId: "studio-workspace",
    sourceFiles: [
      {
        path: "apps/web/src/domains/creator/StudioToolsCompanionPage.tsx",
        measuredLines: 1_849,
      },
    ],
    measuredTotalLines: 1_849,
    legacyPath: "/studio/companion",
    estimatedMobileScreensBefore: 8.6,
    targetMobileScreensAfter: 1.3,
    decompositionStrategy:
      "내비게이터·레퍼런스·검수·기기 연결을 독립 URL 서브라우트로 분리해 보조 화면 탭 전환 지연을 제거한다.",
    subRoutes: [
      {
        id: "companion-navigator",
        pathPattern: "/studio/companion/navigator",
        examplePath: "/studio/companion/navigator",
        label: "내비게이터",
        summary: "전체 캔버스 미니맵과 줌·회전 제어를 전담하는 보조 창",
        preserveScroll: false,
        preserveFilters: false,
        preloadPriority: "immediate",
      },
      {
        id: "companion-reference",
        pathPattern: "/studio/companion/reference",
        examplePath: "/studio/companion/reference",
        label: "레퍼런스 보드",
        summary: "참고 이미지 스포이드·비율 고정을 전담하는 레퍼런스 표면",
        preserveScroll: true,
        preserveFilters: true,
        preloadPriority: "hover-intent",
      },
      {
        id: "companion-review",
        pathPattern: "/studio/companion/review",
        examplePath: "/studio/companion/review",
        label: "검수 콘솔",
        summary: "회차 피드백과 체크리스트만 집중 표시하는 경량 검수 화면",
        preserveScroll: true,
        preserveFilters: true,
        preloadPriority: "hover-intent",
      },
      {
        id: "companion-devices",
        shellId: "guide-compare-lab",
        pathPattern: "/devices",
        examplePath: "/devices",
        label: "기기·펜 연결 안내",
        summary: "태블릿·외부 모니터·스타일러스 연결 가이드를 가이드 셸로 분리",
        preserveScroll: true,
        preserveFilters: false,
        preloadPriority: "on-demand",
      },
    ],
  },
  {
    id: "create-start-stepper",
    title: "작품 시작 · 프로젝트 생성 스텝퍼",
    shellId: "discovery-editorial",
    sourceFiles: [
      {
        path: "apps/web/src/domains/creator/CreateStartPage.tsx",
        measuredLines: 637,
      },
      {
        path: "apps/web/src/domains/creator/studio-shell/StudioModeProjectCreatePage.tsx",
        measuredLines: 790,
      },
    ],
    measuredTotalLines: 1_427,
    legacyPath: "/create",
    estimatedMobileScreensBefore: 7.4,
    targetMobileScreensAfter: 1.2,
    decompositionStrategy:
      "장문 데스크톱 폼을 모바일 엄지 구역 고정 액션 바와 3단계 URL 스텝퍼로 분리한다.",
    subRoutes: [
      {
        id: "create-format",
        pathPattern: "/create/format",
        examplePath: "/create/format",
        label: "1단계 · 판형 선택",
        summary: "세로 웹툰 · 인스타 4:5 컷툰 · 단행본 B5 중 1개를 즉시 선택",
        preserveScroll: false,
        preserveFilters: true,
        preloadPriority: "immediate",
      },
      {
        id: "create-template",
        pathPattern: "/create/template",
        examplePath: "/create/template",
        label: "2단계 · 시작 방식",
        summary: "빈 원고 · 3D 배경 세트 시작 · 4컷 콘티 템플릿 중 1개를 선택",
        preserveScroll: false,
        preserveFilters: true,
        preloadPriority: "immediate",
      },
      {
        id: "create-launch",
        pathPattern: "/create/launch",
        examplePath: "/create/launch",
        label: "3단계 · 바로 시작",
        summary: "선택 요약과 작업실 즉시 진입 CTA를 하단 엄지 구역에 고정",
        preserveScroll: false,
        preserveFilters: true,
        preloadPriority: "immediate",
      },
    ],
  },
  {
    id: "organization-and-production-hub",
    title: "조직 홈 · 제작 파이프라인 허브",
    shellId: "production-cp-hub",
    sourceFiles: [
      {
        path: "apps/web/src/domains/creator/production-hub/OrganizationHomePage.tsx",
        measuredLines: 615,
      },
      {
        path: "apps/web/src/domains/creator/production-workflow/StudioProductionHubPageProduction.tsx",
        measuredLines: 1_211,
      },
    ],
    measuredTotalLines: 1_826,
    legacyPath: "/production",
    estimatedMobileScreensBefore: 9.2,
    targetMobileScreensAfter: 1.6,
    decompositionStrategy:
      "조직 현황·세계관·보관함·구성원과 회차 검수를 별도 URL 경로로 분리해 딥링크와 뒤로가기 복원을 보장한다.",
    subRoutes: [
      {
        id: "org-overview",
        pathPattern: "/org/:id/overview",
        examplePath: "/org/atelier-seoul/overview",
        label: "조직 현황",
        summary: "진행 중인 연재 일정과 마감 위험 요약만 1화면 내에 배치",
        preserveScroll: true,
        preserveFilters: true,
        preloadPriority: "immediate",
      },
      {
        id: "org-worldview",
        pathPattern: "/org/:id/worldview",
        examplePath: "/org/atelier-seoul/worldview",
        label: "세계관 바이블",
        summary: "공유 인물·장소·연표 설정 문서 전용 서브라우트",
        preserveScroll: true,
        preserveFilters: true,
        preloadPriority: "hover-intent",
      },
      {
        id: "org-vault",
        pathPattern: "/org/:id/vault",
        examplePath: "/org/atelier-seoul/vault",
        label: "에셋 보관함",
        summary: "권리 BOM과 팀 공용 3D·브러시 에셋을 탐색하는 전용 목록",
        preserveScroll: true,
        preserveFilters: true,
        preloadPriority: "hover-intent",
      },
      {
        id: "org-members",
        pathPattern: "/org/:id/members",
        examplePath: "/org/atelier-seoul/members",
        label: "구성원 · 권한",
        summary: "초대 수락, 역할 배정, 접근 경계 감사 전용 관리 화면",
        preserveScroll: true,
        preserveFilters: true,
        preloadPriority: "on-demand",
      },
      {
        id: "production-episode-review",
        pathPattern: "/production/:id/episodes/:ep/review",
        examplePath: "/production/proj-01/episodes/ep-12/review",
        label: "회차 검수룸",
        summary: "컷 단위 피드백 핀과 승인 상태를 다루는 회차 검수 전용 경로",
        preserveScroll: true,
        preserveFilters: true,
        preloadPriority: "immediate",
      },
    ],
  },
  {
    id: "features-and-ir-chapters",
    title: "기능 지도 · IR 투자 브리프 챕터",
    shellId: "guide-compare-lab",
    sourceFiles: [
      {
        path: "apps/web/src/domains/marketing/FeaturesOverviewPage.tsx",
        measuredLines: 473,
      },
      {
        path: "apps/web/src/domains/marketing/IrPitchPage.tsx",
        measuredLines: 768,
      },
    ],
    measuredTotalLines: 1_241,
    legacyPath: "/features",
    estimatedMobileScreensBefore: 8.8,
    targetMobileScreensAfter: 1.5,
    decompositionStrategy:
      "긴 세로 스크롤 소개 문서를 영역별 4개 기능 챕터와 4개 IR 챕터 URL로 분해해 즉시 탐색과 공유를 지원한다.",
    subRoutes: [
      {
        id: "features-drawing",
        pathPattern: "/features/drawing",
        examplePath: "/features/drawing",
        label: "기능 · 2D 작화",
        summary: "브러시 엔진, 레이어 합성, 말풍선 식자 핵심 요약",
        preserveScroll: true,
        preserveFilters: false,
        preloadPriority: "immediate",
      },
      {
        id: "features-3d",
        pathPattern: "/features/3d",
        examplePath: "/features/3d",
        label: "기능 · 3D 배경",
        summary: "배경 스테이지, NPR 라인 추출, 조명 프리셋 챕터",
        preserveScroll: true,
        preserveFilters: false,
        preloadPriority: "hover-intent",
      },
      {
        id: "features-collab",
        pathPattern: "/features/collab",
        examplePath: "/features/collab",
        label: "기능 · 협업 검수",
        summary: "CRDT 동시 편집, 컷 피드백, 팀 권한 경계 챕터",
        preserveScroll: true,
        preserveFilters: false,
        preloadPriority: "hover-intent",
      },
      {
        id: "features-devices",
        pathPattern: "/features/devices",
        examplePath: "/features/devices",
        label: "기능 · 기기 호환",
        summary: "데스크톱·태블릿·모바일 오프라인 작업 지원 범위",
        preserveScroll: true,
        preserveFilters: false,
        preloadPriority: "on-demand",
      },
      {
        id: "ir-problem",
        pathPattern: "/ir/problem",
        examplePath: "/ir/problem",
        label: "IR · 문제 정의",
        summary: "분절된 웹툰 제작 도구 병목과 제작비 구조 분석",
        preserveScroll: true,
        preserveFilters: false,
        preloadPriority: "immediate",
      },
      {
        id: "ir-product",
        pathPattern: "/ir/product",
        examplePath: "/ir/product",
        label: "IR · 제품 아키텍처",
        summary: "로컬 우선 SQLite·OPFS와 웹 네이티브 제작 OS 구조",
        preserveScroll: true,
        preserveFilters: false,
        preloadPriority: "hover-intent",
      },
      {
        id: "ir-moat",
        pathPattern: "/ir/moat",
        examplePath: "/ir/moat",
        label: "IR · 기술 해자",
        summary: "권리 BOM 검증, GPU 합성 파이프라인, 데이터 축적 우위",
        preserveScroll: true,
        preserveFilters: false,
        preloadPriority: "hover-intent",
      },
      {
        id: "ir-financials",
        pathPattern: "/ir/financials",
        examplePath: "/ir/financials",
        label: "IR · 수익 모델·재무",
        summary: "구독·팀 워크스페이스 단위 경제성과 성장 계획",
        preserveScroll: true,
        preserveFilters: false,
        preloadPriority: "on-demand",
      },
    ],
  },
  {
    id: "studio-music-and-storyworld",
    title: "스튜디오 음악 · 스토리월드 랩",
    shellId: "studio-workspace",
    sourceFiles: [
      {
        path: "apps/web/src/domains/creator/music/StudioMusicPage.tsx",
        measuredLines: 787,
      },
      {
        path: "apps/web/src/domains/creator/storyworld/StudioStoryworldLabPage.tsx",
        measuredLines: 720,
      },
    ],
    measuredTotalLines: 1_507,
    legacyPath: "/studio/music",
    estimatedMobileScreensBefore: 6.9,
    targetMobileScreensAfter: 1.4,
    decompositionStrategy:
      "생성(create)·보관함(library)·설정(settings) 3탭 URL과 상세 드릴다운 경로로 분리해 작업 문맥을 격리한다.",
    subRoutes: [
      {
        id: "music-create",
        pathPattern: "/studio/music/create",
        examplePath: "/studio/music/create",
        label: "음악 · 생성",
        summary: "장면 분위기와 길이 지정 후 OST 시안을 생성",
        preserveScroll: false,
        preserveFilters: true,
        preloadPriority: "immediate",
      },
      {
        id: "music-library",
        pathPattern: "/studio/music/library",
        examplePath: "/studio/music/library",
        label: "음악 · 라이브러리",
        summary: "저장된 BGM과 스템 목록 필터·미리듣기",
        preserveScroll: true,
        preserveFilters: true,
        preloadPriority: "hover-intent",
      },
      {
        id: "music-detail",
        pathPattern: "/studio/music/library/:trackId",
        examplePath: "/studio/music/library/track-theme-01",
        label: "음악 · 트랙 상세",
        summary: "트랙 파형, 권리 출처, 회차 적용 드릴다운",
        preserveScroll: false,
        preserveFilters: false,
        preloadPriority: "on-demand",
      },
      {
        id: "music-settings",
        pathPattern: "/studio/music/settings",
        examplePath: "/studio/music/settings",
        label: "음악 · 설정",
        summary: "출력 음량 기준과 라이선스 기본값 관리",
        preserveScroll: true,
        preserveFilters: false,
        preloadPriority: "on-demand",
      },
      {
        id: "storyworld-create",
        pathPattern: "/studio/storyworld/create",
        examplePath: "/studio/storyworld/create",
        label: "스토리월드 · 생성",
        summary: "새 인물·세력·사건 카드 작성",
        preserveScroll: false,
        preserveFilters: true,
        preloadPriority: "immediate",
      },
      {
        id: "storyworld-library",
        pathPattern: "/studio/storyworld/library",
        examplePath: "/studio/storyworld/library",
        label: "스토리월드 · 라이브러리",
        summary: "관계망·연표·설정 항목 검색 및 필터",
        preserveScroll: true,
        preserveFilters: true,
        preloadPriority: "hover-intent",
      },
      {
        id: "storyworld-settings",
        pathPattern: "/studio/storyworld/settings",
        examplePath: "/studio/storyworld/settings",
        label: "스토리월드 · 설정",
        summary: "일관성 검사 규칙과 스포일러 공개 범위",
        preserveScroll: true,
        preserveFilters: false,
        preloadPriority: "on-demand",
      },
    ],
  },
  {
    id: "studio-brush-lab-and-templates",
    title: "브러시 랩 · 템플릿 라이브러리",
    shellId: "studio-workspace",
    sourceFiles: [
      {
        path: "apps/web/src/domains/creator/brush/stroke-sandbox/StudioBrushLabPage.tsx",
        measuredLines: 731,
      },
      {
        path: "apps/web/src/domains/creator/studio-shell/StudioTemplatesPage.tsx",
        measuredLines: 628,
      },
    ],
    measuredTotalLines: 1_359,
    legacyPath: "/studio/brush-lab",
    estimatedMobileScreensBefore: 6.5,
    targetMobileScreensAfter: 1.4,
    decompositionStrategy:
      "제작(create)·라이브러리(library)·설정(settings) 3탭과 개별 에셋 드릴다운 URL로 브러시·템플릿 탐색 부하를 줄인다.",
    subRoutes: [
      {
        id: "brush-lab-create",
        pathPattern: "/studio/brush-lab/create",
        examplePath: "/studio/brush-lab/create",
        label: "브러시 · 제작",
        summary: "필압 곡선과 텍스처 팁을 실시간 스트로크 패드로 조율",
        preserveScroll: false,
        preserveFilters: true,
        preloadPriority: "immediate",
      },
      {
        id: "brush-lab-library",
        pathPattern: "/studio/brush-lab/library",
        examplePath: "/studio/brush-lab/library",
        label: "브러시 · 라이브러리",
        summary: "잉크·연필·채색 세트별 브러시 필터 목록",
        preserveScroll: true,
        preserveFilters: true,
        preloadPriority: "hover-intent",
      },
      {
        id: "brush-lab-detail",
        pathPattern: "/studio/brush-lab/library/:brushId",
        examplePath: "/studio/brush-lab/library/gpen-pro-01",
        label: "브러시 · 상세",
        summary: "브러시 파라미터 비교 및 캔버스 즉시 장착 드릴다운",
        preserveScroll: false,
        preserveFilters: false,
        preloadPriority: "on-demand",
      },
      {
        id: "brush-lab-settings",
        pathPattern: "/studio/brush-lab/settings",
        examplePath: "/studio/brush-lab/settings",
        label: "브러시 · 설정",
        summary: "필압 보정과 펜 기울기 기본 프로파일 관리",
        preserveScroll: true,
        preserveFilters: false,
        preloadPriority: "on-demand",
      },
      {
        id: "templates-create",
        pathPattern: "/studio/templates/create",
        examplePath: "/studio/templates/create",
        label: "템플릿 · 만들기",
        summary: "반복 사용하는 컷 분할·여백 프리셋 등록",
        preserveScroll: false,
        preserveFilters: true,
        preloadPriority: "immediate",
      },
      {
        id: "templates-library",
        pathPattern: "/studio/templates/library",
        examplePath: "/studio/templates/library",
        label: "템플릿 · 라이브러리",
        summary: "장르·판형별 콘티 템플릿 검색과 미리보기",
        preserveScroll: true,
        preserveFilters: true,
        preloadPriority: "hover-intent",
      },
      {
        id: "templates-settings",
        pathPattern: "/studio/templates/settings",
        examplePath: "/studio/templates/settings",
        label: "템플릿 · 설정",
        summary: "기본 판형과 안전 영역 가이드 표시 규칙",
        preserveScroll: true,
        preserveFilters: false,
        preloadPriority: "on-demand",
      },
    ],
  },
]);

export interface SubRouterMatch {
  readonly spec: BloatedPageSplitSpec;
  readonly subRoute: SubRouteEntry;
  readonly effectiveShellId: AppShellId;
  readonly params: Readonly<Record<string, string>>;
}

function safeDecodeParamSegment(rawSegment: string): string {
  try {
    return decodeURIComponent(rawSegment);
  } catch {
    return rawSegment;
  }
}

function matchPathPattern(
  pattern: string,
  pathname: string,
): Readonly<Record<string, string>> | null {
  const patternParts = pattern.split("/").filter(Boolean);
  const pathParts = pathname.split("/").filter(Boolean);
  if (patternParts.length !== pathParts.length) return null;

  const params = Object.create(null) as Record<string, string>;
  for (let index = 0; index < patternParts.length; index += 1) {
    const expected = patternParts[index];
    const actual = pathParts[index];
    if (!expected || !actual) return null;
    if (expected.startsWith(":")) {
      const paramName = expected.slice(1);
      if (paramName && paramName !== "__proto__" && paramName !== "constructor" && paramName !== "prototype") {
        params[paramName] = safeDecodeParamSegment(actual);
      }
    } else if (expected.toLowerCase() !== actual.toLowerCase()) {
      return null;
    }
  }
  return Object.freeze(params);
}

/**
 * 경로에 해당하는 분해 대상 페이지와 서브라우트 항목, 실효 셸 ID, 디코딩된 동적 파라미터를 해석한다.
 */
export function matchSubRouterSplit(rawPath: string): SubRouterMatch | null {
  const normalized = normalizeTransitionPath(rawPath);
  if (normalized.rejectedExternal) return null;
  for (const spec of BLOATED_PAGE_SPLIT_MANIFEST) {
    for (const subRoute of spec.subRoutes) {
      const params = matchPathPattern(subRoute.pathPattern, normalized.pathname);
      if (params) {
        return {
          spec,
          subRoute,
          effectiveShellId: subRoute.shellId,
          params,
        };
      }
    }
  }
  return null;
}

export function calculateMobileScrollReductionPercent(spec: BloatedPageSplitSpec): number {
  if (spec.estimatedMobileScreensBefore <= 0) return 0;
  const ratio =
    (spec.estimatedMobileScreensBefore - spec.targetMobileScreensAfter)
    / spec.estimatedMobileScreensBefore;
  return Math.max(0, Math.min(99, Math.round(ratio * 100)));
}

export function listSubRouterSplitsByShell(
  shellId: AppShellId | "all",
): readonly BloatedPageSplitSpec[] {
  if (shellId === "all") return BLOATED_PAGE_SPLIT_MANIFEST;
  return BLOATED_PAGE_SPLIT_MANIFEST.filter((spec) => spec.shellId === shellId);
}

export interface SubRouterArchitectureSummary {
  readonly totalDecomposedGroups: number;
  readonly totalMeasuredLines: number;
  readonly totalSubRoutes: number;
  readonly averageTargetScrollReductionPercent: number;
  readonly countsByShell: Readonly<Record<AppShellId, number>>;
}

export function summarizeSubRouterArchitecture(): SubRouterArchitectureSummary {
  const countsByShell: Record<AppShellId, number> = {
    "discovery-editorial": 0,
    "studio-workspace": 0,
    "production-cp-hub": 0,
    "guide-compare-lab": 0,
  };
  let totalMeasuredLines = 0;
  let totalSubRoutes = 0;
  let reductionSum = 0;

  for (const spec of BLOATED_PAGE_SPLIT_MANIFEST) {
    countsByShell[spec.shellId] += 1;
    totalMeasuredLines += spec.measuredTotalLines;
    totalSubRoutes += spec.subRoutes.length;
    reductionSum += calculateMobileScrollReductionPercent(spec);
  }

  return {
    totalDecomposedGroups: BLOATED_PAGE_SPLIT_MANIFEST.length,
    totalMeasuredLines,
    totalSubRoutes,
    averageTargetScrollReductionPercent:
      BLOATED_PAGE_SPLIT_MANIFEST.length > 0
        ? Math.round(reductionSum / BLOATED_PAGE_SPLIT_MANIFEST.length)
        : 0,
    countsByShell,
  };
}

export {
  buildScrollRestorationKey,
  createRouteScrollRestorationStore,
  SCROLL_RESTORATION_MAX_ENTRIES_CAP,
  type RouteRestorationLookupOptions,
  type RouteRestorationSaveInput,
  type RouteRestorationSnapshot,
  type RouteScrollRestorationStore,
} from "./route-scroll-restoration-store";
