import { createHash } from "node:crypto";

import {
  MARKETPLACE_REVIEW_IMAGE_OBJECT_PURPOSE,
  MARKETPLACE_REVIEW_IMAGE_REQUEST_TIMEOUT_MS,
  MARKETPLACE_REVIEW_IMAGE_STORAGE_VERSION,
  MarketplaceReviewImageObjectSchema,
  MarketplaceReviewImageStorageError,
  type MarketplaceReviewImageObject,
  type MarketplaceReviewImageStoragePort,
} from "./marketplace-review-image-storage.port";
import type { S3CompatibleObjectStorageConfig } from "./private-object-storage.config";
import type { PrivateObjectStorageWriteAdmission } from "./private-object-storage-write-admission";
import type { S3CompatibleObjectStorageRuntime } from "./s3-compatible-object-storage.client";
import { awsEncode, sha256Hex, signedRequestHeaders } from "./s3-compatible-signing";

const CONTRACT_HEADER = "x-amz-meta-toonstudio-review-contract";
const ID_HEADER = "x-amz-meta-toonstudio-review-attachment";
const DIGEST_HEADER = "x-amz-meta-toonstudio-review-digest";
const LENGTH_HEADER = "x-amz-meta-toonstudio-review-length";

/** 기존 R2의 private export 버킷 안에서 별도 namespace/원장만 사용한다. Work GC에는 등록하지 않는다. */
export class R2MarketplaceReviewImageStorage implements MarketplaceReviewImageStoragePort {
  constructor(
    private readonly config: S3CompatibleObjectStorageConfig,
    private readonly runtime: S3CompatibleObjectStorageRuntime,
    private readonly writeAdmission?: PrivateObjectStorageWriteAdmission,
  ) {}

  reference(id: string, digest: string, byteLength: number): MarketplaceReviewImageObject {
    return this.validate({
      id,
      digest,
      byteLength,
      providerId: "cloudflare-r2",
      purpose: MARKETPLACE_REVIEW_IMAGE_OBJECT_PURPOSE,
      bucket: this.config.buckets.export,
      objectPath: `market-review-images/${id}/${digest}.png`,
      contentType: "image/png",
    });
  }

  private validate(value: unknown): MarketplaceReviewImageObject {
    const parsed = MarketplaceReviewImageObjectSchema.safeParse(value);
    if (!parsed.success || this.config.providerId !== "cloudflare-r2"
      || parsed.data.bucket !== this.config.buckets.export) {
      throw new MarketplaceReviewImageStorageError("invalid_object");
    }
    return parsed.data;
  }

  private async request<T>(
    method: "GET" | "PUT" | "DELETE",
    object: MarketplaceReviewImageObject,
    headers: Readonly<Record<string, string>>,
    bytes: Uint8Array | undefined,
    consume: (response: Response) => Promise<T>,
    leaseExpiresAtEpochMs?: number,
  ): Promise<T> {
    const startedAt = this.runtime.now();
    if (leaseExpiresAtEpochMs !== undefined
      && (!Number.isSafeInteger(leaseExpiresAtEpochMs) || leaseExpiresAtEpochMs <= startedAt)) {
      throw new MarketplaceReviewImageStorageError("timeout");
    }
    const locator = this.validate(object);
    const url = new URL(this.config.endpoint);
    url.pathname = [locator.bucket, ...locator.objectPath.split("/")].map(awsEncode).join("/");
    const body = bytes ? new Uint8Array(bytes) : undefined;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(),
      Math.min(this.config.timeoutMs, MARKETPLACE_REVIEW_IMAGE_REQUEST_TIMEOUT_MS,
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
      if (response.redirected) throw new MarketplaceReviewImageStorageError("invalid_response");
      return await consume(response);
    } catch (error) {
      if (error instanceof MarketplaceReviewImageStorageError) throw error;
      throw new MarketplaceReviewImageStorageError(controller.signal.aborted ? "timeout" : "unavailable");
    } finally {
      clearTimeout(timer);
      try { await response?.body?.cancel(); } catch { /* 이미 소비한 응답은 버린다. */ }
    }
  }

  async upload(objectValue: MarketplaceReviewImageObject, bytes: Uint8Array, leaseExpiresAtEpochMs: number): Promise<void> {
    const object = this.validate(objectValue);
    if (!Number.isSafeInteger(leaseExpiresAtEpochMs) || leaseExpiresAtEpochMs <= this.runtime.now()) {
      throw new MarketplaceReviewImageStorageError("timeout");
    }
    const snapshot = new Uint8Array(bytes);
    if (snapshot.byteLength !== object.byteLength || sha256Hex(snapshot) !== object.digest) {
      throw new MarketplaceReviewImageStorageError("invalid_object");
    }
    // 실제 버킷 용량/비용 admission은 기존 export 규칙을 그대로 적용한다. 작업 객체는 만들지 않는다.
    await this.writeAdmission?.assertUploadAllowed("cloudflare-r2", {
      purpose: "export", contentType: "image/png", bytes: snapshot,
      controlMetadata: { documentId: `market-review/${object.id}`, operationId: object.id,
        labels: { logicalPurpose: MARKETPLACE_REVIEW_IMAGE_OBJECT_PURPOSE } },
    });
    const stored = await this.request("PUT", object, {
      "content-type": "image/png",
      "cache-control": "private, no-store",
      "if-none-match": "*",
      [CONTRACT_HEADER]: MARKETPLACE_REVIEW_IMAGE_STORAGE_VERSION,
      [ID_HEADER]: object.id,
      [DIGEST_HEADER]: object.digest,
      [LENGTH_HEADER]: String(object.byteLength),
    }, snapshot, async (response) => {
      if (response.status === 409 || response.status === 412) return false;
      if (response.status !== 200 && response.status !== 201) {
        throw new MarketplaceReviewImageStorageError("unavailable");
      }
      return true;
    }, leaseExpiresAtEpochMs);
    // 같은 intent의 재시도만 허용한다. 기존 객체를 덮어쓰지 않고 실제 바이트까지 다시 확인한다.
    if (!stored) await this.read(object);
  }

  async read(objectValue: MarketplaceReviewImageObject): Promise<Buffer> {
    const object = this.validate(objectValue);
    return this.request("GET", object, {}, undefined, async (response) => {
      if (response.status !== 200
        || response.headers.get("content-type")?.split(";")[0]?.trim() !== "image/png"
        || response.headers.get(CONTRACT_HEADER) !== MARKETPLACE_REVIEW_IMAGE_STORAGE_VERSION
        || response.headers.get(ID_HEADER) !== object.id
        || response.headers.get(DIGEST_HEADER) !== object.digest
        || response.headers.get(LENGTH_HEADER) !== String(object.byteLength)) {
        throw new MarketplaceReviewImageStorageError("invalid_response");
      }
      const declared = response.headers.get("content-length");
      if (declared !== null && declared !== String(object.byteLength)) {
        throw new MarketplaceReviewImageStorageError("invalid_response");
      }
      const reader = response.body?.getReader();
      if (!reader) throw new MarketplaceReviewImageStorageError("invalid_response");
      const chunks: Buffer[] = [];
      let length = 0;
      try {
        for (;;) {
          const chunk = await reader.read();
          if (chunk.done) break;
          length += chunk.value.byteLength;
          if (length > object.byteLength) throw new MarketplaceReviewImageStorageError("invalid_response");
          chunks.push(Buffer.from(chunk.value));
        }
      } finally {
        try { await reader.cancel(); } finally { reader.releaseLock(); }
      }
      const result = Buffer.concat(chunks, length);
      if (length !== object.byteLength || createHash("sha256").update(result).digest("hex") !== object.digest) {
        throw new MarketplaceReviewImageStorageError("invalid_response");
      }
      return result;
    });
  }

  async delete(object: MarketplaceReviewImageObject): Promise<void> {
    await this.request("DELETE", object, {}, undefined, async (response) => {
      if (![200, 202, 204, 404].includes(response.status)) {
        throw new MarketplaceReviewImageStorageError("unavailable");
      }
    });
  }
}
