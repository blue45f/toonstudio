import { Box3, Group, OrthographicCamera, PerspectiveCamera, Vector3 } from "three";
import { afterEach, describe, expect, it, vi } from "vitest";

import { importedRigSkinVertex } from "../imported-rig/studio-mannequin-imported-rig-test-fixture";
import { withStudioMannequinCaptureAppearance } from "../imported-rig/studio-mannequin-scene-image-capture";
import { readStudioMannequinHandBounds } from "./studio-mannequin-hand-bounds";
import { combineStudioMannequinHandPixels, createStudioMannequinCaptureViewport, createStudioMannequinReferenceBundleCapture, studioMannequinHandCamera } from "./studio-mannequin-reference-bundle";
import { importedPerspectiveFixture, proceduralPerspectiveFixture } from "./studio-mannequin-perspective-test-fixture";

const cleanups: (() => void)[] = [];
afterEach(() => { for (const cleanup of cleanups.splice(0).reverse()) cleanup(); });
const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==";
const captured = { pngDataUrl: PNG, width: 32, height: 24 };
function deferred<T>() {
  let resolve: ((value: T) => void) | undefined;
  const promise = new Promise<T>(accept => { resolve = accept; });
  return { promise, resolve(value: T) { if (!resolve) throw new Error("Deferred result is not initialized"); resolve(value); } };
}
function bundleFixture() {
  const camera = new PerspectiveCamera(45, 1, 0.1, 50); camera.position.set(0, 1, 3); camera.lookAt(0, 1, 0);
  const bounds = new Box3(new Vector3(-0.05, 0.9, -0.04), new Vector3(0.05, 1.1, 0.04));
  let signature = "pose-a", unavailable = false;
  type BundleInput = Parameters<typeof createStudioMannequinReferenceBundleCapture>[0];
  const capturePrimary = vi.fn<BundleInput["capturePrimary"]>().mockResolvedValue(captured);
  const capturePixels = vi.fn<BundleInput["capturePixels"]>().mockImplementation((_camera, size) => new Uint8ClampedArray(size.width * size.height * 4));
  const encode = vi.fn<BundleInput["encode"]>().mockResolvedValue(PNG);
  const getHandCaptureBounds = vi.fn<(side: "left" | "right") => Box3 | null>().mockImplementation(() => bounds.clone());
  const capture = createStudioMannequinReferenceBundleCapture({
    prepare: vi.fn(), getFigure: () => ({ getHandCaptureBounds }), getCamera: () => camera, signature: () => signature,
    unavailable: () => unavailable, capturePrimary, capturePixels, encode, timeoutMs: 20_000,
  });
  return { capture, capturePrimary, capturePixels, encode, getHandCaptureBounds, change: () => { signature = "pose-b"; }, remove: () => { unavailable = true; } };
}

describe("실제 손 geometry의 확대 참조", () => {
  it("절차 손은 서로 다른 실제 경계이고 가져온 손은 skin 변형을 반영하며 없는 손은 거절한다", () => {
    const p = proceduralPerspectiveFixture(); cleanups.push(p.dispose);
    const left = p.figure.getHandCaptureBounds?.("left"), right = p.figure.getHandCaptureBounds?.("right");
    if (!left || !right) throw new Error("Both procedural hands must have geometry");
    expect(left.getSize(new Vector3()).length()).toBeGreaterThan(0);
    expect(left.getCenter(new Vector3()).distanceTo(right.getCenter(new Vector3()))).toBeGreaterThan(0.1);
    const f = importedPerspectiveFixture(); cleanups.push(f.dispose);
    const hand = f.skin.bones.get("leftHand"); if (!hand) throw new Error("Missing mapped hand");
    const before = Array.from(f.skin.mesh.geometry.getAttribute("position").array);
    const expected = new Box3().setFromPoints([0, 1, 2].map(index => importedRigSkinVertex(f.skin.mesh, index)));
    expect(readStudioMannequinHandBounds([f.skin.mesh], hand)?.min.distanceTo(expected.min)).toBeLessThan(1e-6);
    expect(readStudioMannequinHandBounds([f.skin.mesh], hand)?.max.distanceTo(expected.max)).toBeLessThan(1e-6);
    expect(f.figure.getHandCaptureBounds?.("right")).toBeNull();
    f.skin.mesh.visible = false;
    expect(readStudioMannequinHandBounds([f.skin.mesh], hand)).toBeNull();
    expect(Array.from(f.skin.mesh.geometry.getAttribute("position").array)).toEqual(before);
  });

  it("불완전한 skin 가중치를 손 경계로 추정하지 않는다", () => {
    const f = importedPerspectiveFixture(); cleanups.push(f.dispose);
    f.skin.mesh.geometry.getAttribute("skinWeight").setX(0, 0.2);
    expect(() => f.figure.getHandCaptureBounds?.("left")).toThrow(/weight/u);
  });

  it("원근·직교 손 카메라는 실제 경계를 담고 주 카메라의 위치와 투영은 바꾸지 않는다", () => {
    const bounds = new Box3(new Vector3(-0.1, 1, -0.03), new Vector3(0.1, 1.25, 0.04));
    for (const source of [new PerspectiveCamera(45, 1.5, 0.01, 100), new OrthographicCamera(-2, 2, 2, -2, 0.01, 100)]) {
      source.position.set(2, 1.5, 3); source.lookAt(0, 1, 0); source.updateMatrixWorld(true);
      const before = [source.position.toArray(), source.quaternion.toArray(), source.projectionMatrix.toArray()];
      const closeup = studioMannequinHandCamera(source, bounds);
      for (const x of [bounds.min.x, bounds.max.x]) for (const y of [bounds.min.y, bounds.max.y]) for (const z of [bounds.min.z, bounds.max.z]) {
        const point = new Vector3(x, y, z).project(closeup);
        expect(Math.abs(point.x)).toBeLessThanOrEqual(1); expect(Math.abs(point.y)).toBeLessThanOrEqual(1);
        expect(Math.abs(point.z)).toBeLessThanOrEqual(1);
      }
      expect([source.position.toArray(), source.quaternion.toArray(), source.projectionMatrix.toArray()]).toEqual(before);
    }
  });

  it("좌우 RGBA 행을 섞지 않고 왼손은 왼쪽·오른손은 오른쪽에 배치한다", () => {
    const left = new Uint8ClampedArray([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16]);
    const right = new Uint8ClampedArray(left.map(value => value + 20));
    const result = combineStudioMannequinHandPixels(left, right, 2);
    expect(Array.from(result)).toEqual([...left.slice(0, 8), ...right.slice(0, 8), ...left.slice(8), ...right.slice(8)]);
    expect(() => combineStudioMannequinHandPixels(left, right, 3)).toThrow();
  });

  it("primary와 두 손의 픽셀을 첫 await 전에 읽고 1024×512 PNG 한 장으로 만든다", async () => {
    const f = bundleFixture(), pending = deferred<typeof captured>();
    f.capturePrimary.mockImplementation(() => pending.promise);
    const task = f.capture(1, "composition");
    expect(f.capturePrimary).toHaveBeenCalledOnce(); expect(f.capturePixels).toHaveBeenCalledTimes(2); expect(f.encode).toHaveBeenCalledOnce();
    expect(f.encode).toHaveBeenCalledWith(expect.any(Uint8ClampedArray), { width: 1024, height: 512 }, expect.objectContaining({ signal: expect.any(AbortSignal) }));
    pending.resolve(captured);
    expect(await task).toEqual({ primary: captured, hands: { pngDataUrl: PNG, width: 1024, height: 512 } });
  });

  it("손 캡처 중 안내 영역이 바뀌면 인코딩 후 최종 화면 크기만 적용한다", async () => {
    const f = bundleFixture();
    const resize = vi.fn();
    const viewport = createStudioMannequinCaptureViewport(f.capture, resize);
    const first = deferred<string>();
    const second = deferred<string>();
    f.encode.mockImplementationOnce(() => first.promise).mockImplementationOnce(() => second.promise);
    const a = viewport.captureReferenceBundle(1, "composition");
    const b = viewport.captureReferenceBundle(1, "composition");
    viewport.resize(357, 302);
    first.resolve(PNG);
    await a;
    viewport.resize(357, 299);
    expect(resize).not.toHaveBeenCalled();
    second.resolve(PNG);
    await b;
    expect(resize.mock.calls).toEqual([[357, 299]]);
    viewport.resize(812, 350);
    expect(resize).toHaveBeenLastCalledWith(812, 350);
  });

  it("참조 인코딩을 취소해도 다음 화면 크기를 반영한다", async () => {
    const f = bundleFixture();
    const resize = vi.fn();
    const viewport = createStudioMannequinCaptureViewport(f.capture, resize);
    const controller = new AbortController();
    const task = viewport.captureReferenceBundle(1, "composition", { signal: controller.signal });
    viewport.resize(357, 299);
    controller.abort();
    await expect(task).rejects.toMatchObject({ name: "AbortError" });
    expect(resize.mock.calls).toEqual([[357, 299]]);
  });

  for (const change of ["pose", "abort", "dispose"] as const) {
    it("인코딩 중 " + change + " 변경은 두 참조를 함께 거절한다", async () => {
      const f = bundleFixture(), pending = deferred<string>(), controller = new AbortController();
      f.encode.mockImplementation(() => pending.promise);
      const task = f.capture(1, "composition", { signal: controller.signal });
      const assertion = expect(task).rejects.toMatchObject({ name: "AbortError" });
      if (change === "pose") f.change(); else if (change === "abort") controller.abort(); else f.remove();
      pending.resolve(PNG);
      await assertion;
    });
  }

  it("한 손이 없거나 GPU 읽기가 실패하면 빈 참조를 만들지 않고 다른 인코더도 취소한다", async () => {
    const f = bundleFixture();
    f.getHandCaptureBounds.mockImplementation(side => side === "left" ? new Box3(new Vector3(), new Vector3(1, 1, 1)) : null);
    await expect(f.capture(1, "composition")).rejects.toThrow(/Both hands/u);
    expect(f.capturePrimary).not.toHaveBeenCalled();
    const g = bundleFixture();
    g.capturePixels.mockImplementation(() => { throw new Error("context lost"); });
    await expect(g.capture(1, "composition")).rejects.toThrow("context lost");
    const signal = g.capturePrimary.mock.calls[0]?.[2]?.signal;
    expect(signal?.aborted).toBe(true);
  });

  it("픽셀 읽기 예외에서도 선택·가이드·핸들을 원래 상태로 복원한다", () => {
    const helpers = new Group(), rangeArcGroup = new Group(); helpers.visible = false; rangeArcGroup.visible = true;
    const setHandlesVisible = vi.fn(), setCaptureHidden = vi.fn(), applyHandleVisibility = vi.fn(), applySelectionTint = vi.fn();
    const context: Parameters<typeof withStudioMannequinCaptureAppearance>[0] = { selectedJointId: "leftHand", helpers, rangeArcGroup, proOverlays: { setCaptureHidden },
      allFigures: () => [{ setHandlesVisible }], applyHandleVisibility, applySelectionTint, invalidate: vi.fn() };
    expect(() => withStudioMannequinCaptureAppearance(context, () => {
      expect(context.selectedJointId).toBeNull(); expect(helpers.visible).toBe(false); expect(rangeArcGroup.visible).toBe(false);
      throw new Error("GPU read failed");
    })).toThrow("GPU read failed");
    expect(context.selectedJointId).toBe("leftHand"); expect(helpers.visible).toBe(false); expect(rangeArcGroup.visible).toBe(true);
    expect(setCaptureHidden.mock.calls.map(args => args[0])).toEqual([true, false]);
    expect(setHandlesVisible).toHaveBeenCalledWith(false); expect(applyHandleVisibility).toHaveBeenCalledOnce();
  });
});
