import { describe, expect, it } from "vitest";

import { allowedHttpsTargets } from "./verify-cloudflare-connect-src.mjs";

function policy(artic = "https://api.artic.edu", toss = "https://*.tosspayments.com") {
  return `default-src 'self'; connect-src 'self' blob: ${artic} ${toss}; worker-src 'self' blob:`;
}

describe("CSP 브라우저 검증의 HTTPS 대상", () => {
  it("정확한 origin과 와일드카드의 하위 도메인을 URL로 정규화한다", () => {
    expect(allowedHttpsTargets(policy("https://api.artic.edu:443/"))).toEqual([
      "https://api.artic.edu/",
      "https://probe.tosspayments.com/",
    ]);
  });

  it("Art Institute 주소를 담은 다른 호스트와 경로를 허용 origin으로 오인하지 않는다", () => {
    for (const source of [
      "https://api.artic.edu.example.test/",
      "https://sub.api.artic.edu/",
      "https://example.test/https://api.artic.edu/",
      "https://example.test/?next=https://api.artic.edu/",
      "https://api.artic.edu@example.test/",
      "https://user@api.artic.edu/",
      "https://api.artic.edu:8443/",
      "https://api.artic.edu/path",
      "https://api.artic.edu/?probe",
      "https://api.artic.edu/#probe",
      "http://api.artic.edu/",
    ]) {
      expect(() => allowedHttpsTargets(policy(source)), source).toThrow("정확한 HTTPS origin");
    }
  });

  it("Toss 주소의 접두사와 사용자 정보로 origin 검사를 통과할 수 없다", () => {
    for (const source of [
      "https://probe.tosspayments.com.example.test/",
      "https://fake-tosspayments.com/",
      "https://example.test/https://probe.tosspayments.com/",
      "https://probe.tosspayments.com@example.test/",
      "https://user@probe.tosspayments.com/",
      "https://probe.tosspayments.com:8443/",
      "https://probe.tosspayments.com/path",
    ]) {
      expect(() => allowedHttpsTargets(policy(undefined, source)), source).toThrow("정확한 HTTPS origin");
    }
  });

  it("connect-src가 없으면 검증을 중단한다", () => {
    expect(() => allowedHttpsTargets("default-src 'self'")).toThrow("connect-src 지시문이 없습니다");
  });
});
