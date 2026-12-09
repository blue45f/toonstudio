import { BadRequestException, ConflictException, ForbiddenException, UnauthorizedException } from "@nestjs/common";
import { emptyCharacterCanonDocument } from "@toonstudio/contracts/studio-character-canon";
import { describe, expect, it, vi } from "vitest";

import { MeCharacterCanonController } from "./me-character-canon.controller";

function fixture() {
  const latest = { ownerId: "owner-a", revision: 2, document: emptyCharacterCanonDocument(), updatedAt: "2026-12-09T00:00:00.000Z" };
  const repository = { get: vi.fn(async (_ownerId: string) => latest), save: vi.fn(async () => latest) };
  return { repository, latest, controller: new MeCharacterCanonController(repository) };
}

describe("계정 캐논 API", () => {
  it("로그인하지 않은 조회·저장은 저장소를 호출하지 않는다", async () => {
    const { controller, repository } = fixture();
    expect(() => controller.get()).toThrow(UnauthorizedException);
    await expect(controller.save(undefined, {})).rejects.toBeInstanceOf(UnauthorizedException);
    expect(repository.get).not.toHaveBeenCalled(); expect(repository.save).not.toHaveBeenCalled();
  });

  it("검증된 현재 계정과 요청을 시작한 계정이 같을 때만 저장한다", async () => {
    const { controller, repository } = fixture();
    const document = emptyCharacterCanonDocument();
    await controller.save("owner-a", { expectedOwnerId: "owner-a", baseRevision: 1, document });
    expect(repository.save).toHaveBeenCalledWith("owner-a", 1, document);
    await expect(controller.save("owner-b", { expectedOwnerId: "owner-a", baseRevision: 1, document })).rejects.toBeInstanceOf(ForbiddenException);
    expect(repository.save).toHaveBeenCalledTimes(1);
  });

  it.each([
    {}, { expectedOwnerId: "owner-a", baseRevision: -1, document: emptyCharacterCanonDocument() },
    { expectedOwnerId: "owner-a", baseRevision: 0, document: emptyCharacterCanonDocument(), userId: "owner-b" },
  ])("검증되지 않은 문서를 저장하지 않는다", async (body) => {
    const { controller, repository } = fixture();
    await expect(controller.save("owner-a", body)).rejects.toBeInstanceOf(BadRequestException);
    expect(repository.save).not.toHaveBeenCalled();
  });

  it("저장 충돌은 본인의 최신 자료실과 409로 전달한다", async () => {
    const latest = { ownerId: "owner-a", revision: 2, document: emptyCharacterCanonDocument(), updatedAt: null };
    const repository = { get: vi.fn(async () => latest), save: vi.fn(async () => null) };
    const controller = new MeCharacterCanonController(repository);
    try {
      await controller.save("owner-a", { expectedOwnerId: "owner-a", baseRevision: 1, document: emptyCharacterCanonDocument() });
      throw new Error("충돌이 발생해야 합니다.");
    } catch (error) {
      expect(error).toBeInstanceOf(ConflictException);
      if (error instanceof ConflictException) expect(error.getResponse()).toMatchObject({ latest });
    }
    expect(repository.get).toHaveBeenCalledWith("owner-a");
  });

  it("저장소 장애를 성공 응답으로 바꾸지 않는다", async () => {
    const { controller, repository } = fixture(); repository.save.mockRejectedValueOnce(new Error("database unavailable"));
    await expect(controller.save("owner-a", { expectedOwnerId: "owner-a", baseRevision: 0, document: emptyCharacterCanonDocument() })).rejects.toThrow("database unavailable");
  });
});
