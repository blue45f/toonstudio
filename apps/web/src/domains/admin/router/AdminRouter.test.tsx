// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AdminRouter } from "./AdminRouter";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function renderRouter(entry: string, replace = vi.fn()) {
  vi.stubGlobal("location", { replace });
  render(
    <MemoryRouter initialEntries={[entry]}>
      <AdminRouter />
    </MemoryRouter>,
  );
  return replace;
}

describe("AdminRouter 독립 앱 경계 리다이렉트", () => {
  it.each([
    ["/admin?tab=reports&source=shortcut#latest", "/admin/trust/cases?source=shortcut#latest"],
    ["/admin/members", "/admin/users/members"],
    ["/admin/overview?page=2", "/admin/overview?page=2"],
    ["/admin/no-such-route", "/admin/overview"],
  ])("%s 요청을 독립 관리자 콘솔 경로 %s로 연결한다", (entry, target) => {
    const replace = renderRouter(entry);
    expect(replace).toHaveBeenCalledExactlyOnceWith(target);
    const link = screen.getByRole("link", { name: "관리자 콘솔 열기" });
    expect(link.getAttribute("href")).toBe(target);
  });
});
