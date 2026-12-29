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
import { projectStudioVrmPropArmLocks, studioVrmPropArmLocks } from "./studio-vrm-prop-arm-locks";
import { buildVrmPoseDataUrlMetadata } from "./studio-vrm-poser-utils";
import * as raster from "./studio-vrm-raster-capture";
import { createDefaultStudioVrmSceneDocument, type StudioVrmIkConstraint } from "./studio-vrm-scene-document";
import { DEFAULT_VRM_PROP_RIG_METRICS, type AutoGripFingerOverrides, type VrmPropRigMetrics } from "./studio-vrm-prop-rig";
import { createPropInstance, type PropInstance } from "./studio-vrm-props";
import { useStudioVrmGripIntent, useStudioVrmGripLocks, useStudioVrmGripVisibility, useStudioVrmPropAttachmentIntent } from "./use-studio-vrm-grip-intent";
import { useStudioVrmIdleGripClearance } from "./use-studio-vrm-idle-grip-clearance";
import { useStudioVrmPoserRuntimeA } from "./useStudioVrmPoserRuntimeA";
import { useStudioVrmPoserIk } from "./useStudioVrmPoserIk";
import { useStudioVrmPoserRuntimeB } from "./useStudioVrmPoserRuntimeB";
import { useStudioVrmPoserBroadcast } from "./useStudioVrmPoserBroadcast";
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

it("보조 팔의 세 관절과 고정한 손 핀만 지지를 막고, 수동 손가락과 보조 팔은 따로 처리한다", () => {
  const metrics = measuredHands();
  const staff = prop("blender_magic_staff");
  if (!staff.rig?.secondary) throw new Error("지팡이 보조 장착점 누락");
  staff.rig.autoFingerPose = false;
  staff.rig.secondary.elbowHint = [0.1, 0.3, 0.4];
  const items = [staff];
  const pin: StudioVrmIkConstraint = { effector: "leftHand", enabled: true, locked: true, target: [1, 0, 0], pole: null };
  const project = (bones: string[], pins: StudioVrmIkConstraint[] = []) =>
    projectStudioVrmPropArmLocks(items, metrics, studioVrmPropArmLocks(bones, pins));
  for (const bone of ["leftHand", "leftLowerArm", "leftUpperArm"]) {
    const projected = project([bone]);
    expect(projected[0]?.rig).toEqual({ ...staff.rig, secondary: { ...staff.rig.secondary, enabled: false } });
    expect(staff.rig.secondary.enabled).toBe(true);
  }
  expect(project(["rightHand", "leftShoulder", "leftIndexDistal"])).toBe(items);
  expect(project([], [pin])[0]?.rig?.secondary?.enabled).toBe(false);
  expect(project([], [{ ...pin, locked: false }])).toBe(items);
  expect(project([], [{ ...pin, enabled: false }])).toBe(items);
  expect(project([], [{ ...pin, effector: "leftFoot" }])).toBe(items);
  staff.rig.secondary.influence = 0;
  expect(project(["leftHand"])).toBe(items);
  const occupied = [prop("book"), prop("mug")];
  expect(projectStudioVrmPropArmLocks(occupied, metrics, "rightHand")).toBe(occupied);
});

it("양손의 주 소품 중 고정한 팔만 몸에서 떼는 계산을 생략하고 손끝 보정 대기는 유지한다", () => {
  const model = createAuthoringPoseVrm();
  const metrics = measuredHands();
  const items = [prop("book"), prop("mug")];
  const locks: readonly string[] = [];
  const dom = renderHook((both: boolean) =>
    useStudioVrmGripIntent(model, items, metrics, locks, "ni_weight_left", 1, both ? "both" : "leftHand"),
    { initialProps: false });
  try {
    expect(dom.result.current?.eligible.map(item => item.bone)).toEqual(["rightHand"]);
    dom.rerender(true);
    expect(dom.result.current?.eligible).toEqual([]);
  } finally {
    dom.unmount();
  }
});

it("의상 색만 바꿀 때는 현재 옷의 가림 상태를 유지한다", () => {
  const costumeMeshes = [{ key: "shirt", slot: "tops" }] as const;
  const { result, rerender, unmount } = renderHook(({ hidden, tint }: { hidden: string[]; tint: string }) =>
    useStudioVrmGripVisibility({
      costumeState: { hidden, recolor: { shirt: tint } },
      wardrobeState: {}, costumeMeshes, wardrobeAutoHide: true,
    }, true), { initialProps: { hidden: ["shirt"], tint: "#deb182" } });
  try {
    const initial = result.current;
    rerender({ hidden: ["shirt"], tint: "#722e44" });
    expect(result.current).toBe(initial);
    rerender({ hidden: [], tint: "#722e44" });
    expect(result.current).not.toBe(initial);
  } finally {
    unmount();
  }
});

it("의상의 실제 가림 범위가 바뀌고 팔이 자유로울 때만 새 보정 프레임을 기다린다", () => {
  const model = createAuthoringPoseVrm(), metrics = measuredHands();
  const items = [prop("pencil")], locks: string[] = [];
  const dom = renderHook(({ visibility, pinned }: { visibility: string; pinned: boolean }) =>
    useStudioVrmGripIntent(model, items, metrics, locks, "ni_weight_left", 1, pinned ? "both" : null, visibility),
  { initialProps: { visibility: "[]", pinned: false } });
  try {
    const visible = dom.result.current;
    expect(visible?.eligible).toEqual(items);
    dom.rerender({ visibility: "[]", pinned: false });
    expect(dom.result.current).toBe(visible);
    dom.rerender({ visibility: '["cloth"]', pinned: false });
    expect(dom.result.current).not.toBe(visible);
    dom.rerender({ visibility: '["cloth"]', pinned: true });
    const fixed = dom.result.current;
    expect(fixed?.eligible).toEqual([]);
    dom.rerender({ visibility: "[]", pinned: true });
    expect(dom.result.current).toBe(fixed);
  } finally {
    dom.unmount();
  }
});

it("같은 모델의 실제 의상 표면이 교체되면 새 보정을 기다리고 색만 바뀌거나 팔이 잠겨 있으면 유지한다", () => {
  const model = createAuthoringPoseVrm(), metrics = measuredHands();
  const items = [prop("pencil")], locks: string[] = [];
  const costumeMeshes = [] as const;
  const initialProps: { signature: string | null; tint: string; pinned: boolean } = {
    signature: "old-fit", tint: "#deb182", pinned: false,
  };
  const dom = renderHook(({ signature, tint, pinned }: typeof initialProps) => {
    const wardrobeSurfaceReceipts = signature ? { top: { mode: "skinned-shell-v1", signature } } : {};
    const visibility = useStudioVrmGripVisibility({
      costumeState: { hidden: [], recolor: { shirt: tint } },
      wardrobeState: {}, costumeMeshes, wardrobeAutoHide: true, wardrobeSurfaceReceipts,
    }, true);
    return useStudioVrmGripIntent(model, items, metrics, locks, "ni_weight_left", 1, pinned ? "both" : null, visibility);
  }, { initialProps });
  try {
    const original = dom.result.current;
    expect(original?.eligible).toEqual(items);
    dom.rerender({ signature: "old-fit", tint: "#722e44", pinned: false });
    expect(dom.result.current).toBe(original);
    dom.rerender({ signature: "new-fit", tint: "#722e44", pinned: false });
    expect(dom.result.current).not.toBe(original);
    const fitted = dom.result.current;
    dom.rerender({ signature: null, tint: "#722e44", pinned: false });
    expect(dom.result.current).not.toBe(fitted);
    dom.rerender({ signature: "old-fit", tint: "#722e44", pinned: true });
    const fixed = dom.result.current;
    expect(fixed?.eligible).toEqual([]);
    dom.rerender({ signature: "new-fit", tint: "#722e44", pinned: true });
    expect(dom.result.current).toBe(fixed);
  } finally {
    dom.unmount();
  }
});

it("손목을 잠근 컷과 PNG에만 지지를 끄고 원본·실행 취소용 설정과 수동 손가락을 보존한다", () => {
  const model = createAuthoringPoseVrm();
  const camera = createDefaultStudioVrmSceneDocument().camera;
  const props = { open: false, onClose: vi.fn(), onInsert: vi.fn() };
  const studio = renderHook(() => {
    const state = useStudioVrmPoserState(props);
    const poser = useStudioVrmPoserRuntimeA(poserTestHost(state));
    const runtime = useStudioVrmPoserRuntimeB(useStudioVrmPoserIk(poser));
    const host = useStudioVrmPoserBroadcast(runtime);
    return useStudioVrmPoserRuntimeE(poserTestHost({
      ...host, vrmRef: { current: model }, viewportApiRef: { current: { readCamera: () => camera } },
    }));
  });
  const h = () => studio.result.current;
  const items = [prop("blender_magic_staff")];
  const fingers = { leftIndexProximal: [0, 0, -0.3] as const };
  try {
    act(() => {
      h().setPropRigMetrics(measuredHands());
      h().setVrmPropItems(items);
      h().setFingerEdits(fingers);
    });
    expect(h().autoGripFingerOverrides.leftIndexProximal).toBeDefined();
    const originalIdentity = h().captureVisualAuthorityIdentity;
    const originalHistory = h().fullStateHistoryRef.current;
    act(() => h().setLockedPoseBones(["leftHand"]));
    expect(h().captureVisualAuthorityIdentity).not.toBe(originalIdentity);
    expect(h().vrmPropItems).toBe(items);
    expect(h().captureFullState().props).toMatchObject({ items });
    expect(h().captureRenderState).toEqual(h().captureFullState());
    expect(h().fullStateHistoryRef.current).toBe(originalHistory);
    expect(h().effectiveFingerEdits.leftIndexProximal).toEqual(fingers.leftIndexProximal);
    expect(h().autoGripFingerOverrides.rightIndexProximal).toBeDefined();
    const scene = h().createCurrentSceneDocument(512, 512);
    expect(scene?.props).toMatchObject({ items: [{ rig: { secondary: { enabled: false } } }] });
    expect(scene?.pose.fingerOverrides).toEqual(fingers);
    const capture = h().captureVisualAuthorityRef.current;
    if (!capture) throw new Error("화면 캡처 상태 누락");
    const png = buildVrmPoseDataUrlMetadata(capture.fullState, "캐릭터");
    expect(png.vrmProps).toEqual(scene?.props);
    const projected = h().projectedVrmPropItems;
    act(() => h().setLockedPoseBones(["leftHand", "leftIndexDistal"]));
    expect(h().projectedVrmPropItems).toBe(projected);
    act(() => h().setLockedPoseBones([]));
    expect(h().projectedVrmPropItems).toBe(items);
    expect(h().captureVisualAuthorityIdentity).toBe(originalIdentity);
    expect(h().autoGripFingerOverrides.leftIndexProximal).toBeDefined();
  } finally {
    studio.unmount();
  }
});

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
async function attachmentViewport(initialProps: readonly PropInstance[], passes: contactPasses.StudioVrmGripContactPass[] = []) {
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
  const viewportApiRef = { current: { pauseOrbit: () => resumeOrbit, readCamera: () => createDefaultStudioVrmSceneDocument().camera } };
  const solver = vi.spyOn(contactPasses, "createStudioVrmGripContactPasses").mockReturnValue(passes);
  const dom = renderHook((items: readonly PropInstance[]) => {
    const state = useStudioVrmPoserState({ open: false, onClose, onInsert });
    const poser = useStudioVrmPoserRuntimeA(poserTestHost({ ...state, vrmPropItems: items }));
    const runtime = useStudioVrmPoserRuntimeB(useStudioVrmPoserIk(poser));
    const host = useStudioVrmPoserRuntimeE(poserTestHost({
      ...runtime, vrm: model, vrmRef, captureRef, viewportApiRef,
      avatarForgeFaceCaptureIsReady: () => true, readVrmCaptureCameraIdentity: () => "camera",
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

it("매 프레임 첫 손가락에서 시간을 다 써도 나머지 손가락을 맞춘 다음 화면에서 캡처한다", async () => {
  const run = vi.fn(), release = () => false;
  const fit = vi.fn();
  let fitted = false;
  const view = await attachmentViewport([prop("smartphone")], [
    { run, release, runUntil() { vi.advanceTimersByTime(9); return true; } },
    { run, release, runUntil(deadline) {
      if (fitted) return true;
      if (performance.now() >= deadline) return false;
      fit();
      fitted = true;
      return true;
    } },
  ]);
  try {
    const state = await view.commit();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
    const captured = vi.fn(), failed = vi.fn();
    const pending = pendingStudioVrmGripSettlement(view.model);
    if (!pending) throw new Error("손끝 조정을 기다리지 않았습니다.");
    void pending.then(captured, failed);
    state.advance(16);
    expect(fit).not.toHaveBeenCalled();
    vi.advanceTimersByTime(0);
    await Promise.resolve();
    expect(fit).toHaveBeenCalledOnce();
    expect(captured).not.toHaveBeenCalled();
    state.advance(32);
    await Promise.resolve();
    expect(failed).not.toHaveBeenCalled();
    expect(captured).toHaveBeenCalledOnce();
    expect(fit).toHaveBeenCalledOnce();
    expect(run).not.toHaveBeenCalled();
  } finally {
    vi.useRealTimers();
    await view.close();
  }
});

it("지팡이 로드 중 손목을 잠그면 주 손만 준비하고, 잠금 전환마다 보조 IK를 재개하거나 해제한다", async () => {
  vi.mocked(acquireStudioVrmPropAsset).mockClear();
  const file = delayProp();
  const original = [prop("blender_magic_staff")];
  const locked = projectStudioVrmPropArmLocks(original, measuredHands(), "leftHand");
  const view = await attachmentViewport(original);
  try {
    const arm = (["leftUpperArm", "leftLowerArm", "leftHand"] as const).map(name => {
      const joint = view.model.humanoid.getNormalizedBoneNode(name);
      if (!joint) throw new Error(`보조 팔 관절 누락: ${name}`);
      return joint;
    });
    const rotations = () => arm.map(joint => joint.quaternion.toArray());
    const before = rotations();
    const first = await view.commit();
    first.advance(16);
    const cancelled = expect(pendingStudioVrmGripSettlement(view.model)).rejects.toMatchObject({ name: "AbortError" });
    view.change(locked);
    await cancelled;
    const state = await view.commit();
    const captured = vi.fn();
    const done = pendingStudioVrmGripSettlement(view.model)?.then(captured);
    await act(async () => { file.resolve(); });
    expect(captured).not.toHaveBeenCalled();
    state.advance(32);
    await done;
    expect(captured).toHaveBeenCalledOnce();
    expect(view.report).toHaveBeenCalledWith("blender_magic_staff", "blender_magic_staff", "ready");
    expect(rotations()).toEqual(before);

    view.change(original);
    const active = await view.commit();
    active.advance(48);
    expect(rotations()).not.toEqual(before);
    view.change(locked);
    const released = await view.commit();
    expect(rotations()).toEqual(before);
    expect(pendingStudioVrmGripSettlement(view.model)).toBeInstanceOf(Promise);
    released.advance(64);
    expect(pendingStudioVrmGripSettlement(view.model)).toBeUndefined();
    expect(rotations()).toEqual(before);

    view.change(original);
    const again = await view.commit();
    again.advance(80);
    const wrist = arm.at(-1);
    if (!wrist) throw new Error("손목 누락");
    wrist.rotation.set(0.3, 0.2, -0.1);
    const edited = wrist.quaternion.clone();
    view.change(locked);
    const editedState = await view.commit();
    editedState.advance(96);
    expect(wrist.quaternion.toArray()).toEqual(edited.toArray());
    expect(acquireStudioVrmPropAsset).toHaveBeenCalledOnce();
  } finally {
    await view.close();
  }
  expect(file.release).toHaveBeenCalledOnce();
});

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

it("소품 준비부터 원고 수락까지 실행 취소·다시 실행을 막고 장착을 마친 뒤에만 화면을 정지한다", async () => {
  const phone = delayProp();
  const view = await attachmentViewport([prop("smartphone")]);
  const h = view.host;
  const accepted = Promise.withResolvers<boolean>();
  view.onInsert.mockReturnValue(accepted.promise);
  const pixels = vi.spyOn(raster, "captureStudioVrmRgba").mockReturnValue(new Uint8ClampedArray(4));
  const png = vi.spyOn(raster, "encodeStudioVrmCapturePngDataUrl").mockResolvedValue("data:image/png;base64,AAAA");
  try {
    const state = await view.commit();
    state.advance(16);
    act(() => { h().setCanUndo(true); h().setCanRedo(true); });
    expect(h().viewportCanUndo).toBe(true);
    expect(h().viewportCanRedo).toBe(true);
    act(() => h().handleInsert());
    expect(h().insertPreparationMessage).toBe(poserNotice("insertPreparingProps"));
    expect(h().isCapturing).toBe(false);
    expect(h().viewportCanUndo).toBe(false);
    expect(h().viewportCanRedo).toBe(false);
    await act(async () => { phone.resolve(); });
    expect(pixels).not.toHaveBeenCalled();
    await act(async () => { state.advance(32); });
    expect(h().insertPreparationMessage).toBeNull();
    expect(h().isCapturing).toBe(true);
    expect(h().viewportCanUndo).toBe(false);
    expect(h().viewportCanRedo).toBe(false);
    await act(async () => { await vi.waitFor(() => expect(view.onInsert).toHaveBeenCalledOnce()); });
    expect(view.onInsert.mock.calls[0]?.[0]).toMatchObject({ scene: { props: { items: [{ uid: "smartphone" }] } } });
    expect(pixels).toHaveBeenCalledOnce();
    await act(async () => { accepted.resolve(true); });
    expect(h().isCapturing).toBe(false);
    expect(h().viewportCanUndo).toBe(true);
    expect(h().viewportCanRedo).toBe(true);
    expect(h().captureOperationRef.current).toBeNull();
    expect(view.resumeOrbit).toHaveBeenCalledOnce();
  } finally {
    pixels.mockRestore();
    png.mockRestore();
    await view.close();
  }
});

it("가구와 함께 배치할 수 없으면 캡처와 원고 저장 전에 멈추고 다음 일반 전송은 허용한다", async () => {
  const view = await attachmentViewport([]);
  const h = view.host, next = vi.fn();
  const pixels = vi.spyOn(raster, "captureStudioVrmRgba").mockReturnValue(new Uint8ClampedArray(4));
  const png = vi.spyOn(raster, "encodeStudioVrmCapturePngDataUrl").mockResolvedValue("data:image/png;base64,AAAA");
  try {
    const state = await view.commit();
    state.advance(16);
    act(() => h().setMannequinMode(true));
    await act(async () => { await h().handleInsertForBackground(next, scene => scene.appearance.mannequin ? "마네킹 해제" : null); });
    await act(async () => { await vi.waitFor(() => expect(h().captureOperationRef.current).toBeNull()); });
    expect(h().error).toBe("마네킹 해제");
    expect(h().mannequinMode).toBe(true);
    expect(h().isCapturing).toBe(false);
    expect(view.onInsert).not.toHaveBeenCalled();
    expect(next).not.toHaveBeenCalled();
    expect(pixels).not.toHaveBeenCalled();
    await act(async () => { await h().handleInsertForBackground(next); });
    await act(async () => { await vi.waitFor(() => expect(next).toHaveBeenCalledOnce()); });
    expect(view.onInsert).toHaveBeenCalledOnce();
    expect(pixels).toHaveBeenCalledOnce();
  } finally {
    pixels.mockRestore();
    png.mockRestore();
    await view.close();
  }
});

it("취소한 캡처의 대기가 뒤늦게 끝나도 새 삽입의 대기 안내와 잠금을 유지한다", async () => {
  const phone = delayProp();
  const view = await attachmentViewport([prop("smartphone")]);
  const h = view.host;
  try {
    const state = await view.commit();
    state.advance(16);
    act(() => h().handleInsert());
    await act(async () => {
      h().cancelPendingInsertCapture();
      h().handleInsert();
    });
    expect(h().insertPreparationMessage).toBe(poserNotice("insertPreparingProps"));
    expect(h().captureOperationRef.current).toBe("insert");
    expect(h().texturePaintMutationBlockedRef.current).toBe(true);
    await act(async () => { h().cancelPendingInsertCapture(); });
    expect(h().insertPreparationMessage).toBeNull();
    expect(h().captureOperationRef.current).toBeNull();
    expect(h().texturePaintMutationBlockedRef.current).toBe(false);
    await act(async () => { phone.resolve(); });
    state.advance(32);
    expect(view.onInsert).not.toHaveBeenCalled();
  } finally {
    await view.close();
  }
});

it("소품을 기다리는 동안 외부에서 배경을 바꾸면 원고에 이전 장면을 넣지 않고 재시도를 안내한다", async () => {
  const phone = delayProp();
  const view = await attachmentViewport([prop("smartphone")]);
  const h = view.host;
  try {
    const state = await view.commit();
    state.advance(16);
    act(() => h().handleInsert());
    act(() => h().setTransparentBackground(!h().transparentBackground));
    await act(async () => { phone.resolve(); });
    await act(async () => { state.advance(32); });
    expect(h().error).toBe(poserNotice("insertSceneChanged"));
    expect(h().insertPreparationMessage).toBeNull();
    expect(h().captureOperationRef.current).toBeNull();
    expect(h().insertCaptureFrameRef.current).toBeNull();
    expect(view.onInsert).not.toHaveBeenCalled();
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
    act(() => { h().setCanUndo(true); h().setCanRedo(true); });
    act(() => h().handleInsert());
    expect(h().captureOperationRef.current).toBe("insert");
    expect(h().insertPreparationMessage).toBe(poserNotice("insertPreparingProps"));
    expect(h().viewportCanUndo).toBe(false);
    expect(h().viewportCanRedo).toBe(false);
    expect(h().texturePaintMutationBlockedRef.current).toBe(true);
    expect(h().wardrobeMutationBlockedRef.current).toBe(true);
    expect(h().isCapturing).toBe(false);
    expect(h().insertCaptureFrameRef.current).toBeNull();
    await act(async () => { phone.reject(new Error("404")); });
    expect(view.report).toHaveBeenCalledWith("smartphone", "smartphone", "unavailable", "asset-load-failed");
    expect(h().error).toBe(poserNotice("propUnavailable"));
    expect(h().insertPreparationMessage).toBeNull();
    expect(h().viewportCanUndo).toBe(true);
    expect(h().viewportCanRedo).toBe(true);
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
