import { beforeEach, describe, expect, it, vi } from "vitest";

const MOCK_NATURAL_IDLE_POSES = [
  { id: "idle-calm", label: "편안한 대기", tone: "일상", bones: {} },
];
const MOCK_EXTRA_POSE_PRESETS = [
  { id: "action-dash", label: "전력 질주", tone: "액션", bones: {} },
];

beforeEach(() => {
  vi.resetModules();
  vi.restoreAllMocks();
});

describe("cutPoseCatalogLoader", () => {
  it("defers importing presets until load(), maps compact candidates, and caches success", async () => {
    const presetImportSpy = vi.fn(() => ({
      NATURAL_IDLE_POSES: MOCK_NATURAL_IDLE_POSES,
      EXTRA_POSE_PRESETS: MOCK_EXTRA_POSE_PRESETS,
    }));

    vi.doMock("../studio-pose-presets", presetImportSpy);

    const { cutPoseCatalogLoader } = await import("./webtoon-cut-pose-catalog");
    expect(presetImportSpy).not.toHaveBeenCalled();

    const firstPromise = cutPoseCatalogLoader.load();
    const secondPromise = cutPoseCatalogLoader.load();
    expect(firstPromise).toBe(secondPromise);

    const [first, second] = await Promise.all([firstPromise, secondPromise]);
    expect(presetImportSpy).toHaveBeenCalledTimes(1);
    expect(first).toBe(second);
    expect(first).toEqual([
      { id: "idle-calm", label: "편안한 대기", tone: "일상" },
      { id: "action-dash", label: "전력 질주", tone: "액션" },
    ]);
    expect(Object.isFrozen(first)).toBe(true);
    expect("bones" in first[0]!).toBe(false);

    const third = await cutPoseCatalogLoader.load();
    expect(third).toBe(first);
    expect(presetImportSpy).toHaveBeenCalledTimes(1);
  });

  it("resets the cached promise when loading fails so a later attempt retries cleanly", async () => {
    const readSpy = vi.fn();
    let failedOnce = false;
    vi.doMock("../studio-pose-presets", () => {
      const mod = { EXTRA_POSE_PRESETS: MOCK_EXTRA_POSE_PRESETS };
      Object.defineProperty(mod, "NATURAL_IDLE_POSES", {
        enumerable: true,
        get() {
          readSpy();
          if (!failedOnce) {
            failedOnce = true;
            throw new Error("chunk load failed");
          }
          return MOCK_NATURAL_IDLE_POSES;
        },
      });
      return mod;
    });

    const { cutPoseCatalogLoader } = await import("./webtoon-cut-pose-catalog");

    await expect(cutPoseCatalogLoader.load()).rejects.toThrow("chunk load failed");
    expect(readSpy).toHaveBeenCalledTimes(1);

    const recovered = await cutPoseCatalogLoader.load();
    expect(readSpy).toHaveBeenCalledTimes(2);
    expect(recovered).toEqual([
      { id: "idle-calm", label: "편안한 대기", tone: "일상" },
      { id: "action-dash", label: "전력 질주", tone: "액션" },
    ]);
  });

  it("swallows errors on preload() while still clearing the cache for subsequent load()", async () => {
    const readSpy = vi.fn();
    let failedOnce = false;
    vi.doMock("../studio-pose-presets", () => {
      const mod = { EXTRA_POSE_PRESETS: [] };
      Object.defineProperty(mod, "NATURAL_IDLE_POSES", {
        enumerable: true,
        get() {
          readSpy();
          if (!failedOnce) {
            failedOnce = true;
            throw new Error("warm-up timeout");
          }
          return MOCK_NATURAL_IDLE_POSES;
        },
      });
      return mod;
    });

    const { cutPoseCatalogLoader } = await import("./webtoon-cut-pose-catalog");

    cutPoseCatalogLoader.preload();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(readSpy).toHaveBeenCalledTimes(1);

    const entries = await cutPoseCatalogLoader.load();
    expect(readSpy).toHaveBeenCalledTimes(2);
    expect(entries).toEqual([{ id: "idle-calm", label: "편안한 대기", tone: "일상" }]);
  });
});
