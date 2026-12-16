import { afterEach, describe, expect, it, vi } from "vitest";

import { createAutosaveController } from "../autosave/autosaveController";
import { computeAutosaveRetryDelayMs, classifyAutosaveFailure } from "../autosave/retryPolicy";
import { createStudioAutosaveSupersededError } from "../../studio-cuttoon-editor/runtime/studio-autosave-monotonic-gate";

describe("autosaveController and retryPolicy (S5)", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("debounces 1500ms writes, writes empty tombstone when needed, and skips superseded generations", async () => {
    vi.useFakeTimers();
    let generation = 1;
    let canPublish = true;
    let meaningful = true;
    let hasAuthority = false;
    const persistDurable = vi.fn(async (gen: number) => ({
      authority: "opfs-journal" as const,
      savedAtMs: 1000,
      generation: gen,
    }));
    const writeEmptyTombstone = vi.fn(async (gen: number) => ({
      authority: "tombstone" as const,
      savedAtMs: 2000,
      generation: gen,
    }));

    const controller = createAutosaveController({
      isMounted: () => true,
      isLeader: () => true,
      getGeneration: () => generation,
      canPublishSnapshot: () => canPublish,
      isMeaningfulContent: () => meaningful,
      hasExistingAuthority: () => hasAuthority,
      persistDurable,
      writeEmptyTombstone,
    });

    controller.schedule();
    await vi.advanceTimersByTimeAsync(1_499);
    expect(persistDurable).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    expect(persistDurable).toHaveBeenCalledWith(1);
    expect(controller.store.getState().phase).toBe("saved");

    generation = 2;
    meaningful = false;
    hasAuthority = true;
    controller.schedule({ immediate: true });
    await vi.advanceTimersByTimeAsync(1);
    expect(writeEmptyTombstone).toHaveBeenCalledWith(2);

    generation = 3;
    canPublish = false;
    await controller.flushNow();
    expect(persistDurable).toHaveBeenCalledTimes(1);
    controller.dispose();
  });

  it("retries busy/transient failures with bounded backoff and cancels timers on dispose", async () => {
    vi.useFakeTimers();
    const persistDurable = vi.fn(async () => {
      throw new Error("OPFS temporarily busy");
    });

    const controller = createAutosaveController({
      isMounted: () => true,
      isLeader: () => true,
      getGeneration: () => 5,
      canPublishSnapshot: () => true,
      isMeaningfulContent: () => true,
      hasExistingAuthority: () => false,
      persistDurable,
      writeEmptyTombstone: vi.fn(),
      retryPolicy: { baseDelayMs: 500, maxAttempts: 2, jitterRatio: 0 },
    });

    await controller.flushNow();
    expect(controller.store.getState().phase).toBe("backoff");
    expect(controller.store.getState().retryCount).toBe(1);

    await vi.advanceTimersByTimeAsync(500);
    expect(persistDurable).toHaveBeenCalledTimes(2);
    expect(controller.store.getState().phase).toBe("backoff");

    await vi.advanceTimersByTimeAsync(1_000);
    expect(persistDurable).toHaveBeenCalledTimes(3);
    expect(controller.store.getState().phase).toBe("error");

    controller.dispose();
    expect(classifyAutosaveFailure(createStudioAutosaveSupersededError())).toBe("superseded");
    expect(computeAutosaveRetryDelayMs(5, { maxAttempts: 2 })).toBeNull();
  });
});
