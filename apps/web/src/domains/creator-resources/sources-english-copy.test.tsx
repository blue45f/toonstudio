// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { OPEN_API_FEATURES } from "./open-api-features";
import { RESOURCE_SOURCES } from "./sources";
import { SOURCES_COPY_EN } from "./sources-copy-en";
import { SOURCE_NOTES_EN } from "./sources-notes-en";
import { SourcesPage } from "./SourcesPage";

const HANGUL = /[가-힣]/u;

/** 제공처 이름은 고유명사라 빼고, 보이거나 읽히는 글만 모은다. */
function copyOf(root: Element) {
  const spoken = [...root.querySelectorAll("[aria-label],[title],[placeholder]")]
    .flatMap((node) => ["aria-label", "title", "placeholder"].map((name) => node.getAttribute(name) ?? ""));
  const names = RESOURCE_SOURCES.map((source) => source.name).sort((a, b) => b.length - a.length);
  return names.reduce((text, name) => text.replaceAll(name, ""), [root.textContent ?? "", ...spoken].join("\n"));
}

const renderPage = () => render(<MemoryRouter initialEntries={["/about/data"]}><SourcesPage /></MemoryRouter>);

beforeEach(() => useI18n.setState({ lang: "en" }));
afterEach(() => { cleanup(); useI18n.setState({ lang: "ko" }); });

describe("영어 자료 출처 화면", () => {
  it("모든 카드를 펼쳐도 제공처 이름 말고는 한글이 없다", () => {
    const { container } = renderPage();
    fireEvent.click(screen.getByRole("button", { name: "Show all" }));
    expect(container.querySelectorAll("article")).toHaveLength(RESOURCE_SOURCES.length + OPEN_API_FEATURES.length);
    expect(screen.getByPlaceholderText("e.g. free, global editions, contract, 3D")).toBeTruthy();
    expect(copyOf(container)).not.toMatch(HANGUL);
  });

  it.each(["free", "global editions", "contract", "3D", "무료"])("안내글의 '%s'로 찾으면 결과가 나온다", (query) => {
    renderPage();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: query } });
    expect(screen.queryByText("No matching providers")).toBeNull();
  });

  it("영어 짝에 한글이 없고 제공처 설명은 빠짐없이 짝이 있다", () => {
    expect(Object.values(SOURCES_COPY_EN).filter((text) => HANGUL.test(text))).toEqual([]);
    expect(Object.values(SOURCE_NOTES_EN).filter((text) => HANGUL.test(text))).toEqual([]);
    expect(Object.keys(SOURCE_NOTES_EN).sort()).toEqual(RESOURCE_SOURCES.map((source) => source.name).sort());
  });
});
