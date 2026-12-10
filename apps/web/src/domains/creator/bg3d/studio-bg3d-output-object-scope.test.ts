import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import { applyStudioBg3dOutputObjectScope, beginStudioBg3dOutputObjectScope, registerStudioBg3dOutputDependentObject,
  registerStudioBg3dOutputObject, registerStudioBg3dOutputObjectScope, StudioBg3dOutputScopeError } from "./studio-bg3d-output-object-scope";
import { hideStudioBg3dCaptureExcludedObjects, registerStudioBg3dCaptureExcludedObject } from "./studio-bg3d-capture-exclusion";
import { createStudioBg3dScopedTiledCapture, withStudioBg3dOutputObjectScope } from "./studio-bg3d-output-scope-capture";
import { recoverStudioBg3dCaptureOrRethrow, resolveStudioBg3dInsertFailureMessage } from "./studio-bg3d-fallback-raster";
import { STUDIO_BG3D_TILE_PROFILE } from "./studio-bg3d-tile-plan";
import type { StudioBg3dCapturedRaster, StudioBg3dCaptureRequest } from "./studio-bg3d-capture-adapter";

function fixture() {
  const scene = new THREE.Scene(), parent = new THREE.Group(), child = new THREE.Group(), other = new THREE.Group();
  const parentMesh = new THREE.Mesh(), childMesh = new THREE.Mesh(), otherMesh = new THREE.Mesh(), helper = new THREE.Mesh();
  parent.add(parentMesh, child); child.add(childMesh); other.add(otherMesh); scene.add(parent, other, helper);
  registerStudioBg3dOutputObject(parent, "parent"); registerStudioBg3dOutputObject(child, "child"); registerStudioBg3dOutputObject(other, "other");
  registerStudioBg3dCaptureExcludedObject(helper);
  const renderer = { shadowMap: { enabled: true, autoUpdate: false, needsUpdate: false } };
  return { scene, parent, child, other, parentMesh, childMesh, otherMesh, helper, renderer };
}
const request: StudioBg3dCaptureRequest = { width: 1, height: 1, background: { color: "#ffffff", alpha: 0 }, includeDepth: false };
const raster: StudioBg3dCapturedRaster = { width: 1, height: 1, rgba: new Uint8ClampedArray(4) };
const window = { fullWidth: 1, fullHeight: 1, x: 0, y: 0, width: 1, height: 1 };

describe("실제 렌더 객체의 이미지·LT 출력 범위", () => {
  it.each(["selected", "excluded"] as const)("%s는 부모의 하위 계층을 함께 처리하고 중첩 패스가 마지막에만 복원된다", (mode) => {
    const f = fixture(); f.otherMesh.visible = false;
    registerStudioBg3dOutputObjectScope(f.scene, { mode, nodeIds: ["parent"] });
    const scope = beginStudioBg3dOutputObjectScope(f.scene, f.renderer);
    const restore = hideStudioBg3dCaptureExcludedObjects(f.scene), nested = hideStudioBg3dCaptureExcludedObjects(f.scene);
    expect(f.parentMesh.visible).toBe(mode === "selected"); expect(f.childMesh.visible).toBe(mode === "selected");
    expect(f.otherMesh.visible).toBe(false); expect(f.helper.visible).toBe(false);
    expect(f.parent.visible).toBe(true); expect(f.child.visible).toBe(true);
    nested(); expect(f.helper.visible).toBe(false); restore();
    expect(f.parentMesh.visible).toBe(true); expect(f.childMesh.visible).toBe(true);
    expect(f.otherMesh.visible).toBe(false); expect(f.helper.visible).toBe(true);
    scope.assertCurrent(); scope.dispose();
  });

  it("자식 하나만 고르면 부모 변환은 보존하고 부모 표면과 형제 표면만 제외한다", () => {
    const f = fixture(); f.parent.position.set(2, 3, 4);
    registerStudioBg3dOutputObjectScope(f.scene, { mode: "selected", nodeIds: ["child"] });
    const scope = beginStudioBg3dOutputObjectScope(f.scene, f.renderer), restore = applyStudioBg3dOutputObjectScope(f.scene);
    expect(f.childMesh.visible).toBe(true); expect(f.parentMesh.visible).toBe(false); expect(f.otherMesh.visible).toBe(false);
    expect(f.parent.visible).toBe(true); expect(f.parent.position.toArray()).toEqual([2, 3, 4]);
    restore(); scope.dispose();
  });

  it("가져온 extras는 소유권이 아니며 숨긴 선택이나 사라진 선택은 빈 성공 이미지가 되지 않는다", () => {
    const f = fixture(); f.otherMesh.userData = { nodeId: "child", studioBg3dOutputObjectId: "child" };
    registerStudioBg3dOutputObjectScope(f.scene, { mode: "selected", nodeIds: ["child"] });
    const scope = beginStudioBg3dOutputObjectScope(f.scene, f.renderer), restore = applyStudioBg3dOutputObjectScope(f.scene);
    expect(f.otherMesh.visible).toBe(false); restore(); scope.dispose();
    const caps = new THREE.Mesh(); registerStudioBg3dOutputDependentObject(caps); f.scene.add(caps);
    f.parent.visible = false;
    expect(() => beginStudioBg3dOutputObjectScope(f.scene, f.renderer)).toThrow(/숨겨져/u);
    registerStudioBg3dOutputObjectScope(f.scene, { mode: "excluded", nodeIds: ["gone"] });
    expect(() => beginStudioBg3dOutputObjectScope(f.scene, f.renderer)).toThrow(/준비되지/u);
  });

  it.each(["settings", "identity", "parent", "visibility", "owner"] as const)("%s가 출력 중 바뀌면 다음 프레임을 섞지 않는다", (change) => {
    const f = fixture(); registerStudioBg3dOutputObjectScope(f.scene, { mode: "selected", nodeIds: ["parent"] });
    const scope = beginStudioBg3dOutputObjectScope(f.scene, f.renderer);
    if (change === "settings") registerStudioBg3dOutputObjectScope(f.scene, null);
    if (change === "identity") f.parent.add(new THREE.Mesh());
    if (change === "parent") f.other.add(f.child);
    if (change === "visibility") f.child.visible = false;
    if (change === "owner") registerStudioBg3dOutputObject(f.child, "changed");
    expect(scope.assertCurrent).toThrow(StudioBg3dOutputScopeError); scope.dispose();
  });

  it("현재 범위에서 파생한 단면 채움은 새 원본 객체로 오인하지 않고 계속 출력한다", () => {
    const f = fixture(); registerStudioBg3dOutputObjectScope(f.scene, { mode: "selected", nodeIds: ["child"] });
    const scope = beginStudioBg3dOutputObjectScope(f.scene, f.renderer), caps = new THREE.Group(), fill = new THREE.Mesh(); caps.add(fill);
    const unregister = registerStudioBg3dOutputDependentObject(caps); f.scene.add(caps);
    scope.assertCurrent(); const restore = applyStudioBg3dOutputObjectScope(f.scene); expect(fill.visible).toBe(true); restore();
    scope.assertCurrent(); f.scene.remove(caps); unregister(); scope.assertCurrent(); scope.dispose();
  });

  it("중복 캡처는 거부하고 일찍 정리된 lease의 옛 복원 콜백은 새 표시 상태를 덮지 않는다", () => {
    const f = fixture(); registerStudioBg3dOutputObjectScope(f.scene, { mode: "selected", nodeIds: ["child"] });
    const scope = beginStudioBg3dOutputObjectScope(f.scene, f.renderer), restore = applyStudioBg3dOutputObjectScope(f.scene);
    expect(() => beginStudioBg3dOutputObjectScope(f.scene, f.renderer)).toThrow(/다른/u);
    scope.dispose(); f.parentMesh.visible = false; restore(); expect(f.parentMesh.visible).toBe(false);
    const next = beginStudioBg3dOutputObjectScope(f.scene, f.renderer); next.dispose();
  });

  it("잘못 연결된 계층과 렌더 표면 안쪽의 개별 root는 부분 출력 대신 명시적으로 거부한다", () => {
    const f = fixture(); registerStudioBg3dOutputObjectScope(f.scene, { mode: "selected", nodeIds: ["child"] });
    f.parentMesh.add(f.child);
    expect(() => beginStudioBg3dOutputObjectScope(f.scene, f.renderer)).toThrow(/개별 출력/u);
    f.parent.add(f.child); f.parent.children.push(f.child);
    expect(() => beginStudioBg3dOutputObjectScope(f.scene, f.renderer)).toThrow(/계층/u);
  });
});

describe("출력 범위의 그림자 자원과 GPU fence", () => {
  function shadowFixture() {
    const f = fixture(), light = new THREE.DirectionalLight(), original = new THREE.WebGLRenderTarget(2, 2);
    light.shadow.map = original; light.shadow.autoUpdate = false; light.shadow.needsUpdate = false; f.scene.add(light);
    registerStudioBg3dOutputObjectScope(f.scene, { mode: "selected", nodeIds: ["child"] });
    return { ...f, light, original };
  }

  it("선택 출력은 뷰포트의 캐시된 shadow map을 다시 쓰지 않고 fence 뒤에 자기 target만 해제한다", async () => {
    const f = shadowFixture(), owned = new THREE.WebGLRenderTarget(1, 1), pass = new THREE.WebGLRenderTarget(1, 1);
    const disposeOriginal = vi.spyOn(f.original, "dispose"), disposeOwned = vi.spyOn(owned, "dispose"), disposePass = vi.spyOn(pass, "dispose");
    let finish: (() => void) | undefined;
    const fence = new Promise<void>((resolve) => { finish = resolve; });
    const pending = withStudioBg3dOutputObjectScope(f.scene, f.renderer, async () => {
      const restore = hideStudioBg3dCaptureExcludedObjects(f.scene);
      expect(f.light.shadow.map).toBeNull(); expect(f.renderer.shadowMap.autoUpdate).toBe(true);
      f.light.shadow.map = owned; f.light.shadow.mapPass = pass; restore();
      expect(f.light.shadow.map).toBe(f.original); expect(f.light.shadow.mapPass).toBeNull();
      expect(f.light.shadow.autoUpdate).toBe(false); expect(f.light.shadow.needsUpdate).toBe(false);
      expect(f.renderer.shadowMap.autoUpdate).toBe(false); expect(f.renderer.shadowMap.needsUpdate).toBe(false);
      const again = applyStudioBg3dOutputObjectScope(f.scene); expect(f.light.shadow.map).toBe(owned); again();
      await fence; return raster;
    });
    expect(disposeOwned).not.toHaveBeenCalled(); expect(disposeOriginal).not.toHaveBeenCalled(); finish?.();
    expect(await pending).toBe(raster); expect(disposeOwned).toHaveBeenCalledOnce(); expect(disposePass).toHaveBeenCalledOnce();
    expect(disposeOriginal).not.toHaveBeenCalled(); expect(f.light.shadow.map).toBe(f.original);
  });

  it("타일 취소도 진행 중인 readback을 기다리며 실패 후 lease와 private map을 해제한다", async () => {
    const f = shadowFixture(), owned = new THREE.WebGLRenderTarget(1, 1), disposeOwned = vi.spyOn(owned, "dispose");
    let finish: (() => void) | undefined, closed = false;
    const fence = new Promise<void>((resolve) => { finish = resolve; });
    const session = createStudioBg3dScopedTiledCapture(f.scene, f.renderer, () => ({ profile: STUDIO_BG3D_TILE_PROFILE,
      async capture() {
        const restore = applyStudioBg3dOutputObjectScope(f.scene); f.light.shadow.map = owned; restore();
        await fence; if (closed) throw new Error("cancelled"); return raster;
      }, dispose() { closed = true; } }));
    const pending = session.capture(request, window); session.dispose(); expect(disposeOwned).not.toHaveBeenCalled();
    const rejected = expect(pending).rejects.toThrow("cancelled"); finish?.(); await rejected;
    expect(disposeOwned).toHaveBeenCalledOnce(); expect(f.light.shadow.map).toBe(f.original);
    const next = beginStudioBg3dOutputObjectScope(f.scene, f.renderer); next.dispose();
  });

  it("타일 사이의 범위 변경과 생성 실패도 lease를 남기지 않는다", async () => {
    const f = fixture(); registerStudioBg3dOutputObjectScope(f.scene, { mode: "excluded", nodeIds: ["other"] });
    expect(() => createStudioBg3dScopedTiledCapture(f.scene, f.renderer, () => { throw new Error("admission"); })).toThrow("admission");
    const capture = vi.fn(async () => raster), dispose = vi.fn();
    const session = createStudioBg3dScopedTiledCapture(f.scene, f.renderer, () => ({ profile: STUDIO_BG3D_TILE_PROFILE, capture, dispose }));
    expect(await session.capture(request, window)).toBe(raster);
    registerStudioBg3dOutputObjectScope(f.scene, { mode: "selected", nodeIds: ["child"] });
    await expect(session.capture(request, window)).rejects.toThrow(StudioBg3dOutputScopeError);
    expect(capture).toHaveBeenCalledOnce(); expect(dispose).toHaveBeenCalledOnce();
    const next = beginStudioBg3dOutputObjectScope(f.scene, f.renderer); next.dispose();
  });

  it("선택 출력의 GPU 오류나 사라진 선택을 전체 뷰포트 이미지로 대신 저장하지 않는다", () => {
    const source = { viewportHost: null, ...request, aborted: false, sixPassLocked: false };
    const error = new StudioBg3dOutputScopeError("선택한 객체가 사라졌어요.");
    expect(() => recoverStudioBg3dCaptureOrRethrow(error, source)).toThrow(error);
    expect(resolveStudioBg3dInsertFailureMessage(error, "capture", false)).toBe(error.message);
    const gpu = new Error("readback failed");
    expect(() => recoverStudioBg3dCaptureOrRethrow(gpu, { ...source, objectScopeLocked: true })).toThrow(gpu);
  });
});
