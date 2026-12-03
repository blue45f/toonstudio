import { ForbiddenException, type ExecutionContext } from "@nestjs/common";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { IpGovernanceOperatorGuard } from "./ip-governance.guard";

const { requireAdminUser } = vi.hoisted(() => ({ requireAdminUser: vi.fn() }));

vi.mock("../admin/admin-types", () => ({ requireAdminUser }));

function createContext(headers: Record<string, string | undefined>): ExecutionContext {
  return {
    switchToHttp: () => ({
      getRequest: () => ({ headers }),
    }),
  } as unknown as ExecutionContext;
}

describe("IpGovernanceOperatorGuard", () => {
  const guard = new IpGovernanceOperatorGuard();

  beforeEach(() => {
    requireAdminUser.mockReset();
  });

  it("검증된 사용자 id가 없으면 역할 헤더가 있어도 403이고 역할을 조회하지 않는다", async () => {
    await expect(
      guard.canActivate(createContext({ "x-toonstudio-governance-role": "legal-ops" })),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(requireAdminUser).not.toHaveBeenCalled();
  });

  it("로그인한 일반 회원은 역할 헤더를 admin으로 보내도 서버 역할 확인에서 403이다", async () => {
    requireAdminUser.mockRejectedValue(new ForbiddenException("관리자 전용 페이지예요."));

    await expect(
      guard.canActivate(
        createContext({
          "x-user-id": "user-reader-01",
          "x-toonstudio-governance-role": "admin",
        }),
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(requireAdminUser).toHaveBeenCalledWith("user-reader-01");
  });

  it("서버가 운영자로 확인한 사용자는 역할 헤더 없이 통과한다", async () => {
    requireAdminUser.mockResolvedValue({ id: "user-operator-01", role: "operator" });

    await expect(guard.canActivate(createContext({ "x-user-id": "user-operator-01" }))).resolves.toBe(true);
    expect(requireAdminUser).toHaveBeenCalledWith("user-operator-01");
  });
});
