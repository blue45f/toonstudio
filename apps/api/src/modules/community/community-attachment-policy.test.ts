import { randomUUID } from "node:crypto";
import { ConflictException, NotFoundException } from "@nestjs/common";
import { describe, expect, it } from "vitest";
import { CommunityAttachmentFileSchema, CommunityAttachmentIdsSchema, CreateCommunityAttachmentIntentSchema } from "@toonstudio/contracts/community-attachments";

import { attachmentClock as now, attachmentScope as scope, communityAttachmentFixture as row } from "./community-attachment-fixtures.test-helper";
import { assertCommunityAttachmentIntentMatches, assertTemporaryCommunityAttachment, communityAttachmentObject,
  communityAttachmentRetirementAt, publicCommunityAttachment, requireAttachableCommunityAttachment, requireOwnedCommunityAttachment } from "./community-attachment-policy";

describe("그룹 첨부 소유권과 재사용 경계", () => {
  it("다른 계정·그룹·재생성 그룹·미존재 첨부는 같은 404로 감춘다", () => {
    for (const value of [undefined, row({ ownerId: "another" }), row({ targetSlug: "other" }), row({ cafeId: randomUUID() }), row({ cafeKey: randomUUID() })]) {
      expect(() => requireOwnedCommunityAttachment(value, scope, "file-owner")).toThrow(NotFoundException);
    }
  });
  it("ready이며 미게시·미만료인 파일만 새 글에 연결한다", () => {
    const postId = randomUUID();
    expect(requireAttachableCommunityAttachment(row(), scope, "file-owner", postId, now).state).toBe("ready");
    for (const value of [row({ state: "reserved" }), row({ state: "uploading" }), row({ state: "deleting" }),
      row({ state: "deleted" }), row({ expiresAt: now }), row({ postKey: randomUUID() }), row({ postId: randomUUID() })]) {
      expect(() => requireAttachableCommunityAttachment(value, scope, "file-owner", postId, now)).toThrow(ConflictException);
    }
  });
  it("글 삭제로 FK가 비워져도 결합 이력을 임시 파일로 되돌리지 않는다", () => {
    expect(() => assertTemporaryCommunityAttachment(row({ postId: null, postKey: randomUUID() }))).toThrow(ConflictException);
    expect(() => assertTemporaryCommunityAttachment(row())).not.toThrow();
  });
  it("재시도는 원래 파일명·MIME·크기를 바꾸지 못한다", () => {
    const value = row();
    const input = { operationId: value.operationId, fileName: value.fileName, contentType: "text/markdown" as const, byteLength: value.byteLength };
    expect(() => assertCommunityAttachmentIntentMatches(value, input)).not.toThrow();
    for (const changed of [{ ...input, fileName: "다른.md" }, { ...input, contentType: "text/plain" as const }, { ...input, byteLength: 21 }]) {
      expect(() => assertCommunityAttachmentIntentMatches(value, changed)).toThrow(ConflictException);
    }
  });
  it("진행 중 PUT보다 먼저 삭제하지 않고 원본/다른 첨부 경로는 거부한다", () => {
    const value = row({ leaseExpiresAt: new Date(now.getTime() + 120_000) });
    expect(communityAttachmentRetirementAt(value, now).getTime()).toBe(now.getTime() + 180_000);
    for (const path of ["source/sha256/" + value.digest, `community-attachments/${randomUUID()}/${value.digest}`, "https://outside.invalid/file"]) {
      expect(() => communityAttachmentObject({ ...value, objectPath: path })).toThrow(ConflictException);
    }
  });
  it("응답에 전용 locator·digest·소유자를 넣지 않는다", () => {
    const value = row({ postId: randomUUID() });
    const dto = publicCommunityAttachment(value);
    expect(Object.keys(dto).sort()).toEqual(["byteLength", "contentType", "contentUrl", "fileName", "id"]);
    expect(dto.contentUrl).toBe(`/api/community/posts/${value.postId}/attachments/${value.id}/content`);
    expect(JSON.stringify(dto)).not.toContain(value.bucket);
    expect(JSON.stringify(dto)).not.toContain(value.digest);
  });
});

describe("ToonStudio 독립 첨부 정책", () => {
  it.each(["../a.txt", "a\\b.txt", ".secret.txt", "a\n.txt", "a\u202e.txt", "a?.txt", " a.txt", "a.txt "])("악성 파일명 %s를 받지 않는다", (fileName) => {
    expect(CommunityAttachmentFileSchema.safeParse({ fileName, contentType: "text/plain", byteLength: 2 }).success).toBe(false);
  });
  it.each([["a.txt", "text/plain", 1048576], ["a.md", "text/markdown", 1048576],
    ["a.pdf", "application/pdf", 4194304], ["a.mp4", "video/mp4", 16777216], ["a.webm", "video/webm", 16777216]])(
    "%s는 정확한 경계 크기까지만 받는다", (fileName, contentType, byteLength) => {
      expect(CommunityAttachmentFileSchema.safeParse({ fileName, contentType, byteLength }).success).toBe(true);
      expect(CommunityAttachmentFileSchema.safeParse({ fileName, contentType, byteLength: Number(byteLength) + 1 }).success).toBe(false);
    });
  it("세 개·중복 금지·MIME 확장자 일치를 검사하고 클라이언트 locator를 거절한다", () => {
    const id = randomUUID();
    expect(CommunityAttachmentIdsSchema.safeParse([id, id]).success).toBe(false);
    expect(CommunityAttachmentIdsSchema.safeParse(Array.from({ length: 4 }, () => randomUUID())).success).toBe(false);
    const input = { operationId: id, fileName: "a.txt", contentType: "text/plain", byteLength: 1 };
    expect(CreateCommunityAttachmentIntentSchema.safeParse({ ...input, objectPath: "source/private" }).success).toBe(false);
    expect(CreateCommunityAttachmentIntentSchema.safeParse({ ...input, fileName: "a.pdf" }).success).toBe(false);
  });
});
