import { BadRequestException, ConflictException, ForbiddenException, UnauthorizedException } from "@nestjs/common";
import { emptyStudioComicWorldDocument } from "@toonstudio/contracts/studio-comic-world";
import { describe, expect, it, vi } from "vitest";

import { MeComicWorldController } from "./me-comic-world.controller";
import { ComicWorldDocumentValidationError } from "./me-comic-world-normalize";

function fixture() {
  const latest = { ownerId: "owner-a", revision: 2, document: emptyStudioComicWorldDocument(), updatedAt: "2026-12-09T00:00:00.000Z" };
  const repository = { get: vi.fn(async (_ownerId: string) => latest), save: vi.fn(async () => latest) };
  return { latest, repository, controller: new MeComicWorldController(repository) };
}
const request = { expectedOwnerId: "owner-a", baseRevision: 1, document: emptyStudioComicWorldDocument() };

describe("계정 세계관 API", () => {
  it("미인증 조회·저장은 문서 검사나 저장소 호출 전에 거절한다", async () => {
    const { controller, repository } = fixture();
    expect(() => controller.get()).toThrow(UnauthorizedException);
    await expect(controller.save(undefined, {})).rejects.toBeInstanceOf(UnauthorizedException);
    expect(repository.get).not.toHaveBeenCalled(); expect(repository.save).not.toHaveBeenCalled();
  });
  it("현재 계정이 요청을 시작한 계정과 같을 때만 정본을 저장한다", async () => {
    const { controller, repository, latest } = fixture();
    expect(await controller.save("owner-a", request)).toEqual(latest);
    expect(repository.save).toHaveBeenCalledWith("owner-a", 1, request.document);
    await expect(controller.save("owner-b", request)).rejects.toBeInstanceOf(ForbiddenException);
    expect(repository.save).toHaveBeenCalledTimes(1);
  });
  it.each([{}, { ...request, baseRevision: -1 }, { ...request, userId: "other" }])("잘못된 요청을 저장소에 전달하지 않는다", async (body) => {
    const { controller, repository } = fixture();
    await expect(controller.save("owner-a", body)).rejects.toBeInstanceOf(BadRequestException);
    expect(repository.save).not.toHaveBeenCalled();
  });
  it("CAS 충돌은 자신의 최신 정본을 담은 409로 응답한다", async () => {
    const { latest } = fixture();
    const repository = { get: vi.fn(async () => latest), save: vi.fn(async () => null) };
    const controller = new MeComicWorldController(repository);
    await expect(controller.save("owner-a", request)).rejects.toMatchObject({ status: 409, response: { code: "world_revision_conflict", latest } });
    expect(repository.get).toHaveBeenCalledWith("owner-a");
    await expect(controller.save("owner-a", request)).rejects.toBeInstanceOf(ConflictException);
  });
  it("서버 정규화 상한은 400으로 알리며 DB 장애를 성공이나 빈 문서로 바꾸지 않는다", async () => {
    const { controller, repository } = fixture();
    repository.save.mockRejectedValueOnce(new ComicWorldDocumentValidationError("자료실 크기 상한"));
    await expect(controller.save("owner-a", request)).rejects.toBeInstanceOf(BadRequestException);
    repository.save.mockRejectedValueOnce(new Error("storage unavailable"));
    await expect(controller.save("owner-a", request)).rejects.toThrow("storage unavailable");
    expect(repository.get).not.toHaveBeenCalled();
  });
});
