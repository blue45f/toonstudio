import { describe, expect, it } from "vitest";
import {
  ORG_WORLDVIEW_CHANGE_ACTION_LABELS, canApproveWorldview, canEditWorldview,
  changeDayLabel, changesSinceLink, groupChangesByDay, worldviewPermissionForOrgRole,
} from "./org-worldview-model";
import type { OrgWorldviewChange } from "@toonstudio/contracts/org-worldview";

function change(overrides: Partial<OrgWorldviewChange> & { id: string }): OrgWorldviewChange {
  return {
    worldviewId: "wv-1", actorUserId: "user-1", actorName: "구성원", action: "worldview-updated",
    summary: "바뀜", approvedBy: null, approvedAt: null, createdAt: "2026-12-01T00:00:00.000Z",
    ...overrides,
  };
}

describe("worldviewPermissionForOrgRole", () => {
  it("조직 역할이 세계관 권한 상한을 정한다", () => {
    expect(worldviewPermissionForOrgRole("owner")).toBe("approve");
    expect(worldviewPermissionForOrgRole("manager")).toBe("edit");
    expect(worldviewPermissionForOrgRole("member")).toBe("read");
    expect(worldviewPermissionForOrgRole("guest")).toBeNull();
  });
  it("편집은 edit부터, 승인은 approve만", () => {
    expect(canEditWorldview("read")).toBe(false);
    expect(canEditWorldview("edit")).toBe(true);
    expect(canApproveWorldview("edit")).toBe(false);
    expect(canApproveWorldview("approve")).toBe(true);
    expect(canApproveWorldview(null)).toBe(false);
  });
});

describe("changesSinceLink", () => {
  it("연결된 뒤 바뀐 변경만 남긴다", () => {
    const changes = [
      change({ id: "c1", createdAt: "2026-11-30T00:00:00.000Z" }),
      change({ id: "c2", createdAt: "2026-12-01T00:00:00.000Z" }),
      change({ id: "c3", createdAt: "2026-12-02T00:00:00.000Z" }),
    ];
    expect(changesSinceLink(changes, "2026-12-01T00:00:00.000Z").map((entry) => entry.id)).toEqual(["c3"]);
  });
});

describe("changeDayLabel / groupChangesByDay", () => {
  it("Asia/Seoul 날짜로 묶고 최신 날짜가 먼저 온다", () => {
    // 2026-12-01T00:30Z는 서울 09:30이라 12-01, 2026-11-30T16:00Z는 서울 12-01 01:00이다.
    expect(changeDayLabel("2026-12-01T00:30:00.000Z")).toBe("2026-12-01");
    expect(changeDayLabel("2026-11-30T16:00:00.000Z")).toBe("2026-12-01");
    const groups = groupChangesByDay([
      change({ id: "c1", createdAt: "2026-11-30T10:00:00.000Z" }),
      change({ id: "c2", createdAt: "2026-12-01T00:30:00.000Z" }),
      change({ id: "c3", createdAt: "2026-12-01T02:00:00.000Z" }),
    ]);
    expect(groups.map((group) => group.day)).toEqual(["2026-12-01", "2026-11-30"]);
    expect(groups[0]?.changes.map((entry) => entry.id)).toEqual(["c2", "c3"]);
  });

  it("모든 변경 액션에 라벨이 있다", () => {
    const actions = ["worldview-created", "worldview-updated", "character-added", "character-updated",
      "character-removed", "work-linked", "work-unlinked", "work-permission-changed",
      "change-approved", "member-access-revoked"] as const;
    for (const action of actions) {
      expect(ORG_WORLDVIEW_CHANGE_ACTION_LABELS[action].ko.length).toBeGreaterThan(0);
    }
  });
});
