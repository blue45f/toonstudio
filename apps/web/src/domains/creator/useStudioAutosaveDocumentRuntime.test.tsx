// @vitest-environment jsdom
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useStudioAutosaveDocumentRuntime } from "./useStudioAutosaveDocumentRuntime";

const leaseEvents = vi.hoisted(() => ({
  active: false,
  busyRejections: 0,
  openCalls: 0,
  releaseResolvers: [] as Array<() => void>,
  unblockedSecondMount: false,
}));

vi.mock("./studio-autosave-sqlite-store", () => ({
  acquireStudioAutosaveSqliteStore: vi.fn(async () => ({
    read: async () => null,
    write: async () => undefined,
    clear: async () => undefined,
  })),
}));

vi.mock("./studio-autosave-opfs-session", () => ({
  openStudioAutosaveDocumentSession: vi.fn(async () => {
    leaseEvents.openCalls += 1;
    if (leaseEvents.active) {
      leaseEvents.busyRejections += 1;
      throw Object.assign(new Error("LEASE_BUSY"), { code: "LEASE_BUSY" });
    }
    leaseEvents.active = true;
    const callIndex = leaseEvents.openCalls;
    const lease = {
      role: "leader" as const,
      basis: "web-locks" as const,
      onLeadershipChange: () => () => undefined,
      release: async () => {
        await new Promise<void>((resolve) => {
          leaseEvents.releaseResolvers.push(() => {
            leaseEvents.active = false;
            if (callIndex === 1) leaseEvents.unblockedSecondMount = true;
            resolve();
          });
        });
      },
    };
    const session = {
      read: async () => null,
      write: async () => ({ authority: "opfs-journal", savedAt: new Date().toISOString(), sequence: 1, revision: 1 }),
      clear: async () => ({ authority: "opfs-journal", savedAt: new Date().toISOString(), sequence: 2, revision: 1 }),
      dispose: async () => undefined,
    };
    return { role: "leader" as const, session, lease };
  }),
  reopenStudioAutosaveDocumentSessionForLeadership: vi.fn(async () => null),
  withStudioAutosaveDocumentLeadership: vi.fn(async (_lease: unknown, fn: () => Promise<unknown>) => fn()),
}));

afterEach(() => {
  cleanup();
  leaseEvents.active = false;
  leaseEvents.busyRejections = 0;
  leaseEvents.openCalls = 0;
  leaseEvents.releaseResolvers.length = 0;
  leaseEvents.unblockedSecondMount = false;
});

describe("useStudioAutosaveDocumentRuntime same-tab lease serialization", () => {
  it("awaits previous lease release before reopening the same autosaveKey on immediate remount", async () => {
    const first = renderHook(() => useStudioAutosaveDocumentRuntime({ autosaveKey: "toonstudio:work:remount-1" }));
    await waitFor(() => expect(leaseEvents.openCalls).toBe(1));

    // 즉시 언마운트 후 같은 키로 재마운트해도 이전 release 완료 전까지는 재오픈하지 않아 LEASE_BUSY가 발생하지 않는다.
    first.unmount();
    const second = renderHook(() => useStudioAutosaveDocumentRuntime({ autosaveKey: "toonstudio:work:remount-1" }));
    // 첫 번째 lease release가 진입할 때까지 대기하되 두 번째 세션은 아직 열리지 않는다.
    await waitFor(() => expect(leaseEvents.releaseResolvers).toHaveLength(1));
    expect(leaseEvents.openCalls).toBe(1);
    expect(leaseEvents.busyRejections).toBe(0);

    // 첫 번째 lease release 완료 후 두 번째 세션이 안전하게 열린다.
    leaseEvents.releaseResolvers[0]?.();
    await waitFor(() => expect(leaseEvents.openCalls).toBe(2));
    expect(leaseEvents.busyRejections).toBe(0);
    expect(leaseEvents.unblockedSecondMount).toBe(true);

    second.unmount();
    await waitFor(() => expect(leaseEvents.releaseResolvers).toHaveLength(2));
    leaseEvents.releaseResolvers[1]?.();
  });
});
