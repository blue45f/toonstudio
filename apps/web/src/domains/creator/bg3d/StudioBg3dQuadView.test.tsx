// @vitest-environment jsdom

import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

import { act, cleanup, render } from "@testing-library/react";
import { createRef, useEffect, type ReactNode } from "react";
import { BoxGeometry, Group, Matrix4, Mesh, MeshBasicMaterial, OrthographicCamera, PerspectiveCamera, Raycaster, Scene, Vector2 } from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StudioBg3dCanvasView } from "./StudioBg3dCanvasView";
import { StudioBg3dInsertDisplayContext } from "./studio-bg3d-insert-display";
import { STUDIO_BG3D_INFERENCE_RAYCAST_IGNORE_KEY } from "./studio-bg3d-inference-pointer";
import { isStudioBg3dOrthoQuadViewTarget, pickStudioBg3dEntityInSharedScene } from "./studio-bg3d-quad-view-pick";
import { markStudioBg3dShadowMapDirty } from "./studio-bg3d-shadow-dirty";

const require = createRequire(import.meta.url);

const harness = vi.hoisted(() => ({
  framesByScene: new Map<unknown, { callback: (state: unknown) => void; priority: number }>(),
  portalsByContainer: new Map<unknown, { container: unknown; options: unknown }>(),
  rootState: {} as Record<string, unknown>,
}));

vi.mock("@react-three/fiber", async () => {
  const React = await import("react");
  const PortalSceneContext = React.createContext<unknown>(null);
  return {
    useFrame: (callback: (state: unknown) => void, priority: number) => {
      const portalScene = React.useContext(PortalSceneContext);
      harness.framesByScene.set(portalScene, { callback, priority });
    },
    useThree: (select?: (state: unknown) => unknown) => (select ? select(harness.rootState) : harness.rootState),
    createPortal: (children: ReactNode, container: unknown, options: unknown) => {
      harness.portalsByContainer.set(container, { container, options });
      return React.createElement(PortalSceneContext.Provider, { value: container }, children);
    },
  };
});

class FakeResizeObserver {
  readonly disconnected = vi.fn();
  observe() {}
  disconnect() {
    this.disconnected();
  }
}

function createElementWithRect(rect: DOMRect, tagName: "div" | "canvas" = "div") {
  const element = document.createElement(tagName);
  vi.spyOn(element, "getBoundingClientRect").mockImplementation(() => rect);
  return element;
}

function createRenderer(canvasRect: DOMRect) {
  const domElement = createElementWithRect(canvasRect, "canvas");
  Object.assign(domElement, { width: canvasRect.width, height: canvasRect.height });
  return {
    autoClear: true,
    domElement,
    shadowMap: { autoUpdate: false, needsUpdate: false, enabled: true },
    setViewport: vi.fn(),
    setScissor: vi.fn(),
    setScissorTest: vi.fn(),
    getClearColor: vi.fn(),
    getClearAlpha: vi.fn(() => 1),
    setClearColor: vi.fn(),
    clear: vi.fn(),
    render: vi.fn(),
  };
}

beforeEach(() => {
  harness.framesByScene.clear();
  harness.portalsByContainer.clear();
  vi.stubGlobal("ResizeObserver", FakeResizeObserver);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Studio BG3D Quad View shared single-scene", () => {
  it("shares the main View Scene across all 3 ortho portals, bakes shadows once per dirty frame, and cleans up on toggle", () => {
    const rootScene = new Scene();
    const renderer = createRenderer(new DOMRect(0, 0, 800, 600));
    let shadowBakes = 0;
    renderer.render.mockImplementation(() => {
      if (renderer.shadowMap.needsUpdate) {
        shadowBakes += 1;
        renderer.shadowMap.needsUpdate = false;
      }
    });
    const setEvents = vi.fn();
    const invalidate = vi.fn<() => void>();
    harness.rootState = {
      scene: rootScene,
      gl: renderer,
      camera: new PerspectiveCamera(50, 1, 0.1, 200),
      events: { connected: "previous-target" },
      get: () => harness.rootState,
      setEvents,
      invalidate,
      pointer: new Vector2(),
      raycaster: new Raycaster(),
    };

    const sharedSceneRef = createRef<Scene | null>();
    const mainTrack = { current: createElementWithRect(new DOMRect(400, 0, 400, 300)) };
    const topTrack = { current: createElementWithRect(new DOMRect(0, 0, 400, 300)) };
    const frontTrack = { current: createElementWithRect(new DOMRect(0, 300, 400, 300)) };
    const rightTrack = { current: createElementWithRect(new DOMRect(400, 300, 400, 300)) };
    const windowAdd = vi.spyOn(window, "addEventListener");
    const windowRemove = vi.spyOn(window, "removeEventListener");

    let contentMounts = 0;
    let contentUnmounts = 0;
    function ScenePayload() {
      useEffect(() => {
        contentMounts += 1;
        return () => {
          contentUnmounts += 1;
        };
      }, []);
      return <mesh />;
    }

    const renderViews = (quad: boolean) => (
      <>
        {quad ? (
          <>
            <StudioBg3dCanvasView track={topTrack} sharedSceneRef={sharedSceneRef}><mesh /></StudioBg3dCanvasView>
            <StudioBg3dCanvasView track={frontTrack} sharedSceneRef={sharedSceneRef}><mesh /></StudioBg3dCanvasView>
            <StudioBg3dCanvasView track={rightTrack} sharedSceneRef={sharedSceneRef}><mesh /></StudioBg3dCanvasView>
          </>
        ) : null}
        <StudioBg3dCanvasView key="studio-bg3d-main-view" track={mainTrack} exposeSceneRef={sharedSceneRef}>
          <ScenePayload />
        </StudioBg3dCanvasView>
      </>
    );

    const view = render(renderViews(true));
    const portals = [...harness.portalsByContainer.keys()] as Scene[];
    expect(portals).toHaveLength(4);
    const [topScene, frontScene, rightScene, mainScene] = portals;
    expect(sharedSceneRef.current).toBe(mainScene);
    expect(contentMounts).toBe(1);
    expect(contentUnmounts).toBe(0);
    expect(topScene).not.toBe(mainScene);
    expect(frontScene).not.toBe(mainScene);
    expect(rightScene).not.toBe(mainScene);

    // sharedCharacterSceneContent lives only inside mainScene; all 3 ortho render passes must see it.
    const sharedCharacter = new Group();
    sharedCharacter.name = "shared-character-actor";
    mainScene.add(sharedCharacter);

    const entries = [
      { scene: topScene, camera: new OrthographicCamera() },
      { scene: frontScene, camera: new OrthographicCamera() },
      { scene: rightScene, camera: new OrthographicCamera() },
      { scene: mainScene, camera: new PerspectiveCamera(50, 1, 0.1, 200) },
    ];
    const runQuadFrame = () => act(() => {
      for (const entry of entries) {
        harness.framesByScene.get(entry.scene)?.callback({
          gl: renderer,
          camera: entry.camera,
          scene: entry.scene,
          invalidate,
          frameloop: "demand",
        });
      }
    });

    markStudioBg3dShadowMapDirty(renderer);
    runQuadFrame();
    expect(renderer.render).toHaveBeenCalledTimes(4);
    for (const [index, entry] of entries.entries()) {
      const [renderedScene, renderedCamera] = renderer.render.mock.calls[index]!;
      expect(renderedScene).toBe(mainScene);
      expect((renderedScene as Scene).getObjectByName("shared-character-actor")).toBe(sharedCharacter);
      expect(renderedCamera).toBe(entry.camera);
    }
    expect([topTrack, frontTrack, rightTrack, mainTrack].map(track => track.current.dataset.bg3dRenderedScene))
      .toEqual(Array(4).fill(mainScene.uuid));
    expect(shadowBakes).toBe(1);

    // Camera-only redraws reuse the baked shadow map.
    runQuadFrame();
    expect(renderer.render).toHaveBeenCalledTimes(8);
    expect(shadowBakes).toBe(1);

    // Toggling back to single view clears only the 3 ortho panes and keeps the main Scene and payload mounted.
    renderer.clear.mockClear();
    const addedBeforeToggle = windowAdd.mock.calls.length;
    const removedBeforeToggle = windowRemove.mock.calls.length;
    view.rerender(renderViews(false));
    expect(renderer.clear).toHaveBeenCalledTimes(3);
    expect([topTrack, frontTrack, rightTrack].every(track => track.current.dataset.bg3dRenderedScene === undefined)).toBe(true);
    expect(mainTrack.current.dataset.bg3dRenderedScene).toBe(mainScene.uuid);
    expect(windowRemove.mock.calls.length - removedBeforeToggle).toBeGreaterThan(0);
    expect(sharedSceneRef.current).toBe(mainScene);
    expect(contentMounts).toBe(1);
    expect(contentUnmounts).toBe(0);

    // Re-entering Quad View reuses the exact same main Scene instance without remounting sceneContent.
    view.rerender(renderViews(true));
    expect(sharedSceneRef.current).toBe(mainScene);
    expect(contentMounts).toBe(1);
    expect(contentUnmounts).toBe(0);

    // Stale unmount cleanup must not clobber a replacement Scene ref.
    const replacementScene = new Scene();
    sharedSceneRef.current = replacementScene;
    view.unmount();
    expect(mainTrack.current.dataset.bg3dRenderedScene).toBeUndefined();
    expect(contentUnmounts).toBe(1);
    expect(sharedSceneRef.current).toBe(replacementScene);
    expect(windowRemove.mock.calls.length).toBeGreaterThanOrEqual(addedBeforeToggle);

    // Normal main View unmount detaches exposeSceneRef cleanly to null.
    const ownRef = createRef<Scene | null>();
    const standalone = render(
      <StudioBg3dCanvasView track={mainTrack} exposeSceneRef={ownRef}><mesh /></StudioBg3dCanvasView>,
    );
    expect(ownRef.current).toBeInstanceOf(Scene);
    standalone.unmount();
    expect(ownRef.current).toBeNull();
  });

  it("updates a parented ortho camera matrixWorld and matrixWorldInverse before rendering the shared Scene", () => {
    const rootScene = new Scene();
    const renderer = createRenderer(new DOMRect(0, 0, 800, 600));
    const sharedSceneRef = createRef<Scene | null>();
    const mainScene = new Scene();
    sharedSceneRef.current = mainScene;
    const invalidate = vi.fn<() => void>();
    harness.rootState = {
      scene: rootScene,
      gl: renderer,
      camera: new PerspectiveCamera(50, 1, 0.1, 200),
      events: { connected: "previous-target" },
      get: () => harness.rootState,
      setEvents: vi.fn(),
      invalidate,
      pointer: new Vector2(),
      raycaster: new Raycaster(),
    };

    const track = { current: createElementWithRect(new DOMRect(0, 0, 400, 300)) };
    render(<StudioBg3dCanvasView track={track} sharedSceneRef={sharedSceneRef}><mesh /></StudioBg3dCanvasView>);
    const orthoPortalScene = [...harness.portalsByContainer.keys()][0] as Scene;
    const orthoCamera = new OrthographicCamera(-200, 200, 150, -150, -100, 100);
    orthoCamera.zoom = 40;
    orthoCamera.position.set(12, 8, 6);
    orthoCamera.lookAt(0, 1, 0);
    orthoPortalScene.add(orthoCamera);
    orthoPortalScene.position.set(2, 0, 0);
    // Simulate OrbitControls disabled / camera moved without matrixWorld refresh.
    orthoCamera.matrixWorld.identity();
    orthoCamera.matrixWorldInverse.identity();

    const expectedWorld = new Matrix4();
    const expectedInverse = new Matrix4();
    const observed: { world: Matrix4 | null; inverse: Matrix4 | null } = { world: null, inverse: null };
    renderer.render.mockImplementation((_scene, cam) => {
      observed.world = (cam as OrthographicCamera).matrixWorld.clone();
      observed.inverse = (cam as OrthographicCamera).matrixWorldInverse.clone();
    });

    act(() => harness.framesByScene.get(orthoPortalScene)?.callback({
      gl: renderer,
      camera: orthoCamera,
      scene: orthoPortalScene,
      invalidate,
      frameloop: "demand",
    }));

    orthoPortalScene.updateWorldMatrix(true, true);
    expectedWorld.copy(orthoCamera.matrixWorld);
    expectedInverse.copy(expectedWorld).invert();
    expect(observed.world?.elements).toEqual(expectedWorld.elements);
    expect(observed.inverse?.elements).toEqual(expectedInverse.elements);
    expect(renderer.render).toHaveBeenCalledExactlyOnceWith(mainScene, orthoCamera);
  });

  it("picks visible entities and ignores hidden/helper objects in the shared Scene without misfiring on drags", () => {
    const sharedScene = new Scene();
    const box = new BoxGeometry(2, 2, 2);
    const mat = new MeshBasicMaterial();
    const helper = new Mesh(box, mat);
    helper.position.set(0, 0, 4);
    const hiddenGroup = new Group();
    hiddenGroup.visible = false;
    hiddenGroup.userData = { studioBg3dEntityId: "hidden-box" };
    const hiddenMesh = new Mesh(box, mat);
    hiddenMesh.position.set(0, 0, 3);
    hiddenGroup.add(hiddenMesh);
    const ignoredGroup = new Group();
    ignoredGroup.userData = { studioBg3dEntityId: "ignored-box", [STUDIO_BG3D_INFERENCE_RAYCAST_IGNORE_KEY]: true };
    const ignoredMesh = new Mesh(box, mat);
    ignoredMesh.position.set(0, 0, 2);
    ignoredGroup.add(ignoredMesh);
    const targetGroup = new Group();
    targetGroup.userData = { studioBg3dEntityId: "prim-target" };
    const targetMesh = new Mesh(box, mat);
    targetGroup.add(targetMesh);
    sharedScene.add(helper, hiddenGroup, ignoredGroup, targetGroup);
    sharedScene.updateMatrixWorld(true);

    const portalScene = new Scene();
    const orthoCamera = new OrthographicCamera(-5, 5, 5, -5, -100, 100);
    orthoCamera.position.set(0, 0, 15);
    orthoCamera.lookAt(0, 0, 0);
    portalScene.add(orthoCamera);
    orthoCamera.matrixWorld.identity();
    orthoCamera.matrixWorldInverse.identity();

    expect(pickStudioBg3dEntityInSharedScene(sharedScene, orthoCamera, 0, 0)).toBe("prim-target");
    expect(pickStudioBg3dEntityInSharedScene(sharedScene, orthoCamera, 0.95, 0.95)).toBeNull();

    const rootScene = new Scene();
    const renderer = createRenderer(new DOMRect(0, 0, 800, 600));
    const sharedSceneRef = createRef<Scene | null>();
    sharedSceneRef.current = sharedScene;
    const onPick = vi.fn();
    harness.rootState = {
      scene: rootScene, gl: renderer, camera: orthoCamera, events: { connected: "previous-target" },
      get: () => harness.rootState, setEvents: vi.fn(), invalidate: vi.fn(), pointer: new Vector2(), raycaster: new Raycaster(),
    };
    const trackEl = createElementWithRect(new DOMRect(0, 0, 400, 300));
    const childEl = document.createElement("span");
    trackEl.append(childEl);
    expect(isStudioBg3dOrthoQuadViewTarget(childEl, [trackEl])).toBe(true);
    expect(isStudioBg3dOrthoQuadViewTarget(document.body, [trackEl])).toBe(false);

    const mounted = render(<StudioBg3dCanvasView track={{ current: trackEl }} sharedSceneRef={sharedSceneRef} onSharedScenePick={onPick}><mesh /></StudioBg3dCanvasView>);
    const fire = (type: string, init: PointerEventInit) => trackEl.dispatchEvent(new MouseEvent(type, { bubbles: true, button: 0, clientX: 200, clientY: 150, ...init }));
    // Short click selects hit entity; drag past slop does not fire pick.
    fire("pointerdown", {});
    fire("pointerup", { shiftKey: true });
    expect(onPick).toHaveBeenCalledExactlyOnceWith("prim-target", true);
    fire("pointerdown", { clientX: 200, clientY: 150 });
    fire("pointerup", { clientX: 220, clientY: 150 });
    expect(onPick).toHaveBeenCalledOnce();
    mounted.unmount();
    fire("pointerdown", {});
    fire("pointerup", {});
    expect(onPick).toHaveBeenCalledOnce();
    box.dispose();
    mat.dispose();
  });

  it("picks objects within the signed orthographic clip volume and rejects clipped geometry", () => {
    const scene = new Scene();
    const portal = new Scene();
    const camera = new OrthographicCamera(-5, 5, 5, -5, -100, 100);
    camera.position.set(0, 0, 15);
    portal.add(camera);
    const geometry = new BoxGeometry(1, 1, 1);
    const material = new MeshBasicMaterial();
    const addBox = (id: string, x: number, z: number) => {
      const mesh = new Mesh(geometry, material);
      mesh.userData = { studioBg3dEntityId: id };
      mesh.position.set(x, 0, z);
      scene.add(mesh);
    };
    // Negative near plane includes geometry behind the camera position.
    addBox("behind-camera-visible", 0, 25);
    addBox("in-front-visible", 0, 0);
    // These are wholly outside the rendered [-100, 100] clip interval.
    addBox("past-near", 0, 120);
    addBox("past-far", 3, -90);
    scene.updateMatrixWorld(true);
    expect(pickStudioBg3dEntityInSharedScene(scene, camera, 0, 0)).toBe("behind-camera-visible");
    expect(pickStudioBg3dEntityInSharedScene(scene, camera, 0.6, 0)).toBeNull();
    geometry.dispose();
    material.dispose();
  });

  it("skips rendering and avoids touching viewport/scissor/shadow/clear state while sharedSceneRef is null", () => {
    const rootScene = new Scene();
    const renderer = createRenderer(new DOMRect(0, 0, 800, 600));
    Object.assign(renderer, { isWebGLRenderer: true, getRenderTarget: () => null });
    renderer.shadowMap.needsUpdate = true;
    const camera = new OrthographicCamera();
    const invalidate = vi.fn<() => void>();
    harness.rootState = {
      scene: rootScene,
      gl: renderer,
      camera,
      events: { connected: "previous-target" },
      get: () => harness.rootState,
      setEvents: vi.fn(),
      invalidate,
      pointer: new Vector2(),
      raycaster: new Raycaster(),
    };
    const emptySceneRef = createRef<Scene | null>();
    const track = { current: createElementWithRect(new DOMRect(0, 0, 400, 300)) };
    const hold = new AbortController();
    render(
      <StudioBg3dInsertDisplayContext.Provider value={hold.signal}>
        <StudioBg3dCanvasView track={track} sharedSceneRef={emptySceneRef}><mesh /></StudioBg3dCanvasView>
      </StudioBg3dInsertDisplayContext.Provider>,
    );
    const portalScene = [...harness.portalsByContainer.keys()][0] as Scene;
    act(() => harness.framesByScene.get(portalScene)?.callback({
      gl: renderer,
      camera,
      scene: portalScene,
      invalidate,
      frameloop: "demand",
    }));
    expect(renderer.render).not.toHaveBeenCalled();
    expect(renderer.clear).not.toHaveBeenCalled();
    expect(renderer.setViewport).not.toHaveBeenCalled();
    expect(renderer.setScissor).not.toHaveBeenCalled();
    expect(renderer.setScissorTest).not.toHaveBeenCalled();
    expect(renderer.shadowMap.needsUpdate).toBe(true);
  });

  it("keeps sceneContent mounted once inside StudioBg3dEditorSceneGraph and wires sharedSceneRef into all 3 ortho Views", () => {
    const viewportSource = readFileSync(require.resolve("./StudioBg3dEditorViewport.tsx"), "utf8");
    const sceneGraphSource = readFileSync(require.resolve("./StudioBg3dEditorSceneGraph.tsx"), "utf8");

    expect(viewportSource).not.toContain("{sceneContent}");
    expect(viewportSource).toContain('key="studio-bg3d-main-view"\n                    exposeSceneRef={sharedMainSceneRef}');
    expect(viewportSource).toContain("isStudioBg3dOrthoQuadViewTarget(event.target, [viewTopRef.current, viewFrontRef.current, viewRightRef.current])");
    for (const refName of ["viewTopRef", "viewFrontRef", "viewRightRef"]) {
      const tagStart = viewportSource.indexOf(`<View track={${refName}`);
      expect(tagStart).toBeGreaterThan(-1);
      const tagEnd = viewportSource.indexOf("</View>", tagStart);
      const block = viewportSource.slice(tagStart, tagEnd);
      expect(block).toContain("sharedSceneRef={sharedMainSceneRef}");
      expect(block).toContain("onSharedScenePick={handleOrthoScenePick}");
      expect(block).toContain("<OrthographicCamera");
      expect(block).toContain("<OrbitControls");
      expect(block).not.toContain("sceneContent");
    }
    expect(sceneGraphSource.match(/\{sceneContent\}/gu)).toHaveLength(1);
    expect(sceneGraphSource.match(/\{sharedCharacterSceneContent\}/gu)).toHaveLength(1);
  });
});
