// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { SiteArtSurfaceSpotlight } from "./SiteArtSurfaceSpotlight";
import { SiteNextLinks } from "./SiteNextLinks";

// 링크만 표시하는 페이지에서 상세 원화와 장면별 설명을 받지 않는지 검사한다.
vi.mock("./site-art-cards-data", () => { throw new Error("다음 작업 줄에는 상세 카드 데이터가 필요하지 않습니다."); });

let mockedLang = "ko";
vi.mock("@/shared/lib/i18n", () => ({
  useI18n: (selector: (state: { lang: string }) => unknown) =>
    selector({ lang: mockedLang }),
}));

afterEach(() => {
  mockedLang = "ko";
  cleanup();
});

describe("SiteArtSurfaceSpotlight (본문 안 다음 작업 줄)", () => {
  it("그림·장식 없이 카드의 목적지만 글자 링크로 그린다", () => {
    const { container } = render(
      <MemoryRouter initialEntries={["/discover"]}>
        <SiteArtSurfaceSpotlight cardId="nb-discover-spotlight" compact />
      </MemoryRouter>,
    );
    const nav = screen.getByRole("navigation", { name: "다음 작업" });
    expect(nav.getAttribute("data-site-shortcuts")).toBe("nb-discover-spotlight");
    expect(Array.from(nav.querySelectorAll("a")).map((link) => link.getAttribute("href")))
      .toEqual(["/explore", "/ranking", "/recommend"]);
    expect(screen.getByRole("link", { name: /맞춤 추천/u }).getAttribute("href")).toBe("/recommend");
    // 생성형 그림·궤도 장식·렌즈 단추·"스마트 AI 보조" 띠·접기 요약을 다시 그리지 않는다.
    expect(container.querySelector("img, svg circle, details, button")).toBeNull();
    expect(container.textContent).not.toMatch(/AI|✦|STAGE|0[1-3]|아틀리에/u);
    for (const link of nav.querySelectorAll("a")) expect(link.className).toContain("min-h-11");
  });

  it("지금 화면으로 가는 링크는 빼고, 남은 게 없으면 그리지 않는다", () => {
    render(
      <MemoryRouter initialEntries={["/ranking"]}>
        <SiteArtSurfaceSpotlight cardId="nb-discover-spotlight" />
      </MemoryRouter>,
    );
    const hrefs = Array.from(screen.getByRole("navigation").querySelectorAll("a")).map((link) => link.getAttribute("href"));
    expect(hrefs).not.toContain("/ranking");
    expect(hrefs).toHaveLength(2);
  });

  it("영어 모드에는 한글이 남지 않는다", () => {
    mockedLang = "en";
    const { container } = render(
      <MemoryRouter initialEntries={["/studio"]}>
        <SiteArtSurfaceSpotlight pathname="/studio" defaultOpen />
      </MemoryRouter>,
    );
    expect(container.textContent).not.toMatch(/[가-힣]/u);
    expect(screen.getByRole("navigation", { name: "Next" })).toBeTruthy();
  });

  it("본문 아래 다음 작업 줄이 있으면 링크를 그 줄에 합치고 본문 안 줄은 그리지 않는다", () => {
    const { container } = render(
      <MemoryRouter initialEntries={["/ranking"]}>
        <SiteArtSurfaceSpotlight cardId="nb-discover-spotlight" />
        <SiteNextLinks links={[{ href: "/learn", ko: "배우기", en: "Learn" }, { href: "/explore", ko: "작품 찾기", en: "Explore" }]} />
      </MemoryRouter>,
    );
    // 한 화면에 '다음 작업' 줄은 하나뿐이고, 같은 이름의 줄이 두 번 나오지 않는다.
    expect(screen.getAllByRole("navigation", { name: "다음 작업" })).toHaveLength(1);
    expect(container.querySelector("[data-site-shortcuts]")).toBeNull();
    const hrefs = Array.from(screen.getByRole("navigation", { name: "다음 작업" }).querySelectorAll("a")).map((link) => link.getAttribute("href"));
    // 아래 줄 링크가 먼저, 본문 안 줄 링크는 뒤에 붙고 같은 주소(/explore)는 한 번만 나온다. 지금 화면(/ranking)은 빠진다.
    expect(hrefs).toEqual(["/learn", "/explore", "/recommend"]);
  });

  it("아래 줄이 사라지면 본문 안 줄이 다시 보인다", () => {
    const { rerender } = render(
      <MemoryRouter initialEntries={["/my"]}>
        <SiteArtSurfaceSpotlight cardId="nb-discover-spotlight" />
        <SiteNextLinks links={[{ href: "/learn", ko: "배우기", en: "Learn" }]} />
      </MemoryRouter>,
    );
    expect(document.querySelector("[data-site-shortcuts]")).toBeNull();
    rerender(
      <MemoryRouter initialEntries={["/my"]}>
        <SiteArtSurfaceSpotlight cardId="nb-discover-spotlight" />
        <SiteNextLinks links={[]} />
      </MemoryRouter>,
    );
    expect(document.querySelector("[data-site-shortcuts]")).not.toBeNull();
    expect(screen.getAllByRole("navigation", { name: "다음 작업" })).toHaveLength(1);
  });

  it("여러 여정의 다음 링크는 그룹 이름표를 표시하고 보조·실험실 링크는 닫힌 더 둘러보기 details로 접는다", () => {
    const { container } = render(
      <MemoryRouter initialEntries={["/studio"]}>
        <SiteNextLinks
          links={[
            { href: "/studio/comic", ko: "웹툰 만들기", en: "Webtoon" },
            { href: "/production", ko: "연재 관리", en: "Production" },
            { href: "/market", ko: "소재 마켓", en: "Asset Market" },
            { href: "/studio/ai-lab", ko: "AI 창작 실험실", en: "AI Creative Lab" },
            { href: "/brand-film", ko: "브랜드 필름", en: "Brand film" },
          ]}
        />
      </MemoryRouter>,
    );
    const nav = screen.getByRole("navigation", { name: "다음 작업" });
    const primaryItems = [...nav.querySelectorAll(":scope > ul > li")];
    expect(primaryItems.map((el) => el.getAttribute("data-journey-group"))).toEqual([
      "draw",
      "series-team",
      "assets-learn",
    ]);
    expect(primaryItems.map((el) => el.querySelector("span")?.textContent)).toEqual([
      "그리기",
      "연재/팀",
      "소재/배움",
    ]);
    const details = container.querySelector<HTMLDetailsElement>('details[data-site-next-explore-more="true"]');
    expect(details).not.toBeNull();
    expect(details?.open).toBe(false);
    expect(details?.querySelector("details")).toBeNull();
    expect(details?.querySelector("summary")?.textContent).toContain("더 둘러보기");
    expect(details?.querySelector("summary")?.className).toContain("min-h-11");
    expect([...(details?.querySelectorAll("a[href]") ?? [])].map((el) => el.getAttribute("href"))).toEqual([
      "/studio/ai-lab",
      "/brand-film",
    ]);
  });

  it("CSS에 빛 번짐·유리·그라데이션·원시 색이 없다", () => {
    const css = readFileSync("apps/web/src/shared/components/site-experience/site-art-ui.css", "utf8");
    expect(css).not.toMatch(/backdrop-filter|drop-shadow|gradient|box-shadow|#[0-9a-f]{3,8}\b|rgba?\(/iu);
  });

  it("상자(테두리·둥근 모서리·면)가 아니라 위 경계선 한 줄이고, 화면 쪽 h2 규칙에 지지 않는다", () => {
    const css = readFileSync("apps/web/src/shared/components/site-experience/site-art-ui.css", "utf8");
    const block = /\.site-shortcuts\s*\{([^}]*)\}/u.exec(css)?.[1] ?? "";
    expect(block).toMatch(/border-top:\s*1px solid var\(--color-line\)/u);
    expect(block).not.toMatch(/border-radius|background|(^|[^-])border:/u);
    // .learn-page h2(0,1,1)보다 높은 명시도(0,2,0)로 제목 크기를 고정한다.
    expect(css).toMatch(/\.site-shortcuts \.site-shortcuts__title\s*\{[^}]*font-size:\s*14px/u);
    const nextCss = readFileSync("apps/web/src/shared/components/site-experience/site-next-links.css", "utf8");
    expect(nextCss).toMatch(/\.site-next-links \.site-next-links__title\s*\{[^}]*font-size:\s*14px/u);
  });
});
