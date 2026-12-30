// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode, Ref } from "react";
import * as THREE from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StudioMToonMaterial } from "../mesh-materials/studio-mtoon-webgl-runtime";
import { DEFAULT_STAGE_BODY_PROPORTIONS, type StageBodyProportions } from "../contracts/studio-stage-body-proportions";
import type { StudioBg3dEditableThreeClone } from "../workspace/background-3d-model";
import { BgCustomModelMesh } from "./StudioBg3dCustomModelMesh";
import { snapshotStudioBg3dLiveAnimationPlayback } from "./studio-bg3d-animation-time";
import { beginStudioBg3dBillboardCapture } from "./studio-bg3d-billboard";
import type { StudioBg3dAnimationPlayback, StudioBg3dConstraintLayer } from "./studio-bg3d-scene-document";
import * as bodyRig from "./studio-stage-body-rig";

type CloneFactory = typeof import("../workspace/background-3d-model")["createStudioBg3dEditableThreeClone"];
interface FrameState { readonly clock: { readonly elapsedTime: number }; readonly camera: THREE.PerspectiveCamera; readonly size: { readonly width: number; readonly height: number } }
type Frame = (state: FrameState, delta: number) => void;
const f = vi.hoisted(() => ({
  clone: vi.fn<CloneFactory>(), frames: new Set<Frame>(), groups: new Set<THREE.Group>(), scene: null as THREE.Scene | null,
  rendered: new Set<string>(),
  invalidate: vi.fn(), shadowMap: { autoUpdate: false, needsUpdate: false },
}));
vi.mock("../workspace/background-3d-model", async (load) => ({ ...await load<typeof import("../workspace/background-3d-model")>(), createStudioBg3dEditableThreeClone: f.clone }));
vi.mock("@react-three/fiber", async () => {
  const { useLayoutEffect } = await import("react"), three = await import("three");
  const state = { camera: new three.PerspectiveCamera(), scene: new three.Scene(), invalidate: f.invalidate, gl: { shadowMap: f.shadowMap } };
  f.scene = state.scene;
  return { useThree: <Value,>(selector: (current: typeof state) => Value) => selector(state),
    useFrame: (callback: Frame) => { useLayoutEffect(() => { f.frames.add(callback); return () => { f.frames.delete(callback); }; }, [callback]); } };
});
/** DOM lifecycle와 실제 Three 객체를 연결한다. Fiber renderer·GPU compile 증거는 아니다. */
vi.mock("react/jsx-dev-runtime", async (load) => {
  const actual = await load<typeof import("react/jsx-dev-runtime")>(), react = await import("react"), three = await import("three");
  function GroupHost({ forwardedRef, children }: { readonly forwardedRef: Ref<THREE.Group> | undefined; readonly children: ReactNode }) {
    const [group] = react.useState(() => new three.Group()); react.useImperativeHandle(forwardedRef, () => group);
    react.useLayoutEffect(() => { f.groups.add(group); return () => { f.groups.delete(group); }; }, [group]);
    return actual.jsxDEV("div", { children }, undefined, false, undefined, undefined);
  }
  const jsxDEV: typeof actual.jsxDEV = (type, props, key, isStaticChildren, source, self) => {
    const record = props && typeof props === "object" ? props as Record<string, unknown> : {};
    if (type === "group") return actual.jsxDEV(GroupHost, { forwardedRef: record.ref as Ref<THREE.Group> | undefined, children: record.children as ReactNode }, key, false, source, self);
    if (type === "primitive") {
      const object = record.object; if (!(object instanceof three.Object3D)) throw new Error("actual clone Object3D가 없습니다.");
      f.rendered.add(object.uuid);
      return actual.jsxDEV("span", { "data-testid": "clone-root", "data-object-uuid": object.uuid }, key, false, source, self);
    }
    return actual.jsxDEV(type, props, key, isStaticChildren, source, self);
  };
  return { ...actual, jsxDEV };
});

const releases: Array<() => void> = [];
beforeEach(() => {
  f.clone.mockReset(); f.frames.clear(); f.rendered.clear();
  f.invalidate.mockClear(); f.shadowMap.needsUpdate = false;
});
afterEach(() => { cleanup(); releases.splice(0).reverse().forEach((release) => release()); vi.restoreAllMocks(); expect(f.frames.size).toBe(0); });
function fixture() {
  const geometry = new THREE.BoxGeometry(), body = new StudioMToonMaterial({ opacity: 1 }); body.uvAnimationScrollXSpeedFactor = .4;
  const root = new THREE.Group(); root.add(new THREE.Mesh(geometry, body));
  const sourceDisposed = vi.fn(), geometryDisposed = vi.fn(); body.addEventListener("dispose", sourceDisposed); geometry.addEventListener("dispose", geometryDisposed);
  releases.push(() => { body.dispose(); geometry.dispose(); });
  return { root, body, sourceDisposed, geometryDisposed };
}
async function actualClone(root: THREE.Group) {
  const actual = await vi.importActual<typeof import("../workspace/background-3d-model")>("../workspace/background-3d-model");
  const clone = await actual.createStudioBg3dEditableThreeClone(root); releases.push(() => clone.dispose()); return clone;
}
function body(clone: StudioBg3dEditableThreeClone): StudioMToonMaterial {
  const mesh = clone.root.children[0]; if (!(mesh instanceof THREE.Mesh) || !(mesh.material instanceof StudioMToonMaterial)) throw new Error("actual instance 재질이 없습니다.");
  return mesh.material;
}
function mount(root: THREE.Group, billboard?: "camera", children?: ReactNode, contentHash?: string) {
  const status = vi.fn(), registerRigBake = vi.fn();
  const registerRef = vi.fn<(id: string, group: THREE.Group | null) => void>();
  const registerAnimationTime = vi.fn<(id: string, reader: (() => number) | null) => void>();
  const onAnimationComplete = vi.fn<(id: string, timeSeconds: number) => void>();
  const element = (cachedRoot: THREE.Group | undefined, view: {
    modelId?: string; bodyProportions?: StageBodyProportions; selected?: boolean; hideSelectionOutline?: boolean;
    ignorePointer?: boolean; capturing?: boolean; lineArt?: boolean; visible?: boolean;
    animation?: StudioBg3dAnimationPlayback; constraints?: StudioBg3dConstraintLayer;
  } = {}) => <BgCustomModelMesh
    instance={{ id: "placement", modelId: view.modelId ?? "model", visible: view.visible ?? true, position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1], ...(billboard ? { billboard } : {}),
      ...(view.animation ? { animation: view.animation } : {}), ...(view.constraints ? { constraints: view.constraints } : {}),
      ...(view.bodyProportions ? { bodyProportions: view.bodyProportions } : {}) }} cachedRoot={cachedRoot} contentHash={contentHash}
    animations={cachedRoot?.animations ?? []} selected={Boolean(view.selected)} capturing={Boolean(view.capturing)} lineArt={Boolean(view.lineArt)} targetFps={30} lodBias={1} onSelect={vi.fn()} onSurfacePick={() => false}
    hideSelectionOutline={view.hideSelectionOutline} ignorePointer={view.ignorePointer}
    registerRef={registerRef} registerAnimationTime={registerAnimationTime} registerRigBake={registerRigBake} onAnimationComplete={onAnimationComplete} onCloneStatus={status}
  >{children}</BgCustomModelMesh>;
  return { view: render(element(root)), status, element, registerRigBake, registerRef, registerAnimationTime, onAnimationComplete };
}
async function finish(pending: PromiseWithResolvers<StudioBg3dEditableThreeClone>, clone: StudioBg3dEditableThreeClone) {
  await act(async () => { pending.resolve(clone); await pending.promise; });
}

async function mountMovingModel() {
  const { root } = fixture();
  root.animations = [new THREE.AnimationClip("이동", 2, [
    new THREE.NumberKeyframeTrack(".position[x]", [0, 2], [0, 2]),
  ])];
  const clone = await actualClone(root);
  const pending = Promise.withResolvers<StudioBg3dEditableThreeClone>();
  f.clone.mockReturnValue(pending.promise);
  const host = mount(root);
  await finish(pending, clone);
  const camera = new THREE.PerspectiveCamera();
  const frame = (elapsedTime: number) => act(() => {
    f.frames.forEach(callback => callback({ clock: { elapsedTime }, camera, size: { width: 100, height: 100 } }, 0.25));
  });
  const read = () => host.registerAnimationTime.mock.calls.at(-1)?.[1]?.();
  const playback: StudioBg3dAnimationPlayback = Object.freeze({
    clipIndex: 0, playing: true, loop: "once", timeSeconds: 0.5, timeScale: 1, weight: 1,
  });
  return { root, host, clone, playback, frame, read };
}

describe("actual BG3D component의 MToon 인스턴스 수명", () => {
  it.each([-1, 1])("0배속에서 촬영해도 자세와 그림자를 반복 계산하지 않고 같은 시점부터 %i배속으로 재생한다", async timeScale => {
    const { root, host, clone, playback, frame, read } = await mountMovingModel();
    host.view.rerender(host.element(root, { animation: playback, capturing: true }));
    frame(1);
    frame(1.25);
    expect(read()).toBeCloseTo(0.75);
    const held = Object.freeze({ ...snapshotStudioBg3dLiveAnimationPlayback(playback, read()), timeScale: 0 });
    f.invalidate.mockClear();
    f.shadowMap.needsUpdate = false;
    host.view.rerender(host.element(root, { animation: held }));
    expect(f.invalidate).toHaveBeenCalled();
    expect(f.shadowMap.needsUpdate).toBe(true);
    expect(clone.root.position.x).toBeCloseTo(0.75);
    f.shadowMap.needsUpdate = false;
    const sample = vi.spyOn(THREE.AnimationMixer.prototype, "update");
    const offset = body(clone).uniforms.uvAnimationScrollXOffset?.value;
    frame(2);
    expect(body(clone).uniforms.uvAnimationScrollXOffset?.value).not.toBe(offset);
    host.view.rerender(host.element(root, { animation: held, capturing: true }));
    for (let i = 0; i < 12; i++) frame(3 + i);
    expect(sample).not.toHaveBeenCalled();
    expect(f.shadowMap.needsUpdate).toBe(false);
    expect(read()).toBeCloseTo(0.75);
    expect(clone.root.position.x).toBeCloseTo(0.75);
    expect(host.onAnimationComplete).not.toHaveBeenCalled();

    const resumed = { ...snapshotStudioBg3dLiveAnimationPlayback(held, read()), timeScale };
    host.view.rerender(host.element(root, { animation: resumed, selected: true }));
    frame(20);
    expect(read()).toBeCloseTo(0.75);
    f.shadowMap.needsUpdate = false;
    frame(20.25);
    expect(f.shadowMap.needsUpdate).toBe(true);
    expect(clone.root.position.x).toBeCloseTo(0.75 + timeScale * 0.25);
    frame(22);
    frame(23);
    expect(host.onAnimationComplete).toHaveBeenCalledOnce();
    expect(host.onAnimationComplete).toHaveBeenCalledWith("placement", timeScale > 0 ? 2 : 0);
    expect(held).toEqual({ ...playback, timeSeconds: 0.75, timeScale: 0 });
    expect(root.position.x).toBe(0);
    host.view.unmount();
    expect(host.registerAnimationTime).toHaveBeenLastCalledWith("placement", null);
  });

  it("0배속에서 직접 고른 시점은 일시 정지와 재생을 거쳐도 바뀌지 않는다", async () => {
    const { root, host, clone, playback, frame, read } = await mountMovingModel();
    const held = { ...playback, timeScale: 0 };
    host.view.rerender(host.element(root, { animation: held }));
    frame(1);
    f.shadowMap.needsUpdate = false;
    const scrubbed = { ...held, timeSeconds: 1.5 };
    host.view.rerender(host.element(root, { animation: scrubbed }));
    expect(f.shadowMap.needsUpdate).toBe(true);
    expect(clone.root.position.x).toBeCloseTo(1.5);
    for (const playing of [false, true]) {
      host.view.rerender(host.element(root, { animation: { ...scrubbed, playing } }));
      frame(playing ? 20 : 10);
      expect(read()).toBe(1.5);
      expect(clone.root.position.x).toBeCloseTo(1.5);
    }
    expect(host.onAnimationComplete).not.toHaveBeenCalled();
  });

  it("0배속에서 제약이 켜진 배치를 옮길 때만 같은 시점의 자세와 그림자를 다시 맞춘다", async () => {
    const { root, host, playback, frame, read } = await mountMovingModel();
    const constraints = { enabled: true, aims: [], twoBoneIks: [] };
    host.view.rerender(host.element(root, { animation: { ...playback, timeScale: 0 }, constraints, selected: true }));
    const group = host.registerRef.mock.calls.at(-1)?.[1];
    if (!group) throw new Error("배치 그룹이 등록되지 않았어요.");
    const sample = vi.spyOn(THREE.AnimationMixer.prototype, "update");
    frame(1);
    expect(sample).not.toHaveBeenCalled();
    group.position.y = 2;
    f.shadowMap.needsUpdate = false;
    frame(2);
    expect(sample).toHaveBeenCalledWith(0);
    expect(f.shadowMap.needsUpdate).toBe(true);
    f.shadowMap.needsUpdate = false;
    frame(3);
    expect(sample).toHaveBeenCalledOnce();
    expect(f.shadowMap.needsUpdate).toBe(false);
    expect(read()).toBe(0.5);
  });

  it("체형 값이 바뀔 때만 골격을 교체하고 선택선과 소품을 새 복제본에 맞춘다", async () => {
    const source = fixture(), shaped = source.root.clone(), hash = "sha256:" + "b".repeat(64);
    shaped.scale.y = 1.1;
    const shape = { ...DEFAULT_STAGE_BODY_PROPORTIONS, legRatio: 1.1 };
    const rig = vi.spyOn(bodyRig, "stageBodyRig").mockImplementation((root, _, body) => body?.legRatio === 1.1 ? shaped : root);
    const a = await actualClone(source.root), b = await actualClone(shaped);
    const previous = vi.spyOn(a, "dispose"), current = vi.spyOn(b, "dispose");
    const first = Promise.withResolvers<StudioBg3dEditableThreeClone>(), next = Promise.withResolvers<StudioBg3dEditableThreeClone>();
    f.clone.mockReturnValueOnce(first.promise).mockReturnValueOnce(next.promise);
    const host = mount(source.root, undefined, <span data-testid="held-prop" />, hash);
    const prop = screen.getByTestId("held-prop");
    await finish(first, a);
    const apply = () => host.view.rerender(host.element(source.root, { selected: true, bodyProportions: { ...shape } }));
    apply();
    expect(rig).toHaveBeenLastCalledWith(source.root, hash, shape);
    expect(f.clone).toHaveBeenLastCalledWith(shaped);
    expect(previous).toHaveBeenCalledOnce();
    expect(screen.queryByTestId("clone-root")).toBeNull();
    expect(host.status).toHaveBeenLastCalledWith(["placement"], "pending");
    apply();
    await finish(next, b);
    apply();
    expect(screen.getByTestId("clone-root").getAttribute("data-object-uuid")).toBe(b.root.uuid);
    expect(screen.getByTestId("held-prop")).toBe(prop);
    expect(f.scene?.getObjectByProperty("isLineSegments", true)?.userData.studioBg3dSelectionHighlightFor).toBe("placement");
    expect(host.status).toHaveBeenLastCalledWith(["placement"], "ready");
    expect(f.clone).toHaveBeenCalledTimes(2);
    expect(current).not.toHaveBeenCalled();
    host.view.unmount();
    expect(current).toHaveBeenCalledOnce();
    expect(source.sourceDisposed).not.toHaveBeenCalled();
    expect(source.geometryDisposed).not.toHaveBeenCalled();
    expect(shaped.parent).toBeNull();
  });

  it("지원하지 않는 체형은 원본으로 대체하지 않고 실패를 알린 뒤 원래 체형으로 복구한다", async () => {
    const source = fixture(), clone = await actualClone(source.root), restored = await actualClone(source.root);
    const a = Promise.withResolvers<StudioBg3dEditableThreeClone>(), b = Promise.withResolvers<StudioBg3dEditableThreeClone>();
    f.clone.mockReturnValueOnce(a.promise).mockReturnValueOnce(b.promise);
    const host = mount(source.root);
    await finish(a, clone);
    host.view.rerender(host.element(source.root, { bodyProportions: { ...DEFAULT_STAGE_BODY_PROPORTIONS, headScale: 1.2 } }));
    expect(host.status).toHaveBeenLastCalledWith(["placement"], "failed");
    expect(host.registerRigBake).toHaveBeenLastCalledWith("placement", null);
    expect(f.clone).toHaveBeenCalledOnce();
    expect(screen.queryByTestId("clone-root")).toBeNull();
    host.view.rerender(host.element(source.root));
    await finish(b, restored);
    expect(host.status).toHaveBeenLastCalledWith(["placement"], "ready");
    expect(screen.getByTestId("clone-root").getAttribute("data-object-uuid")).toBe(restored.root.uuid);
    expect(source.sourceDisposed).not.toHaveBeenCalled();
  });

  it("정면 확인 중 가린 소품만 통과해 뒤쪽 물체와 인물을 선택하고 종료 시 소품 선택을 복원한다", async () => {
    const source = fixture(), clone = await actualClone(source.root), pending = Promise.withResolvers<StudioBg3dEditableThreeClone>();
    f.clone.mockReturnValue(pending.promise);
    const host = mount(source.root);
    await finish(pending, clone);
    const prop = host.registerRef.mock.calls.at(-1)?.[1];
    const front = clone.root.children[0];
    if (!prop || !(front instanceof THREE.Mesh)) throw new Error("소품 그룹과 메시가 필요합니다.");
    // DOM 대역에서는 인물과 손 소품의 실제 Three 계층을 직접 연결한다.
    const actor = new THREE.Group(), face = new THREE.Mesh(front.geometry, front.material), behind = new THREE.Mesh(front.geometry, front.material);
    face.position.x = 2;
    behind.position.z = -2;
    prop.add(clone.root);
    actor.add(face, prop);
    actor.updateMatrixWorld(true);
    behind.updateMatrixWorld(true);
    const pick = (x: number) => new THREE.Raycaster(new THREE.Vector3(x, 0, 3), new THREE.Vector3(0, 0, -1))
      .intersectObjects([actor, behind], true)[0]?.object;
    expect(pick(0.1)).toBe(front);
    host.view.rerender(host.element(source.root, { ignorePointer: true }));
    expect(pick(0.1)).toBe(behind);
    expect(pick(2.1)).toBe(face);
    expect(prop.visible).toBe(true);
    expect(clone.root.parent).toBe(prop);
    host.view.rerender(host.element(source.root));
    expect(prop.raycast).toBe(THREE.Group.prototype.raycast);
    expect(pick(0.1)).toBe(front);
    expect(f.clone).toHaveBeenCalledOnce();
    host.view.rerender(host.element(source.root, { ignorePointer: true }));
    host.view.unmount();
    expect(prop.raycast).toBe(THREE.Group.prototype.raycast);
  });

  it("선택한 복제본에만 선을 연결하고 숨김·선화·캡처·선택 해제·언마운트에서 제거한다", async () => {
    const source = fixture(), clone = await actualClone(source.root), pending = Promise.withResolvers<StudioBg3dEditableThreeClone>();
    f.clone.mockReturnValue(pending.promise);
    const host = mount(source.root);
    await finish(pending, clone);
    const scene = f.scene;
    if (!scene) throw new Error("검사용 장면이 없습니다.");
    scene.add(clone.root);
    releases.push(() => { clone.root.removeFromParent(); });
    const line = () => scene.getObjectByProperty("isLineSegments", true);
    expect(line()).toBeUndefined();
    for (const mode of [{ selected: true, hideSelectionOutline: true }, { selected: true, visible: false },
      { selected: true, lineArt: true }, { selected: true, capturing: true }, { selected: false }]) {
      host.view.rerender(host.element(source.root, { selected: true }));
      expect(line()?.userData.studioBg3dSelectionHighlightFor).toBe("placement");
      host.view.rerender(host.element(source.root, mode));
      expect(line()).toBeUndefined();
    }
    host.view.rerender(host.element(source.root, { selected: true }));
    expect(line()).toBeDefined();
    host.view.unmount();
    expect(line()).toBeUndefined();
    expect(f.clone).toHaveBeenCalledOnce();
    expect(source.geometryDisposed).not.toHaveBeenCalled();
  });

  it("실제 모델 컴포넌트의 표시 group을 등록하고 frame·캡처 카메라를 적용한 뒤 unmount에서 해제한다", async () => {
    const source = fixture(), clone = await actualClone(source.root), pending = Promise.withResolvers<StudioBg3dEditableThreeClone>();
    f.clone.mockReturnValue(pending.promise);
    const host = mount(source.root, "camera"); await finish(pending, clone);
    const display = [...f.groups].find(group => !group.matrixAutoUpdate);
    if (!display) throw new Error("실제 표시 방향 group이 등록되지 않았어요.");
    const camera = new THREE.PerspectiveCamera(); camera.position.set(4, 2, 6); camera.lookAt(0, 0, 0); camera.updateMatrixWorld(true);
    act(() => { f.frames.forEach(frame => frame({ clock: { elapsedTime: 1 }, camera, size: { width: 100, height: 100 } }, 0.1)); });
    const viewport = display.matrix.clone(); expect(viewport.equals(new THREE.Matrix4())).toBe(false);
    const scene = new THREE.Scene(); scene.add(display);
    const capture = new THREE.PerspectiveCamera(); capture.position.set(-4, 1, 2); capture.lookAt(0, 0, 0); capture.updateMatrixWorld(true);
    const restore = beginStudioBg3dBillboardCapture(scene, capture); expect(display.matrix.equals(viewport)).toBe(false);
    restore(); expect(display.matrix.equals(viewport)).toBe(true);
    host.view.unmount(); expect(display.matrixAutoUpdate).toBe(true); expect(display.matrix.equals(new THREE.Matrix4())).toBe(true);
    beginStudioBg3dBillboardCapture(scene, capture)(); expect(display.matrix.equals(new THREE.Matrix4())).toBe(true);
  });

  it("골격 animation이 없어도 매 frame delta를 instance 재질에만 전달하고 unmount하면 갱신·소유 자원을 정리한다", async () => {
    const source = fixture(), clone = await actualClone(source.root), sibling = await actualClone(source.root);
    const pending = Promise.withResolvers<StudioBg3dEditableThreeClone>(); f.clone.mockReturnValue(pending.promise);
    const host = mount(source.root); await waitFor(() => expect(f.clone).toHaveBeenCalledOnce()); await finish(pending, clone);
    expect(screen.getByTestId("clone-root").getAttribute("data-object-uuid")).toBe(clone.root.uuid);
    const current = body(clone), siblingBody = body(sibling);
    const sourceOffset = source.body.uniforms.uvAnimationScrollXOffset?.value;
    const siblingOffset = siblingBody.uniforms.uvAnimationScrollXOffset?.value;
    const state: FrameState = { clock: { elapsedTime: 1 }, camera: new THREE.PerspectiveCamera(), size: { width: 100, height: 100 } };
    const updateMatrix = vi.spyOn(THREE.Object3D.prototype, "updateWorldMatrix");
    const cloneMatrix = vi.spyOn(THREE.Matrix4.prototype, "clone");
    act(() => { f.frames.forEach((frame) => frame(state, .25)); });
    expect(updateMatrix).not.toHaveBeenCalled();
    expect(cloneMatrix).not.toHaveBeenCalled();
    expect(current.uniforms.uvAnimationScrollXOffset?.value).toBeCloseTo(.1);
    expect(source.body.uniforms.uvAnimationScrollXOffset?.value).toBe(sourceOffset);
    expect(siblingBody.uniforms.uvAnimationScrollXOffset?.value).toBe(siblingOffset);
    const disposed = vi.fn(); current.addEventListener("dispose", disposed); host.view.unmount();
    expect(f.frames.size).toBe(0); expect(disposed).toHaveBeenCalledOnce(); expect(source.sourceDisposed).not.toHaveBeenCalled(); expect(source.geometryDisposed).not.toHaveBeenCalled();
  });

  it("unmount 뒤 도착한 actual clone은 부착하거나 ready를 알리지 않고 instance 재질만 한 번 해제한다", async () => {
    const source = fixture(), clone = await actualClone(source.root), disposed = vi.fn(); body(clone).addEventListener("dispose", disposed);
    const pending = Promise.withResolvers<StudioBg3dEditableThreeClone>(); f.clone.mockReturnValue(pending.promise);
    const host = mount(source.root); await waitFor(() => expect(f.clone).toHaveBeenCalledOnce()); host.view.unmount(); await finish(pending, clone);
    expect(disposed).toHaveBeenCalledOnce(); expect(screen.queryByTestId("clone-root")).toBeNull();
    expect(host.status.mock.calls.some(([, phase]) => phase === "ready")).toBe(false);
    expect(source.sourceDisposed).not.toHaveBeenCalled(); expect(source.geometryDisposed).not.toHaveBeenCalled();
  });

  it("source 교체에서 늦은 A는 해제하고 B만 표시하며 B의 frame/update 수명을 유지한다", async () => {
    const a = fixture(), b = fixture(), cloneA = await actualClone(a.root), cloneB = await actualClone(b.root);
    const pendingA = Promise.withResolvers<StudioBg3dEditableThreeClone>(), pendingB = Promise.withResolvers<StudioBg3dEditableThreeClone>();
    f.clone.mockReturnValueOnce(pendingA.promise).mockReturnValueOnce(pendingB.promise);
    const disposedA = vi.fn(), disposedB = vi.fn(); body(cloneA).addEventListener("dispose", disposedA); body(cloneB).addEventListener("dispose", disposedB);
    const host = mount(a.root); await waitFor(() => expect(f.clone).toHaveBeenCalledOnce()); host.view.rerender(host.element(b.root));
    await waitFor(() => expect(f.clone).toHaveBeenCalledTimes(2)); await finish(pendingB, cloneB); await finish(pendingA, cloneA);
    expect(screen.getByTestId("clone-root").getAttribute("data-object-uuid")).toBe(cloneB.root.uuid);
    expect(disposedA).toHaveBeenCalledOnce(); expect(disposedB).not.toHaveBeenCalled();
    expect(a.sourceDisposed).not.toHaveBeenCalled(); expect(b.sourceDisposed).not.toHaveBeenCalled();
    host.view.unmount(); expect(disposedB).toHaveBeenCalledOnce();
  });

  it("같은 배치에서 배역 교체·실행 취소·다시 실행 시 이전 메시를 단 한 번도 렌더하지 않고 소품을 유지한다", async () => {
    const a = fixture(), b = fixture();
    const steps = await Promise.all([a, b, a, b].map(async (source) => {
      const clone = await actualClone(source.root), disposed = vi.fn();
      body(clone).addEventListener("dispose", disposed);
      return { source, clone, disposed, pending: Promise.withResolvers<StudioBg3dEditableThreeClone>() };
    }));
    for (const step of steps) f.clone.mockReturnValueOnce(step.pending.promise);
    const host = mount(a.root, undefined, <span data-testid="attached-prop" />);
    const prop = screen.getByTestId("attached-prop");
    for (const [index, step] of steps.entries()) {
      const previous = steps[index - 1];
      if (previous) {
        const apply = vi.spyOn(previous.clone, "applyMaterialOverride");
        f.rendered.clear();
        host.view.rerender(host.element(step.source.root, { modelId: step.source === a ? "model" : "other" }));
        expect(f.rendered.size).toBe(0);
        expect(apply).not.toHaveBeenCalled();
        expect(previous.disposed).toHaveBeenCalledOnce();
      }
      expect(screen.queryByTestId("clone-root")).toBeNull();
      expect(host.registerRigBake).toHaveBeenLastCalledWith("placement", null);
      expect(host.status).toHaveBeenLastCalledWith(["placement"], "pending");
      await finish(step.pending, step.clone);
      expect(screen.getByTestId("clone-root").getAttribute("data-object-uuid")).toBe(step.clone.root.uuid);
      expect(screen.getByTestId("attached-prop")).toBe(prop);
      expect(host.registerRigBake).toHaveBeenLastCalledWith("placement", expect.any(Function));
      expect(host.status).toHaveBeenLastCalledWith(["placement"], "ready");
    }
    host.view.unmount();
    expect(f.clone).toHaveBeenCalledTimes(steps.length);
    for (const step of steps) {
      expect(step.disposed).toHaveBeenCalledOnce();
      expect(step.source.sourceDisposed).not.toHaveBeenCalled();
      expect(step.source.geometryDisposed).not.toHaveBeenCalled();
    }
  });

  it("원본을 공유하는 다른 modelId도 새로 준비하고 실패한 배역을 되돌리면 복구한다", async () => {
    const a = fixture(), original = await actualClone(a.root), restored = await actualClone(a.root);
    const first = Promise.withResolvers<StudioBg3dEditableThreeClone>();
    const failed = Promise.withResolvers<StudioBg3dEditableThreeClone>();
    const undo = Promise.withResolvers<StudioBg3dEditableThreeClone>();
    f.clone.mockReturnValueOnce(first.promise).mockReturnValueOnce(failed.promise).mockReturnValueOnce(undo.promise);
    const host = mount(a.root);
    await finish(first, original);
    host.view.rerender(host.element(a.root, { modelId: "other" }));
    expect(screen.queryByTestId("clone-root")).toBeNull();
    expect(host.status).toHaveBeenLastCalledWith(["placement"], "pending");
    await act(async () => {
      failed.reject(new Error("복제 실패"));
      await expect(failed.promise).rejects.toThrow("복제 실패");
    });
    expect(host.status).toHaveBeenLastCalledWith(["placement"], "failed");
    host.view.rerender(host.element(undefined));
    expect(host.status).toHaveBeenLastCalledWith(["placement"], "pending");
    host.view.rerender(host.element(a.root));
    await finish(undo, restored);
    expect(screen.getByTestId("clone-root").getAttribute("data-object-uuid")).toBe(restored.root.uuid);
    expect(host.status).toHaveBeenLastCalledWith(["placement"], "ready");
  });

  it("복제가 끝나고 렌더에 반영되기 전 닫아도 미부착 재질을 회수한다", async () => {
    const source = fixture(), clone = await actualClone(source.root), disposed = vi.fn();
    body(clone).addEventListener("dispose", disposed);
    const pending = Promise.withResolvers<StudioBg3dEditableThreeClone>();
    f.clone.mockReturnValueOnce(pending.promise);
    const host = mount(source.root);
    await act(async () => {
      pending.resolve(clone);
      await pending.promise;
      host.view.unmount();
    });
    expect(disposed).toHaveBeenCalledOnce();
    expect(source.sourceDisposed).not.toHaveBeenCalled();
    expect(source.geometryDisposed).not.toHaveBeenCalled();
  });
});
