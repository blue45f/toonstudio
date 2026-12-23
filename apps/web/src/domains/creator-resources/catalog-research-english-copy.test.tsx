// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { loadCatalogResearch } from "./catalog-research-data";
import { researchPromptsEn, tx } from "./catalog-research-text";
import { CATALOG_RESEARCH_COPY_EN } from "./catalog-research-copy-en";
import { CatalogResearchPage } from "./CatalogResearchPage";
import { buildResearchSnapshot, emptyResearchNotebook, parseResearchSnapshot, researchMarkdown, researchPrompts } from "@/shared/lib/catalog-research";
import { useI18n } from "@/shared/lib/i18n";

vi.mock("./catalog-research-data", () => ({ loadCatalogResearch: vi.fn(), downloadResearchFile: vi.fn() }));

const HANGUL = /[가-힣]/u;
const FIRST = "별빛 학교";
const SECOND = "밤의 마왕";
const AUTHOR = "테스트 작가";

/** 작품명(표지에는 첫 글자)과 작가 이름은 고유명사라 빼고, 보이거나 읽히는 글을 모은다. */
function koreanLeft(root: Element): string[] {
  const spoken = [...root.querySelectorAll("[aria-label],[title],[placeholder],[alt]")]
    .flatMap((node) => ["aria-label", "title", "placeholder", "alt"].map((name) => node.getAttribute(name) ?? ""));
  const texts = [...root.querySelectorAll("*")]
    .flatMap((node) => [...node.childNodes].filter((child) => child.nodeType === Node.TEXT_NODE).map((child) => child.textContent ?? ""));
  return [...texts, ...spoken]
    .map((text) => [FIRST, SECOND, AUTHOR].reduce((rest, name) => rest.replaceAll(name, ""), text).trim())
    .filter((text) => HANGUL.test(text) && text !== FIRST[0] && text !== SECOND[0]);
}

const work = (id: string, title: string, genres: string[], tags: string[], status: string) => ({
  id, slug: id, title, author: AUTHOR, type: "webtoon", status, releaseYear: 2026, genres, tags, ageRating: "all",
  availability: [{ platformId: "naver-webtoon" }, { platformId: "kakao-page" }],
});
const snapshot = buildResearchSnapshot(
  [work("one", FIRST, ["판타지"], ["회귀"], "ongoing"), work("two", SECOND, ["판타지", "로맨스"], ["회귀", "빙의"], "completed")],
  { crawledAt: "2026-06-27T03:50:38Z", sourceVersion: "test" },
  "0123456789abcdef",
);

async function openPage(address: string) {
  vi.mocked(loadCatalogResearch).mockResolvedValue({ dataset: parseResearchSnapshot(snapshot), mode: "network", offlineReady: true });
  const view = render(<MemoryRouter initialEntries={[address]}><CatalogResearchPage /></MemoryRouter>);
  await screen.findAllByText(FIRST);
  view.container.querySelectorAll("details").forEach((fold) => { fold.open = true; });
  return view;
}

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal("navigator", Object.assign(Object.create(navigator), { locks: { request: async (_key: string, operation: () => unknown) => operation() } }));
  useI18n.setState({ lang: "en" });
});
afterEach(() => { cleanup(); localStorage.clear(); vi.unstubAllGlobals(); useI18n.setState({ lang: "ko" }); });

describe("영어 작품 비교 화면", () => {
  it("영어 글에 한글이 남지 않고 자리표시가 원문과 같다", () => {
    const marks = (text: string) => (text.match(/\{v\d\}/gu) ?? []).sort().join();
    for (const [ko, en] of Object.entries(CATALOG_RESEARCH_COPY_EN)) {
      expect(en, ko).not.toMatch(HANGUL);
      expect(marks(en), ko).toBe(marks(ko));
      expect(tx(ko), ko).toBe(en);
    }
  });

  it("작품을 고르고 태그로 거른 화면에 작품명과 작가 말고는 한글이 없다", async () => {
    const { container } = await openPage("/research/catalog?compare=one,two&tag=회귀&genre=판타지");
    expect(koreanLeft(container)).toEqual([]);
    expect(screen.getByRole("option", { name: "Fantasy" })).toBeTruthy();
    expect(container.textContent).toContain("KakaoPage");
  });

  it("기획 노트도 칸 이름과 단추, 저장 알림까지 영어다", async () => {
    const { container } = await openPage("/research/catalog/notebook?compare=one,two");
    fireEvent.change(screen.getByRole("textbox", { name: /Research question/u }), { target: { value: "note" } });
    fireEvent.click(screen.getByRole("button", { name: "Save notes" }));
    expect(await screen.findByText("Planning notes saved in this browser.")).toBeTruthy();
    expect(koreanLeft(container)).toEqual([]);
  });

  it("질문은 한국어판과 개수가 같고, 내려받는 노트의 제목 줄도 영어다", () => {
    expect(researchPromptsEn([])).toHaveLength(researchPrompts([]).length);
    expect(researchPromptsEn([]).join("\n")).not.toMatch(HANGUL);
    expect(researchMarkdown(emptyResearchNotebook(), [], snapshot, tx)).not.toMatch(HANGUL);
    expect(researchMarkdown(emptyResearchNotebook(), [], snapshot)).toContain("# ToonStudio 작품 리서치 노트");
  });
});
