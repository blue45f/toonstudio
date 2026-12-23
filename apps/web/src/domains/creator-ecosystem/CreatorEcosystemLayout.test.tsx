// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";

import { CreatorEcosystemLayout } from "./CreatorEcosystemLayout";

afterEach(cleanup);

function LocationProbe() {
  return <output data-testid="location">{useLocation().pathname}</output>;
}

describe("창작자 생태계 일러스트 패널", () => {
  it.each([
    ["/ecosystem/education", "성장 · 교육"],
    ["/ecosystem/collaboration", "비즈니스 · 협업"],
    ["/ecosystem/fandom", "팬덤 · 코스프레"],
    ["/ecosystem/library", "라이브러리"],
  ])("%s에서 지금 갈래를 이름표에 보이고 오류와 입력을 보존한다", (path, label) => {
    render(<MemoryRouter initialEntries={[path]}>
      <CreatorEcosystemLayout scene="artclass" title="창작자 도구" intro="필요한 자료를 확인하세요.">
        <label>내 메모<input defaultValue="이어서 작성" /></label>
        <p role="alert">연결을 확인하세요.</p>
      </CreatorEcosystemLayout>
    </MemoryRouter>);
    const input = screen.getByRole("textbox", { name: "내 메모" });
    const nav = screen.getByRole("navigation", { name: "창작자 생태계 메뉴" });
    // 네 갈래를 여는 이름표가 본문보다 앞에 있고, 안내 글은 접혀 본문 뒤에 있다.
    expect(nav.compareDocumentPosition(input) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const about = screen.getByText("안내").closest("details");
    expect(about?.open).toBe(false);
    if (!about) throw new Error("안내 접힘이 없습니다.");
    expect(input.compareDocumentPosition(about) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const trigger = within(nav).getByRole("button");
    expect(trigger.textContent).toContain(label);
    expect(screen.getByRole("textbox", { name: "내 메모" }).getAttribute("value")).toBe("이어서 작성");
    expect(screen.getByRole("alert").textContent).toBe("연결을 확인하세요.");
    expect(screen.queryAllByRole("img").filter((node) => !node.closest(".scene-head"))).toHaveLength(0);

    fireEvent.keyDown(trigger, { key: "Enter" });
    const links = screen.getAllByRole("menuitem");
    expect(links).toHaveLength(4);
    const selected = links.filter((link) => link.getAttribute("aria-current") === "page");
    expect(selected.map((link) => link.textContent)).toEqual([label]);
  });

  it("키보드로 이름표를 열어 다른 갈래로 건너간다", () => {
    render(<MemoryRouter initialEntries={["/ecosystem/education"]}>
      <CreatorEcosystemLayout scene="artclass" title="창작자 도구" intro="안내"><LocationProbe /></CreatorEcosystemLayout>
    </MemoryRouter>);
    const trigger = screen.getByRole("button", { name: /창작자 생태계 메뉴/u });
    trigger.focus();
    expect(document.activeElement).toBe(trigger);
    fireEvent.keyDown(trigger, { key: "Enter" });
    const library = screen.getByRole("menuitem", { name: "라이브러리" });
    expect(library.getAttribute("href")).toBe("/ecosystem/library");
    fireEvent.click(library);
    expect(screen.getByTestId("location").textContent).toBe("/ecosystem/library");
    expect(screen.getByRole("button", { name: /창작자 생태계 메뉴/u }).textContent).toContain("라이브러리");
  });
});
