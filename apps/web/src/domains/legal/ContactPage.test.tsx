// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ContactPage } from "./ContactPage";

vi.mock("@/shared/seo/use-document-title", () => ({ useDocumentTitle: vi.fn() }));
vi.mock("@/shared/components/site-experience/WorkflowIllustration", () => ({
  WorkflowIllustration: () => <span data-testid="workflow-illustration" />,
}));

afterEach(cleanup);

describe("ContactPage", () => {
  it("문의 경로를 그림 타일 링크로 먼저 보이고, 안내 주제는 펼침 안에 둔다", () => {
    render(
      <MemoryRouter>
        <ContactPage />
      </MemoryRouter>,
    );

    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("문의");
    expect(screen.getByRole("link", { name: /이용 문의/ }).getAttribute("href")).toBe("/support");
    expect(screen.getByRole("link", { name: /버그 제보/ }).getAttribute("href")).toBe("/feedback?type=bug");
    expect(screen.getByRole("link", { name: /사업 제휴/ }).getAttribute("href")).toBe("/business");
    expect(screen.getByRole("link", { name: /응원하기/ }).getAttribute("href")).toBe("/support-us");
    // 안내용 주제는 링크가 아니다(클릭할 수 있는 것처럼 보이지 않게).
    expect(screen.queryByRole("link", { name: /창작 도구·교육/ })).toBeNull();
    expect(screen.getByText("창작 도구·교육").closest("details")).toBeTruthy();
    expect(screen.getByRole("link", { name: "문의 쓰기" }).getAttribute("href")).toBe("/support");
  });

  it("검색에 걸린 주제가 닫힌 접기 안에 숨지 않는다", () => {
    render(
      <MemoryRouter initialEntries={["/contact?q=교육"]}>
        <ContactPage />
      </MemoryRouter>,
    );

    expect(screen.getByText("창작 도구·교육").closest("details")?.open).toBe(true);
    fireEvent.change(screen.getByTestId("contact-path-search"), { target: { value: "" } });
    expect(screen.getByText("창작 도구·교육").closest("details")?.open).toBe(false);
  });

  it("보낸 뒤의 진행 방식(보드 답변·이메일 회신·상태 페이지)을 펼침 안에서 안내한다", () => {
    render(
      <MemoryRouter>
        <ContactPage />
      </MemoryRouter>,
    );

    expect(screen.getByText("보낸 뒤").closest("details")).toBeTruthy();
    expect(screen.getByText(/답변과 처리 상태를 확인해요/)).toBeTruthy();
    expect(screen.getByText(/입력한 이메일로 회신드려요/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "상태 페이지" }).getAttribute("href")).toBe("/status");
  });
});
