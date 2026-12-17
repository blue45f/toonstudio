import { createHash, createHmac } from "node:crypto";

import { describe, expect, it } from "vitest";

import type { S3CompatibleObjectStorageConfig } from "./private-object-storage.config";
import {
  createPresignedUrl,
  sha256Hex,
  signedRequestHeaders,
} from "./s3-compatible-signing";

const config: S3CompatibleObjectStorageConfig = {
  providerId: "cloudflare-r2",
  endpoint: "https://account.r2.example",
  region: "auto",
  accessKeyId: "test-access-key",
  secretAccessKey: "test-secret-key-with-enough-length",
  buckets: {
    source: "source-assets",
    derived: "derived-assets",
    export: "export-assets",
  },
  timeoutMs: 100,
  maximumAssetBytes: 1_024 * 1_024,
  maximumControlMetadataBytes: 4 * 1_024,
};

const epochMs = Date.UTC(2026, 8, 14, 6, 0, 0);
const amzDate = "20260914T060000Z";
const scope = "20260914/auto/s3/aws4_request";

/** Independently derives the SigV4 signature for a hand-built canonical request. */
function expectedSignature(canonicalRequest: string): string {
  const stringToSign = [
    "AWS4-HMAC-SHA256",
    amzDate,
    scope,
    createHash("sha256").update(canonicalRequest).digest("hex"),
  ].join("\n");
  const hmac = (key: string | Buffer, value: string) =>
    createHmac("sha256", key).update(value).digest();
  const signingKey = hmac(
    hmac(
      hmac(hmac(`AWS4${config.secretAccessKey}`, "20260914"), "auto"),
      "s3",
    ),
    "aws4_request",
  );
  return createHmac("sha256", signingKey)
    .update(stringToSign)
    .digest("hex");
}

describe("s3 compatible signing", () => {
  it("sorts canonical query keys and values by code point, not locale", () => {
    // Code-point order puts "B" (U+0042) before "a" (U+0061); locale collation
    // would order "a" first and produce a different signature per runtime locale.
    const payloadHash = sha256Hex("");
    const headers = signedRequestHeaders(
      config,
      "GET",
      new URL("https://account.r2.example/bucket/key?a=1&B=2&k=a&k=B"),
      { "Content-Type": "text/plain" },
      payloadHash,
      epochMs,
    );

    const canonicalRequest = [
      "GET",
      "/bucket/key",
      "B=2&a=1&k=B&k=a",
      "content-type:text/plain\n" +
        "host:account.r2.example\n" +
        `x-amz-content-sha256:${payloadHash}\n` +
        `x-amz-date:${amzDate}\n`,
      "content-type;host;x-amz-content-sha256;x-amz-date",
      payloadHash,
    ].join("\n");

    expect(headers.get("authorization")).toBe(
      `AWS4-HMAC-SHA256 Credential=${config.accessKeyId}/${scope}, ` +
        "SignedHeaders=content-type;host;x-amz-content-sha256;x-amz-date, " +
        `Signature=${expectedSignature(canonicalRequest)}`,
    );
  });

  it("sorts presigned query parameters by code point, not locale", () => {
    const url = createPresignedUrl(
      config,
      new URL("https://account.r2.example/bucket/key?a=1&B=2"),
      900,
      epochMs,
    );

    const canonicalRequest = [
      "GET",
      "/bucket/key",
      "B=2" +
        "&X-Amz-Algorithm=AWS4-HMAC-SHA256" +
        `&X-Amz-Credential=${config.accessKeyId}%2F20260914%2Fauto%2Fs3%2Faws4_request` +
        `&X-Amz-Date=${amzDate}` +
        "&X-Amz-Expires=900" +
        "&X-Amz-SignedHeaders=host" +
        "&a=1",
      "host:account.r2.example\n",
      "host",
      "UNSIGNED-PAYLOAD",
    ].join("\n");

    expect(url.searchParams.get("X-Amz-Signature")).toBe(
      expectedSignature(canonicalRequest),
    );
  });
});
