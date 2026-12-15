import { ConflictException, ServiceUnavailableException } from "@nestjs/common";
import { describe, expect, it, vi } from "vitest";

import { cancelStudio3dRemoteJob } from "./studio-3d-remote-cancellation";

describe("3D 원격 작업 취소", () => {
  it.each([
    { state: "uploading", errorType: ConflictException },
    { state: "generating-geometry", errorType: ServiceUnavailableException },
  ] as const)("$state 작업에 식별자가 없으면 공급자를 만들지 않는다", async ({ state, errorType }) => {
    const createProvider = vi.fn(() => ({}));
    const openIdentity = vi.fn();

    await expect(cancelStudio3dRemoteJob({
      state,
      sealedIdentity: undefined,
      createProvider,
      openIdentity,
    })).rejects.toBeInstanceOf(errorType);
    expect(createProvider).not.toHaveBeenCalled();
    expect(openIdentity).not.toHaveBeenCalled();
  });

  it("원격 취소 미지원 공급자는 식별자를 복호화하기 전에 거절한다", async () => {
    const openIdentity = vi.fn();

    await expect(cancelStudio3dRemoteJob({
      state: "generating-geometry",
      sealedIdentity: "sealed-job-identity",
      createProvider: () => ({}),
      openIdentity,
    })).rejects.toBeInstanceOf(ConflictException);
    expect(openIdentity).not.toHaveBeenCalled();
  });

  it("공급자 생성 뒤 식별자를 열고 공급자 receiver를 유지하여 원격 취소를 호출한다", async () => {
    const calls: string[] = [];
    const identity = { taskId: "remote-job" };
    const provider = {
      identity,
      cancel(job: unknown): Promise<void> {
        expect(this.identity).toBe(job);
        calls.push("cancel");
        return Promise.resolve();
      },
    };

    await cancelStudio3dRemoteJob({
      state: "generating-geometry",
      sealedIdentity: "sealed-job-identity",
      createProvider: () => {
        calls.push("provider");
        return provider;
      },
      openIdentity: (sealed) => {
        expect(sealed).toBe("sealed-job-identity");
        calls.push("identity");
        return identity;
      },
    });

    expect(calls).toEqual(["provider", "identity", "cancel"]);
  });
});
