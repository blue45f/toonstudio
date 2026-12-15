// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { useI18n } from "@/shared/lib/i18n";
import { archiveStudioProjectDocument, createStudioProjectDocument } from "../project/project-document-store";
import { CreateStartPage } from "../CreateStartPage";
import { createStudioProject, markStudioProjectOpened, readStudioProjectLibrary, STUDIO_PROJECT_LIBRARY_STORAGE_KEY } from "../project/project-library-store";

const initial = useI18n.getState().lang;
const mount = () => render(<MemoryRouter initialEntries={["/create"]}><CreateStartPage /></MemoryRouter>);

beforeEach(() => {
  localStorage.clear();
  useI18n.setState({ lang: "ko" });
});

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: initial });
  localStorage.clear();
});

describe("시작 원화와 최근 작업", () => {
  it("좌우 그림이 각자 한 가지 행동을 담으며 원화가 없어도 같은 행동을 제공한다", () => {
    mount();
    const draw = screen.getByRole("button", { name: "그리기" });
    const story = screen.getByRole("link", { name: "이야기부터 쓰기" });
    const nib = draw.querySelector("img");
    if (!nib) throw new Error("펜화가 없습니다.");
    expect(nib.getAttribute("srcset")).toContain("nib-small.jpg 768w");
    expect(story.querySelector("img")?.getAttribute("src")).toContain("storyboard.jpg");
    fireEvent.error(nib);
    expect(nib.isConnected).toBe(false);
    expect(screen.getByRole("button", { name: "그리기" })).toBe(draw);
    expect(story.getAttribute("href")).toBe("/create?intent=my-story");
    expect(screen.queryByRole("button", { name: "다음 작품" })).toBeNull();
  });

  it.each(["/create", "/create?section=continue"])("%s에서 기억한 문서가 사라져도 다른 원고로 들어가지 않는다", async (route) => {
    const project = createStudioProject(localStorage, { id: "work", title: "섬", kind: "webtoon" });
    const doc = createStudioProjectDocument(localStorage, project.id, { id: "page", title: "파도", kind: "webtoon" });
    createStudioProjectDocument(localStorage, project.id, { id: "other", title: "바람", kind: "webtoon" });
    markStudioProjectOpened(localStorage, project.id, doc.id);
    archiveStudioProjectDocument(localStorage, project.id, doc.id);
    render(<MemoryRouter initialEntries={[route]}><CreateStartPage /></MemoryRouter>);
    const link = await screen.findByRole("link", { name: "섬 · 원고 목록 확인" });
    expect(link.getAttribute("href")).toBe("/studio/p/work/production?view=documents");
    expect(document.querySelector('a[href*="/d/other"]')).toBeNull();
  });

  it("최근 작품을 양방향으로 넘겨도 실제로 열기 전에는 작품이나 순서를 바꾸지 않는다", () => {
    for (const id of ["older", "latest"]) createStudioProject(localStorage, { id, title: id, kind: "webtoon" });
    const state = readStudioProjectLibrary(localStorage);
    const before = JSON.stringify({
      ...state,
      projects: state.projects.map((project) => ({
        ...project,
        lastOpenedAt: project.id === "latest" ? "2026-11-07T08:00:00Z" : "2026-11-06T08:00:00Z",
      })),
    });
    localStorage.setItem(STUDIO_PROJECT_LIBRARY_STORAGE_KEY, before);
    mount();
    const next = screen.getByRole("button", { name: "다음 작품" });
    const previous = screen.getByRole("button", { name: "이전 작품" });
    const target = () => screen.getByRole("link", { name: /이어서 작업$/u }).getAttribute("href");
    expect(target()).toContain("/studio/p/latest/");
    next.focus();
    fireEvent.click(next);
    expect(target()).toContain("/studio/p/older/");
    expect(document.activeElement).toBe(next);
    fireEvent.click(next);
    expect(target()).toContain("/studio/p/latest/");
    fireEvent.click(previous);
    expect(target()).toContain("/studio/p/older/");
    expect(localStorage.getItem(STUDIO_PROJECT_LIBRARY_STORAGE_KEY)).toBe(before);
  });
});
