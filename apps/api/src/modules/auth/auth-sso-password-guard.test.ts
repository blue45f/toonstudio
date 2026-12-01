import { describe, expect, it } from "vitest";
import { assertSsoPasswordLoginAllowed } from "./auth-sso-password-guard";

describe("assertSsoPasswordLoginAllowed", () => {
  it("차단 대상이면 SSO_REQUIRED로 거절한다", async () => {
    await expect(assertSsoPasswordLoginAllowed("user-1", async () => true)).rejects.toMatchObject({
      status: 403,
      response: { code: "SSO_REQUIRED" },
    });
  });

  it("차단 대상이 아니면 통과한다", async () => {
    await expect(assertSsoPasswordLoginAllowed("user-1", async () => false)).resolves.toBeUndefined();
  });

  it("guard가 없으면 차단하지 않는다", async () => {
    await expect(assertSsoPasswordLoginAllowed("user-1")).resolves.toBeUndefined();
  });
});
