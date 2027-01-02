import type { z } from "zod";
import { isStandardBase64 } from "@/shared/lib/standard-base64";
import { canonicalJson, childPointer, isRecord } from "../archive/studio-project-archive-canonical-json";
import { studioProjectArchiveReferenceMode as documentReferenceMode } from "../project-archive-dependencies";
import type { StudioPackageArchiveSource } from "../../studio-package-archive";
import {
  STUDIO_PROJECT_ARCHIVE_VERSION,
  compareKinds,
  compareReferences,
  fail,
  fatalTextDecoder,
  studioProjectArchiveAssetSha256,
  type BuildContext,
  type MutableAttachment,
  type StudioProjectArchiveAttachmentKind,
  type StudioProjectArchiveDiagnosticCode,
  type StudioProjectArchiveDocumentReference,
  type StudioProjectArchiveLimits,
  type StudioProjectArchiveManifest,
  type StudioProjectArchiveManifestAttachment,
} from "./archive-contract";

/** JSON.parse output has no cycles; check it iteratively before any recursive canonical traversal. */
export function assertDecodedProjectWithinLimits(
  value: unknown,
  limits: StudioProjectArchiveLimits
): void {
  const pending: Array<{ readonly value: unknown; readonly depth: number }> = [{ value, depth: 0 }];
  let nodes = 1;
  while (pending.length > 0) {
    const current = pending.pop();
    if (!current) break;
    if (current.depth > limits.maxDepth) {
      fail("PROJECT_SIZE_LIMIT", "jsonDepthExceeded");
    }
    const children = Array.isArray(current.value)
      ? current.value
      : isRecord(current.value)
        ? Object.values(current.value)
        : [];
    if (children.length > 0 && current.depth >= limits.maxDepth) {
      fail("PROJECT_SIZE_LIMIT", "jsonDepthExceeded");
    }
    for (const child of children) {
      nodes += 1;
      if (nodes > limits.maxJsonNodes) {
        fail("PROJECT_SIZE_LIMIT", "jsonNodeCountExceeded");
      }
      pending.push({ value: child, depth: current.depth + 1 });
    }
  }
}

export async function sha256Bytes(bytes: Uint8Array): Promise<string> {
  if (!globalThis.crypto?.subtle) {
    fail("ARCHIVE_INVALID", "sha256Unavailable");
  }
  const digestInput = bytes.byteOffset === 0
    && bytes.buffer instanceof ArrayBuffer
    && bytes.byteLength === bytes.buffer.byteLength
    ? bytes.buffer
    : (() => {
        const copy = new Uint8Array(bytes.byteLength);
        copy.set(bytes);
        return copy.buffer;
      })();
  const digest = await globalThis.crypto.subtle.digest("SHA-256", digestInput);
  return [...new Uint8Array(digest)].map((item) => item.toString(16).padStart(2, "0")).join("");
}

export function decodeUtf8(
  bytes: Uint8Array,
  code: StudioProjectArchiveDiagnosticCode,
  variant: string
): string {
  try {
    return fatalTextDecoder.decode(bytes);
  } catch {
    fail(code, variant);
  }
}

export function decodeBase64(value: string): Uint8Array {
  if (value.length === 0 || !isStandardBase64(value)) {
    fail("MIME_SIGNATURE_MISMATCH", "rasterDataUrlBase64Invalid");
  }
  let binary: string;
  try {
    binary = globalThis.atob(value);
  } catch {
    fail("MIME_SIGNATURE_MISMATCH", "rasterDataUrlParseFailed");
  }
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

export function bytesToBase64(bytes: Uint8Array): string {
  const chunks: string[] = [];
  const chunkSize = 32_768;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    chunks.push(String.fromCharCode(...bytes.subarray(offset, offset + chunkSize)));
  }
  return globalThis.btoa(chunks.join(""));
}

export function referenceUsage(pointer: string): "raster" | "mask" | "reference" {
  const tail = pointer.split("/").at(-1)?.replace(/~1/gu, "/").replace(/~0/gu, "~").toLowerCase() ?? "";
  if (tail.includes("mask")) return "mask";
  if (tail.includes("reference") || tail.includes("thumbnail")) return "reference";
  return "raster";
}

export function sourceToBlob(source: StudioPackageArchiveSource, mimeType: string): Blob {
  if (source instanceof Blob) return source.slice(0, source.size, mimeType || source.type);
  if (source instanceof Uint8Array) {
    const copy = source.slice();
    return new Blob([copy.buffer as ArrayBuffer], { type: mimeType });
  }
  if (source instanceof ArrayBuffer) {
    return new Blob([source.slice(0)], { type: mimeType });
  }
  fail("ARCHIVE_INVALID", "unsupportedAttachmentBytes");
}

function decodePointerSegment(value: string): string {
  if (/~(?![01])/u.test(value)) fail("DOCUMENT_REFERENCE_MISSING", "pointerEscapeInvalid");
  return value.replace(/~1/gu, "/").replace(/~0/gu, "~");
}

function pointerSegments(pointer: string): string[] {
  if (!pointer.startsWith("/") || pointer.length > 2_048) {
    fail("DOCUMENT_REFERENCE_MISSING", "pointerInvalid", { pointer });
  }
  return pointer.slice(1).split("/").map(decodePointerSegment);
}

function dangerousPointerSegment(value: string): boolean {
  return value === "__proto__" || value === "prototype" || value === "constructor";
}

export function getPointer(root: unknown, pointer: string): { found: boolean; value?: unknown } {
  let current = root;
  for (const segment of pointerSegments(pointer)) {
    if (dangerousPointerSegment(segment)) return { found: false };
    if (Array.isArray(current)) {
      if (!/^(?:0|[1-9]\d*)$/u.test(segment)) return { found: false };
      const index = Number(segment);
      if (index >= current.length) return { found: false };
      current = current[index];
    } else if (isRecord(current) && Object.prototype.hasOwnProperty.call(current, segment)) {
      current = current[segment];
    } else {
      return { found: false };
    }
  }
  return { found: true, value: current };
}

export function setPointer(root: unknown, pointer: string, value: unknown): boolean {
  const segments = pointerSegments(pointer);
  const final = segments.pop();
  if (!final || dangerousPointerSegment(final)) return false;
  let current = root;
  for (const segment of segments) {
    if (dangerousPointerSegment(segment)) return false;
    if (Array.isArray(current)) {
      if (!/^(?:0|[1-9]\d*)$/u.test(segment)) return false;
      current = current[Number(segment)];
    } else if (isRecord(current) && Object.prototype.hasOwnProperty.call(current, segment)) {
      current = current[segment];
    } else {
      return false;
    }
  }
  if (Array.isArray(current)) {
    if (!/^(?:0|[1-9]\d*)$/u.test(final)) return false;
    const index = Number(final);
    if (index >= current.length) return false;
    current[index] = value;
    return true;
  }
  if (!isRecord(current) || !Object.prototype.hasOwnProperty.call(current, final)) return false;
  current[final] = value;
  return true;
}

export function addDocumentReference(
  context: BuildContext,
  attachment: MutableAttachment,
  reference: StudioProjectArchiveDocumentReference
): void {
  const mode = documentReferenceMode(reference);
  const canonicalReference: StudioProjectArchiveDocumentReference = {
    pointer: reference.pointer,
    usage: reference.usage,
    mode,
  };
  const key = `${reference.pointer}\u0000${reference.usage}\u0000${mode}`;
  if (attachment.references.has(key)) return;
  const existingReference = [...attachment.references.values()].find(
    (candidate) => candidate.pointer === reference.pointer
  );
  if (
    existingReference
    && (
      existingReference.usage !== reference.usage
      || documentReferenceMode(existingReference) !== mode
    )
  ) {
    fail("DOCUMENT_REFERENCE_CONFLICT", "pointerUsageConflict", {
      pointer: reference.pointer,
    });
  }
  context.references += 1;
  if (context.references > context.limits.maxReferences) {
    fail("REFERENCE_LIMIT", "documentReferenceCountExceeded");
  }
  const owner = context.pointerOwners.get(reference.pointer);
  const existingMode = context.pointerModes.get(reference.pointer);
  if (owner && (owner !== attachment.sha256 || existingMode !== mode)) {
    fail("DOCUMENT_REFERENCE_CONFLICT", "pointerAttachmentConflict", {
      pointer: reference.pointer,
    });
  }
  context.pointerOwners.set(reference.pointer, attachment.sha256);
  context.pointerModes.set(reference.pointer, mode);
  attachment.references.set(key, canonicalReference);
}

function collectProjectAssetUris(
  value: unknown,
  pointer: string,
  output: Map<string, string>
): void {
  const sha256 = studioProjectArchiveAssetSha256(value);
  if (sha256) {
    output.set(pointer, sha256);
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => collectProjectAssetUris(item, childPointer(pointer, String(index)), output));
    return;
  }
  if (isRecord(value)) {
    for (const [key, item] of Object.entries(value)) {
      collectProjectAssetUris(item, childPointer(pointer, key), output);
    }
  }
}

export function assertProjectAssetUrisCovered(
  value: unknown,
  pointerOwners: ReadonlyMap<string, string>,
  attachmentHashes: ReadonlySet<string>
): void {
  const projectUris = new Map<string, string>();
  collectProjectAssetUris(value, "", projectUris);
  for (const [pointer, sha256] of projectUris) {
    if (pointerOwners.get(pointer) !== sha256 || !attachmentHashes.has(sha256)) {
      fail("ATTACHMENT_MISSING", "projectAssetUriUnlinked", {
        pointer,
      });
    }
  }
}

function extensionFor(
  mimeType: string,
  kinds: ReadonlySet<StudioProjectArchiveAttachmentKind>
): string {
  if (kinds.has("vrm")) return "vrm";
  const extensions: Record<string, string> = {
    "image/png": "png",
    "application/json": "json",
    "image/vnd.adobe.photoshop": "psd",
    "image/jpeg": "jpg",
    "image/gif": "gif",
    "image/webp": "webp",
    "model/gltf-binary": "glb",
    "model/gltf+json": "gltf",
    "model/obj": "obj",
    "audio/wav": "wav",
    "audio/ogg": "ogg",
    "audio/flac": "flac",
    "audio/mpeg": "mp3",
    "audio/aac": "aac",
    "audio/mp4": "m4a",
    "audio/webm": "webm",
  };
  const extension = extensions[mimeType];
  if (!extension) fail("MIME_MISMATCH", "unsupportedMime");
  return extension;
}

export function canonicalAttachmentMime(attachment: MutableAttachment): string {
  if (attachment.kinds.has("vrm")) return "model/vrm";
  return attachment.detectedMimeType;
}

export function attachmentPath(
  sha256: string,
  mimeType: string,
  kinds: ReadonlySet<StudioProjectArchiveAttachmentKind>
): string {
  return `assets/sha256/${sha256}.${extensionFor(mimeType, kinds)}`;
}

export function manifestMimeAllowed(
  mimeType: string,
  kinds: readonly StudioProjectArchiveAttachmentKind[]
): boolean {
  if (kinds.includes("vrm")) return mimeType === "model/vrm";
  return true;
}

export function finalizeManifestAttachment(
  attachment: MutableAttachment
): StudioProjectArchiveManifestAttachment {
  const mimeType = canonicalAttachmentMime(attachment);
  return {
    path: attachmentPath(attachment.sha256, mimeType, attachment.kinds),
    mimeType,
    byteSize: attachment.byteSize,
    sha256: attachment.sha256,
    kinds: [...attachment.kinds].sort(compareKinds),
    documentReferences: [...attachment.references.values()]
      .map((reference) => ({
        pointer: reference.pointer,
        usage: reference.usage,
        mode: documentReferenceMode(reference),
      }))
      .sort(compareReferences),
  };
}

export function validateCanonicalManifest(
  manifest: StudioProjectArchiveManifest,
  limits: StudioProjectArchiveLimits
): void {
  if (manifest.attachments.length > limits.maxAttachments) {
    fail("ATTACHMENT_COUNT_LIMIT", "manifestAttachmentCountExceeded");
  }
  const paths = new Set<string>();
  const hashes = new Set<string>();
  const pointers = new Map<string, string>();
  const pointerModes = new Map<string, "asset-uri" | "sha256-prefixed">();
  let attachmentBytes = 0;
  let references = 0;
  let previousPath = "";
  for (const attachment of manifest.attachments) {
    if (attachment.path <= previousPath) {
      fail("MANIFEST_INVALID", "attachmentOrderInvalid");
    }
    previousPath = attachment.path;
    if (paths.has(attachment.path) || hashes.has(attachment.sha256)) {
      fail("MANIFEST_INVALID", "attachmentPathDuplicated", { path: attachment.path });
    }
    paths.add(attachment.path);
    hashes.add(attachment.sha256);
    const kindSet = new Set(attachment.kinds);
    if (kindSet.size !== attachment.kinds.length || [...attachment.kinds].sort(compareKinds).join("\0") !== attachment.kinds.join("\0")) {
      fail("MANIFEST_INVALID", "attachmentKindOrderInvalid", { path: attachment.path });
    }
    const expectedPath = attachmentPath(attachment.sha256, attachment.mimeType, kindSet);
    if (attachment.path !== expectedPath) {
      fail("MANIFEST_INVALID", "contentPathMismatch", { path: attachment.path });
    }
    attachmentBytes += attachment.byteSize;
    if (attachment.byteSize > limits.maxAttachmentBytes || attachmentBytes > limits.maxTotalAttachmentBytes) {
      fail("ATTACHMENT_SIZE_LIMIT", "manifestAttachmentTooLarge", { path: attachment.path });
    }
    let previousReference = "";
    for (const reference of attachment.documentReferences) {
      references += 1;
      if (
        (manifest.version === 1 && reference.mode !== undefined)
        || (manifest.version === STUDIO_PROJECT_ARCHIVE_VERSION && reference.mode === undefined)
      ) {
        fail("MANIFEST_INVALID", "referenceModeInvalid", {
          path: attachment.path,
          pointer: reference.pointer,
        });
      }
      if (!kindSet.has(reference.usage)) {
        fail("MANIFEST_INVALID", "referenceUsageUnlinked", {
          path: attachment.path,
          pointer: reference.pointer,
        });
      }
      const mode = documentReferenceMode(reference);
      const key = `${reference.pointer}\u0000${reference.usage}\u0000${mode}`;
      if (key <= previousReference) {
        fail("MANIFEST_INVALID", "referenceOrderInvalid", { path: attachment.path });
      }
      previousReference = key;
      const owner = pointers.get(reference.pointer);
      const existingMode = pointerModes.get(reference.pointer);
      if (owner && (owner !== attachment.sha256 || existingMode !== mode)) {
        fail("DOCUMENT_REFERENCE_CONFLICT", "manifestPointerConflict", {
          pointer: reference.pointer,
        });
      }
      pointers.set(reference.pointer, attachment.sha256);
      pointerModes.set(reference.pointer, mode);
    }
  }
  if (references > limits.maxReferences) fail("REFERENCE_LIMIT", "manifestReferenceCountExceeded");
  if (
    manifest.totals.entryCount !== manifest.attachments.length + 2
    || manifest.totals.attachmentCount !== manifest.attachments.length
    || manifest.totals.attachmentBytes !== attachmentBytes
    || manifest.totals.contentBytes !== manifest.project.byteSize + attachmentBytes
  ) {
    fail("MANIFEST_INVALID", "totalsMismatch");
  }
}

export function parseCanonicalJson<T>(
  bytes: Uint8Array,
  schema: z.ZodType<T>,
  code: StudioProjectArchiveDiagnosticCode,
  label: string
): T {
  let text: string;
  let decoded: unknown;
  try {
    text = fatalTextDecoder.decode(bytes);
    decoded = JSON.parse(text);
  } catch {
    fail(code, "canonicalJsonParseFailed", {}, { label });
  }
  const parsed = schema.safeParse(decoded);
  if (!parsed.success) fail(code, "canonicalSchemaInvalid", {}, { label });
  if (canonicalJson(parsed.data) !== text) {
    fail("CANONICAL_JSON_REQUIRED", "notCanonical", {}, { label });
  }
  return parsed.data;
}
