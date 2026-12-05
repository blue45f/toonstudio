// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type {
  CommunityCafe,
  CommunityCafeMember,
  CommunityCafeModerationLog,
} from "@/shared/lib/types";

import { CafeManagePage } from "./CafeManagePage";
import { buildCafeModerationLogsCsv } from "./cafe-moderation-log-csv";

const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  state: { userId: "owner-1", sessionToken: "tok-owner" },
}));

vi.mock("@/platform/api", () => ({
  api: { get: mocks.get },
  getApiErrorMessage: async (_err: unknown, fallback: string) => fallback,
}));
vi.mock("@/shared/lib/store", () => ({
  useApp: (select: (state: typeof mocks.state) => unknown) => select(mocks.state),
}));
vi.mock("@/shared/seo/use-document-title", () => ({ useDocumentTitle: () => undefined }));
vi.mock("@/shared/motion-assets", () => ({ MotionIllustration: () => null }));

const cafeFixture: CommunityCafe = {
  id: "c1",
  slug: "studio-guild",
  name: "스튜디오 길드",
  description: "창작 길드",
  genre: "판타지",
  kind: "creator",
  tags: [],
  visibility: "public",
  joinPolicy: "open",
  postingPolicy: "members",
  rules: [],
  status: "active",
  createdBy: "owner-1",
  ownerName: "길드장",
  memberCount: 3,
  postCount: 10,
  createdAt: "2026-11-01T00:00:00Z",
  updatedAt: "2026-11-02T00:00:00Z",
  viewerIsMember: true,
  viewerRole: "owner",
  viewerMembershipState: "member",
  viewerJoinRequestId: null,
  viewerCanViewContent: true,
  viewerCanManage: false,
  viewerCanModerate: true,
  viewerCanPost: true,
};

const memberFixtures: CommunityCafeMember[] = [
  { userId: "owner-1", name: "길드장", avatar: null, role: "owner", joinedAt: "2026-11-01T00:00:00Z" },
  { userId: "mod-1", name: "부운영자", avatar: null, role: "moderator", joinedAt: "2026-11-02T00:00:00Z" },
  { userId: "mem-1", name: "신입작가", avatar: null, role: "member", joinedAt: "2026-11-03T00:00:00Z" },
];

const logFixtures: CommunityCafeModerationLog[] = [
  { id: "log-1", actorId: "owner-1", actorName: "길드장", action: "ROLE_UPDATE", targetUserId: "mod-1", targetPostId: null, metadata: {}, createdAt: "2026-11-05T00:00:00Z" },
  { id: "log-2", actorId: "mod-1", actorName: "부운영자", action: "POST_REMOVE", targetUserId: "mem-9", targetPostId: null, metadata: {}, createdAt: "2026-11-06T00:00:00Z" },
];

beforeEach(() => {
  mocks.get.mockReset();
  mocks.get.mockImplementation(async (path: string) => {
    if (path === "/community/cafes/studio-guild") return cafeFixture;
    if (path.endsWith("/members")) return memberFixtures;
    if (path.endsWith("/bans")) return [];
    if (path.endsWith("/moderation-logs")) return logFixtures;
    return [];
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("CafeManagePage member filtering & moderation audit CSV", () => {
  it("filters members by role and name, filters moderation logs, and builds UTF-8 BOM CSV", async () => {
    render(
      <MemoryRouter initialEntries={["/community/cafes/studio-guild/manage"]}>
        <Routes>
          <Route path="/community/cafes/:slug/manage" element={<CafeManagePage />} />
        </Routes>
      </MemoryRouter>,
    );

    await screen.findByTestId("cafe-manage-member-owner-1");
    expect(screen.getAllByTestId(/cafe-manage-member-(?:owner|mod|mem)/)).toHaveLength(3);

    fireEvent.click(screen.getByTestId("cafe-manage-role-staff"));
    expect(screen.queryByTestId("cafe-manage-member-mem-1")).toBeNull();
    expect(screen.getByTestId("cafe-manage-member-mod-1")).toBeTruthy();

    fireEvent.click(screen.getByTestId("cafe-manage-role-all"));
    fireEvent.change(screen.getByTestId("cafe-manage-member-search"), {
      target: { value: "신입" },
    });
    expect(screen.getByTestId("cafe-manage-member-mem-1")).toBeTruthy();
    expect(screen.queryByTestId("cafe-manage-member-owner-1")).toBeNull();

    fireEvent.change(screen.getByTestId("cafe-manage-log-search"), {
      target: { value: "POST_REMOVE" },
    });
    expect(screen.getByTestId("cafe-manage-log-log-2")).toBeTruthy();
    expect(screen.queryByTestId("cafe-manage-log-log-1")).toBeNull();

    const csv = buildCafeModerationLogsCsv(logFixtures, false);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("기록 ID,조치,실행자");
    expect(csv).toContain("ROLE_UPDATE");
  });
});
