import { readFileSync } from "node:fs";

import { beforeEach, describe, expect, it, vi } from "vitest";

beforeEach(() => {
  vi.resetModules();
  vi.restoreAllMocks();
});

describe("studioWebtoonAssistantLoader", () => {
  it("never statically imports StudioWebtoonAssistantContent in the facade", () => {
    const source = readFileSync(
      new URL("./studio-webtoon-assistant-loader.ts", import.meta.url),
      "utf-8",
    );
    expect(source).not.toMatch(/from\s+["']\.\/StudioWebtoonAssistantContent["']/);
    expect(source).toContain('import("./StudioWebtoonAssistantContent")');
  });

  it("shares in-flight and fulfilled module requests across load() calls", async () => {
    const FakeModal = () => null;
    const importSpy = vi.fn(() => ({ StudioWebtoonAssistantModal: FakeModal }));
    vi.doMock("./StudioWebtoonAssistantContent", importSpy);

    const { studioWebtoonAssistantLoader } = await import("./studio-webtoon-assistant-loader");
    expect(importSpy).not.toHaveBeenCalled();

    const first = studioWebtoonAssistantLoader.load();
    const second = studioWebtoonAssistantLoader.load();
    expect(first).toBe(second);

    const [modA, modB] = await Promise.all([first, second]);
    expect(modA === modB).toBe(true);
    expect(modA.StudioWebtoonAssistantModal).toBe(FakeModal);
    expect((await studioWebtoonAssistantLoader.load()).StudioWebtoonAssistantModal).toBe(FakeModal);
    expect(importSpy).toHaveBeenCalledTimes(1);
  });

  it("clears the cache on rejection so a subsequent load() retries", async () => {
    const FakeModal = () => null;
    const importSpy = vi
      .fn()
      .mockImplementationOnce(() => {
        throw new Error("assistant chunk unavailable");
      })
      .mockImplementationOnce(() => ({ StudioWebtoonAssistantModal: FakeModal }));
    vi.doMock("./StudioWebtoonAssistantContent", importSpy);

    const { studioWebtoonAssistantLoader } = await import("./studio-webtoon-assistant-loader");

    await expect(studioWebtoonAssistantLoader.load()).rejects.toThrow();
    const recovered = await studioWebtoonAssistantLoader.load();
    expect(recovered.StudioWebtoonAssistantModal).toBe(FakeModal);
    expect(importSpy).toHaveBeenCalledTimes(2);
  });

  it("swallows preload() failures and allows retrying via load()", async () => {
    const FakeModal = () => null;
    const importSpy = vi
      .fn()
      .mockImplementationOnce(() => {
        throw new Error("network aborted");
      })
      .mockImplementationOnce(() => ({ StudioWebtoonAssistantModal: FakeModal }));
    vi.doMock("./StudioWebtoonAssistantContent", importSpy);

    const { studioWebtoonAssistantLoader } = await import("./studio-webtoon-assistant-loader");

    studioWebtoonAssistantLoader.preload();
    await new Promise((resolve) => setTimeout(resolve, 0));

    const loaded = await studioWebtoonAssistantLoader.load();
    expect(loaded.StudioWebtoonAssistantModal).toBe(FakeModal);
    expect(importSpy).toHaveBeenCalledTimes(2);
  });
});
