/** 브라우저 레이아웃 검사의 HTTP 경계만 대체한다. 실제 오류 매핑은 API 통합 테스트에서 검사한다. */
export class AppApiError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}
