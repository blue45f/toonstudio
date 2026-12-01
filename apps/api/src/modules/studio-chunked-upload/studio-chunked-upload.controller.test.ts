import { describe, expect, it, vi } from "vitest";

import { StudioChunkedUploadController } from "./studio-chunked-upload.controller";
import type { StudioChunkedUploadService } from "./studio-chunked-upload.service";

function makeController(serviceOverrides?: Record<string, unknown>) {
  const service = {
    createSession: vi.fn(async () => ({ sessionId: "session-1" })),
    getSession: vi.fn(async () => ({ sessionId: "session-1" })),
    putChunk: vi.fn(async () => ({ alreadyReceived: false })),
    completeSession: vi.fn(async () => ({ digest: "sha256:abc" })),
    abortSession: vi.fn(async () => ({ state: "aborted" })),
    purgeExpiredSessions: vi.fn(async () => ({ purgedSessionIds: [] })),
    ...serviceOverrides,
  } as unknown as StudioChunkedUploadService;
  return { controller: new StudioChunkedUploadController(service), service };
}

describe("StudioChunkedUploadController", () => {
  it("로그인 없이 세션을 만들면 403이다", async () => {
    const { controller, service } = makeController();
    await expect(
      controller.createSession(
        {
          fileName: "a.bin",
          contentType: "application/octet-stream",
          totalBytes: 10,
        },
        undefined,
      ),
    ).rejects.toThrowError("로그인이 필요해요.");
    expect(service.createSession).not.toHaveBeenCalled();
  });

  it("세션 생성은 서비스에 위임한다", async () => {
    const { controller, service } = makeController();
    await controller.createSession(
      {
        fileName: "a.bin",
        contentType: "application/octet-stream",
        totalBytes: 10,
      },
      "user-1",
    );
    expect(service.createSession).toHaveBeenCalledWith("user-1", {
      fileName: "a.bin",
      contentType: "application/octet-stream",
      totalBytes: 10,
      expectedSha256: undefined,
    });
  });

  it("청크 파일이 없으면 400이다", async () => {
    const { controller, service } = makeController();
    await expect(
      controller.putChunk(
        { sessionId: "session-1", index: 0 },
        undefined,
        undefined,
        "user-1",
      ),
    ).rejects.toThrowError("청크 파일을 보내주세요.");
    expect(service.putChunk).not.toHaveBeenCalled();
  });

  it("청크 업로드는 파일 바이트와 X-Chunk-Sha256을 전달한다", async () => {
    const { controller, service } = makeController();
    const file = {
      buffer: Buffer.from("chunk-bytes"),
      mimetype: "application/octet-stream",
      size: 11,
    };
    await controller.putChunk(
      { sessionId: "session-1", index: 2 },
      file,
      "abc123",
      "user-1",
    );
    expect(service.putChunk).toHaveBeenCalledWith(
      "user-1",
      "session-1",
      2,
      new Uint8Array(Buffer.from("chunk-bytes")),
      "abc123",
    );
  });

  it("완료· 중단·상태 조회는 세션 ID와 사용자 ID를 전달한다", async () => {
    const { controller, service } = makeController();
    await controller.getSession({ sessionId: "session-1" }, "user-1");
    expect(service.getSession).toHaveBeenCalledWith("user-1", "session-1");
    await controller.completeSession({ sessionId: "session-1" }, "user-1");
    expect(service.completeSession).toHaveBeenCalledWith("user-1", "session-1");
    await controller.abortSession({ sessionId: "session-1" }, "user-1");
    expect(service.abortSession).toHaveBeenCalledWith("user-1", "session-1");
  });

  it("만료 정리는 서비스에 위임한다", async () => {
    const { controller, service } = makeController();
    await controller.purgeExpiredSessions();
    expect(service.purgeExpiredSessions).toHaveBeenCalled();
  });
});
