// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";

import { createStudioProjectWithInitialDocument } from "../project/project-creation";
import { archiveStudioProjectDocument, createStudioProjectDocument } from "../project/project-document-store";
import { StudioWorkspaceHero } from "./StudioWorkspaceHero";
import { manuscriptCompletion } from "./studio-workspace-hero-model";

describe("studio workspace hero completion model", () => {
  it("returns null when there is nothing to measure", () => {
    expect(manuscriptCompletion([])).toBeNull();
    expect(manuscriptCompletion([{ status: "trashed" }])).toBeNull();
  });

  it("counts archived manuscripts as finished", () => {
    expect(manuscriptCompletion([
      { status: "active" },
      { status: "archived" },
      { status: "archived" },
      { status: "trashed" },
    ])).toEqual({ done: 2, total: 3, ratio: 2 / 3 });
  });

  it("handles an untouched manuscript list", () => {
    expect(manuscriptCompletion([{ status: "active" }])).toEqual({ done: 0, total: 1, ratio: 0 });
  });
});

afterEach(() => { cleanup(); window.localStorage.clear(); });

describe("studio workspace hero rendering", () => {
  it("실제 표지와 작업·보관 건수를 구분하고 표지를 읽지 못하면 작품 글자로 대체한다", () => {
    const { project } = createStudioProjectWithInitialDocument(localStorage, { title: "소나기", kind: "webtoon" });
    const extra = createStudioProjectDocument(localStorage, project.id, { title: "이전 원고", kind: "webtoon" });
    archiveStudioProjectDocument(localStorage, project.id, extra.id);
    const { container } = render(<MemoryRouter>
      <StudioWorkspaceHero project={{ ...project, thumbnailUrl: "/cover.jpg" }} resume={null}
        resumeActionLabel={null} canResume resumeHref="/studio" allWorksHref="/studio" t={(ko) => ko} />
    </MemoryRouter>);
    expect(screen.getByRole("meter", { name: "원고 보관 비율" }).getAttribute("aria-valuetext"))
      .toBe("총 2개 중 1개 보관");
    expect(screen.getByText("작업 중 1")).toBeTruthy();
    expect(screen.getByText("보관 1")).toBeTruthy();
    const image = container.querySelector(".workspace-folio-print img");
    if (!image) throw new Error("저장한 표지를 찾지 못했습니다.");
    expect(image.getAttribute("src")).toBe("/cover.jpg");
    fireEvent.error(image);
    expect(container.querySelector(".workspace-folio-lettering")).toBeTruthy();
    expect(container.querySelector(".workspace-folio-print img")).toBeNull();
  });

  it("renders the one-click continue CTA as the tour target", () => {
    render(
      <MemoryRouter>
        <StudioWorkspaceHero
          project={null}
          resume={null}
          resumeActionLabel={null}
          canResume={false}
          resumeHref="/studio/new"
          allWorksHref="/studio"
          t={(ko: string) => ko}
        />
      </MemoryRouter>,
    );
    const cta = screen.getByRole("link", { name: /새 작품 만들기/ });
    expect(cta.getAttribute("data-tour-target")).toBe("continue");
    // 이어갈 작품이 없으면 resumeHref(양식 직행)가 아니라 작품 시작 정문(/create)으로 간다(A5 — 시작 입구 단일화).
    expect(cta.getAttribute("href")).toBe("/create");
    expect(screen.queryByRole("progressbar")).toBeNull();
  });
});
