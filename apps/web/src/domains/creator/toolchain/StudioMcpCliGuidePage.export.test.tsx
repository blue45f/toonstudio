// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  buildStudioMcpToolsCsv,
  escapeMcpGuideCsvCell,
  filterMcpToolGroups,
  parseMcpClientTabParam,
} from "./studio-mcp-cli-guide-csv";
import { StudioMcpCliGuidePage } from "./StudioMcpCliGuidePage";

const copyTextMock = vi.hoisted(() => vi.fn(async () => true));

vi.mock("@/shared/lib/copy-text", () => ({
  copyText: copyTextMock,
}));

function LocationProbe() {
  const loc = useLocation();
  return <output data-testid="loc-probe">{`${loc.pathname}${loc.search}`}</output>;
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("studio-mcp-cli-guide-csv", () => {
  it("prepends UTF-8 BOM, guards formula cells, and filters MCP tool groups", () => {
    expect(escapeMcpGuideCsvCell("=CMD()")).toBe("'=CMD()");
    expect(parseMcpClientTabParam("cursor")).toBe("cursor");
    expect(parseMcpClientTabParam("unknown")).toBe("claude");

    const groups = [
      {
        domainKo: "보안 RBAC",
        count: 1,
        tools: [{ name: "studio.rbac.assign_role", summaryKo: "=보안 역할 변경" }],
      },
    ];
    expect(filterMcpToolGroups(groups, "rbac")).toHaveLength(1);
    expect(filterMcpToolGroups(groups, "missing")).toHaveLength(0);

    const csv = buildStudioMcpToolsCsv(groups, "cursor");
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("보안 RBAC,studio.rbac.assign_role,'=보안 역할 변경,cursor,JSON-RPC 2.0");
  });
});

describe("StudioMcpCliGuidePage URL sync, search & CSV export", () => {
  it("hydrates ?client=cli&q=rbac, updates URL on tab click, copies link, and exports CSV", async () => {
    const createObjectUrlSpy = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:mcp-csv");
    const revokeObjectUrlSpy = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    render(
      <MemoryRouter initialEntries={["/studio/mcp?client=cli&q=rbac"]}>
        <Routes>
          <Route
            path="/studio/mcp"
            element={
              <>
                <StudioMcpCliGuidePage />
                <LocationProbe />
              </>
            }
          />
        </Routes>
      </MemoryRouter>,
    );

    const snippets = within(screen.getByRole("region", { name: "클라이언트별 설정 스니펫" }));
    expect(snippets.getByRole("tab", { name: "터미널 CLI" }).getAttribute("aria-selected")).toBe("true");

    const reference = within(screen.getByRole("region", { name: "제공 MCP 툴 전체 레퍼런스 (49종)" }));
    expect(reference.getByText("studio.rbac.assign_role")).toBeTruthy();
    expect(reference.queryByText("studio.canvas.draw_stroke")).toBeNull();

    fireEvent.click(snippets.getByRole("tab", { name: "Cursor · Windsurf" }));
    expect(screen.getByTestId("loc-probe").textContent).toBe("/studio/mcp?client=cursor&q=rbac");

    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    fireEvent.click(screen.getByRole("menuitem", { name: "연동 링크 복사" }));
    await waitFor(() => {
      expect(copyTextMock).toHaveBeenCalledWith(
        `${window.location.origin}/studio/mcp?client=cursor&q=rbac`,
      );
    });
    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    expect(screen.getByRole("menuitem", { name: "연동 링크 복사됨" })).toBeTruthy();

    fireEvent.click(screen.getByRole("menuitem", { name: "MCP 툴 레퍼런스 CSV" }));
    expect(createObjectUrlSpy).toHaveBeenCalledOnce();
    expect(clickSpy).toHaveBeenCalledOnce();

    createObjectUrlSpy.mockRestore();
    revokeObjectUrlSpy.mockRestore();
    clickSpy.mockRestore();
  });

  it("offers manual selection on setup copy failure and confirms only an actual copy", async () => {
    copyTextMock.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    render(
      <MemoryRouter initialEntries={["/studio/mcp?client=cli"]}>
        <StudioMcpCliGuidePage />
      </MemoryRouter>,
    );

    const region = screen.getByRole("region", { name: "클라이언트별 설정 스니펫" });
    const snippet = region.querySelector("pre code");
    const snippetText = snippet?.textContent;
    expect(snippetText).toBeTruthy();
    expect(snippet?.closest("pre")?.classList.contains("select-text")).toBe(true);

    fireEvent.click(within(region).getByRole("button", { name: "설정 복사" }));
    expect(await within(region).findByText("복사하지 못했어요. 아래 설정을 선택해 직접 복사해 주세요.")).toBeTruthy();
    expect(within(region).queryByRole("button", { name: "복사됨" })).toBeNull();
    expect(copyTextMock).toHaveBeenNthCalledWith(1, snippetText);

    fireEvent.click(within(region).getByRole("button", { name: "설정 복사" }));
    expect(await within(region).findByRole("button", { name: "복사됨" })).toBeTruthy();
    expect(within(region).queryByText("복사하지 못했어요. 아래 설정을 선택해 직접 복사해 주세요.")).toBeNull();
    expect(copyTextMock).toHaveBeenNthCalledWith(2, snippetText);
  });
});
