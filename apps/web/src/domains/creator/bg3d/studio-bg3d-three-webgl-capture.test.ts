import { MToonMaterial } from "@pixiv/three-vrm";
import * as THREE from "three";
import { afterEach, describe, expect, it, vi } from "vitest";

import { registerStudioBg3dManuscriptActor } from "./studio-bg3d-manuscript-ink";
import { captureStudioBg3dRaster } from "./studio-bg3d-capture-adapter";
import { captureStudioBg3dThreeDepth } from "./studio-bg3d-lt-three-depth";
import { createStudioBg3dSkpInteractionController } from "./studio-bg3d-skp-interaction-runtime";
import { STUDIO_BG3D_SKP_NODE_SOURCE_KEY } from "./studio-bg3d-skp-node-source";
import { registerStudioBg3dOutputObject, registerStudioBg3dOutputObjectScope } from "./studio-bg3d-output-object-scope";
import { markStudioBg3dEditedSurfaceMaterial } from "./studio-bg3d-material-capture-policy";
import {
  createStudioBg3dThreeWebglCaptureAdapter,
  registerStudioBg3dCaptureExcludedObject,
  registerStudioBg3dDepthExcludedObject,
} from "./studio-bg3d-three-webgl-capture";

vi.mock("./studio-bg3d-lt-three-depth", () => ({
  captureStudioBg3dThreeDepth: vi.fn(),
}));

const captureDepthMock = vi.mocked(captureStudioBg3dThreeDepth);

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, reject, resolve };
}

interface FixtureOptions {
  readonly floatColorBuffer?: boolean;
  readonly readback?: Promise<THREE.TypedArray>;
  readonly getContext?: (() => { getContextAttributes?: () => WebGLContextAttributes | null } | null) | undefined;
  readonly capabilities?: { readonly isWebGL2?: boolean; readonly maxSamples?: number | undefined };
}

function fixture(options: FixtureOptions = {}) {
  // WebGL readPixels starts at the framebuffer's bottom row. The adapter must return the second
  // row first so downstream LT rasterization always sees top-down image coordinates.
  const bottomUpRgba = Uint8Array.from([
    1, 2, 3, 255,
    4, 5, 6, 128,
    7, 8, 9, 64,
    10, 11, 12, 0,
  ]);
  const initialTarget = new THREE.WebGLRenderTarget(3, 2);
  let renderTarget: THREE.WebGLRenderTarget | null = initialTarget;
  let activeCubeFace = 2;
  let activeMipmapLevel = 3;
  let clearColor = new THREE.Color("#102030");
  let clearAlpha = 0.35;
  let viewport = new THREE.Vector4(3, 5, 7, 11);
  let scissor = new THREE.Vector4(13, 17, 19, 23);
  let scissorTest = true;
  const sourceCanvas = { width: 320, height: 180 } as unknown as HTMLCanvasElement;
  const renderer = {
    isWebGLRenderer: true,
    domElement: sourceCanvas,
    autoClear: false,
    outputColorSpace: THREE.SRGBColorSpace,
    toneMapping: THREE.ACESFilmicToneMapping,
    toneMappingExposure: 1.25,
    xr: { enabled: true },
    shadowMap: { autoUpdate: false, needsUpdate: false },
    getContext: options.getContext,
    capabilities: options.capabilities,
    extensions: { has: (name: string) => name === "EXT_color_buffer_float" && options.floatColorBuffer === true },
    getRenderTarget: vi.fn(() => renderTarget),
    getActiveCubeFace: vi.fn(() => activeCubeFace),
    getActiveMipmapLevel: vi.fn(() => activeMipmapLevel),
    getClearColor: vi.fn((target: THREE.Color) => target.copy(clearColor)),
    getClearAlpha: vi.fn(() => clearAlpha),
    getViewport: vi.fn((target: THREE.Vector4) => target.copy(viewport)),
    getScissor: vi.fn((target: THREE.Vector4) => target.copy(scissor)),
    getScissorTest: vi.fn(() => scissorTest),
    setRenderTarget: vi.fn(
      (next: THREE.WebGLRenderTarget | null, nextCubeFace = 0, nextMipmapLevel = 0) => {
        renderTarget = next;
        activeCubeFace = nextCubeFace;
        activeMipmapLevel = nextMipmapLevel;
      }
    ),
    setClearColor: vi.fn((next: THREE.Color | string | number, alpha: number) => {
      clearColor = next instanceof THREE.Color ? next.clone() : new THREE.Color(next);
      clearAlpha = alpha;
    }),
    setViewport: vi.fn((next: THREE.Vector4) => {
      viewport = next.clone();
    }),
    setScissor: vi.fn((next: THREE.Vector4) => {
      scissor = next.clone();
    }),
    setScissorTest: vi.fn((next: boolean) => {
      scissorTest = next;
    }),
    clear: vi.fn(),
    render: vi.fn(),
    readRenderTargetPixelsAsync: vi.fn(
      (
        _target: THREE.WebGLRenderTarget,
        _x: number,
        _y: number,
        _width: number,
        _height: number,
        packed: THREE.TypedArray
      ) => {
        (packed as Uint8Array).set(bottomUpRgba);
        return options.readback ?? Promise.resolve(packed);
      }
    ),
  } as unknown as THREE.WebGLRenderer;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera();
  return {
    adapter: createStudioBg3dThreeWebglCaptureAdapter({ renderer, scene, camera }),
    bottomUpRgba,
    camera,
    initialTarget,
    renderer,
    scene,
    sourceCanvas,
    current: () => ({
      activeCubeFace,
      activeMipmapLevel,
      clearAlpha,
      clearColor,
      renderTarget,
      scissor,
      scissorTest,
      viewport,
    }),
  };
}

function expectLiveRendererStateRestored(f: ReturnType<typeof fixture>) {
  expect(f.current().renderTarget).toBe(f.initialTarget);
  expect(f.current().activeCubeFace).toBe(2);
  expect(f.current().activeMipmapLevel).toBe(3);
  expect(f.current().clearColor).toEqual(new THREE.Color("#102030"));
  expect(f.current().clearAlpha).toBe(0.35);
  expect(f.renderer.autoClear).toBe(false);
  expect(f.renderer.xr.enabled).toBe(true);
  expect(f.current().viewport).toEqual(new THREE.Vector4(3, 5, 7, 11));
  expect(f.current().scissor).toEqual(new THREE.Vector4(13, 17, 19, 23));
  expect(f.current().scissorTest).toBe(true);
}

afterEach(() => {
  captureDepthMock.mockReset();
  vi.restoreAllMocks();
});

describe("Three WebGL Studio 3D capture adapter", () => {
  it.each(["성공", "실패"] as const)("원고 색상 제출 %s 후 SDK 외곽선을 깊이 패스와 다음 일반 캡처 전에 복원한다", async outcome => {
    const f = fixture(), root = new THREE.Group(), geometry = new THREE.BoxGeometry();
    const outline = new MToonMaterial({ isOutline: true, side: THREE.BackSide, outlineWidthMode: "worldCoordinates", outlineWidthFactor: 0.0008 });
    root.position.z = -3;
    root.add(new THREE.Mesh(geometry, outline));
    f.scene.add(root);
    const remove = registerStudioBg3dManuscriptActor({ scene: root, materials: [outline], humanoid: { getRawBoneNode: () => null } }, "bundled");
    const widths: number[] = [];
    const failure = new Error("원고 색상 제출 실패");
    vi.mocked(f.renderer.render).mockImplementation(scene => {
      if (scene !== f.scene) return;
      widths.push(outline.outlineWidthFactor);
      if (outcome === "실패" && widths.length === 1) throw failure;
    });
    captureDepthMock.mockImplementation(async () => { widths.push(outline.outlineWidthFactor); return new Float32Array(4); });
    const request = { width: 2, height: 2, includeDepth: true, background: { color: "#ffffff", alpha: 0 } };
    try {
      const manuscript = captureStudioBg3dRaster(f.adapter, { ...request, manuscriptCastInk: true });
      if (outcome === "실패") await expect(manuscript).rejects.toBe(failure);
      else await manuscript;
      expect(outline.outlineWidthFactor).toBe(0.0008);
      expectLiveRendererStateRestored(f);
      await captureStudioBg3dRaster(f.adapter, request);
      expect(widths).toEqual([0.0008 * 3, 0.0008, 0.0008, 0.0008]);
      expectLiveRendererStateRestored(f);
    } finally { remove?.(); geometry.dispose(); outline.dispose(); }
  });

  it.each([false, true])("일반·타일 beauty/깊이/노멀 draw가 같은 객체 범위를 쓰고 뷰포트를 복원한다: %s", async (tiled) => {
    const f = fixture(), selected = new THREE.Group(), excluded = new THREE.Group();
    const a = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial()), b = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
    selected.add(a); excluded.add(b); f.scene.add(selected, excluded);
    b.material.alphaHash = true; markStudioBg3dEditedSurfaceMaterial(b.material);
    registerStudioBg3dOutputObject(selected, "selected"); registerStudioBg3dOutputObject(excluded, "excluded");
    registerStudioBg3dOutputObjectScope(f.scene, { mode: "selected", nodeIds: ["selected"] });
    const draws: boolean[][] = [];
    vi.mocked(f.renderer.render).mockImplementation((scene) => { if (scene === f.scene) draws.push([a.visible, b.visible]); });
    captureDepthMock.mockImplementation(async () => { draws.push([a.visible, b.visible]); return new Float32Array(4).fill(0.5); });
    const request = { width: 2, height: 2, includeDepth: true, includeNormals: true, background: { color: "#ffffff", alpha: 0 } };
    if (tiled) {
      const session = f.adapter.createTiledCapture?.(); if (!session) throw new Error("타일 연결 없음");
      try { await session.capture(request, { fullWidth: 4, fullHeight: 4, x: 0, y: 0, width: 2, height: 2 }); } finally { session.dispose(); }
    } else await f.adapter.capture(request);
    expect(draws.length).toBeGreaterThanOrEqual(3); expect(draws.every((draw) => draw[0] === true && draw[1] === false)).toBe(true);
    expect(a.visible).toBe(true); expect(b.visible).toBe(true); expectLiveRendererStateRestored(f);
    registerStudioBg3dOutputObjectScope(f.scene, { mode: "selected", nodeIds: ["excluded"] });
    await expect(f.adapter.capture(request)).rejects.toThrow(); expect(b.visible).toBe(true);
  });

  it.each([false, true])("단일·타일 출력은 동작 중간 프레임 대신 확정된 구성요소 단계로 시작한다: %s", async (tiled) => {
    const f = fixture(), root = new THREE.Group(), part = new THREE.Group();
    part.userData[STUDIO_BG3D_SKP_NODE_SOURCE_KEY] = { version: 1, path: "0.1", definitionName: "문", guid: "", tag: "", hidden: false,
      properties: { onclick: 'ANIMATESLOW("RotZ",0,90)', rotz: "0" } };
    root.add(part); f.scene.add(root);
    const controller = createStudioBg3dSkpInteractionController(root);
    controller.setState({ version: 1, components: [{ path: "0.1", clicks: 1 }] }, true); controller.tick(0.1);
    const target = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2);
    expect(part.quaternion.angleTo(target)).toBeGreaterThan(0.1);
    if (tiled) {
      const session = f.adapter.createTiledCapture?.(); if (!session) throw new Error("타일 출력 연결 없음");
      expect(part.quaternion.angleTo(target)).toBeLessThan(1e-7); session.dispose();
    } else {
      vi.mocked(f.renderer.render).mockImplementation(() => { expect(part.quaternion.angleTo(target)).toBeLessThan(1e-7); });
      await f.adapter.capture({ width: 2, height: 2, includeDepth: false, background: { color: "#ffffff", alpha: 1 } });
    }
    expect(controller.tick(1)).toBe(false); controller.dispose();
  });

  it("uses GPU render targets, normalizes bottom-up readback, and never needs a 2D canvas", async () => {
    const f = fixture();
    const targetDispose = vi.spyOn(THREE.WebGLRenderTarget.prototype, "dispose");
    expect(f.adapter.getSourceSize()).toEqual({ width: 320, height: 180 });
    f.sourceCanvas.width = 640;
    f.sourceCanvas.height = 360;
    expect(f.adapter.getSourceSize()).toEqual({ width: 640, height: 360 });

    const result = await captureStudioBg3dRaster(f.adapter, {
      width: 2,
      height: 2,
      background: { color: "#abcdef", alpha: 0 },
      includeDepth: false,
    });

    // The first pass is the scene's premultiplied linear target; the second restores straight alpha
    // before tone mapping/sRGB. No sourceCanvas ownerDocument, drawImage, or getImageData is involved.
    expect(f.renderer.render).toHaveBeenCalledTimes(2);
    expect(f.renderer.render).toHaveBeenNthCalledWith(1, f.scene, f.camera);
    const sceneTarget = vi.mocked(f.renderer.setRenderTarget).mock.calls[0]?.[0];
    const outputTarget = vi.mocked(f.renderer.readRenderTargetPixelsAsync).mock.calls[0]?.[0];
    expect(sceneTarget).toBeInstanceOf(THREE.WebGLRenderTarget);
    expect(outputTarget).toBeInstanceOf(THREE.WebGLRenderTarget);
    expect(sceneTarget).not.toBe(outputTarget);
    expect(sceneTarget).toMatchObject({ depthBuffer: true, height: 2, width: 2 });
    expect(outputTarget).toMatchObject({ depthBuffer: false, height: 2, width: 2 });
    const outputMesh = vi.mocked(f.renderer.render).mock.calls[1]?.[0] as THREE.Mesh;
    const outputMaterial = outputMesh.material as THREE.ShaderMaterial;
    expect(outputMaterial.fragmentShader.indexOf("gl_FragColor.rgb /= gl_FragColor.a;")).toBeLessThan(
      outputMaterial.fragmentShader.indexOf("// tone mapping")
    );
    expect(f.renderer.clear).toHaveBeenCalledWith(true, true, true);
    expect(f.renderer.readRenderTargetPixelsAsync).toHaveBeenCalledWith(
      outputTarget,
      0,
      0,
      2,
      2,
      expect.any(Uint8Array)
    );
    expect(result.rgba).toEqual(Uint8ClampedArray.from([
      7, 8, 9, 64,
      10, 11, 12, 0,
      1, 2, 3, 255,
      4, 5, 6, 128,
    ]));
    expect(result.depth).toBeUndefined();
    expect(captureDepthMock).not.toHaveBeenCalled();
    expectLiveRendererStateRestored(f);
    expect(targetDispose).toHaveBeenCalledTimes(2);
  });

  it("keeps a procedural scene background in opaque color captures", async () => {
    const f = fixture();
    const panorama = new THREE.DataTexture();
    const reentrantBackground = new THREE.Color("#abcdef");
    f.scene.background = panorama;
    f.scene.backgroundRotation.set(0.1, 0.75, 0.2);
    const initialRotation = f.scene.backgroundRotation.clone();
    vi.mocked(f.renderer.clear).mockImplementationOnce(() => {
      f.scene.background = reentrantBackground;
      f.scene.backgroundRotation.set(1, 2, 3);
    });
    vi.mocked(f.renderer.render).mockImplementation((renderedScene) => {
      if (renderedScene !== f.scene) return;
      expect(f.scene.background).toBe(panorama);
      expect(f.scene.backgroundRotation).toEqual(initialRotation);
    });

    await captureStudioBg3dRaster(f.adapter, {
      width: 2,
      height: 2,
      background: { color: "#ffffff", alpha: 1 },
      includeDepth: false,
    });

    expect(f.scene.background).toBe(panorama);
    expect(f.scene.backgroundRotation).toEqual(initialRotation);
  });

  it("rebakes an unscoped export without viewport-only shadow casters and preserves the viewport cache", async () => {
    const readback = deferred<THREE.TypedArray>(), f = fixture({ readback: readback.promise });
    const helper = new THREE.Group(), light = new THREE.DirectionalLight();
    const viewportMap = new THREE.WebGLRenderTarget(8, 8), outputMap = new THREE.WebGLRenderTarget(8, 8);
    const disposeViewport = vi.spyOn(viewportMap, "dispose"), disposeOutput = vi.spyOn(outputMap, "dispose");
    light.castShadow = true; light.shadow.map = viewportMap;
    registerStudioBg3dCaptureExcludedObject(helper);
    f.scene.add(helper, light);
    vi.mocked(f.renderer.render).mockImplementation((renderedScene) => {
      if (renderedScene !== f.scene) return;
      expect(helper.visible).toBe(false);
      expect(f.renderer.shadowMap.autoUpdate).toBe(true);
      expect(light.shadow.map).not.toBe(viewportMap);
      light.shadow.map = outputMap;
    });
    const pending = captureStudioBg3dRaster(f.adapter, {
      width: 2, height: 2, background: { color: "#ffffff", alpha: 1 }, includeDepth: false,
    });
    expect(f.renderer.render).toHaveBeenCalled();
    expect(helper.visible).toBe(true);
    expect(light.shadow.map).toBe(viewportMap);
    expect(f.renderer.shadowMap.autoUpdate).toBe(false);
    expect(disposeOutput).not.toHaveBeenCalled();
    readback.resolve(new Uint8Array(16));
    await pending;
    expect(disposeOutput).toHaveBeenCalledOnce();
    expect(disposeViewport).not.toHaveBeenCalled();
    viewportMap.dispose();
  });

  it("restores renderer and helper visibility before color/depth GPU fences settle", async () => {
    const colorReadback = deferred<THREE.TypedArray>();
    const depthReadback = deferred<Float32Array>();
    const f = fixture({ readback: colorReadback.promise });
    const depthProjection = { kind: "perspective" as const, nearMeters: f.camera.near, farMeters: f.camera.far };
    const visibleHelper = new THREE.Group();
    registerStudioBg3dCaptureExcludedObject(visibleHelper);
    const alreadyHiddenHelper = new THREE.Group();
    registerStudioBg3dCaptureExcludedObject(alreadyHiddenHelper);
    alreadyHiddenHelper.visible = false;
    const importedLookingNode = new THREE.Group();
    importedLookingNode.userData.studioCaptureExcluded = true;
    const beautyOnlyContactShadow = new THREE.Group();
    registerStudioBg3dDepthExcludedObject(beautyOnlyContactShadow);
    f.scene.add(
      visibleHelper,
      alreadyHiddenHelper,
      importedLookingNode,
      beautyOnlyContactShadow,
    );
    const panorama = new THREE.DataTexture();
    f.scene.background = panorama;
    vi.mocked(f.renderer.render).mockImplementation((renderedScene) => {
      if (renderedScene !== f.scene) return;
      expect(f.scene.background).toBeNull();
      expect(visibleHelper.visible).toBe(false);
      expect(alreadyHiddenHelper.visible).toBe(false);
      expect(importedLookingNode.visible).toBe(true);
      expect(beautyOnlyContactShadow.visible).toBe(true);
    });
    captureDepthMock.mockImplementationOnce(() => {
      expect(visibleHelper.visible).toBe(false);
      expect(alreadyHiddenHelper.visible).toBe(false);
      expect(importedLookingNode.visible).toBe(true);
      return depthReadback.promise;
    });

    const pending = captureStudioBg3dRaster(f.adapter, {
      width: 2,
      height: 2,
      background: { color: "#fedcba", alpha: 0 },
      includeDepth: true,
    });

    expect(captureDepthMock).toHaveBeenCalledWith({
      renderer: f.renderer,
      scene: f.scene,
      camera: f.camera,
      width: 2,
      height: 2,
    });
    expectLiveRendererStateRestored(f);
    expect(f.scene.background).toBe(panorama);
    expect(visibleHelper.visible).toBe(true);
    expect(alreadyHiddenHelper.visible).toBe(false);
    expect(importedLookingNode.visible).toBe(true);
    expect(beautyOnlyContactShadow.visible).toBe(true);

    // GPU fence를 기다리는 동안 live 카메라가 바뀌어도 픽셀의 원래 깊이 해석을 유지한다.
    f.camera.near = 1; f.camera.far = 5000; f.camera.updateProjectionMatrix();
    colorReadback.resolve(f.bottomUpRgba);
    const depth = Float32Array.from([0, 0.25, 0.75, 1]);
    depthReadback.resolve(depth);
    await expect(pending).resolves.toMatchObject({ depth, depthProjection });
  });

  it("restores state and disposes both temporary targets when color or depth readback fails", async () => {
    const colorFailure = new Error("color GPU readback failed");
    const colorReadback = deferred<THREE.TypedArray>();
    const failedColor = fixture({ readback: colorReadback.promise });
    const colorTargetDispose = vi.spyOn(THREE.WebGLRenderTarget.prototype, "dispose");
    const colorPending = captureStudioBg3dRaster(failedColor.adapter, {
      width: 2,
      height: 2,
      background: { color: "#ffffff", alpha: 1 },
      includeDepth: false,
    });
    expectLiveRendererStateRestored(failedColor);
    colorReadback.reject(colorFailure);
    await expect(colorPending).rejects.toBe(colorFailure);
    expect(colorTargetDispose).toHaveBeenCalledTimes(2);

    const depthFailure = new Error("depth GPU readback failed");
    const failedDepth = fixture();
    const depthTargetDispose = vi.spyOn(THREE.WebGLRenderTarget.prototype, "dispose");
    captureDepthMock.mockRejectedValueOnce(depthFailure);
    await expect(
      captureStudioBg3dRaster(failedDepth.adapter, {
        width: 2,
        height: 2,
        background: { color: "#ffffff", alpha: 1 },
        includeDepth: true,
      })
    ).rejects.toBe(depthFailure);
    expectLiveRendererStateRestored(failedDepth);
    // The first spy remains active, so count only calls made after its previous two disposals.
    expect(depthTargetDispose).toHaveBeenCalledTimes(4);
  });

  it("keeps submitted color and export shadows alive when the next pass throws synchronously", async () => {
    const fence = deferred<THREE.TypedArray>(), f = fixture({ readback: fence.promise });
    const light = new THREE.DirectionalLight();
    const viewportMap = new THREE.WebGLRenderTarget(8, 8), outputMap = new THREE.WebGLRenderTarget(8, 8);
    const disposeOutput = vi.spyOn(outputMap, "dispose"), disposeViewport = vi.spyOn(viewportMap, "dispose");
    const failure = new Error("depth submission failed"); light.castShadow = true; light.shadow.map = viewportMap; f.scene.add(light);
    vi.mocked(f.renderer.render).mockImplementation((renderedScene) => {
      if (renderedScene === f.scene) light.shadow.map = outputMap;
    });
    captureDepthMock.mockImplementationOnce(() => { throw failure; });
    const pending = f.adapter.capture({ width: 2, height: 2, includeDepth: true,
      background: { color: "#ffffff", alpha: 1 } });
    const rejected = expect(pending).rejects.toBe(failure); let settled = false;
    void pending.then(() => { settled = true; }, () => { settled = true; });
    try {
      await new Promise(resolve => setTimeout(resolve, 0));
      expectLiveRendererStateRestored(f);
      expect(light.shadow.map).toBe(viewportMap);
      expect(settled).toBe(false); expect(disposeOutput).not.toHaveBeenCalled();
    } finally {
      fence.resolve(f.bottomUpRgba); await rejected;
    }
    expect(disposeOutput).toHaveBeenCalledOnce(); expect(disposeViewport).not.toHaveBeenCalled(); viewportMap.dispose();
  });

  it("restores state when the offscreen color scene pass throws before readback submission", async () => {
    const f = fixture();
    const failure = new Error("offscreen scene render failed");
    const targetDispose = vi.spyOn(THREE.WebGLRenderTarget.prototype, "dispose");
    vi.mocked(f.renderer.render).mockImplementationOnce(() => {
      throw failure;
    });

    await expect(
      captureStudioBg3dRaster(f.adapter, {
        width: 2,
        height: 2,
        background: { color: "#ffffff", alpha: 1 },
        includeDepth: false,
      })
    ).rejects.toBe(failure);
    expectLiveRendererStateRestored(f);
    expect(targetDispose).toHaveBeenCalledTimes(2);
  });

  it("rejects non-Three runtime objects at the factory boundary", () => {
    expect(() =>
      createStudioBg3dThreeWebglCaptureAdapter({
        renderer: {} as THREE.WebGLRenderer,
        scene: new THREE.Scene(),
        camera: new THREE.PerspectiveCamera(),
      })
    ).toThrow(/requires/u);
  });
});


describe("WebGL HDR capture compatibility", () => {
  it("preserves HDR before tone mapping when float render targets are supported", async () => {
    const f = fixture({ floatColorBuffer: true });
    expect(f.adapter.implementationRevision).toBe("studio-three-webgl-capture-adapter-v12-hdr-manuscript-ink");
    await f.adapter.capture({ width: 2, height: 2, includeDepth: false,
      background: { color: "#ffffff", alpha: 0 } });
    const sceneTarget = vi.mocked(f.renderer.setRenderTarget).mock.calls[0]?.[0];
    const sceneTexture = sceneTarget?.texture;
    expect(sceneTexture && !Array.isArray(sceneTexture) && sceneTexture.type).toBe(THREE.HalfFloatType);
    const output = vi.mocked(f.renderer.readRenderTargetPixelsAsync).mock.calls[0]?.[0];
    const outputTexture = output?.texture;
    expect(outputTexture && !Array.isArray(outputTexture) && outputTexture.type).toBe(THREE.UnsignedByteType);
    expectLiveRendererStateRestored(f);
  });

  it("clears transparent captures to black alpha 0 with NearestFilter and WebGL2 MSAA to prevent halo and edge blur", async () => {
    const f = fixture({
      capabilities: { isWebGL2: true, maxSamples: 8 },
      getContext: () => ({ getContextAttributes: () => ({ antialias: true }) }),
    });

    await f.adapter.capture({
      width: 4,
      height: 4,
      includeDepth: false,
      background: { color: "#ffffff", alpha: 0 },
    });

    const sceneTarget = vi.mocked(f.renderer.setRenderTarget).mock.calls[0]?.[0];
    const sceneTexture = sceneTarget?.texture;
    expect(sceneTarget?.samples).toBe(4);
    expect(sceneTexture && !Array.isArray(sceneTexture) && sceneTexture.minFilter).toBe(THREE.NearestFilter);
    expect(sceneTexture && !Array.isArray(sceneTexture) && sceneTexture.magFilter).toBe(THREE.NearestFilter);
    // Transparent scene & output clears must use black (0x000000, 0), never (#ffffff, 0), so
    // straight-alpha unpremultiply never turns edge pixels into a white halo.
    const clearCalls = vi.mocked(f.renderer.setClearColor).mock.calls.map(([color, alpha]) => ({
      color: new THREE.Color(color).getHex(),
      alpha,
    }));
    expect(clearCalls[0]).toEqual({ color: 0x000000, alpha: 0 });
    expect(clearCalls[1]).toEqual({ color: 0x000000, alpha: 0 });
    expectLiveRendererStateRestored(f);
  });
});

describe("캡처 MSAA의 실제 컨텍스트 권위", () => {
  it.each([
    { antialias: true, maxSamples: 8, expected: 4 },
    { antialias: true, maxSamples: 2, expected: 2 },
    { antialias: false, maxSamples: 8, expected: 0 },
    { antialias: true, maxSamples: 0, expected: 0 },
    { antialias: true, maxSamples: -1, expected: 0 },
    { antialias: true, maxSamples: 1.5, expected: 0 },
    { antialias: true, maxSamples: NaN, expected: 0 },
    { antialias: true, maxSamples: Infinity, expected: 0 },
    { antialias: true, maxSamples: undefined, expected: 0 },
  ])("실제 AA=$antialias, 기기 한도=$maxSamples이면 scene samples=$expected", async ({ antialias, maxSamples, expected }) => {
    const f = fixture({ capabilities: { isWebGL2: true, maxSamples },
      getContext: () => ({ getContextAttributes: () => ({ antialias }) }) });
    // Three의 공개 계약에 없는 동명 필드는 실제 컨텍스트와 반대로 설정해도 신뢰하지 않는다.
    Object.defineProperty(f.renderer, "antialias", { value: !antialias });
    await f.adapter.capture({ width: 2, height: 2, includeDepth: false, background: { color: "#ffffff", alpha: 0 } });
    const sceneTarget = vi.mocked(f.renderer.setRenderTarget).mock.calls[0]?.[0];
    expect(sceneTarget).toBeInstanceOf(THREE.WebGLRenderTarget);
    expect(sceneTarget?.samples).toBe(expected);
    expect(vi.mocked(f.renderer.readRenderTargetPixelsAsync).mock.calls[0]?.[0].samples).toBe(0);
    expectLiveRendererStateRestored(f);
  });

  it.each<{ name: string; getContext: FixtureOptions["getContext"] }>([
    { name: "이전 가짜 renderer에 getContext 없음", getContext: undefined },
    { name: "컨텍스트 없음", getContext: () => null },
    { name: "속성 조회 함수 없음", getContext: () => ({}) },
    { name: "소실된 컨텍스트의 null 속성", getContext: () => ({ getContextAttributes: () => null }) },
    { name: "AA 속성 없음", getContext: () => ({ getContextAttributes: () => ({}) }) },
    { name: "컨텍스트 조회 실패", getContext: () => { throw new Error("컨텍스트 조회 실패"); } },
    { name: "속성 조회 실패", getContext: () => ({ getContextAttributes: () => { throw new Error("속성 조회 실패"); } }) },
  ])("$name이면 임의 renderer.antialias=true여도 MSAA를 끈다", async ({ getContext }) => {
    const f = fixture({ capabilities: { isWebGL2: true, maxSamples: 8 }, getContext });
    Object.defineProperty(f.renderer, "antialias", { value: true });
    await f.adapter.capture({ width: 2, height: 2, includeDepth: false, background: { color: "#ffffff", alpha: 0 } });
    expect(vi.mocked(f.renderer.setRenderTarget).mock.calls[0]?.[0]?.samples).toBe(0);
    expectLiveRendererStateRestored(f);
  });

  it.each(["single", "tiled", "six-pass"])("%s 제출마다 현재 컨텍스트 AA를 다시 확인하고 출력 target은 단일 샘플을 유지한다", async (mode) => {
    let antialias = true;
    const f = fixture({ capabilities: { isWebGL2: true, maxSamples: 8 },
      getContext: () => ({ getContextAttributes: () => ({ antialias }) }) });
    captureDepthMock.mockResolvedValue(new Float32Array(4));
    const session = mode === "tiled" ? f.adapter.createTiledCapture?.() : undefined;
    if (mode === "tiled" && !session) throw new Error("타일 출력 연결 없음");
    try {
      for (const enabled of [true, false]) {
        antialias = enabled;
        vi.mocked(f.renderer.setRenderTarget).mockClear();
        vi.mocked(f.renderer.readRenderTargetPixelsAsync).mockClear();
        const request = { width: 2, height: 2, includeDepth: mode === "six-pass", includeSixPass: mode === "six-pass",
          background: { color: "#ffffff", alpha: 0 } };
        if (session) await session.capture(request, { fullWidth: 4, fullHeight: 4, x: 0, y: 0, width: 2, height: 2 });
        else await f.adapter.capture(request);
        expect(vi.mocked(f.renderer.setRenderTarget).mock.calls[0]?.[0]).toMatchObject({
          samples: enabled ? 4 : 0, depthBuffer: true, resolveDepthBuffer: false,
        });
        for (const [outputTarget] of vi.mocked(f.renderer.readRenderTargetPixelsAsync).mock.calls) expect(outputTarget.samples).toBe(0);
        expectLiveRendererStateRestored(f);
      }
    } finally { session?.dispose(); }
  });
});


function softwareFixture() {
  const f = fixture({ floatColorBuffer: true, capabilities: { isWebGL2: true, maxSamples: 4 } });
  Object.assign(f.renderer, {
    autoClearColor: true, autoClearDepth: true,
    getContext: () => ({
      getContextAttributes: () => ({ antialias: true }),
      getExtension: () => ({ UNMASKED_RENDERER_WEBGL: 0x9246 }),
      getParameter: () => "ANGLE (SwiftShader Device (Subzero))",
    }),
  });
  const adapter = createStudioBg3dThreeWebglCaptureAdapter(f);
  return { ...f, adapter };
}

it("소프트웨어 원고는 카메라를 고정하고 색상과 깊이를 두 번 지우지 않으며 HDR과 4배 샘플을 유지한다", async () => {
  const f = softwareFixture();
  const { captureSoftwareManuscript: capture } = f.adapter;
  if (!capture) throw new Error("소프트웨어 렌더러를 인식하지 못했습니다.");
  const view = f.camera.projectionMatrix.clone();
  const clears: boolean[] = [];
  vi.mocked(f.renderer.render).mockImplementation(() => { clears.push(f.renderer.autoClear); });
  const image = await capture({
    width: 2048, height: 1081, background: { color: "#ffffff", alpha: 0 }, includeDepth: false, manuscriptCastInk: true,
  }, vi.fn());
  expect(image.rgba.length).toBe(2048 * 1081 * 4);
  expect(f.camera.projectionMatrix).toEqual(view);
  expect(clears).toEqual([true, false, true, false]);
  expect(f.renderer.clear).not.toHaveBeenCalled();
  const targets = vi.mocked(f.renderer.setRenderTarget).mock.calls
    .map(call => call[0]).filter(target => target?.samples === 4);
  expect(targets).toHaveLength(2);
  for (const target of targets) {
    expect(target?.texture).toMatchObject({ type: THREE.HalfFloatType });
    expect(target?.height).toBeLessThan(560);
  }
  expectLiveRendererStateRestored(f);
});

it.each([
  [THREE.UVMapping, 1, 1],
  [THREE.UVMapping, 0, 2],
  [THREE.EquirectangularReflectionMapping, 1, 2],
] as const)("배경 매핑 %i, 불투명도 %i에서 한 장짜리 사진의 UV를 나눠 그리지 않는다", async (mapping, alpha, count) => {
  const f = softwareFixture();
  if (!f.adapter.captureSoftwareManuscript) throw new Error("소프트웨어 렌더러가 필요해요.");
  const background = new THREE.Texture();
  background.mapping = mapping;
  f.scene.background = background;
  const image = await f.adapter.captureSoftwareManuscript({
    width: 2048, height: 1081, background: { color: "#ffffff", alpha }, includeDepth: false,
  }, vi.fn());
  expect(image.rgba.length).toBe(2048 * 1081 * 4);
  expect(vi.mocked(f.renderer.render).mock.calls.filter(([scene]) => scene === f.scene)).toHaveLength(count);
  expect(f.scene.background).toBe(background);
  expectLiveRendererStateRestored(f);
  background.dispose();
});

it("다음 구간 전에 인물 위치가 달라지면 원고를 섞거나 한 번 더 그리지 않는다", async () => {
  const f = softwareFixture();
  const actor = new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.MeshBasicMaterial());
  f.scene.add(actor);
  const { captureSoftwareManuscript: capture } = f.adapter;
  if (!capture) throw new Error("소프트웨어 렌더러를 인식하지 못했습니다.");
  vi.mocked(f.renderer.readRenderTargetPixelsAsync).mockImplementationOnce(async (_target, _x, _y, _width, _height, pixels) => {
    actor.position.x += 1;
    return pixels;
  });
  await expect(capture({
    width: 2048, height: 1080, includeDepth: false, background: { color: "#ffffff", alpha: 1 },
  }, vi.fn())).rejects.toThrow("원고 분할 캡처 중 장면이 변경");
  expect(f.renderer.readRenderTargetPixelsAsync).toHaveBeenCalledOnce();
  expectLiveRendererStateRestored(f);
});

it("일반 렌더러에서 행이 홀수면 가운데를 보존하고 반환 뒤에도 원고 픽셀을 소유한다", async () => {
  const f = fixture();
  expect(f.adapter.captureSoftwareManuscript).toBeUndefined();
  const result = await captureStudioBg3dRaster(f.adapter, {
    width: 1, height: 5, includeDepth: false, background: { color: "#ffffff", alpha: 1 },
  });
  const input = vi.mocked(f.renderer.readRenderTargetPixelsAsync).mock.calls[0][5];
  if (!(input instanceof Uint8Array)) throw new Error("픽셀 버퍼를 찾을 수 없습니다.");
  input.fill(0);
  expect(result.rgba).toEqual(Uint8ClampedArray.from([
    0, 0, 0, 0, 10, 11, 12, 0, 7, 8, 9, 64, 4, 5, 6, 128, 1, 2, 3, 255,
  ]));
});

it("keeps WebGL color targets alive after a restoration error until readback finishes", async () => {
  const fence = deferred<THREE.TypedArray>();
  const f = fixture({ readback: fence.promise });
  const original = f.renderer.setRenderTarget.bind(f.renderer);
  vi.mocked(f.renderer.setRenderTarget).mockImplementation((target, cube, mip) => {
    if (target === f.initialTarget) throw new Error("restore failed");
    original(target, cube, mip);
  });
  const dispose = vi.spyOn(THREE.WebGLRenderTarget.prototype, "dispose");
  const pending = f.adapter.capture({ width: 2, height: 2, includeDepth: false,
    background: { color: "#000000", alpha: 0 } });
  const rejected = expect(pending).rejects.toThrow("restore failed");
  expect(dispose).not.toHaveBeenCalled();
  fence.resolve(new Uint8Array(16));
  await rejected;
  expect(dispose).toHaveBeenCalledTimes(2);
});


describe("순차 6패스 WebGL 캡처", () => {
  it("이전 fence·target 정리가 끝나야 다음 패스를 시작하고 라이브 helper와 카메라는 복원한다", async () => {
    const f = fixture();
    const gates = Array.from({ length: 4 }, () => deferred<THREE.TypedArray>());
    const depthGate = deferred<Float32Array>();
    const targetDispose = vi.spyOn(THREE.WebGLRenderTarget.prototype, "dispose");
    const helper = new THREE.Group(), beautyOnly = new THREE.Group();
    registerStudioBg3dCaptureExcludedObject(helper); registerStudioBg3dDepthExcludedObject(beautyOnly);
    f.scene.add(helper, beautyOnly);
    const sourceMaterial = new THREE.MeshStandardMaterial({ color: "#806020" });
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), sourceMaterial); f.scene.add(mesh);
    let readbackIndex = 0;
    vi.mocked(f.renderer.readRenderTargetPixelsAsync).mockImplementation((_target, _x, _y, _width, _height, pixels) => {
      pixels.set(f.bottomUpRgba);
      const gate = gates[readbackIndex++];
      if (!gate) throw new Error("예상하지 않은 GPU 제출");
      return gate.promise;
    });
    captureDepthMock.mockImplementationOnce(() => depthGate.promise);
    const frozenCameras: THREE.Camera[] = [];
    vi.mocked(f.renderer.render).mockImplementation((renderedScene, camera) => {
      if (renderedScene !== f.scene) return;
      expect(helper.visible).toBe(false); expect(beautyOnly.visible).toBe(false);
      frozenCameras.push(camera);
    });
    const pending = captureStudioBg3dRaster(f.adapter, { width: 2, height: 2, includeDepth: true,
      includeNormals: true, includeSixPass: true, background: { color: "#ffffff", alpha: 0 } });
    expect(readbackIndex).toBe(1); expect(captureDepthMock).not.toHaveBeenCalled();
    expectLiveRendererStateRestored(f); expect(helper.visible).toBe(true); expect(beautyOnly.visible).toBe(true);
    f.camera.position.x = 99; f.camera.far = 9000; f.camera.updateProjectionMatrix();
    gates[0].resolve(f.bottomUpRgba);
    await vi.waitFor(() => expect(captureDepthMock).toHaveBeenCalledOnce());
    expect(targetDispose).toHaveBeenCalledTimes(2); expect(readbackIndex).toBe(1);
    expect(helper.visible).toBe(true); expect(beautyOnly.visible).toBe(true);
    depthGate.resolve(new Float32Array(4));
    await vi.waitFor(() => expect(readbackIndex).toBe(2));
    expect(targetDispose).toHaveBeenCalledTimes(2); expectLiveRendererStateRestored(f);
    gates[1].resolve(f.bottomUpRgba);
    await vi.waitFor(() => expect(readbackIndex).toBe(3));
    expect(targetDispose).toHaveBeenCalledTimes(3); expect(mesh.material).toBe(sourceMaterial);
    expect(helper.visible).toBe(true); expect(beautyOnly.visible).toBe(true);
    gates[2].resolve(f.bottomUpRgba);
    await vi.waitFor(() => expect(readbackIndex).toBe(4));
    expect(targetDispose).toHaveBeenCalledTimes(5); expect(mesh.material).toBe(sourceMaterial);
    gates[3].resolve(f.bottomUpRgba);
    const result = await pending;
    expect(targetDispose).toHaveBeenCalledTimes(7);
    expect(frozenCameras.every((camera) => camera === frozenCameras[0] && camera !== f.camera && camera.position.x === 0)).toBe(true);
    expect(captureDepthMock.mock.calls[0]?.[0].camera).toBe(frozenCameras[0]);
    expect(result.linearDepthFarMeters).toBe(2000); expect(result.flatColorRgba).toBeDefined();
    expect(result.shadowRgba).toBeDefined(); expect(result.normalRgba).toBeDefined();
    expectLiveRendererStateRestored(f); expect(mesh.material).toBe(sourceMaterial);
    mesh.geometry.dispose(); sourceMaterial.dispose();
  });

  it("마지막 그림자 복사가 실패해도 모든 target·임시 재질을 정리한다", async () => {
    const f = fixture();
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial()); f.scene.add(mesh);
    const original = mesh.material;
    const materialDispose = vi.spyOn(THREE.Material.prototype, "dispose");
    const targetDispose = vi.spyOn(THREE.WebGLRenderTarget.prototype, "dispose");
    captureDepthMock.mockResolvedValueOnce(new Float32Array(4));
    const failure = new Error("그림자 복사 실패");
    vi.mocked(f.renderer.readRenderTargetPixelsAsync)
      .mockImplementationOnce(async (_target, _x, _y, _width, _height, pixels) => pixels)
      .mockImplementationOnce(async (_target, _x, _y, _width, _height, pixels) => pixels)
      .mockRejectedValueOnce(failure);
    await expect(captureStudioBg3dRaster(f.adapter, { width: 2, height: 2, includeDepth: true,
      includeSixPass: true, background: { color: "#ffffff", alpha: 0 } })).rejects.toBe(failure);
    expect(targetDispose).toHaveBeenCalledTimes(6); expect(materialDispose).toHaveBeenCalledTimes(5);
    expect(mesh.material).toBe(original); expectLiveRendererStateRestored(f);
    mesh.geometry.dispose(); original.dispose();
  });

  it("GPU 대기 중 장면이 변경되면 다음 패스와 혼합 결과 반환을 거부한다", async () => {
    const first = deferred<THREE.TypedArray>();
    const f = fixture({ readback: first.promise });
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial()); f.scene.add(mesh);
    const pending = captureStudioBg3dRaster(f.adapter, { width: 2, height: 2, includeDepth: true,
      includeSixPass: true, background: { color: "#ffffff", alpha: 0 } });
    const failure = expect(pending).rejects.toThrow(/장면이 변경/);
    mesh.rotation.y = 1;
    first.resolve(f.bottomUpRgba);
    await failure;
    expect(captureDepthMock).not.toHaveBeenCalled(); expectLiveRendererStateRestored(f);
    mesh.geometry.dispose(); mesh.material.dispose();
  });
});
