import { readFileSync } from "node:fs";

import { beforeEach, describe, expect, it, vi } from "vitest";

beforeEach(() => {
  vi.resetModules();
  vi.restoreAllMocks();
});

describe("studioWebtoonTensionMapLoader", () => {
  it("never statically imports StudioWebtoonTensionMapTab in the facade", () => {
    const source = readFileSync(
      new URL("./studio-webtoon-tension-map-loader.ts", import.meta.url),
      "utf-8",
    );
    expect(source).not.toMatch(/from\s+["']\.\/StudioWebtoonTensionMapTab["']/);
    expect(source).toContain('import("./StudioWebtoonTensionMapTab")');
  });

  it("deduplicates concurrent requests and caches the loaded module", async () => {
    const FakeTab = () => null;
    const importSpy = vi.fn(() => ({ StudioWebtoonTensionMapTab: FakeTab }));
    vi.doMock("./StudioWebtoonTensionMapTab", importSpy);

    const { studioWebtoonTensionMapLoader } = await import("./studio-webtoon-tension-map-loader");
    expect(importSpy).not.toHaveBeenCalled();

    const req1 = studioWebtoonTensionMapLoader.load();
    const req2 = studioWebtoonTensionMapLoader.load();
    expect(req1).toBe(req2);

    const [mod1, mod2] = await Promise.all([req1, req2]);
    expect(mod1 === mod2).toBe(true);
    expect(mod1.StudioWebtoonTensionMapTab).toBe(FakeTab);
    expect((await studioWebtoonTensionMapLoader.load()).StudioWebtoonTensionMapTab).toBe(FakeTab);
    expect(importSpy).toHaveBeenCalledTimes(1);
  });

  it("resets the cached promise after failure so the next load() retries", async () => {
    const FakeTab = () => null;
    const importSpy = vi
      .fn()
      .mockImplementationOnce(() => {
        throw new Error("tension chunk load error");
      })
      .mockImplementationOnce(() => ({ StudioWebtoonTensionMapTab: FakeTab }));
    vi.doMock("./StudioWebtoonTensionMapTab", importSpy);

    const { studioWebtoonTensionMapLoader } = await import("./studio-webtoon-tension-map-loader");

    await expect(studioWebtoonTensionMapLoader.load()).rejects.toThrow();
    const recovered = await studioWebtoonTensionMapLoader.load();
    expect(recovered.StudioWebtoonTensionMapTab).toBe(FakeTab);
    expect(importSpy).toHaveBeenCalledTimes(2);
  });

  it("ignores preload() rejection quietly while keeping retryability", async () => {
    const FakeTab = () => null;
    const importSpy = vi
      .fn()
      .mockImplementationOnce(() => {
        throw new Error("hover preload aborted");
      })
      .mockImplementationOnce(() => ({ StudioWebtoonTensionMapTab: FakeTab }));
    vi.doMock("./StudioWebtoonTensionMapTab", importSpy);

    const { studioWebtoonTensionMapLoader } = await import("./studio-webtoon-tension-map-loader");

    studioWebtoonTensionMapLoader.preload();
    await new Promise((resolve) => setTimeout(resolve, 0));

    const loaded = await studioWebtoonTensionMapLoader.load();
    expect(loaded.StudioWebtoonTensionMapTab).toBe(FakeTab);
    expect(importSpy).toHaveBeenCalledTimes(2);
  });
});
