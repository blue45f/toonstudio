// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { LoadingState } from "./LoadingState";

afterEach(cleanup);

describe("LoadingState 행 스켈레톤", () => {
  it("목록 형태 골격과 상태 라벨을 함께 전하고 가짜 진행률은 없다", () => {
    const view = render(<LoadingState variant="rows" rowCount={3} label="서버 버전을 불러오는 중" />);
    const status = screen.getByRole("status", { name: "서버 버전을 불러오는 중" });
    expect(status.getAttribute("aria-busy")).toBe("true");
    expect(status.getAttribute("data-variant")).toBe("rows");
    expect(view.container.querySelectorAll("[data-skeleton-row]")).toHaveLength(3);
    expect(view.container.querySelector("[role='progressbar']")).toBeNull();
    expect(view.container.innerHTML).not.toContain("animate-spin");
  });
});
