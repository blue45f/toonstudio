// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { GuidePage } from "./GuidePage";
import { useI18n } from "@/shared/lib/i18n";

const initial = useI18n.getState();

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
});

afterEach(() => {
  cleanup();
  useI18n.setState(initial);
});

function renderGuide() {
  return render(
    <MemoryRouter>
      <GuidePage />
    </MemoryRouter>,
  );
}

describe("GuidePage i18n", () => {
  it("한국어에서는 기존 한국어 문구가 그대로 렌더된다", () => {
    renderGuide();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("길잡이");
    // 계산법 전체는 접힌 항목 안에 있고, 접힌 제목이 예전 제목 그대로다.
    const method = document.getElementById("guide-method") as HTMLDetailsElement;
    expect(method.open).toBe(false);
    expect(method.querySelector("summary")?.textContent).toBe("랭킹은 이렇게 매겨요");
    expect(screen.getByText("순위를 떠받치는 4가지 장치")).toBeTruthy();
    expect(screen.getByText("실시간 인기")).toBeTruthy();
    expect(screen.getByText("기대 신작")).toBeTruthy();
    expect(screen.getAllByText("산식 보기").length).toBe(4);
  });

  it("첫 화면에 목차 앵커와 산식 규모 요약이 있다", () => {
    renderGuide();
    const nav = screen.getByRole("navigation", { name: "이 페이지에서 확인하는 것" });
    const hrefs = [...nav.querySelectorAll("a")].map((a) => a.getAttribute("href"));
    expect(hrefs).toEqual(["#guide-honesty", "#guide-how", "#guide-reach", "#guide-axes", "#guide-example"]);
    // 요약 수치는 본문이 읽는 단일 출처(lib/ranking.ts)와 같은 값이어야 한다.
    expect(screen.getByText("순위를 떠받치는 장치")).toBeTruthy();
    expect(screen.getByText("도달 가중을 매기는 플랫폼")).toBeTruthy();
    // 하고 싶은 일 그림 타일이 곧바로 그 화면으로 보낸다.
    const tiles = [...document.querySelectorAll<HTMLAnchorElement>(".picture-grid a.picture-tile")];
    expect(tiles.map((a) => [a.textContent, a.getAttribute("href")])).toEqual([
      ["랭킹", "/ranking"],
      ["둘러보기", "/discover"],
      ["그리기", "/studio"],
      ["도움말", "/help"],
    ]);
  });

  it("영어에서는 사전의 영어 문구로 렌더되고 한국어가 남지 않는다", () => {
    useI18n.setState({ lang: "en" });
    const { container } = renderGuide();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Guide");
    expect(document.querySelector("#guide-method > summary")?.textContent).toBe("How rankings are calculated");
    expect(screen.getByText("The four mechanisms behind the rankings")).toBeTruthy();
    expect(screen.getByText("Real-time popular")).toBeTruthy();
    expect(screen.getByText("Promising rookies")).toBeTruthy();
    expect(screen.getAllByText("View formula").length).toBe(4);
    expect(screen.getByRole("navigation", { name: "On this page" })).toBeTruthy();
    expect(container.textContent).not.toContain("랭킹은 이렇게");
    expect(container.textContent).not.toContain("산식 보기");
    expect(container.textContent).not.toContain("이 페이지에서 확인하는 것");
    fireEvent.keyDown(screen.getByRole("button", { name: "More" }), { key: "Enter" });
    expect(screen.getByRole("menuitem", { name: /Creator Studio Manual/u }).getAttribute("href")).toBe("/studio/manual");
  });

  it("실데이터 신뢰 계수 커스텀 SVG 도식과 44px 이상 토글·매뉴얼 링크를 제공한다", () => {
    renderGuide();
    const trustSvg = screen.getByRole("img", { name: /신뢰 계수 도식/u });
    expect(trustSvg.tagName.toLowerCase()).toBe("svg");

    const formulaToggles = screen.getAllByText("산식 보기");
    expect(formulaToggles).toHaveLength(4);
    for (const toggle of formulaToggles) {
      expect(toggle.className).toContain("min-h-11");
    }

    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    const manualLink = screen.getByRole("menuitem", { name: /창작 스튜디오 제작 매뉴얼/u });
    expect(manualLink.getAttribute("href")).toBe("/studio/manual");
  });
});
