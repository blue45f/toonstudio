import { createHash, createHmac } from "node:crypto";

import type { S3CompatibleObjectStorageConfig } from "./private-object-storage.config";

const SERVICE = "s3";

export function sha256Hex(value: string | Uint8Array): string {
  return createHash("sha256").update(value).digest("hex");
}

function hmac(
  key: string | Buffer,
  value: string,
  encoding?: "hex",
): Buffer | string {
  const digest = createHmac("sha256", key).update(value);
  return encoding === "hex" ? digest.digest("hex") : digest.digest();
}

export function awsEncode(value: string): string {
  return encodeURIComponent(value).replace(
    /[!'()*]/gu,
    (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

function canonicalUri(pathname: string): string {
  return pathname
    .split("/")
    .map((segment) => awsEncode(decodeURIComponent(segment)))
    .join("/");
}

function canonicalQuery(parameters: URLSearchParams): string {
  return [...parameters.entries()]
    .map(([key, value]) => [awsEncode(key), awsEncode(value)] as const)
    .sort(([leftKey, leftValue], [rightKey, rightValue]) =>
      leftKey === rightKey
        ? leftValue.localeCompare(rightValue)
        : leftKey.localeCompare(rightKey),
    )
    .map(([key, value]) => `${key}=${value}`)
    .join("&");
}

function canonicalHeaderValue(value: string): string {
  return value.trim().replace(/\s+/gu, " ");
}

function signedHeaderMaterial(
  headersValue: Readonly<Record<string, string>>,
): {
  readonly canonicalHeaders: string;
  readonly signedHeaders: string;
} {
  const entries = Object.entries(headersValue)
    .map(([name, value]) => [
      name.toLowerCase(),
      canonicalHeaderValue(value),
    ] as const)
    .sort(([left], [right]) => left.localeCompare(right));
  return {
    canonicalHeaders: entries
      .map(([name, value]) => `${name}:${value}\n`)
      .join(""),
    signedHeaders: entries.map(([name]) => name).join(";"),
  };
}

function awsTimestamp(epochMs: number): {
  readonly amzDate: string;
  readonly dateStamp: string;
} {
  const iso = new Date(epochMs).toISOString();
  const dateStamp = iso.slice(0, 10).replaceAll("-", "");
  const amzDate = `${dateStamp}T${iso.slice(11, 19).replaceAll(":", "")}Z`;
  return { amzDate, dateStamp };
}

function signingKey(
  secretAccessKey: string,
  dateStamp: string,
  region: string,
): Buffer {
  const dateKey = hmac(`AWS4${secretAccessKey}`, dateStamp) as Buffer;
  const regionKey = hmac(dateKey, region) as Buffer;
  const serviceKey = hmac(regionKey, SERVICE) as Buffer;
  return hmac(serviceKey, "aws4_request") as Buffer;
}

function signature(
  secretAccessKey: string,
  dateStamp: string,
  region: string,
  stringToSign: string,
): string {
  return hmac(
    signingKey(secretAccessKey, dateStamp, region),
    stringToSign,
    "hex",
  ) as string;
}

export function signedRequestHeaders(
  config: S3CompatibleObjectStorageConfig,
  method: string,
  url: URL,
  headersValue: Readonly<Record<string, string>>,
  payloadHash: string,
  epochMs: number,
): Headers {
  const { amzDate, dateStamp } = awsTimestamp(epochMs);
  const headers = {
    ...Object.fromEntries(
      Object.entries(headersValue).map(([name, value]) => [
        name.toLowerCase(),
        value,
      ]),
    ),
    host: url.host,
    "x-amz-content-sha256": payloadHash,
    "x-amz-date": amzDate,
  };
  const material = signedHeaderMaterial(headers);
  const canonicalRequest = [
    method,
    canonicalUri(url.pathname),
    canonicalQuery(url.searchParams),
    material.canonicalHeaders,
    material.signedHeaders,
    payloadHash,
  ].join("\n");
  const scope = `${dateStamp}/${config.region}/${SERVICE}/aws4_request`;
  const stringToSign = [
    "AWS4-HMAC-SHA256",
    amzDate,
    scope,
    sha256Hex(canonicalRequest),
  ].join("\n");
  const authorization = [
    `AWS4-HMAC-SHA256 Credential=${config.accessKeyId}/${scope}`,
    `SignedHeaders=${material.signedHeaders}`,
    `Signature=${signature(
      config.secretAccessKey,
      dateStamp,
      config.region,
      stringToSign,
    )}`,
  ].join(", ");

  const result = new Headers();
  for (const [name, value] of Object.entries(headers)) {
    if (name !== "host") result.set(name, value);
  }
  result.set("authorization", authorization);
  return result;
}

export function createPresignedUrl(
  config: S3CompatibleObjectStorageConfig,
  url: URL,
  expiresInSeconds: number,
  epochMs: number,
): URL {
  const { amzDate, dateStamp } = awsTimestamp(epochMs);
  const scope = `${dateStamp}/${config.region}/${SERVICE}/aws4_request`;
  url.searchParams.set("X-Amz-Algorithm", "AWS4-HMAC-SHA256");
  url.searchParams.set(
    "X-Amz-Credential",
    `${config.accessKeyId}/${scope}`,
  );
  url.searchParams.set("X-Amz-Date", amzDate);
  url.searchParams.set("X-Amz-Expires", String(expiresInSeconds));
  url.searchParams.set("X-Amz-SignedHeaders", "host");

  const canonicalRequest = [
    "GET",
    canonicalUri(url.pathname),
    canonicalQuery(url.searchParams),
    `host:${url.host}\n`,
    "host",
    "UNSIGNED-PAYLOAD",
  ].join("\n");
  const stringToSign = [
    "AWS4-HMAC-SHA256",
    amzDate,
    scope,
    sha256Hex(canonicalRequest),
  ].join("\n");
  url.searchParams.set(
    "X-Amz-Signature",
    signature(
      config.secretAccessKey,
      dateStamp,
      config.region,
      stringToSign,
    ),
  );
  return url;
}

