// 봄툰(bomtoon) 웹툰 크롤러 — 퇴역(비활성화) 상태.
// 사유: www.bomtoon.com/robots.txt가 `/api/` 경로 전체를 `Disallow: /api/`로 명시하고 있어,
// robots.txt 규정을 우회하는 비공식 `/api/balcony-api-v2/*` 자동 수집을 영구 차단한다.
// 공식 제휴/파트너 피드 계약 체결 전에는 빈 목록([])을 반환한다.

export const BOMTOON_ROBOTS_DISALLOWED_REASON =
  "www.bomtoon.com/robots.txt Disallow: /api/ 준수로 비공식 balcony-api-v2 자동 수집을 영구 중단했습니다(공식 제휴 API 연동 전 비활성화).";

export async function crawl() {
  console.warn(`[bomtoon] ${BOMTOON_ROBOTS_DISALLOWED_REASON}`);
  return [];
}
