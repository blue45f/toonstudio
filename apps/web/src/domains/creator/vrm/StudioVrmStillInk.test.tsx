// @vitest-environment jsdom
import { MToonMaterial } from "@pixiv/three-vrm";
import { act, createRoot, useFrame } from "@react-three/fiber";
import { BackSide, Bone, BoxGeometry, Group, Mesh, PerspectiveCamera, Scene } from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StudioVrmStillInk } from "./StudioVrmStillInk";

const dispose: (() => void)[] = [];
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame"] });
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

/** R3F가 직접 구독 순서와 기본 렌더를 관리한다. GPU에 제출되는 순간의 유니폼만 읽는다. */
async function workbench(materials: MToonMaterial[]) {
  const canvas = document.createElement("canvas");
  canvas.height = 1000;
  const scene = new Scene(), camera = new PerspectiveCamera(90, 1, 0.01, 100);
  const root = createRoot(canvas), actor = new Group(), head = new Bone(), geometry = new BoxGeometry();
  dispose.push(() => root.unmount(), () => geometry.dispose());
  head.position.z = -1;
  actor.add(head, new Mesh(geometry, materials));
  const vrm = { scene: actor, materials, humanoid: { getRawBoneNode: () => head } };
  const widths: number[][] = [];
  const noop = () => undefined;
  const gl = {
    domElement: canvas, render: vi.fn(() => { widths.push(materials.map(item => item.outlineWidthFactor)); }),
    setSize: noop, setPixelRatio: noop, getPixelRatio: () => 2, getRenderTarget: vi.fn<() => object | null>(() => null),
    xr: { enabled: false, isPresenting: false, addEventListener: noop, removeEventListener: noop, setAnimationLoop: noop },
  };
  await root.configure({ scene, camera, gl, frameloop: "demand", dpr: 2, size: { width: 500, height: 500, top: 0, left: 0 } });
  async function show(still = true, postprocess = false) {
    const result: { store?: ReturnType<typeof root.render> } = {};
    await act(async () => {
      result.store = root.render(<>
        <primitive object={actor} />
        {still && <StudioVrmStillInk vrm={vrm} />}
        {postprocess && <Postprocess />}
      </>);
    });
    if (!result.store) throw new Error("작업실을 열지 못했습니다.");
    return result.store.getState();
  }
  const state = await show();
  let time = 0;
  const draw = () => state.advance(time += 16);
  return { scene, camera, actor, geometry, head, gl, widths, show, state, draw };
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
