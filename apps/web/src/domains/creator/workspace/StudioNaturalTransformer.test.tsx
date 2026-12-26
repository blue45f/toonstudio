// @vitest-environment jsdom

import { act, cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { installKonvaTransformerPointerGuard } from "./konva-transformer-pointer-guard";
import { StudioNaturalTransformer } from "./StudioNaturalTransformer";
import { STUDIO_TRANSFORM_ROTATION_SNAPS } from "../selection/transform-interaction";

const harness = vi.hoisted(() => ({ props: null as Record<string, unknown> | null }));

vi.mock("react-konva/lib/ReactKonvaCore", async () => {
  const { forwardRef, useImperativeHandle } = await import("react");
  const Transformer = forwardRef<unknown, Record<string, unknown>>((props, ref) => {
    harness.props = props;
    useImperativeHandle(ref, () => ({}));
    return null;
  });
  Transformer.displayName = "TestNaturalTransformer";
  return { Transformer };
});

function props(): Record<string, unknown> {
  if (!harness.props) throw new Error("Transformer props were not captured");
  return harness.props;
}

afterEach(() => {
  cleanup();
  harness.props = null;
});

describe("StudioNaturalTransformer", () => {
  it("is free by default and uses Shift only for proportional resize and 15-degree rotation", () => {
    render(
      <StudioNaturalTransformer
        naturalRatioMode="shift"
        naturalRotationEnabled
      />,
    );

    expect(props()).toMatchObject({
      keepRatio: false,
      shiftBehavior: "default",
      centeredScaling: false,
      rotateEnabled: true,
      rotationSnaps: [],
      rotationSnapTolerance: 0,
    });

    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Shift", shiftKey: true }));
    });
    expect(props().rotationSnaps).toEqual(STUDIO_TRANSFORM_ROTATION_SNAPS);
    expect(props().rotationSnapTolerance).toBe(7.5);

    act(() => {
      window.dispatchEvent(new KeyboardEvent("keyup", { key: "Shift" }));
    });
    expect(props().rotationSnaps).toEqual([]);
  });

  it("uses Alt/Option for centre-origin scaling and clears modifiers on blur", () => {
    render(
      <StudioNaturalTransformer
        naturalRatioMode="shift"
        naturalRotationEnabled
      />,
    );

    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Alt", altKey: true }));
    });
    expect(props().centeredScaling).toBe(true);

    act(() => window.dispatchEvent(new Event("blur")));
    expect(props().centeredScaling).toBe(false);
  });

  it("keeps inherently proportional content locked without letting Shift invert the rule", () => {
    render(
      <StudioNaturalTransformer
        naturalRatioMode="always"
        naturalRotationEnabled={false}
      />,
    );

    expect(props()).toMatchObject({
      keepRatio: true,
      shiftBehavior: "none",
      rotateEnabled: false,
      rotationSnaps: [],
    });
  });

  it("guards Konva Transformer._handleMouseDown against missing Mobile Safari pointers without wedging state", () => {
    const pointers = new Map<number, { x: number; y: number }>();
    const setPointersPositions = vi.fn((evt: unknown) => {
      const candidate = evt as { populate?: boolean; pointerId?: number };
      if (candidate.populate) {
        pointers.set(candidate.pointerId ?? 999, { x: 42, y: 24 });
      }
    });
    const stage = {
      _getPointerById: (id: number) => pointers.get(id),
      setPointersPositions,
    };
    const original = vi.fn();
    const transformer = {
      _transforming: false,
      getStage: () => stage,
      _handleMouseDown: original,
    };

    installKonvaTransformerPointerGuard(transformer);
    // Idempotent second call must not double-wrap.
    const wrappedOnce = transformer._handleMouseDown;
    installKonvaTransformerPointerGuard(transformer);
    expect(transformer._handleMouseDown).toBe(wrappedOnce);

    // 1. Missing pointer even after setPointersPositions: bail cleanly without wedging _transforming.
    transformer._handleMouseDown({
      pointerId: 7,
      evt: { pointerId: 7 },
      target: { getStage: () => stage },
    });
    expect(setPointersPositions).toHaveBeenCalledTimes(1);
    expect(original).not.toHaveBeenCalled();
    expect(transformer._transforming).toBe(false);

    // 2. Empty changedTouches on touch event: bail cleanly before Konva touches changedTouches[0].
    transformer._handleMouseDown({
      evt: { touches: [], changedTouches: [] },
      target: { getStage: () => stage },
    });
    expect(original).not.toHaveBeenCalled();

    // 3. Missing pointer recovered via setPointersPositions: invoke original handler.
    transformer._handleMouseDown({
      pointerId: 11,
      evt: { pointerId: 11, populate: true } as unknown as { pointerId: number },
      target: { getStage: () => stage },
    });
    expect(original).toHaveBeenCalledTimes(1);

    // 4. Desktop MouseEvent without pointerId resolves via Konva's default id 999.
    pointers.set(999, { x: 10, y: 20 });
    transformer._handleMouseDown({
      evt: {},
      target: { getStage: () => stage },
    });
    expect(original).toHaveBeenCalledTimes(2);
  });
});
