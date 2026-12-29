// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { BoxGeometry, Group, Mesh, MeshBasicMaterial, Texture } from "three";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { StudioUnifiedAssetPreviewSurface } from "../StudioUnifiedAssetPreviewSurface";

const gpu = vi.hoisted(() => ({
  create: vi.fn(), render: vi.fn(), dispose: vi.fn(), forceContextLoss: vi.fn(),
  loadAsync: vi.fn(), encode: vi.fn(() => "data:image/webp;base64,AAAA"),
}));

vi.mock("../bg3d/studio-bg3d-gltf-loader", () => ({
  createStudioBg3dGltfLoader: async () => ({ loadAsync: gpu.loadAsync }),
}));
vi.mock("three", async original => ({
  ...await original<typeof import("three")>(),
  WebGLRenderer: class {
    domElement = document.createElement("canvas");
    shadowMap = {};
    setPixelRatio = vi.fn();
    setSize = vi.fn();
    render = gpu.render;
    dispose = gpu.dispose;
    forceContextLoss = gpu.forceContextLoss;
    constructor() {
      gpu.create();
      Object.defineProperty(this.domElement, "toBlob", { value: undefined });
      this.domElement.toDataURL = gpu.encode;
    }
  },
}));

function model() {
  const texture = new Texture();
  const surface = new Mesh(new BoxGeometry(), new MeshBasicMaterial({ map: texture }));
  const scene = new Group().add(surface, surface.clone());
  const disposal = [surface.geometry, surface.material, texture].map(resource => vi.spyOn(resource, "dispose"));
  return { scene, disposal };
}

function preview(id: string, retain = true, propId = id) {
  const url = `/assets/3d/${id}.glb` as const;
  return <StudioUnifiedAssetPreviewSurface retainThumbnailRenderer={retain} preview={{
    kind: "three", source: { kind: "gltf", url, propId }, alt: id, cacheKey: `gltf:${url}`, facts: [],
  }} />;
}

const frames = new Map<number, FrameRequestCallback>();
beforeEach(() => {
  vi.stubGlobal("IntersectionObserver", undefined);
  vi.stubGlobal("ResizeObserver", undefined);
  vi.stubGlobal("PointerEvent", MouseEvent);
  let id = 0;
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    frames.set(++id, callback);
    return id;
  });
  vi.stubGlobal("cancelAnimationFrame", (frame: number) => frames.delete(frame));
});
afterEach(() => {
  cleanup();
  frames.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

it("로드 중 진입·이탈과 반복 회전에서 같은 모델을 쓰고 입력이 없으면 멈춘다", async () => {
  const pending = Promise.withResolvers<ReturnType<typeof model>>();
  const loading = Promise.withResolvers<void>();
  gpu.loadAsync.mockImplementationOnce(() => {
    loading.resolve();
    return pending.promise;
  });
  const view = render(preview("mailbox"));
  const slider = screen.getByRole("slider");
  await loading.promise;
  expect(gpu.loadAsync).toHaveBeenCalledOnce();
  fireEvent.pointerEnter(slider);
  fireEvent.pointerLeave(slider);
  view.rerender(preview("mailbox"));
  const asset = model();
  await act(async () => {
    pending.resolve(asset);
    await vi.dynamicImportSettled();
  });
  expect(slider.dataset.previewState).toBe("ready");
  expect(frames.size).toBe(0);
  vi.spyOn(slider, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 200, 100));
  fireEvent.pointerDown(slider, { clientX: 50 });
  expect(slider.getAttribute("aria-valuenow")).toBe("-90");
  for (const x of [20, 150]) {
    fireEvent.pointerEnter(slider);
    fireEvent.pointerMove(slider, { clientX: x });
    fireEvent.pointerLeave(slider);
  }
  fireEvent.keyDown(slider, { key: "ArrowRight" });
  expect(slider.getAttribute("aria-valuenow")).toBe("105");
  expect(frames.size).toBe(1);
  const callbacks = [...frames.values()];
  frames.clear();
  callbacks.forEach(callback => callback(16));
  expect(frames.size).toBe(0);
  expect(asset.scene.parent?.rotation.y).toBeCloseTo(105 * Math.PI / 180);
  expect(gpu.create).toHaveBeenCalledOnce();
  expect(gpu.loadAsync).toHaveBeenCalledOnce();
  expect(gpu.dispose).not.toHaveBeenCalled();
  fireEvent.keyDown(slider, { key: "Home" });
  view.unmount();
  expect(frames.size).toBe(0);
  expect(gpu.dispose).toHaveBeenCalledOnce();
  expect(gpu.forceContextLoss).toHaveBeenCalledOnce();
  asset.disposal.forEach(dispose => expect(dispose).toHaveBeenCalledOnce());
});

it("게임기 요소의 포스터와 원본 미리보기는 같은 정면에서 시작하고 사용자 회전만 더한다", async () => {
  const poster = model(), rotating = model(), other = model();
  gpu.loadAsync.mockResolvedValueOnce(poster).mockResolvedValueOnce(rotating).mockResolvedValueOnce(other);
  const view = render(preview("arcade_game_cabinet", false, "blender_arcade_cabinet"));
  await waitFor(() => expect(gpu.dispose).toHaveBeenCalledOnce());
  expect(poster.scene.parent?.rotation.y).toBeCloseTo(-Math.PI);
  expect(poster.scene.rotation.y).toBe(0);
  view.rerender(preview("arcade_game_cabinet", true, "original-3d-arcade-game-cabinet"));
  const slider = screen.getByRole("slider");
  expect(slider.getAttribute("aria-valuenow")).toBe("0");
  fireEvent.keyDown(slider, { key: "ArrowRight" });
  await waitFor(() => expect(rotating.scene.parent?.rotation.y).toBeCloseTo(-Math.PI + Math.PI / 12));
  fireEvent.keyDown(slider, { key: "ArrowLeft" });
  for (const callback of [...frames.values()]) callback(16);
  expect(rotating.scene.parent?.rotation.y).toBeCloseTo(-Math.PI);
  expect(rotating.scene.rotation.y).toBe(0);
  expect(gpu.encode).toHaveBeenCalledOnce();
  view.rerender(preview("refined-v8/arcade_game_cabinet", true, "original-3d-arcade-game-cabinet"));
  await waitFor(() => expect(other.scene.parent?.rotation.y).toBe(0));
});

it("목록에서는 포스터 직후 해제하고, 다시 연 원본은 조작할 때만 로드하며 실패해도 포스터를 유지한다", async () => {
  gpu.loadAsync.mockResolvedValueOnce(model()).mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce(model());
  const view = render(preview("desk", false));
  await waitFor(() => expect(gpu.dispose).toHaveBeenCalledOnce());
  view.rerender(preview("desk"));
  expect(view.container.querySelector("img")?.src).toBe("data:image/webp;base64,AAAA");
  expect(gpu.create).toHaveBeenCalledOnce();
  fireEvent.keyDown(screen.getByRole("slider"), { key: "ArrowLeft" });
  const retry = await screen.findByRole("button");
  expect(gpu.dispose).toHaveBeenCalledTimes(2);
  expect(view.container.querySelector("img")).not.toBeNull();
  fireEvent.click(retry);
  await waitFor(() => expect(view.container.querySelector("img")).toBeNull());
  expect(gpu.loadAsync).toHaveBeenCalledTimes(3);
  expect(gpu.encode).toHaveBeenCalledOnce();
});

it("원본 교체 뒤 도착한 모델은 즉시 해제하고 포스터 인코딩이 실패해도 회전할 수 있다", async () => {
  const pending = Promise.withResolvers<ReturnType<typeof model>>();
  gpu.loadAsync.mockReturnValueOnce(pending.promise).mockResolvedValueOnce(model());
  gpu.encode.mockImplementationOnce(() => { throw new Error("encoding"); });
  const view = render(preview("bench"));
  await waitFor(() => expect(gpu.loadAsync).toHaveBeenCalledOnce());
  view.rerender(preview("chest"));
  await waitFor(() => expect(screen.getByRole("slider").dataset.previewState).toBe("ready"));
  const late = model();
  await act(async () => pending.resolve(late));
  late.disposal.forEach(dispose => expect(dispose).toHaveBeenCalledOnce());
  fireEvent.keyDown(screen.getByRole("slider"), { key: "End" });
  expect(frames.size).toBe(1);
  expect(gpu.dispose).toHaveBeenCalledOnce();
  expect(gpu.loadAsync).toHaveBeenCalledTimes(2);
  const canvas = view.container.querySelector("canvas");
  if (!canvas) throw new Error("회전할 캔버스가 없습니다.");
  fireEvent(canvas, new Event("webglcontextlost"));
  expect(screen.getByRole("button")).toBeDefined();
  expect(frames.size).toBe(0);
  view.unmount();
  expect(gpu.dispose).toHaveBeenCalledTimes(2);
  expect(gpu.forceContextLoss).toHaveBeenCalledOnce();
});
