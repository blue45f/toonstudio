import { afterEach, describe, expect, it, vi } from "vitest";

import { auditCloudflareR2Storage } from "./audit-cloudflare-r2-storage.mts";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("R2 저장 비용 읽기 전용 점검", () => {
  it("dist 없이 목록만 조회하고 계정 청구액 대신 명시적인 저장료 가정을 돌려준다", async () => {
    vi.stubEnv("CLOUDFLARE_ACCOUNT_ID", "a".repeat(32));
    vi.stubEnv("CLOUDFLARE_API_TOKEN", "audit-fixture");
    const requests: string[] = [];
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      expect(init.method ?? "GET").toBe("GET");
      expect(init.redirect).toBe("error");
      requests.push(url);
      return Response.json({ success: true, result: [{ key: "vrm/example.vrm", size: 6_000_000_000, etag: "a".repeat(32), storage_class: "Standard" }] });
    });
    const report = await auditCloudflareR2Storage();
    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatch(/\/objects\?per_page=1000$/u);
    expect(report.storage).toMatchObject({ scope: "bucket", accountUsageKnown: false, currentBytes: 6_000_000_000 });
    expect(report).toMatchObject({ objectCount: 1, inventoryComplete: true, automaticDeletionEnabled: false });
    expect(report.monthlyStorageScenario.accountSubscriptionVerified).toBe(false);
    expect(report.monthlyStorageScenario.allObjectsStandard).toBe(true);
    expect(report.storageClasses).toEqual({ Standard: { objects: 1, payloadBytes: 6_000_000_000 } });
    expect(JSON.stringify(report)).not.toContain("audit-fixture");
    expect(JSON.stringify(report)).not.toContain("vrm/example.vrm");
  });

  it("네트워크 재시도 진단이 JSON용 stdout이나 민감한 오류 원문을 오염시키지 않는다", async () => {
    vi.stubEnv("CLOUDFLARE_ACCOUNT_ID", "a".repeat(32));
    vi.stubEnv("CLOUDFLARE_API_TOKEN", "audit-fixture");
    const output = vi.spyOn(console, "log").mockImplementation(() => {});
    const warnings = vi.spyOn(console, "warn").mockImplementation(() => {});
    let calls = 0;
    vi.stubGlobal("fetch", async () => {
      if (++calls === 1) throw new Error("private network diagnostic fixture");
      return Response.json({ success: true, result: [] });
    });
    const report = await auditCloudflareR2Storage();
    expect(report.objectCount).toBe(0);
    expect(output).not.toHaveBeenCalled();
    expect(warnings).toHaveBeenCalledTimes(1);
    expect(warnings.mock.calls[0]?.[0]).not.toContain("private network diagnostic");
  });

  it("계정이 불명확하면 인증과 원격 조회 전에 중단한다", async () => {
    vi.stubEnv("CLOUDFLARE_ACCOUNT_ID", "");
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await expect(auditCloudflareR2Storage()).rejects.toThrow("CLOUDFLARE_ACCOUNT_ID");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
