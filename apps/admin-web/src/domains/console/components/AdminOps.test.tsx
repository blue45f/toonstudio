// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AdminGateOverrideProvider } from "../../../platform/http/admin-gate-state";

import { AdminOps } from "./AdminOps";

const api = vi.hoisted(() => vi.fn<(path: string, uid: string, options?: RequestInit) => Promise<unknown>>());
const translate = vi.hoisted(() => (key: string) => key);

vi.mock("../../../platform/http/admin-console-client", async (original) => ({
  ...await original<typeof import("../../../platform/http/admin-console-client")>(), adminFetch: api,
}));
vi.mock("../../../platform/auth/admin-session", async (original) => ({
  ...await original<typeof import("../../../platform/auth/admin-session")>(),
  useSession: () => ({ data: null, ready: true, error: null, status: "unauthenticated" }),
}));
vi.mock("../../../shared/lib/i18n", () => ({ useT: () => translate }));
vi.mock("./AdminMembershipPolicy", () => ({ AdminPaidOperationsToggle: () => null }));
vi.mock("./AdminIncidentStatus", () => ({ AdminIncidentStatus: () => null }));

function opsView(role: string, uid = "actor-a") {
  return <AdminGateOverrideProvider value={{ uid, gate: { kind: "admin", me: { id: uid, role, name: null, email: null } } }}>
    <AdminOps uid={uid} />
  </AdminGateOverrideProvider>;
}

const config = {
  monetizationEnabled: false, showCovers: true, showPricing: true, showAvailability: true, showSynopsis: true, showRelatedInfo: true,
};
const result = { generatedAt: "2027-01-01T00:00:00Z", samples: [] };
const configControls = ["admin.ops.monetizationTitle", "표지 이미지", "가격 비교(추정)", "플랫폼 유통 '어디서 봐'", "시놉시스 원문", "관련 정보 링크"];

beforeEach(() => {
  localStorage.removeItem("admin.benchmark.previousResult");
  api.mockReset().mockImplementation((path, _uid, options) => {
    if (path === "/config") return Promise.resolve(options?.method === "POST" ? { ...config, showCovers: false } : config);
    if (path.startsWith("/benchmark?")) return Promise.resolve(result);
    return Promise.reject(new Error("unexpected fixture path"));
  });
});
afterEach(() => {
  cleanup();
  localStorage.removeItem("admin.benchmark.previousResult");
  vi.restoreAllMocks();
});

describe("AdminOps verified role", () => {
  it("운영자 설정은 상태만 표시하고 벤치마크 호출을 시작하지 않는다", async () => {
    render(opsView("operator"));
    await screen.findByRole("switch", { name: configControls[0] });
    for (const name of configControls) {
      const toggle = screen.getByRole("switch", { name }) as HTMLButtonElement;
      expect(toggle.disabled).toBe(true);
      fireEvent.click(toggle);
    }
    const benchmark = screen.getByRole("button", { name: "admin.ops.runBenchmark" }) as HTMLButtonElement;
    expect(benchmark.disabled).toBe(true);
    fireEvent.click(benchmark);
    expect(api.mock.calls).toEqual([["/config", "actor-a"]]);
  });

  it("관리자 설정 변경과 벤치마크 실행은 합성 API에만 한 번씩 요청한다", async () => {
    render(opsView("admin"));
    const covers = await screen.findByRole("switch", { name: "표지 이미지" });
    fireEvent.click(covers);
    await waitFor(() => expect(covers.getAttribute("aria-checked")).toBe("false"));
    fireEvent.click(screen.getByRole("button", { name: "admin.ops.runBenchmark" }));
    await waitFor(() => expect(api.mock.calls.filter(([path]) => path.startsWith("/benchmark?"))).toHaveLength(1));
    expect(api.mock.calls.filter(([, , options]) => options?.method === "POST")).toEqual([
      ["/config", "actor-a", { method: "POST", body: JSON.stringify({ showCovers: false }) }],
    ]);
  });

  it("권한이 회수된 뒤 늦은 설정 및 벤치마크 응답은 상태 또는 저장소를 갱신하지 않는다", async () => {
    const saved = Promise.withResolvers<unknown>();
    const benchmark = Promise.withResolvers<unknown>();
    api.mockImplementation((path, _uid, options) => {
      if (path === "/config") return options?.method === "POST" ? saved.promise : Promise.resolve(config);
      if (path.startsWith("/benchmark?")) return benchmark.promise;
      return Promise.reject(new Error("unexpected fixture path"));
    });
    const view = render(opsView("admin"));
    fireEvent.click(await screen.findByRole("switch", { name: "표지 이미지" }));
    fireEvent.click(screen.getByRole("button", { name: "admin.ops.runBenchmark" }));
    view.rerender(opsView("operator"));
    await act(async () => {
      saved.resolve({ ...config, showCovers: false });
      benchmark.resolve(result);
    });
    expect(screen.getByRole("switch", { name: "표지 이미지" }).getAttribute("aria-checked")).toBe("true");
    expect(localStorage.getItem("admin.benchmark.previousResult")).toBeNull();
    expect((screen.getByRole("button", { name: "admin.ops.runBenchmark" }) as HTMLButtonElement).disabled).toBe(true);
  });
});
