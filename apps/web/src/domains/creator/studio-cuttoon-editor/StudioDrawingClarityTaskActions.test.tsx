// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Minimize2, Share2 } from "lucide-react";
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
  it.each([
    ["네모 선택", "marquee-rect"], ["사각형을 선택하고 싶어", "marquee-rect"],
    ["ㅅㄱㅅㅌ", "marquee-rect"], ["select circle", "marquee-ellipse"],
    ["동그라미", "marquee-ellipse"], ["자유 선택", "lasso"], ["다각형", "poly-lasso"],
    ["마술봉", "magic-wand"], ["비슷한 색", "color-range"],
  ])("‘%s’에서 Enter로 실제 선택 도구 하나만 실행한다", (query, id) => {
    const { actions, run } = fixture();
    const onSelect = vi.fn();
    const selectionItems = ["marquee-rect", "marquee-ellipse", "lasso", "poly-lasso", "magic-wand", "color-range"].map(tool =>
      ({ id: tool, commandId: `tool.${tool}`, label: tool, checked: false, onSelect }));
    render(<StudioDrawingClarityTaskActions actions={actions} run={run}
      selectionItems={[...selectionItems, ...selectionItems, { id: "other", label: query, onSelect }]} />);
    const search = screen.getByRole("searchbox");
    expect(document.querySelectorAll("[data-studio-pixel-tool]")).toHaveLength(0);
    fireEvent.change(search, { target: { value: query } });
    expect(document.querySelectorAll("[data-studio-pixel-tool]")).toHaveLength(1);
    fireEvent.keyDown(search, { key: "Enter", isComposing: true });
    expect(run).not.toHaveBeenCalled();
    fireEvent.keyDown(search, { key: "Enter" });
    expect(run).toHaveBeenCalledExactlyOnceWith({ id, label: id, run: onSelect });
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("영역 선택은 그리기 도구 안에서 현재 모드와 사용할 수 없는 이유를 보여 준다", () => {
    const { run } = fixture();
    const onSelect = vi.fn();
    const unavailableReason = "먼저 선을 그려 주세요.";
    render(<StudioDrawingClarityTaskActions actions={[]} run={run} selectionItems={[
      { id: "lasso", label: "올가미", commandId: "tool.lasso", checked: true, onSelect },
      { id: "magic-wand", label: "마술봉", commandId: "tool.magic-wand", onSelect, disabled: true, unavailableReason },
      { id: "poly-lasso", label: "다각형 올가미", commandId: "tool.poly-lasso", onSelect, disabled: true, unavailableReason },
    ]} />);
    fireEvent.click(screen.getByRole("button", { name: "그리기 도구" }));
    const blocked = screen.getByRole("button", { name: "마술봉" });
    expect(blocked).toHaveProperty("disabled", true);
    expect(screen.getAllByText(unavailableReason)).toHaveLength(1);
    expect(blocked.getAttribute("aria-describedby")).toBe(screen.getByText(unavailableReason).id);
    fireEvent.click(blocked);
    expect(run).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "올가미", pressed: true }));
    expect(run).toHaveBeenCalledExactlyOnceWith({ id: "lasso", label: "올가미", run: onSelect });
    fireEvent.click(screen.getByRole("button", { name: "원고 도구 분류로 돌아가기" }));
    const search = screen.getByRole("searchbox");
    fireEvent.change(search, { target: { value: "영역을 고르고 싶어" } });
    expect(document.querySelectorAll("[data-studio-pixel-tool]")).toHaveLength(3);
    fireEvent.change(search, { target: { value: "마술봉" } });
    fireEvent.keyDown(search, { key: "Enter" });
    expect(run).toHaveBeenCalledTimes(1);
  });

  it.each([["말풍선 넣고 싶어", "bubble"], ["컷을 나누고 싶어요", "cut"], ["ㅁㅍㅅ", "bubble"]])(
    "‘%s’ 검색 후 Enter를 눌러야 도구가 열린다", (query, id) => {
      const { actions, run } = fixture();
      render(<StudioDrawingClarityTaskActions actions={actions} run={run} />);
      const search = screen.getByRole("searchbox");
      fireEvent.change(search, { target: { value: query } });
      fireEvent.keyDown(search, { key: "Enter", isComposing: true });
      expect(run).not.toHaveBeenCalled();
      fireEvent.keyDown(search, { key: "Enter" });
      expect(run).toHaveBeenCalledExactlyOnceWith(actions.find(action => action.id === id));
    },
  );

  it("원고 도구 뒤에 보조 작업을 두고 검색할 때는 일치하는 동작만 같은 경로로 실행한다", () => {
    const { actions, run } = fixture();
    const share = { id: "share", label: "공유", run: vi.fn() };
    const shape = { id: "shape", label: "도형 그리기", run: vi.fn() };
    const view = render(<StudioDrawingClarityTaskActions actions={[...actions, shape]} run={run}
      quick={[{ ...share, icon: Share2 }]} quickNode={<button type="button">엄지 메뉴</button>} />);
    const search = screen.getByRole("searchbox");
    const tools = screen.getByRole("group", { name: "바로 여는 그리기 도구" });
    expect([...tools.querySelectorAll("button")].map(button => button.dataset.studioDrawingShortcut))
      .toEqual(["brush", "fill", "shape", "cut", "bubble", "assets"]);
    const all = screen.getByText("모든 원고 도구");
    expect(all.compareDocumentPosition(screen.getByRole("button", { name: "공유" })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    search.focus();
    fireEvent.change(search, { target: { value: "도형" } });
    expect(screen.getAllByRole("button")).toEqual([screen.getByRole("button", { name: "도형 그리기" })]);
    expect(screen.queryByRole("group", { name: "자주 쓰는 작업" })).toBeNull();
    fireEvent.change(search, { target: { value: "공유" } });
    expect(view.container.querySelectorAll('[data-studio-more-quick="share"]')).toHaveLength(1);
    expect(screen.queryByRole("button", { name: "엄지 메뉴" })).toBeNull();
    expect(screen.queryByRole("status")).toBeNull();
    fireEvent.keyDown(search, { key: "Enter", isComposing: true });
    expect(run).not.toHaveBeenCalled();
    fireEvent.keyDown(search, { key: "Enter" });
    expect(run).toHaveBeenCalledExactlyOnceWith(share);
    expect(share.run).not.toHaveBeenCalled();
    fireEvent.keyDown(search, { key: "Escape" });
    expect(document.activeElement).toBe(search);
    expect(screen.getByRole("button", { name: "엄지 메뉴" })).toBeTruthy();
  });

  it("도구와 필터가 먼저 검색되고 보조 작업까지 방향키로 다녀올 수 있다", () => {
    const run = vi.fn();
    render(<StudioDrawingClarityTaskActions run={run}
      actions={[{ id: "view", label: "화면과 작업 환경", run: vi.fn() }]}
      filterItems={[{ id: "blur", label: "화면 흐리기", onSelect: vi.fn() }]}
      quick={[{ id: "app-mode", label: "전체 화면 끄기", pressed: true, icon: Minimize2, run: vi.fn() }]} />);
    const search = screen.getByRole("searchbox");
    search.focus();
    fireEvent.change(search, { target: { value: "화면" } });
    fireEvent.keyDown(search, { key: "Enter" });
    for (const name of ["화면과 작업 환경", "화면 흐리기", "전체 화면 끄기"]) {
      const current = screen.getByRole("button", { name });
      expect(document.activeElement).toBe(current);
      fireEvent.keyDown(current, { key: "ArrowDown" });
    }
    expect(document.activeElement).toBe(search);
    expect(run).not.toHaveBeenCalled();
  });

  it("원래 브러시·채우기·레이어·말풍선·컷·소재 행동을 분류 이동 없이 부모 실행 경로로 보낸다", () => {
    const { actions, run } = fixture();
    render(<StudioDrawingClarityTaskActions actions={actions} run={run} />);
    const disclosure = screen.getByText("모든 원고 도구").closest("details");
    expect(disclosure?.open).toBe(false);
    for (const action of actions.slice(0, 6)) {
      const button = screen.getByRole("button", { name: action.label });
      expect(button.getAttribute("data-studio-drawing-shortcut")).toBe(action.id);
      const art = action.id === "cut" ? "frame" : action.id === "assets" ? "references" : action.id;
      expect(button.querySelector(`[data-studio-tool-art="${art}"]`)).toBeTruthy();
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
    const help = { id: "help", label: "사용 방법", run: vi.fn() };
    render(<StudioDrawingClarityTaskActions actions={[...actions, help]} run={run} />);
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
    expect(screen.queryByRole("button", { name: "내보내기와 협업" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "내보내기" }));
    expect(run).toHaveBeenLastCalledWith(actions[6]);
  });

  it("바로 여는 도구를 분류에서 반복하지 않고 남은 도구 한 개는 바로 실행한다", () => {
    const { actions, run } = fixture();
    const pages = { id: "pages", label: "페이지 보기", run: vi.fn() };
    const view = render(<StudioDrawingClarityTaskActions actions={[...actions, pages]} run={run} />);
    fireEvent.click(screen.getByText("모든 원고 도구"));
    expect(screen.queryByRole("button", { name: "원고 관리" })).toBeNull();
    expect(screen.queryByRole("button", { name: "그리기 도구" })).toBeNull();
    for (const action of actions) expect(screen.getAllByRole("button", { name: action.label })).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "페이지 보기" }));
    expect(run).toHaveBeenCalledExactlyOnceWith(pages);
    expect(pages.run).not.toHaveBeenCalled();
    view.rerender(<StudioDrawingClarityTaskActions actions={actions.slice(0, 7)} run={run} />);
    expect(screen.queryByText("모든 원고 도구")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "내보내기" }));
    expect(run).toHaveBeenLastCalledWith(actions[6]);
    view.rerender(<StudioDrawingClarityTaskActions actions={actions.slice(0, 6)} run={run} />);
    expect(screen.queryByRole("navigation")).toBeNull();
  });

  it("한글 조합을 마치기 전에는 Enter·방향키·Escape를 검색 명령으로 처리하지 않는다", () => {
    const { actions, run } = fixture();
    render(<StudioDrawingClarityTaskActions actions={actions} run={run} />);
    const search = screen.getByRole("searchbox");
    search.focus();
    fireEvent.compositionStart(search);
    fireEvent.change(search, { target: { value: "소재" } });
    for (const key of ["Enter", "ArrowDown", "Escape"]) fireEvent.keyDown(search, { key });
    fireEvent.compositionEnd(search);
    fireEvent.keyDown(search, { key: "Enter", isComposing: true });
    fireEvent.keyDown(search, { key: "Enter", keyCode: 229 });
    expect(screen.getByDisplayValue("소재")).toBe(search);
    expect(document.activeElement).toBe(search);
    expect(run).not.toHaveBeenCalled();
    fireEvent.keyDown(search, { key: "Enter" });
    expect(run).toHaveBeenCalledExactlyOnceWith(actions[5]);
  });

  it("검색 결과가 여럿이면 화살표로 사용 가능한 항목만 옮기고 Escape로 검색창에 복귀한다", () => {
    const { actions, run } = fixture();
    const onSelect = vi.fn();
    render(<StudioDrawingClarityTaskActions actions={actions} run={run} filterItems={[
      { id: "light", label: "약한 블러", onSelect },
      { id: "disabled", label: "잉크 블러", onSelect, disabled: true },
      { id: "strong", label: "진한 블러", onSelect },
    ]} />);
    const search = screen.getByRole("searchbox");
    const press = (key: string) => fireEvent.keyDown(document.activeElement ?? search, { key });
    search.focus();
    fireEvent.change(search, { target: { value: "블러" } });
    press("Enter");
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "약한 블러" }));
    press("ArrowDown");
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "진한 블러" }));
    press("ArrowUp");
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "약한 블러" }));
    press("Escape");
    expect(document.activeElement).toBe(search);
    expect(screen.queryByRole("button", { name: "약한 블러" })).toBeNull();
    expect(screen.getByRole("button", { name: "브러시 설정" })).toBeTruthy();
    expect(run).not.toHaveBeenCalled();
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("그리기 바로가기만 남아도 필터 선택과 사용 제한을 보존한다", () => {
    const { actions, run } = fixture();
    const onSelect = vi.fn();
    render(<StudioDrawingClarityTaskActions actions={actions.slice(0, 6)} run={run} filterItems={[
      { id: "blur", label: "가우시안 블러", onSelect },
      { id: "ink", label: "잉크 블러", onSelect, disabled: true, unavailableReason: "레이어를 선택하세요" },
    ]} />);
    const select = screen.getByRole("combobox", { name: "필터 선택" });
    expect(screen.getByRole("option", { name: "잉크 블러 — 레이어를 선택하세요" }).hasAttribute("disabled")).toBe(true);
    fireEvent.change(select, { target: { value: "ink" } });
    expect(run).not.toHaveBeenCalled();
    fireEvent.change(select, { target: { value: "blur" } });
    expect(run).toHaveBeenCalledExactlyOnceWith({ id: "blur", label: "가우시안 블러", run: onSelect });
    expect(onSelect).not.toHaveBeenCalled();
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
