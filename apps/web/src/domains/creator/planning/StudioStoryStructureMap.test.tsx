// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioStoryStructureMap } from "./StudioStoryStructureMap";
import { createStoryStructureMap } from "./story-structure-map-model";

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

describe("구조 지도 화면", () => {
  it("작품·회차·장면 노드를 보여준다", () => {
    render(<StudioStoryStructureMap initialTitle="밤의 서점" />);
    expect(screen.getByRole("button", { name: "작품 밤의 서점" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "회차 1화" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "장면 첫 장면" })).toBeTruthy();
  });

  it("자식을 추가하고 제목을 고치면 onChange로 나간다", () => {
    const onChange = vi.fn();
    render(
      <StudioStoryStructureMap
        value={createStoryStructureMap("밤의 서점")}
        onChange={onChange}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "자식 추가" }));
    expect(onChange).toHaveBeenCalledTimes(1);
    const next = onChange.mock.calls[0]?.[0];
    expect(next.nodes).toHaveLength(4);
    expect(next.nodes[3].kind).toBe("episode");
  });

  it("가지를 접으면 아래 노드가 숨는다", () => {
    render(<StudioStoryStructureMap initialTitle="밤의 서점" />);
    fireEvent.click(screen.getByRole("button", { name: "1화 접기" }));
    expect(screen.queryByRole("button", { name: "장면 첫 장면" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "1화 펼치기" }));
    expect(screen.getByRole("button", { name: "장면 첫 장면" })).toBeTruthy();
  });

  it("개요를 내보내고 컷 목록을 본다", () => {
    render(<StudioStoryStructureMap initialTitle="밤의 서점" />);
    fireEvent.click(screen.getByRole("button", { name: /개요·가져오기/ }));
    const textarea = screen.getByLabelText("개요 또는 JSON") as HTMLTextAreaElement;
    expect(textarea.value).toContain("- [작품] 밤의 서점");
    fireEvent.click(screen.getByRole("button", { name: /컷 목록/ }));
    expect(screen.getByText(/1화 · 컷 1/)).toBeTruthy();
    expect(screen.getByText(/1\. 첫 장면/)).toBeTruthy();
  });

  it("storageKey가 있으면 이 기기에 저장한다", () => {
    render(
      <StudioStoryStructureMap initialTitle="밤의 서점" storageKey="test-map" />,
    );
    fireEvent.click(screen.getByRole("button", { name: "자식 추가" }));
    const saved = window.localStorage.getItem("test-map");
    expect(saved).toContain("새 회차");
  });
});
