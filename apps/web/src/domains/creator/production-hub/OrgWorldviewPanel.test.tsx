// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OrgWorldviewPanel } from "./OrgWorldviewPanel";
import type { OrgWorldviewDetail } from "@toonstudio/contracts/org-worldview";

const mocks = vi.hoisted(() => ({
  listWorldviews: vi.fn(),
  createWorldview: vi.fn(),
  getWorldview: vi.fn(),
  commandWorldview: vi.fn(),
  listShared: vi.fn(),
  commandShared: vi.fn(),
  listProjects: vi.fn(),
  listWorkspaces: vi.fn(),
}));
vi.mock("./org-worldview-api", () => ({
  listOrgWorldviews: mocks.listWorldviews,
  createOrgWorldview: mocks.createWorldview,
  getOrgWorldview: mocks.getWorldview,
  commandOrgWorldview: mocks.commandWorldview,
  listSharedLibrary: mocks.listShared,
  commandSharedLibrary: mocks.commandShared,
}));
vi.mock("./production-dashboard-api", () => ({ listProductionProjects: mocks.listProjects }));
vi.mock("./team-workspace-api", () => ({ listTeamWorkspaces: mocks.listWorkspaces }));
vi.mock("@/platform/api", () => ({ getApiErrorMessage: async (_error: unknown, fallback: string) => fallback }));

function worldview(overrides: Record<string, unknown> = {}) {
  return {
    id: "wv-1", organizationId: "org-1", title: "공유 세계관", summary: "본편 세계관",
    revision: 2, createdBy: "owner", createdAt: "2026-12-01T00:00:00.000Z", updatedAt: "2026-12-01T00:00:00.000Z",
    myPermission: "approve", ...overrides,
  };
}
function detail(overrides: Record<string, unknown> = {}): OrgWorldviewDetail {
  return {
    worldview: worldview(),
    myPermission: "approve",
    characters: [
      { id: "ch-1", worldviewId: "wv-1", name: "주인공", roleTitle: "검사", faction: "중앙청", description: "정의로운 검사",
        revision: 0, createdBy: "owner", createdAt: "2026-12-01T00:00:00.000Z", updatedAt: "2026-12-01T00:00:00.000Z" },
    ],
    links: [
      { worldviewId: "wv-1", workId: "work-1", workTitle: "본편 1화", permission: "edit", linkedBy: "owner", linkedAt: "2026-11-30T00:00:00.000Z" },
    ],
    changes: [
      { id: "cg-1", worldviewId: "wv-1", actorUserId: "owner", actorName: "대표", action: "character-added",
        summary: "캐릭터 “주인공”을(를) 추가했어요.", approvedBy: null, approvedAt: null, createdAt: "2026-12-01T00:00:00.000Z" },
      { id: "cg-2", worldviewId: "wv-1", actorUserId: "owner", actorName: "대표", action: "worldview-created",
        summary: "세계관 “공유 세계관”을(를) 만들었어요.", approvedBy: "owner", approvedAt: "2026-12-01T00:00:00.000Z", createdAt: "2026-11-30T00:00:00.000Z" },
    ],
    ...overrides,
  } as OrgWorldviewDetail;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.listWorldviews.mockResolvedValue({ worldviews: [worldview()] });
  mocks.getWorldview.mockResolvedValue(detail());
  mocks.listShared.mockResolvedValue({ items: [], context: { userId: "owner", workId: null, workspaceId: null, teamRole: null, organizationRoles: {}, organizationLinkedWorkspaces: {} } });
  mocks.commandWorldview.mockResolvedValue({ organizationId: "org-1", worldviewId: "wv-1", revision: 3 });
  mocks.createWorldview.mockResolvedValue({ organizationId: "org-1", worldviewId: "wv-2", revision: 0 });
  mocks.listProjects.mockResolvedValue({ projects: [] });
  mocks.listWorkspaces.mockResolvedValue({ workspaces: [] });
});
afterEach(() => { cleanup(); });

describe("OrgWorldviewPanel", () => {
  it("목록에 세계관 카드와 내 권한 배지를 보여준다", async () => {
    render(<OrgWorldviewPanel organizationId="org-1" myRole="owner" />);
    expect(await screen.findByText("공유 세계관")).toBeTruthy();
    expect(screen.getByText("승인")).toBeTruthy();
    expect(screen.getByText("세계관 만들기")).toBeTruthy();
  });

  it("세계관이 없으면 빈 상태를 보여준다", async () => {
    mocks.listWorldviews.mockResolvedValue({ worldviews: [] });
    render(<OrgWorldviewPanel organizationId="org-1" myRole="owner" />);
    expect(await screen.findByText(/아직 조직 세계관이 없어요/)).toBeTruthy();
  });

  it("불러오기에 실패하면 오류와 다시 시도를 보여준다", async () => {
    mocks.listWorldviews.mockRejectedValue(new Error("boom"));
    render(<OrgWorldviewPanel organizationId="org-1" myRole="owner" />);
    expect(await screen.findByText("세계관 목록을 불러오지 못했어요.")).toBeTruthy();
    mocks.listWorldviews.mockResolvedValue({ worldviews: [worldview()] });
    fireEvent.click(screen.getByText("다시 시도"));
    expect(await screen.findByText("공유 세계관")).toBeTruthy();
  });

  it("연결 선택지 목록을 못 불러오면 빈 선택지로 오인하지 않게 알린다", async () => {
    mocks.listProjects.mockRejectedValue(new Error("boom"));
    render(<OrgWorldviewPanel organizationId="org-1" myRole="owner" />);
    expect(await screen.findByText(/연결할 작품·팀 목록을 일부 불러오지 못했어요/)).toBeTruthy();
    expect(screen.getByText("공유 세계관")).toBeTruthy();
  });

  it("읽기 권한(member)은 만들기·편집 폼을 보지 못한다", async () => {
    render(<OrgWorldviewPanel organizationId="org-1" myRole="member" />);
    expect(await screen.findByText("공유 세계관")).toBeTruthy();
    expect(screen.queryByText("세계관 만들기")).toBeNull();
  });

  it("상세에서 캐릭터·연결 작품·변경 내역을 보여주고 미승인 변경을 승인할 수 있다", async () => {
    render(<OrgWorldviewPanel organizationId="org-1" myRole="owner" />);
    fireEvent.click(await screen.findByText("세계관 열기"));
    expect(await screen.findByText("주인공")).toBeTruthy();
    expect(screen.getByText("본편 1화")).toBeTruthy();
    expect(screen.getByText(/연결 뒤 바뀐 설정 1건/)).toBeTruthy();
    expect(screen.getByText("캐릭터 “주인공”을(를) 추가했어요.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "승인" }));
    await waitFor(() => expect(mocks.commandWorldview).toHaveBeenCalledWith(
      "org-1", "wv-1", 2, expect.objectContaining({ type: "approve-change", changeId: "cg-1" }),
    ));
  });

  it("세계관 만들기는 폼 값을 서버에 보낸다", async () => {
    render(<OrgWorldviewPanel organizationId="org-1" myRole="manager" />);
    expect(await screen.findByText("공유 세계관")).toBeTruthy();
    fireEvent.change(screen.getByPlaceholderText(/예: 본편 세계관/), { target: { value: "외전 세계관" } });
    fireEvent.click(screen.getByText("세계관 만들기"));
    await waitFor(() => expect(mocks.createWorldview).toHaveBeenCalledWith(
      "org-1", expect.objectContaining({ title: "외전 세계관" }),
    ));
  });
});
