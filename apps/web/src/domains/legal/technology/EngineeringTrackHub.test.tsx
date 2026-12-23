// @vitest-environment jsdom
import { readFileSync } from "node:fs";

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";

import { EngineeringPageFrame } from "./EngineeringStoryUi";
import { EngineeringTrackHub } from "./EngineeringTrackHub";
import {
  ENGINEERING_HUB_TRACKS,
  ENGINEERING_QUICK_COURSES,
  ENGINEERING_READER_ROLES,
  HUB_TRACK_COVERED_PAGE_IDS,
  HUB_TRACK_TOTAL_PAGES,
  hubTrackForPageId,
  hubTrackForPath,
  hubTrackItemHref,
} from "./engineering-hub-tracks";
import { openDocumentSwitch, openMoreItem } from "./engineering-page-test-helpers";
import { ENGINEERING_PAGES } from "./engineering-tech-pages";

import { useI18n } from "@/shared/lib/i18n-core";

const HANGUL = /[ㄱ-ㆎ가-힣]/u;

afterEach(() => {
  cleanup();
  useI18n.getState().setLang("ko");
});

describe("4-트랙 기술 허브 데이터 계약", () => {
  it("13개 기술 페이지 전원을 중복·누락 없이 4개 트랙에 배정하고 트랙 1에 드로잉 비교와 경쟁 비교(/about/compare)를 연결한다", () => {
    expect(ENGINEERING_HUB_TRACKS.map((track) => [track.number, track.id])).toEqual([
      [1, "glance"],
      [2, "architecture-code"],
      [3, "seminar"],
      [4, "trust-reference"],
    ]);

    expect(HUB_TRACK_COVERED_PAGE_IDS).toHaveLength(HUB_TRACK_TOTAL_PAGES);
    expect(new Set(HUB_TRACK_COVERED_PAGE_IDS).size).toBe(ENGINEERING_PAGES.length);
    expect([...HUB_TRACK_COVERED_PAGE_IDS].sort()).toEqual(ENGINEERING_PAGES.map((page) => page.id).sort());

    const byTrack = new Map(
      ENGINEERING_HUB_TRACKS.map((track) => [track.id, track.items.map((item) => hubTrackItemHref(item))]),
    );
    expect(byTrack.get("glance")).toEqual([
      "/about/technology/story",
      "/about/technology/videos",
      "/about/technology/drawing-compare",
      "/about/compare",
      "/about/technology/benchmarks",
    ]);
    expect(byTrack.get("architecture-code")).toEqual([
      "/about/technology/architecture",
      "/about/technology/atlas",
      "/about/technology/guides",
      "/about/technology/playbook",
    ]);
    expect(byTrack.get("seminar")).toEqual([
      "/about/technology/deck",
      "/about/technology/field-notes",
    ]);
    expect(byTrack.get("trust-reference")).toEqual([
      "/about/technology/libraries",
      "/about/technology/licenses",
      "/about/technology/glossary",
      "/about/technology/references",
    ]);

    for (const page of ENGINEERING_PAGES) {
      const track = hubTrackForPageId(page.id);
      expect(hubTrackForPath(page.href)?.id, page.id).toBe(track.id);
    }
    expect(hubTrackForPath("/about/compare")?.id).toBe("glance");
    expect(hubTrackForPath("/about/technology/benchmarks")?.id).toBe("glance");
    expect(hubTrackForPath("/about/technology/benchmarks/ai-assist")?.id).toBe("glance");
  });

  it("목적별 1클릭 읽기 코스는 3분·15분·30분 세 가지이며 영문 문구에 한글이 섞이지 않는다", () => {
    expect(ENGINEERING_QUICK_COURSES.map((course) => [course.id, course.minutes])).toEqual([
      ["quick-3m", 3],
      ["seminar-15m", 15],
      ["architecture-30m", 30],
    ]);

    for (const track of ENGINEERING_HUB_TRACKS) {
      for (const text of [track.label, track.summary, track.audience]) {
        expect(text.ko.trim()).toBeTruthy();
        expect(HANGUL.test(text.en), `${track.id}: ${text.en}`).toBe(false);
      }
      for (const item of track.items) {
        expect(HANGUL.test(item.roleSummary.en), item.roleSummary.en).toBe(false);
        if (item.kind === "companion") {
          expect(HANGUL.test(item.label.en), item.label.en).toBe(false);
          expect(HANGUL.test(item.badge.en), item.badge.en).toBe(false);
        }
      }
    }

    for (const course of ENGINEERING_QUICK_COURSES) {
      for (const text of [course.durationBadge, course.title, course.audience, course.summary, course.scopeNote, course.primaryLabel]) {
        expect(HANGUL.test(text.en), `${course.id}: ${text.en}`).toBe(false);
      }
      for (const link of course.companionLinks) {
        expect(HANGUL.test(link.label.en), link.label.en).toBe(false);
      }
    }

    for (const role of ENGINEERING_READER_ROLES) {
      expect(HANGUL.test(role.label.en), role.label.en).toBe(false);
      expect(HANGUL.test(role.question.en), role.question.en).toBe(false);
      for (const link of role.quickLinks) {
        expect(HANGUL.test(link.label.en), link.label.en).toBe(false);
      }
    }
  });

  it("4-트랙 허브 데이터는 대형 콘텐츠 모듈(도감·스토리·덱 모델·용어집)을 정적으로 끌어오지 않는다", () => {
    const source = readFileSync("apps/web/src/domains/legal/technology/engineering-hub-tracks.ts", "utf8");
    const imports = Array.from(source.matchAll(/from "(\.[^"]+)"/gu), (match) => match[1]);
    for (const specifier of imports) {
      expect(specifier, String(specifier)).toMatch(/engineering-(deck-state|story-content|tech-pages)$/u);
    }
  });
});

describe("EngineeringTrackHub UI 및 역할별 빠른 점프", () => {
  it("3분 파악 · 15분 세미나 · 30분 아키텍처 심화 코스와 4개 트랙을 44px 이상 터치 영역으로 표시한다", () => {
    const { container } = render(
      <MemoryRouter initialEntries={["/about/technology"]}>
        <EngineeringTrackHub />
      </MemoryRouter>,
    );

    expect(screen.getByText("3분 파악")).toBeTruthy();
    expect(screen.getByText("15분 세미나")).toBeTruthy();
    expect(screen.getByText("30분 아키텍처 심화")).toBeTruthy();

    const tracksList = screen.getByRole("list", { name: "주제별 문서" });
    expect(within(tracksList).getAllByRole("heading", { level: 3 }).map((el) => el.textContent)).toEqual([
      "개요와 비교",
      "아키텍처와 실무 코드",
      "기술 세미나 발표",
      "신뢰와 참고 자료",
    ]);

    // 문서를 묶은 순서 번호는 화면에 내지 않는다.
    expect(container.textContent).not.toMatch(/트랙\s*\d|Track\s*\d/iu);

    const compareLink = within(tracksList).getByRole("link", { name: /경쟁 비교/u });
    expect(compareLink.getAttribute("href")).toBe("/about/compare");

    const interactiveElements = container.querySelectorAll("a[href], button");
    expect(interactiveElements.length).toBeGreaterThan(15);
    for (const element of interactiveElements) {
      expect(element.className, element.textContent ?? "").toContain("min-h-11");
    }
  });

  it("역할 버튼을 누르면 추천 바로가기 바와 해당 코스·트랙이 강조된다", () => {
    const { container } = render(
      <MemoryRouter initialEntries={["/about/technology"]}>
        <EngineeringTrackHub />
      </MemoryRouter>,
    );

    const engineerButton = screen.getByRole("button", { name: "실무 개발자" });
    fireEvent.click(engineerButton);
    expect(engineerButton.getAttribute("aria-pressed")).toBe("true");

    const recommended = screen.getByRole("region", { name: "선택한 역할 추천 바로가기" });
    expect(within(recommended).getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual([
      "/about/technology/architecture",
      "/about/technology/guides#blueprints",
      "/about/technology/atlas",
    ]);
    expect(container.querySelector('[data-quick-course="architecture-30m"]')?.getAttribute("data-highlighted")).toBe("true");
    expect(container.querySelector('[data-hub-track="architecture-code"]')?.getAttribute("data-highlighted")).toBe("true");

    // 같은 역할을 다시 누르면 전체 역할 상태로 돌아간다.
    fireEvent.click(engineerButton);
    expect(engineerButton.getAttribute("aria-pressed")).toBe("false");
    expect(screen.queryByRole("region", { name: "선택한 역할 추천 바로가기" })).toBeNull();
  });

  it("영어 로케일에서는 4-트랙 허브에 한글이 섞이지 않는다", () => {
    useI18n.getState().setLang("en");
    const { container } = render(
      <MemoryRouter initialEntries={["/about/technology"]}>
        <EngineeringTrackHub />
      </MemoryRouter>,
    );
    expect(HANGUL.test(container.textContent ?? "")).toBe(false);
  });
});

describe("하위 문서의 이웃 문서 이동", () => {
  it("머리 그림의 문서 바꾸기에 같은 주제의 문서와 모든 문서로 가는 길이 있고, 지금 쪽에만 표시가 붙는다", () => {
    const { container } = render(
      <MemoryRouter initialEntries={["/about/technology/guides"]}>
        <EngineeringPageFrame pageId="guides">
          <p>본문</p>
        </EngineeringPageFrame>
      </MemoryRouter>,
    );
    expect(container.textContent).not.toMatch(/트랙\s*\d/u);
    // 접힌 동안 이웃 문서 목록은 화면을 차지하지 않는다.
    expect(container.querySelectorAll('a[href="/about/technology/guides"]')).toHaveLength(0);

    const menu = openDocumentSwitch();
    const items = within(menu).getAllByRole("menuitem");
    const hrefs = items.map((item) => item.getAttribute("href"));
    expect(hrefs).toEqual([...hubTrackForPageId("guides").items.map((item) => hubTrackItemHref(item)), "/about/technology"]);
    expect(items.filter((item) => item.getAttribute("aria-current") === "page").map((item) => item.getAttribute("href"))).toEqual(["/about/technology/guides"]);
  });

  it("더보기에는 주소 복사와 소개 문서가 있고 문서 바꾸기의 항목을 되풀이하지 않는다", () => {
    render(
      <MemoryRouter initialEntries={["/about/technology/guides"]}>
        <EngineeringPageFrame pageId="guides">
          <p>본문</p>
        </EngineeringPageFrame>
      </MemoryRouter>,
    );
    expect(openMoreItem(/주소 복사/u)).toBeTruthy();
    const hrefs = within(screen.getByRole("menu")).getAllByRole("menuitem").map((item) => item.getAttribute("href"));
    for (const href of ["/about", "/about/workflow", "/about/principles", "/about/compare"]) expect(hrefs).toContain(href);
    for (const item of hubTrackForPageId("guides").items) expect(hrefs).not.toContain(hubTrackItemHref(item));
  });
});
