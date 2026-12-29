import { describe, expect, it, vi } from "vitest";

import { runStudioAddDialogueBubbles } from "./studio-host-assets-catalog-helpers";
import type { El } from "../studio-element-model";

const original: El = {
  id: "first", type: "bubble", variant: "speech", text: "원래 대사", x: 40, y: 40,
  width: 180, height: 70, fill: "#fff", textFill: "#111", rotation: 0,
};

function context(dialogueScript: string) {
  return {
    dialogueScript,
    singleShape: "explosive" as const,
    comipoActionBusyRef: { current: false },
    captureDeferredComipoAction: () => "page",
    canApplyDeferredComipoAction: vi.fn(() => true),
    studioInsertState: () => ({ elements: [original], selected: null, canvasH: 2400 }),
    commit: vi.fn<(_: El[]) => boolean>(() => true),
    setDialogueScript: vi.fn(),
    setMenu: vi.fn(),
    setTool: vi.fn(),
    setError: vi.fn(),
    placeFailedMessage: "선택한 컷에 공간이 부족해요.",
    engineLoadFailedMessage: "대사 도구를 열지 못했어요.",
  };
}

describe("직접 고른 모양으로 대사 넣기", () => {
  it("기존 대사는 보존하고 새 한 줄에만 윤곽을 넣어 한 번에 저장한다", async () => {
    const task = context("민수: 기다려!");
    await runStudioAddDialogueBubbles(task);
    expect(task.commit).toHaveBeenCalledTimes(1);
    const elements = task.commit.mock.calls[0]![0];
    expect(elements.find(el => el.id === original.id)).toEqual(original);
    const added = elements.filter(el => el.id !== original.id && el.type === "bubble");
    expect(added).toHaveLength(1);
    const bubble = added[0];
    expect(bubble).toMatchObject({ text: "기다려!", variant: "explosive" });
    expect(bubble?.type === "bubble" && bubble.customShapePoints).toHaveLength(64);
    const clear = task.setDialogueScript.mock.calls[0]![0];
    expect(clear(task.dialogueScript)).toBe("");
    expect(clear("나중에 쓴 대사")).toBe("나중에 쓴 대사");
    expect(task.setMenu).toHaveBeenCalledWith(null);
    expect(task.setTool).toHaveBeenCalledWith("select");
    expect(task.comipoActionBusyRef.current).toBe(false);
  });

  it.each([
    ["(한 시간 뒤)", ["box"]],
    ["윤: 잘 지냈어?\n호: 오랜만이야.", ["speech", "speech"]],
  ] as const)("내레이션과 여러 줄의 모양을 덮어쓰지 않는다 %s", async (text, expected) => {
    const task = context(text);
    await runStudioAddDialogueBubbles(task);
    const elements = task.commit.mock.calls[0]![0];
    expect(elements.flatMap(el => el.id !== original.id && el.type === "bubble" ? [el.variant] : [])).toEqual(expected);
  });

  it.each(["commit", "moved", "busy", "missing"])("삽입이 거부되면 입력을 보존한다 %s", async reason => {
    const task = context("윤: 여기야.");
    if (reason === "commit") task.commit.mockReturnValue(false);
    if (reason === "moved") task.canApplyDeferredComipoAction.mockReturnValue(false);
    task.comipoActionBusyRef.current = reason === "busy";
    await runStudioAddDialogueBubbles({ ...task, targetFrameId: reason === "missing" ? "removed" : undefined });
    expect(task.commit).toHaveBeenCalledTimes(reason === "commit" ? 1 : 0);
    expect(task.setDialogueScript).not.toHaveBeenCalled();
    expect(task.setMenu).not.toHaveBeenCalled();
    expect(task.setTool).not.toHaveBeenCalled();
    if (reason === "missing") expect(task.setError).toHaveBeenCalledWith(task.placeFailedMessage);
    expect(task.comipoActionBusyRef.current).toBe(reason === "busy");
  });
});
