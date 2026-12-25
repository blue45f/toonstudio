import { isStandardBase64 } from "@/shared/lib/standard-base64";
import { normalizeMimeType } from "../../save-first/studio-project-archive-mime";
import { fail, type StudioProjectArchiveDiagnostic, type StudioProjectArchiveDiagnosticCode, type StudioProjectArchiveLimits } from "./studio-project-archive-primitives";

export const STUDIO_PROJECT_ARCHIVE_ASSET_URI_PREFIX = "toonstudio-asset://sha256/" as const;
const projectedRasterUri = STUDIO_PROJECT_ARCHIVE_ASSET_URI_PREFIX + "0".repeat(64);

/** Match only the formats handled by extractEmbeddedAssets. Header scanning is independent of payload size. */
function inlineRasterHeaderLength(value: string): number | null {
  const header = /^data:([^;,]+);base64,/u.exec(value.slice(0, 64));
  return header && ["image/png", "image/jpeg", "image/gif", "image/webp"].includes(normalizeMimeType(header[1])) ? header[0].length : null;
}

function inlineRasterPayload(value: string, header = inlineRasterHeaderLength(value)): string | null {
  // Legacy fragment strings retain the old JSON bound until their explicit migration.
  return header === null || value.includes("#", header) ? null : value.slice(header);
}

/** Account each candidate's decoded byte size before allocating decoded bytes; duplicates still count as input work. */
function chargeInlineRaster(value: string, pointer: string, context: CanonicalizeContext): boolean {
  const header = inlineRasterHeaderLength(value), budget = context.embeddedRasterBudget;
  if (header === null || !budget) return false;
  const { limits } = context;
  if (value.length - header > Math.ceil(limits.maxAttachmentBytes / 3) * 4 + 4 && value.length > limits.maxProjectBytes) {
    fail("ATTACHMENT_SIZE_LIMIT", "rasterDataUrlTooLarge", { pointer });
  }
  const payload = inlineRasterPayload(value, header);
  if (payload === null) return false;
  const padding = payload.endsWith("==") ? 2 : payload.endsWith("=") ? 1 : 0;
  const bytes = Math.ceil(payload.length * 3 / 4) - padding;
  if (bytes > limits.maxAttachmentBytes) fail("ATTACHMENT_SIZE_LIMIT", "rasterDataUrlTooLarge", { pointer });
  if (bytes > limits.maxTotalAttachmentBytes - budget.bytes) fail("ATTACHMENT_SIZE_LIMIT", "attachmentInputTotalTooLarge", { pointer });
  if (budget.count >= limits.maxAttachments) fail("ATTACHMENT_COUNT_LIMIT", "projectAttachmentCountExceeded", { pointer });
  if (!payload.length || !isStandardBase64(payload)) fail("MIME_SIGNATURE_MISMATCH", "rasterDataUrlBase64Invalid", { pointer });
  budget.bytes += bytes;
  budget.count += 1;
  return true;
}

interface CanonicalizeContext {
  seen: WeakSet<object>;
  diagnostics: StudioProjectArchiveDiagnostic[];
  limits: StudioProjectArchiveLimits;
  nodes: number;
  minimumJsonBytes?: number;
  /** Only live/export inputs can project known raster payloads into bounded future ZIP attachments. */
  embeddedRasterBudget?: { bytes: number; count: number };
}

export function warning(
  diagnostics: StudioProjectArchiveDiagnostic[],
  code: StudioProjectArchiveDiagnosticCode,
  variant: string,
  details: Pick<StudioProjectArchiveDiagnostic, "path" | "pointer"> = {},
  params?: Readonly<Record<string, string>>
): void {
  if (!diagnostics.some((candidate) =>
    candidate.severity === "warning"
    && candidate.code === code
    && candidate.variant === variant
    && JSON.stringify(candidate.params ?? null) === JSON.stringify(params ?? null)
    && candidate.path === details.path
    && candidate.pointer === details.pointer
  )) {
    diagnostics.push({
      severity: "warning",
      code,
      variant,
      ...(params !== undefined ? { params } : {}),
      ...details,
    });
  }
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (!isRecord(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function pointerSegment(value: string): string {
  return value.replace(/~/gu, "~0").replace(/\//gu, "~1");
}

export function childPointer(parent: string, segment: string): string {
  return `${parent}/${pointerSegment(segment)}`;
}

function credentialShapedKey(key: string): boolean {
  const compact = key.replace(/[-_]/gu, "").toLowerCase();
  return compact === "apikey"
    || compact.endsWith("apikey")
    || compact === "authorization"
    || compact === "authorizationcode"
    || compact === "accesstoken"
    || compact === "refreshtoken"
    || compact === "authtoken"
    || compact === "sessiontoken"
    || compact === "idtoken"
    || compact === "bearertoken"
    || compact === "secret"
    || compact === "secretkey"
    || compact === "apisecret"
    || compact === "clientsecret"
    || compact === "webhooksecret"
    || compact === "signingsecret"
    || compact === "providerkey"
    || compact === "privatekey"
    || compact === "password"
    || compact === "rawprompt"
    || compact === "rawrevisedprompt"
    || compact === "prompttext"
    || compact === "revisedprompttext";
}

function addMinimumCanonicalJsonBytes(
  context: CanonicalizeContext,
  amount: number,
  pointer: string
): void {
  const current = context.minimumJsonBytes ?? 0;
  if (!Number.isSafeInteger(amount) || amount < 0 || current > context.limits.maxProjectBytes - amount) {
    fail("PROJECT_SIZE_LIMIT", "jsonSizeExceeded", { pointer });
  }
  context.minimumJsonBytes = current + amount;
}

export function canonicalizeProjectValue(
  value: unknown,
  pointer: string,
  depth: number,
  context: CanonicalizeContext,
  inArray = false
): unknown {
  context.nodes += 1;
  if (context.nodes > context.limits.maxJsonNodes) {
    fail("PROJECT_SIZE_LIMIT", "jsonNodeCountExceeded", { pointer });
  }
  if (depth > context.limits.maxDepth) {
    fail("PROJECT_SIZE_LIMIT", "jsonDepthExceeded", { pointer });
  }
  if (value === null) {
    addMinimumCanonicalJsonBytes(context, 4, pointer);
    return value;
  }
  if (typeof value === "string") {
    const projected = context.embeddedRasterBudget && chargeInlineRaster(value, pointer, context);
    addMinimumCanonicalJsonBytes(context, (projected ? projectedRasterUri.length : value.length) + 2, pointer);
    return value;
  }
  if (typeof value === "boolean") {
    addMinimumCanonicalJsonBytes(context, value ? 4 : 5, pointer);
    return value;
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      fail("PROJECT_INVALID", "nonFiniteNumber", { pointer });
    }
    addMinimumCanonicalJsonBytes(context, String(value).length, pointer);
    return Object.is(value, -0) ? 0 : value;
  }
  if (value === undefined || typeof value === "function" || typeof value === "symbol") {
    return inArray ? null : undefined;
  }
  if (typeof value === "bigint" || !isPlainRecord(value) && !Array.isArray(value)) {
    fail("PROJECT_INVALID", "unserializableValue", { pointer });
  }
  const object = value as object;
  if (context.seen.has(object)) {
    fail("PROJECT_INVALID", "circularReference", { pointer });
  }
  context.seen.add(object);
  try {
    if (Array.isArray(value)) {
      if (depth >= context.limits.maxDepth && value.length > 0) {
        fail("PROJECT_SIZE_LIMIT", "jsonDepthExceeded", { pointer });
      }
      if (context.nodes > context.limits.maxJsonNodes - value.length) {
        fail("PROJECT_SIZE_LIMIT", "jsonNodeCountExceeded", { pointer });
      }
      addMinimumCanonicalJsonBytes(context, 2 + Math.max(0, value.length - 1), pointer);
      return value.map((item, index) =>
        canonicalizeProjectValue(item, childPointer(pointer, String(index)), depth + 1, context, true)
      );
    }
    const output: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
    const keys = Object.keys(value).sort();
    if (depth >= context.limits.maxDepth && keys.length > 0) {
      fail("PROJECT_SIZE_LIMIT", "jsonDepthExceeded", { pointer });
    }
    if (context.nodes > context.limits.maxJsonNodes - keys.length) {
      fail("PROJECT_SIZE_LIMIT", "jsonNodeCountExceeded", { pointer });
    }
    addMinimumCanonicalJsonBytes(context, 2 + Math.max(0, keys.length - 1), pointer);
    for (const key of keys) {
      const nextPointer = childPointer(pointer, key);
      if (credentialShapedKey(key)) {
        warning(context.diagnostics, "PRIVACY_FIELD_REMOVED", "privacyFieldRemoved", { pointer: nextPointer });
        continue;
      }
      addMinimumCanonicalJsonBytes(context, key.length + 3, nextPointer);
      const normalized = canonicalizeProjectValue(value[key], nextPointer, depth + 1, context);
      if (normalized !== undefined) output[key] = normalized;
    }
    return output;
  } finally {
    context.seen.delete(object);
  }
}

export function canonicalJson(value: unknown, projectInlineRasterReferences = false): string {
  const serialize = (candidate: unknown): string => {
    if (candidate === null || typeof candidate === "number" || typeof candidate === "boolean") {
      return JSON.stringify(candidate);
    }
    if (typeof candidate === "string") return JSON.stringify(projectInlineRasterReferences && inlineRasterPayload(candidate) !== null ? projectedRasterUri : candidate);
    if (Array.isArray(candidate)) return `[${candidate.map(serialize).join(",")}]`;
    if (!isRecord(candidate)) fail("CANONICAL_JSON_REQUIRED", "invalidValue");
    return `{${Object.keys(candidate).sort().map((key) => `${JSON.stringify(key)}:${serialize(candidate[key])}`).join(",")}}`;
  };
  return serialize(value);
}

