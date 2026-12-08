/** Vite의 소스 디렉터리 이름 api와 실제 API 경계를 구분한다. 인증 성공을 합성하지 않는다. */
export function experienceAuditApiFixture(pathname, { admin = false } = {}) {
  if (!pathname.startsWith("/api/")) return null;
  if (/\/auth\/session$/u.test(pathname)) return { status: 200, json: { authenticated: false, user: null } };
  if (admin && pathname === "/api/admin/me") return { status: 401, json: { message: "격리 감사: 관리자 인증이 필요한 게스트 상태" } };
  return { status: 503, json: { message: "격리 시각 감사: API 사용 불가 fixture", error: "Service Unavailable" } };
}
