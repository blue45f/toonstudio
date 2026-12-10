import { createHash, randomUUID } from "node:crypto";

import { afterEach, describe, expect, it, vi } from "vitest";

import { createCommunityAttachmentStorage } from "./community-attachment-storage.factory";
import { R2CommunityAttachmentStorage } from "./community-attachment-storage.client";
import {
  COMMUNITY_ATTACHMENT_REQUEST_TIMEOUT_MS, COMMUNITY_ATTACHMENT_STORAGE_VERSION,
  CommunityAttachmentStorageError, type CommunityAttachmentObject,
} from "./community-attachment-storage.port";
import type { S3CompatibleObjectStorageConfig } from "../private-object-storage.config";

const config: S3CompatibleObjectStorageConfig = {
  providerId: "cloudflare-r2", endpoint: "https://storage.example.invalid",
  region: "auto", accessKeyId: "unit-test-access", secretAccessKey: "unit-test-signing-material",
  buckets: { export: "test-private-export" }, timeoutMs: 30_000,
  maximumAssetBytes: 5 * 1024 * 1024, maximumControlMetadataBytes: 1024,
};
const bytes = new Uint8Array([1, 2, 3, 4]);
const digest = createHash("sha256").update(bytes).digest("hex");
const now = () => new Date("2026-12-10T00:00:00.000Z").getTime();

function responseFor(object: CommunityAttachmentObject, body = bytes) {
  return new Response(new Uint8Array(body), { status: 200, headers: {
    "content-type": "text/plain", "content-length": String(object.byteLength),
    "x-amz-meta-toonstudio-community-contract": COMMUNITY_ATTACHMENT_STORAGE_VERSION,
    "x-amz-meta-toonstudio-community-attachment": object.id,
    "x-amz-meta-toonstudio-community-digest": object.digest,
    "x-amz-meta-toonstudio-community-length": String(object.byteLength),
  } });
}

afterEach(() => vi.useRealTimers());

describe("community-only R2 object adapter", () => {
  it("운영 파일 크기 상한이 더 작으면 admission과 PUT 전에 거절한다", async () => {
    const fetcher = vi.fn();
    const admission = { assertUploadAllowed: vi.fn(async () => undefined) };
    const storage = new R2CommunityAttachmentStorage({ ...config, maximumAssetBytes: 3 }, { fetch: fetcher, now }, admission);
    const object = storage.reference(randomUUID(), digest, bytes.byteLength, "text/plain");
    await expect(storage.upload(object, bytes, now() + 120_000)).rejects.toBeInstanceOf(CommunityAttachmentStorageError);
    expect(fetcher).not.toHaveBeenCalled();
    expect(admission.assertUploadAllowed).not.toHaveBeenCalled();
  });
  it("작업 sha256 namespace 대신 첨부 UUID별 prefix를 서명하고 private no-store로 쓴다", async () => {
    const fetcher = vi.fn(async (_input: string | URL | Request, _init?: RequestInit) => new Response(null, { status: 200 }));
    const admission = { assertUploadAllowed: vi.fn(async () => undefined) };
    const storage = new R2CommunityAttachmentStorage(config, { fetch: fetcher, now }, admission);
    const object = storage.reference(randomUUID(), digest, bytes.byteLength, "text/plain");
    await storage.upload(object, bytes, now() + 120_000);
    expect(admission.assertUploadAllowed).toHaveBeenCalledWith("cloudflare-r2",
      expect.objectContaining({ purpose: "export", bytes }));
    expect(fetcher).toHaveBeenCalledTimes(1);
    const call = fetcher.mock.calls[0];
    expect(call).toBeDefined();
    const [url, init] = call ?? [];
    expect(String(url)).toContain(`/test-private-export/community-attachments/${object.id}/${digest}`);
    expect(init).toMatchObject({ method: "PUT", redirect: "error", credentials: "omit", cache: "no-store" });
    const headers = new Headers(init?.headers);
    expect(headers.get("if-none-match")).toBe("*");
    expect(headers.get("cache-control")).toBe("private, no-store");
    expect(headers.get("authorization")).toContain("AWS4-HMAC-SHA256");
    expect(headers.get("x-amz-meta-toonstudio-community-attachment")).toBe(object.id);
  });

  it("같은 바이트라도 다른 첨부의 객체 경로를 공유하지 않는다", () => {
    const storage = new R2CommunityAttachmentStorage(config, { fetch: vi.fn(), now });
    expect(storage.reference(randomUUID(), digest, 4, "text/plain").objectPath)
      .not.toBe(storage.reference(randomUUID(), digest, 4, "text/plain").objectPath);
  });

  it("다른 bucket·provider·source 경로는 읽기와 삭제 전에 거부한다", async () => {
    const fetcher = vi.fn();
    const storage = new R2CommunityAttachmentStorage(config, { fetch: fetcher, now });
    const object = storage.reference(randomUUID(), digest, 4, "text/plain");
    for (const changed of [{ ...object, bucket: "another-bucket" }, { ...object, objectPath: "sha256/aa/" + digest }]) {
      await expect(storage.read(changed)).rejects.toBeInstanceOf(CommunityAttachmentStorageError);
      await expect(storage.delete(changed)).rejects.toBeInstanceOf(CommunityAttachmentStorageError);
    }
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("write admission이 거절하거나 digest가 다르면 네트워크에 쓰지 않는다", async () => {
    const fetcher = vi.fn();
    const storage = new R2CommunityAttachmentStorage(config, { fetch: fetcher, now }, {
      assertUploadAllowed: vi.fn(async () => { throw new Error("quota"); }),
    });
    const object = storage.reference(randomUUID(), digest, 4, "text/plain");
    await expect(storage.upload(object, bytes, now() + 120_000)).rejects.toThrow("quota");
    await expect(storage.upload(object, new Uint8Array([4, 3, 2, 1]), now() + 120_000)).rejects.toThrow("invalid_object");
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("충돌 재시도는 덮어쓰지 않고 같은 metadata와 실제 digest를 읽어 확인한다", async () => {
    const fetcher = vi.fn(async (_url: string | URL | Request, init?: RequestInit) =>
      init?.method === "PUT" ? new Response(null, { status: 412 }) : responseFor(object));
    const storage = new R2CommunityAttachmentStorage(config, { fetch: fetcher, now });
    const object: CommunityAttachmentObject = storage.reference(randomUUID(), digest, 4, "text/plain");
    await storage.upload(object, bytes, now() + 120_000);
    expect(fetcher.mock.calls.map((call) => call[1]?.method)).toEqual(["PUT", "GET"]);
  });

  it("응답 metadata·body 크기·실제 digest가 일치해야 읽는다", async () => {
    const fetcher = vi.fn(async () => responseFor(object));
    const storage = new R2CommunityAttachmentStorage(config, { fetch: fetcher, now });
    const object: CommunityAttachmentObject = storage.reference(randomUUID(), digest, 4, "text/plain");
    await expect(storage.read(object)).resolves.toEqual(Buffer.from(bytes));
    fetcher.mockImplementationOnce(async () => responseFor(object, new Uint8Array([4, 3, 2, 1])));
    await expect(storage.read(object)).rejects.toThrow("invalid_response");
    fetcher.mockImplementationOnce(async () => responseFor(object, new Uint8Array(5)));
    await expect(storage.read(object)).rejects.toThrow("invalid_response");
    fetcher.mockImplementationOnce(async () => {
      const response = responseFor(object);
      response.headers.delete("x-amz-meta-toonstudio-community-contract");
      return response;
    });
    await expect(storage.read(object)).rejects.toThrow("invalid_response");
  });

  it("삭제 404는 idempotent 성공이며 provider 오류는 성공으로 가장하지 않는다", async () => {
    const fetcher = vi.fn(async () => new Response(null, { status: 404 }));
    const storage = new R2CommunityAttachmentStorage(config, { fetch: fetcher, now });
    const object = storage.reference(randomUUID(), digest, 4, "text/plain");
    await expect(storage.delete(object)).resolves.toBeUndefined();
    fetcher.mockImplementationOnce(async () => new Response(null, { status: 500 }));
    await expect(storage.delete(object)).rejects.toThrow("unavailable");
  });

  it("응답을 주지 않는 storage 요청도 30초에 중단한다", async () => {
    vi.useFakeTimers();
    const fetcher = vi.fn((_url: string | URL | Request, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
    }));
    const storage = new R2CommunityAttachmentStorage(config, { fetch: fetcher, now });
    const promise = expect(storage.read(storage.reference(randomUUID(), digest, 4, "text/plain"))).rejects.toThrow("timeout");
    await vi.advanceTimersByTimeAsync(COMMUNITY_ATTACHMENT_REQUEST_TIMEOUT_MS);
    await promise;
  });

  it("lease가 지난 PUT과 admission 중 만료된 PUT은 네트워크에 보내지 않는다", async () => {
    let clock = now();
    const fetcher = vi.fn();
    const storage = new R2CommunityAttachmentStorage(config, { fetch: fetcher, now: () => clock }, {
      assertUploadAllowed: async () => { clock += 120_001; },
    });
    const object = storage.reference(randomUUID(), digest, 4, "text/plain");
    await expect(storage.upload(object, bytes, clock)).rejects.toThrow("timeout");
    await expect(storage.upload(object, bytes, clock + 120_000)).rejects.toThrow("timeout");
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("feature off/route 미준비는 기존 API 부팅을 막지 않고 그룹 파일 adapter만 비활성화한다", () => {
    expect(createCommunityAttachmentStorage({})).toBeNull();
    expect(createCommunityAttachmentStorage({ COMMUNITY_ATTACHMENTS_ENABLED: "false" })).toBeNull();
    expect(createCommunityAttachmentStorage({ COMMUNITY_ATTACHMENTS_ENABLED: "true", PRIVATE_OBJECT_STORAGE_ENABLED: "false" })).toBeNull();
    expect(createCommunityAttachmentStorage({ COMMUNITY_ATTACHMENTS_ENABLED: "true", PRIVATE_OBJECT_STORAGE_ENABLED: "invalid" })).toBeNull();
  });
});
