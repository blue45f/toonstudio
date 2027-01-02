import { beforeEach, describe, expect, it, vi } from "vitest";

import type { StudioWorkAssetService } from "../creator/studio-work-asset.service";
import { StudioTeamTrashService } from "./studio-team-trash.service";
import {
  InMemoryStudioTeamTrashStore,
  type StudioTrashWorkRecord,
} from "./studio-team-trash.store";
import { STUDIO_TRASH_RETENTION_DAYS } from "./studio-team-trash.types";

const OWNER = "user-owner-1";
const OTHER = "user-other-2";
const ADMIN = "user-admin-1";

function makeWork(
  overrides?: Partial<StudioTrashWorkRecord>,
): StudioTrashWorkRecord {
  const now = new Date();
  return {
    id: "work-1",
    userId: OWNER,
    title: "첫 번째 작품",
    status: "published",
    deletedAt: null,
    deletedBy: null,
    updatedAt: now,
    ...overrides,
  };
}

describe("StudioTeamTrashService", () => {
  let store: InMemoryStudioTeamTrashStore;
  let service: StudioTeamTrashService;
  let deleteGeneratedObjectsForWork: ReturnType<typeof vi.fn>;
  let permanentDelete: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    store = new InMemoryStudioTeamTrashStore();
    deleteGeneratedObjectsForWork = vi.fn(async () => 0);
    permanentDelete = vi.fn(async (_actor: string, workId: string) => {
      store.remove(workId);
      return { deleted: true };
    });
    const workAssetService = {
      deleteGeneratedObjectsForWork,
    } as unknown as StudioWorkAssetService;
    service = new StudioTeamTrashService(
      store,
      workAssetService,
      permanentDelete,
    );
  });

  it("휴지통으로 옮기면 휴지통 목록에 purgeAt·남은 일수와 함께 나타난다", async () => {
    store.seed(makeWork());
    const moved = await service.moveToTrash(OWNER, "work-1");
    expect(moved.workId).toBe("work-1");
    expect(moved.deletedAt).toBeTruthy();
    expect(moved.daysLeft).toBe(STUDIO_TRASH_RETENTION_DAYS);
    const purgeAt = Date.parse(moved.purgeAt) - Date.parse(moved.deletedAt);
    expect(purgeAt).toBe(STUDIO_TRASH_RETENTION_DAYS * 24 * 60 * 60 * 1000);
    const list = await service.listTrash(OWNER);
    expect(list.items).toHaveLength(1);
    expect(list.retentionDays).toBe(STUDIO_TRASH_RETENTION_DAYS);
    expect(list.items[0]?.workId).toBe("work-1");
  });

  it("이미 휴지통에 있으면 409이다", async () => {
    store.seed(makeWork());
    await service.moveToTrash(OWNER, "work-1");
    await expect(service.moveToTrash(OWNER, "work-1")).rejects.toThrowError(
      "이미 휴지통에 있는 작품이에요.",
    );
  });

  it("없는 작품은 404, 타인의 작품은 403이다", async () => {
    store.seed(makeWork());
    await expect(service.moveToTrash(OWNER, "work-missing")).rejects.toThrowError(
      "작품을 찾을 수 없습니다.",
    );
    await expect(service.moveToTrash(OTHER, "work-1")).rejects.toThrowError(
      "본인의 작품만 휴지통으로 관리할 수 있어요.",
    );
    await expect(service.restore(OTHER, "work-1")).rejects.toThrowError(
      "본인의 작품만 휴지통으로 관리할 수 있어요.",
    );
    await expect(
      service.permanentDelete(OTHER, "work-1"),
    ).rejects.toThrowError("본인의 작품만 휴지통으로 관리할 수 있어요.");
  });

  it("복원하면 deletedAt이 지워지고 휴지통 목록에서 사라진다", async () => {
    store.seed(makeWork());
    await service.moveToTrash(OWNER, "work-1");
    const restored = await service.restore(OWNER, "work-1");
    expect(restored).toMatchObject({ workId: "work-1", restored: true });
    const list = await service.listTrash(OWNER);
    expect(list.items).toHaveLength(0);
    const work = await store.findWorkById("work-1");
    expect(work?.deletedAt).toBeNull();
  });

  it("휴지통에 없는 작품은 복원할 수 없다", async () => {
    store.seed(makeWork());
    await expect(service.restore(OWNER, "work-1")).rejects.toThrowError(
      "휴지통에 없는 작품은 복원할 수 없어요.",
    );
  });

  it("완전 삭제는 휴지통에 있는 작품만 가능하고 생성물을 먼저 정리한다", async () => {
    store.seed(makeWork());
    await expect(
      service.permanentDelete(OWNER, "work-1"),
    ).rejects.toThrowError(
      "휴지통에 있는 작품만 완전히 삭제할 수 있어요.",
    );
    expect(deleteGeneratedObjectsForWork).not.toHaveBeenCalled();
    expect(permanentDelete).not.toHaveBeenCalled();
    await service.moveToTrash(OWNER, "work-1");
    const result = await service.permanentDelete(OWNER, "work-1");
    expect(result).toEqual({ workId: "work-1", deleted: true });
    expect(deleteGeneratedObjectsForWork).toHaveBeenCalledWith(
      OWNER,
      "work-1",
      false,
    );
    expect(permanentDelete).toHaveBeenCalledWith(OWNER, "work-1", false);
  });

  it("완전삭제 클레임 중에는 복원할 수 없다", async () => {
    store.seed(makeWork({ deletedAt: new Date(), deletedBy: OWNER }));
    const claim = await store.claimPurge("work-1");
    expect(claim).toBeTruthy();
    await expect(service.restore(OWNER, "work-1")).rejects.toThrow(
      "휴지통에 없는 작품은 복원할 수 없어요.",
    );
    await store.releasePurge("work-1", claim!);
    const restored = await service.restore(OWNER, "work-1");
    expect(restored.restored).toBe(true);
  });

  it("자동 파기는 30일이 지난 항목만 파기하고 29일 항목은 남긴다", async () => {
    const now = new Date("2026-12-01T12:00:00.000Z");
    const oldDeletedAt = new Date("2026-11-01T11:59:00.000Z");
    const recentDeletedAt = new Date("2026-11-02T12:00:01.000Z");
    store.seed(
      makeWork({ id: "work-old", deletedAt: oldDeletedAt, deletedBy: OWNER }),
    );
    store.seed(
      makeWork({
        id: "work-recent",
        deletedAt: recentDeletedAt,
        deletedBy: OWNER,
      }),
    );
    store.seed(makeWork({ id: "work-active" }));
    const result = await service.purgeExpired(ADMIN, now);
    expect(result.purgedWorkIds).toEqual(["work-old"]);
    expect(result.purgedCount).toBe(1);
    expect(result.failedWorkIds).toEqual([]);
    expect(deleteGeneratedObjectsForWork).toHaveBeenCalledWith(
      ADMIN,
      "work-old",
      true,
    );
    expect(deleteGeneratedObjectsForWork).not.toHaveBeenCalledWith(
      ADMIN,
      "work-recent",
      true,
    );
    expect(permanentDelete).toHaveBeenCalledWith(ADMIN, "work-old", true);
    const list = await service.listTrash(OWNER);
    expect(list.items.map((item) => item.workId)).toEqual(["work-recent"]);
  });

  it("자동 파기 중 한 항목이 실패해도 나머지는 파기하고 실패를 보고한다", async () => {
    const now = new Date("2026-12-01T12:00:00.000Z");
    const oldDeletedAt = new Date("2026-10-01T00:00:00.000Z");
    store.seed(
      makeWork({ id: "work-fail", deletedAt: oldDeletedAt, deletedBy: OWNER }),
    );
    store.seed(
      makeWork({ id: "work-ok", deletedAt: oldDeletedAt, deletedBy: OWNER }),
    );
    deleteGeneratedObjectsForWork.mockRejectedValueOnce(
      new Error("정리 실패"),
    );
    const result = await service.purgeExpired(ADMIN, now);
    expect(result.purgedWorkIds).toEqual(["work-ok"]);
    expect(result.failedWorkIds).toEqual(["work-fail"]);
  });

  it("남은 일수는 파기일까지 올림으로 계산한다", async () => {
    const deletedAt = new Date(Date.now() - 24 * 60 * 60 * 1000 + 1000);
    store.seed(makeWork({ deletedAt, deletedBy: OWNER }));
    const list = await service.listTrash(OWNER);
    // 파기일까지 29일 + 1초 남음 → 올림으로 30일.
    expect(list.items[0]?.daysLeft).toBe(30);
    expect(list.items[0]?.purgeAt).toBe(
      new Date(deletedAt.getTime() + 30 * 24 * 60 * 60 * 1000).toISOString(),
    );
  });
});
