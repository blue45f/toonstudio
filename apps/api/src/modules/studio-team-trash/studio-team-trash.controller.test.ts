import { describe, expect, it, vi } from "vitest";

import { StudioTeamTrashController } from "./studio-team-trash.controller";
import type { StudioTeamTrashService } from "./studio-team-trash.service";

function makeController(serviceOverrides?: Record<string, unknown>) {
  const service = {
    listTrash: vi.fn(async () => ({ items: [], retentionDays: 30 })),
    moveToTrash: vi.fn(async () => ({ workId: "work-1" })),
    restore: vi.fn(async () => ({ workId: "work-1", restored: true })),
    permanentDelete: vi.fn(async () => ({ workId: "work-1", deleted: true })),
    purgeExpired: vi.fn(async () => ({ purgedWorkIds: [], purgedCount: 0 })),
    ...serviceOverrides,
  } as unknown as StudioTeamTrashService;
  return { controller: new StudioTeamTrashController(service), service };
}

describe("StudioTeamTrashController", () => {
  it("로그인 없이 휴지통을 조회하면 403이다", async () => {
    const { controller, service } = makeController();
    await expect(controller.listTrash(undefined)).rejects.toThrowError(
      "로그인이 필요해요.",
    );
    expect(service.listTrash).not.toHaveBeenCalled();
  });

  it("휴지통 이동·복원·완전 삭제는 작품 ID와 사용자 ID를 전달한다", async () => {
    const { controller, service } = makeController();
    await controller.moveToTrash({ id: "work-1" }, "user-1");
    expect(service.moveToTrash).toHaveBeenCalledWith("user-1", "work-1");
    await controller.restore({ id: "work-1" }, "user-1");
    expect(service.restore).toHaveBeenCalledWith("user-1", "work-1");
    await controller.permanentDelete({ id: "work-1" }, "user-1");
    expect(service.permanentDelete).toHaveBeenCalledWith("user-1", "work-1");
  });

  it("만료 파기는 관리자 가드 뒤에서 서비스에 위임한다", async () => {
    const { controller, service } = makeController();
    await controller.purgeExpired("admin-1");
    expect(service.purgeExpired).toHaveBeenCalledWith(
      "admin-1",
      expect.any(Date),
    );
  });
});
