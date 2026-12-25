/**
 * ToonStudio-owned durable ink interchange envelope.
 *
 * This is a clean-room format built from public JSON, UTF-8, and SHA-256 primitives. It is not a
 * clone of any commercial SDK codec and intentionally makes no claim of wire compatibility with
 * one. The existing engine-neutral Studio document envelope remains the canonical content model;
 * this module adds only a deterministic wire container, integrity manifest, optional attestation,
 * and a replaceable product adapter boundary.
 *
 * Version 1 wire form is canonical UTF-8 JSON:
 * - object keys are emitted in a fixed lexical order;
 * - `content` is the exact canonical Studio document envelope;
 * - SHA-256 covers the exact canonical content bytes;
 * - unknown wire versions, fields, flags, non-canonical bytes, tampering, and budget overruns fail
 *   closed before a product adapter is invoked;
 * - optional attestations sign a domain-separated manifest message, never mutable display data.
 *
 * A commercial certification authority can later be connected through the attestation verifier
 * without changing the document model. ToonStudio's own conformance tests and signatures prove
 * adherence to this format, but do not impersonate a third party's certification.
 */

import {
  STUDIO_DOCUMENT_ENVELOPE_LIMITS,
  canonicalizeStudioDocumentEnvelope,
  checksumCanonicalStudioDocumentEnvelope,
  serializeCanonicalStudioDocumentEnvelope,
  type CanonicalStudioDocumentEnvelope,
} from "../studio-document-envelope";
import type {
  StudioInkEnvelopeAttester,
} from "@toonstudio/contracts/studio-ink-envelope-attestation-contract";
import {
  STUDIO_INK_ENVELOPE_CODEC_ID,
  STUDIO_INK_ENVELOPE_CODEC_VERSION,
  STUDIO_INK_ENVELOPE_SERIALIZATION,
  STUDIO_INK_ENVELOPE_DIGEST_ALGORITHM,
  STUDIO_INK_ENVELOPE_ATTESTATION_DOMAIN,
  TEXT_ENCODER,
  TEXT_DECODER,
  SHA256_PATTERN,
  ADAPTER_ID_PATTERN,
  ATTESTATION_TOKEN_PATTERN,
  BASE64URL_PATTERN,
  MAX_FORMAT_VERSION,
  STUDIO_INK_ENVELOPE_LIMITS,
  StudioInkEnvelopeError,
  type StudioInkEnvelopeAttestation,
  type StudioInkEnvelopeManifest,
  type StudioInkEnvelopePayloadAdapter,
  type StudioInkEnvelopeEncodeOptions,
  type StudioInkEnvelopeDecodeOptions,
  type DecodedStudioInkEnvelope,
  type ParsedInkEnvelopeRoot,
  fail,
  exactKeys,
  requiredRecord,
  requiredString,
  assertJsonAllocationBudget,
  resolveMaxWireBytes,
  hasArrayBufferInternalSlot,
  hasSharedArrayBufferInternalSlot,
  intrinsicUint8ArrayView,
} from "./studio-ink-envelope-validation";

export {
  STUDIO_INK_ENVELOPE_CODEC_ID,
  STUDIO_INK_ENVELOPE_CODEC_VERSION,
  STUDIO_INK_ENVELOPE_SERIALIZATION,
  STUDIO_INK_ENVELOPE_DIGEST_ALGORITHM,
  STUDIO_INK_ENVELOPE_ATTESTATION_DOMAIN,
  STUDIO_INK_ENVELOPE_LIMITS,
  STUDIO_INK_ENVELOPE_CONFORMANCE_PROFILE,
  StudioInkEnvelopeError,
} from "./studio-ink-envelope-validation";
export type {
  StudioInkEnvelopeErrorCode,
  StudioInkEnvelopeAttestation,
  StudioInkEnvelopeManifest,
  StudioInkEnvelopePayloadAdapter,
  StudioInkEnvelopeEncodeOptions,
  StudioInkEnvelopeDecodeOptions,
  DecodedStudioInkEnvelope,
} from "./studio-ink-envelope-validation";
export type {
  StudioInkEnvelopeAttester,
  StudioInkEnvelopeAttestationVerifier,
} from "@toonstudio/contracts/studio-ink-envelope-attestation-contract";

function ownedWireBytes(source: unknown, maxWireBytes: number): Uint8Array {
  let bytes: Uint8Array;
  try {
    if (hasArrayBufferInternalSlot(source)) {
      bytes = new Uint8Array(source as ArrayBuffer);
    } else {
      const view = intrinsicUint8ArrayView(source);
      if (!view || hasSharedArrayBufferInternalSlot(view.buffer)) {
        fail(
          "INVALID_SOURCE",
          "InkEnvelope source must be an ArrayBuffer or Uint8Array."
        );
      }
      bytes = new Uint8Array(
        view.buffer as ArrayBuffer,
        view.byteOffset,
        view.byteLength
      );
    }
  } catch (error) {
    if (error instanceof StudioInkEnvelopeError) throw error;
    fail("INVALID_SOURCE", "InkEnvelope source buffer is detached or invalid.");
  }
  if (bytes.byteLength === 0) {
    fail(
      "INVALID_SOURCE",
      "InkEnvelope source must use non-empty owned byte storage."
    );
  }
  if (bytes.byteLength > maxWireBytes) {
    fail("LIMIT_EXCEEDED", "InkEnvelope exceeds its wire byte budget.");
  }
  return bytes.slice();
}

function canonicalAttestation(
  value: unknown,
  path: string
): StudioInkEnvelopeAttestation | null {
  if (value === null) return null;
  const record = requiredRecord(value, path);
  exactKeys(record, ["algorithm", "keyId", "signature"], path);
  const algorithm = requiredString(record.algorithm, `${path}/algorithm`);
  const keyId = requiredString(record.keyId, `${path}/keyId`);
  const signature = requiredString(record.signature, `${path}/signature`);
  if (!ATTESTATION_TOKEN_PATTERN.test(algorithm)) {
    fail(
      "INVALID_STRUCTURE",
      "InkEnvelope attestation algorithm is invalid.",
      `${path}/algorithm`
    );
  }
  if (!ATTESTATION_TOKEN_PATTERN.test(keyId)) {
    fail(
      "INVALID_STRUCTURE",
      "InkEnvelope attestation keyId is invalid.",
      `${path}/keyId`
    );
  }
  if (
    !BASE64URL_PATTERN.test(signature) ||
    signature.length % 4 === 1
  ) {
    fail(
      "INVALID_STRUCTURE",
      "InkEnvelope attestation signature must be canonical unpadded base64url.",
      `${path}/signature`
    );
  }
  if (
    TEXT_ENCODER.encode(signature).byteLength >
    STUDIO_INK_ENVELOPE_LIMITS.maxAttestationBytes
  ) {
    fail(
      "LIMIT_EXCEEDED",
      "InkEnvelope attestation signature exceeds its byte budget.",
      `${path}/signature`
    );
  }
  return Object.freeze({ algorithm, keyId, signature });
}

function validateAttester(attester: StudioInkEnvelopeAttester): void {
  if (
    !ATTESTATION_TOKEN_PATTERN.test(attester.algorithm) ||
    !ATTESTATION_TOKEN_PATTERN.test(attester.keyId) ||
    typeof attester.sign !== "function"
  ) {
    fail(
      "INVALID_STRUCTURE",
      "InkEnvelope attester identity or sign callback is invalid."
    );
  }
}

function validateAdapter<Output>(
  adapter: StudioInkEnvelopePayloadAdapter<Output>
): void {
  if (
    !ADAPTER_ID_PATTERN.test(adapter.id) ||
    !ADAPTER_ID_PATTERN.test(adapter.formatId) ||
    !/^[a-z][a-z0-9]*(?:[._-][a-z0-9]+)*$/u.test(adapter.payloadType) ||
    !Number.isSafeInteger(adapter.minimumVersion) ||
    !Number.isSafeInteger(adapter.currentVersion) ||
    adapter.minimumVersion < 1 ||
    adapter.currentVersion < adapter.minimumVersion ||
    adapter.currentVersion > MAX_FORMAT_VERSION ||
    typeof adapter.decode !== "function"
  ) {
    fail(
      "INVALID_STRUCTURE",
      "InkEnvelope payload adapter definition is invalid."
    );
  }
}

function serializeAttestation(
  value: StudioInkEnvelopeAttestation | null
): string {
  if (value === null) return "null";
  return `{"algorithm":${JSON.stringify(value.algorithm)},"keyId":${JSON.stringify(value.keyId)},"signature":${JSON.stringify(value.signature)}}`;
}

function serializeWireEnvelope(
  content: string,
  manifest: StudioInkEnvelopeManifest
): string {
  return `{"codec":{"id":${JSON.stringify(STUDIO_INK_ENVELOPE_CODEC_ID)},"serialization":${JSON.stringify(STUDIO_INK_ENVELOPE_SERIALIZATION)},"version":${STUDIO_INK_ENVELOPE_CODEC_VERSION}},"content":${content},"manifest":{"attestation":${serializeAttestation(manifest.attestation)},"canonicalByteLength":${manifest.canonicalByteLength},"contentDigest":${JSON.stringify(manifest.contentDigest)},"digestAlgorithm":${JSON.stringify(STUDIO_INK_ENVELOPE_DIGEST_ALGORITHM)}}}`;
}

export function studioInkEnvelopeAttestationMessage(
  algorithm: string,
  keyId: string,
  canonicalByteLength: number,
  contentDigest: string
): Uint8Array {
  if (
    !ATTESTATION_TOKEN_PATTERN.test(algorithm) ||
    !ATTESTATION_TOKEN_PATTERN.test(keyId) ||
    !Number.isSafeInteger(canonicalByteLength) ||
    canonicalByteLength < 1 ||
    canonicalByteLength > STUDIO_DOCUMENT_ENVELOPE_LIMITS.maxBytes ||
    !SHA256_PATTERN.test(contentDigest)
  ) {
    fail(
      "INVALID_STRUCTURE",
      "InkEnvelope attestation manifest input is invalid."
    );
  }
  return TEXT_ENCODER.encode(
    `${STUDIO_INK_ENVELOPE_ATTESTATION_DOMAIN}\n${algorithm}\n${keyId}\n${canonicalByteLength}\n${contentDigest}`
  );
}

function parseRoot(serialized: string): ParsedInkEnvelopeRoot {
  let parsed: unknown;
  try {
    parsed = JSON.parse(serialized) as unknown;
  } catch {
    fail("INVALID_JSON", "InkEnvelope JSON could not be parsed.");
  }
  const root = requiredRecord(parsed, "");
  exactKeys(root, ["codec", "content", "manifest"], "");
  return {
    codec: requiredRecord(root.codec, "/codec"),
    content: root.content,
    manifest: requiredRecord(root.manifest, "/manifest"),
  };
}

function validateCodec(codec: Record<string, unknown>): void {
  exactKeys(codec, ["id", "serialization", "version"], "/codec");
  if (codec.id !== STUDIO_INK_ENVELOPE_CODEC_ID) {
    fail("UNSUPPORTED_CODEC", "InkEnvelope codec id is unsupported.", "/codec/id");
  }
  if (
    typeof codec.version !== "number" ||
    !Number.isSafeInteger(codec.version) ||
    codec.version < 1
  ) {
    fail(
      "INVALID_STRUCTURE",
      "InkEnvelope codec version is invalid.",
      "/codec/version"
    );
  }
  if (codec.version > STUDIO_INK_ENVELOPE_CODEC_VERSION) {
    fail(
      "UNKNOWN_FUTURE_VERSION",
      "InkEnvelope was written by a newer codec version.",
      "/codec/version"
    );
  }
  if (codec.version !== STUDIO_INK_ENVELOPE_CODEC_VERSION) {
    fail(
      "UNSUPPORTED_CODEC",
      "InkEnvelope codec version is no longer supported.",
      "/codec/version"
    );
  }
  if (codec.serialization !== STUDIO_INK_ENVELOPE_SERIALIZATION) {
    fail(
      "UNSUPPORTED_CODEC",
      "InkEnvelope serialization is unsupported.",
      "/codec/serialization"
    );
  }
}

function validateManifest(
  record: Record<string, unknown>
): StudioInkEnvelopeManifest {
  exactKeys(
    record,
    [
      "attestation",
      "canonicalByteLength",
      "contentDigest",
      "digestAlgorithm",
    ],
    "/manifest"
  );
  if (record.digestAlgorithm !== STUDIO_INK_ENVELOPE_DIGEST_ALGORITHM) {
    fail(
      "UNSUPPORTED_CODEC",
      "InkEnvelope digest algorithm is unsupported.",
      "/manifest/digestAlgorithm"
    );
  }
  if (
    typeof record.canonicalByteLength !== "number" ||
    !Number.isSafeInteger(record.canonicalByteLength) ||
    record.canonicalByteLength < 1 ||
    record.canonicalByteLength > STUDIO_DOCUMENT_ENVELOPE_LIMITS.maxBytes
  ) {
    fail(
      "LIMIT_EXCEEDED",
      "InkEnvelope canonical content byte length is invalid.",
      "/manifest/canonicalByteLength"
    );
  }
  const contentDigest = requiredString(
    record.contentDigest,
    "/manifest/contentDigest"
  );
  if (!SHA256_PATTERN.test(contentDigest)) {
    fail(
      "INVALID_STRUCTURE",
      "InkEnvelope content digest must be lowercase SHA-256.",
      "/manifest/contentDigest"
    );
  }
  return Object.freeze({
    attestation: canonicalAttestation(
      record.attestation,
      "/manifest/attestation"
    ),
    canonicalByteLength: record.canonicalByteLength,
    contentDigest: contentDigest as `sha256:${string}`,
    digestAlgorithm: STUDIO_INK_ENVELOPE_DIGEST_ALGORITHM,
  });
}

async function createManifest(
  envelope: CanonicalStudioDocumentEnvelope,
  attester: StudioInkEnvelopeAttester | undefined
): Promise<StudioInkEnvelopeManifest> {
  const content = serializeCanonicalStudioDocumentEnvelope(envelope);
  const canonicalByteLength = TEXT_ENCODER.encode(content).byteLength;
  const contentDigest =
    await checksumCanonicalStudioDocumentEnvelope(envelope);
  let attestation: StudioInkEnvelopeAttestation | null = null;
  if (attester) {
    validateAttester(attester);
    const signature = await attester.sign(
      studioInkEnvelopeAttestationMessage(
        attester.algorithm,
        attester.keyId,
        canonicalByteLength,
        contentDigest
      ).slice()
    );
    attestation = canonicalAttestation(
      {
        algorithm: attester.algorithm,
        keyId: attester.keyId,
        signature,
      },
      "/manifest/attestation"
    );
  }
  return Object.freeze({
    attestation,
    canonicalByteLength,
    contentDigest,
    digestAlgorithm: STUDIO_INK_ENVELOPE_DIGEST_ALGORITHM,
  });
}

/**
 * Canonicalizes a Studio document and emits deterministic, integrity-addressed InkEnvelope bytes.
 */
export async function encodeStudioInkEnvelope(
  input: unknown,
  options: StudioInkEnvelopeEncodeOptions = {}
): Promise<Uint8Array> {
  const maxWireBytes = resolveMaxWireBytes(options.maxWireBytes);
  const canonical = canonicalizeStudioDocumentEnvelope(input, {
    limits: options.limits,
  });
  if (!canonical.ok) {
    const first = canonical.diagnostics[0];
    fail(
      first.code === "LIMIT_EXCEEDED"
        ? "LIMIT_EXCEEDED"
        : "INVALID_STRUCTURE",
      `InkEnvelope content is invalid: ${first.message}`,
      first.path
    );
  }
  const manifest = await createManifest(
    canonical.envelope,
    options.attester
  );
  const bytes = TEXT_ENCODER.encode(
    serializeWireEnvelope(
      serializeCanonicalStudioDocumentEnvelope(canonical.envelope),
      manifest
    )
  );
  if (bytes.byteLength > maxWireBytes) {
    fail("LIMIT_EXCEEDED", "InkEnvelope exceeds its wire byte budget.");
  }
  return bytes;
}

async function verifyAttestation(
  manifest: StudioInkEnvelopeManifest,
  options: StudioInkEnvelopeDecodeOptions<unknown>
): Promise<void> {
  if (manifest.attestation === null) {
    if (options.requireAttestation) {
      fail(
        "ATTESTATION_REQUIRED",
        "InkEnvelope requires a trusted attestation."
      );
    }
    return;
  }
  if (!options.attestationVerifier) {
    fail(
      "ATTESTATION_UNVERIFIED",
      "InkEnvelope carries an attestation but no verifier was configured."
    );
  }
  let accepted: boolean;
  try {
    accepted = await options.attestationVerifier.verify({
      algorithm: manifest.attestation.algorithm,
      keyId: manifest.attestation.keyId,
      message: studioInkEnvelopeAttestationMessage(
        manifest.attestation.algorithm,
        manifest.attestation.keyId,
        manifest.canonicalByteLength,
        manifest.contentDigest
      ).slice(),
      signature: manifest.attestation.signature,
    });
  } catch {
    accepted = false;
  }
  if (!accepted) {
    fail(
      "ATTESTATION_INVALID",
      "InkEnvelope attestation could not be verified."
    );
  }
}

async function adaptEnvelope<Output>(
  envelope: CanonicalStudioDocumentEnvelope,
  adapter: StudioInkEnvelopePayloadAdapter<Output> | undefined
): Promise<Output | null> {
  if (!adapter) return null;
  validateAdapter(adapter);
  if (
    envelope.format.id !== adapter.formatId ||
    envelope.payload.type !== adapter.payloadType
  ) {
    fail(
      "ADAPTER_MISMATCH",
      "InkEnvelope content does not match the selected payload adapter."
    );
  }
  if (envelope.format.version > adapter.currentVersion) {
    fail(
      "UNKNOWN_FUTURE_PAYLOAD_VERSION",
      "InkEnvelope content was written by a newer payload format."
    );
  }
  if (envelope.format.version < adapter.minimumVersion) {
    fail(
      "UNSUPPORTED_PAST_PAYLOAD_VERSION",
      "InkEnvelope content predates the selected payload adapter."
    );
  }
  try {
    return await adapter.decode(envelope);
  } catch {
    fail(
      "ADAPTER_REJECTED",
      `InkEnvelope payload adapter ${adapter.id} rejected the content.`
    );
  }
}

/**
 * Verifies exact v1 wire conformance, SHA-256 integrity, optional trust attestation, and optional
 * product adaptation. The product adapter is invoked only after all wire checks have succeeded.
 */
export async function decodeStudioInkEnvelope<Output = never>(
  source: unknown,
  options: StudioInkEnvelopeDecodeOptions<Output> = {}
): Promise<DecodedStudioInkEnvelope<Output>> {
  const maxWireBytes = resolveMaxWireBytes(options.maxWireBytes);
  const bytes = ownedWireBytes(source, maxWireBytes);
  let serialized: string;
  try {
    serialized = TEXT_DECODER.decode(bytes);
  } catch {
    fail("INVALID_UTF8", "InkEnvelope is not valid canonical UTF-8.");
  }
  assertJsonAllocationBudget(serialized, options);
  const root = parseRoot(serialized);
  validateCodec(root.codec);
  const manifest = validateManifest(root.manifest);
  const canonical = canonicalizeStudioDocumentEnvelope(root.content, {
    limits: options.limits,
  });
  if (!canonical.ok) {
    const first = canonical.diagnostics[0];
    fail(
      first.code === "LIMIT_EXCEEDED"
        ? "LIMIT_EXCEEDED"
        : "INVALID_STRUCTURE",
      `InkEnvelope content is invalid: ${first.message}`,
      first.path
    );
  }
  const content = serializeCanonicalStudioDocumentEnvelope(canonical.envelope);
  const actualByteLength = TEXT_ENCODER.encode(content).byteLength;
  if (actualByteLength !== manifest.canonicalByteLength) {
    fail(
      "INTEGRITY_MISMATCH",
      "InkEnvelope canonical content byte length does not match its manifest."
    );
  }
  const actualDigest =
    await checksumCanonicalStudioDocumentEnvelope(canonical.envelope);
  if (actualDigest !== manifest.contentDigest) {
    fail(
      "INTEGRITY_MISMATCH",
      "InkEnvelope content digest does not match its manifest."
    );
  }
  if (serializeWireEnvelope(content, manifest) !== serialized) {
    fail(
      "NON_CANONICAL_SERIALIZATION",
      "InkEnvelope bytes are not the exact canonical v1 representation."
    );
  }
  await verifyAttestation(
    manifest,
    options as StudioInkEnvelopeDecodeOptions<unknown>
  );
  const adapted = await adaptEnvelope(canonical.envelope, options.adapter);
  return Object.freeze({
    codec: Object.freeze({
      id: STUDIO_INK_ENVELOPE_CODEC_ID,
      serialization: STUDIO_INK_ENVELOPE_SERIALIZATION,
      version: STUDIO_INK_ENVELOPE_CODEC_VERSION,
    }),
    manifest,
    envelope: canonical.envelope,
    adapted,
  });
}

/** Conformance-only alias that never invokes a product adapter. */
export async function assertStudioInkEnvelopeConformance(
  source: unknown,
  options: Omit<StudioInkEnvelopeDecodeOptions, "adapter"> = {}
): Promise<DecodedStudioInkEnvelope> {
  return decodeStudioInkEnvelope(source, options);
}
