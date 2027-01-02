/**
 * 개발자 API 계약 기반 (베타, 미개방).
 *
 * 지금은 scope 어휘와 한도 정책의 단일 원천만 정한다. 키 발급·인증·
 * 실호출 경로는 운영자 활성화 게이트 뒤에 있으며, 베타 기간에는
 * 발급 자체가 막혀 있다. 약관의 정식 서비스 한도(개인 10/min·200/day,
 * 팀 60/min·2,000/day, 모든 호출 견적·승인 게이트)를 넘지 않는
 * 보수적 베타 기본값을 둔다.
 */

export const DEVELOPER_API_SCOPES = [
  "catalog.read",
  "profile.read",
  "project.read",
  "project.task.write",
  "review.read",
  "review.write",
  "asset.metadata.read",
  "publication.read",
  "publication.write",
  "automation.write",
] as const;

export type DeveloperApiScope = (typeof DEVELOPER_API_SCOPES)[number];

/** 베타에서 발급을 허용할 읽기 전용 scope. 쓰기 scope는 발급 자체를 막는다. */
export const DEVELOPER_API_BETA_SCOPES: readonly DeveloperApiScope[] = [
  "catalog.read",
  "profile.read",
  "project.read",
  "review.read",
  "asset.metadata.read",
  "publication.read",
];

export const DEVELOPER_API_KEY_PREFIXES = {
  test: "ts_test_",
  live: "ts_live_",
} as const;

export const DEVELOPER_API_BETA_LIMITS = Object.freeze({
  perMinute: 10,
  perDay: 200,
  estimateGateRequired: true,
});

export function isDeveloperApiScope(value: string): value is DeveloperApiScope {
  return (DEVELOPER_API_SCOPES as readonly string[]).includes(value);
}

export function isBetaIssuableScope(scope: DeveloperApiScope): boolean {
  return DEVELOPER_API_BETA_SCOPES.includes(scope);
}
