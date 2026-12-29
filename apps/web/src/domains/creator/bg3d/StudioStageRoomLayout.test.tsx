// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { activateStudioModalSheet } from "../workspace/useStudioModalSheet";
import { StudioBg3dProStagingDrawer } from "./StudioBg3dProStagingDrawer";
import { createStudioBg3dSceneKeyboardHandler } from "./studio-bg3d-scene-keyboard";
import { StudioStageRoomDisclosure } from "./StudioStageRoomDisclosure";
import StudioStageRoomLayout from "./StudioStageRoomLayout";
import { placeStageRoomLayout } from "./studio-stage-room-placement";

vi.mock("./studio-stage-room-placement", () => ({ placeStageRoomLayout: vi.fn() }));

beforeEach(() => useI18n.getState().setLang("ko"));
afterEach(cleanup);

function editor() {
  const place = vi.mocked(placeStageRoomLayout).mockReset();
  const roomPlacement = { host: {}, refresh: vi.fn() };
  const close = vi.fn(), message = vi.fn();
  const view = render(<StudioStageRoomLayout roomPlacement={roomPlacement} onClose={close} onStatusMessage={message} />);
  const apply = screen.getByTestId<HTMLButtonElement>("stage-layout-apply");
  expect(apply.disabled).toBe(true);
  fireEvent.click(screen.getByTestId("stage-room-preset-classroom"));
  expect(apply.disabled).toBe(false);
  return { ...view, roomPlacement, place, close, message, apply, list: within(screen.getByTestId("stage-layout-objects")) };
}

describe("연출 도구의 소품 목록", () => {
  it.each(["정밀", "간편"])("%s 편집에서 접었다 열어도 같은 목록을 유지하고 정밀 편집을 펼칠 때만 전체 행을 쓴다", async mode => {
    const wide = mode === "정밀";
    const close = vi.fn();
    render(<StudioStageRoomDisclosure onStatusMessage={vi.fn()} onClose={wide ? close : undefined} />);
    const panel = screen.getByTestId("stage-room-layout");
    const summary = panel.querySelector("summary");
    if (!summary) throw new Error("배치 도구 제목이 없습니다.");
    expect(panel.classList.contains("xl:col-span-full")).toBe(false);
    fireEvent.click(summary);
    fireEvent.click(await screen.findByTestId("stage-room-preset-classroom"));
    expect(panel.classList.contains("xl:col-span-full")).toBe(wide);
    const plan = screen.getByTestId("stage-layout-plan");
    expect(Boolean(plan.closest('[class~="@container/roomplan"]'))).toBe(wide);
    const toggle = screen.getByLabelText("칠판 위치 조절");
    fireEvent.click(toggle);
    fireEvent.keyDown(toggle, { key: "Escape" });
    expect(panel.classList.contains("xl:col-span-full")).toBe(false);
    expect(plan.closest("[hidden]")).toBeTruthy();
    expect(document.activeElement).toBe(summary);
    fireEvent.click(summary);
    await waitFor(() => expect(plan.closest("[hidden]")).toBeNull());
    expect(panel.classList.contains("xl:col-span-full")).toBe(wide);
    expect(screen.getByLabelText("칠판 위치 조절").getAttribute("aria-expanded")).toBe("true");
    expect(close).not.toHaveBeenCalled();
  });

  it("위치를 편집한 뒤 복제한 소품도 함께 추가하며 성공 전에는 목록을 유지한다", async () => {
    const { apply, list, message, place, close, roomPlacement } = editor();
    fireEvent.click(list.getByRole("button", { name: "칠판 위치 조절" }));
    fireEvent.change(list.getByRole("slider", { name: "칠판 X 좌우" }), { target: { value: "0.66" } });
    const right = list.getByRole("button", { name: "칠판 오른쪽으로 15도" });
    fireEvent.click(list.getByRole("button", { name: "칠판 왼쪽으로 15도" }));
    expect(list.getByText("방향 -15°")).toBeTruthy();
    fireEvent.click(list.getByRole("button", { name: "칠판 정면" }));
    expect(list.getByText("방향 0°")).toBeTruthy();
    fireEvent.click(right);
    fireEvent.click(list.getByRole("button", { name: "칠판 복제" }));
    expect(list.getAllByRole("listitem")).toHaveLength(6);
    expect(place).not.toHaveBeenCalled();
    expect(message).not.toHaveBeenCalled();
    place.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    fireEvent.click(apply);
    await screen.findByRole("alert");
    expect(close).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(apply);
    expect(list.getAllByRole("listitem")).toHaveLength(6);
    fireEvent.click(apply);
    await waitFor(() => expect(close).toHaveBeenCalledOnce());
    const [[host, first], [, retry]] = place.mock.calls;
    expect(host).toBe(roomPlacement.host);
    expect(roomPlacement.refresh).toHaveBeenCalledOnce();
    expect(first).toEqual(retry);
    const boards = retry.filter(item => item.modelUrl.endsWith("/blackboard.glb"));
    expect(boards).toHaveLength(2);
    expect(boards[0].position).toEqual([0.66, 0, -4]);
    expect(boards[1].position[1]).toBe(0);
    const x = boards[1].position[0] - boards[0].position[0], z = boards[1].position[2] - boards[0].position[2];
    const c = Math.cos(Math.PI / 12), s = Math.sin(Math.PI / 12);
    // 이동한 칠판을 기준으로, 15도 돌아간 받침대가 복제본과 한 축 이상 분리되어야 한다.
    expect(Math.abs(x * c - z * s) >= 1.959 || Math.abs(x * s + z * c) >= 0.272).toBe(true);
    expect(place.mock.calls.every(call => call[4] === false)).toBe(true);
    expect(boards[0]?.id).not.toBe(boards[1]?.id);
    for (const board of boards) expect(board.rotation[1]).toBeCloseTo(Math.PI / 12, 8);
    expect(message).toHaveBeenCalledExactlyOnceWith(expect.stringContaining("6개"));
  });

  it("세트로 불러오면 빈자리를 찾고 직접 옮긴 뒤에는 정확한 좌표를 사용한다", async () => {
    const { apply, list, place, close } = editor();
    expect(screen.getByText(/세트를 통째로/)).toBeTruthy();
    const blocked = Object.assign(new Error("private detail"), { name: "StageRoomClearanceError" });
    place.mockRejectedValueOnce(blocked).mockResolvedValueOnce(true);
    fireEvent.click(apply);
    const note = await screen.findByRole("alert");
    expect(note.textContent).toContain("자리가 부족");
    expect(note.textContent).not.toContain(blocked.message);
    expect(document.activeElement).toBe(apply);
    expect(place.mock.calls[0][4]).toBe(true);
    expect(list.getAllByRole("listitem")).toHaveLength(5);
    fireEvent.click(list.getByRole("button", { name: "칠판 위치 조절" }));
    fireEvent.change(list.getByRole("slider", { name: "칠판 X 좌우" }), { target: { value: "1.2" } });
    expect(screen.queryByRole("alert")).toBeNull();
    fireEvent.click(apply);
    await waitFor(() => expect(close).toHaveBeenCalledOnce());
    expect(place.mock.calls[1][4]).toBe(false);
    expect(place.mock.calls[1][1].find(prop => prop.name === "칠판")?.position[0]).toBeCloseTo(1.2);
  });

  it("소품을 빼거나 더해도 자리를 직접 바꾸지 않은 세트는 빈자리를 찾는다", async () => {
    const { apply, list, place, close } = editor();
    fireEvent.click(list.getByLabelText("칠판 바닥 스냅"));
    fireEvent.click(list.getByLabelText("칠판 위치 조절"));
    fireEvent.click(list.getByLabelText("칠판 정면"));
    fireEvent.click(list.getByLabelText("칠판 삭제"));
    expect(screen.getByText(/세트를 통째로/)).toBeTruthy();
    fireEvent.click(list.getByLabelText("학생 의자 1 복제"));
    fireEvent.change(screen.getByLabelText("소품 검색"), { target: { value: "다기 티 세트" } });
    fireEvent.click(screen.getByTestId("stage-layout-prop-prop_tea_set"));
    place.mockResolvedValueOnce(true);
    fireEvent.click(apply);
    await waitFor(() => expect(close).toHaveBeenCalledOnce());
    expect(place.mock.calls[0][1]).toHaveLength(6);
    expect(place.mock.calls[0][4]).toBe(true);
  });

  it("회전과 실제 높이 변경은 존중하고 새 세트를 고르거나 목록을 비우면 배치 방식을 초기화한다", () => {
    const { apply, list } = editor();
    fireEvent.click(list.getByLabelText("칠판 위치 조절"));
    fireEvent.click(list.getByLabelText("칠판 오른쪽으로 15도"));
    fireEvent.click(list.getByLabelText("칠판 복제"));
    expect(screen.queryByText(/세트를 통째로/)).toBeNull();
    fireEvent.click(screen.getByTestId("stage-room-preset-dessert_ramen_bar"));
    expect(screen.getByText(/세트를 통째로/)).toBeTruthy();
    fireEvent.click(list.getByLabelText("다기 티 세트 바닥 스냅"));
    expect(screen.queryByText(/세트를 통째로/)).toBeNull();
    fireEvent.click(screen.getByTestId("stage-room-preset-classroom"));
    for (const remove of list.getAllByLabelText(/ 삭제$/)) fireEvent.click(remove);
    expect(apply.disabled).toBe(true);
    expect(screen.queryByText(/세트를 통째로/)).toBeNull();
  });

  it("상판에 자리가 부족하면 복제를 보류하고 다른 받침이나 허공에 소품을 만들지 않는다", () => {
    const { list } = editor();
    for (const remove of list.getAllByLabelText(/ 삭제$/)) fireEvent.click(remove);
    const search = screen.getByLabelText("소품 검색");
    fireEvent.change(search, { target: { value: "거실 원형 커피 테이블" } });
    fireEvent.click(screen.getByTestId("stage-layout-prop-ph_coffee_table_round"));
    fireEvent.change(search, { target: { value: "클래식 다기 세트" } });
    fireEvent.click(screen.getByTestId("stage-layout-prop-ph_tea_set"));
    fireEvent.click(list.getByLabelText("클래식 다기 세트 복제"));
    expect(screen.getByRole("alert").textContent).toContain("상판에 복제할 자리");
    expect(list.getAllByRole("listitem")).toHaveLength(2);
    fireEvent.click(list.getByLabelText("클래식 다기 세트 삭제"));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("테이블 삭제 후 두 머그컵을 바닥에 다시 놓고 자동 배치와 한 번의 원고 반영을 유지한다", async () => {
    const { apply, list, place, close } = editor();
    for (const remove of list.getAllByLabelText(/ 삭제$/)) fireEvent.click(remove);
    const search = screen.getByLabelText("소품 검색");
    fireEvent.change(search, { target: { value: "원형 카페 테이블" } });
    fireEvent.click(screen.getByTestId("stage-layout-prop-prop_round_table"));
    fireEvent.change(search, { target: { value: "세라믹 머그컵" } });
    fireEvent.click(screen.getByTestId("stage-layout-prop-prop_everyday_mug"));
    fireEvent.click(list.getByLabelText("세라믹 머그컵 복제"));
    fireEvent.click(list.getByLabelText("원형 카페 테이블 삭제"));
    expect(screen.getByText(/가까운 바닥에 내려놓았습니다/u)).toBeTruthy();
    expect(list.getAllByRole("listitem")).toHaveLength(2);
    place.mockResolvedValueOnce(true);
    fireEvent.click(apply);
    await waitFor(() => expect(close).toHaveBeenCalledOnce());
    expect(place).toHaveBeenCalledOnce();
    const [, props, , , autoArrange] = place.mock.calls[0];
    expect(autoArrange).toBe(true);
    expect(props.map(item => item.position[1])).toEqual([0, 0]);
    expect(props[0].position).not.toEqual(props[1].position);
    expect(props.every(item => !item.tablePosition)).toBe(true);
  });

  it("디저트 찻상을 처음부터 함께 돌리고, 직접 내려놓은 콘과 의자는 옮기지 않는다", async () => {
    const { apply, list, place, close } = editor();
    fireEvent.click(screen.getByTestId("stage-room-preset-dessert_ramen_bar"));
    fireEvent.click(list.getByLabelText("아이스크림 콘 바닥 스냅"));
    fireEvent.click(list.getByLabelText("원형 테이블 위치 조절"));
    expect(list.getByText("상판 소품 연결 해제")).toBeTruthy();
    fireEvent.change(list.getByLabelText("원형 테이블 X 좌우"), { target: { value: "1.5" } });
    fireEvent.click(list.getByLabelText("원형 테이블 오른쪽으로 15도"));
    place.mockResolvedValueOnce(true);
    fireEvent.click(apply);
    await waitFor(() => expect(close).toHaveBeenCalledOnce());
    const [, [table, tea, cup, cone, chair], , , autoArrange] = place.mock.calls[0];
    expect(autoArrange).toBe(false);
    expect(table.position).toEqual([1.5, 0, 0]);
    const yaw = Math.PI / 12;
    for (const prop of [tea, cup]) {
      expect(prop.tablePosition).toEqual(table.position);
      expect(prop.rotation[1]).toBeCloseTo(yaw);
    }
    expect(cup.position[0]).toBeCloseTo(1.5 + .22 * Math.cos(yaw) + .14 * Math.sin(yaw), 5);
    expect(cup.position[1]).toBeCloseTo(.74767, 5);
    expect(tea.position[1]).toBeCloseTo(.75125, 5);
    expect(cone.position).toEqual([-.22, 0, .14]);
    expect(cone.tablePosition).toBeUndefined();
    expect(chair.position).toEqual([0, 0, -.76]);
  });

  it("자동으로 올린 머그컵을 카페 테이블과 함께 옮기고 돌린 다음 장면에 전달한다", async () => {
    const { apply, list, place, close } = editor();
    for (const remove of list.getAllByLabelText(/ 삭제$/)) fireEvent.click(remove);
    const search = screen.getByLabelText("소품 검색");
    fireEvent.change(search, { target: { value: "원형 카페 테이블" } });
    fireEvent.click(screen.getByTestId("stage-layout-prop-prop_round_table"));
    fireEvent.change(search, { target: { value: "세라믹 머그컵" } });
    fireEvent.click(screen.getByTestId("stage-layout-prop-prop_everyday_mug"));
    fireEvent.click(list.getByLabelText("원형 카페 테이블 위치 조절"));
    expect(list.getByText("상판 소품 연결 해제")).toBeTruthy();
    const slider = list.getByLabelText<HTMLInputElement>("원형 카페 테이블 X 좌우");
    fireEvent.change(slider, { target: { value: "10" } });
    expect(screen.getByRole("alert").textContent).toContain("상판 위 소품");
    expect(Number(slider.value)).toBeCloseTo(-0.5);
    fireEvent.change(slider, { target: { value: "1.75" } });
    expect(screen.queryByRole("alert")).toBeNull();
    fireEvent.click(list.getByLabelText("원형 카페 테이블 오른쪽으로 15도"));
    place.mockResolvedValueOnce(true);
    fireEvent.click(apply);
    await waitFor(() => expect(close).toHaveBeenCalledOnce());
    const [, [table, cup], , , autoArrange] = place.mock.calls[0];
    expect(autoArrange).toBe(false);
    expect(table.position).toEqual([1.75, 0, 0]);
    expect(cup.tablePosition).toEqual(table.position);
    expect(cup.rotation[1]).toBeCloseTo(0.4 + Math.PI / 12);
    expect(cup.position[1]).toBeCloseTo(0.75, 2);
    expect(Math.hypot(cup.position[0] - table.position[0], cup.position[2])).toBeLessThan(0.42);
  });

  it("빈 목록에 소품을 하나씩 넣어도 인물과 겹치지 않게 놓는다", async () => {
    const { apply, list, place, close } = editor();
    for (const remove of list.getAllByLabelText(/ 삭제$/)) fireEvent.click(remove);
    fireEvent.change(screen.getByLabelText("소품 검색"), { target: { value: "다기 티 세트" } });
    fireEvent.click(screen.getByTestId("stage-layout-prop-prop_tea_set"));
    place.mockResolvedValueOnce(true);
    fireEvent.click(apply);
    await waitFor(() => expect(close).toHaveBeenCalledOnce());
    expect(place.mock.calls[0][1]).toHaveLength(1);
    expect(place.mock.calls[0][4]).toBe(true);
  });

  it("처리 중에 배치를 거듭하지 않고 접은 패널의 이전 완료 신호를 버린다", async () => {
    const { apply, unmount, place, message, close } = editor();
    const waiting = Promise.withResolvers<boolean>();
    place.mockReturnValueOnce(waiting.promise);
    fireEvent.click(apply);
    fireEvent.click(apply);
    expect(place).toHaveBeenCalledOnce();
    expect(apply.disabled).toBe(true);
    const [, , signal] = place.mock.calls[0];
    expect(signal.aborted).toBe(false);
    unmount();
    expect(signal.aborted).toBe(true);
    await act(async () => { waiting.resolve(true); await waiting.promise; });
    expect(close).not.toHaveBeenCalled();
    expect(message).not.toHaveBeenCalled();
  });

  it("배치 시작과 동시에 취소 버튼에 초점을 두고 누르는 즉시 이전 요청을 중단한다", async () => {
    const { apply, place, message, close, roomPlacement } = editor();
    const waiting = Promise.withResolvers<boolean>();
    place.mockReturnValueOnce(waiting.promise);
    apply.focus();
    fireEvent.click(apply);
    const cancel = screen.getByRole("button", { name: "배치 중단 및 닫기" });
    expect(document.activeElement).toBe(cancel);
    expect(fireEvent.keyDown(cancel, { key: "Enter", repeat: true })).toBe(false);
    expect(close).not.toHaveBeenCalled();
    fireEvent.click(cancel);
    expect(place.mock.calls[0][2].aborted).toBe(true);
    act(() => { place.mock.calls[0][3]?.(); });
    await act(async () => { waiting.resolve(true); await waiting.promise; });
    expect(close).toHaveBeenCalledOnce();
    expect(roomPlacement.refresh).not.toHaveBeenCalled();
    expect(message).not.toHaveBeenCalled();
  });

  it("확정 직후 중단을 눌러도 완료를 한 번만 알리고 뒤이은 보관함 작업은 유지한다", async () => {
    const { apply, unmount, place, message, close, roomPlacement } = editor();
    const waiting = Promise.withResolvers<boolean>();
    place.mockReturnValueOnce(waiting.promise);
    fireEvent.click(apply);
    const cancel = screen.getByTestId("stage-layout-cancel");
    const [, , signal, committed] = place.mock.calls[0];
    act(() => {
      committed?.();
      // 패널을 접기 직전 이미 도착한 클릭도 저장된 장면을 취소할 수 없다.
      fireEvent.click(cancel);
    });
    expect(screen.queryByTestId("stage-layout-cancel")).toBeNull();
    expect(message).toHaveBeenCalledExactlyOnceWith(expect.stringContaining("5개"));
    expect(roomPlacement.refresh).toHaveBeenCalledOnce();
    expect(close).toHaveBeenCalledOnce();
    unmount();
    expect(signal.aborted).toBe(false);
    await act(async () => { waiting.resolve(true); await waiting.promise; });
    expect(place).toHaveBeenCalledOnce();
    expect(message).toHaveBeenCalledOnce();
    expect(roomPlacement.refresh).toHaveBeenCalledOnce();
    expect(close).toHaveBeenCalledOnce();
  });

  it("목록 제목에서는 원고를 삭제하거나 되돌리지 않고 첫 Esc는 연출 도구만 닫는다", () => {
    const dismiss = vi.fn(), close = vi.fn(), nested = vi.fn(), changeScene = vi.fn();
    const view = (open: boolean, child = false) => (
      <div role="dialog" aria-modal="true">
        <button type="button" data-testid="studio-bg3d-pro-staging-btn">연출·조명 도구</button>
        {open && <StudioBg3dProStagingDrawer axis180Locked={false} axisSide={1} onToggleAxis180Lock={vi.fn()}
          onChangeAxisSide={vi.fn()} onGroundSnap={vi.fn()} onStatusMessage={vi.fn()} onClose={close} />}
        {child && <div role="dialog" aria-modal="true"><button type="button" onKeyDown={nested}>하위 편집기</button></div>}
      </div>
    );
    const ui = render(view(false));
    const release = activateStudioModalSheet({ document, dialog: screen.getByRole("dialog"), root: document.body, onDismiss: dismiss });
    const keyboard = createStudioBg3dSceneKeyboardHandler({
      selectedIdsRef: { current: new Set(["원고 인물"]) }, captureInFlightRef: { current: false },
      webXrSessionStateRef: { current: { status: "idle" } }, physicsPhaseRef: { current: "idle" },
      measurementActiveRef: { current: false }, deleteSelected: changeScene, undo: changeScene, redo: changeScene,
      cancelMeasurement: changeScene, setTransformMode: changeScene,
    });
    window.addEventListener("keydown", keyboard);
    try {
      ui.rerender(view(true));
      const summary = screen.getByTestId("stage-room-layout").querySelector("summary");
      if (!summary) throw new Error("배치 목록 제목이 없습니다.");
      for (const target of [screen.getByTestId("studio-bg3d-pro-staging-drawer"), summary]) {
        fireEvent.keyDown(target, { key: "Delete" });
        fireEvent.keyDown(target, { key: "z", ctrlKey: true });
      }
      expect(changeScene).not.toHaveBeenCalled();
      fireEvent.keyDown(summary, { key: "Escape", isComposing: true });
      ui.rerender(view(true, true));
      fireEvent.keyDown(screen.getByText("하위 편집기"), { key: "Escape" });
      expect(nested).toHaveBeenCalledOnce();
      expect(close).not.toHaveBeenCalled();
      ui.rerender(view(true));
      fireEvent.keyDown(document.body, { key: "Escape" });
      const trigger = screen.getByTestId("studio-bg3d-pro-staging-btn");
      expect(close).toHaveBeenCalledOnce();
      expect(document.activeElement).toBe(trigger);
      expect(dismiss).not.toHaveBeenCalled();
      ui.rerender(view(false));
      fireEvent.keyDown(trigger, { key: "Escape" });
      expect(dismiss).toHaveBeenCalledOnce();
    } finally {
      window.removeEventListener("keydown", keyboard);
      release();
    }
  });

  it("모듈 전송이 실패해도 수정한 목록으로 이어서 시도한다", async () => {
    const { apply, list, place } = editor();
    place.mockRejectedValueOnce(new Error("chunk"));
    fireEvent.click(apply);
    expect((await screen.findByRole("alert")).textContent).toContain("목록");
    expect(apply.disabled).toBe(false);
    fireEvent.click(list.getByRole("button", { name: "칠판 삭제" }));
    expect(list.getAllByRole("listitem")).toHaveLength(4);
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
