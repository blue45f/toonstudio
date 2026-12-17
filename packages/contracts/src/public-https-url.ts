/**
 * 서버가 직접 호출하는 외부 주소는 공개 https만 받는다.
 * 사설·루프백·링크로컬 주소와 자격 증명이 실린 URL은 SSRF 경계라 막는다.
 * DNS 재바인딩까지는 여기서 못 막으므로 호출 쪽 시간·크기 상한과 함께 쓴다.
 */
export function isPublicHttpsUrl(value: unknown): value is string {
  if (typeof value !== "string" || value.length === 0 || value.length > 2_048) return false;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" || url.username || url.password) return false;
  const host = url.hostname.toLowerCase().replace(/\.$/u, "");
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) {
    return false;
  }
  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/u.exec(host);
  if (ipv4) {
    const [a, b] = [Number(ipv4[1]), Number(ipv4[2])];
    if (
      a === 0 || a === 10 || a === 127
      || (a === 172 && b >= 16 && b <= 31)
      || (a === 192 && b === 168)
      || (a === 169 && b === 254)
      || (a === 100 && b >= 64 && b <= 127)
      || a >= 224
    ) return false;
    return true;
  }
  if (host.includes(":")) {
    // IPv6 리터럴은 루프백·링크로컬·고유로컬을 막는다.
    const normalized = host.replace(/^\[|\]$/gu, "");
    if (
      normalized === "::1" || normalized === "::"
      || normalized.startsWith("fe8") || normalized.startsWith("fe9")
      || normalized.startsWith("fea") || normalized.startsWith("feb")
      || normalized.startsWith("fc") || normalized.startsWith("fd")
      || normalized.startsWith("::ffff:")
    ) return false;
  }
  return host.includes(".");
}
