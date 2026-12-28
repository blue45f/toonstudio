// @vitest-environment jsdom

import { createRoot, useFrame } from "@react-three/fiber";
import { act, renderHook } from "@testing-library/react";
import { Group, Vector2 } from "three";
import { expect, it, vi } from "vitest";

import { StudioVrmGripContactRefine } from "./StudioVrmGripContactRefine";
import * as contactPasses from "./studio-vrm-grip-contact-passes";
import { pendingStudioVrmGripSettlement } from "./studio-vrm-grip-settlement";
import { DEFAULT_VRM_PROP_RIG_METRICS, type AutoGripFingerOverrides, type VrmPropRigMetrics } from "./studio-vrm-prop-rig";
import { createPropInstance, type PropInstance } from "./studio-vrm-props";
import { useStudioVrmGripIntent, useStudioVrmGripLocks } from "./use-studio-vrm-grip-intent";
import { useStudioVrmIdleGripClearance } from "./use-studio-vrm-idle-grip-clearance";

import type { VRM } from "@pixiv/three-vrm";

vi.mock("./studio-vrm-prop-asset-runtime", () => ({
  acquireStudioVrmPropAsset: async () => ({ object: new Group(), release: vi.fn() }),
}));
vi.mock("./studio-vrm-idle-grip-body-clearance", async (importOriginal) => ({
  ...await importOriginal<typeof import("./studio-vrm-idle-grip-body-clearance")>(),
  createIdleGripBodyClearance: () => null,
}));

function measuredHands(): VrmPropRigMetrics {
  const metrics = DEFAULT_VRM_PROP_RIG_METRICS;
  const positions: VrmPropRigMetrics["boneWorldPositions"] = {};
  for (const side of ["left", "right"] as const) {
    positions[`${side}Hand`] = [0, 0, 0];
    for (const finger of ["Index", "Middle", "Ring", "Little"] as const) {
      positions[`${side}${finger}Proximal`] = [0, 0.04, 0];
      positions[`${side}${finger}Intermediate`] = [0, 0.065, 0];
      positions[`${side}${finger}Distal`] = [0, 0.085, 0];
    }
    positions[`${side}ThumbMetacarpal`] = [0.01, 0.02, 0];
    positions[`${side}ThumbProximal`] = [0.02, 0.04, 0];
    positions[`${side}ThumbDistal`] = [0.03, 0.05, 0];
  }
  return {
    ...metrics, boneWorldPositions: positions,
    handSockets: {
      leftHand: { ...metrics.handSockets.leftHand, source: "measured" },
      rightHand: { ...metrics.handSockets.rightHand, source: "measured" },
    },
  };
}

it("그립이 소유한 마디만 바뀌면 같은 잠금 배열로 접촉 계산을 이어간다", () => {
  const grip: AutoGripFingerOverrides = {
    rightIndexDistal: [0, 0, 0],
    rightMiddleDistal: [0, NaN, 0],
    rightHand: [0, 0, 0],
  };
  const initialProps = { gripping: true, lockTip: false };
  const { result, rerender } = renderHook(({ gripping, lockTip }: typeof initialProps) => useStudioVrmGripLocks(
    lockTip ? ["rightHand", "leftIndexDistal", "rightMiddleDistal", "rightIndexDistal"]
      : ["rightHand", "leftIndexDistal", "rightMiddleDistal"],
    gripping ? grip : {},
  ), { initialProps });
  const first = result.current;
  rerender({ gripping: true, lockTip: true });
  expect(result.current).toBe(first);
  expect(result.current).toEqual(["rightHand", "leftIndexDistal", "rightMiddleDistal"]);
  rerender({ gripping: false, lockTip: true });
  expect(result.current).toEqual([...first, "rightIndexDistal"]);
});

function prop(id: string) {
  const item = createPropInstance(id, id);
  if (!item) throw new Error(`카탈로그에 없는 소품: ${id}`);
  return item;
}

function renderer(canvas: HTMLCanvasElement) {
  const noop = () => undefined;
  return {
    domElement: canvas, render: noop, setSize: noop, setPixelRatio: noop,
    getPixelRatio: () => 1, getSize: (target: Vector2) => target.set(10, 10),
    xr: { enabled: false, isPresenting: false, addEventListener: noop, removeEventListener: noop, setAnimationLoop: noop },
  };
}

it("DOM에서 머그를 장착한 뒤 3D root의 갱신이 늦어도 이전 책의 완성 프레임으로 삽입하지 않는다", async () => {
  // GPU와 표면 계산을 대체하고 DOM·R3F 커밋, 프레임 순서와 대기 소유권은 제품 훅으로 검사한다.
  const model = {} as VRM;
  const metrics = measuredHands();
  const locked: readonly string[] = [];
  const pose = "ni_weight_left";
  const book = [prop("book")];
  const both = [...book, prop("mug")];
  const dom = renderHook((items: readonly PropInstance[]) => useStudioVrmGripIntent(model, items, metrics, locked, pose, 1), { initialProps: book });
  const canvas = document.createElement("canvas");
  const root = createRoot(canvas);
  await root.configure({ gl: renderer(canvas), frameloop: "never", dpr: 1, size: { width: 10, height: 10, top: 0, left: 0 } });
  function Solver({ items, intent }: { items: readonly PropInstance[]; intent: ReturnType<typeof useStudioVrmGripIntent> }) {
    const grip = useStudioVrmIdleGripClearance(model, items, metrics, locked, pose, 1, false, intent);
    useFrame(() => grip.finishFrame(true, true), -2);
    return null;
  }
  const commit = async (items: readonly PropInstance[]) => {
    const result: { store?: ReturnType<typeof root.render> } = {};
    await act(async () => {
      result.store = root.render(<Solver items={items} intent={dom.result.current} />);
    });
    if (!result.store) throw new Error("3D 루트가 준비되지 않았습니다.");
    return result.store.getState();
  };
  try {
    expect(dom.result.current?.eligible.map(item => item.bone)).toEqual(["leftHand"]);
    const first = await commit(book);
    first.advance(0);
    expect(pendingStudioVrmGripSettlement(model)).toBeUndefined();

    dom.rerender(both);
    expect(dom.result.current?.eligible.map(item => [item.bone, item.propId])).toEqual([
      ["leftHand", "book"], ["rightHand", "mug"],
    ]);
    const pending = pendingStudioVrmGripSettlement(model);
    if (!pending) throw new Error("R3F가 머그를 받기 전에는 캡처를 정지할 수 없습니다.");
    const captured = vi.fn();
    const finished = pending.then(captured);
    const userCancel = new AbortController();
    const userWait = pendingStudioVrmGripSettlement(model, userCancel.signal);
    if (!userWait) throw new Error("취소할 캡처가 3D 프레임을 기다려야 합니다.");
    const userCancelled = expect(userWait).rejects.toMatchObject({ name: "AbortError" });
    userCancel.abort();
    await userCancelled;
    first.advance(254);
    await act(async () => {});
    expect(captured).not.toHaveBeenCalled();

    const second = await commit(both);
    expect(captured).not.toHaveBeenCalled();
    second.advance(270);
    await finished;
    expect(captured).toHaveBeenCalledTimes(1);

    dom.rerender(book);
    const previous = pendingStudioVrmGripSettlement(model);
    if (!previous) throw new Error("새 장착 의도가 3D 프레임을 기다려야 합니다.");
    const cancelled = expect(previous).rejects.toMatchObject({ name: "AbortError" });
    dom.rerender([]);
    await cancelled;
    expect(pendingStudioVrmGripSettlement(model)).toBeUndefined();
    dom.rerender([prop("sword")]);
    expect(pendingStudioVrmGripSettlement(model)).toBeUndefined();
  } finally {
    dom.unmount();
    await act(async () => root.unmount());
  }
});

it("3D 루트 연결 전에 모델을 교체하거나 편집기를 닫으면 해당 모델의 캡처 대기를 해제한다", async () => {
  const first = {} as VRM;
  const next = {} as VRM;
  const items = [prop("book")];
  const metrics = measuredHands();
  const locked: readonly string[] = [];
  const dom = renderHook((model: VRM) => useStudioVrmGripIntent(model, items, metrics, locked, "ni_weight_left", 1), { initialProps: first });
  const original = expect(pendingStudioVrmGripSettlement(first)).rejects.toMatchObject({ name: "AbortError" });
  dom.rerender(next);
  await original;
  expect(pendingStudioVrmGripSettlement(first)).toBeUndefined();
  const replacement = expect(pendingStudioVrmGripSettlement(next)).rejects.toMatchObject({ name: "AbortError" });
  dom.unmount();
  await replacement;
  expect(pendingStudioVrmGripSettlement(next)).toBeUndefined();
});

it.each(["pencil", "smartphone", "mic"])("%s만 들어도 손끝 보정을 나눠 실행하고 완성된 프레임만 삽입한다", async id => {
  const model = {} as VRM;
  const metrics = measuredHands();
  const locked: readonly string[] = [];
  const item = prop(id);
  const items = [item];
  const dom = renderHook((input: readonly PropInstance[]) =>
    useStudioVrmGripIntent(model, input, metrics, locked, undefined, 0), { initialProps: items });
  const canvas = document.createElement("canvas");
  const root = createRoot(canvas);
  const run = vi.fn();
  const runUntil = vi.fn((_deadline: number) => true).mockReturnValueOnce(false);
  const release = vi.fn(() => false);
  const solver = vi.spyOn(contactPasses, "createStudioVrmGripContactPasses").mockReturnValue([{ run, runUntil, release }]);
  try {
    await root.configure({ gl: renderer(canvas), frameloop: "never", dpr: 1, size: { width: 10, height: 10, top: 0, left: 0 } });
    expect(dom.result.current?.eligible).toEqual([]);
    const pending = pendingStudioVrmGripSettlement(model);
    if (!pending) throw new Error("손끝 조정을 기다리지 않았습니다.");
    const captured = vi.fn();
    const finished = pending.then(captured);
    const render: { store?: ReturnType<typeof root.render> } = {};
    await act(async () => {
      render.store = root.render(<StudioVrmGripContactRefine vrm={model} items={items} metrics={metrics}
        lockedBones={locked} gripIntent={dom.result.current} />);
    });
    if (!render.store) throw new Error("3D 루트가 준비되지 않았습니다.");
    const state = render.store.getState();
    const start = performance.now();
    state.advance(16);
    expect(runUntil).toHaveBeenCalledTimes(1);
    expect(runUntil.mock.calls[0][0]).toBeGreaterThanOrEqual(start);
    expect(runUntil.mock.calls[0][0]).toBeLessThanOrEqual(performance.now() + 8);
    await Promise.resolve();
    expect(captured).not.toHaveBeenCalled();
    state.advance(32);
    await finished;
    expect(captured).toHaveBeenCalledTimes(1);
    expect(pendingStudioVrmGripSettlement(model)).toBeUndefined();
    expect(run).not.toHaveBeenCalled();
    dom.rerender([]);
    expect(pendingStudioVrmGripSettlement(model)).toBeUndefined();
  } finally {
    dom.unmount();
    await act(async () => root.unmount());
    solver.mockRestore();
  }
});

it("연필 배율을 바꾸면 이전 배율의 대기를 취소하고 수동 보정에서는 기다리지 않는다", async () => {
  const model = {} as VRM;
  const metrics = measuredHands();
  const locked: readonly string[] = [];
  const pencil = prop("pencil");
  if (!pencil.rig) throw new Error("연필 장착점 누락");
  const dom = renderHook((item: PropInstance) =>
    useStudioVrmGripIntent(model, [item], metrics, locked, undefined, 0), { initialProps: pencil });
  try {
    const previous = expect(pendingStudioVrmGripSettlement(model)).rejects.toMatchObject({ name: "AbortError" });
    dom.rerender({ ...pencil, rig: { ...pencil.rig, deltaScale: 0.6 } });
    await previous;
    const current = expect(pendingStudioVrmGripSettlement(model)).rejects.toMatchObject({ name: "AbortError" });
    dom.rerender({ ...pencil, rig: { ...pencil.rig, autoFingerPose: false } });
    await current;
    expect(pendingStudioVrmGripSettlement(model)).toBeUndefined();
  } finally {
    dom.unmount();
  }
});
