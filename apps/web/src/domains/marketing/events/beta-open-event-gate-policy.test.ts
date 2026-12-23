import { describe, expect, it } from "vitest";

import { betaOpenEventGateEligible } from "./beta-open-event-gate-policy";

describe("betaOpenEventGateEligible", () => {
  it("keeps the public product orientation screen unobstructed", () => {
    expect(betaOpenEventGateEligible("/")).toBe(false);
  });

  it("does not cover the event directory or event detail itself", () => {
    expect(betaOpenEventGateEligible("/events")).toBe(false);
    expect(betaOpenEventGateEligible("/events/beta-open")).toBe(false);
  });

  it("does not cover the promotional video players", () => {
    expect(betaOpenEventGateEligible("/product-tour")).toBe(false);
    expect(betaOpenEventGateEligible("/brand-film/")).toBe(false);
  });

  it.each(["/promo-library", "/promo-library/", "/PROMO-LIBRARY///"])("홍보 영상 자료실 %s의 재생 제어를 가입 안내로 가리지 않는다", (pathname) => {
    expect(betaOpenEventGateEligible(pathname)).toBe(false);
  });

  it.each(["/create", "/create/", "/CREATE///"])("이야기 입력과 초안 선택 %s를 홍보로 가리지 않는다", (pathname) => {
    expect(betaOpenEventGateEligible(pathname)).toBe(false);
  });

  it.each(["/about", "/about/studio/", "/ABOUT/WORKFLOW///"])("제작 과정을 둘러볼 때 %s의 원고와 다음 단계가 보인다", (pathname) => {
    expect(betaOpenEventGateEligible(pathname)).toBe(false);
  });

  it.each(["/showcase/reviews", "/showcase/reviews/sample"])("원고 검토 화면 %s의 넘기기와 의견 쓰기를 가리지 않는다", (pathname) => {
    expect(betaOpenEventGateEligible(pathname)).toBe(false);
  });

  it("can still surface the campaign from a public discovery page", () => {
    expect(betaOpenEventGateEligible("/discover")).toBe(true);
  });

  it("never interrupts private creation workflows", () => {
    expect(betaOpenEventGateEligible("/home")).toBe(false);
    expect(betaOpenEventGateEligible("/studio/space")).toBe(false);
  });
});

describe("노출 표면", () => {
  it.each([
    "/discover", "/explore", "/ranking", "/calendar", "/market/browse", "/showcase",
    "/title/some-work", "/author/some-creator", "/learn", "/features",
  ])("탐색·상세·콘텐츠 화면 %s에서는 같은 한 줄 알약으로 알린다", (pathname) => {
    expect(betaOpenEventGateEligible(pathname)).toBe(true);
  });

  it.each(["/", "/events/beta-open", "/product-tour", "/home"])("%s에는 뜨지 않는다", (pathname) => {
    expect(betaOpenEventGateEligible(pathname)).toBe(false);
  });
});
