// @vitest-environment jsdom
import * as THREE from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_STUDIO_BG3D_RENDER_EFFECTS as DEFAULT } from "../contracts/studio-bg3d-render-effects";
import { assertStudioBg3dWebglEffectsSupported, createStudioBg3dWebglRenderEffects } from "./studio-bg3d-webgl-render-effects";
import { mountStudioBg3dRenderEffectsViewport } from "./studio-bg3d-render-effects-viewport";
import { createStudioBg3dRenderEffectsDepth } from "./studio-bg3d-render-effects-depth";
import { createStudioBg3dThreeWebglCaptureAdapter } from "./studio-bg3d-three-webgl-capture";
import { registerStudioBg3dRenderEffects } from "./studio-bg3d-render-effects-registry";
import { captureStudioBg3dRaster } from "./studio-bg3d-capture-adapter";
import { captureStudioBg3dThreeDepth } from "./studio-bg3d-lt-three-depth";
import { registerStudioBg3dCaptureExcludedObject, registerStudioBg3dDepthExcludedObject } from "./studio-bg3d-capture-exclusion";

// GPU 입출력만 대체한다. Three의 카메라·재질·target·OutputPass·실제 효과 연결은 그대로 실행한다.
vi.mock("three", async (original) => {
  const three = await original<typeof import("three")>();
  class Renderer {
    isWebGLRenderer = true; domElement = document.createElement("canvas"); autoClear = false;
    outputColorSpace = three.SRGBColorSpace; toneMapping = three.ACESFilmicToneMapping; toneMappingExposure = 1;
    xr = { enabled: true, isPresenting: false }; shadowMap = { enabled: true, autoUpdate: false, needsUpdate: false };
    capabilities = { isWebGL2: true, maxSamples: 4, maxTextureSize: 4096, logarithmicDepthBuffer: false, reversedDepthBuffer: false };
    extensions = { has: vi.fn(() => true) };
    private target: THREE.WebGLRenderTarget | null = null; private cube = 0; private mip = 0;
    private viewport = new three.Vector4(3, 5, 160, 90); private scissor = new three.Vector4(7, 9, 150, 80); private scissorTest = true;
    private clearColor = new three.Color("#123456"); private alpha = 0.25;
    debug = { checkShaderErrors: false, onShaderError: null };
    getContext = () => ({ isContextLost: () => false });
    getContextAttributes = () => ({ antialias: true, premultipliedAlpha: true });
    getRenderTarget = () => this.target; getActiveCubeFace = () => this.cube; getActiveMipmapLevel = () => this.mip;
    getViewport = (target: THREE.Vector4) => target.copy(this.viewport);
    getCurrentViewport = (target: THREE.Vector4) => this.target ? target.copy(this.target.viewport) : target.copy(this.viewport).multiplyScalar(2);
    getScissor = (target: THREE.Vector4) => target.copy(this.scissor); getScissorTest = () => this.scissorTest;
    getClearColor = (target: THREE.Color) => target.copy(this.clearColor); getClearAlpha = () => this.alpha;
    setRenderTarget = vi.fn((target: THREE.WebGLRenderTarget | null, cube = 0, mip = 0) => { this.target = target; this.cube = cube; this.mip = mip; });
    setViewport = (value: THREE.Vector4) => { this.viewport.copy(value); };
    setScissor = (value: THREE.Vector4) => { this.scissor.copy(value); }; setScissorTest = (value: boolean) => { this.scissorTest = value; };
    setClearColor = (value: THREE.ColorRepresentation, alpha = this.alpha) => { this.clearColor.set(value); this.alpha = alpha; };
    clear = vi.fn(); render = vi.fn((_object: THREE.Object3D, _camera: THREE.Camera) => {});
    readRenderTargetPixelsAsync = vi.fn((_target: THREE.WebGLRenderTarget, _x: number, _y: number, _width: number, _height: number, output: THREE.TypedArray) => Promise.resolve(output));
  }
  return { ...three, WebGLRenderer: Renderer };
});
vi.mock("./studio-bg3d-lt-three-depth", () => ({ captureStudioBg3dThreeDepth: vi.fn() }));

const GRADE = { ...DEFAULT, color: { ...DEFAULT.color, enabled: true, brightness: 1 } };
const ALL = { ...GRADE, dof: { ...DEFAULT.dof, enabled: true }, bloom: { ...DEFAULT.bloom, enabled: true } };
function state(renderer: THREE.WebGLRenderer) {
  return { target: renderer.getRenderTarget(), cube: renderer.getActiveCubeFace(), mip: renderer.getActiveMipmapLevel(),
    viewport: renderer.getViewport(new THREE.Vector4()), scissor: renderer.getScissor(new THREE.Vector4()), scissorTest: renderer.getScissorTest(),
    clear: renderer.getClearColor(new THREE.Color()), alpha: renderer.getClearAlpha(), autoClear: renderer.autoClear, xr: renderer.xr.enabled, shadow: renderer.shadowMap.enabled };
}
function shader(object: THREE.Object3D): THREE.ShaderMaterial {
  if (!(object instanceof THREE.Mesh) || !(object.material instanceof THREE.ShaderMaterial)) throw Error("효과 셰이더 draw 누락");
  return object.material;
}
const request = { width: 2, height: 1, background: { color: "#ffffff", alpha: 0 }, includeDepth: false } as const;
afterEach(() => { vi.restoreAllMocks(); vi.mocked(captureStudioBg3dThreeDepth).mockReset(); });

describe("WebGL 공통 효과 pipeline", () => {
  it("효과를 끄면 원본 target을 반환하고 HDR 효과 순서를 실제 ShaderMaterial에 연결한다", () => {
    const renderer = new THREE.WebGLRenderer(), camera = new THREE.PerspectiveCamera(), source = new THREE.WebGLRenderTarget(64, 32);
    const depth = new THREE.DepthTexture(64, 32), effects = createStudioBg3dWebglRenderEffects();
    expect(effects.render(renderer, source, camera, DEFAULT)).toBe(source); expect(renderer.render).not.toHaveBeenCalled();
    const output = effects.render(renderer, source, camera, ALL, depth);
    expect(output).not.toBe(source); expect(output.width).toBe(64); expect(output.height).toBe(32);
    const draws = vi.mocked(renderer.render).mock.calls.map(([object]) => shader(object));
    expect(draws.map((material) => material.name)).toEqual(["Studio depth of field", "Studio bloom blur", "Studio bloom blur", "Studio color and glow"]);
    expect(draws[0]?.uniforms.tDepth?.value).toBe(depth); expect(draws[0]?.uniforms.tColor?.value).toBe(source.texture);
    expect(draws[3]?.uniforms.brightness?.value).toBe(1); expect(draws[3]?.uniforms.bloomIntensity?.value).toBe(0.5);
    expect(draws.every((material) => material.blending === THREE.NoBlending && !material.depthWrite && !material.toneMapped)).toBe(true);
    const dispose = vi.spyOn(output, "dispose"); effects.dispose(); effects.dispose(); expect(dispose).toHaveBeenCalledOnce();
    source.dispose(); depth.dispose();
  });
  it("발광만 선택한 경우에만 별도 HDR 입력에 같은 심도를 적용하고 원래 화면에 한 번 합성한다", () => {
    const renderer = new THREE.WebGLRenderer(), camera = new THREE.PerspectiveCamera(), scene = new THREE.Scene();
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial({ emissive: "red" }));
    const source = new THREE.WebGLRenderTarget(64, 32, { samples: 4 }), depth = new THREE.DepthTexture(64, 32);
    const effects = createStudioBg3dWebglRenderEffects(), original = mesh.material;
    const settings = { ...ALL, bloom: { ...ALL.bloom, emissiveOnly: true } };
    scene.add(mesh);
    const draws: { name: string; input?: unknown; output?: THREE.Texture; depth?: unknown }[] = [];
    vi.mocked(renderer.render).mockImplementation((object) => {
      const target = renderer.getRenderTarget();
      if (!target) throw Error("효과 입력 타깃 누락");
      if (object === scene) {
        expect(mesh.material).not.toBe(original);
        expect(target).toMatchObject({ width: 64, height: 32, samples: 4, depthBuffer: true });
        expect(target.texture.type).toBe(THREE.HalfFloatType);
        draws.push({ name: "발광", output: target.texture });
      } else {
        const material = shader(object);
        draws.push({ name: material.name, input: material.uniforms.tColor?.value, output: target.texture, depth: material.uniforms.tDepth?.value });
      }
    });
    expect(() => effects.render(renderer, source, camera, settings, depth)).toThrow(/원본 장면/u);
    expect(draws).toHaveLength(0);
    const output = effects.render(renderer, source, camera, settings, depth, scene);
    expect(mesh.material).toBe(original);
    expect(draws.map((draw) => draw.name)).toEqual(["발광", "Studio depth of field", "Studio depth of field",
      "Studio bloom blur", "Studio bloom blur", "Studio color and glow"]);
    expect(draws[1]?.input).toBe(source.texture); expect(draws[2]?.input).toBe(draws[0]?.output);
    expect(draws[1]?.depth).toBe(depth); expect(draws[2]?.depth).toBe(depth);
    expect(draws[3]?.input).toBe(draws[2]?.output); expect(draws[4]?.input).toBe(draws[3]?.output);
    expect(draws[5]?.input).toBe(draws[1]?.output); expect(draws[5]?.output).toBe(output.texture);
    for (const draw of draws) expect(draw.input).not.toBe(draw.output);
    effects.dispose(); source.dispose(); depth.dispose(); mesh.geometry.dispose(); original.dispose();
  });
  it("HDR·XR·정투영 심도·크기 경계를 draw 전에 거부한다", () => {
    const renderer = new THREE.WebGLRenderer(), camera = new THREE.PerspectiveCamera();
    vi.mocked(renderer.extensions.has).mockReturnValue(false);
    expect(() => assertStudioBg3dWebglEffectsSupported(renderer, camera, GRADE, 100, 100)).toThrow(/HDR/u);
    vi.mocked(renderer.extensions.has).mockReturnValue(true); renderer.xr.isPresenting = true;
    expect(() => assertStudioBg3dWebglEffectsSupported(renderer, camera, GRADE, 100, 100)).toThrow(/XR/u);
    renderer.xr.isPresenting = false;
    expect(() => assertStudioBg3dWebglEffectsSupported(renderer, new THREE.OrthographicCamera(), ALL, 100, 100)).toThrow(/원근/u);
    expect(() => assertStudioBg3dWebglEffectsSupported(renderer, camera, GRADE, 4096, 4096)).toThrow(/픽셀/u);
    expect(renderer.render).not.toHaveBeenCalled();
  });
});

describe("실제 viewport render 연결과 복원", () => {
  it("소유 장면의 canvas draw만 처리하며 DPR·viewport·scissor·외부 target을 복원한다", () => {
    const renderer = new THREE.WebGLRenderer(), scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera();
    const original = renderer.render, before = state(renderer), error = vi.fn();
    const mounted = mountStudioBg3dRenderEffectsViewport(renderer, scene, GRADE, error);
    renderer.render(scene, camera);
    expect(vi.mocked(original).mock.calls).toHaveLength(3); expect(state(renderer)).toEqual(before);
    const target = vi.mocked(renderer.setRenderTarget).mock.calls[0]?.[0]; expect(target).toMatchObject({ width: 320, height: 180 });
    expect(shader(vi.mocked(original).mock.calls[2]?.[0] ?? scene).fragmentShader).toContain("gl_FragColor.rgb *= gl_FragColor.a;");
    expect(mounted.isApplied()).toBe(true); expect(error).not.toHaveBeenCalled();
    renderer.render(new THREE.Scene(), camera); expect(vi.mocked(original).mock.calls).toHaveLength(4);
    const external = new THREE.WebGLRenderTarget(5, 7); renderer.setRenderTarget(external, 2, 3); const offscreen = state(renderer);
    renderer.render(scene, camera); expect(vi.mocked(original).mock.calls).toHaveLength(5); expect(state(renderer)).toEqual(offscreen);
    mounted.dispose(); expect(renderer.render).toBe(original); expect(mounted.isApplied()).toBe(false); external.dispose();
  });
  it("viewport와 실제 일반 캡처는 마스크를 한 번씩 그리고 원본 상태·LT 입력을 유지한다", async () => {
    const renderer = new THREE.WebGLRenderer(), scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera();
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial({ emissive: "#ffee00" }));
    scene.add(mesh);
    const material = mesh.material, before = state(renderer), error = vi.fn();
    const settings = { ...DEFAULT, bloom: { ...DEFAULT.bloom, enabled: true, emissiveOnly: true } };
    const passes: string[] = [];
    vi.mocked(renderer.render).mockImplementation((object) => {
      if (object === scene) passes.push(mesh.material === material ? "원본" : "발광");
    });
    const mounted = mountStudioBg3dRenderEffectsViewport(renderer, scene, settings, error);
    renderer.render(scene, camera);
    expect(error).not.toHaveBeenCalled(); expect(state(renderer)).toEqual(before);
    expect(passes).toEqual(["원본", "발광"]);
    const registration = registerStudioBg3dRenderEffects(scene, settings);
    const adapter = createStudioBg3dThreeWebglCaptureAdapter({ renderer, scene, camera });
    let bytes = 0;
    vi.mocked(renderer.readRenderTargetPixelsAsync).mockImplementation((_target, _x, _y, _w, _h, data) => {
      if (!(data instanceof Uint8Array)) throw Error("RGBA8 읽기 누락");
      data.set([++bytes, 0, 0, 255, 0, 0, 0, 0]); return Promise.resolve(data);
    });
    const raster = await captureStudioBg3dRaster(adapter, request);
    expect(raster.unprocessedRgba?.[0]).toBe(1); expect(raster.rgba[0]).toBe(2);
    expect(passes).toEqual(["원본", "발광", "원본", "발광"]);
    expect(mesh.material).toBe(material); expect(state(renderer)).toEqual(before);
    registration.dispose(); mounted.dispose(); mesh.geometry.dispose(); material.dispose();
  });
  it("효과 draw 실패도 상태를 복원하고 원본 화면으로 돌아가며 캡처 준비를 무효화한다", () => {
    const renderer = new THREE.WebGLRenderer(), scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(), error = vi.fn();
    const original = renderer.render, before = state(renderer);
    vi.mocked(original).mockImplementation((object) => { if (object === scene && renderer.getRenderTarget()) throw Error("장치 draw 실패"); });
    const mounted = mountStudioBg3dRenderEffectsViewport(renderer, scene, GRADE, error);
    renderer.render(scene, camera); renderer.render(scene, camera);
    expect(state(renderer)).toEqual(before); expect(mounted.isApplied()).toBe(false); expect(error).toHaveBeenCalledOnce();
    expect(error).toHaveBeenCalledWith("장치 draw 실패"); expect(original).toHaveBeenCalledTimes(4);
    mounted.dispose(); expect(renderer.render).toBe(original);
  });
  it("이전 소유자 cleanup이 새 소유자나 후속 외부 wrapper를 덮지 않는다", () => {
    const renderer = new THREE.WebGLRenderer(), scene = new THREE.Scene();
    const first = mountStudioBg3dRenderEffectsViewport(renderer, scene, GRADE, vi.fn());
    const second = mountStudioBg3dRenderEffectsViewport(renderer, scene, GRADE, vi.fn());
    first.dispose(); expect(second.isApplied()).toBe(true);
    const previous = renderer.render, external: THREE.WebGLRenderer["render"] = (object, camera) => previous.call(renderer, object, camera);
    renderer.render = external; second.dispose(); expect(renderer.render).toBe(external);
  });
  it("원근 전용 DoF 가 켜져도 직교 카메라는 오류나 적용 해제 없이 원본 씬 렌더로 우회한다", () => {
    const renderer = new THREE.WebGLRenderer(), scene = new THREE.Scene();
    const orthoCamera = new THREE.OrthographicCamera(), perspCamera = new THREE.PerspectiveCamera();
    const original = renderer.render, before = state(renderer), error = vi.fn();
    const mounted = mountStudioBg3dRenderEffectsViewport(renderer, scene, ALL, error);
    renderer.render(scene, orthoCamera);
    expect(error).not.toHaveBeenCalled();
    expect(mounted.isApplied()).toBe(true);
    expect(vi.mocked(original)).toHaveBeenCalledExactlyOnceWith(scene, orthoCamera);
    expect(state(renderer)).toEqual(before);
    vi.mocked(original).mockClear();
    renderer.render(scene, perspCamera);
    expect(error).not.toHaveBeenCalled();
    expect(mounted.isApplied()).toBe(true);
    expect(vi.mocked(original).mock.calls.length).toBeGreaterThan(1);
    mounted.dispose();
  });
});

describe("DoF alpha 깊이·beauty·원본 분리", () => {
  it("알파 경계를 알 수 없는 사용자 셰이더를 사각 깊이로 대체하지 않는다", () => {
    const renderer = new THREE.WebGLRenderer(), scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera();
    const material = new THREE.ShaderMaterial({ transparent: true }), object = new THREE.Mesh(new THREE.PlaneGeometry(), material); scene.add(object);
    const before = state(renderer), depth = createStudioBg3dRenderEffectsDepth();
    expect(() => depth.render(renderer, scene, camera, 32, 32)).toThrow(/사용자 셰이더/u);
    expect(object.material).toBe(material); expect(state(renderer)).toEqual(before); expect(renderer.render).not.toHaveBeenCalled();
    depth.dispose(); material.dispose(); object.geometry.dispose();
  });
  it("BLEND 원본과 helper·배경·그림자 상태를 바꾸지 않고 첫 표면 깊이를 그린다", () => {
    const renderer = new THREE.WebGLRenderer(), scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera();
    const map = new THREE.DataTexture(), material = new THREE.MeshBasicMaterial({ map, transparent: true, opacity: 0.5, depthWrite: false });
    const object = new THREE.Mesh(new THREE.PlaneGeometry(), material), helper = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
    const depthExcluded = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
    registerStudioBg3dCaptureExcludedObject(helper); registerStudioBg3dDepthExcludedObject(depthExcluded);
    scene.add(object, helper, depthExcluded); scene.background = new THREE.Color("#ffccbb"); const background = scene.background;
    const before = state(renderer), effectDepth = createStudioBg3dRenderEffectsDepth();
    vi.mocked(renderer.render).mockImplementation((rendered) => {
      expect(rendered).toBe(scene); expect(scene.background).toBeNull(); expect(helper.visible).toBe(false); expect(depthExcluded.visible).toBe(false);
      expect(renderer.shadowMap.enabled).toBe(false); expect(object.material).toBeInstanceOf(THREE.MeshDepthMaterial);
      expect(object.material).toMatchObject({ map, opacity: 0.5, transparent: false, depthWrite: true, alphaTest: 1 / 255 });
    });
    const texture = effectDepth.render(renderer, scene, camera, 64, 32); expect(texture).toBeInstanceOf(THREE.DepthTexture);
    expect(object.material).toBe(material); expect(material).toMatchObject({ transparent: true, depthWrite: false, alphaTest: 0 });
    expect(scene.background).toBe(background); expect(helper.visible && depthExcluded.visible).toBe(true); expect(state(renderer)).toEqual(before);
    vi.mocked(renderer.render).mockImplementation(() => { throw Error("깊이 실패"); });
    expect(() => effectDepth.render(renderer, scene, camera, 64, 32)).toThrow("깊이 실패"); expect(object.material).toBe(material); expect(state(renderer)).toEqual(before);
    effectDepth.dispose(); material.dispose(); map.dispose(); object.geometry.dispose(); helper.geometry.dispose(); helper.material.dispose(); depthExcluded.geometry.dispose(); depthExcluded.material.dispose();
  });
  it("beauty와 효과 전 원본을 각각 읽고 데이터 깊이는 바꾸지 않는다", async () => {
    const renderer = new THREE.WebGLRenderer(), scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera();
    const registration = registerStudioBg3dRenderEffects(scene, ALL), before = state(renderer);
    const raw = Uint8Array.from([10, 20, 30, 128, 0, 0, 0, 0]), beauty = Uint8Array.from([40, 50, 60, 128, 0, 0, 0, 0]);
    let count = 0; vi.mocked(renderer.readRenderTargetPixelsAsync).mockImplementation((_target, _x, _y, _w, _h, pixels) => { if (!(pixels instanceof Uint8Array)) throw Error("RGBA8 타입 누락"); pixels.set(count++ === 0 ? raw : beauty); return Promise.resolve(pixels); });
    const depth = new Float32Array([0.25, 1]); vi.mocked(captureStudioBg3dThreeDepth).mockResolvedValue(depth);
    const adapter = createStudioBg3dThreeWebglCaptureAdapter({ renderer, scene, camera });
    const raster = await captureStudioBg3dRaster(adapter, { ...request, includeDepth: true });
    expect(raster.rgba).toEqual(new Uint8ClampedArray(beauty)); expect(raster.unprocessedRgba).toEqual(new Uint8ClampedArray(raw)); expect(raster.depth).toEqual(depth);
    expect(captureStudioBg3dThreeDepth).toHaveBeenCalledOnce(); expect(renderer.readRenderTargetPixelsAsync).toHaveBeenCalledTimes(2);
    expect(state(renderer)).toEqual(before); expect(() => adapter.createTiledCapture?.()).toThrow(/타일/u); registration.dispose();
  });
  it("6패스는 beauty에만 효과를 적용하고 flat·shadow color에는 같은 효과를 재적용하지 않는다", async () => {
    const renderer = new THREE.WebGLRenderer(), scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera();
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial()); scene.add(mesh);
    const registration = registerStudioBg3dRenderEffects(scene, GRADE), before = state(renderer), material = mesh.material;
    let index = 0; const values = [10, 70, 20, 0];
    vi.mocked(renderer.readRenderTargetPixelsAsync).mockImplementation((_target, _x, _y, _w, _h, output) => {
      if (!(output instanceof Uint8Array)) throw Error("RGBA8 타입 누락"); const value = values[index++];
      if (value === undefined) throw Error("효과가 데이터 패스에 재적용됐어요."); output.set([value, value, value, 255, value, value, value, 255]); return Promise.resolve(output);
    });
    vi.mocked(captureStudioBg3dThreeDepth).mockResolvedValue(new Float32Array([0.25, 1]));
    const adapter = createStudioBg3dThreeWebglCaptureAdapter({ renderer, scene, camera });
    const raster = await captureStudioBg3dRaster(adapter, { ...request, includeDepth: true, includeSixPass: true });
    expect(raster.unprocessedRgba?.[0]).toBe(10); expect(raster.rgba[0]).toBe(70); expect(raster.flatColorRgba?.[0]).toBe(20);
    const grades = vi.mocked(renderer.render).mock.calls.filter(([object]) => object instanceof THREE.Mesh && object.material instanceof THREE.ShaderMaterial && object.material.name === "Studio color and glow");
    expect(grades).toHaveLength(1); expect(index).toBe(4); expect(mesh.material).toBe(material); expect(state(renderer)).toEqual(before);
    registration.dispose(); mesh.geometry.dispose(); material.dispose();
  });
  it("중간 실패도 이미 제출한 원본 readback을 배수한 뒤 target을 해제한다", async () => {
    const renderer = new THREE.WebGLRenderer(), scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera();
    const registration = registerStudioBg3dRenderEffects(scene, GRADE), before = state(renderer);
    let resolveReadback: ((value: THREE.TypedArray) => void) | undefined;
    const pending = new Promise<THREE.TypedArray>((resolve) => { resolveReadback = resolve; });
    vi.mocked(renderer.readRenderTargetPixelsAsync).mockReturnValue(pending);
    vi.mocked(renderer.render).mockImplementation((object) => { if (object instanceof THREE.Mesh && shader(object).name === "Studio color and glow") throw Error("후처리 draw 실패"); });
    const adapter = createStudioBg3dThreeWebglCaptureAdapter({ renderer, scene, camera });
    const captured = adapter.capture(request), rejection = expect(captured).rejects.toThrow("후처리 draw 실패");
    expect(state(renderer)).toEqual(before);
    const target = vi.mocked(renderer.readRenderTargetPixelsAsync).mock.calls[0]?.[0]; if (!target || !resolveReadback) throw Error("제출된 원본 readback 누락");
    const disposed = vi.spyOn(target, "dispose"); await Promise.resolve(); expect(disposed).not.toHaveBeenCalled();
    resolveReadback(new Uint8Array(8)); await rejection; expect(disposed).toHaveBeenCalledOnce(); registration.dispose();
  });
});
