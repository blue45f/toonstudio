import { beforeEach, describe, expect, it, vi } from "vitest";

import { textNodeProps } from "../workspace/node-props";
import { noteStudioPress } from "./studio-double-press";

import type { studioDoublePressProps } from "./studio-double-press";

type Props = ReturnType<typeof studioDoublePressProps>;

describe("글자를 두 번 눌러 고치기", () => {
  beforeEach(() => { noteStudioPress("", 0); });

  function text(id: string) {
    const onEdit = vi.fn(), onSelect = vi.fn();
    const props = textNodeProps({ id, draggable: true, onSelect, onEdit, onPatch: vi.fn() }) as unknown as Props;
    return { onEdit, onSelect, ...props };
  }
  const at = (timeStamp: number, button = 0) => ({ evt: { button, timeStamp } }) as unknown as Parameters<Props["onClick"]>[0] & Parameters<Props["onTap"]>[0];

  it("고르지 않은 글자는 대신 받은 첫 눌림과 이어 센다", () => {
    const node = text("t");
    noteStudioPress("t", 1_000);
    node.onClick(at(1_300));
    expect(node.onEdit.mock.calls).toEqual([["t"]]);
  });

  it("고르는 동안 화면이 멈춰 늦게 처리돼도, 실제로 누른 시각이 가까우면 연다", () => {
    vi.useFakeTimers();
    const node = text("t");
    node.onClick(at(1_000));
    vi.advanceTimersByTime(3_000);
    node.onClick(at(1_400));
    expect(node.onEdit).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });

  it("고르는 동안 화면이 멈췄으면 고른 모습이 보인 때부터 센다", () => {
    const frames: ((shown: number) => void)[] = [];
    vi.stubGlobal("requestAnimationFrame", (draw: (shown: number) => void) => frames.push(draw));
    const node = text("t");
    noteStudioPress("t", 1_000);
    for (const draw of frames) draw(1_900);
    node.onClick(at(2_300));
    expect(node.onEdit).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
  });

  it("라이브러리가 같은 눌림을 더블클릭으로도 알리면 한 번만 연다", () => {
    const node = text("t"), second = at(1_200);
    node.onClick(at(1_000));
    node.onClick(second);
    node.onDblClick(second);
    expect(node.onEdit).toHaveBeenCalledTimes(1);
    // 세 번째 눌림은 새로 센다.
    node.onClick(at(1_400));
    expect(node.onEdit).toHaveBeenCalledTimes(1);
  });

  it("손가락으로 두 번 두드려도 열고, 고르기도 그대로 한다", () => {
    const node = text("t"), first = at(1_000);
    node.onTap(first);
    node.onTap(at(1_250));
    expect(node.onSelect.mock.calls[0]).toEqual([first]);
    expect(node.onEdit).toHaveBeenCalledTimes(1);
  });

  it("천천히 누르거나, 다른 글자를 누르거나, 오른쪽 단추를 누르면 열지 않는다", () => {
    const node = text("t"), other = text("u");
    node.onClick(at(1_000));
    node.onClick(at(1_601));
    other.onClick(at(1_700));
    other.onClick(at(1_800, 2));
    expect([node.onEdit, other.onEdit].map((edit) => edit.mock.calls.length)).toEqual([0, 0]);
  });
});
