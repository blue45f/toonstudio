// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useNavigate } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CommunityCafe } from "@/shared/lib/types";
import { CafeManagePage } from "./CafeManagePage";

const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  state: { userId: "fixture-moderator", sessionToken: "fixture-first-session" },
}));
vi.mock("@/platform/api", () => ({
  api: { get: mocks.get },
  getApiErrorMessage: async (error: unknown, fallback: string) => error instanceof Error ? error.message : fallback,
}));
vi.mock("@/shared/lib/store", () => ({
  useApp: (select: (state: typeof mocks.state) => unknown) => select(mocks.state),
}));
vi.mock("@/shared/seo/use-document-title", () => ({ useDocumentTitle: () => undefined }));
vi.mock("@/shared/motion-assets", () => ({ MotionIllustration: () => null }));

const allowedCafe: CommunityCafe = {
  id: "allowed", slug: "allowed", name: "권한이 있는 검증 카페", description: "", genre: "", kind: "genre",
  tags: [], visibility: "public", joinPolicy: "open", postingPolicy: "members", rules: [], status: "active",
  createdBy: "fixture-owner", ownerName: "검증 소유자", memberCount: 1, postCount: 0,
  createdAt: "2026-11-26T00:00:00Z", updatedAt: "2026-11-26T00:00:00Z", viewerIsMember: true,
  viewerRole: "moderator", viewerMembershipState: "member", viewerJoinRequestId: null,
  viewerCanViewContent: true, viewerCanManage: false, viewerCanModerate: true, viewerCanPost: true,
};

function Navigation() {
  const navigate = useNavigate();
  return <button type="button" onClick={() => navigate("/community/cafes/denied/manage")}>다른 카페 운영</button>;
}
function Fixture() {
  return <MemoryRouter initialEntries={["/community/cafes/allowed/manage"]}>
    <Navigation />
    <Routes><Route path="/community/cafes/:slug/manage" element={<CafeManagePage />} /></Routes>
  </MemoryRouter>;
}

beforeEach(() => {
  mocks.state.userId = "fixture-moderator";
  mocks.state.sessionToken = "fixture-first-session";
  mocks.get.mockReset();
  mocks.get.mockImplementation(async (path: string) => {
    if (path === "/community/cafes/allowed" && mocks.state.userId === "fixture-moderator") return allowedCafe;
    if (path.startsWith("/community/cafes/allowed/") && mocks.state.userId === "fixture-moderator") return [];
    throw new Error("검증 대상 운영 권한 없음");
  });
});
afterEach(cleanup);

describe("카페 운영 화면의 사용자 및 카페 전환", () => {
  it("다른 카페가 운영을 거부하면 이전 카페 화면을 제거하고 하위 데이터를 읽지 않는다", async () => {
    render(<Fixture />);
    await screen.findByRole("heading", { name: /권한이 있는 검증 카페.*관리/ });
    fireEvent.click(screen.getByRole("button", { name: "다른 카페 운영" }));
    await waitFor(() => expect(mocks.get).toHaveBeenCalledWith("/community/cafes/denied", expect.anything()));
    await screen.findByText("운영 정보를 불러오지 못했어요.");
    expect(screen.queryByRole("heading", { name: /권한이 있는 검증 카페.*관리/ })).toBeNull();
    expect(mocks.get.mock.calls.some(([path]) => path.startsWith("/community/cafes/denied/"))).toBe(false);
  });

  it("같은 주소에서 계정이 바뀌면 이전 운영 화면을 제거한다", async () => {
    const view = render(<Fixture />);
    await screen.findByRole("heading", { name: /권한이 있는 검증 카페.*관리/ });
    mocks.state.userId = "fixture-other-actor";
    mocks.state.sessionToken = "fixture-other-session";
    view.rerender(<Fixture />);
    expect(screen.queryByRole("heading", { name: /권한이 있는 검증 카페.*관리/ })).toBeNull();
    await screen.findByText("운영 정보를 불러오지 못했어요.");
    expect(mocks.get).toHaveBeenLastCalledWith("/community/cafes/allowed", { headers: { "x-user-id": "fixture-other-session" } });
  });
});
