// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioToolsCompanionPage } from "../StudioToolsCompanionPage";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("보조 창 연결 정보가 없을 때", () => {
  it.each([
    ["/studio/companion/workspace", true],
    ["/studio/tools-companion?session=bad", false],
    ["/studio/tools-companion?session=primary-a-1234&view=unknown", true],
    ["/studio/tools-companion?session=primary-a-1234&id=a&id=b", false],
  ] as const)("조작부 대신 편집기로 갈 수 있고 잘못된 값을 넘기지 않는다 (%s)", (path, popup) => {
    const createChannel = vi.fn();
    const openWindow = vi.fn();
    vi.stubGlobal("open", popup ? openWindow : undefined);
    render(<MemoryRouter initialEntries={[path]}><StudioToolsCompanionPage channelFactory={createChannel} /></MemoryRouter>);
    const link = screen.getByRole("link", { name: /편집기 열기/u });
    expect(link.getAttribute("href")).toBe("/studio");
    expect(link.getAttribute("target")).toBe(popup ? "_blank" : null);
    if (popup) expect(link.getAttribute("rel")).toContain("noopener");
    expect(screen.getByRole("alert").textContent).toContain("기본 스튜디오");
    expect(screen.queryByRole("tablist")).toBeNull();
    expect(screen.queryByRole("button", { name: "펜" })).toBeNull();
    expect(createChannel).not.toHaveBeenCalled();
    expect(openWindow).not.toHaveBeenCalled();
  });
});
