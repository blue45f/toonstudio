/** @vitest-environment jsdom */
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import * as THREE from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n-core";
import { readStudioVrmExportGlb } from "../vrm/studio-vrm-export-glb-container";
import type { StudioLift3dSubject } from "./studio-lift3d-contract";
import { encodeStudioLift3dGlb, type StudioLift3dEncodedGlb } from "./studio-lift3d-glb";
import { liftStudioImageTo3dGlb } from "./studio-lift3d-pipeline";
import { discImage, encodeTestPng } from "./studio-lift3d.test-fixture";
import { StudioLift3dPreview } from "./StudioLift3dPreview";

// GPU와 비동기 이미지 읽기만 대체한다. 메시·재질·조명은 실제 Three 객체를 검사한다.
const gpu = vi.hoisted(() => ({
  initialize: vi.fn(),
  render: vi.fn<(scene: THREE.Scene, camera: THREE.Camera) => void>(),
  dispose: vi.fn(),
  resetState: vi.fn(),
  load: vi.fn<(
    url: string, loaded: (texture: THREE.Texture) => void, progress: undefined, failed: () => void,
  ) => THREE.Texture>(),
}));

vi.mock("three", async (importOriginal) => ({
  ...(await importOriginal<typeof import("three")>()),
  WebGLRenderer: class {
    constructor() {
      gpu.initialize();
    }
    render = gpu.render;
    dispose = gpu.dispose;
    resetState = gpu.resetState;
    setSize = vi.fn();
    setPixelRatio = vi.fn();
  },
}));

vi.mock("../bg3d/studio-bg3d-cc0-pbr-texture-loader", () => ({
  getSharedThreeTextureLoader: () => ({ load: gpu.load }),
}));

let nextFrame: FrameRequestCallback | undefined;
beforeEach(() => {
  useI18n.getState().setLang("ko");
  gpu.load.mockImplementation(() => new THREE.Texture());
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    nextFrame = callback;
    return 1;
  });
  vi.stubGlobal("cancelAnimationFrame", () => {
    nextFrame = undefined;
  });
});

afterEach(() => {
  cleanup();
  nextFrame = undefined;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.clearAllMocks();
  useI18n.getState().setLang("ko");
});

function model(subject: StudioLift3dSubject, unlit: boolean, alphaThreshold?: number) {
  const image = discImage(24);
  const result = liftStudioImageTo3dGlb(image, { subject, resolution: 24, alphaThreshold }, {
    name: "원화",
    unlit,
    texture: { bytes: encodeTestPng(image), mimeType: "image/png" },
  });
  if (!result.ok) throw new Error(result.detail);
  const { glb } = result.value;
  expect(readStudioVrmExportGlb(glb.bytes).json.materials).toEqual([glb.material]);
  return result.value;
}

function preview(glb: StudioLift3dEncodedGlb, textureUrl = "blob:art") {
  return <StudioLift3dPreview buffers={glb.buffers} textureUrl={textureUrl} material={glb.material} />;
}

function requestAt(index: number) {
  const call = gpu.load.mock.calls[index];
  const texture = gpu.load.mock.results[index]?.value;
  if (!call || !(texture instanceof THREE.Texture)) throw new Error("Expected a texture request");
  return { texture, finish: () => call[1](texture), fail: call[3] };
}

function draw() {
  const frame = nextFrame;
  if (!frame) throw new Error("Expected a scheduled frame");
  nextFrame = undefined;
  frame(0);
  const scene = gpu.render.mock.lastCall?.[0];
  const mesh = scene?.getObjectByProperty("isMesh", true);
  if (!(mesh instanceof THREE.Mesh)) throw new Error("Expected a visible mesh");
  const { geometry, material } = mesh;
  if (!(geometry instanceof THREE.BufferGeometry)) throw new Error("Expected a geometry");
  if (!(material instanceof THREE.MeshBasicMaterial || material instanceof THREE.MeshStandardMaterial)) {
    throw new Error("Unexpected preview material");
  }
  return { geometry, material };
}

describe("StudioLift3dPreview", () => {
  it.each([
    { subject: "prop", alphaThreshold: undefined, cutoff: 0.34 },
    { subject: "prop", alphaThreshold: 0.71, cutoff: 0.71 },
    { subject: "character", alphaThreshold: undefined, cutoff: 0.5 },
    { subject: "background", alphaThreshold: undefined, cutoff: 0 },
  ] as const)("$subject 원화의 GLB와 알파 경계 $cutoff 및 텍스처 규약이 같다", ({
    subject, alphaThreshold, cutoff,
  }) => {
    const { glb } = model(subject, true, alphaThreshold);
    render(preview(glb));
    const { texture, finish } = requestAt(0);
    finish();
    const { geometry, material } = draw();
    expect(geometry.getAttribute("uv").array).toBe(glb.buffers.uvs);
    expect(geometry.getAttribute("normal").array).toBe(glb.buffers.normals);
    expect(material).toBeInstanceOf(THREE.MeshBasicMaterial);
    expect(material.toneMapped).toBe(false);
    expect(material.alphaTest).toBe(cutoff);
    expect(material.transparent).toBe(false);
    expect(material.side).toBe(THREE.FrontSide);
    expect(material.map).toBe(texture);
    expect(texture).toMatchObject({
      flipY: false, colorSpace: THREE.SRGBColorSpace,
      wrapS: THREE.ClampToEdgeWrapping, wrapT: THREE.ClampToEdgeWrapping,
      magFilter: THREE.LinearFilter, minFilter: THREE.LinearMipmapLinearFilter,
    });
    expect(nextFrame).toBeUndefined();
  });

  it("조명 설정을 바꿔도 이미지는 한 번만 읽고 이전 재질과 정점 버퍼를 해제한다", () => {
    const unlit = model("prop", true).glb;
    const lit = model("prop", false).glb;
    const view = render(preview(unlit));
    const { texture, finish } = requestAt(0);
    finish();
    const initial = draw();
    const releaseMap = vi.spyOn(texture, "dispose");
    const releaseMaterial = vi.spyOn(initial.material, "dispose");
    const releaseGeometry = vi.spyOn(initial.geometry, "dispose");
    view.rerender(preview(lit));
    expect(releaseMaterial).toHaveBeenCalledOnce();
    expect(releaseGeometry).toHaveBeenCalledOnce();
    expect(releaseMap).not.toHaveBeenCalled();
    expect(gpu.load).toHaveBeenCalledOnce();
    const { material } = draw();
    expect(material).toBeInstanceOf(THREE.MeshStandardMaterial);
    expect(material).toMatchObject({ roughness: 1, metalness: 0, alphaTest: 0.34 });
    expect(material.map).toBe(texture);
    const releaseLit = vi.spyOn(material, "dispose");
    view.unmount();
    expect(releaseLit).toHaveBeenCalledOnce();
    expect(releaseMap).toHaveBeenCalledOnce();
    expect(releaseGeometry).toHaveBeenCalledTimes(2);
    expect(gpu.dispose).toHaveBeenCalledOnce();
  });

  it("이미지가 빠진 GLB는 원본 URL이 남아 있어도 단색으로 표시하고 양면 옵션을 따른다", () => {
    const { lift } = model("prop", false);
    const plain = encodeStudioLift3dGlb(lift.geometry, {
      name: "양면", doubleSided: true, unlit: false, alphaMode: "MASK", alphaCutoff: Number.NaN,
    });
    if (!plain.ok) throw new Error(plain.detail);
    render(preview(plain.value));
    expect(gpu.load).not.toHaveBeenCalled();
    const { material } = draw();
    expect(material.color.getHex()).toBe(0xffffff);
    expect(material).toMatchObject({ map: null, side: THREE.DoubleSide, alphaTest: 0.5 });
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("원화를 바꾸거나 닫은 뒤 이전 요청이 끝나도 새 텍스처와 안내를 바꾸지 않는다", () => {
    const { glb } = model("prop", false);
    const view = render(preview(glb));
    const first = requestAt(0);
    const release = vi.spyOn(first.texture, "dispose");
    view.rerender(preview(glb, "blob:second"));
    expect(release).toHaveBeenCalledOnce();
    const second = requestAt(1);
    first.finish();
    first.fail();
    expect(draw().material.map).toBeNull();
    expect(screen.queryByRole("status")).toBeNull();
    second.finish();
    expect(draw().material.map).toBe(second.texture);
    view.rerender(preview(glb, "blob:third"));
    const third = requestAt(2);
    const releaseLast = vi.spyOn(third.texture, "dispose");
    view.unmount();
    third.finish();
    third.fail();
    expect(releaseLast).toHaveBeenCalledOnce();
    expect(nextFrame).toBeUndefined();
  });

  it("이미지 읽기 실패 시 형상만 보여주고 다음 이미지에서 복구한다", () => {
    const { glb } = model("prop", false);
    const view = render(preview(glb));
    act(() => requestAt(0).fail());
    expect(draw().material.map).toBeNull();
    expect(screen.getByRole("status").textContent).toContain("모양만");
    act(() => useI18n.getState().setLang("en"));
    expect(screen.getByRole("status").textContent).toContain("3D shape");
    gpu.load.mockImplementationOnce(() => { throw new Error("Cannot open image"); });
    view.rerender(preview(glb, "blob:broken"));
    expect(screen.getByRole("status").textContent).toContain("3D shape");
    view.rerender(preview(glb, "blob:restored"));
    const next = requestAt(2);
    next.finish();
    expect(draw().material.map).toBe(next.texture);
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("정면·옆면·뒷면과 화면 맞춤은 앱 카메라를 바꾸지 않고 메시 교체 시 배율과 각도를 유지한다", () => {
    const { glb } = model("prop", true);
    const renderProp = (current: StudioLift3dEncodedGlb) => (
      <StudioLift3dPreview buffers={current.buffers} textureUrl="blob:art" material={current.material} viewControls />
    );
    const view = render(renderProp(glb));
    const canvas = screen.getByRole("img", { name: /방향키/u });
    const cameraPosition = () => {
      const { geometry } = draw();
      const camera = gpu.render.mock.lastCall?.[1];
      if (!(camera instanceof THREE.PerspectiveCamera) || !geometry.boundingSphere) throw new Error("미리보기 초기화 실패");
      return camera.position.clone().divideScalar(geometry.boundingSphere.radius);
    };
    fireEvent.click(screen.getByRole("button", { name: "정면" }));
    const front = cameraPosition();
    expect(front.x).toBeCloseTo(0);
    expect(front.y).toBeCloseTo(0);
    expect(front.z * Math.sin(THREE.MathUtils.degToRad(19))).toBeGreaterThan(1);
    fireEvent.click(screen.getByRole("button", { name: "옆면" }));
    const side = cameraPosition();
    expect(side.x).toBeCloseTo(front.z);
    expect(side.z).toBeCloseTo(0);
    fireEvent.keyDown(canvas, { key: "+" });
    const zoomed = cameraPosition();
    expect(zoomed.length()).toBeLessThan(front.length());
    view.rerender(renderProp(model("character", true).glb));
    expect(cameraPosition().distanceTo(zoomed)).toBeLessThan(1e-5);
    fireEvent.click(screen.getByRole("button", { name: "맞춤" }));
    expect(cameraPosition().distanceTo(side)).toBeLessThan(1e-5);
    fireEvent.click(screen.getByRole("button", { name: "뒷면" }));
    expect(cameraPosition().z).toBeCloseTo(-front.z);
    fireEvent.keyDown(canvas, { key: "Home" });
    expect(cameraPosition().distanceTo(front)).toBeLessThan(1e-5);
    expect(gpu.initialize).toHaveBeenCalledTimes(1);
    expect(gpu.load).toHaveBeenCalledTimes(1);
  });

  it("두 손가락 간격으로 확대하고 한 손을 뗀 뒤 남은 손가락으로 끊김 없이 회전한다", () => {
    render(preview(model("prop", true).glb));
    const canvas = screen.getByRole("img", { name: /방향키/u });
    Object.assign(canvas, { setPointerCapture: vi.fn(), hasPointerCapture: () => false });
    const touch = (type: string, id: number, x: number) => fireEvent(canvas, Object.assign(
      new MouseEvent(type, { bubbles: true, button: 0, clientX: x, clientY: 10 }), { pointerId: id },
    ));
    const position = () => {
      draw();
      const camera = gpu.render.mock.lastCall?.[1];
      if (!camera) throw new Error("카메라를 읽을 수 없어요.");
      return camera.position.clone();
    };
    const initial = position();
    touch("pointerdown", 1, 10);
    touch("pointerdown", 2, 60);
    touch("pointermove", 2, 110);
    const closer = position();
    expect(closer.length()).toBeCloseTo(initial.length() / 2);
    expect(closer.x).toBeCloseTo(0);
    touch("lostpointercapture", 1, 10);
    touch("pointermove", 2, 120);
    const rotated = position();
    expect(rotated.length()).toBeCloseTo(closer.length());
    expect(rotated.x).toBeLessThan(0);
    touch("pointercancel", 2, 120);
    touch("pointermove", 2, 150);
    expect(nextFrame).toBeUndefined();
  });

  it("키보드 회전 안내를 한·영으로 제공하고 WebGL이 돌아온 뒤에만 다시 그린다", () => {
    const { glb } = model("prop", true);
    render(preview(glb));
    const canvas = screen.getByRole("img", { name: /방향키/u });
    expect(canvas.tabIndex).toBe(0);
    act(() => useI18n.getState().setLang("en"));
    expect(screen.getByRole("img", { name: /arrow keys/u })).toBe(canvas);
    draw();
    expect(fireEvent.keyDown(canvas, { key: "ArrowRight" })).toBe(false);
    expect(nextFrame).toBeDefined();
    fireEvent(canvas, new Event("webglcontextlost", { cancelable: true }));
    requestAt(0).finish();
    expect(nextFrame).toBeUndefined();
    fireEvent(canvas, new Event("webglcontextrestored"));
    expect(gpu.resetState).toHaveBeenCalledOnce();
    expect(draw().material.map).toBe(requestAt(0).texture);
  });

  it("WebGL 미지원 시 빈 캔버스를 탭 순서에서 빼고 한·영 안내를 읽어준다", () => {
    gpu.initialize.mockImplementationOnce(() => { throw new Error("WebGL unavailable"); });
    const { glb } = model("prop", true);
    const view = render(preview(glb));
    expect(view.container.querySelector("canvas")?.tabIndex).toBe(-1);
    expect(screen.queryByRole("img")).toBeNull();
    expect(screen.getByRole("status").textContent).toContain("3D 미리보기");
    expect(screen.getByRole("status").textContent).not.toContain("GLB");
    act(() => useI18n.getState().setLang("en"));
    expect(screen.getByRole("status").textContent).toContain("3D preview");
    expect(gpu.load).not.toHaveBeenCalled();
    expect(gpu.render).not.toHaveBeenCalled();
  });
});
