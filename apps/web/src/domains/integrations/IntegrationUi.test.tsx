// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";

import { workflowManuscriptArtSource } from "@/shared/components/site-experience/workflow-illustration";

import { IntegrationPage } from "./IntegrationUi";

afterEach(cleanup);

function renderPage(art?: { kind: "publish"; caption: string }) {
  return render(
    <MemoryRouter initialEntries={["/publish"]}>
      <IntegrationPage eyebrow="배포" title="게시 센터" description="설명" art={art}>
        <p>본문</p>
      </IntegrationPage>
    </MemoryRouter>,
  );
}

describe("IntegrationPage 헤더 아트 슬롯", () => {
  it("art를 넘긴 페이지는 헤더에 콘셉트 아트와 캡션을 렌더한다", () => {
    const { container } = renderPage({
      kind: "publish",
      caption: "게시 센터 연동 아틀리에 일러스트",
    });
    expect(container.querySelector("figure")).not.toBeNull();
    expect(screen.getByText("게시 센터 연동 아틀리에 일러스트")).toBeTruthy();
    const image = container.querySelector('figure [data-visual-purpose="publish"] img');
    expect(image?.getAttribute("src")).toBe(workflowManuscriptArtSource("publish", "wide"));
    expect(image?.getAttribute("alt")?.trim()).toBeTruthy();
  });

  it("art를 넘기지 않은 페이지는 아트 없이 헤더만 렌더한다", () => {
    const { container } = renderPage();
    expect(container.querySelector("figure")).toBeNull();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("게시 센터");
  });
});
