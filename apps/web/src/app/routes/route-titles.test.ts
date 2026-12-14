import { describe, expect, it } from "vitest";

import { PRODUCT_IDENTITY } from "@/shared/lib/product-identity";

import { resolveRouteTitle } from "./route-titles";

const translate = ((key: string) => key) as unknown as Parameters<typeof resolveRouteTitle>[1];

describe("route title resolution", () => {
  it("preserves the complete localized introduction title at its new canonical address", () => {
    expect(resolveRouteTitle("/about/studio", translate, "ko")).toBe(PRODUCT_IDENTITY.ko.seoTitle);
    expect(resolveRouteTitle("/about/studio/", translate, "en")).toBe(PRODUCT_IDENTITY.en.seoTitle);
  });

  it("uses the product identity registry for the homepage title", () => {
    expect(resolveRouteTitle("/", translate, "ko")).toBe(PRODUCT_IDENTITY.ko.seoTitle);
    expect(resolveRouteTitle("/", translate, "en")).toBe(PRODUCT_IDENTITY.en.seoTitle);
  });

  it("gives the start sheet and the showcase their own browser titles", () => {
    expect(resolveRouteTitle("/create", translate)).toBe("route.createStart");
    expect(resolveRouteTitle("/showcase", translate, "ko")).toBe("창작 쇼케이스");
    expect(resolveRouteTitle("/showcase", translate, "en")).toBe("Showcase");
    expect(resolveRouteTitle("/showcase/work/1", translate, "ko")).toBe("창작 쇼케이스");
  });

  it("normalizes redirected creation tools before resolving their title", () => {
    expect(resolveRouteTitle("/publishing", translate)).toBe("route.studioPublish");
    expect(resolveRouteTitle("/shaper", translate)).toBe("route.shaper");
    expect(resolveRouteTitle("/music", translate)).toBe("route.studio");
    expect(resolveRouteTitle("/brush-lab", translate)).toBe("route.studio");
  });

  it("uses the primary route authority for Production and Studio front doors", () => {
    expect(resolveRouteTitle("/home", translate)).toBe("작업 홈");
    expect(resolveRouteTitle("/my", translate, "ko")).toBe("내 공간");
    expect(resolveRouteTitle("/my", translate, "en")).toBe("My Space");
    expect(resolveRouteTitle("/me", translate, "ko")).toBe("공개 프로필");
    expect(resolveRouteTitle("/me", translate, "en")).toBe("Public profile");
    expect(resolveRouteTitle("/discover", translate, "ko")).toBe("작품 발견");
    expect(resolveRouteTitle("/learn", translate, "ko")).toBe("배우기");
    expect(resolveRouteTitle("/production", translate)).toBe("route.production");
    expect(resolveRouteTitle("/production/projects", translate)).toBe("제작 프로젝트");
    expect(resolveRouteTitle("/production/projects/sample-project/review", translate)).toBe("route.production");
    expect(resolveRouteTitle("/studio/new", translate)).toBe("route.studioNew");
    expect(resolveRouteTitle("/studio/assets", translate)).toBe("route.studioAssets");
  });

  it("names the work library and the character picker by their own keys, not the shared studio fallback", () => {
    // `route.studio`는 여러 스튜디오 도구가 함께 쓰는 일반 제목이다. 서재(/studio)의 이름 "내 작업"을
    // 그 키에 넣으면 /music·/brush-lab·캐릭터 선택 화면의 탭 제목까지 "내 작업"이 된다(실제로 그랬다).
    expect(resolveRouteTitle("/studio", translate)).toBe("route.myWork");
    expect(resolveRouteTitle("/onboarding/character", translate)).toBe("route.characterOnboarding");
    expect(resolveRouteTitle("/music", translate)).not.toBe(resolveRouteTitle("/studio", translate));
  });

  it("uses specific titles for the unified team surfaces", () => {
    expect(resolveRouteTitle("/team", translate)).toBe("팀");
    expect(resolveRouteTitle("/team/people", translate)).toBe("사람·권한 관리");
    expect(resolveRouteTitle("/team/people/workspace-a", translate)).toBe("사람·권한 관리");
    // 합류 시트만은 초대받은 사람의 화면이라 전용 제목을 쓴다.
    expect(resolveRouteTitle("/team/people/join", translate)).toBe("팀 합류");
    expect(resolveRouteTitle("/team/recruiting", translate)).toBe("받은 지원 관리");
  });

  it("고른 언어로 문서 제목을 돌려주고, 영어 모드 제목에는 한글이 남지 않는다", () => {
    expect(resolveRouteTitle("/home", translate, "ko")).toBe("작업 홈");
    expect(resolveRouteTitle("/home", translate, "en")).toBe("Work home");
    // /team/recruiting 은 받은 지원을 관리하는 화면이다(하위 경로도 같은 이름).
    expect(resolveRouteTitle("/team/recruiting", translate, "ko")).toBe("받은 지원 관리");
    expect(resolveRouteTitle("/team/recruiting", translate, "en")).toBe("Applications");
    expect(resolveRouteTitle("/team/recruiting/role-1", translate, "en")).toBe("Applications");
    expect(resolveRouteTitle("/collaborate/post-1", translate, "en")).toBe("Jobs and commissions");
    for (const path of ["/home", "/my", "/me", "/showcase", "/discover", "/learn", "/team", "/team/people/a", "/team/people/join", "/team/recruiting", "/collaborate", "/collaborate/x",
      "/messages/thread", "/auth/callback", "/discover/works", "/watch", "/research/open-data/nasa"]) {
      expect(resolveRouteTitle(path, translate, "en"), path).not.toMatch(/[가-힣]/u);
    }
  });

  it("provides specific accessible labels for canvas-first studio workspaces", () => {
    expect(resolveRouteTitle("/studio/3d/dcc/build", translate)).toBe("3D 공간 제작");
    expect(resolveRouteTitle("/studio/3d/dcc/model", translate)).toBe("3D 모델링");
    expect(resolveRouteTitle("/studio/ai-lab", translate)).toBe("외부 AI Runtime · 개발자 프리뷰");
  });

  it("titles the character anchor lab with a key from the shell route namespace", () => {
    expect(resolveRouteTitle("/studio/anchor-lab", translate)).toBe("route.anchorLab");
    expect(resolveRouteTitle("/studio/anchor-lab/", translate)).toBe("route.anchorLab");
  });

  it("retains useful dynamic labels for creator pages", () => {
    expect(resolveRouteTitle("/author/%EA%B9%80%ED%9D%AC%EC%A4%80", translate)).toBe("김희준");
  });

  it("resolves static titles for studio benchmark and next-gen tech showcase routes", () => {
    expect(resolveRouteTitle("/compare/studio", translate)).toBe("route.compareStudio");
    expect(resolveRouteTitle("/tech", translate)).toBe("route.techShowcase");
  });
});
