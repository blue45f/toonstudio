// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioDrawingClarityTaskActions } from "./StudioDrawingClarityTaskActions";
import type { StudioDrawingClarityAction } from "./StudioDrawingClarityMore";

afterEach(cleanup);

function fixture() {
  const actions: StudioDrawingClarityAction[] = [
    { id: "brush", label: "브러시 설정", run: vi.fn() },
    { id: "fill", label: "채우기", run: vi.fn() },
    { id: "layers", label: "레이어", run: vi.fn() },
    { id: "bubble", label: "말풍선", run: vi.fn() },
    { id: "cut", label: "컷 넣기", run: vi.fn() },
    { id: "assets", label: "소재 찾기", run: vi.fn() },
    { id: "export", label: "내보내기", run: vi.fn() },
    { id: "custom-help", label: "추가 도움말", run: vi.fn() },
  ];
  const run = vi.fn();
  return { actions, run };
}

describe("그리기 더보기의 시각 진입과 전체 기능 보존", () => {
  it("원래 브러시·채우기·레이어·말풍선·컷·소재 행동을 분류 이동 없이 부모 실행 경로로 보낸다", () => {
    const { actions, run } = fixture();
    render(<StudioDrawingClarityTaskActions actions={actions} run={run} />);
    const disclosure = screen.getByText("모든 원고 도구").closest("details");
    expect(disclosure?.open).toBe(false);
    for (const action of actions.slice(0, 6)) {
      const button = screen.getByRole("button", { name: action.label });
      expect(button.getAttribute("data-studio-drawing-shortcut")).toBe(action.id);
      expect(button.querySelector(`[data-studio-tool-diagram="${action.id}"]`)?.getAttribute("aria-hidden")).toBe("true");
      fireEvent.click(button);
      expect(run).toHaveBeenLastCalledWith(action);
      // native 닫기·초점 복귀 후 실행하는 부모 권위를 이 카드가 우회하지 않는다.
      expect(action.run).not.toHaveBeenCalled();
    }
    expect(run).toHaveBeenCalledTimes(6);
    expect(disclosure?.open).toBe(false);
  });

  it("기기에서 제공하는 행동과 목적지 이름을 그대로 쓰고 그림 탐색만으로 실행하지 않는다", () => {
    const { actions, run } = fixture();
    const desktop = actions.filter(action => action.id !== "bubble");
    const view = render(<StudioDrawingClarityTaskActions actions={desktop} run={run} />);
    expect(screen.queryByRole("button", { name: "말풍선" })).toBeNull();
    const brush = screen.getByRole("button", { name: "브러시 설정" });
    brush.focus();
    fireEvent.mouseEnter(brush);
    expect(run).not.toHaveBeenCalled();
    const mobileBrush = { id: "brush", label: "내 브러시 관리", run: vi.fn() };
    view.rerender(<StudioDrawingClarityTaskActions actions={[mobileBrush, ...actions.slice(1)]} run={run} />);
    expect(screen.getByRole("button", { name: "말풍선" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "브러시 설정" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "내 브러시 관리" }));
    expect(run).toHaveBeenCalledExactlyOnceWith(mobileBrush);
    expect(mobileBrush.run).not.toHaveBeenCalled();
  });

  it("분류와 뒤로 이동에서 초점을 보존하고 추가된 원래 명령까지 찾을 수 있다", async () => {
    const { actions, run } = fixture();
    render(<StudioDrawingClarityTaskActions actions={actions} run={run} />);
    fireEvent.click(screen.getByText("모든 원고 도구"));
    const workspace = screen.getByRole("button", { name: "화면과 도움말" });
    fireEvent.click(workspace);
    const heading = screen.getByRole("heading", { name: "화면과 도움말" });
    expect(document.activeElement).toBe(heading);
    expect(screen.queryByRole("button", { name: "레이어" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "추가 도움말" }));
    expect(run).toHaveBeenCalledExactlyOnceWith(actions[7]);
    fireEvent.click(screen.getByRole("button", { name: "원고 도구 분류로 돌아가기" }));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "화면과 도움말" })));
    expect(screen.getByText("모든 원고 도구").closest("details")?.open).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "내보내기와 협업" }));
    fireEvent.click(screen.getByRole("button", { name: "내보내기" }));
    expect(run).toHaveBeenLastCalledWith(actions[6]);
  });

  it.each(["컷 수 조절", "컷수", "컷 줄이기", "컷 늘리기", "컷 수 줄이기", "컷수 늘리기", "컷 개수", "Adjust panel count", "Fewer panels", "More panels"])(
    "‘%s’로 검색하면 지금 쓸 수 있는 컷 도구를 한 번만 보여 준다", query => {
      const { actions, run } = fixture();
      const view = render(<StudioDrawingClarityTaskActions actions={actions} run={run} />);
      fireEvent.change(screen.getByRole("searchbox"), { target: { value: query } });
      expect(run).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole("button", { name: "컷 넣기" }));
      expect(run).toHaveBeenCalledExactlyOnceWith(actions.find(action => action.id === "cut"));
      view.rerender(<StudioDrawingClarityTaskActions actions={actions.filter(action => action.id !== "cut")} run={run} />);
      expect(screen.queryByRole("button", { name: "컷 넣기" })).toBeNull();
    },
  );

  it("접힌 나머지 도구도 검색하며 비활성 필터 사유와 실제 실행 경계를 유지한다", () => {
    const { actions, run } = fixture();
    const onSelect = vi.fn(), onDisabledSelect = vi.fn();
    render(<StudioDrawingClarityTaskActions actions={actions} run={run} filterItems={[
      { id: "blur", label: "가우시안 블러", onSelect },
      { id: "ink", label: "잉크 블러", onSelect: onDisabledSelect, disabled: true, unavailableReason: "레이어를 선택하세요" },
    ]} />);
    const search = screen.getByRole("searchbox", { name: "원고 명령 검색" });
    fireEvent.change(search, { target: { value: " 도움말 " } });
    fireEvent.click(screen.getByRole("button", { name: "추가 도움말" }));
    expect(run).toHaveBeenLastCalledWith(actions[7]);
    fireEvent.change(search, { target: { value: "블러" } });
    const disabled = screen.getByRole("button", { name: "잉크 블러 — 레이어를 선택하세요" });
    expect(disabled.hasAttribute("disabled")).toBe(true);
    fireEvent.click(disabled);
    expect(run).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "가우시안 블러" }));
    expect(run).toHaveBeenLastCalledWith({ id: "blur", label: "가우시안 블러", run: onSelect });
    expect(onDisabledSelect).not.toHaveBeenCalled();
    fireEvent.change(search, { target: { value: "없는 작업" } });
    expect(screen.getByRole("status").textContent).toBe("일치하는 도구나 필터가 없어요.");
    fireEvent.change(search, { target: { value: "" } });
    expect(screen.getByRole("button", { name: "레이어" })).toBeTruthy();
    expect(screen.getByText("모든 원고 도구").closest("details")?.open).toBe(false);
  });

  it("화면과 도움말의 줄마다 서로 다른 그림을 쓴다", () => {
    const ids = ["windows", "help", "device", "view", "engine", "status", "session"];
    render(<StudioDrawingClarityTaskActions actions={ids.map(id => ({ id, label: `도구 ${id}`, run: vi.fn() }))} run={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "화면과 도움말" }));
    const pictures = ids.map(id => screen.getByRole("button", { name: `도구 ${id}` }).querySelector("svg")?.innerHTML);
    expect(pictures.every(Boolean)).toBe(true);
    expect(new Set(pictures).size).toBe(ids.length);
  });
});
