const SENSITIVE_KEYS = /^(?:token|accessToken|refreshToken|shareToken|reviewToken|presentationToken|invite|invitation|code|state|credential|secret)$/iu;

/** 주소 쿼리에 민감한 토큰·초대·자격 증명 키가 실려 있으면 보호 경계로 판정한다. */
export function campusProtectedSearch(search: string): boolean {
  if (!search || search === "?") return false;
  for (const key of new URLSearchParams(search).keys()) {
    if (SENSITIVE_KEYS.test(key)) return true;
  }
  return false;
}
