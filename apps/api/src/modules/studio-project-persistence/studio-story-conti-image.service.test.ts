import { createHash } from "node:crypto";

import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
  PayloadTooLargeException,
} from "@nestjs/common";
import {
  emptyStudioStoryContiDocument,
  type StudioStoryContiDocument,
} from "@toonstudio/contracts/studio-story-conti-persistence";
import { describe, expect, it, vi } from "vitest";

import type { PrivateObjectStoragePort } from "../../platform/adapters/private-object-storage/private-object-storage.port";
import type { StudioProjectPersistenceRepository } from "./studio-project-persistence.repository";
import { StudioProjectPersistenceService } from "./studio-project-persistence.service";
import type {
  StudioStoryContiImageRepository,
  StudioStoryContiImageRow,
} from "./studio-story-conti-image.repository";
import { StudioStoryContiImageService } from "./studio-story-conti-image.service";

const PNG_BYTES = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4,
]);
const PNG_DIGEST = `sha256:${createHash("sha256").update(PNG_BYTES).digest("hex")}`;

function imageRow(
  overrides: Partial<StudioStoryContiImageRow> = {},
): StudioStoryContiImageRow {
  return {
    ownerId: "owner-a",
    projectId: "project-1",
    digest: PNG_DIGEST,
    contentType: "image/png",
    byteLength: PNG_BYTES.byteLength,
    providerId: "cloudflare-r2",
    createdAt: "2027-01-02T00:00:00.000Z",
    lastReferencedAt: "2027-01-02T00:00:00.000Z",
    ...overrides,
  };
}

function fixture() {
  const projects = {
    getMember: vi.fn(async (_owner: string, _project: string, userId: string) => ({
      ownerId: "owner-a",
      projectId: "project-1",
      userId,
      role: userId === "editor-1" ? "editor" : "reviewer",
      status: "active",
      invitedBy: "owner-a",
      expiresAt: null,
      createdAt: "2027-01-02T00:00:00.000Z",
      updatedAt: "2027-01-02T00:00:00.000Z",
    })),
    get: vi.fn(async () => ({
      ownerId: "owner-a",
      projectId: "project-1",
      revision: 1,
      document: emptyStudioStoryContiDocument("project-1"),
      updatedAt: null,
    })),
  } as unknown as StudioProjectPersistenceRepository & {
    getMember: ReturnType<typeof vi.fn>;
    get: ReturnType<typeof vi.fn>;
  };
  const images = {
    findImages: vi.fn(async () => []),
    getImage: vi.fn(async () => null),
    usage: vi.fn(async () => ({ count: 0, totalBytes: 0 })),
    recordImage: vi.fn(async (input: { digest: string }) => ({
      status: "recorded",
      row: imageRow({ digest: input.digest }),
      created: true,
    })),
    saveDocumentWithRefs: vi.fn(async () => ({
      status: "saved",
      snapshot: {
        ownerId: "owner-a",
        projectId: "project-1",
        revision: 2,
        document: emptyStudioStoryContiDocument("project-1"),
        updatedAt: "2027-01-02T00:00:00.000Z",
      },
    })),
    listSweepCandidates: vi.fn(async () => []),
    deleteImageRows: vi.fn(async (rows: unknown[]) => rows.length),
  } as unknown as StudioStoryContiImageRepository & {
    findImages: ReturnType<typeof vi.fn>;
    getImage: ReturnType<typeof vi.fn>;
    usage: ReturnType<typeof vi.fn>;
    recordImage: ReturnType<typeof vi.fn>;
    saveDocumentWithRefs: ReturnType<typeof vi.fn>;
    listSweepCandidates: ReturnType<typeof vi.fn>;
    deleteImageRows: ReturnType<typeof vi.fn>;
  };
  const storage = {
    verifyPrivatePurposeBuckets: vi.fn(async () => ({
      ready: true,
      privatePurposeBuckets: 1,
    })),
    uploadImmutable: vi.fn(async (input: { bytes: Uint8Array; contentType: string }) => {
      const hex = createHash("sha256").update(input.bytes).digest("hex");
      return {
        contractVersion: "toonstudio.private-object-storage.v2",
        providerId: "cloudflare-r2",
        purpose: "derived",
        digest: `sha256:${hex}`,
        objectPath: `sha256/${hex.slice(0, 2)}/${hex}`,
        byteLength: input.bytes.byteLength,
        contentType: input.contentType,
      };
    }),
    createSignedReadUrl: vi.fn(async () => ({
      url: "https://storage.example.test/signed",
      expiresAtEpochMs: Date.now() + 3_600_000,
    })),
    deleteGeneratedObject: vi.fn(async () => undefined),
  } as unknown as PrivateObjectStoragePort & {
    uploadImmutable: ReturnType<typeof vi.fn>;
    createSignedReadUrl: ReturnType<typeof vi.fn>;
    deleteGeneratedObject: ReturnType<typeof vi.fn>;
  };
  const service = new StudioStoryContiImageService(projects, images, storage);
  return { projects, images, storage, service };
}

describe("기획 콘티 이미지 API", () => {
  it("검토 멤버는 업로드와 존재 확인을 할 수 없고 편집 멤버는 올릴 수 있다", async () => {
    const { service, storage } = fixture();
    await expect(
      service.uploadImage("reviewer-1", "project-1", "owner-a", {
        buffer: PNG_BYTES,
        mimetype: "image/png",
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      service.checkImages("reviewer-1", "project-1", "owner-a", [PNG_DIGEST]),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(storage.uploadImmutable).not.toHaveBeenCalled();

    const uploaded = await service.uploadImage(
      "editor-1",
      "project-1",
      "owner-a",
      { buffer: PNG_BYTES, mimetype: "image/png" },
    );
    expect(uploaded.image).toEqual({
      kind: "toonstudio.conti-image-ref",
      digest: PNG_DIGEST,
      contentType: "image/png",
      byteLength: PNG_BYTES.byteLength,
    });
    expect(storage.uploadImmutable).toHaveBeenCalledWith(
      expect.objectContaining({ purpose: "derived", contentType: "image/png" }),
    );
  });

  it("존재 확인은 없는 digest만 돌려준다", async () => {
    const { service, images } = fixture();
    images.findImages.mockResolvedValue([imageRow()]);
    const other = `sha256:${"a".repeat(64)}`;
    await expect(
      service.checkImages("owner-a", "project-1", undefined, [
        PNG_DIGEST,
        other,
        other,
      ]),
    ).resolves.toEqual({ missingDigests: [other] });
  });

  it("형식 위조와 장당 상한 초과를 거절한다", async () => {
    const { service, storage } = fixture();
    await expect(
      service.uploadImage("owner-a", "project-1", undefined, {
        buffer: PNG_BYTES,
        mimetype: "image/jpeg",
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.uploadImage("owner-a", "project-1", undefined, {
        buffer: Buffer.from("not an image"),
        mimetype: "image/png",
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    const huge = Buffer.alloc(16 * 1024 * 1024 + 1);
    PNG_BYTES.copy(huge);
    await expect(
      service.uploadImage("owner-a", "project-1", undefined, {
        buffer: huge,
        mimetype: "image/png",
      }),
    ).rejects.toBeInstanceOf(PayloadTooLargeException);
    expect(storage.uploadImmutable).not.toHaveBeenCalled();
  });

  it("프로젝트 쿼터를 넘기면 저장소에 올리지 않는다", async () => {
    const { service, images, storage } = fixture();
    images.usage.mockResolvedValue({ count: 2_000, totalBytes: 0 });
    await expect(
      service.uploadImage("owner-a", "project-1", undefined, {
        buffer: PNG_BYTES,
        mimetype: "image/png",
      }),
    ).rejects.toBeInstanceOf(PayloadTooLargeException);
    expect(storage.uploadImmutable).not.toHaveBeenCalled();
  });

  it("이미 있는 이미지는 다시 올리지 않는다", async () => {
    const { service, images, storage } = fixture();
    images.getImage.mockResolvedValue(imageRow());
    images.recordImage.mockResolvedValue({
      status: "recorded",
      row: imageRow(),
      created: false,
    });
    const result = await service.uploadImage(
      "owner-a",
      "project-1",
      undefined,
      { buffer: PNG_BYTES, mimetype: "image/png" },
    );
    expect(result.created).toBe(false);
    expect(storage.uploadImmutable).not.toHaveBeenCalled();
  });

  it("다른 프로젝트 이름공간의 digest는 404이고 행이 있으면 서명 주소를 만든다", async () => {
    const { service, images, storage } = fixture();
    await expect(
      service.signedReadUrl("owner-a", "project-2", undefined, PNG_DIGEST),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(storage.createSignedReadUrl).not.toHaveBeenCalled();

    images.getImage.mockResolvedValue(imageRow());
    await expect(
      service.signedReadUrl("reviewer-1", "project-1", "owner-a", PNG_DIGEST),
    ).resolves.toBe("https://storage.example.test/signed");
    expect(storage.createSignedReadUrl).toHaveBeenCalledWith(
      expect.objectContaining({
        object: expect.objectContaining({
          providerId: "cloudflare-r2",
          purpose: "derived",
          digest: PNG_DIGEST,
        }),
      }),
    );
  });

  it("스윕은 공유 digest 객체를 보존하고 단독 digest만 객체까지 지운다", async () => {
    const { service, images, storage } = fixture();
    const shared = { ...imageRow(), sharedWithLive: true };
    const soloDigest = `sha256:${"b".repeat(64)}`;
    const solo = {
      ...imageRow({ digest: soloDigest, projectId: "project-2" }),
      sharedWithLive: false,
    };
    images.listSweepCandidates.mockResolvedValue([shared, solo]);
    const result = await service.sweep(new Date("2027-01-20T00:00:00.000Z"));
    expect(result).toEqual({ deletedRows: 2, deletedObjects: 1 });
    expect(storage.deleteGeneratedObject).toHaveBeenCalledTimes(1);
    expect(storage.deleteGeneratedObject).toHaveBeenCalledWith(
      expect.objectContaining({
        object: expect.objectContaining({ digest: soloDigest }),
      }),
    );
    expect(images.listSweepCandidates).toHaveBeenCalledWith(
      new Date("2027-01-13T00:00:00.000Z"),
      200,
    );
  });

  it("삭제 시점에 참조가 되살아난 행은 남기고 객체를 지우지 않는다", async () => {
    const { service, images, storage } = fixture();
    images.listSweepCandidates.mockResolvedValue([
      { ...imageRow(), sharedWithLive: false },
    ]);
    images.deleteImageRows.mockResolvedValue(0);
    const result = await service.sweep(new Date("2027-01-20T00:00:00.000Z"));
    expect(result).toEqual({ deletedRows: 0, deletedObjects: 0 });
    expect(storage.deleteGeneratedObject).not.toHaveBeenCalled();
  });

  it("객체 삭제에 실패해도 행 삭제 결과는 유지한다", async () => {
    const { service, images, storage } = fixture();
    images.listSweepCandidates.mockResolvedValue([
      { ...imageRow(), sharedWithLive: false },
    ]);
    storage.deleteGeneratedObject.mockRejectedValue(new Error("down"));
    const result = await service.sweep(new Date("2027-01-20T00:00:00.000Z"));
    expect(result).toEqual({ deletedRows: 1, deletedObjects: 0 });
  });
});

describe("기획 콘티 문서 저장의 이미지 참조 검증", () => {
  function contiDocument(
    image: StudioStoryContiDocument["artStyle"]["referenceImages"],
  ): StudioStoryContiDocument {
    const document = emptyStudioStoryContiDocument("project-1");
    return {
      ...document,
      artStyle: { ...document.artStyle, referenceImages: image },
    };
  }

  it("레거시 dataUrl이 남은 저장은 거절한다", async () => {
    const { projects, images } = fixture();
    const service = new StudioProjectPersistenceService(projects, images);
    await expect(
      service.save("story-conti", "owner-a", "project-1", {
        expectedOwnerId: "owner-a",
        baseRevision: 1,
        document: contiDocument([
          `data:image/png;base64,${PNG_BYTES.toString("base64")}`,
        ]),
      }),
    ).rejects.toMatchObject({
      response: { code: "story_conti_image_inline" },
    });
    expect(images.saveDocumentWithRefs).not.toHaveBeenCalled();
  });

  it("참조 행이 없으면 missing_image_refs와 빠진 목록을 돌려준다", async () => {
    const { projects, images } = fixture();
    images.saveDocumentWithRefs.mockResolvedValue({
      status: "missing",
      missingDigests: [PNG_DIGEST],
    });
    const service = new StudioProjectPersistenceService(projects, images);
    await expect(
      service.save("story-conti", "owner-a", "project-1", {
        expectedOwnerId: "owner-a",
        baseRevision: 1,
        document: contiDocument([
          {
            kind: "toonstudio.conti-image-ref",
            digest: PNG_DIGEST,
            contentType: "image/png",
            byteLength: PNG_BYTES.byteLength,
          },
        ]),
      }),
    ).rejects.toMatchObject({
      response: {
        code: "missing_image_refs",
        missingDigests: [PNG_DIGEST],
      },
    });
  });

  it("참조 문서 저장은 digest 목록과 함께 트랜잭션 저장으로 넘긴다", async () => {
    const { projects, images } = fixture();
    const service = new StudioProjectPersistenceService(projects, images);
    const document = contiDocument([
      {
        kind: "toonstudio.conti-image-ref",
        digest: PNG_DIGEST,
        contentType: "image/png",
        byteLength: PNG_BYTES.byteLength,
      },
    ]);
    const saved = await service.save("story-conti", "owner-a", "project-1", {
      expectedOwnerId: "owner-a",
      baseRevision: 1,
      document,
    });
    expect(saved.revision).toBe(2);
    expect(images.saveDocumentWithRefs).toHaveBeenCalledWith({
      ownerId: "owner-a",
      projectId: "project-1",
      baseRevision: 1,
      document,
      digests: [PNG_DIGEST],
    });
  });
});
