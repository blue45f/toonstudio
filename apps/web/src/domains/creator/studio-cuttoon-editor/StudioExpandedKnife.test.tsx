// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { hangulOnScreen, showStudioIn } from "../__fixtures__/studio-english-screen.test-support";
import { StudioExpandedKnife, type StudioExpandedKnifeTarget } from "./StudioExpandedKnife";

import type { PanelKnifeFrameEl } from "../comic/studio-panel-knife-pointer";

const cut: PanelKnifeFrameEl = { id: "alley", type: "frame", name: "골목", x: 40, y: 60, width: 400, height: 300 };

function target(frame = cut) {
  return {
    frame, elements: [frame], groups: [], panelGutter: 24, panelSplitRatio: 50,
    onCommitKnifeSplit: vi.fn<StudioExpandedKnifeTarget["onCommitKnifeSplit"]>().mockResolvedValue(true),
  } satisfies StudioExpandedKnifeTarget;
}

function pendingSplit(selected: ReturnType<typeof target>) {
  let finish: (ok: boolean) => void = () => { throw new Error("분할 요청이 없습니다."); };
  selected.onCommitKnifeSplit.mockImplementationOnce(() => new Promise<boolean>((resolve) => { finish = resolve; }));
  return () => act(async () => { finish(true); });
}

const splitButton = () => screen.findByRole<HTMLButtonElement>("button", { name: "이 선으로 컷 나누기" }, { timeout: 15_000 });

afterEach(() => {
  cleanup();
  showStudioIn("ko");
});

describe("확장 도구의 컷 나누기", () => {
  it("미리보기의 위아래 빈 공간을 제외하고 그은 위치대로 컷을 나눈다", async () => {
    const selected = target();
    render(<StudioExpandedKnife target={selected} />);
    const button = await splitButton();
    const pad = screen.getByRole("application");
    vi.spyOn(pad, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 512, 824));
    fireEvent.pointerDown(pad, { pointerId: 3, clientX: 20, clientY: 362 });
    fireEvent.pointerMove(pad, { pointerId: 3, clientX: 492, clientY: 362 });
    fireEvent.pointerUp(pad, { pointerId: 3, clientX: 492, clientY: 362 });
    fireEvent.click(button);
    await waitFor(() => expect(selected.onCommitKnifeSplit).toHaveBeenCalledTimes(1));
    expect(selected.onCommitKnifeSplit.mock.calls[0]?.[0]).toMatchObject({
      frames: [
        { x: 40, y: 60, width: 400, height: 88 },
        { x: 40, y: 172, width: 400, height: 188 },
      ],
    });
  });

  it("같은 ID의 컷을 이동·크기 조정하면 이전 칼선을 폐기하고 새 프레임에서만 적용한다", async () => {
    const selected = target();
    const { rerender } = render(<StudioExpandedKnife target={selected} />);
    const button = await splitButton();
    const pad = screen.getByRole("application");
    vi.spyOn(pad, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 512, 824));
    fireEvent.pointerDown(pad, { pointerId: 3, clientX: 20, clientY: 362 });
    fireEvent.pointerMove(pad, { pointerId: 3, clientX: 492, clientY: 362 });
    fireEvent.pointerUp(pad, { pointerId: 3, clientX: 492, clientY: 362 });
    expect(button.disabled).toBe(false);
    const moved = target({ ...cut, x: 240, width: 500 });
    rerender(<StudioExpandedKnife target={moved} />);
    expect(button.disabled).toBe(true);
    expect(screen.getByText(/컷이 바뀌었어요/u)).toBeTruthy();
    fireEvent.click(button);
    expect(moved.onCommitKnifeSplit).not.toHaveBeenCalled();
    expect(selected.onCommitKnifeSplit).not.toHaveBeenCalled();
    // Undo restores the original immutable frame object, but it must not restore a discarded line.
    rerender(<StudioExpandedKnife target={selected} />);
    expect(button.disabled).toBe(true);
    expect(screen.getByText(/컷이 바뀌었어요/u)).toBeTruthy();
    fireEvent.click(button);
    expect(selected.onCommitKnifeSplit).not.toHaveBeenCalled();
    rerender(<StudioExpandedKnife target={moved} />);
    expect(button.disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "0°" }));
    expect(button.disabled).toBe(false);
    fireEvent.click(button);
    await waitFor(() => expect(moved.onCommitKnifeSplit).toHaveBeenCalledOnce());
    expect(moved.onCommitKnifeSplit.mock.calls[0]?.[0]).toMatchObject({
      targetFrameId: cut.id,
      frames: [{ x: 240, y: 60, width: 500, height: 138 }, { x: 240, y: 222, width: 500, height: 138 }],
    });
  });

  it("원고에 선택한 컷이 없으면 돌아가는 길과 접힌 예시만 보여 준다", async () => {
    const close = vi.fn();
    render(<StudioExpandedKnife onCloseDrawer={close} />);
    expect(screen.getByText(/나눌 컷을 먼저 선택/u)).toBeTruthy();
    const practice = screen.getByRole("button", { name: "예시 컷으로 연습하기" });
    expect(practice.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByRole("application")).toBeNull();
    fireEvent.click(practice);
    expect(screen.getByText(/원고는 바뀌지 않아요/u)).toBeTruthy();
    fireEvent.click(await splitButton());
    const preview = await screen.findByRole("img", { name: "예시 컷을 둘로 나눈 모습" });
    expect(preview.querySelectorAll("polygon, rect")).toHaveLength(2);
    expect(close).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "다시 연습하기" }));
    expect(await splitButton()).toBeTruthy();
    fireEvent.click(practice);
    expect(screen.queryByRole("application")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "원고로 돌아가기" }));
    expect(close).toHaveBeenCalledOnce();
  });

  it("선택한 컷의 좌표와 여백을 써서 둘로 나누고, 승인된 뒤에만 닫는다", async () => {
    const selected = target();
    const close = vi.fn();
    const approve = pendingSplit(selected);
    render(<StudioExpandedKnife target={selected} onCloseDrawer={close} />);
    const button = await splitButton();
    expect(screen.getByText("골목")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "예시 컷으로 연습하기" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "0°" }));
    fireEvent.click(button);
    fireEvent.click(button);
    expect(selected.onCommitKnifeSplit).toHaveBeenCalledOnce();
    expect(selected.onCommitKnifeSplit.mock.calls[0]?.[0]).toMatchObject({
      targetFrameId: cut.id, angleDeg: 0, gutterPx: 24,
      frames: [{ x: 40, y: 60, width: 400, height: 138 }, { x: 40, y: 222, width: 400, height: 138 }],
    });
    expect(button.disabled).toBe(true);
    expect(close).not.toHaveBeenCalled();
    await approve();
    expect(close).toHaveBeenCalledOnce();
  });

  it("검토 중에는 분할을 막고, 잠금을 풀면 같은 컷에서 계속한다", async () => {
    const selected = target();
    const view = render(<StudioExpandedKnife target={{ ...selected, readOnly: true }} />);
    expect(screen.getByText(/검토 잠금/u).getAttribute("role")).toBe("status");
    expect((await splitButton()).disabled).toBe(true);
    expect(selected.onCommitKnifeSplit).not.toHaveBeenCalled();
    view.rerender(<StudioExpandedKnife target={selected} />);
    expect((await splitButton()).disabled).toBe(false);
  });

  it.each(["컷", "폴더"])("%s 잠금이 걸려 있으면 확정할 수 없다", async (kind) => {
    const selected = target({ ...cut, groupId: "cuts", locked: kind === "컷" });
    const groups = [{ id: "cuts", name: "장면", locked: kind === "폴더" }];
    render(<StudioExpandedKnife target={{ ...selected, groups }} />);
    const button = await splitButton();
    expect(button.disabled).toBe(true);
    fireEvent.click(button);
    expect(selected.onCommitKnifeSplit).not.toHaveBeenCalled();
    expect(screen.getByText(kind === "컷" ? /이 컷의 잠금/u : /폴더의 잠금/u)).toBeTruthy();
  });

  it.each(["거절", "오류"])("%s 뒤에는 고른 각도를 유지하고 같은 컷에 다시 시도할 수 있다", async (reason) => {
    const selected = target();
    if (reason === "거절") selected.onCommitKnifeSplit.mockResolvedValueOnce(false);
    else selected.onCommitKnifeSplit.mockRejectedValueOnce(new Error("잠시 후에 다시 시도하세요."));
    const close = vi.fn();
    render(<StudioExpandedKnife target={selected} onCloseDrawer={close} />);
    const button = await splitButton();
    fireEvent.click(screen.getByRole("button", { name: "0°" }));
    fireEvent.click(button);
    expect((await screen.findByRole("alert")).textContent).toContain("다시 시도");
    expect(button.disabled).toBe(false);
    expect(screen.queryByText(/나누었어요/u)).toBeNull();
    expect(close).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "0°" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(button);
    await waitFor(() => expect(close).toHaveBeenCalledOnce());
    expect(selected.onCommitKnifeSplit).toHaveBeenCalledTimes(2);
  });

  it("이전 컷의 늦은 응답이 새로 선택한 컷의 패널을 닫지 않는다", async () => {
    const first = target();
    const next = target({ ...cut, id: "roof", name: "옥상" });
    const approve = pendingSplit(first);
    const close = vi.fn();
    const { rerender } = render(<StudioExpandedKnife target={first} onCloseDrawer={close} />);
    fireEvent.click(await splitButton());
    rerender(<StudioExpandedKnife target={next} onCloseDrawer={close} />);
    await approve();
    expect(close).not.toHaveBeenCalled();
    expect(screen.queryByText(/나누었어요/u)).toBeNull();
    fireEvent.click(await splitButton());
    await waitFor(() => expect(close).toHaveBeenCalledOnce());
    expect(next.onCommitKnifeSplit.mock.calls[0]?.[0].targetFrameId).toBe("roof");
  });

  it("영어 안내와 예시에는 원고에 적용한 듯한 안내가 없다", async () => {
    showStudioIn("en");
    const { container } = render(<StudioExpandedKnife />);
    expect(screen.getByText(/select a cut/i)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Back to the canvas" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Practice on a sample cut" }));
    expect(await screen.findByRole("application", { name: "Diagonal split preview" })).toBeTruthy();
    expect(hangulOnScreen(container)).toEqual([]);
  });
});
