// @vitest-environment node
import "reflect-metadata";

import { randomUUID } from "node:crypto";
import type { Server } from "node:http";

import { ConflictException, ForbiddenException, Module, NotFoundException, type ExecutionContext, type INestApplication } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { json } from "express";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { CREATOR_MARKETPLACE_REVIEW_PHOTO_MEDIA_TYPE } from "@toonstudio/contracts/creator-marketplace-review-attachment-contract";
import { TOONSPECTRUM_CSRF_HEADER, TOONSPECTRUM_CSRF_HEADER_VALUE } from "@toonstudio/contracts/security/csrf";

import { configureCors } from "../../config/cors";
import { createCsrfProtectionMiddleware } from "../../csrf-middleware";
import { signSession } from "../../server/session";
import { AUTH_SESSION_COOKIE_NAME } from "../../session-cookie";
import { sessionAuth } from "../../session-middleware";
import { CreatorMarketplaceReviewAttachmentController } from "./creator-marketplace-review-attachment.controller";
import { MarketplaceReviewUploadAdmissionInterceptor } from "./creator-marketplace-review-upload-admission.interceptor";
import { MarketplaceReviewAttachmentUploadGuard } from "./creator-marketplace-review-attachment.guard";
import { CreatorMarketplaceReviewAttachmentService } from "./creator-marketplace-review-attachment.service";

const lifecycle = vi.hoisted(() => ({
  isSessionAllowed: vi.fn(async (id: string, version: number) => id === "photo-owner" && version === 1),
}));
vi.mock("../../server/user-lifecycle", () => lifecycle);
// 전송 경계 검사는 실제 controller/guard/session/CSRF/Multer를 사용한다. DB/storage는 별도 실제 PG 검사 범위다.
vi.mock("./creator-marketplace-review-attachment.service", () => ({
  CreatorMarketplaceReviewAttachmentService: class {},
}));

const resourceId = randomUUID();
const attachmentId = randomUUID();
const boundId = randomUUID();
const operationId = randomUUID();
const origin = "https://photo-app.example.test";
const pngBytes = Buffer.from([137, 80, 78, 71]);
const dto = {
  id: attachmentId, contentType: "image/png", width: 1, height: 1, byteLength: 4,
  contentUrl: `/api/creator/marketplace/resources/${resourceId}/review-attachments/${attachmentId}/content`,
};
const handlers = {
  intent: vi.fn(async () => ({ attachmentId, expiresAt: new Date(Date.now() + 60_000).toISOString() })),
  authorizeUpload: vi.fn(async (_resource: string, _user: string, id: string) => {
    if (id === boundId) throw new ConflictException({ code: "attachment_already_attached" });
    if (id !== attachmentId) throw new NotFoundException({ code: "review_attachment_not_found" });
  }),
  upload: vi.fn(async () => dto),
  cancel: vi.fn(async () => ({ deleted: true })),
  content: vi.fn(async () => pngBytes),
  photoPage: vi.fn(async () => ({
    resourceId, items: [], nextCursor: null, totalCount: 0, generatedAt: new Date().toISOString(),
  })),
};

@Module({
  controllers: [CreatorMarketplaceReviewAttachmentController],
  providers: [
    MarketplaceReviewAttachmentUploadGuard,
    MarketplaceReviewUploadAdmissionInterceptor,
    { provide: CreatorMarketplaceReviewAttachmentService, useValue: handlers },
  ],
})
class PhotoTransportTestModule {}

describe("review photo HTTP authentication and CSRF boundary", () => {
  let app: INestApplication;
  let base: string;
  let token: string;
  const path = (suffix: string) => `${base}/api/creator/marketplace/resources/${resourceId}/${suffix}`;
  const headers = (extra: Record<string, string> = {}) => ({
    Cookie: `${AUTH_SESSION_COOKIE_NAME}=${token}`, Origin: origin,
    [TOONSPECTRUM_CSRF_HEADER]: TOONSPECTRUM_CSRF_HEADER_VALUE, ...extra,
  });

  beforeAll(async () => {
    token = signSession("photo-owner", 1);
    app = await NestFactory.create(PhotoTransportTestModule, { logger: false, bodyParser: false });
    const environment = { NODE_ENV: "production", API_CORS_ALLOWED_ORIGINS: origin };
    configureCors(app, environment);
    app.use(sessionAuth);
    app.use(createCsrfProtectionMiddleware(environment));
    app.use(json({ limit: "16kb" }));
    app.setGlobalPrefix("api");
    await app.listen(0, "127.0.0.1");
    const address = app.getHttpServer<Server>().address();
    if (!address || typeof address === "string") throw new Error("local_http_address_missing");
    base = `http://127.0.0.1:${address.port}`;
  });
  afterAll(async () => { await app.close(); });
  beforeEach(() => { vi.clearAllMocks(); });

  it("평문 x-user-id 위조는 예약과 multipart parser 전에 거부한다", async () => {
    const intent = await fetch(path("review-attachments/intents"), {
      method: "POST", headers: { "x-user-id": "photo-owner", "content-type": "application/json" },
      body: JSON.stringify({ operationId }),
    });
    const upload = await fetch(path(`review-attachments/${attachmentId}/content`), {
      method: "PUT", headers: { "x-user-id": "photo-owner", "content-type": "multipart/form-data; boundary=broken" },
      body: "malformed-multipart",
    });
    expect(intent.status).toBe(403);
    expect(upload.status).toBe(403);
    expect(handlers.intent).not.toHaveBeenCalled();
    expect(handlers.authorizeUpload).not.toHaveBeenCalled();
    expect(handlers.upload).not.toHaveBeenCalled();
  });

  it.each([
    ["누락된", undefined],
    ["빈", ""],
    ["중복된", ["photo-owner", "another-user"]],
  ] as const)("%s 사용자 헤더는 마켓 가드가 입력 해석과 소유권 검사 전에 거부한다", async (_label, userId) => {
    const request = {
      headers: { "x-user-id": userId },
      get params(): never { throw new Error("인증 전에 업로드 입력을 해석했습니다."); },
    };
    const context = {
      switchToHttp: () => ({ getRequest: () => request }),
    } as unknown as ExecutionContext;
    const guard = app.get(MarketplaceReviewAttachmentUploadGuard);
    await expect(guard.canActivate(context)).rejects.toBeInstanceOf(ForbiddenException);
    expect(handlers.authorizeUpload).not.toHaveBeenCalled();
    expect(handlers.upload).not.toHaveBeenCalled();
  });

  it("쿠키 서명·세션 버전을 검증한 계정만 내부 헤더로 전달한다", async () => {
    const response = await fetch(path("review-attachments/intents"), {
      method: "POST", headers: headers({ "content-type": "application/json", "x-user-id": "another-user" }),
      body: JSON.stringify({ operationId }),
    });
    expect(response.status).toBe(201);
    expect(handlers.intent).toHaveBeenCalledWith(resourceId, "photo-owner", operationId);
    const revoked = await fetch(path("review-attachments/intents"), {
      method: "POST", headers: headers({
        Cookie: `${AUTH_SESSION_COOKIE_NAME}=${signSession("photo-owner", 2)}`, "content-type": "application/json",
      }), body: JSON.stringify({ operationId }),
    });
    expect(revoked.status).toBe(403);
    expect(handlers.intent).toHaveBeenCalledTimes(1);
  });

  it.each(["missing-proof", "foreign-origin"])("정상 쿠키도 %s이면 사진 쓰기를 거부한다", async (mode) => {
    const unsafe = headers(mode === "missing-proof" ? { [TOONSPECTRUM_CSRF_HEADER]: "" } : { Origin: "https://untrusted.example" });
    for (const [method, suffix] of [
      ["POST", "review-attachments/intents"], ["PUT", `review-attachments/${attachmentId}/content`],
      ["DELETE", `review-attachments/${attachmentId}`],
    ]) {
      const response = await fetch(path(suffix ?? ""), { method, headers: unsafe });
      expect(response.status).toBe(403);
    }
    expect(handlers.intent).not.toHaveBeenCalled();
    expect(handlers.upload).not.toHaveBeenCalled();
    expect(handlers.cancel).not.toHaveBeenCalled();
  });

  it("소유권/결합 guard는 파일 parser보다 먼저 실패한다", async () => {
    for (const [id, expected] of [[boundId, 409], [randomUUID(), 404]] as const) {
      const response = await fetch(path(`review-attachments/${id}/content`), {
        method: "PUT", headers: headers({ "content-type": "multipart/form-data; boundary=broken" }),
        body: "malformed-multipart",
      });
      expect(response.status).toBe(expected);
    }
    expect(handlers.upload).not.toHaveBeenCalled();
  });

  it("승인된 단일 multipart file은 기존 세션·CSRF 경로로 전달한다", async () => {
    const body = new FormData();
    body.set("file", new Blob([pngBytes], { type: "image/png" }), "photo.png");
    const response = await fetch(path(`review-attachments/${attachmentId}/content`), { method: "PUT", headers: headers(), body });
    expect(response.status).toBe(200);
    expect(handlers.upload).toHaveBeenCalledWith(resourceId, "photo-owner", attachmentId,
      expect.objectContaining({ mimetype: "image/png", size: 4, buffer: pngBytes }));
    expect(response.headers.get("cache-control")).toContain("no-store");
  });

  it("동시 네 개 업로드 뒤에는 parser 진입을 막고 완료 후 슬롯을 돌려준다", async () => {
    let release: (() => void) | undefined;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    handlers.upload.mockImplementation(async () => { await gate; return dto; });
    const send = () => {
      const body = new FormData();
      body.set("file", new Blob([pngBytes], { type: "image/png" }), "photo.png");
      return fetch(path(`review-attachments/${attachmentId}/content`), { method: "PUT", headers: headers(), body });
    };
    const pending = Array.from({ length: 4 }, send);
    try {
      await vi.waitFor(() => expect(handlers.upload).toHaveBeenCalledTimes(4));
      expect((await send()).status).toBe(429);
    } finally {
      release?.();
      await Promise.all(pending);
      handlers.upload.mockImplementation(async () => dto);
    }
    expect((await send()).status).toBe(200);
  });

  it("multipart의 추가 필드·5MiB 초과와 intent의 임의 locator를 거부한다", async () => {
    const body = new FormData();
    body.set("file", new Blob([pngBytes], { type: "image/png" }), "photo.png");
    body.set("bucket", "foreign");
    expect((await fetch(path(`review-attachments/${attachmentId}/content`), {
      method: "PUT", headers: headers(), body,
    })).status).toBe(400);
    const oversized = new FormData();
    oversized.set("file", new Blob([new Uint8Array(5 * 1024 * 1024 + 2)]), "large.png");
    expect((await fetch(path(`review-attachments/${attachmentId}/content`), {
      method: "PUT", headers: headers(), body: oversized,
    })).status).toBe(413);
    expect((await fetch(path("review-attachments/intents"), {
      method: "POST", headers: headers({ "content-type": "application/json" }),
      body: JSON.stringify({ operationId, objectPath: "private/source" }),
    })).status).toBe(400);
    expect(handlers.upload).not.toHaveBeenCalled();
    expect(handlers.intent).not.toHaveBeenCalled();
  });

  it("GET은 검증된 viewer 또는 null만 전달하고 응답의 캐시/콘텐츠 sniffing을 막는다", async () => {
    const response = await fetch(path(`review-attachments/${attachmentId}/content`), { headers: { "x-user-id": "photo-owner" } });
    expect(response.status).toBe(200);
    expect(handlers.content).toHaveBeenLastCalledWith(resourceId, attachmentId, null);
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(response.headers.get("content-type")).toContain("image/png");
    await fetch(path(`review-attachments/${attachmentId}/content`), { headers: headers() });
    expect(handlers.content).toHaveBeenLastCalledWith(resourceId, attachmentId, "photo-owner");
  });

  it("photo page는 Origin Vary를 보존하면서 Accept Vary를 더한다", async () => {
    const response = await fetch(path("photo-reviews?limit=12"), {
      headers: { Origin: origin, Accept: CREATOR_MARKETPLACE_REVIEW_PHOTO_MEDIA_TYPE },
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("vary")?.toLowerCase()).toContain("origin");
    expect(response.headers.get("vary")?.toLowerCase()).toContain("accept");
  });

  it("DB·storage 오류 원문은 503 코드로 바꾸고 locator를 노출하지 않는다", async () => {
    handlers.content.mockRejectedValueOnce(new Error("private-bucket/secret-path"));
    const response = await fetch(path(`review-attachments/${attachmentId}/content`));
    expect(response.status).toBe(503);
    const body: unknown = await response.json();
    expect(body).toMatchObject({ code: "review_photos_unavailable" });
    expect(JSON.stringify(body)).not.toContain("private-bucket");
  });
});
