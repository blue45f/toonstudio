#!/usr/bin/env node
/// <reference types="node" />

import { createHash, createHmac } from "node:crypto";
import {
  createReadStream,
  existsSync,
  mkdirSync,
  readdirSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { readFile } from "node:fs/promises";
import { dirname, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

import {
  isImageKitEligiblePath,
  isOpenCdnLicenseAllowedPath,
  isPrivateOrSameOriginOnlyAssetPath,
  validateExternalAssetOrigin,
  type AssetOriginLane,
} from "../deploy/cloudflare-static/src/asset-origin-lanes";
import {
  CLOUDFLARE_LARGE_ASSET_CACHE_CONTROL,
  CLOUDFLARE_R2_BRAND_MEDIA_CACHE_CONTROL,
  CLOUDFLARE_R2_BRAND_MEDIA_PREFIX,
  CLOUDFLARE_STATIC_MAX_FILE_BYTES,
  cloudflareLargeAssetDescriptor,
} from "../deploy/cloudflare-static/src/large-static-assets";

export const STATIC_ASSETS_FILE_LIMIT = 20_000;
export const R2_FREE_STORAGE_LIMIT_BYTES = 10_000_000_000;
export const R2_FREE_HARD_CAP_BYTES = 9_200_000_000;
export const B2_FREE_STORAGE_LIMIT_BYTES = 10_000_000_000;
export const B2_FREE_HARD_CAP_BYTES = 9_200_000_000;
export const OPEN_CDN_REFERENCE_LIMIT_BYTES = 100_000_000_000;
export const IMAGEKIT_FREE_BANDWIDTH_LIMIT_BYTES = 20_000_000_000;

const REDUNDANT_I18N_NAMESPACE_PATTERN = /^i18n\/(?:app|studio|admin)\/[^/]+\/[^/]+\.json$/u;
const MEDIA_BINARY_EXTENSIONS = new Set([".mp4", ".webm", ".glb", ".vrm", ".hdr", ".ogg", ".wav", ".mp3"]);
const CONTENT_TYPES: Readonly<Record<string, string>> = {
  ".glb": "model/gltf-binary",
  ".vrm": "application/octet-stream",
  ".wasm": "application/wasm",
  ".onnx": "application/octet-stream",
  ".bin": "application/octet-stream",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".gif": "image/gif",
  ".hdr": "image/vnd.radiance",
  ".ogg": "audio/ogg",
  ".wav": "audio/wav",
  ".mp3": "audio/mpeg",
  ".json": "application/json",
};

export interface ScannedAssetFile {
  readonly absolutePath: string;
  readonly key: string;
  readonly bytes: number;
  readonly sourceRoot: string;
  readonly contentType: string;
  readonly cacheControl: string;
}

export interface LaneQuotaSummary {
  readonly lane: AssetOriginLane;
  readonly fileCount: number;
  readonly totalBytes: number;
  readonly limitKind: "bytes" | "monthly-bandwidth-bytes" | "reference-bytes";
  readonly limitBytes: number;
  readonly hardCapBytes: number | null;
  readonly fileLimit: number | null;
  readonly utilizationRatio: number;
  readonly headroomBytes: number;
  readonly fileHeadroom: number | null;
  readonly overHardCap: boolean;
}

export interface DistributedStoragePlan {
  readonly generatedAt: string;
  readonly mode: "dry-run" | "execute";
  readonly rootsScanned: readonly string[];
  readonly excludedRedundantI18nFiles: number;
  readonly excludedRedundantI18nBytes: number;
  readonly totalFiles: number;
  readonly totalBytes: number;
  readonly assignments: Readonly<Record<AssetOriginLane, readonly ScannedAssetFile[]>>;
  readonly summaries: readonly LaneQuotaSummary[];
}

export interface B2S3Config {
  readonly endpoint: string;
  readonly host: string;
  readonly region: string;
  readonly bucket: string;
  readonly keyId: string;
  readonly applicationKey: string;
  readonly hardCapBytes: number;
}

export interface AwsV4SignedHeaders {
  readonly authorization: string;
  readonly amzDate: string;
  readonly contentSha256: string;
  readonly host: string;
}

function fileExtensionLower(key: string): string {
  const dot = key.lastIndexOf(".");
  return dot >= 0 ? key.slice(dot).toLowerCase() : "";
}

function inferContentType(key: string): string {
  const descriptor = cloudflareLargeAssetDescriptor(`/${key}`);
  if (descriptor?.contentType) return descriptor.contentType;
  return CONTENT_TYPES[fileExtensionLower(key)] ?? "application/octet-stream";
}

function inferCacheControl(key: string): string {
  const descriptor = cloudflareLargeAssetDescriptor(`/${key}`);
  if (descriptor?.cacheControl) return descriptor.cacheControl;
  if (`/${key}`.startsWith(CLOUDFLARE_R2_BRAND_MEDIA_PREFIX)) {
    return CLOUDFLARE_R2_BRAND_MEDIA_CACHE_CONTROL;
  }
  return CLOUDFLARE_LARGE_ASSET_CACHE_CONTROL;
}

function walkFiles(directory: string): string[] {
  if (!existsSync(directory)) return [];
  const results: string[] = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const fullPath = resolve(directory, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(fullPath));
    } else if (entry.isFile()) {
      results.push(fullPath);
    }
  }
  return results;
}

export function isRedundantI18nNamespaceKey(key: string): boolean {
  return REDUNDANT_I18N_NAMESPACE_PATTERN.test(key);
}

/**
 * 파일 경로·크기·라이선스 경계에 따라 최적 분산 저장 레인을 결정한다.
 * 구매 번들(`bundle-v2`), WASM CAS, 검색 색인, 비공개 경로는 항상 `r2-primary`로 고정한다.
 */
export function classifyAssetStorageLane(key: string, bytes: number): AssetOriginLane {
  const normalizedKey = key.replace(/^\/+/u, "");
  const pathname = `/${normalizedKey}`;
  const descriptor = cloudflareLargeAssetDescriptor(pathname);

  if (isPrivateOrSameOriginOnlyAssetPath(pathname, descriptor)) {
    return "r2-primary";
  }
  if (isOpenCdnLicenseAllowedPath(pathname, descriptor)) {
    const ext = fileExtensionLower(normalizedKey);
    if (bytes > CLOUDFLARE_STATIC_MAX_FILE_BYTES || ext === ".onnx" || ext === ".wasm" || ext === ".glb") {
      return "open-cdn-origin";
    }
  }
  if (bytes > CLOUDFLARE_STATIC_MAX_FILE_BYTES) {
    return "b2-origin";
  }
  if (isImageKitEligiblePath(pathname, descriptor) && descriptor !== null) {
    return "imagekit-origin";
  }
  const ext = fileExtensionLower(normalizedKey);
  if (descriptor !== null && MEDIA_BINARY_EXTENSIONS.has(ext)) {
    return "b2-origin";
  }
  if (ext === ".mp4" && bytes >= 2 * 1024 * 1024) {
    return "b2-origin";
  }
  return "static-assets";
}

function summarizeLane(
  lane: AssetOriginLane,
  files: readonly ScannedAssetFile[],
): LaneQuotaSummary {
  const totalBytes = files.reduce((sum, file) => sum + file.bytes, 0);
  if (lane === "static-assets") {
    return {
      lane,
      fileCount: files.length,
      totalBytes,
      limitKind: "bytes",
      limitBytes: STATIC_ASSETS_FILE_LIMIT * CLOUDFLARE_STATIC_MAX_FILE_BYTES,
      hardCapBytes: null,
      fileLimit: STATIC_ASSETS_FILE_LIMIT,
      utilizationRatio: files.length / STATIC_ASSETS_FILE_LIMIT,
      headroomBytes: Math.max(0, STATIC_ASSETS_FILE_LIMIT * CLOUDFLARE_STATIC_MAX_FILE_BYTES - totalBytes),
      fileHeadroom: STATIC_ASSETS_FILE_LIMIT - files.length,
      overHardCap: files.length > STATIC_ASSETS_FILE_LIMIT || files.some((f) => f.bytes > CLOUDFLARE_STATIC_MAX_FILE_BYTES),
    };
  }
  if (lane === "r2-primary") {
    return {
      lane,
      fileCount: files.length,
      totalBytes,
      limitKind: "bytes",
      limitBytes: R2_FREE_STORAGE_LIMIT_BYTES,
      hardCapBytes: R2_FREE_HARD_CAP_BYTES,
      fileLimit: null,
      utilizationRatio: totalBytes / R2_FREE_STORAGE_LIMIT_BYTES,
      headroomBytes: R2_FREE_HARD_CAP_BYTES - totalBytes,
      fileHeadroom: null,
      overHardCap: totalBytes > R2_FREE_HARD_CAP_BYTES,
    };
  }
  if (lane === "b2-origin") {
    return {
      lane,
      fileCount: files.length,
      totalBytes,
      limitKind: "bytes",
      limitBytes: B2_FREE_STORAGE_LIMIT_BYTES,
      hardCapBytes: B2_FREE_HARD_CAP_BYTES,
      fileLimit: null,
      utilizationRatio: totalBytes / B2_FREE_STORAGE_LIMIT_BYTES,
      headroomBytes: B2_FREE_HARD_CAP_BYTES - totalBytes,
      fileHeadroom: null,
      overHardCap: totalBytes > B2_FREE_HARD_CAP_BYTES,
    };
  }
  if (lane === "open-cdn-origin") {
    return {
      lane,
      fileCount: files.length,
      totalBytes,
      limitKind: "reference-bytes",
      limitBytes: OPEN_CDN_REFERENCE_LIMIT_BYTES,
      hardCapBytes: null,
      fileLimit: null,
      utilizationRatio: totalBytes / OPEN_CDN_REFERENCE_LIMIT_BYTES,
      headroomBytes: OPEN_CDN_REFERENCE_LIMIT_BYTES - totalBytes,
      fileHeadroom: null,
      overHardCap: false,
    };
  }
  return {
    lane,
    fileCount: files.length,
    totalBytes,
    limitKind: "monthly-bandwidth-bytes",
    limitBytes: IMAGEKIT_FREE_BANDWIDTH_LIMIT_BYTES,
    hardCapBytes: null,
    fileLimit: null,
    utilizationRatio: totalBytes / IMAGEKIT_FREE_BANDWIDTH_LIMIT_BYTES,
    headroomBytes: IMAGEKIT_FREE_BANDWIDTH_LIMIT_BYTES - totalBytes,
    fileHeadroom: null,
    overHardCap: false,
  };
}

/**
 * `dist/`와 `apps/web/public/`을 스캔해 상대 키 기준으로 중복을 제거한다(앞선 루트 우선).
 * `dist/`가 있으면 빌드 산출물을 우선 반영하고, 없으면 `apps/web/public/`만으로 계획을 세운다.
 */
export function buildDistributedStoragePlan(
  roots: readonly string[],
  mode: "dry-run" | "execute" = "dry-run",
): DistributedStoragePlan {
  const existingRoots = roots.map((root) => resolve(root)).filter((root) => existsSync(root) && statSync(root).isDirectory());
  const byKey = new Map<string, ScannedAssetFile>();
  const excludedRedundant = new Map<string, number>();

  for (const root of existingRoots) {
    for (const absolutePath of walkFiles(root)) {
      const key = relative(root, absolutePath).split(sep).join("/");
      if (!key || key === ".assetsignore" || key.endsWith(".br") || key.endsWith(".gz")) {
        continue;
      }
      if (byKey.has(key) || excludedRedundant.has(key)) continue;
      const bytes = statSync(absolutePath).size;
      if (isRedundantI18nNamespaceKey(key)) {
        excludedRedundant.set(key, bytes);
        continue;
      }
      byKey.set(key, {
        absolutePath,
        key,
        bytes,
        sourceRoot: root,
        contentType: inferContentType(key),
        cacheControl: inferCacheControl(key),
      });
    }
  }

  const assignments: Record<AssetOriginLane, ScannedAssetFile[]> = {
    "static-assets": [],
    "r2-primary": [],
    "b2-origin": [],
    "open-cdn-origin": [],
    "imagekit-origin": [],
  };

  const sortedFiles = [...byKey.values()].sort((a, b) => a.key.localeCompare(b.key));
  for (const file of sortedFiles) {
    const lane = classifyAssetStorageLane(file.key, file.bytes);
    assignments[lane].push(file);
  }

  const summaries: LaneQuotaSummary[] = [
    summarizeLane("static-assets", assignments["static-assets"]),
    summarizeLane("r2-primary", assignments["r2-primary"]),
    summarizeLane("b2-origin", assignments["b2-origin"]),
    summarizeLane("open-cdn-origin", assignments["open-cdn-origin"]),
    summarizeLane("imagekit-origin", assignments["imagekit-origin"]),
  ];

  const excludedRedundantI18nBytes = [...excludedRedundant.values()].reduce((sum, size) => sum + size, 0);
  const totalBytes = sortedFiles.reduce((sum, file) => sum + file.bytes, 0);

  return {
    generatedAt: new Date().toISOString(),
    mode,
    rootsScanned: existingRoots,
    excludedRedundantI18nFiles: excludedRedundant.size,
    excludedRedundantI18nBytes,
    totalFiles: sortedFiles.length,
    totalBytes,
    assignments,
    summaries,
  };
}

function sha256Hex(value: string | Uint8Array): string {
  return createHash("sha256").update(value).digest("hex");
}

function hmacSha256(key: string | Buffer, data: string): Buffer {
  return createHmac("sha256", key).update(data, "utf8").digest();
}

function encodeRfc3986Segment(segment: string): string {
  return encodeURIComponent(segment).replace(/[!'()*]/gu, (char) =>
    `%${char.charCodeAt(0).toString(16).toUpperCase()}`);
}

export function encodeS3CanonicalPath(bucket: string, key: string): string {
  const cleanKey = key.replace(/^\/+/u, "");
  const segments = [bucket, ...cleanKey.split("/").filter((seg) => seg.length > 0)];
  return `/${segments.map(encodeRfc3986Segment).join("/")}`;
}

export function formatAmzDate(date: Date): { readonly amzDate: string; readonly dateStamp: string } {
  const iso = date.toISOString().replace(/[:-]|\.\d{3}/gu, "");
  return {
    amzDate: iso,
    dateStamp: iso.slice(0, 8),
  };
}

export function signAwsV4Request(input: {
  readonly method: string;
  readonly host: string;
  readonly region: string;
  readonly canonicalUri: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly payloadSha256: string;
  readonly accessKeyId: string;
  readonly secretAccessKey: string;
  readonly timestamp?: Date;
}): AwsV4SignedHeaders {
  const { amzDate, dateStamp } = formatAmzDate(input.timestamp ?? new Date());
  const normalizedHeaders = new Map<string, string>();
  normalizedHeaders.set("host", input.host.trim().toLowerCase());
  normalizedHeaders.set("x-amz-content-sha256", input.payloadSha256);
  normalizedHeaders.set("x-amz-date", amzDate);

  for (const [name, value] of Object.entries(input.headers)) {
    const key = name.trim().toLowerCase();
    if (!key) continue;
    normalizedHeaders.set(key, value.trim().replace(/\s+/gu, " "));
  }

  const sortedNames = [...normalizedHeaders.keys()].sort();
  const canonicalHeaders = sortedNames.map((name) => `${name}:${normalizedHeaders.get(name)}\n`).join("");
  const signedHeaders = sortedNames.join(";");
  const canonicalRequest = [
    input.method.toUpperCase(),
    input.canonicalUri,
    "",
    canonicalHeaders,
    signedHeaders,
    input.payloadSha256,
  ].join("\n");

  const credentialScope = `${dateStamp}/${input.region}/s3/aws4_request`;
  const stringToSign = [
    "AWS4-HMAC-SHA256",
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join("\n");

  const dateKey = hmacSha256(`AWS4${input.secretAccessKey}`, dateStamp);
  const regionKey = hmacSha256(dateKey, input.region);
  const serviceKey = hmacSha256(regionKey, "s3");
  const signingKey = hmacSha256(serviceKey, "aws4_request");
  const signature = createHmac("sha256", signingKey).update(stringToSign, "utf8").digest("hex");

  return {
    authorization: `AWS4-HMAC-SHA256 Credential=${input.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
    amzDate,
    contentSha256: input.payloadSha256,
    host: normalizedHeaders.get("host")!,
  };
}

export function assertB2StorageHardCap(
  totalBytes: number,
  hardCapBytes = B2_FREE_HARD_CAP_BYTES,
): void {
  if (!Number.isFinite(totalBytes) || totalBytes < 0) {
    throw new Error("유효하지 않은 Backblaze B2 용량 합계입니다.");
  }
  if (totalBytes > hardCapBytes) {
    throw new Error(
      `Backblaze B2 무료 한도 안전 상한(${hardCapBytes.toLocaleString("en-US")} B)을 초과합니다: ${totalBytes.toLocaleString("en-US")} B. 업로드를 중단합니다.`,
    );
  }
}

export function validateB2ConfigFromEnv(
  env: Readonly<Record<string, string | undefined>>,
  hardCapBytes = B2_FREE_HARD_CAP_BYTES,
): B2S3Config {
  const endpointRaw = env.B2_S3_ENDPOINT?.trim();
  const region = env.B2_S3_REGION?.trim();
  const bucket = env.B2_BUCKET_NAME?.trim();
  const keyId = env.B2_KEY_ID?.trim();
  const applicationKey = env.B2_APPLICATION_KEY?.trim();

  const missing: string[] = [];
  if (!endpointRaw) missing.push("B2_S3_ENDPOINT");
  if (!region) missing.push("B2_S3_REGION");
  if (!bucket) missing.push("B2_BUCKET_NAME");
  if (!keyId) missing.push("B2_KEY_ID");
  if (!applicationKey) missing.push("B2_APPLICATION_KEY");
  if (missing.length > 0) {
    throw new Error(`Backblaze B2 업로드 필수 환경변수가 비어 있습니다: ${missing.join(", ")}`);
  }

  const validated = validateExternalAssetOrigin(endpointRaw, "https://www.toonstudio.cloud");
  if (!validated || validated.basePath !== "") {
    throw new Error("B2_S3_ENDPOINT는 경로·자격증명이 없는 유효한 HTTPS 오리진이어야 합니다.");
  }
  if (!/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/u.test(bucket!)) {
    throw new Error("B2_BUCKET_NAME 형식이 올바르지 않습니다.");
  }
  const url = new URL(validated.origin);
  return {
    endpoint: validated.origin,
    host: url.host,
    region: region!,
    bucket: bucket!,
    keyId: keyId!,
    applicationKey: applicationKey!,
    hardCapBytes,
  };
}

async function computeFileSha256(filePath: string): Promise<string> {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(filePath, { highWaterMark: 256 * 1024 })) {
    hash.update(chunk as Buffer);
  }
  return hash.digest("hex");
}

export async function putObjectToB2S3(input: {
  readonly config: B2S3Config;
  readonly key: string;
  readonly body: Uint8Array;
  readonly contentType: string;
  readonly cacheControl: string;
  readonly fetcher?: typeof globalThis.fetch;
  readonly timestamp?: Date;
}): Promise<{ readonly status: number; readonly etag: string | null }> {
  const pathname = `/${input.key.replace(/^\/+/u, "")}`;
  const descriptor = cloudflareLargeAssetDescriptor(pathname);
  if (isPrivateOrSameOriginOnlyAssetPath(pathname, descriptor)) {
    throw new Error(`비공개 또는 동일 출처 전용 경로는 Backblaze B2에 업로드할 수 없습니다: ${input.key}`);
  }
  const canonicalUri = encodeS3CanonicalPath(input.config.bucket, input.key);
  const contentSha256 = sha256Hex(input.body);
  const extraHeaders = {
    "content-type": input.contentType,
    "cache-control": input.cacheControl,
  };
  const signed = signAwsV4Request({
    method: "PUT",
    host: input.config.host,
    region: input.config.region,
    canonicalUri,
    headers: extraHeaders,
    payloadSha256: contentSha256,
    accessKeyId: input.config.keyId,
    secretAccessKey: input.config.applicationKey,
    timestamp: input.timestamp,
  });

  const fetcher = input.fetcher ?? globalThis.fetch;
  const response = await fetcher(`${input.config.endpoint}${canonicalUri}`, {
    method: "PUT",
    headers: {
      ...extraHeaders,
      "x-amz-date": signed.amzDate,
      "x-amz-content-sha256": signed.contentSha256,
      authorization: signed.authorization,
    },
    body: Buffer.from(input.body),
  });
  if (!response.ok) {
    throw new Error(`Backblaze B2 PUT 실패 (${response.status}): ${input.key}`);
  }
  return {
    status: response.status,
    etag: response.headers.get("etag"),
  };
}

export async function executeB2LaneUpload(
  plan: DistributedStoragePlan,
  env: Readonly<Record<string, string | undefined>>,
  fetcher: typeof globalThis.fetch = globalThis.fetch,
): Promise<{ readonly uploadedCount: number; readonly uploadedBytes: number }> {
  const config = validateB2ConfigFromEnv(env);
  const targets = plan.assignments["b2-origin"];
  const totalBytes = targets.reduce((sum, file) => sum + file.bytes, 0);
  assertB2StorageHardCap(totalBytes, config.hardCapBytes);

  let uploadedCount = 0;
  let uploadedBytes = 0;
  for (const file of targets) {
    const pathname = `/${file.key}`;
    if (isPrivateOrSameOriginOnlyAssetPath(pathname, cloudflareLargeAssetDescriptor(pathname))) {
      throw new Error(`보호 경로가 B2 업로드 대상에 포함되었습니다: ${file.key}`);
    }
    const body = new Uint8Array(await readFile(file.absolutePath));
    const expectedSha = await computeFileSha256(file.absolutePath);
    if (sha256Hex(body) !== expectedSha) {
      throw new Error(`업로드 중 파일 무결성 검증 실패: ${file.key}`);
    }
    await putObjectToB2S3({
      config,
      key: file.key,
      body,
      contentType: file.contentType,
      cacheControl: file.cacheControl,
      fetcher,
    });
    uploadedCount += 1;
    uploadedBytes += file.bytes;
  }
  return { uploadedCount, uploadedBytes };
}

interface CliArgs {
  readonly mode: "dry-run" | "execute";
  readonly lane: AssetOriginLane | null;
  readonly roots: readonly string[];
  readonly reportPath: string | null;
  readonly json: boolean;
  readonly help: boolean;
}

export function parseCliArgs(argv: readonly string[]): CliArgs {
  let mode: "dry-run" | "execute" = "dry-run";
  let lane: AssetOriginLane | null = null;
  const roots: string[] = [];
  let reportPath: string | null = null;
  let json = false;
  let help = false;

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]!;
    if (arg === "--help" || arg === "-h") {
      help = true;
    } else if (arg === "--execute") {
      mode = "execute";
    } else if (arg === "--dry-run") {
      mode = "dry-run";
    } else if (arg === "--json") {
      json = true;
    } else if (arg === "--lane") {
      const value = argv[index + 1];
      if (!value) throw new Error("--lane 값이 필요합니다.");
      lane = value as AssetOriginLane;
      index += 1;
    } else if (arg.startsWith("--lane=")) {
      lane = arg.slice("--lane=".length) as AssetOriginLane;
    } else if (arg === "--root") {
      const value = argv[index + 1];
      if (!value) throw new Error("--root 값이 필요합니다.");
      roots.push(value);
      index += 1;
    } else if (arg.startsWith("--root=")) {
      roots.push(arg.slice("--root=".length));
    } else if (arg === "--report") {
      const value = argv[index + 1];
      if (!value) throw new Error("--report 값이 필요합니다.");
      reportPath = value;
      index += 1;
    } else if (arg.startsWith("--report=")) {
      reportPath = arg.slice("--report=".length);
    } else {
      throw new Error(`알 수 없는 옵션입니다: ${arg}`);
    }
  }

  return {
    mode,
    lane,
    roots: roots.length > 0 ? roots : ["dist", "apps/web/public"],
    reportPath,
    json,
    help,
  };
}

function formatBytes(bytes: number): string {
  if (bytes >= 1_000_000_000) return `${(bytes / 1_000_000_000).toFixed(2)} GB`;
  if (bytes >= 1_000_000) return `${(bytes / 1_000_000).toFixed(2)} MB`;
  if (bytes >= 1_000) return `${(bytes / 1_000).toFixed(1)} KB`;
  return `${bytes} B`;
}

function printPlanSummary(plan: DistributedStoragePlan): void {
  console.log(`분산 스토리지 레인 계획 (${plan.mode})`);
  console.log(`- 스캔 루트: ${plan.rootsScanned.join(", ") || "(없음)"}`);
  console.log(`- 중복 i18n 제외: ${plan.excludedRedundantI18nFiles.toLocaleString("en-US")}개 (${formatBytes(plan.excludedRedundantI18nBytes)})`);
  console.log(`- 전체 대상: ${plan.totalFiles.toLocaleString("en-US")}개 (${formatBytes(plan.totalBytes)})`);
  for (const item of plan.summaries) {
    const pct = (item.utilizationRatio * 100).toFixed(1);
    const capLabel = item.fileLimit !== null
      ? `파일 여유 ${item.fileHeadroom}`
      : `용량 여유 ${formatBytes(item.headroomBytes)}`;
    console.log(
      `  • ${item.lane}: ${item.fileCount.toLocaleString("en-US")}개 / ${formatBytes(item.totalBytes)} (${pct}%, ${capLabel}${item.overHardCap ? ", 상한 초과" : ""})`,
    );
  }
}

async function main(): Promise<void> {
  const args = parseCliArgs(process.argv.slice(2));
  if (args.help) {
    console.log([
      "사용법: tsx scripts/sync-distributed-storage-lanes.mts [--dry-run | --execute --lane b2-origin]",
      "       [--root <dir>]... [--report <path>] [--json]",
      "기본값은 읽기 전용 --dry-run입니다. --execute는 b2-origin 및 B2 환경변수가 있을 때만 동작합니다.",
    ].join("\n"));
    return;
  }

  const plan = buildDistributedStoragePlan(args.roots, args.mode);
  const serializableReport = {
    generatedAt: plan.generatedAt,
    mode: plan.mode,
    rootsScanned: plan.rootsScanned,
    excludedRedundantI18nFiles: plan.excludedRedundantI18nFiles,
    excludedRedundantI18nBytes: plan.excludedRedundantI18nBytes,
    totalFiles: plan.totalFiles,
    totalBytes: plan.totalBytes,
    summaries: plan.summaries,
  };

  if (args.reportPath) {
    const outPath = resolve(args.reportPath);
    mkdirSync(dirname(outPath), { recursive: true });
    writeFileSync(outPath, `${JSON.stringify(serializableReport, null, 2)}\n`, "utf8");
  }

  if (args.mode === "execute") {
    if (args.lane !== "b2-origin") {
      throw new Error("--execute 모드는 현재 --lane b2-origin만 지원합니다.");
    }
    const result = await executeB2LaneUpload(plan, process.env);
    console.log(
      `Backblaze B2 업로드 완료: ${result.uploadedCount.toLocaleString("en-US")}개 (${formatBytes(result.uploadedBytes)})`,
    );
    return;
  }

  if (args.json) {
    console.log(JSON.stringify(serializableReport, null, 2));
  } else {
    printPlanSummary(plan);
  }
}

const invokedPath = process.argv[1] ? resolve(process.argv[1]) : null;
if (invokedPath === fileURLToPath(import.meta.url)) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
