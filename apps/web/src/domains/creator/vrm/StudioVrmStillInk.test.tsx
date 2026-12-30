// @vitest-environment jsdom
import { MToonMaterial } from "@pixiv/three-vrm";
import { act, createRoot, extend, useFrame } from "@react-three/fiber";
import {
  AmbientLight, BackSide, Bone, BoxGeometry, DirectionalLight, Group, HemisphereLight,
  Mesh, MeshBasicMaterial, PerspectiveCamera, Scene, Texture, Vector3, type Camera,
} from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { characterSurfacePointerIntersection } from "../character-platform/surface-ink/character-surface-ink-pointer";
import { StudioVrmDemandShadowController } from "./StudioVrmDemandShadowController";
import { StudioVrmViewportLighting, type LightingTone } from "./StudioVrmLighting";
import { StudioVrmStillInk } from "./StudioVrmStillInk";

extend({ AmbientLight, DirectionalLight, Group, HemisphereLight });

const dispose: (() => void)[] = [];
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame", "setTimeout", "clearTimeout"] });
});
afterEach(async () => {
  await act(async () => { for (const release of dispose.splice(0)) release(); });
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function outline(width = 0.0008) {
  const material = new MToonMaterial({ isOutline: true, side: BackSide, outlineWidthMode: "worldCoordinates", outlineWidthFactor: width });
  dispose.push(() => material.dispose());
  return material;
}

function Postprocess() {
  useFrame(({ gl, scene, camera }) => gl.render(scene, camera), 2);
  return null;
}

/** 실제 그림자 제어기가 매 프레임 새 자세를 받는다. 화면 제출을 미뤄도 뼈는 계속 움직여야 한다. */
function MovingHead({ head, active }: { head: Bone; active: boolean }) {
  useFrame(() => { if (active) head.position.x += 1; }, -3);
  return <StudioVrmDemandShadowController activeMotion={active} sceneDeps={[head]} />;
}

function context(name: string | null = "ANGLE (Google, SwiftShader Device)") {
  return {
    getExtension: vi.fn(() => name ? { UNMASKED_RENDERER_WEBGL: 0x9246 } : null),
    getParameter: vi.fn(() => name),
    SYNC_GPU_COMMANDS_COMPLETE: 0x9117, TIMEOUT_EXPIRED: 0x911b, WAIT_FAILED: 0x911d,
    fenceSync: vi.fn(() => ({})), clientWaitSync: vi.fn(() => 0x911c), deleteSync: vi.fn(),
    flush: vi.fn(), isContextLost: vi.fn(() => false),
  };
}

/** R3F가 직접 구독 순서와 기본 렌더를 관리한다. GPU에 제출되는 순간의 유니폼만 읽는다. */
async function workbench(materials: MToonMaterial[], gpu?: ReturnType<typeof context>, animateShadows = false) {
  const canvas = document.createElement("canvas");
  canvas.height = 1000;
  const scene = new Scene(), camera = new PerspectiveCamera(90, 1, 0.01, 100);
  const root = createRoot(canvas), actor = new Group(), head = new Bone(), geometry = new BoxGeometry();
  dispose.push(() => root.unmount(), () => geometry.dispose());
  head.position.z = -1;
  actor.add(head, new Mesh(geometry, materials));
  const vrm = { scene: actor, materials, humanoid: { getRawBoneNode: () => head } };
  const widths: number[][] = [];
  const maps: MToonMaterial["map"][] = [];
  const shadowMap = { enabled: false, needsUpdate: false };
  const shadowPoses: number[] = [];
  const info = { render: { frame: 0 } };
  const noop = () => undefined;
  const captureOperationRef: { current: string | null } = { current: null };
  const gl = {
    isWebGLRenderer: true, getContext: vi.fn(() => gpu),
    info, shadowMap,
    domElement: canvas, render: vi.fn((_scene: Scene, _camera: Camera) => {
      info.render.frame++;
      if (animateShadows && shadowMap.enabled && shadowMap.needsUpdate) {
        shadowPoses.push(head.position.x);
        shadowMap.needsUpdate = false;
      }
      maps.push(materials[0].map);
      widths.push(materials.map(item => item.outlineWidthFactor));
    }),
    setSize: noop, setPixelRatio: noop, getPixelRatio: () => 2, getRenderTarget: vi.fn<() => object | null>(() => null),
    xr: { enabled: false, isPresenting: false, addEventListener: noop, removeEventListener: noop, setAnimationLoop: noop },
  };
  await root.configure({ scene, camera, gl, frameloop: "demand", dpr: 2, size: { width: 500, height: 500, top: 0, left: 0 } });
  if (animateShadows) shadowMap.enabled = true;
  async function show(mode: boolean | "moving" | "preview" = true, postprocess = false, tone?: LightingTone) {
    const result: { store?: ReturnType<typeof root.render> } = {};
    await act(async () => {
      result.store = root.render(<>
        <primitive object={actor} />
        {animateShadows && <MovingHead head={head} active={mode === "moving"} />}
        {mode && <StudioVrmStillInk vrm={vrm} captureOperationRef={captureOperationRef}
          refineInk={mode === true} movingPreview={mode === "moving"} />}
        {tone && <StudioVrmViewportLighting tone={tone} />}
        {postprocess && <Postprocess />}
      </>);
    });
    if (!result.store) throw new Error("작업실을 열지 못했습니다.");
    return result.store.getState();
  }
  const state = await show();
  let time = 0;
  const draw = () => state.advance(time += 16);
  return { scene, camera, actor, geometry, head, gl, widths, maps, show, state, draw, captureOperationRef, shadowPoses };
}

describe("정지한 캐릭터 작업실의 외곽선", () => {
  it("화면을 한 번 그릴 때만 가는 선을 보완하고 원래 굵기 차이와 상한을 지킨다", async () => {
    const hair = outline(), skin = outline(0.0015), thick = outline(0.005);
    const { draw, widths, gl, camera, head } = await workbench([hair, skin, thick, hair]);
    const version = hair.version;
    for (const scale of [1, 1.45, 1.65]) {
      hair.outlineWidthFactor = 0.0008 * scale;
      draw();
      const [line, arm, coat, duplicate] = widths.at(-1) ?? [];
      expect(line).toBeCloseTo((0.0008 * scale + 0.004) / 2, 8);
      expect(arm).toBeCloseTo(0.00275, 8);
      expect(coat).toBe(0.005);
      expect(duplicate).toBe(line);
      expect(hair.outlineWidthFactor).toBe(0.0008 * scale);
    }
    expect(gl.render).toHaveBeenCalledTimes(3);
    head.position.z = -10;
    draw();
    expect(widths.at(-1)?.[0]).toBe(hair.outlineWidthFactor * 3);
    head.position.z = -1;
    camera.zoom = 5;
    camera.updateProjectionMatrix();
    draw();
    expect(widths.at(-1)?.[0]).toBe(hair.outlineWidthFactor);
    expect(hair.version).toBe(version);
  });

  it("모델링 모드에서 꺼진 선을 켜도, 공유 재질이나 다른 배우와 표면·화면 좌표 선을 바꾸지 않는다", async () => {
    const line = outline(0), shared = outline(), screen = outline(), surface = outline(), extra = outline();
    screen.outlineWidthMode = "screenCoordinates";
    surface.isOutline = false;
    const { draw, widths, scene, actor, geometry, gl } = await workbench([line, shared, screen, surface]);
    actor.add(new Mesh(geometry, extra));
    const other = new Mesh(geometry, [shared, extra]);
    other.visible = false;
    scene.add(other);
    const traverse = vi.spyOn(other, "traverse");
    draw();
    expect(widths.at(-1)).toEqual([0, 0.0008, 0.0008, 0.0008]);
    line.outlineWidthFactor = 0.0008;
    gl.render.mockImplementationOnce(() => {
      expect(line.outlineWidthFactor).toBeGreaterThan(0.0008);
      expect(extra.outlineWidthFactor).toBe(0.0008);
      expect(shared.outlineWidthFactor).toBe(0.0008);
    });
    draw();
    expect(traverse).toHaveBeenCalledTimes(1);
    scene.remove(other);
    draw();
    expect(widths.at(-1)?.[1]).toBeGreaterThan(0.0008);
  });

  it("후처리, 별도 촬영 버퍼와 조작 재개 시 기본 화면과 중복해서 그리지 않는다", async () => {
    const { show, draw, gl, widths, state } = await workbench([outline()]);
    draw();
    expect(widths[0][0]).toBeGreaterThan(0.0008);
    await show(true, true);
    draw();
    await show();
    gl.getRenderTarget.mockReturnValueOnce({});
    draw();
    expect(state.internal.frames).toBe(0);
    await show(false);
    expect(state.internal.priority).toBe(0);
    expect(state.internal.frames).toBeGreaterThan(0);
    draw();
    expect(widths.slice(1)).toEqual([[0.0008], [0.0008], [0.0008]]);
    expect(gl.render).toHaveBeenCalledTimes(4);
  });

  it("화면 제출 실패 직후 폭과 유니폼 갱신 상태를 복원한다", async () => {
    const first = outline(), second = outline();
    const { draw, gl } = await workbench([first, second]);
    first.uniformsNeedUpdate = false;
    second.uniformsNeedUpdate = true;
    const error = new Error("렌더 실패");
    gl.render.mockImplementationOnce(() => {
      expect(first.uniformsNeedUpdate).toBe(true);
      expect(first.outlineWidthFactor).toBeGreaterThan(0.0008);
      throw error;
    });
    expect(draw).toThrow(error);
    expect(first.outlineWidthFactor).toBe(0.0008);
    expect(second.outlineWidthFactor).toBe(0.0008);
    expect(first.uniformsNeedUpdate).toBe(false);
    expect(second.uniformsNeedUpdate).toBe(true);
  });
});

describe("소프트웨어 WebGL 작업실의 편집 화면", () => {
  it("GPU가 바쁠 때 중간 수정만 모으고 마지막 선·머리 위치를 한 번에 그린다", async () => {
    const gpu = context(), hair = outline();
    gpu.clientWaitSync.mockReturnValueOnce(gpu.TIMEOUT_EXPIRED);
    const { draw, widths, maps, head, state } = await workbench([hair], gpu);
    const texture = new Texture();
    dispose.push(() => texture.dispose());
    draw();
    await Promise.resolve();
    expect(gpu.fenceSync).toHaveBeenCalledOnce();
    for (let i = 1; i <= 12; i++) {
      hair.outlineWidthFactor = i / 10_000;
      head.position.z = -0.5;
      if (i === 12) hair.map = texture;
      draw();
      expect(hair.outlineWidthFactor).toBe(i / 10_000);
    }
    expect(widths).toHaveLength(1);
    expect(state.internal.frames).toBe(0);
    vi.advanceTimersByTime(16);
    expect(state.internal.frames).toBe(0);
    vi.advanceTimersByTime(16);
    expect(state.internal.frames).toBe(1);
    draw();
    expect(widths).toHaveLength(2);
    expect(widths[1][0]).toBeCloseTo((0.0012 + 0.002) / 2, 8);
    expect(maps[0]).not.toBe(texture);
    expect(maps[1]).toBe(texture);
    expect(hair.outlineWidthFactor).toBe(0.0012);
    await Promise.resolve();
    vi.advanceTimersByTime(16);
    expect(state.internal.frames).toBe(0);
    expect(gpu.deleteSync).toHaveBeenCalledTimes(2);
  });

  it.each(["ANGLE (Apple M2)", null])("소프트웨어로 확인되지 않은 화면은 기다리지 않는다 (%s)", async name => {
    const gpu = context(name);
    const { draw, gl, show, state, widths } = await workbench([outline()], gpu);
    draw();
    await Promise.resolve();
    draw();
    await show("preview");
    expect(state.internal.priority).toBe(0);
    draw();
    await show("moving");
    state.setFrameloop("always");
    expect(state.internal.priority).toBe(0);
    draw();
    draw();
    state.setFrameloop("demand");
    expect(gl.render).toHaveBeenCalledTimes(5);
    expect(widths.slice(2)).toEqual([[0.0008], [0.0008], [0.0008]]);
    expect(gpu.fenceSync).not.toHaveBeenCalled();
    if (!name) expect(gpu.getParameter).not.toHaveBeenCalled();
  });

  it("선 보정을 끈 이동 중에도 같은 신호를 기다려 마지막 카메라와 머리카락을 함께 그린다", async () => {
    const gpu = context(), hair = outline();
    const { draw, gl, show, state, camera, widths } = await workbench([hair], gpu);
    draw();
    await Promise.resolve();
    expect(widths[0][0]).toBeGreaterThan(hair.outlineWidthFactor);
    await show("preview");
    expect(state.internal.priority).toBe(1);
    for (let i = 1; i <= 12; i++) {
      camera.position.x = i / 10;
      camera.zoom = 1 + i / 100;
      camera.updateProjectionMatrix();
      camera.layers.set(i % 2);
      hair.outlineWidthFactor = i / 10_000;
      draw();
      await Promise.resolve();
    }
    const latest = camera.clone();
    state.set({ camera: latest });
    draw();
    expect(gl.render).toHaveBeenCalledOnce();
    expect(gpu.fenceSync).toHaveBeenCalledOnce();
    expect(gpu.deleteSync).not.toHaveBeenCalled();
    expect(state.internal.frames).toBe(0);
    vi.advanceTimersByTime(16);
    expect(state.internal.frames).toBe(1);
    draw();
    expect(gl.render.mock.calls[1][1]).toBe(latest);
    expect(widths[1]).toEqual([0.0012]);
    await Promise.resolve();
    await show();
    draw();
    expect(widths).toHaveLength(2);
    vi.advanceTimersByTime(16);
    expect(state.internal.frames).toBe(1);
    draw();
    expect(widths[2][0]).toBeGreaterThan(0.0012);
    expect(hair.outlineWidthFactor).toBe(0.0012);
  });

  it.each([true, "preview", "moving"] as const)("화면 제출 대기 중에도 회전한 카메라로 펜의 시작점과 이동을 판정한다 (%s)", async mode => {
    const { draw, gl, show, state, camera, scene, geometry } = await workbench([outline()], context());
    await show(mode);
    if (mode === "moving") state.setFrameloop("always");
    const canvas = gl.domElement;
    canvas.getBoundingClientRect = () => new DOMRect(0, 0, 100, 100);
    const target = new Mesh(geometry, new MeshBasicMaterial());
    scene.add(target);
    dispose.push(() => target.material.dispose());
    camera.position.set(0, 0, 2);
    camera.updateMatrixWorld();
    draw();
    await Promise.resolve();
    // OrbitControls는 위치를 옮긴 다음 lookAt으로 회전을 바꾸고 월드 행렬 갱신은 렌더러에 맡긴다.
    camera.position.set(2, 0, 0);
    camera.lookAt(0, 0, 0);
    draw();
    expect(gl.render).toHaveBeenCalledOnce();
    expect(new Vector3().project(camera).x).toBeCloseTo(0);
    const hit = (type: string, clientX: number) => characterSurfacePointerIntersection(
      new PointerEvent(type, { clientX, clientY: 50 }), canvas, scene, camera, target,
    );
    expect(hit("pointerdown", 50)?.point.x).toBeCloseTo(0.5);
    expect(hit("pointermove", 55)?.point.z).toBeCloseTo(-0.15);
    expect(gl.render).toHaveBeenCalledOnce();
    state.setFrameloop("demand");
  });

  it("카메라 이동 후 조명만 바뀌어도 대기가 끝난 한 프레임에 마지막 주광과 시점을 함께 반영한다", async () => {
    const { draw, gl, show, state, camera, scene } = await workbench([outline()], context());
    await show("preview", false, "studio");
    const light = scene.children.find(child => child instanceof DirectionalLight && child.castShadow);
    if (!(light instanceof DirectionalLight)) throw new Error("주광이 없습니다.");
    const frames: number[][] = [];
    gl.render.mockImplementation((_, view) => {
      gl.info.render.frame++;
      frames.push([light.color.getHex(), view.position.x]);
    });
    draw();
    await Promise.resolve();
    camera.position.x = 1.25;
    draw();
    for (const tone of ["sunset", "night"] as const) {
      await show("preview", false, tone);
      expect(state.internal.frames).toBe(1);
      draw();
    }
    expect(frames).toHaveLength(1);
    expect(light.color.getHex()).not.toBe(frames[0][0]);
    vi.advanceTimersByTime(16);
    expect(state.internal.frames).toBe(1);
    draw();
    expect(frames).toHaveLength(2);
    expect(frames[1]).toEqual([light.color.getHex(), 1.25]);
    await Promise.resolve();
    vi.advanceTimersByTime(16);
    expect(state.internal.frames).toBe(0);
  });

  it("연속 미리보기에서 정지 화면으로 돌아올 때도 마지막 편집을 한 번만 다시 요청한다", async () => {
    const gpu = context(), hair = outline();
    const { draw, show, widths, state } = await workbench([hair], gpu);
    await show("moving");
    state.setFrameloop("always");
    draw();
    await Promise.resolve();
    for (let i = 0; i < 12; i++) {
      hair.outlineWidthFactor += 0.00001;
      draw();
    }
    expect(widths).toEqual([[0.0008]]);
    state.setFrameloop("demand");
    await show();
    draw();
    expect(widths).toHaveLength(1);
    expect(gpu.deleteSync).not.toHaveBeenCalled();
    vi.advanceTimersByTime(16);
    expect(state.internal.frames).toBe(1);
    draw();
    expect(widths[1][0]).toBeCloseTo((hair.outlineWidthFactor + 0.004) / 2, 8);
    await Promise.resolve();
    vi.advanceTimersByTime(16);
    expect(state.internal.frames).toBe(0);
    expect(widths).toHaveLength(2);
  });

  it("관절 계산은 계속하고 소프트웨어 화면이 준비되면 최신 자세와 그림자를 함께 그린다", async () => {
    const gpu = context();
    gpu.clientWaitSync.mockReturnValueOnce(gpu.TIMEOUT_EXPIRED);
    const { draw, gl, head, show, state, shadowPoses, widths } = await workbench([outline()], gpu, true);
    await show("moving");
    state.setFrameloop("always");
    draw();
    await Promise.resolve();
    for (let i = 0; i < 12; i++) draw();
    expect(head.position.x).toBe(13);
    expect(shadowPoses).toEqual([1]);
    expect(gl.shadowMap.needsUpdate).toBe(true);
    expect(gpu.deleteSync).not.toHaveBeenCalled();
    vi.advanceTimersByTime(16);
    expect(gl.render).toHaveBeenCalledOnce();
    vi.advanceTimersByTime(16);
    await Promise.resolve();
    draw();
    expect(shadowPoses).toHaveLength(2);
    expect(shadowPoses[1]).toBeGreaterThan(13);
    expect(widths).toEqual([[0.0008], [0.0008]]);

    // 마지막 동작 직후 멈추면 대기 중인 연속 미리보기보다 새 정지 화면의 그림자가 우선한다.
    await Promise.resolve();
    draw();
    const lastPose = head.position.x;
    expect(gl.shadowMap.needsUpdate).toBe(true);
    state.setFrameloop("demand");
    await show();
    draw();
    expect(shadowPoses).toHaveLength(3);
    expect(shadowPoses[2]).toBe(lastPose);
    expect(gl.shadowMap.needsUpdate).toBe(false);
    expect(widths[2][0]).toBeGreaterThan(0.0008);
    await Promise.resolve();
    vi.advanceTimersByTime(16);
    expect(state.internal.frames).toBe(0);
    expect(gl.render).toHaveBeenCalledTimes(3);
  });

  it("연속 그림자 대기 중에도 원고 촬영과 화면 크기 변경, 별도 렌더 뒤에는 즉시 그린다", async () => {
    const { draw, gl, show, state, captureOperationRef, shadowPoses } = await workbench([outline()], context(), true);
    await show("moving");
    state.setFrameloop("always");
    draw();
    await Promise.resolve();
    draw();
    expect(shadowPoses).toEqual([1]);
    captureOperationRef.current = "insert";
    draw();
    expect(shadowPoses).toEqual([1, 3]);
    captureOperationRef.current = null;
    draw();
    await Promise.resolve();
    draw();
    expect(shadowPoses).toEqual([1, 3, 4]);
    gl.domElement.width += 1;
    draw();
    await Promise.resolve();
    draw();
    expect(shadowPoses).toEqual([1, 3, 4, 6]);
    gl.info.render.frame++;
    draw();
    expect(shadowPoses).toEqual([1, 3, 4, 6, 8]);
    state.setFrameloop("demand");
  });

  it("하드웨어에서는 그림자가 매번 바뀌는 연속 화면을 그대로 그린다", async () => {
    const gpu = context("ANGLE (Apple M2)");
    const { draw, show, state, shadowPoses } = await workbench([outline()], gpu, true);
    await show("moving");
    state.setFrameloop("always");
    for (let i = 0; i < 3; i++) {
      draw();
      await Promise.resolve();
    }
    expect(shadowPoses).toEqual([1, 2, 3]);
    expect(gpu.fenceSync).not.toHaveBeenCalled();
    state.setFrameloop("demand");
  });

  it("버퍼·외부 제출이나 그림자 갱신이 바뀌면 새 프레임을 즉시 그린다", async () => {
    const gpu = context();
    const { draw, gl, show } = await workbench([outline()], gpu);
    await show("preview");
    const changes = [
      () => { gl.domElement.width += 1; },
      () => { gl.domElement.height += 1; },
      () => { gl.info.render.frame++; },
      () => { gl.shadowMap.enabled = true; gl.shadowMap.needsUpdate = true; },
    ];
    draw();
    await Promise.resolve();
    for (const change of changes) {
      const calls = gl.render.mock.calls.length;
      draw();
      expect(gl.render).toHaveBeenCalledTimes(calls);
      change();
      draw();
      gl.shadowMap.needsUpdate = false;
      expect(gl.render).toHaveBeenCalledTimes(calls + 1);
      await Promise.resolve();
    }
    expect(gpu.fenceSync).toHaveBeenCalledTimes(changes.length + 1);
    expect(gpu.deleteSync).toHaveBeenCalledTimes(changes.length);
  });

  it("연속 재생은 모든 프레임을 그리고 정지 화면으로 돌아오면 첫 프레임부터 다시 관찰한다", async () => {
    const gpu = context(), line = outline();
    const { draw, widths, state } = await workbench([line], gpu);
    draw();
    await Promise.resolve();
    state.setFrameloop("always");
    draw();
    draw();
    expect(widths.slice(1)).toEqual([[0.0008], [0.0008]]);
    state.setFrameloop("demand");
    draw();
    await Promise.resolve();
    draw();
    expect(widths).toHaveLength(4);
    expect(widths[3][0]).toBeGreaterThan(line.outlineWidthFactor);
    expect(gpu.fenceSync).toHaveBeenCalledTimes(2);
  });

  it.each([true, "preview"] as const)("촬영·재질 대체·별도 타깃·XR·후처리는 원래 굵기로 즉시 제출하고 대기를 정리한다 (%s)", async mode => {
    const gpu = context(), hair = outline();
    const { draw, show, gl, captureOperationRef, state, widths, scene } = await workbench([hair], gpu);
    await show(mode);
    draw();
    await Promise.resolve();
    draw();
    expect(widths).toHaveLength(1);
    if (mode === true) expect(widths[0][0]).toBeGreaterThan(0.0008);
    captureOperationRef.current = "insert";
    draw();
    captureOperationRef.current = null;
    scene.overrideMaterial = hair;
    draw();
    scene.overrideMaterial = null;
    expect(widths.slice(1)).toEqual([[0.0008], [0.0008]]);
    gl.getRenderTarget.mockReturnValueOnce({});
    draw();
    gl.xr.isPresenting = true;
    draw();
    gl.xr.isPresenting = false;
    await show(mode, true);
    draw();
    await show(false);
    draw();
    await Promise.resolve();
    vi.advanceTimersByTime(32);
    expect(gpu.deleteSync).toHaveBeenCalledOnce();
    expect(state.internal.frames).toBe(0);
    expect(widths).toHaveLength(7);
    expect(widths.slice(3)).toEqual([[0.0008], [0.0008], [0.0008], [0.0008]]);
    expect(hair.outlineWidthFactor).toBe(0.0008);
  });

  it("컨텍스트가 복원되면 렌더러를 다시 확인하고 이전 신호로 새 화면을 가리지 않는다", async () => {
    const gpu = context(), hardware = context("ANGLE (Apple M2)"), restored = context();
    const { draw, gl, show, state } = await workbench([outline()], gpu);
    await show("preview");
    draw();
    await Promise.resolve();
    draw();
    expect(gl.render).toHaveBeenCalledOnce();
    await act(async () => { gl.domElement.dispatchEvent(new Event("webglcontextlost")); });
    expect(gpu.deleteSync).toHaveBeenCalledOnce();
    gl.getContext.mockReturnValue(hardware);
    await act(async () => { gl.domElement.dispatchEvent(new Event("webglcontextrestored")); });
    expect(state.internal.priority).toBe(0);
    expect(state.internal.frames).toBe(1);
    draw();
    await Promise.resolve();
    draw();
    expect(hardware.fenceSync).not.toHaveBeenCalled();
    gl.getContext.mockReturnValue(restored);
    await act(async () => { gl.domElement.dispatchEvent(new Event("webglcontextrestored")); });
    expect(state.internal.priority).toBe(1);
    expect(state.internal.frames).toBe(1);
    draw();
    await Promise.resolve();
    draw();
    expect(gl.render).toHaveBeenCalledTimes(4);
    expect(restored.fenceSync).toHaveBeenCalledOnce();
  });
});
