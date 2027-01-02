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
    getMember: vi.fn(async () => null),
    listMembers: vi.fn(async () => []),
    saveMember: vi.fn(async () => null),
    revokeMember: vi.fn(async () => null),
    respondMemberInvite: vi.fn(async () => null),
    listSharedProjects: vi.fn(async () => []),
  } as unknown as StudioProjectPersistenceRepository & {
    get: ReturnType<typeof vi.fn>;
    save: ReturnType<typeof vi.fn>;
    getMember: ReturnType<typeof vi.fn>;
    saveMember: ReturnType<typeof vi.fn>;
  };
  const service = new StudioProjectPersistenceService(repository);
  return {
    repository,
    latest,
    service,
    controller: new StudioProjectPersistenceController(service, null as never),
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
      controller.getStoryStructureMap("project-1", undefined, undefined),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(
      controller.saveStoryStructureMap("project-1", saveBody, undefined),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(repository.get).not.toHaveBeenCalled();
    expect(repository.save).not.toHaveBeenCalled();
  });

  it("소유자는 저장하고 멤버가 아닌 계정은 저장하지 못한다", async () => {
    const { controller, repository } = fixture();
    const saved = await controller.saveStoryStructureMap(
      "project-1",
      saveBody,
      "owner-a",
    );
    expect(saved.role).toBe("owner");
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

  it("편집 멤버는 소유자 이름공간에 저장하고 검토 멤버는 읽을 수만 있다", async () => {
    const { controller, repository } = fixture();
    const member = (userId: string, role: string) => ({
      ownerId: "owner-a",
      projectId: "project-1",
      userId,
      role,
      status: "active",
      invitedBy: "owner-a",
      expiresAt: null,
      createdAt: "2026-12-17T00:00:00.000Z",
      updatedAt: "2026-12-17T00:00:00.000Z",
    });
    repository.getMember.mockImplementation(
      async (_owner: string, _project: string, userId: string) =>
        userId === "editor-1"
          ? member(userId, "editor")
          : member(userId, "reviewer"),
    );
    const saved = await controller.saveStoryStructureMap(
      "project-1",
      saveBody,
      "editor-1",
    );
    expect(saved.role).toBe("editor");
    expect(saved.permissions.decideReview).toBe(false);
    const read = await controller.getStoryStructureMap(
      "project-1",
      "owner-a",
      "reviewer-1",
    );
    expect(read.role).toBe("reviewer");
    expect(read.permissions.writeDocuments).toBe(false);
    await expect(
      controller.saveStoryStructureMap("project-1", saveBody, "reviewer-1"),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("검토 멤버는 단계 결정만 저장하고 본문 변경은 거절된다", async () => {
    const { controller, repository, service } = fixture();
    repository.getMember.mockResolvedValue({
      ownerId: "owner-a",
      projectId: "project-1",
      userId: "reviewer-1",
      role: "reviewer",
      status: "active",
      invitedBy: "owner-a",
      expiresAt: null,
      createdAt: "2026-12-17T00:00:00.000Z",
      updatedAt: "2026-12-17T00:00:00.000Z",
    });
    const current = emptyStoryStagePipelineDocument("project-1");
    const withText = {
      ...current,
      stages: {
        ...current.stages,
        keywords: {
          ...current.stages.keywords,
          status: "in-review" as const,
          text: "밤의 서점",
          revision: 1,
        },
      },
    };
    repository.get.mockResolvedValue({
      ownerId: "owner-a",
      projectId: "project-1",
      revision: 3,
      document: withText,
      updatedAt: null,
    });
    const decided = {
      ...withText,
      stages: {
        ...withText.stages,
        keywords: {
          ...withText.stages.keywords,
          status: "approved" as const,
          decisions: [
            {
              kind: "approved" as const,
              decidedBy: "reviewer-1",
              decidedAt: 1,
              note: "",
            },
          ],
        },
      },
    };
    await service.save("story-stage-pipeline", "reviewer-1", "project-1", {
      expectedOwnerId: "owner-a",
      baseRevision: 3,
      document: decided,
    });
    expect(repository.save).toHaveBeenCalledTimes(1);
    const rewritten = {
      ...decided,
      stages: {
        ...decided.stages,
        keywords: { ...decided.stages.keywords, text: "다른 이야기" },
      },
    };
    await expect(
      service.save("story-stage-pipeline", "reviewer-1", "project-1", {
        expectedOwnerId: "owner-a",
        baseRevision: 3,
        document: rewritten,
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(repository.save).toHaveBeenCalledTimes(1);
    void controller;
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
        expect(error.getResponse()).toMatchObject({
          latest: { ...latest, role: "owner" },
        });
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

  it("편집자는 자기 승인·결정 재작성을 할 수 없고 결정자는 서버가 찍는다", async () => {
    const { repository, service } = fixture();
    repository.getMember.mockImplementation(async (_o: string, _p: string, userId: string) => ({
      ownerId: "owner-a", projectId: "project-1", userId,
      role: userId === "editor-1" ? "editor" : "reviewer", status: "active",
      invitedBy: "owner-a", expiresAt: null,
      createdAt: "2026-12-17T00:00:00.000Z", updatedAt: "2026-12-17T00:00:00.000Z",
    }));
    const base = emptyStoryStagePipelineDocument("project-1");
    const current = { ...base, stages: { ...base.stages, keywords: {
      ...base.stages.keywords, status: "in-review" as const, text: "밤의 서점", revision: 1,
      decisions: [{ kind: "changes-requested" as const, decidedBy: "reviewer-1", decidedAt: 10, note: "다듬어 주세요" }],
    } } };
    repository.get.mockResolvedValue({
      ownerId: "owner-a", projectId: "project-1", revision: 3, document: current, updatedAt: null,
    });
    const selfApproved = { ...current, stages: { ...current.stages, keywords: {
      ...current.stages.keywords, status: "approved" as const,
      decisions: [...current.stages.keywords.decisions,
        { kind: "approved" as const, decidedBy: "owner-a", decidedAt: 1, note: "" }],
    } } };
    await expect(service.save("story-stage-pipeline", "editor-1", "project-1", {
      expectedOwnerId: "owner-a", baseRevision: 3, document: selfApproved,
    })).rejects.toBeInstanceOf(ForbiddenException);
    const erased = { ...current, stages: { ...current.stages, keywords: {
      ...current.stages.keywords, decisions: [],
    } } };
    await expect(service.save("story-stage-pipeline", "editor-1", "project-1", {
      expectedOwnerId: "owner-a", baseRevision: 3, document: erased,
    })).rejects.toBeInstanceOf(ForbiddenException);
    const forged = { ...current, stages: { ...current.stages, keywords: {
      ...current.stages.keywords, status: "approved" as const,
      decisions: [...current.stages.keywords.decisions,
        { kind: "approved" as const, decidedBy: "owner-a", decidedAt: 1, note: "" }],
    } } };
    await service.save("story-stage-pipeline", "reviewer-1", "project-1", {
      expectedOwnerId: "owner-a", baseRevision: 3, document: forged,
    });
    const savedDocument = repository.save.mock.calls.at(-1)?.[4];
    expect(savedDocument.stages.keywords.decisions.at(-1).decidedBy).toBe("reviewer-1");
    expect(savedDocument.stages.keywords.decisions.at(-1).decidedAt).toBeGreaterThan(1);
  });
});
