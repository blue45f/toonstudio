import { createHash } from "node:crypto";
import type { CommunityAttachmentContentType } from "@toonstudio/contracts/community-attachments";

import {
  COMMUNITY_ATTACHMENT_OBJECT_PURPOSE,
  COMMUNITY_ATTACHMENT_REQUEST_TIMEOUT_MS,
  COMMUNITY_ATTACHMENT_STORAGE_VERSION,
  CommunityAttachmentObjectSchema,
  CommunityAttachmentStorageError,
  type CommunityAttachmentObject,
  type CommunityAttachmentStoragePort,
} from "./community-attachment-storage.port";
import type { S3CompatibleObjectStorageConfig } from "../private-object-storage.config";
import type { PrivateObjectStorageWriteAdmission } from "../private-object-storage-write-admission";
import type { S3CompatibleObjectStorageRuntime } from "../s3-compatible-object-storage.client";
import { awsEncode, sha256Hex, signedRequestHeaders } from "../s3-compatible-signing";

const CONTRACT_HEADER = "x-amz-meta-toonstudio-community-contract";
const ID_HEADER = "x-amz-meta-toonstudio-community-attachment";
const DIGEST_HEADER = "x-amz-meta-toonstudio-community-digest";
const LENGTH_HEADER = "x-amz-meta-toonstudio-community-length";

/** 기존 R2의 private export 버킷 안에서 별도 namespace/원장만 사용한다. Work GC에는 등록하지 않는다. */
export class R2CommunityAttachmentStorage implements CommunityAttachmentStoragePort {
  constructor(
    private readonly config: S3CompatibleObjectStorageConfig,
    private readonly runtime: S3CompatibleObjectStorageRuntime,
    private readonly writeAdmission?: PrivateObjectStorageWriteAdmission,
  ) {}

  reference(id: string, digest: string, byteLength: number, contentType: CommunityAttachmentContentType): CommunityAttachmentObject {
    return this.validate({
      id,
      digest,
      byteLength,
      providerId: "cloudflare-r2",
      purpose: COMMUNITY_ATTACHMENT_OBJECT_PURPOSE,
      bucket: this.config.buckets.export,
      objectPath: `community-attachments/${id}/${digest}`,
      contentType,
    });
  }

  private validate(value: unknown): CommunityAttachmentObject {
    const parsed = CommunityAttachmentObjectSchema.safeParse(value);
    if (!parsed.success || this.config.providerId !== "cloudflare-r2"
      || parsed.data.bucket !== this.config.buckets.export) {
      throw new CommunityAttachmentStorageError("invalid_object");
    }
    return parsed.data;
  }

  private async request<T>(
    method: "GET" | "PUT" | "DELETE",
    object: CommunityAttachmentObject,
    headers: Readonly<Record<string, string>>,
    bytes: Uint8Array | undefined,
    consume: (response: Response) => Promise<T>,
    leaseExpiresAtEpochMs?: number,
  ): Promise<T> {
    const startedAt = this.runtime.now();
    if (leaseExpiresAtEpochMs !== undefined
      && (!Number.isSafeInteger(leaseExpiresAtEpochMs) || leaseExpiresAtEpochMs <= startedAt)) {
      throw new CommunityAttachmentStorageError("timeout");
    }
    const locator = this.validate(object);
    const url = new URL(this.config.endpoint);
    url.pathname = [locator.bucket, ...locator.objectPath.split("/")].map(awsEncode).join("/");
    const body = bytes ? new Uint8Array(bytes) : undefined;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(),
      Math.min(this.config.timeoutMs, COMMUNITY_ATTACHMENT_REQUEST_TIMEOUT_MS,
        leaseExpiresAtEpochMs === undefined ? Infinity : leaseExpiresAtEpochMs - startedAt));
    let response: Response | undefined;
    try {
      response = await this.runtime.fetch(url, {
        method,
        headers: signedRequestHeaders(this.config, method, url, headers,
          sha256Hex(body ?? new Uint8Array()), startedAt),
        body,
        signal: controller.signal,
        redirect: "error",
        credentials: "omit",
        cache: "no-store",
        referrerPolicy: "no-referrer",
      });
      if (response.redirected) throw new CommunityAttachmentStorageError("invalid_response");
      return await consume(response);
    } catch (error) {
      if (error instanceof CommunityAttachmentStorageError) throw error;
      throw new CommunityAttachmentStorageError(controller.signal.aborted ? "timeout" : "unavailable");
    } finally {
      clearTimeout(timer);
      try { await response?.body?.cancel(); } catch { /* 이미 소비한 응답은 버린다. */ }
    }
  }

  async upload(objectValue: CommunityAttachmentObject, bytes: Uint8Array, leaseExpiresAtEpochMs: number): Promise<void> {
    const object = this.validate(objectValue);
    if (bytes.byteLength > this.config.maximumAssetBytes) throw new CommunityAttachmentStorageError("invalid_object");
    if (!Number.isSafeInteger(leaseExpiresAtEpochMs) || leaseExpiresAtEpochMs <= this.runtime.now()) {
      throw new CommunityAttachmentStorageError("timeout");
    }
    const snapshot = new Uint8Array(bytes);
    if (snapshot.byteLength !== object.byteLength || sha256Hex(snapshot) !== object.digest) {
      throw new CommunityAttachmentStorageError("invalid_object");
    }
    // 실제 버킷 용량/비용 admission은 기존 export 규칙을 그대로 적용한다. 작업 객체는 만들지 않는다.
    await this.writeAdmission?.assertUploadAllowed("cloudflare-r2", {
      purpose: "export", contentType: object.contentType, bytes: snapshot,
      controlMetadata: { documentId: `community-attachment/${object.id}`, operationId: object.id,
        labels: { logicalPurpose: COMMUNITY_ATTACHMENT_OBJECT_PURPOSE } },
    });
    const stored = await this.request("PUT", object, {
      "content-type": object.contentType,
      "cache-control": "private, no-store",
      "if-none-match": "*",
      [CONTRACT_HEADER]: COMMUNITY_ATTACHMENT_STORAGE_VERSION,
      [ID_HEADER]: object.id,
      [DIGEST_HEADER]: object.digest,
      [LENGTH_HEADER]: String(object.byteLength),
    }, snapshot, async (response) => {
      if (response.status === 409 || response.status === 412) return false;
      if (response.status !== 200 && response.status !== 201) {
        throw new CommunityAttachmentStorageError("unavailable");
      }
      return true;
    }, leaseExpiresAtEpochMs);
    // 같은 intent의 재시도만 허용한다. 기존 객체를 덮어쓰지 않고 실제 바이트까지 다시 확인한다.
    if (!stored) await this.read(object);
  }

  async read(objectValue: CommunityAttachmentObject): Promise<Buffer> {
    const object = this.validate(objectValue);
    return this.request("GET", object, {}, undefined, async (response) => {
      if (response.status !== 200
        || response.headers.get("content-type")?.split(";")[0]?.trim() !== object.contentType
        || response.headers.get(CONTRACT_HEADER) !== COMMUNITY_ATTACHMENT_STORAGE_VERSION
        || response.headers.get(ID_HEADER) !== object.id
        || response.headers.get(DIGEST_HEADER) !== object.digest
        || response.headers.get(LENGTH_HEADER) !== String(object.byteLength)) {
        throw new CommunityAttachmentStorageError("invalid_response");
      }
      const declared = response.headers.get("content-length");
      if (declared !== null && declared !== String(object.byteLength)) {
        throw new CommunityAttachmentStorageError("invalid_response");
      }
      const reader = response.body?.getReader();
      if (!reader) throw new CommunityAttachmentStorageError("invalid_response");
      const chunks: Buffer[] = [];
      let length = 0;
      try {
        for (;;) {
          const chunk = await reader.read();
          if (chunk.done) break;
          length += chunk.value.byteLength;
          if (length > object.byteLength) throw new CommunityAttachmentStorageError("invalid_response");
          chunks.push(Buffer.from(chunk.value));
        }
      } finally {
        try { await reader.cancel(); } finally { reader.releaseLock(); }
      }
      const result = Buffer.concat(chunks, length);
      if (length !== object.byteLength || createHash("sha256").update(result).digest("hex") !== object.digest) {
        throw new CommunityAttachmentStorageError("invalid_response");
      }
      return result;
    });
  }

  async delete(object: CommunityAttachmentObject): Promise<void> {
    await this.request("DELETE", object, {}, undefined, async (response) => {
      if (![200, 202, 204, 404].includes(response.status)) {
        throw new CommunityAttachmentStorageError("unavailable");
      }
    });
  }
}
