// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";

import { hubTrackForPageId, hubTrackItemHref } from "./engineering-hub-tracks";
import { openDocumentSwitch, openMoreItem } from "./engineering-page-test-helpers";
import { ENGINEERING_PAGES, type EngineeringPageId } from "./engineering-tech-pages";
import { EngineeringPageFrame, EngineeringPageIntro } from "./EngineeringStoryUi";

afterEach(cleanup);

function renderIntro(pageId: EngineeringPageId) {
  const result = render(
    <MemoryRouter initialEntries={["/about/technology"]}>
      <EngineeringPageFrame pageId={pageId}>
        <EngineeringPageIntro pageId={pageId} title="제목" description="설명" />
      </EngineeringPageFrame>
    </MemoryRouter>,
  );
  // 소개는 그림 귀퉁이 단추 안에 접혀 있다.
  const trigger = screen.getByRole("button", { name: "소개·소리·숫자" });
  expect(trigger.getAttribute("aria-expanded")).toBe("false");
  fireEvent.click(trigger);
  expect(trigger.getAttribute("aria-expanded")).toBe("true");
  return result;
}

describe("EngineeringPageIntro 발표 순서", () => {
  it("발표 동선이 없는 자료 페이지에는 발표 순서를 쓰지 않는다", () => {
    renderIntro("licenses");
    expect(screen.getByRole("heading", { level: 1, name: "라이선스" })).toBeTruthy();
    expect(screen.queryByText(/발표 동선 \d|Talk path \d/u)).toBeNull();
  });

  it("발표 동선 페이지는 몇 번째인지 보여준다", () => {
    renderIntro("story");
    expect(screen.getByText(/발표 동선 1\/5|Talk path 1\/5/u)).toBeTruthy();
  });
});

describe("EngineeringPageIntro 안내 줄", () => {
  it.each(ENGINEERING_PAGES.map((page) => page.id))("%s 머리말은 질문·대상·다음에 읽을 것을 레지스트리에서 보여준다", (pageId) => {
    const index = ENGINEERING_PAGES.findIndex((page) => page.id === pageId);
    const page = ENGINEERING_PAGES[index];
    const next = ENGINEERING_PAGES[index + 1];
    renderIntro(pageId);

    const guide = document.querySelector("dl");
    if (!guide || !page) throw new Error(`guide strip missing for ${pageId}`);
    const scope = within(guide);
    expect(scope.getByText("이 페이지가 답하는 질문").nextElementSibling?.textContent).toBe(page.question?.ko);
    expect(scope.getByText("이런 분께").nextElementSibling?.textContent).toBe(page.audience?.ko);

    // 다음에 읽을 것은 하단 이어보기와 같은 순서(레지스트리 순서)다. 마지막 페이지만 기술 허브로 돌아간다.
    const link = scope.getByRole("link");
    expect(link.getAttribute("href")).toBe(next ? next.href : "/about/technology");
    expect(link.textContent).toBe(next ? next.label.ko : "기술 허브로 돌아가 다른 길 고르기");
  });

  it("안내 줄은 머리말 설명 바로 뒤, 읽기 시간 줄 앞에 있다", () => {
    renderIntro("story");
    const description = screen.getByText("설명");
    const guide = document.querySelector("dl");
    expect(description.compareDocumentPosition(guide as Node) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByText(/읽기 약 \d+분/u).compareDocumentPosition(guide as Node) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
  });
});

describe("EngineeringPageFrame 이어보기 및 문서 바꾸기", () => {
  it.each(ENGINEERING_PAGES.map((page) => page.id))("%s 의 이전·다음 글은 레지스트리 순서와 같고 기술 허브 카드는 처음과 끝에만 온다", (pageId) => {
    const index = ENGINEERING_PAGES.findIndex((page) => page.id === pageId);
    const previous = ENGINEERING_PAGES[index - 1];
    const next = ENGINEERING_PAGES[index + 1];
    render(
      <MemoryRouter initialEntries={["/about/technology"]}>
        <EngineeringPageFrame pageId={pageId}>
          <p>본문</p>
        </EngineeringPageFrame>
      </MemoryRouter>,
    );

    const pager = screen.getByRole("navigation", { name: /기술 문서 이어보기|Continue through/u });
    const links = within(pager).getAllByRole("link");
    expect(links.map((link) => link.getAttribute("href"))).toEqual([previous ? previous.href : "/about/technology", next ? next.href : "/about/technology"]);

    // 순서의 맨 앞 글(아키텍처 해설)에는 이전 글 대신, 맨 끝 글(라이선스)에는 다음 글 대신 기술 허브 카드가 온다.
    const hubCards = links.filter((link) => link.getAttribute("href") === "/about/technology");
    expect(hubCards).toHaveLength(previous && next ? 0 : 1);
    for (const hub of hubCards) expect(hub.textContent).toContain("읽는 길 모두 보기");
    if (previous) for (const text of ["이전 글", previous.label.ko]) expect(links[0]?.textContent, text).toContain(text);
    if (next) for (const text of ["다음 글", next.label.ko]) expect(links[1]?.textContent, text).toContain(text);

    // 귀퉁이의 문서 바꾸기: 지금 문서는 하나만 표시되고 이웃 문서와 전체 목록으로 이어진다.
    const items = within(openDocumentSwitch()).getAllByRole("menuitem");
    expect(items.map((item) => item.getAttribute("href"))).toEqual([
      ...hubTrackForPageId(pageId).items.map((item) => hubTrackItemHref(item)),
      "/about/technology",
    ]);
    expect(items.filter((item) => item.getAttribute("aria-current") === "page").map((item) => item.getAttribute("href"))).toEqual([ENGINEERING_PAGES[index]?.href]);
  });

  it("모든 문서는 문서 바꾸기 묶음 어딘가에 들어 있어 갈 길을 잃지 않는다", () => {
    const reachable = new Set(ENGINEERING_PAGES.flatMap((page) => hubTrackForPageId(page.id).items.map((item) => hubTrackItemHref(item))));
    for (const page of ENGINEERING_PAGES) expect(reachable.has(page.href), page.id).toBe(true);
  });

  it("읽기 순서는 큰 그림 두 해설로 시작해 라이선스로 끝난다", () => {
    expect(ENGINEERING_PAGES.map((page) => page.id).slice(0, 3)).toEqual(["architecture", "libraries", "story"]);
    expect(ENGINEERING_PAGES.at(-1)?.id).toBe("licenses");
  });
});


describe("문서 틀의 머리", () => {
  function renderFrame() {
    return render(
      <MemoryRouter initialEntries={["/about/technology/atlas"]}>
        <EngineeringPageFrame pageId="atlas" action={{ label: "할 일", to: "/studio" }} more={[{ label: "이 쪽의 일", to: "/status" }]}>
          <EngineeringPageIntro pageId="atlas" title="기술 도감" description="검색 안내" aside={<p>확인한 날</p>} />
          <p>도감 본문</p>
        </EngineeringPageFrame>
      </MemoryRouter>,
    );
  }

  it("제목 하나와 할 일 하나만 두고 나머지는 더보기에 모은다", () => {
    renderFrame();
    expect(screen.getAllByRole("heading", { level: 1 }).map((heading) => heading.textContent)).toEqual(["기술 도감"]);
    expect(screen.getByRole("link", { name: "할 일" }).getAttribute("href")).toBe("/studio");
    expect(openMoreItem("주소 복사")).toBeTruthy();
    const items = within(screen.getByRole("menu")).getAllByRole("menuitem");
    expect(items.flatMap((item) => item.getAttribute("href") ?? [])).toEqual(["/status", "/about", "/about/workflow", "/about/principles", "/about/compare"]);
  });

  it("Escape로 문서 바꾸기를 닫는다", () => {
    renderFrame();
    fireEvent.keyDown(openDocumentSwitch(), { key: "Escape" });
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("소개·설명·덧붙임은 그림 귀퉁이 단추 안에 담는다", () => {
    renderFrame();
    const trigger = screen.getByRole("button", { name: "소개·소리·숫자" });
    const panel = document.getElementById(trigger.getAttribute("aria-controls") ?? "");
    if (!panel) throw new Error("소개 칸이 없습니다.");
    for (const text of ["검색 안내", "확인한 날", "이 페이지가 답하는 질문"]) expect(within(panel).getByText(text), text).toBeTruthy();
  });
});
