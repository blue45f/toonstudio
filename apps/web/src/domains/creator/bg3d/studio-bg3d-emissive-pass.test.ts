import * as THREE from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import { hideStudioBg3dCaptureExcludedObjects, registerStudioBg3dCaptureExcludedObject } from "./studio-bg3d-capture-exclusion";
import { beginStudioBg3dOutputObjectScope, registerStudioBg3dOutputObject, registerStudioBg3dOutputObjectScope } from "./studio-bg3d-output-object-scope";
import { createStudioBg3dEmissivePass } from "./studio-bg3d-emissive-pass";

function fixture() {
  const originalTarget = new THREE.WebGLRenderTarget(4, 3);
  let target: THREE.WebGLRenderTarget | null = originalTarget, face = 2, mip = 3;
  let viewport = new THREE.Vector4(1, 2, 3, 4), scissor = new THREE.Vector4(5, 6, 7, 8), scissorTest = true;
  let clear = new THREE.Color("#123456"), alpha = 0.3;
  const context = { isContextLost: vi.fn(() => false) };
  const renderer = {
    autoClear: false, xr: { enabled: true }, shadowMap: { autoUpdate: true, needsUpdate: true },
    debug: { checkShaderErrors: false, onShaderError: vi.fn() },
    getRenderTarget: () => target, getActiveCubeFace: () => face, getActiveMipmapLevel: () => mip,
    setRenderTarget: (next: THREE.WebGLRenderTarget | null, nextFace = 0, nextMip = 0) => { target = next; face = nextFace; mip = nextMip; },
    getViewport: (out: THREE.Vector4) => out.copy(viewport), getScissor: (out: THREE.Vector4) => out.copy(scissor),
    setViewport: (next: THREE.Vector4) => { viewport = next.clone(); }, setScissor: (next: THREE.Vector4) => { scissor = next.clone(); },
    getScissorTest: () => scissorTest, setScissorTest: (next: boolean) => { scissorTest = next; },
    getClearColor: (out: THREE.Color) => out.copy(clear), getClearAlpha: () => alpha,
    setClearColor: (next: THREE.Color | number, nextAlpha = 1) => { clear = new THREE.Color(next); alpha = nextAlpha; },
    clear: vi.fn(), render: vi.fn(), getContext: () => context,
  } as unknown as THREE.WebGLRenderer;
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera();
  scene.background = new THREE.Color("#aabbcc"); scene.fog = new THREE.FogExp2("#fedcba", 0.7);
  const material = new THREE.MeshStandardMaterial({ emissive: "#ee5500", emissiveIntensity: 2 });
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(), material); scene.add(mesh);
  const background = scene.background, fog = scene.fog, onShaderError = renderer.debug.onShaderError;
  const pass = createStudioBg3dEmissivePass(8, 6, THREE.HalfFloatType, 4);
  const expectRestored = () => {
    expect({ target, face, mip, viewport, scissor, scissorTest, clear, alpha }).toEqual({
      target: originalTarget, face: 2, mip: 3, viewport: new THREE.Vector4(1, 2, 3, 4),
      scissor: new THREE.Vector4(5, 6, 7, 8), scissorTest: true, clear: new THREE.Color("#123456"), alpha: 0.3,
    });
    expect(renderer.autoClear).toBe(false); expect(renderer.xr.enabled).toBe(true);
    expect(renderer.shadowMap.autoUpdate).toBe(true); expect(renderer.shadowMap.needsUpdate).toBe(true);
    expect(renderer.debug.checkShaderErrors).toBe(false); expect(renderer.debug.onShaderError).toBe(onShaderError);
    expect(mesh.material).toBe(material); expect(scene.background).toBe(background); expect(scene.fog).toBe(fog);
  };
  const dispose = () => { pass.dispose(); originalTarget.dispose(); mesh.geometry.dispose(); material.dispose(); };
  return { pass, renderer, scene, camera, mesh, material, context, expectRestored, dispose };
}

afterEach(() => vi.restoreAllMocks());

describe("발광 에너지 전용 장면 패스", () => {
  it("표준 재질과 검정 fog를 임시로 제출한 뒤 모든 렌더 상태와 원본 신원을 복원한다", () => {
    const f = fixture();
    const originalFog = f.scene.fog;
    let temporary: THREE.Material | undefined;
    vi.mocked(f.renderer.render).mockImplementation((scene, camera) => {
      expect(scene).toBe(f.scene); expect(camera).toBe(f.camera);
      temporary = f.mesh.material;
      expect(temporary).not.toBe(f.material); expect(f.mesh.visible).toBe(true);
      expect(f.scene.background).toBeNull(); expect(f.scene.fog).not.toBe(originalFog);
      expect(f.scene.fog?.color.getHex()).toBe(0); expect(originalFog?.color.getHex()).toBe(0xfedcba);
      expect(f.renderer.shadowMap.autoUpdate).toBe(false); expect(f.renderer.shadowMap.needsUpdate).toBe(false);
      expect(f.renderer.xr.enabled).toBe(false); expect(f.renderer.autoClear).toBe(true);
      expect(f.renderer.getClearAlpha()).toBe(0);
    });
    const target = f.pass.render(f.renderer, f.scene, f.camera);
    expect(target.width).toBe(8); expect(target.height).toBe(6); expect(target.samples).toBe(4);
    expect(target.texture.type).toBe(THREE.HalfFloatType); expect(target.texture.colorSpace).toBe(THREE.NoColorSpace);
    expect(target.depthBuffer).toBe(true); f.expectRestored();
    if (!temporary) throw new Error("임시 발광 재질 누락");
    const disposeClone = vi.spyOn(temporary, "dispose");
    const disposeSource = vi.spyOn(f.material, "dispose");
    f.pass.dispose(); f.pass.dispose();
    expect(disposeClone).toHaveBeenCalledOnce(); expect(disposeSource).not.toHaveBeenCalled();
    f.dispose();
  });

  it.each(["draw", "compile", "context"] as const)("%s 실패를 숨기지 않고 임시 재질과 렌더 상태를 복원한다", (failure) => {
    const f = fixture();
    const helper = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
    registerStudioBg3dCaptureExcludedObject(helper); f.scene.add(helper);
    let temporary: THREE.Material | undefined;
    vi.mocked(f.renderer.render).mockImplementation(() => {
      temporary = f.mesh.material; expect(helper.visible).toBe(false);
      if (failure === "draw") throw new Error("발광 draw 실패");
      if (failure === "compile" && f.renderer.debug.onShaderError) Reflect.apply(f.renderer.debug.onShaderError, f.renderer.debug, []);
      if (failure === "context") f.context.isContextLost.mockReturnValue(true);
    });
    expect(() => f.pass.render(f.renderer, f.scene, f.camera)).toThrow(/발광/u);
    expect(helper.visible).toBe(true); f.expectRestored();
    if (!temporary) throw new Error("임시 발광 재질 누락");
    const disposeClone = vi.spyOn(temporary, "dispose");
    expect(disposeClone).not.toHaveBeenCalled();
    f.pass.dispose(); expect(disposeClone).toHaveBeenCalledOnce();
    f.dispose(); helper.geometry.dispose(); helper.material.dispose();
  });

  it("라이브 패스는 출력 선택 범위를 적용하지 않고 helper만 제외한다", () => {
    const f = fixture(), hidden = new THREE.Object3D(); hidden.visible = false;
    const helper = new THREE.Object3D(); registerStudioBg3dCaptureExcludedObject(helper); f.scene.add(helper, hidden);
    const other = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial()); f.scene.add(other);
    registerStudioBg3dOutputObject(f.mesh, "a");
    registerStudioBg3dOutputObject(other, "b");
    const registration = registerStudioBg3dOutputObjectScope(f.scene, { mode: "selected", nodeIds: ["a"] });
    const lease = beginStudioBg3dOutputObjectScope(f.scene, f.renderer);
    vi.mocked(f.renderer.render).mockImplementation(() => {
      expect(helper.visible).toBe(false); expect(hidden.visible).toBe(false);
      expect(other.visible).toBe(true); expect(other.layers.mask).toBe(1);
    });
    f.pass.render(f.renderer, f.scene, f.camera);
    expect(helper.visible).toBe(true); expect(hidden.visible).toBe(false);
    lease.dispose(); registration.dispose(); f.dispose(); other.geometry.dispose(); other.material.dispose();
  });

  it("중첩 캡처는 바깥 선택 범위와 원래 숨긴 helper를 유지한다", () => {
    const f = fixture(), helper = new THREE.Object3D(), hidden = new THREE.Object3D();
    const other = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.ShaderMaterial());
    hidden.visible = false;
    registerStudioBg3dCaptureExcludedObject(helper);
    registerStudioBg3dCaptureExcludedObject(hidden);
    f.scene.add(helper, hidden, other);
    registerStudioBg3dOutputObject(f.mesh, "a");
    registerStudioBg3dOutputObject(other, "b");
    const registration = registerStudioBg3dOutputObjectScope(f.scene, { mode: "selected", nodeIds: ["a"] });
    const lease = beginStudioBg3dOutputObjectScope(f.scene, f.renderer);
    const restoreOuter = hideStudioBg3dCaptureExcludedObjects(f.scene);
    vi.mocked(f.renderer.render).mockImplementation(() => {
      expect(f.mesh.material).not.toBe(f.material);
      expect(other.visible).toBe(false);
      expect(helper.visible).toBe(false);
      expect(hidden.visible).toBe(false);
    });
    f.pass.render(f.renderer, f.scene, f.camera);
    expect(other.visible).toBe(false); expect(helper.visible).toBe(false);
    restoreOuter(); lease.assertCurrent();
    expect(other.visible).toBe(true); expect(helper.visible).toBe(true); expect(hidden.visible).toBe(false);
    lease.dispose(); registration.dispose(); f.dispose(); other.geometry.dispose(); other.material.dispose();
  });

  it("일반 Basic 단면 채움도 검정 가림면으로 남기고 사용 불가 재질은 원본으로 되돌려 거절한다", () => {
    const f = fixture();
    const cap = new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
    cap.name = "section-fill"; f.scene.add(cap);
    const source = cap.material;
    vi.mocked(f.renderer.render).mockImplementation(() => {
      expect(cap.visible).toBe(true); expect(cap.material).not.toBe(source); expect(cap.material.side).toBe(THREE.DoubleSide);
    });
    f.pass.render(f.renderer, f.scene, f.camera); expect(cap.material).toBe(source);
    const unsupported = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.ShaderMaterial()); f.scene.add(unsupported);
    expect(() => f.pass.render(f.renderer, f.scene, f.camera)).toThrow(/분리할 수 없는/u);
    f.expectRestored(); expect(cap.material).toBe(source);
    f.dispose(); cap.geometry.dispose(); source.dispose(); unsupported.geometry.dispose(); unsupported.material.dispose();
  });
});
