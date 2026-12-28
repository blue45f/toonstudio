// @vitest-environment jsdom

import { render } from "@testing-library/react";
import { Group, Scene } from "three";
import { describe, expect, it, vi } from "vitest";

import { StudioBg3dAttachedTransformControls } from "./StudioBg3dAttachedTransformControls";

const { readControls } = vi.hoisted(() => ({ readControls: vi.fn() }));
vi.mock("@react-three/drei", async () => {
  const { forwardRef, useImperativeHandle } = await import("react");
  return {
    TransformControls: forwardRef((_props, ref) => {
      const controls = readControls();
      useImperativeHandle(ref, () => controls, [controls]);
      return null;
    }),
  };
});

function makeControls() {
  return {
    domElement: document.createElement("canvas"),
    dragging: false,
    axis: null as string | null,
    reset: vi.fn(),
    attach: vi.fn(),
    detach: vi.fn(),
  };
}

describe("3D 배경 기즈모의 드래그 수명", () => {
  it("선택이 바뀌면 새 묶음의 임시 좌표만 정리한 뒤 손잡이가 이동 시작점을 읽는다", () => {
    const selected = new Group();
    const other = new Group();
    new Scene().add(selected, other);
    const down = vi.fn(() => [selected.position.x, other.position.x]);
    const controls = { ...makeControls(), onPointerDown: down };
    readControls.mockReturnValue(controls);
    const prior = vi.fn();
    const view = render(<StudioBg3dAttachedTransformControls object={selected} onBeforePointerDown={prior} />);
    const restore = vi.fn(() => {
      selected.position.x = 1;
      other.position.x = -1;
    });
    view.rerender(<StudioBg3dAttachedTransformControls object={selected} onBeforePointerDown={restore} />);
    selected.position.x = 4;
    other.position.x = 2;
    const press = (button: number) => controls.domElement.dispatchEvent(
      new PointerEvent("pointerdown", { pointerId: 4, button, buttons: 1, bubbles: true }),
    );
    press(2);
    expect(restore).not.toHaveBeenCalled();
    press(0);
    expect(down).toHaveBeenCalledOnce();
    expect(down).toHaveReturnedWith([1, -1]);
    expect(restore).toHaveBeenCalledOnce();
    expect(prior).not.toHaveBeenCalled();
    view.unmount();
    press(0);
    expect(restore).toHaveBeenCalledOnce();
  });

  it("도형 값이 다시 그려져도 누른 드래그를 유지하고 실제 컨트롤 교체·언마운트에서는 취소한다", () => {
    const object = new Group();
    new Scene().add(object);
    const first = makeControls();
    readControls.mockReturnValue(first);
    const cancel = vi.fn();
    const view = render(<StudioBg3dAttachedTransformControls object={object} onDragCancel={cancel} />);
    first.dragging = true;
    first.axis = "Y";
    view.rerender(<StudioBg3dAttachedTransformControls object={object} mode="rotate" onDragCancel={cancel} />);
    expect(first.dragging).toBe(true);
    expect(first.reset).not.toHaveBeenCalled();

    const next = makeControls();
    readControls.mockReturnValue(next);
    view.rerender(<StudioBg3dAttachedTransformControls object={object} mode="rotate" onDragCancel={cancel} />);
    expect(first.reset).toHaveBeenCalledOnce();
    expect(first.dragging).toBe(false);
    next.axis = "Y";
    next.dragging = true;
    view.unmount();
    expect(next.reset).toHaveBeenCalledOnce();
    expect(cancel).toHaveBeenCalledTimes(2);
  });
});
