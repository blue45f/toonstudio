// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AdminGateOverrideProvider, useAdminGate, type AdminGateState } from "../components/admin-gate-state";
import { loadAdminI18nLocale } from "../admin-i18n-loader";
import { AdminRouter } from "./AdminRouter";

const traffic = vi.hoisted(() => Promise.withResolvers<void>());
vi.mock("@/shared/lib/i18n", () => ({ useI18n: () => "ko", useT: () => (key: string) => key }));
vi.mock("@/domains/auth/public/session/auth-session-store", () => ({ useSession: () => ({ data: null, status: "unauthenticated" }) }));
vi.mock("../admin-i18n-loader", () => ({ loadAdminI18nLocale: vi.fn(async () => {}) }));
vi.mock("@/domains/auth/public/auth-menu-shell", () => ({ AuthMenuShell: () => <button type="button">Sign in</button> }));
vi.mock("../shell/AdminShell", () => ({ AdminShell: ({ children, userId }: { children: ReactNode; userId: string }) => <section aria-label="Authorized admin shell" data-user-id={userId}>{children}</section> }));
vi.mock("../components/AdminToast", () => ({ AdminToastProvider: ({ children }: { children: ReactNode }) => children }));
vi.mock("../components/AdminDashboard", () => ({ AdminDashboard: ({ uid, onNavigate }: { uid: string; onNavigate: (tab: string) => void }) => <button type="button" onClick={() => onNavigate("campaigns")}>overview:{uid}</button> }));
vi.mock("../components/AdminTraffic", async () => { await traffic.promise; return { AdminTraffic: ({ uid }: { uid: string }) => <p>traffic:{uid}</p> }; });
vi.mock("../components/AdminPlans", () => ({ AdminPlans: ({ uid }: { uid: string }) => <p>plans:{uid}</p> }));
vi.mock("../components/AdminRevenue", () => ({ AdminRevenue: ({ uid }: { uid: string }) => <p>revenue:{uid}</p> }));
vi.mock("../components/AdminSupporterPayments", () => ({ AdminSupporterPayments: ({ uid }: { uid: string }) => <p>supporters:{uid}</p> }));
vi.mock("../components/AdminCreatorSupport", () => ({ AdminCreatorSupport: ({ uid }: { uid: string }) => <p>creator-support:{uid}</p> }));
vi.mock("../components/AdminPromos", () => ({ AdminPromos: ({ userId }: { userId: string }) => <p>promos:{userId}</p> }));
vi.mock("../components/AdminAnnouncements", () => ({ AdminAnnouncements: ({ userId }: { userId: string }) => <p>announcements:{userId}</p> }));
vi.mock("../components/AdminReports", () => ({ AdminReports: ({ userId }: { userId: string }) => <p>reports:{userId}</p> }));
vi.mock("../components/AdminSecurity", () => ({ AdminSecurity: ({ userId }: { userId: string }) => <p>security:{userId}</p> }));
vi.mock("../components/AdminAuditLogs", () => ({ AdminAuditLogs: ({ userId }: { userId: string }) => <p>audit:{userId}</p> }));
vi.mock("../components/AdminCampaigns", () => ({ AdminCampaigns: ({ uid }: { uid: string }) => <p>campaigns:{uid}</p> }));
vi.mock("@/platform/api", async () => {
  const { initialOperationPolicy, resolveOperationPolicy } = await import("@toonstudio/contracts/operation-policy");
  const policy = { revision: 0, draft: initialOperationPolicy(), updatedAt: "2026-09-22T00:00:00Z" };
  return { api: { get: vi.fn(async () => ({ policy, effective: resolveOperationPolicy(policy, null, new Date()), runtimeFingerprint: null, audit: [] })) }, getApiErrorMessage: async () => "정책 조회 실패" };
});
vi.mock("../components/AdminOps", () => ({ AdminOps: ({ uid }: { uid: string }) => <p>ops:{uid}</p> }));
// 운영 경로의 목적별 전환은 실제 workspace를 사용하며 업무 컴포넌트만 격리한다.
vi.mock("../components/AdminIntegrations", () => ({ AdminIntegrations: () => <p>integrations</p> }));
vi.mock("../AdminMembersPage", () => ({ AdminMembersPage: () => { const gate = useAdminGate(); return <p>members:{gate.uid}:{gate.gate.kind}</p>; } }));
vi.mock("../AdminCommunityPage", () => ({ AdminCommunityPage: () => { const gate = useAdminGate(); return <p>community:{gate.uid}:{gate.gate.kind}</p>; } }));

const authorized: AdminGateState = { gate: { kind: "admin", me: { id: "actor-a", name: "A", email: null, role: "admin" } }, uid: "actor-a" };
function Location() { const location = useLocation(); return <output aria-label="Current location">{location.pathname}{location.search}{location.hash}</output>; }
function open(path: string, state = authorized) {
  return render(<MemoryRouter initialEntries={[path]}><AdminGateOverrideProvider value={state}><AdminRouter /><Location /></AdminGateOverrideProvider></MemoryRouter>);
}
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("AdminRouter access and real route transitions", () => {
  it("운영 설정 조회 중·실패 후에도 독립 검증 보드의 실제 문서 진입점을 유지한다", async () => {
    const { AdminOps: ActualAdminOps } = await vi.importActual<typeof import("../components/AdminOps")>("../components/AdminOps");
    const client = await import("../components/admin-client");
    const fetch = vi.spyOn(client, "adminFetch").mockRejectedValue(new Error("운영 설정 fixture 실패"));
    render(<ActualAdminOps uid="actor-a" />);

    const link = screen.getByRole("link", { name: "admin.ciQuality.open" });
    expect(link.tagName).toBe("A");
    expect(link.getAttribute("href")).toBe("/admin/platform/quality/");
    expect(link.hasAttribute("target")).toBe(false);
    expect(screen.getByRole("heading", { name: "admin.ciQuality.title" })).toBeTruthy();
    const workspaceLink = screen.getByRole("link", { name: "admin.workspace.open" });
    expect(workspaceLink.getAttribute("href")).toBe("/admin/workspace/");
    expect(workspaceLink.hasAttribute("target")).toBe(false);
    const productionChangesLink = screen.getByRole("link", { name: "admin.productionChanges.open" });
    expect(productionChangesLink.getAttribute("href")).toBe("/admin/production/changes/");
    expect(productionChangesLink.hasAttribute("target")).toBe(false);
    const opsOverviewLink = screen.getByRole("link", { name: /운영·배포 원장/u });
    expect(opsOverviewLink.getAttribute("href")).toBe("/admin/platform/quality/?view=ops-overview");
    expect(opsOverviewLink.hasAttribute("target")).toBe(false);
    await screen.findByText("운영 설정 fixture 실패");
    expect(screen.getByRole("link", { name: "admin.ciQuality.open" })).toBe(link);
    expect(screen.getByRole("link", { name: "admin.workspace.open" })).toBe(workspaceLink);
    expect(screen.getByRole("link", { name: "admin.productionChanges.open" })).toBe(productionChangesLink);
    expect(screen.getByRole("link", { name: /운영·배포 원장/u })).toBe(opsOverviewLink);
    const businessPlan = screen.getByRole("link", { name: "admin.businessPlan.open" });
    expect(businessPlan.tagName).toBe("A");
    expect(businessPlan.getAttribute("href")).toBe("/admin/growth/business-plan/");
    expect(businessPlan.hasAttribute("target")).toBe(false);
    await screen.findByText("운영 설정 fixture 실패");
    expect(screen.getByRole("link", { name: "admin.ciQuality.open" })).toBe(link);
    expect(screen.getByRole("link", { name: "admin.businessPlan.open" })).toBe(businessPlan);
    expect(fetch.mock.calls).toEqual([["/config", "actor-a"]]);
  });

  it("shows a loading surface until the authorized lazy route resolves", async () => {
    open("/admin/analytics/traffic");
    expect(screen.getByLabelText("Authorized admin shell").getAttribute("data-user-id")).toBe("actor-a");
    expect(document.querySelector('[aria-busy="true"]')).not.toBeNull();
    expect(screen.queryByText("traffic:actor-a")).toBeNull();
    traffic.resolve();
    expect(await screen.findByText("traffic:actor-a")).toBeTruthy();
    expect(document.querySelector('[aria-busy="true"]')).toBeNull();
    expect(loadAdminI18nLocale).toHaveBeenCalledWith("ko");
    expect(document.title).toContain("admin.tabs.traffic");
  });
  it.each([
    ["loading", { kind: "loading" }], ["guest", { kind: "guest" }],
    ["forbidden", { kind: "forbidden" }], ["error", { kind: "error", message: "Account lookup failed" }],
  ] as const)("does not render private route content for %s", (kind, gate) => {
    open("/admin/security/audit", { gate, uid: undefined });
    expect(screen.queryByLabelText("Authorized admin shell")).toBeNull();
    expect(screen.queryByText("audit:actor-a")).toBeNull();
    expect(screen.queryByRole("button", { name: "Sign in" }) !== null).toBe(kind !== "loading");
    if (kind === "error") expect(screen.getByText("Account lookup failed")).toBeTruthy();
    if (kind !== "loading") expect(screen.getByRole("link").getAttribute("href")).toBe("/");
  });
  it("requires an actual user id even with an admin-shaped gate", () => {
    open("/admin/overview", { gate: authorized.gate, uid: undefined });
    expect(screen.queryByLabelText("Authorized admin shell")).toBeNull();
    expect(screen.queryByText("overview:actor-a")).toBeNull();
  });
  it.each([
    ["/admin/overview", "overview:actor-a"], ["/admin/analytics/traffic", "traffic:actor-a"],
    ["/admin/users/members", "members:actor-a:admin"], ["/admin/trust/cases", "reports:actor-a"],
    ["/admin/trust/community", "community:actor-a:admin"], ["/admin/monetization/plans", "plans:actor-a"],
    ["/admin/monetization/revenue", "revenue:actor-a"], ["/admin/monetization/supporters", "supporters:actor-a"], ["/admin/monetization/creator-support", "creator-support:actor-a"], ["/admin/monetization/funding", "campaigns:actor-a"],
    ["/admin/growth/promotions", "promos:actor-a"], ["/admin/engagement/announcements", "announcements:actor-a"],
    ["/admin/platform/operations", "ops:actor-a"], ["/admin/security/access", "security:actor-a"],
    ["/admin/security/audit", "audit:actor-a"],
  ])("routes %s to the correct feature with the verified actor", async (path, content) => {
    open(path); expect(await screen.findByText(content)).toBeTruthy();
    expect(screen.getByLabelText("Current location").textContent).toBe(path);
  });
  it("opens one operations task and preserves the canonical legacy destination", async () => {
    open("/admin?tab=ops");
    expect(await screen.findByText("ops:actor-a")).toBeTruthy();
    expect(screen.queryByText("admin.operatingMode.title")).toBeNull();
    expect(screen.getByLabelText("Current location").textContent).toBe("/admin/platform/operations");
    fireEvent.click(screen.getByRole("button", { name: "운영 정책" }));
    expect(await screen.findByText("admin.operatingMode.title")).toBeTruthy();
    expect(screen.getByLabelText("Current location").textContent).toBe("/admin/platform/operations?view=policy");
  });
  it.each([
    ["/admin/platform/operations?view=ops-overview", "/admin/platform/quality/?view=ops-overview"],
    ["/admin/platform/operations/?source=bookmark&view=ops-overview#evidence", "/admin/platform/quality/?source=bookmark&view=ops-overview#evidence"],
  ])("운영 원장 호환 주소 %s는 독립 관리자 문서를 연다", (path, destination) => {
    const replace = vi.fn();
    vi.stubGlobal("location", { replace });
    open(path, { gate: { kind: "guest" }, uid: undefined });
    expect(replace).toHaveBeenCalledExactlyOnceWith(destination);
    expect(screen.queryByLabelText("Authorized admin shell")).toBeNull();
  });
  it.each([
    ["?view=ops-overview-preview", "서비스 상태·설정"],
    ["?view=policy", "운영 정책"],
    ["?view=evidence", "정책 검토 근거"],
    ["?view=integrations", "외부 연동 상태"],
    ["#integrations", "외부 연동 상태"],
  ])("웹 운영 보기 %s는 기존 탭에서 열린다", async (query, label) => {
    const replace = vi.fn();
    vi.stubGlobal("location", { replace });
    open(`/admin/platform/operations${query}`);
    expect((await screen.findByRole("button", { name: label })).getAttribute("aria-current")).toBe("page");
    expect(replace).not.toHaveBeenCalled();
  });
  it("redirects legacy URLs without losing unrelated search and anchor", async () => {
    open("/admin?tab=reports&source=shortcut#latest");
    expect(await screen.findByText("reports:actor-a")).toBeTruthy();
    expect(screen.getByLabelText("Current location").textContent).toBe("/admin/trust/cases?source=shortcut#latest");
  });
  it("redirects unknown routes and lets dashboard navigation open a canonical feature", async () => {
    open("/admin/no-such-route");
    fireEvent.click(await screen.findByRole("button", { name: "overview:actor-a" }));
    expect(await screen.findByText("campaigns:actor-a")).toBeTruthy();
    await waitFor(() => expect(screen.getByLabelText("Current location").textContent).toBe("/admin/monetization/funding"));
  });
});
