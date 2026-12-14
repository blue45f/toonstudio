import { WORKFLOW_VISUALS, type WorkflowVisual } from "@/shared/components/site-experience/workflow-illustration";

/**
 * 화면의 목적을 알려 주는 그림. 현재 사용자의 이미지 생성·시각화 요청에 따라
 * 짧은 제목 옆에 배정한다. 실제 작품 표지나 별도의 aside가 있으면 그것이 우선한다.
 * 작업 결과·장애 상태·법적 안내를 생성 그림으로 대신하지 않는다.
 */
export const SITE_PAGE_HEADER_ART: Readonly<Record<string, string>> = {
  "/features": "workflow:plan",
  "/discover": "workflow:community",
  "/library": "workflow:community",
  "/recommend": "workflow:community",
  "/news": "workflow:learn",
  "/compare": "workflow:review",
};

/** 공유 목적 그림과 기존 단일 이미지 키를 명확히 구분한다. */
export function sitePageHeaderWorkflowFor(artKey: string | undefined): WorkflowVisual | undefined {
  return WORKFLOW_VISUALS.find((kind) => artKey === `workflow:${kind}`);
}

/** 경로 끝 슬래시는 D-1과 같은 방식으로 떼고 정확히 대조한다. 배정이 없으면 undefined. */
export function sitePageHeaderArtFor(pathname: string): string | undefined {
  return SITE_PAGE_HEADER_ART[pathname.replace(/\/$/u, "")];
}

/** 헤더 아트 배치 방식 — `aside`는 패널 안 측면 장식, `banner`는 스크림 배경 배너. */
export type SitePageHeaderArtPlacement = "aside" | "banner";

/** 배너 배치로 승격한 에디토리얼 경로 opt-in 집합. */
export const SITE_PAGE_HEADER_BANNER_PATHS: ReadonlySet<string> = new Set([
  "/features",
  "/compare",
  "/pricing",
  "/news",
  "/about",
]);

/** 경로별 아트 배치. 배너 opt-in 경로는 `banner`, 나머지는 측면 장식(`aside`)을 쓴다. */
export function sitePageHeaderArtPlacementFor(pathname: string): SitePageHeaderArtPlacement {
  return SITE_PAGE_HEADER_BANNER_PATHS.has(pathname.replace(/\/$/u, "")) ? "banner" : "aside";
}

/** 아트 키 → 일러스트 풀 파일 경로. D-1 마스트헤드와 같은 풀·같은 경로 규칙을 쓴다. */
export function sitePageHeaderArtSource(artKey: string): string {
  return `/brand/illustrated-20260928/${artKey}.webp`;
}
