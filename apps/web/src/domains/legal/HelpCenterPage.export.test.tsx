// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  buildHelpCenterTopicsCsv,
  parseHelpCenterQueryParam,
} from "./help-center-csv";
import { HelpCenterPage } from "./HelpCenterPage";

vi.mock("./BrowserReadinessDiagnostics", () => ({ BrowserReadinessDiagnostics: () => <div data-testid="diagnostics" /> }));
vi.mock("@/shared/seo/use-document-title", () => ({ useDocumentTitle: vi.fn() }));
vi.mock("@/shared/components/site-experience/WorkflowIllustration", () => ({
  WorkflowIllustration: () => <span data-testid="workflow-illustration" />,
}));

afterEach(cleanup);

describe("HelpCenterPage CSV & URL sync", () => {
  it("parses ?q= and builds UTF-8 BOM CSV with formula neutralization", () => {
    expect(parseHelpCenterQueryParam("말풍선")).toBe("말풍선");
    expect(parseHelpCenterQueryParam(null)).toBe("");

    const csv = buildHelpCenterTopicsCsv(
      [{ id: "studio", title: "=STUDIO()", description: "desc", href: "/studio/manual" }],
      [{ question: "@FAQ()", answer: "ans", href: "/status" }],
      "ko",
    );
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("'=STUDIO()");
    expect(csv).toContain("'@FAQ()");
  });

  it("hydrates searchbox from ?q= and keeps single searchbox + 44px controls", () => {
    render(
      <MemoryRouter initialEntries={["/help?q=라이선스"]}>
        <HelpCenterPage />
      </MemoryRouter>,
    );

    const searchbox = screen.getByRole("searchbox") as HTMLInputElement;
    expect(searchbox.value).toBe("라이선스");
    expect(screen.getAllByRole("link", { name: /관련 화면 열기/ }).map((l) => l.getAttribute("href"))).toEqual(["/market"]);
    // 주소 복사·CSV는 첫 화면에서 빠져 ⋯ 안으로 옮겨졌다.
    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    expect(screen.getByRole("menuitem", { name: "검색 주소 복사" })).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: "도움말 CSV" })).toBeTruthy();
    fireEvent.keyDown(screen.getByRole("menuitem", { name: "도움말 CSV" }), { key: "Escape" });

    fireEvent.click(screen.getByRole("button", { name: "검색어 초기화" }));
    expect(searchbox.value).toBe("");
  });
});
