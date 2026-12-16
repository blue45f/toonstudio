import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  UnauthorizedException,
} from "@nestjs/common";
import {
  emptyStoryStagePipelineDocument,
  emptyStoryStructureMapDocument,
} from "@toonstudio/contracts/studio-planning-persistence";
import { describe, expect, it, vi } from "vitest";

import { StudioProjectPersistenceController } from "./studio-project-persistence.controller";
import type { StudioProjectPersistenceRepository } from "./studio-project-persistence.repository";
import { StudioProjectPersistenceService } from "./studio-project-persistence.service";

function fixture() {
  const latest = {
    ownerId: "owner-a",
    projectId: "project-1",
    revision: 2,
    document: emptyStoryStructureMapDocument(),
    updatedAt: "2026-12-16T00:00:00.000Z",
  };
  const repository = {
    get: vi.fn(async () => latest),
    save: vi.fn(async () => latest),
  } as unknown as StudioProjectPersistenceRepository & {
    get: ReturnType<typeof vi.fn>;
    save: ReturnType<typeof vi.fn>;
  };
  const service = new StudioProjectPersistenceService(repository);
  return {
    repository,
    latest,
    service,
    controller: new StudioProjectPersistenceController(service),
  };
}

const saveBody = {
  expectedOwnerId: "owner-a",
  baseRevision: 1,
  document: emptyStoryStructureMapDocument(),
};

describe("프로젝트 문서 저장 API", () => {
  it("로그인하지 않은 조회·저장은 저장소를 호출하지 않는다", async () => {
    const { controller, repository } = fixture();
    await expect(
      controller.getStoryStructureMap("project-1", undefined),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(
      controller.saveStoryStructureMap("project-1", saveBody, undefined),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(repository.get).not.toHaveBeenCalled();
    expect(repository.save).not.toHaveBeenCalled();
  });

  it("검증된 계정과 요청을 시작한 계정이 같을 때만 저장한다", async () => {
    const { controller, repository } = fixture();
    await controller.saveStoryStructureMap("project-1", saveBody, "owner-a");
    expect(repository.save).toHaveBeenCalledWith(
      "story-structure-map",
      "owner-a",
      "project-1",
      1,
      saveBody.document,
    );
    await expect(
      controller.saveStoryStructureMap("project-1", saveBody, "owner-b"),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(repository.save).toHaveBeenCalledTimes(1);
  });

  it("계약에 맞지 않는 문서는 저장소에 닿기 전에 거절한다", async () => {
    const { controller, repository } = fixture();
    const broken = {
      expectedOwnerId: "owner-a",
      baseRevision: 0,
      document: {
        version: 1,
        nodes: [
          {
            id: "a",
            parentId: "missing",
            kind: "work",
            title: "작품",
            memo: "",
            status: "idea",
            color: "violet",
            x: null,
            y: null,
            collapsed: false,
          },
        ],
        relations: [],
      },
    };
    expect(() =>
      controller.saveStoryStructureMap("project-1", broken, "owner-a"),
    ).toThrow(BadRequestException);
    expect(repository.save).not.toHaveBeenCalled();
  });

  it("후보 채택이 둘이면 거절한다", async () => {
    const { controller, repository } = fixture();
    const body = {
      expectedOwnerId: "owner-a",
      baseRevision: 0,
      document: {
        version: 1,
        groups: [
          {
            groupId: "job-1",
            decisions: { "cand-1": "adopt", "cand-2": "adopt" },
          },
        ],
      },
    };
    expect(() =>
      controller.saveCandidateDecisions("project-1", body, "owner-a"),
    ).toThrow(BadRequestException);
    expect(repository.save).not.toHaveBeenCalled();
  });

  it("파이프라인 작품 식별자가 프로젝트와 다르면 거절한다", async () => {
    const { controller, repository } = fixture();
    const body = {
      expectedOwnerId: "owner-a",
      baseRevision: 0,
      document: emptyStoryStagePipelineDocument("other-project"),
    };
    await expect(
      controller.saveStoryStagePipeline("project-1", body, "owner-a"),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(repository.save).not.toHaveBeenCalled();
  });

  it("저장 충돌은 본인의 최신 문서와 409로 전달한다", async () => {
    const { controller, repository, latest } = fixture();
    repository.save.mockResolvedValueOnce(null);
    try {
      await controller.saveStoryStructureMap("project-1", saveBody, "owner-a");
      throw new Error("충돌이 발생해야 합니다.");
    } catch (error) {
      expect(error).toBeInstanceOf(ConflictException);
      if (error instanceof ConflictException) {
        expect(error.getResponse()).toMatchObject({ latest });
      }
    }
    expect(repository.get).toHaveBeenCalledWith(
      "story-structure-map",
      "owner-a",
      "project-1",
    );
  });

  it("저장소 장애를 성공 응답으로 바꾸지 않는다", async () => {
    const { controller, repository } = fixture();
    repository.save.mockRejectedValueOnce(new Error("database unavailable"));
    await expect(
      controller.saveStoryStructureMap("project-1", saveBody, "owner-a"),
    ).rejects.toThrow("database unavailable");
  });
});
