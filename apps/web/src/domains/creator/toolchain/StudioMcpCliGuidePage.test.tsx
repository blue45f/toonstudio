// @vitest-environment jsdom

import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";

import { StudioMcpCliGuidePage } from "./StudioMcpCliGuidePage";

describe("StudioMcpCliGuidePage", () => {
  it("MCP·CLI 연동 안내 페이지와 클라이언트 스니펫 탭·전체 49종 레퍼런스를 렌더링한다", () => {
    render(
      <MemoryRouter initialEntries={["/studio/mcp"]}>
        <StudioMcpCliGuidePage />
      </MemoryRouter>,
    );

    expect(screen.getByRole("heading", { level: 1, name: "MCP 연동" })).toBeTruthy();
    // 설정은 "연결하기"가 연다. 같은 곳을 여는 접기를 처음부터 겹쳐 두지 않는다.
    expect(screen.queryByRole("region", { name: "클라이언트별 설정 스니펫" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "연결하기" }));
    const snippets = within(screen.getByRole("region", { name: "클라이언트별 설정 스니펫" }));
    expect(snippets.getByText(/claude_desktop_config\.json/u, { selector: "p" })).toBeTruthy();
    expect(snippets.getByText(/TOONSTUDIO_ZERO_BILL_GUARD/u, { selector: "code" })).toBeTruthy();

    fireEvent.click(snippets.getByRole("tab", { name: "터미널 CLI" }));
    expect(snippets.getByText(/pnpm run studio:cli -- draw-demo/u, { selector: "code" })).toBeTruthy();
    expect(snippets.getByText(/verify-plugin tools\/toonstudio-mcp\/plugin\.json/u, { selector: "code" })).toBeTruthy();

    const reference = within(screen.getByRole("region", { name: "제공 MCP 툴 전체 레퍼런스 (49종)" }));
    expect(reference.getAllByRole("listitem")).toHaveLength(49);
    expect(reference.getByText("studio.creative.plan")).toBeTruthy();
    expect(reference.getByText("studio.story.list_presets")).toBeTruthy();
    expect(reference.getByText("studio.comic.list_styles")).toBeTruthy();
    expect(reference.getByText("studio.canvas.draw_stroke")).toBeTruthy();
    expect(reference.getByText("studio.rbac.assign_role")).toBeTruthy();
  });
});
