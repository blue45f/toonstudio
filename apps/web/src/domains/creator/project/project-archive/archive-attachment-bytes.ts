import { childPointer, isRecord, warning } from "../archive/studio-project-archive-canonical-json";
import {
  STUDIO_BG3D_SCENE_DOCUMENT_MAX_BYTES,
  parseStudioBg3dSceneDocument,
} from "../../bg3d/studio-bg3d-scene-document";
import { STUDIO_PSD_SOURCE_MIME, validateStudioPsdSourceBytes } from "../../export/studio-psd-source";
import { audioMimeType, normalizeMimeType, rasterMimeType } from "../../save-first/studio-project-archive-mime";
import {
  assetUri,
  fail,
  fatalTextDecoder,
  type BuildContext,
  type MutableAttachment,
  type StudioProjectArchiveAttachmentInput,
  type StudioProjectArchiveAttachmentKind,
  type StudioProjectArchiveDiagnostic,
} from "./archive-contract";
import {
  addDocumentReference,
  decodeBase64,
  decodeUtf8,
  referenceUsage,
  sha256Bytes,
  sourceToBlob,
} from "./archive-pointer-manifest";

function glbJson(bytes: Uint8Array): Record<string, unknown> | null {
  if (bytes.length < 12 || String.fromCharCode(...bytes.slice(0, 4)) !== "glTF") return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, 12);
  if (view.getUint32(4, true) !== 2 || view.getUint32(8, true) !== bytes.byteLength) return null;
  let offset = 12;
  let document: Record<string, unknown> | null = null;
  let chunkIndex = 0;
  while (offset < bytes.length) {
    if (offset + 8 > bytes.length) return null;
    const chunkView = new DataView(bytes.buffer, bytes.byteOffset + offset, 8);
    const chunkLength = chunkView.getUint32(0, true);
    const chunkType = chunkView.getUint32(4, true);
    const chunkStart = offset + 8;
    const chunkEnd = chunkStart + chunkLength;
    if (chunkLength % 4 !== 0 || chunkEnd > bytes.length) return null;
    if (chunkIndex === 0) {
      if (chunkType !== 0x4e4f_534a) return null;
      try {
        const paddedJsonText = fatalTextDecoder.decode(bytes.subarray(chunkStart, chunkEnd));
        let jsonEnd = paddedJsonText.length;
        while (jsonEnd > 0) {
          const code = paddedJsonText.charCodeAt(jsonEnd - 1);
          if (code !== 0 && code !== 0x20) break;
          jsonEnd -= 1;
        }
        const jsonText = paddedJsonText.slice(0, jsonEnd);
        const parsed: unknown = JSON.parse(jsonText);
        if (!isRecord(parsed) || !isRecord(parsed.asset) || typeof parsed.asset.version !== "string"
          || !/^2(?:\.|$)/u.test(parsed.asset.version)) return null;
        document = parsed;
      } catch {
        return null;
      }
    }
    offset = chunkEnd;
    chunkIndex += 1;
  }
  return offset === bytes.length && chunkIndex > 0 ? document : null;
}

function gltfJson(bytes: Uint8Array): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(fatalTextDecoder.decode(bytes));
    if (!isRecord(parsed) || !isRecord(parsed.asset)) return null;
    const version = parsed.asset.version;
    return typeof version === "string" && /^2(?:\.|$)/u.test(version) ? parsed : null;
  } catch {
    return null;
  }
}

function objTextValid(bytes: Uint8Array): boolean {
  let text: string;
  try {
    text = fatalTextDecoder.decode(bytes);
  } catch {
    return false;
  }
  if (text.includes("\0")) return false;
  return text.split(/\r?\n/gu).some((line) => /^(?:#|o\s|g\s|v\s|vt\s|vn\s|f\s|mtllib\s|usemtl\s)/u.test(line.trim()));
}

function validateDeclaredMime(declared: string, allowed: readonly string[]): void {
  if (!declared || declared === "application/octet-stream") return;
  if (!allowed.includes(declared)) {
    fail("MIME_MISMATCH", "declaredMimeMismatch");
  }
}

function inspectGltfExternalDependencies(
  document: Record<string, unknown>,
  diagnostics: StudioProjectArchiveDiagnostic[]
): void {
  for (const collectionName of ["buffers", "images"] as const) {
    const collection = document[collectionName];
    if (!Array.isArray(collection)) continue;
    for (const candidate of collection) {
      // A nested data URI carries its own bytes. A toonstudio-asset URI is not self-contained
      // until a future glTF resource manifest explicitly binds that hash to an archive attachment.
      if (!isRecord(candidate) || typeof candidate.uri !== "string" || candidate.uri.startsWith("data:")) continue;
      warning(diagnostics, "EXTERNAL_ATTACHMENT_DEPENDENCY", "gltfExternalReference", {}, { collection: collectionName });
    }
  }
}

export function inspectAttachmentBytes(
  bytes: Uint8Array,
  kind: StudioProjectArchiveAttachmentKind,
  declaredMimeType: string,
  diagnostics: StudioProjectArchiveDiagnostic[]
): string {
  if (kind === "bg3d-lt-scene") {
    validateDeclaredMime(declaredMimeType, ["application/json"]);
    const scene = parseStudioBg3dSceneDocument(decodeUtf8(bytes, "MIME_SIGNATURE_MISMATCH", "bg3dSceneReadFailed"));
    if (bytes.byteLength > STUDIO_BG3D_SCENE_DOCUMENT_MAX_BYTES || !scene || scene.version !== 4 || !scene.output.sixPassLt || scene.attachments.length) fail("MIME_SIGNATURE_MISMATCH", "bg3dSceneInvalid");
    return "application/json";
  }
  if (kind === "psd-source") {
    try { validateStudioPsdSourceBytes(bytes); } catch { fail("MIME_SIGNATURE_MISMATCH", "psdSignatureInvalid"); }
    validateDeclaredMime(declaredMimeType, [STUDIO_PSD_SOURCE_MIME]);
    return STUDIO_PSD_SOURCE_MIME;
  }
  if (kind === "raster" || kind === "mask" || kind === "reference") {
    const detected = rasterMimeType(bytes);
    if (!detected) fail("MIME_SIGNATURE_MISMATCH", "rasterSignatureInvalid");
    validateDeclaredMime(declaredMimeType, [detected]);
    return detected;
  }
  if (kind === "vrm" || kind === "glb") {
    const document = glbJson(bytes);
    if (!document) {
      fail("MIME_SIGNATURE_MISMATCH", "modelSignatureInvalid", {}, { kind: kind.toUpperCase() });
    }
    inspectGltfExternalDependencies(document, diagnostics);
    const canonical = kind === "vrm" ? "model/vrm" : "model/gltf-binary";
    validateDeclaredMime(declaredMimeType, [canonical, "model/gltf-binary", "model/vrm"]);
    return canonical;
  }
  if (kind === "gltf") {
    const document = gltfJson(bytes);
    if (!document) fail("MIME_SIGNATURE_MISMATCH", "gltfStructureInvalid");
    validateDeclaredMime(declaredMimeType, ["model/gltf+json", "application/json"]);
    inspectGltfExternalDependencies(document, diagnostics);
    return "model/gltf+json";
  }
  if (kind === "obj") {
    if (!objTextValid(bytes)) fail("MIME_SIGNATURE_MISMATCH", "objStructureInvalid");
    validateDeclaredMime(declaredMimeType, ["model/obj", "text/plain"]);
    const text = decodeUtf8(bytes, "MIME_SIGNATURE_MISMATCH", "objReadFailed");
    if (/^[^\S\n\r\u2028\u2029]*mtllib\s+\S/mu.test(text)) { // 줄 첫머리 공백은 같은 줄만 읽는다(빈 줄 열에서 제곱 시간 방지)
      warning(diagnostics, "EXTERNAL_ATTACHMENT_DEPENDENCY", "objExternalMaterial");
    }
    return "model/obj";
  }
  const detected = audioMimeType(bytes);
  if (!detected) fail("MIME_SIGNATURE_MISMATCH", "audioSignatureInvalid");
  validateDeclaredMime(declaredMimeType, [detected]);
  return detected;
}

function parseRasterDataUrl(
  value: string,
  maxAttachmentBytes: number
): { mimeType: string; bytes: Uint8Array } | null {
  const match = /^data:([^;,]+);base64,([A-Za-z0-9+/=]+)$/u.exec(value);
  if (!match) return null;
  const mimeType = normalizeMimeType(match[1]);
  if (!["image/png", "image/jpeg", "image/gif", "image/webp"].includes(mimeType)) return null;
  if (match[2].length > Math.ceil(maxAttachmentBytes / 3) * 4 + 4) {
    fail("ATTACHMENT_SIZE_LIMIT", "rasterDataUrlTooLarge");
  }
  const bytes = decodeBase64(match[2]);
  const detected = rasterMimeType(bytes);
  if (detected !== mimeType) {
    fail("MIME_SIGNATURE_MISMATCH", "rasterDataUrlMimeMismatch");
  }
  return { mimeType, bytes };
}

export async function addAttachmentCandidate(
  context: BuildContext,
  input: StudioProjectArchiveAttachmentInput
): Promise<MutableAttachment> {
  context.signal?.throwIfAborted();
  context.attachmentCandidates += 1;
  if (context.attachmentCandidates > context.limits.maxAttachments) {
    fail("ATTACHMENT_COUNT_LIMIT", "projectAttachmentCountExceeded");
  }
  const declaredMime = normalizeMimeType(
    input.mimeType || (input.data instanceof Blob ? input.data.type : "")
  );
  const blob = sourceToBlob(input.data, declaredMime);
  if (blob.size <= 0 || blob.size > context.limits.maxAttachmentBytes) {
    fail("ATTACHMENT_SIZE_LIMIT", "singleAttachmentTooLarge");
  }
  context.processedAttachmentBytes += blob.size;
  if (context.processedAttachmentBytes > context.limits.maxTotalAttachmentBytes) {
    fail("ATTACHMENT_SIZE_LIMIT", "attachmentInputTotalTooLarge");
  }
  const bytes = new Uint8Array(await blob.arrayBuffer());
  context.signal?.throwIfAborted();
  if (bytes.byteLength !== blob.size) {
    fail("ATTACHMENT_SIZE_LIMIT", "reportedSizeMismatch");
  }
  const detectedMimeType = inspectAttachmentBytes(bytes, input.kind, declaredMime, context.diagnostics);
  const sha256 = await sha256Bytes(bytes);
  context.signal?.throwIfAborted();
  const existing = context.attachments.get(sha256);
  if (existing) {
    if (rasterMimeType(bytes) === null && existing.detectedMimeType !== detectedMimeType
      && !(new Set([existing.detectedMimeType, detectedMimeType]).size === 2
        && [existing.detectedMimeType, detectedMimeType].every((mime) => ["model/vrm", "model/gltf-binary"].includes(mime)))) {
      fail("MIME_MISMATCH", "conflictingMimeDeclaration");
    }
    existing.kinds.add(input.kind);
    return existing;
  }
  if (context.attachments.size >= context.limits.maxAttachments) {
    fail("ATTACHMENT_COUNT_LIMIT", "dedupedAttachmentCountExceeded");
  }
  const attachment: MutableAttachment = {
    sha256,
    blob: blob.slice(0, blob.size, detectedMimeType),
    byteSize: blob.size,
    detectedMimeType,
    kinds: new Set([input.kind]),
    references: new Map(),
  };
  context.attachments.set(sha256, attachment);
  return attachment;
}

export async function extractEmbeddedAssets(
  value: unknown,
  pointer: string,
  context: BuildContext
): Promise<unknown> {
  if (typeof value === "string") {
    if (!value.startsWith("data:")) return value;
    const parsed = parseRasterDataUrl(value, context.limits.maxAttachmentBytes);
    if (!parsed) {
      if (/^data:image\/(?:png|jpeg|gif|webp)(?:;|,)/iu.test(value)) {
        fail("MIME_SIGNATURE_MISMATCH", "rasterDataUrlShapeInvalid", {
          pointer,
        });
      }
      warning(context.diagnostics, "UNSUPPORTED_EMBEDDED_DATA", "unsupportedInlineDataPreserved", { pointer });
      return value;
    }
    const usage = referenceUsage(pointer);
    const attachment = await addAttachmentCandidate(context, {
      kind: usage,
      data: parsed.bytes,
      mimeType: parsed.mimeType,
    });
    addDocumentReference(context, attachment, { pointer, usage });
    return assetUri(attachment.sha256);
  }
  if (Array.isArray(value)) {
    for (let index = 0; index < value.length; index += 1) {
      value[index] = await extractEmbeddedAssets(value[index], childPointer(pointer, String(index)), context);
    }
    return value;
  }
  if (isRecord(value)) {
    for (const key of Object.keys(value)) {
      value[key] = await extractEmbeddedAssets(value[key], childPointer(pointer, key), context);
    }
  }
  return value;
}
