import "reflect-metadata";
import { createHash, randomUUID } from "node:crypto";
import { ConflictException, ForbiddenException, NotFoundException } from "@nestjs/common";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { COMMUNITY_ATTACHMENT_OBJECT_PURPOSE, type CommunityAttachmentStoragePort } from "../../platform/adapters/private-object-storage/community-attachments/community-attachment-storage.port";
import type { CommunityAttachmentRepository } from "./community-attachment.repository";
import type { CommunityAttachmentAccess } from "./community-attachment-access";
import { CommunityAttachmentService } from "./community-attachment.service";
import { attachmentClock, attachmentScope, communityAttachmentFixture } from "./community-attachment-fixtures.test-helper";
import type { CommunityAttachmentRow } from "../../platform/database/schema/community-attachments.schema";

// 정책·상태 전이의 DB 원자성은 실제 PG 검사에서 확인하고 여기서는 느린 저장소 경계를 통제한다.
vi.mock("./community-attachment.repository", () => ({ CommunityAttachmentRepository: class {} }));
vi.mock("./community-attachment-access", () => ({ CommunityAttachmentAccess: class {} }));

function setup(patch: Partial<CommunityAttachmentRow> = {}) {
  const bytes = Buffer.from("hello");
  const digest = createHash("sha256").update(bytes).digest("hex");
  const base = communityAttachmentFixture();
  const row = { ...base, fileName: "원고.txt", contentType: "text/plain", byteLength: bytes.length, digest,
    objectPath: `community-attachments/${base.id}/${digest}`, ...patch };
  const repository = {
    available: vi.fn(async () => true), reserve: vi.fn(async () => row), owned: vi.fn(async () => row),
    claimUpload: vi.fn(async () => row), prepareUpload: vi.fn(async () => undefined),
    finishUpload: vi.fn(async () => ({ ...row, state: "ready" as const, leaseToken: null, leaseExpiresAt: null })),
    failUpload: vi.fn(async () => undefined), observeRetiredUpload: vi.fn(async () => undefined),
    cancel: vi.fn(async () => undefined), bound: vi.fn(async () => row), forPosts: vi.fn(async () => new Map()),
    claimCleanup: vi.fn(async () => [row]), finishCleanup: vi.fn(async () => undefined),
  };
  const access = { posting: vi.fn(async () => attachmentScope), reading: vi.fn(async () => undefined) };
  const storage = {
    reference: vi.fn((id, hash, length, contentType) => ({ id, digest: hash, byteLength: length, contentType,
      purpose: COMMUNITY_ATTACHMENT_OBJECT_PURPOSE, providerId: "cloudflare-r2" as const,
      bucket: "test-community-export", objectPath: `community-attachments/${id}/${hash}` })),
    upload: vi.fn(async () => undefined), read: vi.fn(async () => bytes), delete: vi.fn(async () => undefined),
  } satisfies CommunityAttachmentStoragePort;
  const service = new CommunityAttachmentService(repository as unknown as CommunityAttachmentRepository,
    access as unknown as CommunityAttachmentAccess, storage);
  return { row, bytes, repository, access, storage, service,
    file: { buffer: bytes, mimetype: "text/plain", originalname: "원고.txt", size: bytes.length } };
}
beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(attachmentClock); });
afterEach(() => { vi.useRealTimers(); vi.clearAllMocks(); });

describe("그룹 첨부 서비스 lease 및 읽기 권한", () => {
  it("읽기 권한이 없으면 저장소를 호출하지 않는다", async () => {
    const f = setup({ postId: randomUUID() });
    f.access.reading.mockRejectedValueOnce(new ForbiddenException());
    await expect(f.service.content(f.row.postId!, f.row.id, "outsider")).rejects.toBeInstanceOf(ForbiddenException);
    expect(f.storage.read).not.toHaveBeenCalled();
  });
  it("저장소를 읽는 동안 비공개 권한·회원 자격이 회수되면 바이트를 반환하지 않는다", async () => {
    const f = setup({ postId: randomUUID() });
    f.storage.read.mockImplementationOnce(async () => {
      f.access.reading.mockRejectedValueOnce(new ForbiddenException()); return f.bytes;
    });
    await expect(f.service.content(f.row.postId!, f.row.id, "member")).rejects.toBeInstanceOf(ForbiddenException);
    expect(f.access.reading).toHaveBeenCalledTimes(2); expect(f.repository.bound).toHaveBeenCalledTimes(2);
  });
  it("다운로드 중 글 삭제·숨김이 일어나면 다시 조회한 404를 보존한다", async () => {
    const f = setup({ postId: randomUUID() });
    f.storage.read.mockImplementationOnce(async () => {
      f.repository.bound.mockRejectedValueOnce(new NotFoundException()); return f.bytes;
    });
    await expect(f.service.content(f.row.postId!, f.row.id, "member")).rejects.toBeInstanceOf(NotFoundException);
    expect(f.storage.read).toHaveBeenCalledTimes(1);
  });
  it("동일 파일의 업로드 재시도는 새 PUT 없이 확인하며 다른 바이트는 거절한다", async () => {
    const f = setup();
    await expect(f.service.upload(attachmentScope.targetSlug, "file-owner", f.row.id, f.file)).resolves.toMatchObject({ id: f.row.id });
    await expect(f.service.upload(attachmentScope.targetSlug, "file-owner", f.row.id, { ...f.file, buffer: Buffer.from("other") })).rejects.toBeInstanceOf(ConflictException);
    expect(f.storage.upload).not.toHaveBeenCalled(); expect(f.repository.finishUpload).not.toHaveBeenCalled();
  });
  it("파일 검증 실패는 ready로 만들지 않고 정리 대상 상태로 보낸다", async () => {
    const f = setup({ state: "uploading", leaseToken: randomUUID(), leaseExpiresAt: new Date(attachmentClock.getTime() + 120_000) });
    await expect(f.service.upload(attachmentScope.targetSlug, "file-owner", f.row.id, { ...f.file, mimetype: "video/mp4" })).rejects.toThrow();
    expect(f.repository.failUpload).toHaveBeenCalledWith(f.row.id, f.row.leaseToken);
    expect(f.storage.upload).not.toHaveBeenCalled(); expect(f.repository.finishUpload).not.toHaveBeenCalled();
  });
  it("PUT 전에 전용 주소를 기록하고 업로드 뒤 같은 그룹인지 재검사한다", async () => {
    const f = setup({ state: "uploading", leaseToken: randomUUID(), leaseExpiresAt: new Date(attachmentClock.getTime() + 120_000) });
    await f.service.upload(attachmentScope.targetSlug, "file-owner", f.row.id, f.file);
    expect(f.repository.prepareUpload.mock.invocationCallOrder[0]).toBeLessThan(f.storage.upload.mock.invocationCallOrder[0]!);
    expect(f.access.posting).toHaveBeenCalledTimes(2); expect(f.repository.finishUpload).toHaveBeenCalledTimes(1);
    expect(f.storage.upload.mock.invocationCallOrder[0]).toBeLessThan(f.repository.finishUpload.mock.invocationCallOrder[0]!);
  });
  it("PUT 이후 권한 회수·그룹 교체·취소는 파일을 바인딩하지 않고 late PUT 정리 이력을 유지한다", async () => {
    for (const mode of ["revoked", "replaced", "cancelled"]) {
      const f = setup({ state: "uploading", leaseToken: randomUUID(), leaseExpiresAt: new Date(attachmentClock.getTime() + 120_000) });
      f.storage.upload.mockImplementationOnce(async () => {
        if (mode === "revoked") f.access.posting.mockRejectedValueOnce(new ForbiddenException());
        if (mode === "replaced") f.access.posting.mockResolvedValueOnce({ ...attachmentScope, cafeId: randomUUID() });
        if (mode === "cancelled") f.repository.finishUpload.mockRejectedValueOnce(new ConflictException());
      });
      await expect(f.service.upload(attachmentScope.targetSlug, "file-owner", f.row.id, f.file)).rejects.toThrow();
      expect(f.repository.failUpload).toHaveBeenCalled(); expect(f.repository.observeRetiredUpload).toHaveBeenCalledTimes(2);
    }
  });
  it("저장소 오류 원문은 버킷/경로 대신 고정 오류로 응답한다", async () => {
    const f = setup({ postId: randomUUID() });
    f.storage.read.mockRejectedValueOnce(new Error("private-bucket/another-user/source"));
    await expect(f.service.content(f.row.postId!, f.row.id, "member")).rejects.toMatchObject({ response: { code: "community_attachment_content_unavailable" } });
  });
  it("정리 입력이 공용 content hash 경로를 가리켜도 삭제 요청을 보내지 않는다", async () => {
    const f = setup({ state: "deleting", objectPath: "source/sha256/private", leaseToken: randomUUID() });
    await f.service.cleanup(); expect(f.storage.delete).not.toHaveBeenCalled();
    expect(f.repository.finishCleanup).toHaveBeenCalledWith(f.row, false);
  });
});
