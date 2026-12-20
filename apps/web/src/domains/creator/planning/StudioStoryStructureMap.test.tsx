// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioStoryStructureMap } from "./StudioStoryStructureMap";
import { addStoryMapNode, createStoryStructureMap } from "./story-structure-map-model";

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

  it("가지를 지우기 전에 영향 범위를 보여주고, 다음 편집 전에는 그 가지를 복원한다", () => {
    render(<StudioStoryStructureMap initialTitle="밤의 서점" storageKey="branch-proof" />);
    fireEvent.click(screen.getByRole("button", { name: "회차 1화" }));
    const deleteTrigger = screen.getByRole("button", { name: /^삭제$/u });
    deleteTrigger.focus();
    fireEvent.click(deleteTrigger);
    expect(screen.getByText(/노드 2개와 연결 0개/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "장면 첫 장면" })).toBeTruthy();
    expect(window.localStorage.getItem("branch-proof")).toBeNull();
    const cancel = screen.getByRole("button", { name: /^취소$/u });
    expect(document.activeElement).toBe(cancel);
    fireEvent.keyDown(cancel, { key: "Escape" });
    expect(document.activeElement).toBe(deleteTrigger);
    expect(screen.queryByRole("group", { name: "변경 미리보기" })).toBeNull();
    fireEvent.click(deleteTrigger);
    fireEvent.click(screen.getByRole("button", { name: "가지 삭제" }));
    expect(screen.queryByRole("button", { name: "장면 첫 장면" })).toBeNull();
    expect(window.localStorage.getItem("branch-proof")).not.toContain("첫 장면");
    const undo = screen.getByRole("button", { name: "직전 변경 되돌리기" });
    expect(document.activeElement).toBe(undo);
    fireEvent.click(undo);
    expect(screen.getByRole("button", { name: "장면 첫 장면" })).toBeTruthy();
    expect(window.localStorage.getItem("branch-proof")).toContain("첫 장면");
  });

  it("가져올 구조를 미리 보고, 미리보기 중 팀 저장본이 바뀌면 기존 확인으로 덮어쓰지 않는다", () => {
    const onChange = vi.fn();
    const view = render(<StudioStoryStructureMap value={createStoryStructureMap("기존")} onChange={onChange} />);
    fireEvent.click(screen.getByRole("button", { name: "개요·가져오기" }));
    fireEvent.change(screen.getByLabelText("개요 또는 JSON"), { target: { value: "- [작품] 새 이야기" } });
    fireEvent.click(screen.getByRole("button", { name: "가져오기 미리보기" }));
    expect(screen.getByText(/현재 노드 3개/)).toBeTruthy();
    expect(onChange).not.toHaveBeenCalled();
    view.rerender(<StudioStoryStructureMap value={createStoryStructureMap("팀 변경")} onChange={onChange} />);
    fireEvent.click(screen.getByRole("button", { name: "구조 지도 바꾸기" }));
    expect(screen.getByText(/저장본이 바뀌었어요/)).toBeTruthy();
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "작품 팀 변경" })).toBeTruthy();
  });

  it("적용한 뒤 팀의 지도가 바뀌면 이전 작업을 되돌리는 버튼은 숨긴다", () => {
    const onChange = vi.fn();
    const view = render(<StudioStoryStructureMap value={createStoryStructureMap("기존")} onChange={onChange} />);
    fireEvent.click(screen.getByRole("button", { name: "회차 1화" }));
    fireEvent.click(screen.getByRole("button", { name: /^삭제$/u }));
    fireEvent.click(screen.getByRole("button", { name: "가지 삭제" }));
    const applied = onChange.mock.calls[0]?.[0];
    view.rerender(<StudioStoryStructureMap value={applied} onChange={onChange} />);
    expect(screen.getByRole("button", { name: "직전 변경 되돌리기" })).toBeTruthy();
    view.rerender(<StudioStoryStructureMap value={createStoryStructureMap("팀 변경")} onChange={onChange} />);
    expect(screen.queryByRole("button", { name: "직전 변경 되돌리기" })).toBeNull();
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it("가지의 자손을 이동 후보에서 빼고 새 부모로 옮긴 뒤 기존 구조를 복원한다", () => {
    const initial = createStoryStructureMap("작품");
    const [work, episode, scene] = initial.nodes;
    const fixture = addStoryMapNode(initial, { id: "season-two", parentId: work!.id, kind: "episode", title: "2화" });
    const onChange = vi.fn();
    const view = render(<StudioStoryStructureMap value={fixture} onChange={onChange} />);
    fireEvent.click(screen.getByRole("button", { name: "회차 1화" }));
    const positions = screen.getByLabelText("가지를 옮길 위치") as HTMLSelectElement;
    expect([...positions.options].map(option => option.value)).not.toContain(`node:${scene!.id}`);
    fireEvent.change(positions, { target: { value: "node:season-two" } });
    fireEvent.click(screen.getByRole("button", { name: "가지 옮기기" }));
    const moved = onChange.mock.calls[0]?.[0];
    expect(moved.nodes.find(({ id }: { id: string }) => id === episode!.id)?.parentId).toBe("season-two");
    expect(moved.nodes.find(({ id }: { id: string }) => id === scene!.id)?.parentId).toBe(episode!.id);
    expect(moved.relations).toEqual(fixture.relations);
    view.rerender(<StudioStoryStructureMap value={moved} onChange={onChange} />);
    fireEvent.click(screen.getByRole("button", { name: "직전 변경 되돌리기" }));
    expect(onChange).toHaveBeenLastCalledWith(fixture);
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
