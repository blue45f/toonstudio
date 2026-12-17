import { Uint16BufferAttribute } from "three";
import { describe, expect, it, vi } from "vitest";

import {
  buildCharacterSurfaceInkBvhSurface,
  characterSurfaceInkBvhClosestPoint,
  characterSurfaceInkBvhCorner,
  createCharacterSurfaceInkBvhLoader,
  disposeCharacterSurfaceInkBvhSurface,
  refitCharacterSurfaceInkBvhSurface,
  type CharacterSurfaceInkBvhRuntime,
} from "./character-surface-ink-bvh";

/** 바닥(z = 0)의 사각형 두 삼각형. 인덱스 순서를 일부러 뒤집어 삼각형 번호가 그대로 오는지 본다. */
function quad(): { positions: Float32Array; index: Uint16BufferAttribute } {
  return {
    positions: new Float32Array([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0]),
    index: new Uint16BufferAttribute([0, 2, 3, 0, 1, 2], 1),
  };
}

describe("펜선 BVH 런타임 로더", () => {
  it("동시에 여러 번 불러도 공급자를 한 번만 부르고 같은 약속을 나눠 쓴다", async () => {
    const runtime = {} as CharacterSurfaceInkBvhRuntime;
    const load = vi.fn(async () => runtime);
    const loader = createCharacterSurfaceInkBvhLoader(load);
    expect(loader.peek()).toBeNull();
    const first = loader.load();
    expect(loader.load()).toBe(first);
    await expect(first).resolves.toBe(runtime);
    await expect(loader.load()).resolves.toBe(runtime);
    expect(loader.peek()).toBe(runtime);
    expect(load).toHaveBeenCalledOnce();
  });

  it("불러오기가 실패하면 다음 부름에서 다시 시도한다", async () => {
    const runtime = {} as CharacterSurfaceInkBvhRuntime;
    const load = vi.fn<() => Promise<CharacterSurfaceInkBvhRuntime>>()
      .mockRejectedValueOnce(new Error("청크를 받지 못했어요."))
      .mockResolvedValueOnce(runtime);
    const loader = createCharacterSurfaceInkBvhLoader(load);
    await expect(loader.load()).rejects.toThrow("청크를 받지 못했어요.");
    expect(loader.peek()).toBeNull();
    await expect(loader.load()).resolves.toBe(runtime);
    expect(load).toHaveBeenCalledTimes(2);
  });
});

describe("표면 사본 BVH(실제 three-mesh-bvh)", () => {
  it("원래 삼각형 번호로 광선 · 최근접점을 돌려주고 위치를 고친 뒤 refit 하면 따라온다", async () => {
    const runtime = await createCharacterSurfaceInkBvhLoader().load();
    const { positions, index } = quad();
    const surface = buildCharacterSurfaceInkBvhSurface(runtime, positions, index);
    if (!surface) throw new Error("BVH 사본을 만들지 못했어요.");
    expect(surface.triangleCount).toBe(2);
    expect(surface.positions).toBe(positions);
    expect(surface.geometry.index?.array).not.toBe(index.array);
    expect([0, 1, 2].map((corner) => characterSurfaceInkBvhCorner(surface, 1, corner))).toEqual([0, 1, 2]);
    // 점 (0.8, 0.2) 는 삼각형 1(0, 1, 2) 위다.
    const down = { origin: [0.8, 0.2, 1] as const, direction: [0, 0, -1] as const, near: 0, far: Number.POSITIVE_INFINITY };
    const hit = runtime.raycastFirst(surface.tree, down);
    expect(hit?.faceIndex).toBe(1);
    expect(hit?.distance).toBeCloseTo(1, 6);
    const closest = characterSurfaceInkBvhClosestPoint(runtime, surface, [0.2, 0.8, 0.05], 0.1);
    expect(closest?.faceIndex).toBe(0);
    expect(closest?.point[2]).toBeCloseTo(0, 6);
    // three-mesh-bvh 의 최대 거리는 상자 가지치기용이라(뿌리가 잎이면 검사하지 않는다) 더 먼 점도 돌려준다.
    expect(runtime.closestPoint(surface.tree, [0.2, 0.8, 0.5], 0.1)?.distance).toBeCloseTo(0.5, 6);
    expect(characterSurfaceInkBvhClosestPoint(runtime, surface, [0.2, 0.8, 0.5], 0.1)).toBeNull();
    expect(characterSurfaceInkBvhClosestPoint(runtime, surface, [0.2, 0.8, 0.5], Number.NaN)).toBeNull();
    for (let vertex = 0; vertex < 4; vertex += 1) positions[vertex * 3 + 2] = -0.5;
    refitCharacterSurfaceInkBvhSurface(runtime, surface);
    expect(runtime.raycastFirst(surface.tree, down)?.distance).toBeCloseTo(1.5, 6);
    const dispose = vi.spyOn(surface.geometry, "dispose");
    disposeCharacterSurfaceInkBvhSurface(runtime, surface);
    expect(dispose).toHaveBeenCalledOnce();
  });

  it("인덱스가 없으면 정점 셋씩 삼각형으로 보고, 삼각형이 없거나 위치가 유한하지 않으면 짓지 않는다", async () => {
    const runtime = await createCharacterSurfaceInkBvhLoader().load();
    const loose = buildCharacterSurfaceInkBvhSurface(runtime, new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), null);
    expect(loose?.triangleCount).toBe(1);
    expect(loose && characterSurfaceInkBvhCorner(loose, 0, 2)).toBe(2);
    expect(buildCharacterSurfaceInkBvhSurface(runtime, new Float32Array([0, 0, 0, 1, 0, 0]), null)).toBeNull();
    expect(buildCharacterSurfaceInkBvhSurface(runtime, new Float32Array([0, 0, Number.NaN, 1, 0, 0, 0, 1, 0]), null)).toBeNull();
  });
});
