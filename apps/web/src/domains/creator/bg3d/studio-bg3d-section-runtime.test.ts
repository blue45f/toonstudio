// @vitest-environment jsdom
import * as THREE from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createStudioBg3dSectionPlane } from "../contracts/studio-bg3d-section-planes";
import { mountStudioBg3dSectionRuntime } from "./studio-bg3d-section-runtime";
import { prepareStudioBg3dSectionCapsForCapture, assertStudioBg3dSectionCaptureSupported, StudioBg3dSectionCaptureError } from "./studio-bg3d-section-capture";
import { beginStudioBg3dOutputObjectScope, registerStudioBg3dOutputObject, registerStudioBg3dOutputObjectScope } from "./studio-bg3d-output-object-scope";
import { createStudioBg3dThreeSixPassSceneGuard } from "./studio-bg3d-three-six-pass-scene-current";
import { createStudioBg3dThreeWebglCaptureAdapter } from "./studio-bg3d-three-webgl-capture";
import { captureStudioBg3dThreeDepth } from "./studio-bg3d-lt-three-depth";
import { captureStudioBg3dThreeNormals } from "./studio-bg3d-three-normal-capture";
import { recoverStudioBg3dCaptureOrRethrow } from "./studio-bg3d-fallback-raster";

// GPU 입출력만 대체한다. 실제 Three Scene·기하·cap·재질·OutputPass·capture 어댑터를 실행한다.
vi.mock("three", async (original) => {
  const three = await original<typeof import("three")>();
  class Renderer {
    isWebGLRenderer = true; domElement = document.createElement("canvas"); autoClear = false; clippingPlanes: THREE.Plane[] = []; localClippingEnabled = false;
    outputColorSpace = three.SRGBColorSpace; toneMapping = three.NoToneMapping; toneMappingExposure = 1;
    xr = { enabled: true, isPresenting: false }; shadowMap = { enabled: true, autoUpdate: false, needsUpdate: false, type: three.PCFShadowMap };
    capabilities = { isWebGL2: true, maxSamples: 4, maxTextureSize: 4096, logarithmicDepthBuffer: false, reversedDepthBuffer: false };
    extensions = { has: vi.fn(() => true) };
    private target: THREE.WebGLRenderTarget | null = null; private cube = 0; private mip = 0;
    private viewport = new three.Vector4(1, 2, 16, 8); private scissor = new three.Vector4(2, 3, 12, 6); private scissorTest = true;
    private color = new three.Color("white"); private alpha = 0.25;
    getContextAttributes = () => ({ antialias: true, premultipliedAlpha: true });
    getRenderTarget = () => this.target; getActiveCubeFace = () => this.cube; getActiveMipmapLevel = () => this.mip;
    getViewport = (target: THREE.Vector4) => target.copy(this.viewport); getScissor = (target: THREE.Vector4) => target.copy(this.scissor); getScissorTest = () => this.scissorTest;
    getClearColor = (target: THREE.Color) => target.copy(this.color); getClearAlpha = () => this.alpha;
    setRenderTarget = (target: THREE.WebGLRenderTarget | null, cube = 0, mip = 0) => { this.target = target; this.cube = cube; this.mip = mip; };
    setViewport = (value: THREE.Vector4) => { this.viewport.copy(value); }; setScissor = (value: THREE.Vector4) => { this.scissor.copy(value); }; setScissorTest = (value: boolean) => { this.scissorTest = value; };
    setClearColor = (value: THREE.ColorRepresentation, alpha = this.alpha) => { this.color.set(value); this.alpha = alpha; };
    clear = vi.fn(); render = vi.fn((_scene: THREE.Object3D, _camera: THREE.Camera) => {});
    readRenderTargetPixelsAsync = vi.fn((_target: THREE.WebGLRenderTarget, _x: number, _y: number, _width: number, _height: number, output: THREE.TypedArray) => Promise.resolve(output));
  }
  return { ...three, WebGLRenderer: Renderer };
});
vi.mock("./studio-bg3d-lt-three-depth", () => ({ captureStudioBg3dThreeDepth: vi.fn() }));
vi.mock("./studio-bg3d-three-normal-capture", () => ({ captureStudioBg3dThreeNormals: vi.fn() }));

const PLANE = createStudioBg3dSectionPlane("cut", "단면", [0, 0, 0], [0, -1, 0]);
const release: (() => void)[] = [];
function fixture() {
  const renderer = new THREE.WebGLRenderer(), scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(50, 2, 0.1, 100);
  const a = new THREE.Mesh<THREE.BufferGeometry, THREE.Material>(new THREE.BoxGeometry(2, 2, 2), new THREE.MeshStandardMaterial()), b = a.clone(); b.geometry = a.geometry.clone(); b.position.x = 5;
  scene.add(a, b); registerStudioBg3dOutputObject(a, "a"); registerStudioBg3dOutputObject(b, "b");
  const original = renderer.render, status = vi.fn(), runtime = mountStudioBg3dSectionRuntime(scene, renderer, [PLANE], status); release.push(() => runtime.dispose());
  return { renderer, original, scene, camera, a, b, status, runtime };
}
function visibleCaps(scene: THREE.Scene): THREE.Mesh[] {
  const output: THREE.Mesh[] = []; scene.traverseVisible((object) => { if (object instanceof THREE.Mesh && object.name === PLANE.name) output.push(object); }); return output;
}
function renderedState(renderer: THREE.WebGLRenderer) {
  return { clipping: renderer.clippingPlanes, target: renderer.getRenderTarget(), viewport: renderer.getViewport(new THREE.Vector4()), scissor: renderer.getScissor(new THREE.Vector4()),
    scissorTest: renderer.getScissorTest(), clear: renderer.getClearColor(new THREE.Color()), alpha: renderer.getClearAlpha(), autoClear: renderer.autoClear, xr: renderer.xr.enabled };
}
afterEach(() => { while (release.length) release.pop()?.(); vi.restoreAllMocks(); vi.mocked(captureStudioBg3dThreeDepth).mockReset(); vi.mocked(captureStudioBg3dThreeNormals).mockReset(); });

describe("단면 runtime·범위 선택·출력 복원", () => {
  it("기즈모 미리보기는 화면만 바꾸며 정본 캡처 영수증으로 승인하지 않는다", () => {
    const f = fixture(), next = mountStudioBg3dSectionRuntime(f.scene, f.renderer, [{ ...PLANE, origin: [0, 0.5, 0] }], vi.fn(), { transient: true }); release.push(next.dispose);
    expect(next.isApplied()).toBe(false); expect(() => prepareStudioBg3dSectionCapsForCapture(f.scene)).toThrow(/조작/u);
    f.renderer.render(f.scene, f.camera); expect(visibleCaps(f.scene).length).toBeGreaterThan(0);
    const restored = mountStudioBg3dSectionRuntime(f.scene, f.renderer, [PLANE], vi.fn()); release.push(restored.dispose);
    expect(restored.isApplied()).toBe(true); const restore = prepareStudioBg3dSectionCapsForCapture(f.scene); restore();
  });
  it("뷰포트에서 보이는 실제 cap을 만들며 plane array와 실패 뒤 렌더 상태를 복원한다", () => {
    const f = fixture(), before = f.renderer.clippingPlanes, cap = visibleCaps(f.scene)[0];
    expect(f.status).toHaveBeenLastCalledWith(expect.objectContaining({ active: 1, area: 8, skippedMeshes: 0, error: false })); expect(cap?.geometry.getAttribute("position").count).toBeGreaterThan(0);
    vi.mocked(f.original).mockImplementation(() => { expect(f.renderer.clippingPlanes).toHaveLength(1); throw Error("GPU draw 실패"); });
    expect(() => f.renderer.render(f.scene, f.camera)).toThrow("GPU draw 실패"); expect(f.renderer.clippingPlanes).toBe(before);
  });
  it("선택된 메시만 채우고 임시 depth 재질 draw 동안 재계산하지 않으며 역순 복원한다", () => {
    const f = fixture(), viewport = visibleCaps(f.scene)[0];
    const setting = registerStudioBg3dOutputObjectScope(f.scene, { mode: "selected", nodeIds: ["a"] }); release.push(setting.dispose);
    const scope = beginStudioBg3dOutputObjectScope(f.scene, f.renderer), restoreScope = scope.apply(), restoreCaps = prepareStudioBg3dSectionCapsForCapture(f.scene);
    const captured = visibleCaps(f.scene)[0]; expect(captured).not.toBe(viewport); expect(f.b.visible).toBe(false);
    if (!captured) throw Error("선택한 메시의 채움 없음");
    captured.geometry.computeBoundingBox();
    expect(captured.geometry.boundingBox?.min.x).toBeCloseTo(-1); expect(captured.geometry.boundingBox?.max.x).toBeCloseTo(1);
    const positions = captured.geometry.getAttribute("position"); let area = 0;
    for (let i = 0; i < positions.count; i += 3) {
      const a = new THREE.Vector3().fromBufferAttribute(positions, i), b = new THREE.Vector3().fromBufferAttribute(positions, i + 1), c = new THREE.Vector3().fromBufferAttribute(positions, i + 2);
      area += b.sub(a).cross(c.sub(a)).length() / 2;
    }
    expect(area).toBeCloseTo(4);
    const material = f.a.material; f.a.material = new THREE.MeshDepthMaterial(); f.scene.overrideMaterial = f.a.material;
    f.renderer.render(f.scene, f.camera); expect(visibleCaps(f.scene)[0]).toBe(captured);
    f.a.material.dispose(); f.a.material = material; f.scene.overrideMaterial = null;
    restoreCaps(); restoreScope(); scope.assertCurrent(); scope.dispose();
    expect(f.b.visible).toBe(true); expect(visibleCaps(f.scene)[0]).toBe(viewport);
  });
  it("반복 6패스·타일 제출은 동일 cap 객체를 사용해 scene guard를 유지하고 소유 자원을 해제한다", () => {
    const f = fixture(), firstRestore = prepareStudioBg3dSectionCapsForCapture(f.scene), cap = visibleCaps(f.scene)[0]; if (!cap) throw Error("cap 없음");
    const guard = createStudioBg3dThreeSixPassSceneGuard(f.scene, f.renderer), dispose = vi.spyOn(cap.geometry, "dispose"); firstRestore();
    for (let i = 0; i < 3; i += 1) { const restore = prepareStudioBg3dSectionCapsForCapture(f.scene); expect(visibleCaps(f.scene)[0]).toBe(cap); guard(); restore(); }
    expect(dispose).not.toHaveBeenCalled(); f.runtime.dispose(); expect(dispose).toHaveBeenCalledOnce(); expect(f.runtime.isApplied()).toBe(false);
  });
  it("변환 뒤 새 cap을 계산하고 활성 캡처 중 unmount도 숨긴 viewport cap을 남기지 않는다", () => {
    const f = fixture(), first = visibleCaps(f.scene)[0]; f.a.position.y = 10; f.renderer.render(f.scene, f.camera);
    expect(visibleCaps(f.scene)[0]).not.toBe(first); expect(f.status).toHaveBeenLastCalledWith(expect.objectContaining({ area: 4 }));
    const restore = prepareStudioBg3dSectionCapsForCapture(f.scene); f.runtime.dispose(); restore(); expect(visibleCaps(f.scene)).toEqual([]);
  });
  it("공유 renderer의 다른 view와 후속 wrapper를 덮지 않는다", () => {
    const renderer = new THREE.WebGLRenderer(), original = renderer.render, a = new THREE.Scene(), b = new THREE.Scene(), camera = new THREE.PerspectiveCamera();
    const first = mountStudioBg3dSectionRuntime(a, renderer, [PLANE], vi.fn()), second = mountStudioBg3dSectionRuntime(b, renderer, [{ ...PLANE, normal: [1, 0, 0] }], vi.fn());
    release.push(first.dispose, second.dispose); expect(first.isApplied()).toBe(true); expect(second.isApplied()).toBe(true);
    vi.mocked(original).mockImplementation((scene) => { expect(renderer.clippingPlanes[0]?.normal.toArray()).toEqual(scene === a ? [0, -1, 0] : [1, 0, 0]); });
    renderer.render(a, camera); renderer.render(b, camera); first.dispose(); expect(second.isApplied()).toBe(true);
    const previous = renderer.render, external: THREE.WebGLRenderer["render"] = (scene, camera) => previous(scene, camera); renderer.render = external; second.dispose(); expect(renderer.render).toBe(external);
  });
  it("XR/미지원 backend와 예산 초과 캡처를 원본 canvas로 성공 처리하지 않으며 숨김을 복원한다", async () => {
    const f = fixture(); expect(() => assertStudioBg3dSectionCaptureSupported(f.scene, "WebGPU")).toThrow(/WebGPU/u);
    f.renderer.xr.isPresenting = true; expect(() => prepareStudioBg3dSectionCapsForCapture(f.scene)).toThrow(/XR/u); f.renderer.xr.isPresenting = false;
    const geometry = new THREE.BufferGeometry(); geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(100001 * 9), 3)); f.a.geometry = geometry;
    expect(() => prepareStudioBg3dSectionCapsForCapture(f.scene)).toThrow(/100,000/u);
    const failure = new StudioBg3dSectionCaptureError("예산 초과");
    expect(() => recoverStudioBg3dCaptureOrRethrow(failure, { viewportHost: null, width: 1, height: 1, background: { color: "#ffffff", alpha: 0 }, aborted: false, sixPassLocked: false })).toThrow(failure);
    const setting = registerStudioBg3dOutputObjectScope(f.scene, { mode: "selected", nodeIds: ["a"] }); release.push(setting.dispose);
    const before = renderedState(f.renderer), adapter = createStudioBg3dThreeWebglCaptureAdapter({ renderer: f.renderer, scene: f.scene, camera: f.camera });
    await expect(adapter.capture({ width: 2, height: 2, background: { color: "#ffffff", alpha: 0 }, includeDepth: false })).rejects.toThrow(/100,000/u);
    expect(f.b.visible).toBe(true); expect(renderedState(f.renderer)).toEqual(before);
  });
  it("캡처 카메라 레이어를 적용하고 기본 레이어 밖의 실제 cap도 출력한다", () => {
    const f = fixture(); f.b.layers.set(1); f.camera.layers.set(1);
    const restore = prepareStudioBg3dSectionCapsForCapture(f.scene, f.camera), cap = visibleCaps(f.scene)[0];
    if (!cap) throw Error("카메라 레이어 단면 없음"); cap.geometry.computeBoundingBox();
    expect(cap.geometry.boundingBox?.min.x).toBeCloseTo(4); expect(cap.geometry.boundingBox?.max.x).toBeCloseTo(6); expect(f.camera.layers.test(cap.layers)).toBe(true); restore();
  });
  it("실제 capture 어댑터의 beauty/depth/normal 제출에서 cap과 clipping을 함께 쓰고 fence 대기 전 복원한다", async () => {
    const f = fixture(), viewport = visibleCaps(f.scene)[0], before = renderedState(f.renderer), renderer = f.renderer;
    let draws = 0;
    vi.mocked(f.original).mockImplementation((scene) => { if (scene === f.scene) { draws += 1; expect(renderer.clippingPlanes).toHaveLength(1); expect(visibleCaps(f.scene)[0]).not.toBe(viewport); } });
    vi.mocked(captureStudioBg3dThreeDepth).mockImplementation(async ({ renderer, scene, camera, width, height }) => { renderer.render(scene, camera); return new Float32Array(width * height); });
    vi.mocked(captureStudioBg3dThreeNormals).mockImplementation(async ({ renderer, scene, camera, width, height }) => { renderer.render(scene, camera); return new Uint8ClampedArray(width * height * 4); });
    const adapter = createStudioBg3dThreeWebglCaptureAdapter({ renderer, scene: f.scene, camera: f.camera });
    const result = await adapter.capture({ width: 2, height: 2, background: { color: "#ffffff", alpha: 0 }, includeDepth: true, includeNormals: true });
    expect(result.depth).toHaveLength(4); expect(result.normalRgba).toHaveLength(16); expect(draws).toBe(3);
    expect(visibleCaps(f.scene)).toEqual([viewport]); expect(renderedState(f.renderer)).toEqual(before);
  });
});
