import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { isIP } from "node:net";
import path from "node:path";

export type ManifestEntry = {
  name?: unknown;
  filename?: unknown;
  category?: unknown;
  subtype?: unknown;
  seed?: unknown;
  path?: unknown;
};

export type AssetKind = "image" | "vrm" | "background3d";
export type AssetTypeFlag = "auto" | AssetKind;

export type UploadPlanItem = {
  path: string;
  sourcePath: string;
  name: string;
  category: string;
  subtype?: string;
  seed?: number;
};

export const DEFAULT_UPLOAD_REQUEST_TIMEOUT_MS = 120_000;
export const MAX_UPLOAD_RESPONSE_BYTES = 1024 * 1024;

export function boundedInteger(value: unknown, minimum: number, maximum: number, label: string): number {
  const parsed = typeof value === "number" ? value : typeof value === "string" && /^\d+$/u.test(value) ? Number(value) : NaN;
  if (!Number.isSafeInteger(parsed) || parsed < minimum || parsed > maximum) {
    throw new Error(`${label} must be an integer from ${minimum} to ${maximum}`);
  }
  return parsed;
}

export function normalizeUploadBaseUrl(value: string): string {
  // Never echo a rejected URL: it can contain credentials or a signed query string.
  if (typeof value !== "string" || value.length > 2048 || /[\s\\?#]/u.test(value)
    || Array.from(value).some((character) => character.charCodeAt(0) <= 32 || character.charCodeAt(0) === 127)) {
    throw new Error("Invalid upload API base URL");
  }
  let url: URL;
  try { url = new URL(value); } catch { throw new Error("Invalid upload API base URL"); }
  const localHttp = url.protocol === "http:" && (url.hostname === "localhost" || url.hostname === "[::1]" || (isIP(url.hostname) === 4 && url.hostname.startsWith("127.")));
  if ((url.protocol !== "https:" && !localHttp) || url.username || url.password || url.search || url.hash) {
    throw new Error("Upload API requires HTTPS (HTTP is allowed only for loopback), without URL credentials/query/fragment");
  }
  return url.href.replace(/\/+$/u, "");
}

export function uploadApiUrl(baseUrl: string, route: string): string {
  const base = normalizeUploadBaseUrl(baseUrl);
  if (!route.startsWith("/") || route.startsWith("//") || /[\s\\#]/u.test(route)) throw new Error("Invalid upload API route");
  try {
    for (const segment of route.split("?")[0]!.split("/")) {
      const decoded = decodeURIComponent(segment);
      if (decoded === "." || decoded === ".." || decoded.includes("/") || decoded.includes("\\")) throw new Error("unsafe segment");
    }
  } catch { throw new Error("Invalid upload API route"); }
  const url = new URL(base + route);
  const prefix = new URL(base).pathname.replace(/\/+$/u, "") + "/";
  if (url.origin !== new URL(base).origin || !url.pathname.startsWith(prefix)) throw new Error("Upload API route leaves configured base");
  return url.href;
}

export async function loadManifest(manifestPath: string): Promise<UploadPlanItem[]> {
  const manifestDirectory = path.dirname(path.resolve(manifestPath));
  const raw = JSON.parse(await readFile(manifestPath, "utf8"));
  if (!Array.isArray(raw)) {
    throw new Error("Manifest must be an array");
  }
  return raw.map((entry: ManifestEntry, index: number): UploadPlanItem => {
    if (typeof entry?.path !== "string") {
      throw new Error(`Manifest entry at index ${index} does not have a valid path`);
    }
    const category = typeof entry.category === "string" ? entry.category : "unclassified";
    const name =
      typeof entry.name === "string" && entry.name.length > 0
        ? entry.name
        : path.parse(entry.path).name || `asset-${index + 1}`;
    const sourcePath = entry.path;
    return {
      path: path.isAbsolute(sourcePath)
        ? sourcePath
        : path.resolve(manifestDirectory, sourcePath),
      sourcePath,
      name,
      category,
      subtype: typeof entry.subtype === "string" ? entry.subtype : undefined,
      seed: typeof entry.seed === "number" ? entry.seed : undefined,
    };
  });
}

function canonicalizeAssetId(input: string): string {
  const ascii = input
    .normalize("NFKD")
    .replace(/[\u0300-\u036F]/gu, "")
    .replace(/[^a-zA-Z0-9_.-]+/gu, "-");
  return ascii
    .replace(/-+/gu, "-")
    .replace(/^[-._]+|[-._]+$/gu, "")
    .slice(0, 150);
}

export function buildAssetId(plan: UploadPlanItem, index: number, used: Set<string>): string {
  const categoryPart = canonicalizeAssetId(plan.category || "asset").toLowerCase();
  const raw = canonicalizeAssetId(`${plan.name || plan.sourcePath}`).toLowerCase();
  const suffix = plan.seed != null ? `seed-${plan.seed}` : `idx-${index + 1}`;
  let candidate = `${categoryPart}-${raw}-${suffix}`;
  candidate = candidate.replace(/--+/gu, "-").replace(/^[-._]+|[-._]+$/gu, "");
  candidate = candidate || `asset-${index + 1}`;
  if (candidate.length > 120) {
    candidate = candidate.slice(0, 120);
  }
  const baseCandidate = candidate;
  const hash = createHash("sha256").update(plan.path + index).digest("hex").slice(0, 6);
  let collision = 0;
  while (used.has(candidate)) {
    collision += 1;
    // Appending the same hash repeatedly stops making progress at the length cap.
    const tail = `-${hash}${collision === 1 ? "" : `-${collision}`}`;
    candidate = baseCandidate.slice(0, 120 - tail.length) + tail;
  }
  used.add(candidate);
  return candidate;
}

const TEXT_DECODER = new TextDecoder("utf-8", { fatal: true });
const MAX_VRM_JSON_BYTES = 16 * 1024 * 1024;

/** Bounded GLB container probe, not a full glTF/VRM conformance validator. */
export function detectVrmModelFromGlb(bytes: Uint8Array): boolean {
  if (bytes.length < 24) return false;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(0, true) !== 0x46546c67 || view.getUint32(4, true) !== 2
    || view.getUint32(8, true) !== bytes.length) return false;
  // GLB: 12-byte file header + 8-byte chunk header, JSON type at 16, JSON data at 20.
  const jsonChunkLength = view.getUint32(12, true);
  if (!jsonChunkLength || jsonChunkLength % 4 || jsonChunkLength > MAX_VRM_JSON_BYTES
    || view.getUint32(16, true) !== 0x4e4f534a) return false;
  const jsonEnd = 20 + jsonChunkLength;
  if (jsonEnd > bytes.length) return false;
  let offset = jsonEnd;
  while (offset < bytes.length) {
    if (offset + 8 > bytes.length) return false;
    const length = view.getUint32(offset, true);
    const type = view.getUint32(offset + 4, true);
    if (length % 4 || offset + 8 + length > bytes.length || type === 0x4e4f534a) return false;
    if (type === 0x004e4942 && offset !== jsonEnd) return false;
    offset += 8 + length;
  }

  let doc: unknown;
  try {
    doc = JSON.parse(TEXT_DECODER.decode(bytes.subarray(20, jsonEnd)));
  } catch {
    return false;
  }
  if (!(doc && typeof doc === "object") || Array.isArray(doc)) return false;

  const asset = (doc as { asset?: unknown }).asset;
  const assetVersion =
    asset && typeof asset === "object" ? (asset as { version?: unknown }).version : undefined;
  if (assetVersion !== "2.0") return false;

  const extensionsUsed = Array.isArray((doc as { extensionsUsed?: unknown }).extensionsUsed)
    ? (doc as { extensionsUsed: unknown[] }).extensionsUsed.filter((entry) => typeof entry === "string")
    : [];
  const extensions = (doc as { extensions?: unknown }).extensions;
  const hasExtensions =
    extensionsUsed.includes("VRM") ||
    extensionsUsed.includes("VRMC_vrm") ||
    (typeof extensions === "object" && extensions !== null && (
      Object.hasOwn(extensions as Record<string, unknown>, "VRM") ||
      Object.hasOwn(extensions as Record<string, unknown>, "VRMC_vrm")
    ));
  return hasExtensions;
}

export function resolveAssetKind(plan: UploadPlanItem, override: AssetTypeFlag, bytes: Uint8Array, detect: boolean): AssetKind {
  // An explicit CLI override must not be silently defeated by generated manifest metadata.
  if (override !== "auto") return override;
  const declaredKind = plan.subtype;
  if (declaredKind === "image" || declaredKind === "vrm") return declaredKind;
  const extension = path.extname(plan.path).toLowerCase();
  if (extension === ".vrm" || (extension === ".glb" && detect && detectVrmModelFromGlb(bytes))) return "vrm";
  if (declaredKind === "background3d") return declaredKind;
  if ([".png", ".jpg", ".jpeg", ".webp", ".gif", ".bmp", ".tif", ".tiff"].includes(extension)) return "image";
  return "background3d";
}

function createDescriptor(assetId: string, kind: AssetKind): string {
  const descriptor = {
    version: 1,
    element: {
      id: assetId,
      type: kind,
      x: 0,
      y: 0,
      width: 1024,
      height: 1024,
      rotation: 0,
    },
  };
  return JSON.stringify(descriptor);
}

export function makeFormData(fileBytes: Uint8Array, filename: string, kind: AssetKind, assetId: string): FormData {
  const formData = new FormData();
  const mime = kind === "image" ? "application/octet-stream" : "model/gltf-binary";
  // A pooled Buffer's .buffer can contain unrelated bytes before and after the file view.
  // Copy only the supplied view; Blob then snapshots that exact byte range.
  const blob = new Blob([Uint8Array.from(fileBytes)], { type: mime });
  formData.append("file", blob, filename);
  formData.append("elementType", kind);
  formData.append("descriptor", createDescriptor(assetId, kind));
  return formData;
}

export function parseApiError(response: Response): string {
  // Server diagnostics can echo session tokens/cookies or signed URLs. Do not print verbatim remote diagnostic bodies.
  return `HTTP ${response.status}`;
}

/** Fetch and consume a bounded response under one deadline. Never follow redirects or retry writes. */
export async function requestUploadApi(
  baseUrl: string,
  route: string,
  options: RequestInit,
  headers: Record<string, string>,
  timeoutMs = DEFAULT_UPLOAD_REQUEST_TIMEOUT_MS
): Promise<Response> {
  boundedInteger(timeoutMs, 100, 600_000, "request-timeout-ms");
  const url = uploadApiUrl(baseUrl, route);
  const controller = new AbortController();
  const signal = options.signal ? AbortSignal.any([options.signal, controller.signal]) : controller.signal;
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  timer.unref();
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  // Only locally selected diagnostics cross this boundary; fetch errors can contain secrets.
  let publicFailure = "Upload API transport failed; server outcome may be unknown";
  try {
    const requestHeaders = new Headers(options.headers);
    for (const [name, value] of Object.entries(headers)) {
      if (/[\r\n]/u.test(name) || /[\r\n]/u.test(value)) throw new Error("Invalid upload authentication header");
      requestHeaders.set(name, value);
    }
    requestHeaders.set("accept", "application/json");
    const response = await fetch(url, { ...options, headers: requestHeaders, redirect: "manual", signal });
    reader = response.body?.getReader();
    if (response.status >= 300 && response.status < 400) {
      publicFailure = "Upload API redirect refused";
      throw new Error(publicFailure);
    }
    const advertised = response.headers.get("content-length");
    if (advertised !== null && (!/^\d+$/u.test(advertised) || Number(advertised) > MAX_UPLOAD_RESPONSE_BYTES)) {
      publicFailure = "Upload API response exceeds byte limit";
      throw new Error(publicFailure);
    }
    // The actual decoded stream is authoritative; Content-Length can be absent or compressed.
    const chunks: Uint8Array[] = [];
    let total = 0;
    if (reader) {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > MAX_UPLOAD_RESPONSE_BYTES) {
          publicFailure = "Upload API response exceeds byte limit";
          throw new Error(publicFailure);
        }
        chunks.push(value);
      }
    }
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
    // Consumers get only an already-drained snapshot, so even ignored GET bodies release connections.
    return new Response([204, 205, 304].includes(response.status) ? null : bytes, {
      status: response.status, statusText: "", headers: response.headers,
    });
  } catch {
    // Deliberately omit the catch binding/cause: even nested causes or message getters from
    // fetch/Headers/readers may expose authentication values. Preserve only local diagnostics.
    if (controller.signal.aborted) throw new Error("Upload API request timed out (including response body); server outcome may be unknown");
    if (options.signal?.aborted) throw new Error("Upload API request cancelled; server outcome may be unknown");
    throw new Error(publicFailure);
  } finally {
    clearTimeout(timer);
    controller.abort();
    if (reader) { await reader.cancel().catch(() => undefined); reader.releaseLock(); }
  }
}

export async function apiObject(response: Response): Promise<Record<string, unknown>> {
  try {
    const value: unknown = JSON.parse(await response.text());
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("not an object");
    return value as Record<string, unknown>;
  } catch {
    throw new Error("Upload API returned invalid JSON object; server outcome may be unknown");
  }
}

export async function hasExistingAsset(
  baseUrl: string,
  headers: Record<string, string>,
  workId: string,
  assetId: string,
  kind: AssetKind,
  timeoutMs = DEFAULT_UPLOAD_REQUEST_TIMEOUT_MS
): Promise<boolean> {
  const res = await requestUploadApi(baseUrl, `/api/creator/works/${encodeURIComponent(workId)}/assets/${encodeURIComponent(assetId)}?elementType=${encodeURIComponent(kind)}`, {
    method: "GET",
  }, headers, timeoutMs);
  if (res.ok) return true;
  if (res.status === 404) return false;
  // Auth, throttling and server errors are not evidence that an asset is absent.
  throw new Error(`기존 에셋 조회 실패 (${res.status}): ${parseApiError(res)}`);
}
