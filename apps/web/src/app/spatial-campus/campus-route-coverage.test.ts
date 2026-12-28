import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { STUDIO_ROUTE_REGISTRY } from "@/domains/creator/workspace/route-registry";
import { CAMPUS_ROUTE_DISTRICTS, campusBinding, campusOwnsFrame, campusProtectedSearch } from "@/shared/lib/spatial-campus/campus-bindings";
import { CAMPUS_DISTRICTS } from "@/shared/lib/spatial-campus/campus-model";

const directory = fileURLToPath(new URL("../routes/groups/", import.meta.url));
const routes: { id: string; path: string }[] = [];
const literal = (node: ts.Node | undefined): string | null => node && ts.isStringLiteral(node) ? node.text : null;
// 라우트 표 모듈: `*.routes.tsx`·`*.route.tsx` 와, 그룹 파일의 줄 수 상한 때문에 따로 뗀 `*-routes.tsx`
// (creator-showcase-routes.tsx 의 /showcase·/create 12개). 뗀 표를 못 읽으면 등록된 라우트가 분류 대상에서 조용히 빠진다.
// 라우트 요소만 담은 `*-route.tsx`(learn-recipes-route 등)는 id·path 표가 없어 대상이 아니다.
const ROUTE_TABLE_FILE = /(?:\.routes?|-routes)\.tsx$/u;
for (const file of readdirSync(directory).filter((name) => ROUTE_TABLE_FILE.test(name))) {
  const source = ts.createSourceFile(file, readFileSync(`${directory}/${file}`, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const visit = (node: ts.Node) => {
    if (ts.isObjectLiteralExpression(node)) {
      const properties = node.properties.filter(ts.isPropertyAssignment);
      const value = (name: string) => properties.find((property) => property.name.getText(source) === name)?.initializer;
      const id = literal(value("id"));
      const pathValue = value("path");
      let path = literal(pathValue);
      if (pathValue && ts.isCallExpression(pathValue) && pathValue.expression.getText(source) === "studioRoutePath") {
        const routeId = literal(pathValue.arguments[0]);
        path = STUDIO_ROUTE_REGISTRY.find((registration) => registration.id === routeId)?.pattern ?? null;
      }
      if (id && path) routes.push({ id, path });
    }
    if (ts.isCallExpression(node) && node.expression.getText(source) === "route") {
      const id = literal(node.arguments[0]), path = literal(node.arguments[1]);
      if (id && path) routes.push({ id, path });
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
}
describe("campus route authority coverage", () => {
  it("explicitly classifies every registered top-level route, including aliases and protected entries", () => {
    expect(routes.length).toBeGreaterThan(150);
    expect(new Set(routes.map((route) => route.id)).size).toBe(routes.length);
    expect([...CAMPUS_ROUTE_DISTRICTS.keys()].sort()).toEqual(routes.map((route) => route.id).sort());
    for (const route of routes) expect(campusBinding(route.id, route.path), route.id).not.toBeNull();
    expect(campusBinding("creator-studio-mcp", "/studio/mcp"))
      .toEqual({ routeId: "creator-studio-mcp", districtId: "academy", surface: "room", private: true });
  });
  it("classifies the public picture-book reader as a library reader", () => {
    expect(routes.find(route => route.id === "labs-picture-book-reader"))
      .toEqual({ id: "labs-picture-book-reader", path: "/read/picture-book/:graphId" });
    expect(campusBinding("labs-picture-book-reader", "/read/picture-book/visual-audit"))
      .toEqual({ routeId: "labs-picture-book-reader", districtId: "library", surface: "room", private: false });
  });
  it("분기 웹툰의 공개 주소는 도서관에 연결하고 기기 미리보기는 작가에게만 남긴다", () => {
    const id = "labs-branching-reader";
    const path = "/read/branching/visual-audit";
    expect(routes.find(route => route.id === id)?.path).toBe("/read/branching/:graphId");
    expect(campusBinding(id, path)).toEqual({ routeId: id, districtId: "library", surface: "room", private: false });
    const preview = campusBinding(id, path, "?page=1&preview=local");
    expect(preview).toMatchObject({ districtId: "library", surface: "protected", private: true });
    expect(campusOwnsFrame(preview)).toBe(false);
  });
  it("keeps story tools private and the community participation route public", () => {
    expect(campusBinding("creator-story-tools", "/studio/story-tools"))
      .toEqual({ routeId: "creator-story-tools", districtId: "atelier", surface: "room", private: true });
    expect(campusBinding("community-participate", "/community/participate"))
      .toEqual({ routeId: "community-participate", districtId: "gallery", surface: "room", private: false });
  });
  it("마켓 경로 15개를 모두 분류하고 결제와 개인 장바구니의 보호를 유지한다", () => {
    const market = routes.filter((route) => route.id.startsWith("market-"));
    expect(market).toHaveLength(15);
    for (const route of market) expect(campusBinding(route.id, route.path)?.districtId).toBe("market");
    expect(campusBinding("market-checkout", "/market/checkout/item")?.surface).toBe("protected");
    expect(campusBinding("market-orders", "/market/orders")?.surface).toBe("protected");
    expect(campusBinding("market-cart", "/market/cart")?.surface).toBe("protected");
  });
  it.each([
    ["community-creation-share", "/community/share", "gallery"],
    ["market-cart", "/market/cart", "market"],
  ] as const)("%s의 개인 상태는 공개 캠퍼스 방과 분리한다", (id, pathname, districtId) => {
    expect(routes.find((route) => route.id === id)).toEqual({ id, path: pathname });
    const expected = { routeId: id, districtId, surface: "protected", private: true };
    expect(campusBinding(id, pathname)).toEqual(expected);
    expect(campusBinding(id, pathname.toUpperCase())).toEqual(expected);
    expect(campusBinding(id, pathname, "?shareToken=private-token")).toEqual(expected);
    expect(campusOwnsFrame(campusBinding(id, pathname))).toBe(false);
  });
  it("does not turn an unknown future route into a fake plaza page", () => {
    expect(campusBinding("future-unregistered", "/unknown")).toBeNull();
  });
  it.each([
    ["creator-story-tools", "/studio/story-tools", "atelier", true],
    ["community-participate", "/community/participate", "gallery", false],
  ] as const)("%s의 실제 경로를 명시 분류하고 기존 표시 보호를 유지한다", (id, pathname, districtId, privateRoute) => {
    expect(routes.find((route) => route.id === id)).toEqual({ id, path: pathname });
    expect(campusBinding(id, pathname))
      .toEqual({ routeId: id, districtId, surface: "room", private: privateRoute });
    expect(campusBinding(id, pathname, "?shareToken=private-token"))
      .toEqual({ routeId: id, districtId, surface: "protected", private: privateRoute });
  });
  it.each([
    ["creator-character-shaper-alias", "/character-shaper", "creator-studio-assets-character-new", "/studio/assets/characters/new"],
    ["creator-character-lab", "/character-lab", "creator-studio", "/studio/character"],
    ["creator-studio-character-lab", "/studio/character-lab", "creator-studio", "/studio/character"],
    ["creator-research-character-3d", "/research/character-3d", "creator-studio", "/studio/character"],
  ])("%s는 정식 캐릭터 화면과 같은 캠퍼스 분류를 유지한다", (id, pathname, targetId, targetPath) => {
    expect(routes.find((route) => route.id === id)).toEqual({ id, path: pathname });
    const target = campusBinding(targetId, targetPath);
    expect(target).toMatchObject({ districtId: "atelier", private: true });
    expect(campusBinding(id, pathname)).toEqual({ ...target, routeId: id });
    expect(campusBinding(id, pathname, "?shareToken=fixture")).toMatchObject({ surface: "protected", private: true });
  });
  it.each([
    ["catalog-compare-studio", "/compare/studio", "legal-about-technology-benchmarks", "/about/technology/benchmarks"],
    ["catalog-tech", "/tech", "legal-about-technology", "/about/technology"],
  ])("%s는 기존 기술 안내와 같은 공개 학습실이며 민감한 검색값은 보호한다", (id, pathname, referenceId, referencePath) => {
    expect(routes.find((route) => route.id === id)).toEqual({ id, path: pathname });
    expect(campusBinding(referenceId, referencePath))
      .toMatchObject({ districtId: "academy", surface: "room", private: false });
    expect(campusBinding(id, pathname))
      .toEqual({ routeId: id, districtId: "academy", surface: "room", private: false });
    expect(campusBinding(id, pathname, "?shareToken=private-token"))
      .toEqual({ routeId: id, districtId: "academy", surface: "protected", private: false });
  });
  it("MCP·CLI 연동 안내는 제작 도구 학습실에 속하고 Studio 표시 보호를 유지한다", () => {
    expect(routes.find((route) => route.id === "creator-studio-mcp"))
      .toEqual({ id: "creator-studio-mcp", path: "/studio/mcp" });
    expect(campusBinding("creator-studio-mcp", "/studio/mcp"))
      .toEqual({ routeId: "creator-studio-mcp", districtId: "academy", surface: "room", private: true });
    expect(campusBinding("creator-studio-mcp", "/studio/mcp", "?token=secret"))
      .toMatchObject({ districtId: "academy", surface: "protected", private: true });
  });
  it("개인 공간과 팀 가입은 기존 전용 화면과 보호 경계를 유지한다", () => {
    expect(campusBinding("creator-studio-personal-space", "/studio/space"))
      .toMatchObject({ districtId: "atelier", surface: "native", private: true });
    expect(campusBinding("team-people-join", "/team/people/join"))
      .toMatchObject({ districtId: "production", surface: "protected", private: true });
    expect(campusBinding("team-people-detail", "/team/people/workspace-1"))
      .toMatchObject({ districtId: "production", private: true });
    expect(campusBinding("creator-character-onboarding", "/onboarding/character")?.surface).toBe("protected");
    expect(campusBinding("engagement-taste-onboarding", "/onboarding/taste")?.surface).toBe("protected");
  });
  it.each([
    ["team-people-detail", "/team/people/workspace-1", true],
    ["production-project-overview", "/production/project/project-1", true],
    ["creator-studio-home", "/studio", true],
    ["account-messages", "/messages", true],
    ["collaboration-workspace", "/collaborate/workspace", true],
    ["community-promote-moderation", "/community/promote/moderation", false],
    ["community-post", "/community/post/studio", false],
    ["community-post", "/community/post/production", false],
  ] as const)("대소문자 별칭도 %s의 가림·보호 경계를 유지한다", (id, pathname, privateRoute) => {
    const binding = campusBinding(id, pathname);
    expect(binding).toMatchObject({ private: privateRoute });
    expect(campusBinding(id, pathname.toUpperCase())).toEqual(binding);
  });
  it.each(["token", "shareToken", "reviewToken", "presentationToken", "invite", "credential", "code", "state"])("isolates %s before showing any world or return target", (key) => {
    expect(campusProtectedSearch(`?${key}=secret`)).toBe(true);
    expect(campusBinding("market-home", "/market", `?${key}=secret`)?.surface).toBe("protected");
  });
  it("retains nine distinct districts, visual identities and unique direct actions", () => {
    expect(CAMPUS_DISTRICTS).toHaveLength(9);
    expect(new Set(CAMPUS_DISTRICTS.map((district) => district.artworkUrl)).size).toBe(9);
    for (const district of CAMPUS_DISTRICTS) {
      expect(district.artworkUrl).toMatch(/^\/(?:assets|brand)\//u);
      expect(new Set(district.destinations.map((item) => item.id)).size).toBe(district.destinations.length);
    }
    expect(CAMPUS_DISTRICTS.find((district) => district.id === "academy")?.destinations)
      .toContainEqual(expect.objectContaining({ id: "trace", href: "/learn/trace" }));
    expect(campusBinding("legal-about-technology-playbook", "/about/technology/playbook")?.districtId)
      .toBe("academy");
    expect(CAMPUS_DISTRICTS.find((district) => district.id === "gallery")?.destinations)
      .toContainEqual(expect.objectContaining({ id: "publish", href: "/community/promote/new" }));
  });
});
