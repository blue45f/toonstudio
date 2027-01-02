import { ForbiddenException, ServiceUnavailableException } from "@nestjs/common";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AdminMetricsService } from "./admin-metrics.service";

const mocks = vi.hoisted(() => ({
  execute: vi.fn(),
  limit: vi.fn(),
  lifecycle: vi.fn(),
}));

vi.mock("../../platform/database", () => ({
  dbClient: { execute: mocks.execute },
  db: { select: () => ({ from: () => ({ where: () => ({ limit: mocks.limit }) }) }) },
  users: { id: "user.id", name: "user.name", email: "user.email", role: "user.role", status: "user.status" },
  creatorProfiles: {}, monetizationPlans: {}, creatorCampaigns: {},
  fanPostReplies: {}, fanPosts: {}, ratings: {}, reviewReplies: {}, reviews: {}, revenueLedger: {},
}));
vi.mock("../../server/user-lifecycle", () => ({
  ensureUserLifecycleSchema: mocks.lifecycle,
  normalizeUserAccountStatus: (status: string) => status,
}));
vi.mock("../../server/app-config", () => ({
  getAppConfig: vi.fn(), setAppConfig: vi.fn(),
}));

const user = { id: "user-1", name: "Example", email: "user@example.invalid", status: "active" };
const service = new AdminMetricsService();

beforeEach(() => {
  mocks.execute.mockReset();
  mocks.limit.mockReset();
  mocks.lifecycle.mockReset().mockResolvedValue(undefined);
});
afterEach(() => vi.restoreAllMocks());

describe("AdminMetricsService admin identity readiness", () => {
  it.each(["admin", "operator"])("returns the identity only for an active %s", async (role) => {
    mocks.limit.mockResolvedValue([{ ...user, role }]);
    await expect(service.getAdminMe(user.id)).resolves.toMatchObject({
      id: user.id, role, permissions: { scope: "full" },
    });
    expect(mocks.execute).not.toHaveBeenCalled();
  });

  it.each([
    [[]],
    [[{ ...user, role: "user" }]],
    [[{ ...user, role: "admin", status: "suspended" }]],
  ])("continues to deny unqualified identities with HTTP 403 (%j)", async (rows) => {
    mocks.limit.mockResolvedValue(rows);
    await expect(service.getAdminMe(user.id)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it.each(["query", "lifecycle"])("fails closed with retryable HTTP 503 on a %s outage", async (boundary) => {
    const failure = new Error("private infrastructure diagnostic");
    if (boundary === "query") mocks.limit.mockRejectedValue(failure);
    else mocks.lifecycle.mockRejectedValue(failure);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const error: unknown = await service.getAdminMe(user.id).catch((reason: unknown) => reason);
    expect(error).toBeInstanceOf(ServiceUnavailableException);
    if (!(error instanceof ServiceUnavailableException)) throw new Error("expected HTTP 503");
    expect(error.getStatus()).toBe(503);
    expect(JSON.stringify(error.getResponse())).not.toContain(failure.message);
    expect(mocks.execute).not.toHaveBeenCalled();
  });

  it("rejects a non-admin before accessing admin-only schema readiness", async () => {
    mocks.limit.mockResolvedValue([{ ...user, role: "user" }]);
    mocks.execute.mockRejectedValue(new Error("admin schema not ready"));
    await expect(service.getDashboard(user.id, 30)).rejects.toBeInstanceOf(ForbiddenException);
    expect(mocks.execute).not.toHaveBeenCalled();
  });

  it("still requires a ready admin schema after identity verification", async () => {
    mocks.limit.mockResolvedValue([{ ...user, role: "admin" }]);
    mocks.execute.mockRejectedValue(new Error("admin schema not ready"));
    await expect(service.getDashboard(user.id, 30)).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(mocks.execute).toHaveBeenCalled();
  });
});
