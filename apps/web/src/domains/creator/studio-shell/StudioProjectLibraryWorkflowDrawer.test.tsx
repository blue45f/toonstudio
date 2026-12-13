// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { StudioProjectLibraryWorkflowDrawer } from "./StudioProjectLibraryWorkflowDrawer";

const surfaceState = vi.hoisted(() => ({ fails: false, renders: 0 }));

vi.mock("./StudioIntuitiveWorkflowBar", () => ({
  StudioIntuitiveWorkflowBar: () => {
    const [query, setQuery] = useState("");
    surfaceState.renders += 1;
    if (surfaceState.fails) throw new Error("Optional workflow unavailable");
    return <label>제작 도구 검색<input value={query} onChange={(event) => setQuery(event.target.value)} /></label>;
  },
}));

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
  surfaceState.fails = false;
  surfaceState.renders = 0;
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  useI18n.setState({ lang: "ko" });
});

describe("선택형 제작 도구 서랍", () => {
  it("처음 펼칠 때 실행하고 다시 접었다 열어도 찾던 검색어를 유지한다", async () => {
    const { container } = render(<StudioProjectLibraryWorkflowDrawer />);
    const drawer = container.querySelector("details");
    expect(drawer?.open).toBe(false);
    expect(surfaceState.renders).toBe(0);
    expect(screen.queryByRole("textbox")).toBeNull();

    fireEvent.click(screen.getByText("제작 순서와 도구 찾기"));
    const input = await screen.findByRole<HTMLInputElement>("textbox", { name: "제작 도구 검색" });
    fireEvent.change(input, { target: { value: "포즈" } });
    fireEvent.click(screen.getByText("제작 순서와 도구 찾기"));
    expect(drawer?.open).toBe(false);
    expect(container.querySelector("input")).toBe(input);
    expect(input.value).toBe("포즈");

    fireEvent.click(screen.getByText("제작 순서와 도구 찾기"));
    expect(drawer?.open).toBe(true);
    expect(screen.getByRole("textbox", { name: "제작 도구 검색" })).toBe(input);
    expect(input.value).toBe("포즈");
  });

  it("도구가 실패해도 원고 목록을 유지하고 사용자가 같은 자리에서 재시도한다", async () => {
    surfaceState.fails = true;
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    render(<><h1>내 작업</h1><StudioProjectLibraryWorkflowDrawer /></>);
    const heading = screen.getByRole("heading", { name: "내 작업" });
    fireEvent.click(screen.getByText("제작 순서와 도구 찾기"));
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "내 작업" })).toBe(heading);

    surfaceState.fails = false;
    fireEvent.click(screen.getByRole("button", { name: "다시 시도" }));
    expect(await screen.findByRole("textbox", { name: "제작 도구 검색" })).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("heading", { name: "내 작업" })).toBe(heading);
  });
});
