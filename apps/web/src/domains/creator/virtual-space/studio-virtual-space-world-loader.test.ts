import { describe, expect, it, vi } from "vitest";

import { DEFAULT_STUDIO_WORLD_MANIFEST } from "./studio-virtual-space-world-manifest";
import { loadStudioVirtualSpaceWorldManifest } from "./studio-virtual-space-world-loader";

describe("loadStudioVirtualSpaceWorldManifest", () => {
  it("stalled fetch 시 timeoutMs 내에 기본 월드로 안전 복귀하고 abort 신호를 전달한다", async () => {
    let observedAbort = false;
    const result = await loadStudioVirtualSpaceWorldManifest(
      "/assets/virtual-studio/world/default-world.json",
      (_url, init) => new Promise((resolve) => {
        init?.signal?.addEventListener("abort", () => {
          observedAbort = true;
          resolve({
            ok: true,
            json: async () => ({}),
          });
        }, { once: true });
      }),
      undefined,
      15,
    );
    expect(observedAbort).toBe(true);
    expect(result).toBe(DEFAULT_STUDIO_WORLD_MANIFEST);
  });

  it("json 파싱이 신호 없이 멈춰도 timeoutMs 후 기본 월드로 복귀한다", async () => {
    const result = await loadStudioVirtualSpaceWorldManifest(
      "/assets/virtual-studio/world/default-world.json",
      async () => ({
        ok: true,
        json: () => new Promise(() => undefined),
      }),
      undefined,
      15,
    );
    expect(result).toBe(DEFAULT_STUDIO_WORLD_MANIFEST);
  });

  it("유효한 Tiled JSON 응답은 정상 월드로 변환한다", async () => {
    const json = vi.fn(async () => ({
      width: Math.ceil(DEFAULT_STUDIO_WORLD_MANIFEST.width / 128),
      height: Math.ceil(DEFAULT_STUDIO_WORLD_MANIFEST.height / 128),
      tilewidth: 128,
      tileheight: 128,
      properties: [{ name: "manifestId", value: "tiled-test-world" }],
      layers: [],
      tilesets: [],
    }));
    const result = await loadStudioVirtualSpaceWorldManifest(
      "/assets/virtual-studio/world/default-world.json",
      async () => ({ ok: true, json }),
      undefined,
      1_000,
    );
    expect(json).toHaveBeenCalledOnce();
    expect(result.id).toBe("tiled-test-world");
  });
});
