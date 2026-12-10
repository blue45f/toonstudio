// @vitest-environment node
import "reflect-metadata";
import { randomUUID } from "node:crypto";
import type { Server } from "node:http";
import { ConflictException, Module, NotFoundException, type INestApplication } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { json } from "express";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { TOONSPECTRUM_CSRF_HEADER, TOONSPECTRUM_CSRF_HEADER_VALUE } from "@toonstudio/contracts/security/csrf";
import { COMMUNITY_ATTACHMENT_VIDEO_MAX_BYTES } from "@toonstudio/contracts/community-attachments";

import { configureCors } from "../../config/cors";
import { createCsrfProtectionMiddleware } from "../../csrf-middleware";
import { signSession } from "../../server/session";
import { AUTH_SESSION_COOKIE_NAME } from "../../session-cookie";
import { sessionAuth } from "../../session-middleware";
import { CommunityAttachmentController } from "./community-attachment.controller";
import { CommunityAttachmentUploadAdmissionInterceptor, CommunityAttachmentUploadGuard } from "./community-attachment-http";
import { CommunityAttachmentService } from "./community-attachment.service";

vi.mock("../../server/user-lifecycle", () => ({ isSessionAllowed: async (id: string, version: number) => id === "attachment-owner" && version === 1 }));
vi.mock("./community-attachment.service", () => ({ CommunityAttachmentService: class {} }));
const id = randomUUID(); const boundId = randomUUID(); const postId = randomUUID();
const slug = "학급-보드";
const bytes = Buffer.from("hello");
const metadata = { id, fileName: "수업.txt", contentType: "text/plain", byteLength: bytes.length, expiresAt: new Date(Date.now() + 60_000).toISOString() };
const intent = { fileName: metadata.fileName, contentType: metadata.contentType, byteLength: metadata.byteLength, operationId: randomUUID() };
const handlers = {
  policy: vi.fn(async () => ({ available: true })),
  intent: vi.fn(async () => ({ attachmentId: id, expiresAt: metadata.expiresAt })),
  authorizeUpload: vi.fn(async (_slug: string, _owner: string, value: string) => {
    if (value === boundId) throw new ConflictException();
    if (value !== id) throw new NotFoundException();
  }),
  upload: vi.fn(async () => metadata), cancel: vi.fn(async () => ({ deleted: true })),
  content: vi.fn(async () => ({ bytes, contentType: "text/plain", fileName: "수업.txt" })),
};
@Module({ controllers: [CommunityAttachmentController], providers: [CommunityAttachmentUploadGuard,
  CommunityAttachmentUploadAdmissionInterceptor, { provide: CommunityAttachmentService, useValue: handlers }] })
class AttachmentTransportModule {}

describe("그룹 첨부 실제 HTTP 인증·CSRF·multipart 경계", () => {
  let app: INestApplication; let base: string; let token: string;
  const origin = "https://community-test.example.invalid";
  const headers = (extra: Record<string, string> = {}) => ({ Cookie: `${AUTH_SESSION_COOKIE_NAME}=${token}`, Origin: origin,
    [TOONSPECTRUM_CSRF_HEADER]: TOONSPECTRUM_CSRF_HEADER_VALUE, ...extra });
  const path = (suffix: string) => `${base}/api/community/cafes/${encodeURIComponent(slug)}/${suffix}`;
  const content = () => `${base}/api/community/posts/${postId}/attachments/${id}/content`;
  function form(size = bytes.length): FormData {
    const body = new FormData(); body.set("file", new Blob([size === bytes.length ? bytes : new Uint8Array(size)], { type: "text/plain" }), "수업.txt"); return body;
  }
  beforeAll(async () => {
    token = signSession("attachment-owner", 1);
    app = await NestFactory.create(AttachmentTransportModule, { logger: false, bodyParser: false });
    const environment = { NODE_ENV: "production", API_CORS_ALLOWED_ORIGINS: origin };
    configureCors(app, environment); app.use(sessionAuth); app.use(createCsrfProtectionMiddleware(environment));
    app.use(json({ limit: "16kb" })); app.setGlobalPrefix("api"); await app.listen(0, "127.0.0.1");
    const address = app.getHttpServer<Server>().address();
    if (!address || typeof address === "string") throw new Error("local_http_address_missing");
    base = `http://127.0.0.1:${address.port}`;
  });
  beforeEach(() => vi.clearAllMocks());
  afterAll(async () => { await app?.close(); });
  it("평문 사용자 헤더를 인증하지 않으며 multipart 파서 전에 거절한다", async () => {
    const response = await fetch(path(`attachments/${id}/content`), { method: "PUT",
      headers: { "x-user-id": "attachment-owner", "Content-Type": "multipart/form-data; boundary=broken" }, body: "broken" });
    expect(response.status).toBe(403); expect(handlers.authorizeUpload).not.toHaveBeenCalled(); expect(handlers.upload).not.toHaveBeenCalled();
  });
  it("유효한 쿠키의 실제 계정만 intent로 전달하며 revoked 세션을 거부한다", async () => {
    const response = await fetch(path("attachments/intents"), { method: "POST", headers: headers({ "Content-Type": "application/json", "x-user-id": "another" }), body: JSON.stringify(intent) });
    expect(response.status).toBe(201); expect(handlers.intent).toHaveBeenCalledWith(slug, "attachment-owner", intent);
    const revoked = await fetch(path("attachments/intents"), { method: "POST", headers: headers({ "Content-Type": "application/json", Cookie: `${AUTH_SESSION_COOKIE_NAME}=${signSession("attachment-owner", 2)}` }), body: JSON.stringify(intent) });
    expect(revoked.status).toBe(403); expect(handlers.intent).toHaveBeenCalledTimes(1);
  });
  it.each(["missing-proof", "foreign-origin"])("%s 쓰기를 차단한다", async (mode) => {
    const unsafe = headers(mode === "missing-proof" ? { [TOONSPECTRUM_CSRF_HEADER]: "" } : { Origin: "https://outside.invalid" });
    for (const [method, suffix] of [["POST", "attachments/intents"], ["PUT", `attachments/${id}/content`], ["DELETE", `attachments/${id}`]]) {
      expect((await fetch(path(suffix!), { method, headers: unsafe })).status).toBe(403);
    }
    expect(handlers.intent).not.toHaveBeenCalled(); expect(handlers.upload).not.toHaveBeenCalled(); expect(handlers.cancel).not.toHaveBeenCalled();
  });
  it("타인·결합 완료 첨부는 malformed 파일의 파싱보다 먼저 실패한다", async () => {
    for (const [value, status] of [[randomUUID(), 404], [boundId, 409]] as const) {
      const response = await fetch(path(`attachments/${value}/content`), { method: "PUT",
        headers: headers({ "Content-Type": "multipart/form-data; boundary=broken" }), body: "broken" });
      expect(response.status).toBe(status);
    }
    expect(handlers.upload).not.toHaveBeenCalled();
  });
  it("완료된 multipart만 전달하며 추가 필드·locator·파일 한도를 검사한다", async () => {
    expect((await fetch(path(`attachments/${id}/content`), { method: "PUT", headers: headers(), body: form() })).status).toBe(200);
    expect(handlers.upload).toHaveBeenCalledWith(slug, "attachment-owner", id, expect.objectContaining({ buffer: bytes, size: bytes.length, mimetype: "text/plain" }));
    handlers.upload.mockClear(); const extra = form(); extra.set("bucket", "other-user");
    expect((await fetch(path(`attachments/${id}/content`), { method: "PUT", headers: headers(), body: extra })).status).toBe(400);
    expect((await fetch(path(`attachments/${id}/content`), { method: "PUT", headers: headers(), body: form(COMMUNITY_ATTACHMENT_VIDEO_MAX_BYTES + 2) })).status).toBe(413);
    expect((await fetch(path("attachments/intents"), { method: "POST", headers: headers({ "Content-Type": "application/json" }), body: JSON.stringify({ ...intent, contentUrl: "https://outside.invalid" }) })).status).toBe(400);
    expect(handlers.upload).not.toHaveBeenCalled(); expect(handlers.intent).not.toHaveBeenCalled();
  });
  it("동시 두 업로드 뒤에는 메모리 파싱에 진입하지 않으며 완료 시 슬롯을 돌려준다", async () => {
    let release: () => void = () => undefined; const gate = new Promise<void>((resolve) => { release = resolve; });
    handlers.upload.mockImplementation(async () => { await gate; return metadata; });
    const send = () => fetch(path(`attachments/${id}/content`), { method: "PUT", headers: headers(), body: form() });
    const pending = [send(), send()];
    try { await vi.waitFor(() => expect(handlers.upload).toHaveBeenCalledTimes(2)); expect((await send()).status).toBe(429); }
    finally { release(); await Promise.all(pending); handlers.upload.mockImplementation(async () => metadata); }
    expect((await send()).status).toBe(200);
  });
  it("다운로드는 캐시·sniffing·inline 실행을 막고 CORS Vary를 보존한다", async () => {
    const response = await fetch(content(), { headers: headers() });
    expect(response.status).toBe(200); expect(await response.text()).toBe("hello");
    expect(handlers.content).toHaveBeenCalledWith(postId, id, "attachment-owner");
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(response.headers.get("content-disposition")).toContain("attachment;");
    expect(response.headers.get("content-security-policy")).toContain("sandbox");
    expect(response.headers.get("vary")?.toLowerCase()).toContain("origin");
    await fetch(content(), { headers: { "x-user-id": "attachment-owner" } });
    expect(handlers.content).toHaveBeenLastCalledWith(postId, id, null);
  });
  it("내부 오류의 버킷·경로를 응답에 노출하지 않는다", async () => {
    handlers.content.mockRejectedValueOnce(new Error("private-bucket/source/other-user"));
    const response = await fetch(content()); expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ code: "community_attachments_unavailable" });
  });
});
