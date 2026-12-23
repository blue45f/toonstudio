import { describe, expect, it } from "vitest";

import { assertPublicMobileNavigationSnapshot, assertPublicTaskNavigationSnapshot } from "./public-navigation-browser-contract.mjs";

const origin = "https://www.toonstudio.cloud";
const sample = () => ({
  links: [
    { href: "/home", label: "스튜디오", current: null as string | null },
    { href: "/studio", label: "작품", current: null as string | null },
    { href: "/team", label: "팀", current: null as string | null },
    { href: "/hub", label: "둘러보기", current: "page" as string | null },
  ], title: "소재 찾기", parentHref: "/hub", returnHref: "/home",
});

const mobileSample = (current: string | null = null) => ({
  controls: [
    { id: "home", tag: "A", href: "/", label: "홈" },
    { id: "make", tag: "A", href: "/create", label: "만들기" },
    { id: "studio", tag: "A", href: "/studio", label: "내 작업" },
    { id: "production", tag: "A", href: "/production", label: "연재 관리" },
    { id: "all-menu", tag: "BUTTON", href: null, label: "전체 메뉴" },
  ].map((item) => ({
    ...item, current: item.id === current ? item.tag === "BUTTON" ? "true" : "page" : null,
  })),
});

describe("모바일 고정 링크 넷과 메뉴 버튼 계약", () => {
  it.each([
    ["/", "home"], ["/create", "make"], ["/studio", "studio"], ["/about", null], ["/help", null],
    ["/production", "production"], ["/studio/publish", "production"], ["/publish", "production"],
    ["/team", "production"], ["/studio/growth", "production"], ["/collaborate", "production"],
    ["/community", "all-menu"], ["/market", "all-menu"], ["/research/assets", "all-menu"],
    ["/showcase", "all-menu"], ["/sitemap/create", "all-menu"],
  ])(
    "%s의 현재 목적지와 순서를 보존한다", (route, current) => {
      expect(() => assertPublicMobileNavigationSnapshot(mobileSample(current), route, origin)).not.toThrow();
    },
  );
  it.each(["missing", "duplicate", "wrong-order", "wrong-role", "wrong-label", "external", "not-canonical", "wrong-current"])("%s 회귀를 통과시키지 않는다", (kind) => {
    const snapshot = mobileSample("all-menu");
    if (kind === "missing") snapshot.controls.pop();
    if (kind === "duplicate") snapshot.controls[3] = snapshot.controls[0]!;
    if (kind === "wrong-order") snapshot.controls.reverse();
    if (kind === "wrong-role") snapshot.controls[4]!.tag = "A";
    if (kind === "wrong-label") snapshot.controls[2]!.label = "스튜디오";
    if (kind === "external") snapshot.controls[0]!.href = "https://other.invalid/";
    if (kind === "not-canonical") snapshot.controls[1]!.href = "/create?intent=my-story";
    if (kind === "wrong-current") snapshot.controls[4]!.current = "page";
    expect(() => assertPublicMobileNavigationSnapshot(snapshot, "/community", origin)).toThrow();
  });
});

describe("public task navigation remains an exact contract", () => {
  it.each([["/market", "소재 찾기"], ["/showcase", "창작 작품"], ["/discover", "작품 찾기"]])(
    "accepts the declared explore destination %s", (route, title) => {
      expect(() => assertPublicTaskNavigationSnapshot({ ...sample(), title }, route, origin)).not.toThrow();
    },
  );
  it("keeps support breadcrumb and no false current primary destination", () => {
    const snapshot = sample(); snapshot.links[3]!.current = null;
    expect(() => assertPublicTaskNavigationSnapshot({ ...snapshot, title: "도움말", parentHref: "/home" }, "/help", origin)).not.toThrow();
  });
  it("retains same-origin contextual workspace links", () => {
    const snapshot = sample(); snapshot.links[0]!.href = "/home?project=author-a";
    snapshot.returnHref = "/home?project=author-a";
    expect(() => assertPublicTaskNavigationSnapshot(snapshot, "/market", origin)).not.toThrow();
  });
  it.each(["missing", "duplicate", "wrong-order", "external", "wrong-label", "wrong-active"]) (
    "rejects %s primary navigation instead of a generic container pass", (kind) => {
      const snapshot = sample();
      if (kind === "missing") snapshot.links.pop();
      if (kind === "duplicate") snapshot.links.push(snapshot.links[0]!);
      if (kind === "wrong-order") snapshot.links.reverse();
      if (kind === "external") snapshot.links[0]!.href = "https://other.invalid/home";
      if (kind === "wrong-label") snapshot.links[1]!.label = "Not works";
      if (kind === "wrong-active") snapshot.links[0]!.current = "page";
      expect(() => assertPublicTaskNavigationSnapshot(snapshot, "/market", origin)).toThrow();
    },
  );
  it.each(["wrong-title", "wrong-parent", "missing-return", "external-return", "undeclared-route"]) (
    "rejects %s page context", (kind) => {
      const snapshot = sample();
      if (kind === "wrong-title") snapshot.title = "도움말";
      if (kind === "wrong-parent") snapshot.parentHref = "/studio";
      if (kind === "missing-return") snapshot.returnHref = "";
      if (kind === "external-return") snapshot.returnHref = "https://other.invalid/home";
      expect(() => assertPublicTaskNavigationSnapshot(snapshot, kind === "undeclared-route" ? "/support" : "/market", origin + "/market")).toThrow();
    },
  );
});
