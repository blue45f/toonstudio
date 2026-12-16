// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { FolderOpen } from "lucide-react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";
import { ActionableEmptyState } from "./ActionableEmptyState";

afterEach(cleanup);

describe("빈 상태에서 다음 행동 찾기", () => {
  const props = {
    icon: FolderOpen,
    title: "아직 작품이 없어요",
    description: "새 작품을 만들거나 파일을 가져오세요.",
    primary: { href: "/create", label: "새 작품" },
    secondary: { href: "/studio/import", label: "파일 가져오기" },
  };

  it("목적 그림을 중복 낭독하지 않고 이미지가 실패해도 시작·가져오기 경로를 유지한다", () => {
    const view = render(<MemoryRouter><ActionableEmptyState {...props} art="library" /></MemoryRouter>);
    expect(screen.getByRole("heading", { name: props.title })).toBeTruthy();
    expect(screen.queryByRole("img")).toBeNull();
    const image = view.container.querySelector("img");
    if (!image) throw new Error("빈 상태 목적 그림이 없습니다.");
    const viewport = image.closest(".workflow-illustration__viewport");
    expect(viewport?.hasAttribute("hidden")).toBe(false);
    expect(image.getAttribute("alt")).toBe("");
    fireEvent.error(image);
    // 실패한 원고 그림은 분리하고 원래 자리만 감춘다. 대체 표시는 장식으로 유지한다.
    expect(image.isConnected).toBe(false);
    expect(viewport?.isConnected).toBe(true);
    expect(viewport?.hasAttribute("hidden")).toBe(true);
    expect(view.container.querySelector("img")).toBeNull();
    const fallback = view.container.querySelector(".workflow-illustration__unavailable");
    expect(fallback?.getAttribute("aria-hidden")).toBe("true");
    expect(screen.queryByRole("img")).toBeNull();
    expect(screen.getByRole("heading", { name: props.title })).toBeTruthy();
    expect(screen.getByRole("link", { name: "새 작품" }).getAttribute("href")).toBe("/create");
    expect(screen.getByRole("link", { name: "파일 가져오기" }).getAttribute("href")).toBe("/studio/import");
  });

  it("기술 오류 화면은 그림 없이 원래 아이콘과 오류 내용을 그대로 선택할 수 있다", () => {
    const view = render(<MemoryRouter><ActionableEmptyState {...props} art="none"><p role="alert">저장소를 열지 못했어요.</p></ActionableEmptyState></MemoryRouter>);
    expect(view.container.querySelector("img")).toBeNull();
    expect(screen.getByRole("alert").textContent).toContain("저장소");
    expect(screen.getAllByRole("link")).toHaveLength(2);
  });
  it("좁은 패널에서는 compact 밀도로 줄이고 주 행동은 그대로 둔다", () => {
    const view = render(<MemoryRouter><ActionableEmptyState {...props} density="compact" /></MemoryRouter>);
    const section = view.container.querySelector('[data-slot="empty-state"]');
    expect(section?.getAttribute("data-density")).toBe("compact");
    expect(section?.className).toContain("p-4");
    expect(screen.getByRole("link", { name: "새 작품" }).className).toContain("min-h-11");
  });
});
