// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AdminIncidentStatus } from "./AdminIncidentStatus";

const api = vi.hoisted(() => vi.fn<(path: string, uid: string, options?: RequestInit) => Promise<unknown>>());
vi.mock("../../../platform/http/admin-console-client", async (original) => ({ ...await original<typeof import("../../../platform/http/admin-console-client")>(), adminFetch: api }));
vi.mock("../../../shared/lib/i18n", () => ({ useT: () => (key: string) => key }));

const snapshot = {
  enabled: true,
  senderKind: "log",
  alertEmailConfigured: false,
  status: "degraded",
  summary: "일부 기능이 멈췄어요: communityWrite.",
  checkedAt: "2026-12-01T00:00:00.000Z",
  capabilities: {
    publicCatalog: "available",
    communityWrite: "unavailable",
    serverAi: "degraded",
  },
  uptime24h: { uptimePercent: 90, totalChecks: 10, failedChecks: 1, windowMinutes: 1440 },
  uptime7d: { uptimePercent: 99, totalChecks: 100, failedChecks: 1, windowMinutes: 10080 },
  openIncidents: [
    {
      id: "inc-1",
      kind: "readiness",
      severity: "major",
      status: "open",
      title: "일부 기능이 멈췄어요: communityWrite.",
      detail: "detail",
      failedCapabilities: ["communityWrite"],
      startedAt: "2026-12-01T00:00:00.000Z",
      resolvedAt: null,
      acknowledgedAt: null,
      acknowledgedBy: null,
      lastAlertAt: "2026-12-01T00:00:00.000Z",
      alertCount: 1,
    },
  ],
  recentIncidents: [
    {
      id: "inc-1",
      kind: "readiness",
      severity: "major",
      status: "open",
      title: "일부 기능이 멈췄어요: communityWrite.",
      detail: "detail",
      failedCapabilities: ["communityWrite"],
      startedAt: "2026-12-01T00:00:00.000Z",
      resolvedAt: null,
      acknowledgedAt: null,
      acknowledgedBy: null,
      lastAlertAt: "2026-12-01T00:00:00.000Z",
      alertCount: 1,
    },
  ],
};

beforeEach(() => {
  api.mockReset().mockResolvedValue(snapshot);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("AdminIncidentStatus", () => {
  it("상태 배너·가동률·기능별 상태·미해결 장애를 보여준다", async () => {
    render(<AdminIncidentStatus uid="admin-1" />);
    expect(await screen.findByText("지금 상태: 저하")).toBeTruthy();
    expect(screen.getByText(/가동률 90%/)).toBeTruthy();
    expect(screen.getByText(/가동률 99%/)).toBeTruthy();
    expect(screen.getByText("커뮤니티 쓰기")).toBeTruthy();
    expect(screen.getByText("서버 AI")).toBeTruthy();
    expect(screen.getByText("미해결 장애 (1건)")).toBeTruthy();
    // 배너 요약·미해결 장애 제목·최근 이력 제목이 같은 문구라 세 곳에 나온다.
    expect(
      screen.getAllByText("일부 기능이 멈췄어요: communityWrite."),
    ).toHaveLength(3);
    expect(screen.getByRole("button", { name: "확인했어요" })).toBeTruthy();
    expect(api).toHaveBeenCalledWith("/incident-status", "admin-1");
  });

  it("확인 버튼이 장애를 확인하고 목록을 새로고침한다", async () => {
    render(<AdminIncidentStatus uid="admin-1" />);
    const button = await screen.findByRole("button", { name: "확인했어요" });
    api.mockResolvedValueOnce({ incident: { ...snapshot.openIncidents[0], status: "acknowledged" } });
    fireEvent.click(button);
    await waitFor(() =>
      expect(api).toHaveBeenCalledWith("/incidents/inc-1/acknowledge", "admin-1", { method: "POST" }),
    );
    await waitFor(() => expect(api).toHaveBeenCalledWith("/incident-status", "admin-1"));
  });

  it("지금 점검 버튼이 수동 점검을 호출한다", async () => {
    render(<AdminIncidentStatus uid="admin-1" />);
    const button = await screen.findByRole("button", { name: "지금 점검" });
    api.mockResolvedValueOnce({ summary: "모든 기능이 정상이에요." });
    fireEvent.click(button);
    await waitFor(() =>
      expect(api).toHaveBeenCalledWith("/incident-monitor/check", "admin-1", { method: "POST" }),
    );
  });

  it("테스트 알림 버튼이 테스트 알림을 호출한다", async () => {
    render(<AdminIncidentStatus uid="admin-1" />);
    const button = await screen.findByRole("button", { name: "테스트 알림 보내기" });
    api.mockResolvedValueOnce({ delivered: false });
    fireEvent.click(button);
    await waitFor(() =>
      expect(api).toHaveBeenCalledWith("/incident-monitor/test-alert", "admin-1", { method: "POST" }),
    );
    expect(await screen.findByText(/테스트 알림을 보내지 못했어요/)).toBeTruthy();
  });

  it("미해결 장애가 없으면 빈 상태를 보여준다", async () => {
    api.mockResolvedValueOnce({ ...snapshot, status: "ok", summary: "모든 기능이 정상이에요.", openIncidents: [], recentIncidents: [] });
    render(<AdminIncidentStatus uid="admin-1" />);
    expect(await screen.findByText("지금 상태: 정상")).toBeTruthy();
    expect(screen.getByText("미해결 장애가 없어요.")).toBeTruthy();
  });

  it("불러오기에 실패하면 오류를 보여준다", async () => {
    api.mockRejectedValueOnce(new Error("서버에 연결할 수 없어요."));
    render(<AdminIncidentStatus uid="admin-1" />);
    expect(await screen.findByText("서버에 연결할 수 없어요.")).toBeTruthy();
  });
});
