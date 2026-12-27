import { Box3, BoxGeometry, Group, Mesh, MeshBasicMaterial, Vector3, type Camera, type Scene } from "three";
import { afterEach, describe, expect, it, vi } from "vitest";

import { renderModelOrientations } from "./studio-model-orientation-renderer";

const fixture = vi.hoisted(() => ({
  validate: vi.fn(), load: vi.fn(), render: vi.fn(), dispose: vi.fn(),
}));
vi.mock("../bg3d/studio-bg3d-glb-validation-worker-client", () => ({ validateStudioBg3dGlbOffMainThread: fixture.validate }));
vi.mock("../workspace/background-3d-model", () => ({ loadVerifiedStudioBg3dGlbWithThree: fixture.load }));
vi.mock("three", async importOriginal => ({
  ...await importOriginal<typeof import("three")>(),
  WebGLRenderer: class {
    render = fixture.render;
    dispose = fixture.dispose;
  },
}));

function device() {
  const loseContext = vi.fn();
  const canvas = {
    width: 0, height: 0,
    getContext: vi.fn(() => ({ isContextLost: () => false, getExtension: () => ({ loseContext }) })),
    toBlob: vi.fn((done: BlobCallback) => done(new Blob(["view"], { type: "image/png" }))),
  };
  vi.stubGlobal("document", { createElement: () => canvas });
  vi.stubGlobal("WebGL2RenderingContext", class {});
  const file = new File([new Uint8Array(24)], "책상.glb");
  const verified = { ok: true, verifiedBytes: new Uint8Array(24) };
  fixture.validate.mockResolvedValue({ result: verified });
  const controller = new AbortController();
  const preview = () => renderModelOrientations(file, controller.signal, "mobile");
  return { canvas, loseContext, verified, file, controller, preview };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

describe("배치 전 로컬 GLB 렌더링", () => {
  it("기기 예산과 검증을 통과한 사본으로 네 방향을 찍고 원점이 치우친 모델 전체를 같은 배율로 담는다", async () => {
    const { canvas, loseContext, verified, preview } = device();
    const desk = new Mesh(new BoxGeometry(4, 2, 0.6), new MeshBasicMaterial());
    desk.position.set(2, 1.5, -4);
    const release = vi.fn(() => { desk.geometry.dispose(); desk.material.dispose(); });
    fixture.load.mockResolvedValue({ ok: true, root: desk, dispose: release });
    const angles: number[] = [];
    fixture.render.mockImplementation((scene: Scene, camera: Camera) => {
      scene.updateMatrixWorld(true);
      camera.updateMatrixWorld(true);
      const pivot = scene.children.find(node => node instanceof Group);
      if (!pivot) throw new Error("회전 중심을 찾지 못했습니다.");
      angles.push(pivot.rotation.y);
      const bounds = new Box3().setFromObject(pivot, true);
      expect(bounds.getCenter(new Vector3()).length()).toBeCloseTo(0);
      for (const x of [bounds.min.x, bounds.max.x]) for (const y of [bounds.min.y, bounds.max.y]) {
        for (const z of [bounds.min.z, bounds.max.z]) {
          const projected = new Vector3(x, y, z).project(camera);
          expect(Math.max(...projected.toArray().map(Math.abs))).toBeLessThan(1);
        }
      }
    });
    expect(await preview()).toHaveLength(4);
    const [, policy, options] = fixture.validate.mock.calls[0];
    expect(policy.profile).toBe("mobile");
    expect(options.executionBackend).toBe("worker");
    expect(fixture.load.mock.calls[0][0]).toBe(verified);
    expect(fixture.load.mock.calls[0][1]).toBe(policy.budgets.mobile);
    expect(angles).toEqual([0, Math.PI / 2, Math.PI, Math.PI * 1.5]);
    expect(fixture.dispose).toHaveBeenCalledOnce();
    expect(release).toHaveBeenCalledOnce();
    expect(loseContext).toHaveBeenCalledOnce();
    expect([canvas.width, canvas.height]).toEqual([0, 0]);
  });

  it("용량 초과 파일은 읽지 않고 검증 실패 시에는 그래픽 자원을 만들지 않는다", async () => {
    const { canvas, file, preview } = device();
    const read = vi.spyOn(file, "arrayBuffer");
    Object.defineProperty(file, "size", { value: Number.MAX_SAFE_INTEGER, configurable: true });
    await expect(preview()).rejects.toThrow("preview-file-size");
    expect(read).not.toHaveBeenCalled();
    Object.defineProperty(file, "size", { value: 24 });
    fixture.validate.mockResolvedValue({ result: { ok: false, code: "invalid-magic" } });
    await expect(preview()).rejects.toThrow("invalid-magic");
    expect(canvas.getContext).not.toHaveBeenCalled();
    expect(fixture.load).not.toHaveBeenCalled();
  });

  it("파일을 바꾸는 동안 디코딩이 끝나도 한 장도 그리지 않고 모델과 렌더러를 정리한다", async () => {
    const { controller, loseContext, preview } = device();
    const release = vi.fn();
    fixture.load.mockImplementation(async () => {
      controller.abort();
      return { ok: true, root: new Group(), dispose: release };
    });
    await expect(preview()).rejects.toMatchObject({ name: "AbortError" });
    expect(fixture.render).not.toHaveBeenCalled();
    expect(release).toHaveBeenCalledOnce();
    expect(fixture.dispose).toHaveBeenCalledOnce();
    expect(loseContext).toHaveBeenCalledOnce();
  });
});
