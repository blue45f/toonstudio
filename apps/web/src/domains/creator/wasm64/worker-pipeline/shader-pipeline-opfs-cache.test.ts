import { createHash } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  SHADER_RECIPE_SCHEMA_TAG,
  ShaderPipelineOpfsCache,
  clearShaderRecipeMemoryFallbackForTests,
  type CachedShaderRecipe,
  type OpfsDirectoryLike,
  type ShaderRecipeIdbAdapter,
} from "./shader-pipeline-opfs-cache";

function createFakeOpfs(): { root: OpfsDirectoryLike; files: Map<string, string> } {
  const files = new Map<string, string>();
  const dir: OpfsDirectoryLike = {
    async getFileHandle(name, opts) {
      if (!files.has(name) && !opts?.create) throw new Error("NotFound");
      return {
        async getFile() {
          const raw = files.get(name);
          if (raw === undefined) throw new Error("NotFound");
          return { async text() { return raw; } };
        },
        async createWritable() {
          return {
            async write(data) { files.set(name, data); },
            async close() { /* noop */ },
          };
        },
      };
    },
    async removeEntry(name) {
      files.delete(name);
    },
  };
  return {
    files,
    root: {
      async getDirectoryHandle() {
        return dir;
      },
    },
  };
}

function createFakeIdb(): { adapter: ShaderRecipeIdbAdapter; map: Map<string, CachedShaderRecipe> } {
  const map = new Map<string, CachedShaderRecipe>();
  return {
    map,
    adapter: {
      async get(k) { return map.get(k) ?? null; },
      async put(rec) { map.set(rec.key, rec); },
      async delete(k) { map.delete(k); },
    },
  };
}

describe("shader-pipeline-opfs-cache", () => {
  afterEach(() => {
    clearShaderRecipeMemoryFallbackForTests();
    vi.restoreAllMocks();
  });

  it("stores and verifies shader recipes in OPFS primary store and purges tampered payloads", async () => {
    const fakeOpfs = createFakeOpfs();
    const fakeIdb = createFakeIdb();
    const cache = new ShaderPipelineOpfsCache({ opfsRoot: fakeOpfs.root, idb: fakeIdb.adapter });
    const saved = await cache.saveRecipe({
      key: "dirty-composite-wgsl",
      kind: "wgsl",
      source: "@compute fn main() {}",
      entryPoint: "main",
      adapterKey: "webgpu",
    });
    expect(saved.schemaTag).toBe(SHADER_RECIPE_SCHEMA_TAG);
    expect(fakeIdb.map.size).toBe(0);
    clearShaderRecipeMemoryFallbackForTests();

    const loaded = await cache.loadRecipe("dirty-composite-wgsl");
    expect(loaded?.source).toBe("@compute fn main() {}");

    // Corrupt stored JSON entry -> automatically purged and returns null
    const storedKey = Array.from(fakeOpfs.files.keys())[0]!;
    const corrupted = { ...saved, source: "@compute fn tampered() {}" };
    fakeOpfs.files.set(storedKey, JSON.stringify(corrupted));
    expect(await cache.loadRecipe("dirty-composite-wgsl")).toBeNull();
    expect(fakeOpfs.files.has(storedKey)).toBe(false);
  });

  const glslRecipe = {
    key: "glsl-tile",
    kind: "glsl",
    source: "void main() {}",
    entryPoint: "main",
    adapterKey: "webgl2",
  } as const;

  it.each([
    { reason: "tampered source", patch: { source: "void main() { discard; }" } },
    { reason: "schema mismatch", patch: { schemaTag: SHADER_RECIPE_SCHEMA_TAG - 1 } },
    { reason: "key mismatch", patch: { key: "other" } },
    { reason: "read error", patch: null },
  ])("purges only the requested IndexedDB recipe on $reason", async ({ patch }) => {
    const { adapter, map } = createFakeIdb();
    const cache = new ShaderPipelineOpfsCache({ opfsRoot: null, idb: adapter });
    const saved = await cache.saveRecipe(glslRecipe);
    const other = await cache.saveRecipe({ ...glslRecipe, key: "other" });
    clearShaderRecipeMemoryFallbackForTests();

    if (patch) map.set(saved.key, { ...saved, ...patch });
    else vi.spyOn(adapter, "get").mockRejectedValueOnce(new Error("IndexedDB read failed"));

    expect(await cache.loadRecipe(saved.key)).toBeNull();
    expect(map.has(saved.key)).toBe(false);
    expect(await cache.loadRecipe(other.key)).toEqual(other);
  });

  it("falls back to IndexedDB tier when OPFS is absent and caches compiled pipelines per GPUDevice WeakMap", async () => {
    const fakeIdb = createFakeIdb();
    const cache = new ShaderPipelineOpfsCache({ opfsRoot: null, idb: fakeIdb.adapter });
    await cache.saveRecipe(glslRecipe);
    clearShaderRecipeMemoryFallbackForTests();

    const hit = await cache.loadRecipe(glslRecipe.key);
    expect(hit).toStrictEqual({
      ...glslRecipe,
      schemaTag: SHADER_RECIPE_SCHEMA_TAG,
      sha256Hex: createHash("sha256").update("glsl:main:webgl2:void main() {}").digest("hex"),
      createdAtMs: expect.any(Number),
    });

    const gpuDev = { id: "dev-a" };
    const pipelineToken = { compiled: true };
    cache.setSessionPipeline(gpuDev, "glsl-tile", pipelineToken);
    expect(cache.getSessionPipeline(gpuDev, "glsl-tile")).toBe(pipelineToken);
    expect(cache.getSessionPipeline({ id: "dev-b" }, "glsl-tile")).toBeNull();
  });
});
