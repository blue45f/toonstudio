// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AdminGateOverrideProvider } from "../../../platform/http/admin-gate-state";

import { AdminSecurity } from "./AdminSecurity";

import type { IpRuleItem } from "./AdminSecurity";

vi.mock("../../../platform/auth/admin-session", async (original) => ({
  ...(await original<typeof import("../../../platform/auth/admin-session")>()),
  useSession: () => ({ data: null, ready: true, error: null, status: "unauthenticated" }),
}));

function securityView(role: string, uid = "actor-a", verifiedId = uid) {
  return <AdminGateOverrideProvider value={{ uid, gate: { kind: "admin", me: { id: verifiedId, role, name: null, email: null } } }}>
    <AdminSecurity userId={uid} />
  </AdminGateOverrideProvider>;
}

const api = vi.hoisted(() => vi.fn<(path: string, uid: string, options?: RequestInit) => Promise<unknown>>());
const translate = vi.hoisted(() => (key: string) => key);
vi.mock("../../../platform/http/admin-console-client", async (original) => ({ ...await original<typeof import("../../../platform/http/admin-console-client")>(), adminFetch: api }));
vi.mock("../../../shared/lib/i18n", () => ({ useT: () => translate }));

const rule: IpRuleItem = {
  id: "rule-1", ipAddress: "192.168.0.1", reason: "spam", action: "BAN", createdAt: "2026-09-01T00:00:00.000Z",
};

beforeEach(() => {
  api.mockReset().mockResolvedValue({ items: [rule] });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("AdminSecurity inline feedback", () => {
  it("replaces the blocking IP unblock confirm with an inline row confirmation", async () => {
    const alertSpy = vi.spyOn(globalThis, "alert").mockImplementation(() => {});
    const confirmSpy = vi.spyOn(globalThis, "confirm").mockReturnValue(true);
    render(securityView("admin"));
    const row = (await screen.findByText("192.168.0.1")).closest("tr")!;
    fireEvent.click(within(row).getByRole("button", { name: "admin.security.confirmDeleteIp" }));
    expect(api.mock.calls).toHaveLength(1);
    const confirmBox = within(row).getByRole("alert");
    expect(confirmBox.textContent).toContain("admin.security.confirmDeleteIp");
    fireEvent.click(within(confirmBox).getByRole("button", { name: "admin.plans.cancel" }));
    expect(api.mock.calls).toHaveLength(1);
    fireEvent.click(within(row).getByRole("button", { name: "admin.security.confirmDeleteIp" }));
    fireEvent.click(within(row).getByRole("button", { name: "admin.security.confirmDeleteIpButton" }));
    await waitFor(() => expect(api).toHaveBeenCalledWith("/security/ip-rules/rule-1", "actor-a", { method: "DELETE" }));
    expect(confirmSpy).not.toHaveBeenCalled();
    expect(alertSpy).not.toHaveBeenCalled();
  });

  it("confirms session revocation inline and shows the success notice without alert()", async () => {
    const alertSpy = vi.spyOn(globalThis, "alert").mockImplementation(() => {});
    const confirmSpy = vi.spyOn(globalThis, "confirm").mockReturnValue(true);
    render(securityView("admin"));
    await screen.findByText("192.168.0.1");
    api.mockResolvedValueOnce({ message: "Revoked 42 sessions" });
    fireEvent.click(screen.getByRole("button", { name: "admin.security.revokeSessions" }));
    expect(api.mock.calls).toHaveLength(1);
    const confirmBox = await screen.findByRole("alert");
    expect(confirmBox.textContent).toContain("admin.security.confirmRevokeSessions");
    fireEvent.click(within(confirmBox).getByRole("button", { name: "admin.security.confirmRevokeButton" }));
    await waitFor(() =>
      expect(api).toHaveBeenCalledWith("/system/revoke-sessions", "actor-a", { method: "POST" }),
    );
    const notice = await screen.findByRole("status");
    expect(notice.textContent).toContain("Revoked 42 sessions");
    expect(confirmSpy).not.toHaveBeenCalled();
    expect(alertSpy).not.toHaveBeenCalled();
  });

  it("reports add-IP failures inside the modal instead of alert()", async () => {
    const alertSpy = vi.spyOn(globalThis, "alert").mockImplementation(() => {});
    render(securityView("admin"));
    await screen.findByText("192.168.0.1");
    fireEvent.click(screen.getByRole("button", { name: "admin.security.addIp" }));
    fireEvent.change(screen.getByLabelText("admin.security.thIp"), { target: { value: "not-an-ip" } });
    const request = Promise.withResolvers<unknown>();
    api.mockReturnValueOnce(request.promise);
    fireEvent.click(screen.getByRole("button", { name: "admin.security.submitAddIp" }));
    // While the request is pending, Escape must not discard the form.
    const busyDialog = screen.getByRole("dialog", { busy: true });
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.getByRole("dialog", { busy: true })).toBe(busyDialog);
    // Flush the rejected submission and the dialog's updated keyboard listener together.
    await act(async () => request.reject(new Error("Invalid IP address")));
    const banner = screen.getByRole("alert");
    expect(banner.textContent).toContain("Invalid IP address");
    // The modal stays open so the operator can fix and retry.
    const dialog = screen.getByRole("dialog", { busy: false });
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    expect(screen.getByLabelText("admin.security.thIp")).toBeTruthy();
    expect(alertSpy).not.toHaveBeenCalled();

    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it.each(["operator", "mismatched-id"])("읽기 전용(%s)은 규칙 조회만 가능하다", async (kind) => {
    render(kind === "operator" ? securityView("operator") : securityView("admin", "actor-a", "actor-b"));
    expect(await screen.findByText("192.168.0.1")).toBeTruthy();
    for (const name of ["admin.security.addIp", "admin.security.revokeSessions", "admin.security.confirmDeleteIp"]) {
      expect(screen.queryByRole("button", { name })).toBeNull();
    }
    expect(api.mock.calls).toEqual([["/security/ip-rules", "actor-a"]]);
  });

  it.each(["admin.security.addIp", "admin.security.revokeSessions", "admin.security.confirmDeleteIp"])(
    "열린 확인 UI %s는 권한 회수 후 닫히고 재인가해도 이전 확인을 복원하지 않는다",
    async (name) => {
      const view = render(securityView("admin"));
      await screen.findByText("192.168.0.1");
      fireEvent.click(screen.getByRole("button", { name }));
      view.rerender(securityView("operator"));
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(screen.queryByRole("alert")).toBeNull();
      view.rerender(securityView("admin"));
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(screen.queryByRole("alert")).toBeNull();
      expect(api.mock.calls).toEqual([["/security/ip-rules", "actor-a"]]);
    },
  );
});
