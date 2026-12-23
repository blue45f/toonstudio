// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";

import { workflowManuscriptArtSource } from "@/shared/components/site-experience/workflow-illustration";

import { IntegrationPage } from "./IntegrationUi";

afterEach(cleanup);

function renderPage(art?: { kind: "publish"; caption: string }) {
  return render(
    <MemoryRouter initialEntries={["/publish"]}>
      <IntegrationPage scene="press" title="게시 센터" description="설명" art={art}>
        <p>본문</p>
      </IntegrationPage>
    </MemoryRouter>,
  );
}

describe("IntegrationPage 헤더 아트 슬롯", () => {
  it("art를 넘긴 페이지는 소개 칸에 콘셉트 아트와 캡션을 렌더한다", () => {
    const { container } = renderPage({
      kind: "publish",
      caption: "게시 센터 연동 아틀리에 일러스트",
    });
    const figure = screen.getByRole("figure");
    expect(container.querySelectorAll("figure")).toHaveLength(1);
    expect(within(figure).getByText("게시 센터 연동 아틀리에 일러스트").tagName).toBe("FIGCAPTION");
    const art = within(figure).getByRole("img", { name: /\S/u });
    expect(art.closest("[data-visual-purpose]")?.getAttribute("data-visual-purpose")).toBe("publish");
    expect(art.getAttribute("src")).toBe(workflowManuscriptArtSource("publish", "wide"));
  });

  it("art를 넘기지 않은 페이지는 아트 없이 헤더만 렌더한다", () => {
    const { container } = renderPage();
    expect(container.querySelector("figure")).toBeNull();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("게시 센터");
  });
});
