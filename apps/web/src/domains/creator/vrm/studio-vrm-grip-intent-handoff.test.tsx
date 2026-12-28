// @vitest-environment jsdom

import { createRoot, extend, useFrame } from "@react-three/fiber";
import { act, renderHook } from "@testing-library/react";
import { Group, PerspectiveCamera, Scene, Vector2 } from "three";
import { expect, it, vi } from "vitest";

import { createAuthoringPoseVrm } from "../character-platform/runtime/__fixtures__/character-authoring-vrm";
import { StudioVrmGripContactRefine } from "./StudioVrmGripContactRefine";
import { StudioVrmViewportPropAttachments } from "./StudioVrmViewportPropAttachments";
import * as contactPasses from "./studio-vrm-grip-contact-passes";
import { pendingStudioVrmGripSettlement } from "./studio-vrm-grip-settlement";
import { poserTestHost } from "./studio-vrm-poser-host.test-fixture";
import { poserNotice } from "./studio-vrm-poser-notice-i18n";
import { acquireStudioVrmPropAsset } from "./studio-vrm-prop-asset-runtime";
import { DEFAULT_VRM_PROP_RIG_METRICS, type AutoGripFingerOverrides, type VrmPropRigMetrics } from "./studio-vrm-prop-rig";
import { createPropInstance, type PropInstance } from "./studio-vrm-props";
import { useStudioVrmGripIntent, useStudioVrmGripLocks, useStudioVrmPropAttachmentIntent } from "./use-studio-vrm-grip-intent";
import { useStudioVrmIdleGripClearance } from "./use-studio-vrm-idle-grip-clearance";
import { useStudioVrmPoserRuntimeA } from "./useStudioVrmPoserRuntimeA";
import { useStudioVrmPoserRuntimeE } from "./useStudioVrmPoserRuntimeE";
import { useStudioVrmPoserState } from "./useStudioVrmPoserState";

import type { VRM } from "@pixiv/three-vrm";

extend({ Group });
vi.mock("./studio-vrm-prop-asset-runtime", async (importOriginal) => ({
  ...await importOriginal<typeof import("./studio-vrm-prop-asset-runtime")>(),
  acquireStudioVrmPropAsset: vi.fn(async () => ({ object: new Group(), release: vi.fn() })),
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

function delayProp() {
  const file = Promise.withResolvers<void>();
  const object = new Group();
  const release = vi.fn();
  vi.mocked(acquireStudioVrmPropAsset).mockImplementationOnce(async (_id, source) => {
    await file.promise;
    return { object, source, release, released: false };
  });
  return { ...file, object, release };
}

/** 소품 파일과 손끝 탐색만 대체한다. 장착 보고, R3F 프레임 순서, 캡처 잠금은 실제 화면 경로를 쓴다. */
async function attachmentViewport(initialProps: readonly PropInstance[]) {
  const model = createAuthoringPoseVrm();
  const metrics = measuredHands();
  const locked: readonly string[] = [];
  const canvas = document.createElement("canvas");
  const gl = renderer(canvas), scene = new Scene(), camera = new PerspectiveCamera();
  const root = createRoot(canvas);
  await root.configure({ gl, scene, camera, frameloop: "never", dpr: 1, size: { width: 10, height: 10, top: 0, left: 0 } });
  const onInsert = vi.fn(), onClose = vi.fn(), resumeOrbit = vi.fn(), report = vi.fn();
  const vrmRef = { current: model };
  const captureRef = { current: { gl, scene, camera } };
  const viewportApiRef = { current: { pauseOrbit: () => resumeOrbit } };
  const solver = vi.spyOn(contactPasses, "createStudioVrmGripContactPasses").mockReturnValue([]);
  const dom = renderHook((items: readonly PropInstance[]) => {
    const state = useStudioVrmPoserState({ open: false, onClose, onInsert });
    const runtime = useStudioVrmPoserRuntimeA(poserTestHost(state));
    const host = useStudioVrmPoserRuntimeE(poserTestHost({
      ...runtime, vrm: model, vrmRef, vrmPropItems: items, captureRef, viewportApiRef,
      avatarForgeFaceCaptureIsReady: () => true, readVrmCaptureCameraIdentity: () => "camera",
      captureVisualAuthorityRef: { current: { identity: "hand" } },
    }));
    const grip = useStudioVrmGripIntent(model, items, metrics, locked, undefined, 0);
    const attachment = useStudioVrmPropAttachmentIntent(model, items, metrics, 0);
    return { items, host, grip, attachment };
  }, { initialProps });
  const commit = async () => {
    const { items, grip, attachment } = dom.result.current;
    const view: { store?: ReturnType<typeof root.render> } = {};
    await act(async () => {
      view.store = root.render(<>
        <StudioVrmViewportPropAttachments vrm={model} instances={items} metrics={metrics} rigRevision={0}
          onAttachmentStatus={report} attachmentIntent={attachment} />
        {items.length > 0 && <StudioVrmGripContactRefine vrm={model} items={items} metrics={metrics}
          lockedBones={locked} gripIntent={grip} rigRevision={0} />}
      </>);
    });
    if (!view.store) throw new Error("소품 화면을 열지 못했습니다.");
    return view.store.getState();
  };
  const close = async () => {
    dom.result.current.host.cancelPendingInsertCapture();
    dom.unmount();
    await act(async () => root.unmount());
    solver.mockRestore();
  };
  return { model, report, onInsert, resumeOrbit, commit, close, change: dom.rerender, host: () => dom.result.current.host };
}

it("양손의 손끝이 먼저 맞아도 마지막 GLB가 실제 손 위치를 따라간 프레임에서만 캡처한다", async () => {
  vi.mocked(acquireStudioVrmPropAsset).mockClear();
  const phone = delayProp(), mic = delayProp();
  const view = await attachmentViewport([prop("smartphone"), { ...prop("mic"), bone: "leftHand" }]);
  try {
    const captured = vi.fn();
    const done = pendingStudioVrmGripSettlement(view.model)?.then(captured);
    expect(done).toBeDefined();
    const state = await view.commit();
    state.advance(16);
    await act(async () => { phone.resolve(); });
    state.advance(32);
    await act(async () => { mic.resolve(); });
    expect(acquireStudioVrmPropAsset).toHaveBeenCalledTimes(2);
    expect(view.report).toHaveBeenCalledWith("smartphone", "smartphone", "ready");
    expect(phone.object.parent?.position.length()).toBeGreaterThan(1);
    expect(captured).not.toHaveBeenCalled();
    state.advance(48);
    await done;
    expect(mic.object.parent?.position.length()).toBeGreaterThan(1);
    expect(captured).toHaveBeenCalledOnce();
    expect(pendingStudioVrmGripSettlement(view.model)).toBeUndefined();
  } finally {
    await view.close();
  }
});

it("파일을 불러올 수 없으면 일반 원고 삽입을 중단하고 카메라·페인트·의상 잠금을 푼다", async () => {
  const phone = delayProp();
  const view = await attachmentViewport([prop("smartphone")]);
  const h = view.host;
  try {
    const state = await view.commit();
    state.advance(16);
    act(() => h().handleInsert());
    expect(h().captureOperationRef.current).toBe("insert");
    expect(h().texturePaintMutationBlockedRef.current).toBe(true);
    expect(h().wardrobeMutationBlockedRef.current).toBe(true);
    expect(h().isCapturing).toBe(false);
    expect(h().insertCaptureFrameRef.current).toBeNull();
    await act(async () => { phone.reject(new Error("404")); });
    expect(view.report).toHaveBeenCalledWith("smartphone", "smartphone", "unavailable", "asset-load-failed");
    expect(h().error).toBe(poserNotice("propUnavailable"));
    expect(h().captureOperationRef.current).toBeNull();
    expect(h().texturePaintMutationBlockedRef.current).toBe(false);
    expect(h().wardrobeMutationBlockedRef.current).toBe(false);
    expect(h().insertCaptureAbortRef.current).toBeNull();
    expect(h().insertCaptureFrameRef.current).toBeNull();
    expect(view.resumeOrbit).toHaveBeenCalledOnce();
    expect(view.onInsert).not.toHaveBeenCalled();
    await expect(pendingStudioVrmGripSettlement(view.model)).rejects.toThrow(poserNotice("propUnavailable"));
  } finally {
    await view.close();
  }
});

it("같은 키의 소품을 교체한 뒤 늦게 도착한 파일은 해제하고, 마지막 소품을 놓은 화면도 다시 확인한다", async () => {
  const phone = delayProp(), mic = delayProp();
  const view = await attachmentViewport([prop("smartphone")]);
  try {
    const first = await view.commit();
    first.advance(16);
    const cancelled = expect(pendingStudioVrmGripSettlement(view.model)).rejects.toMatchObject({ name: "AbortError" });
    view.change([{ ...prop("mic"), uid: "smartphone" }]);
    await cancelled;
    const captured = vi.fn();
    const done = pendingStudioVrmGripSettlement(view.model)?.then(captured);
    const next = await view.commit();
    await act(async () => { phone.resolve(); });
    next.advance(32);
    await act(async () => { mic.resolve(); });
    expect(phone.release).toHaveBeenCalledOnce();
    expect(captured).not.toHaveBeenCalled();
    next.advance(48);
    await done;
    expect(captured).toHaveBeenCalledOnce();
    view.change([]);
    const removed = pendingStudioVrmGripSettlement(view.model);
    expect(removed).toBeInstanceOf(Promise);
    const empty = await view.commit();
    empty.advance(64);
    await removed;
    expect(mic.release).toHaveBeenCalledOnce();
    expect(mic.object.parent).toBeNull();
  } finally {
    await view.close();
  }
});
