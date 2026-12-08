import { describe, expect, it, vi } from "vitest";

import { IntelligentResourceCache } from "./intelligent-resource-cache";

describe("IntelligentResourceCache", () => {
  it("바이트 예산 기반 진성 LRU 축출과 MRU 승격 및 dispose 훅을 정확히 실행한다", () => {
    const disposed: string[] = [];
    const cache = new IntelligentResourceCache({
      maxBytes: 2500,
      maxEntries: 10,
    });

    cache.set("a", { payload: 1 }, { kind: "image-bitmap", byteSize: 1000, dispose: () => disposed.push("a") });
    cache.set("b", { payload: 2 }, { kind: "mesh-glb", byteSize: 1000, dispose: () => disposed.push("b") });
    // 'a' 접근 -> MRU 승격, 'b'가 LRU가 됨
    expect(cache.get("a")).toEqual({ payload: 1 });

    // 1000B 추가 시 총 3000B > 2500B -> 'b'가 먼저 축출되어야 함
    cache.set("c", { payload: 3 }, { kind: "pose-meta", byteSize: 1000, dispose: () => disposed.push("c") });
    expect(cache.has("b")).toBe(false);
    expect(cache.has("a")).toBe(true);
    expect(cache.has("c")).toBe(true);
    expect(disposed).toEqual(["b"]);
  });

  it("동시 동일 키 acquireOrLoad 요청을 단 1회 로드로 인플라이트 병합한다", async () => {
    const cache = new IntelligentResourceCache();
    let loads = 0;
    const loader = async () => {
      loads += 1;
      await new Promise((r) => setTimeout(r, 12));
      return { loaded: true };
    };

    const [r1, r2, r3] = await Promise.all([
      cache.acquireOrLoad("glb:hero", loader, { kind: "mesh-glb", byteSize: 2048 }),
      cache.acquireOrLoad("glb:hero", loader, { kind: "mesh-glb", byteSize: 2048 }),
      cache.acquireOrLoad("glb:hero", loader, { kind: "mesh-glb", byteSize: 2048 }),
    ]);

    expect(loads).toBe(1);
    expect(r1).toBe(r2);
    expect(r2).toBe(r3);
    expect(cache.getStats().inflightDedupCount).toBe(2);
  });

  it("메모리 압력(serious/critical)과 라우트 스코프 이탈 해제를 반영한다", () => {
    const released: string[] = [];
    const cache = new IntelligentResourceCache({ maxBytes: 10_000 });
    cache.set("tex-1", "a", {
      kind: "filtered-layer",
      byteSize: 3000,
      scopeId: "route:/studio",
      dispose: () => released.push("tex-1"),
    });
    cache.set("tex-2", "b", {
      kind: "image-bitmap",
      byteSize: 3000,
      scopeId: "route:/discover",
      dispose: () => released.push("tex-2"),
    });
    cache.set("preset-core", "c", {
      kind: "editor-preset",
      byteSize: 1500,
      priority: "critical",
      scopeId: "global",
      dispose: () => released.push("preset-core"),
    });

    // critical 압력 -> 유효 상한 20% = 2048B -> 비필수(normal) tex-1, tex-2 축출, critical은 유지
    cache.applyMemoryPressure("critical");
    expect(cache.has("tex-1")).toBe(false);
    expect(cache.has("tex-2")).toBe(false);
    expect(cache.has("preset-core")).toBe(true);
    expect(released).toEqual(["tex-1", "tex-2"]);

    cache.applyMemoryPressure("nominal");
    cache.set("bg3d-1", "mesh", { kind: "mesh-glb", byteSize: 2000, scopeId: "route:/studio/bg3d" });
    const count = cache.releaseScope("route:/studio/bg3d");
    expect(count).toBe(1);
    expect(cache.has("bg3d-1")).toBe(false);
  });

  it("saveData 또는 저속 2G 네트워크에서는 백그라운드 워밍업을 중단한다", () => {
    const saveDataCache = new IntelligentResourceCache({
      getConnection: () => ({ saveData: true, effectiveType: "4g" }),
    });
    expect(saveDataCache.shouldAllowBackgroundWarmup()).toBe(false);

    const slow2gCache = new IntelligentResourceCache({
      getConnection: () => ({ saveData: false, effectiveType: "2g" }),
    });
    expect(slow2gCache.shouldAllowBackgroundWarmup()).toBe(false);

    const fast4gCache = new IntelligentResourceCache({
      getConnection: () => ({ saveData: false, effectiveType: "4g" }),
    });
    expect(fast4gCache.shouldAllowBackgroundWarmup()).toBe(true);
  });

  it("유휴 워밍업 큐(enqueueBackgroundWarmup)가 작업 후 캐시를 적재한다", async () => {
    const cache = new IntelligentResourceCache({
      getConnection: () => ({ saveData: false, effectiveType: "4g" }),
    });
    const run = vi.fn(() => ({ warm: "ok" }));
    cache.enqueueBackgroundWarmup([
      { key: "preset:warm", kind: "editor-preset", byteSize: 512, scopeId: "studio", run },
    ]);

    await new Promise((r) => setTimeout(r, 40));
    expect(run).toHaveBeenCalledTimes(1);
    expect(cache.get("preset:warm")).toEqual({ warm: "ok" });
  });
});
