import {
  STUDIO_DOCUMENT_ENVELOPE_LIMITS,
  type CanonicalStudioDocumentEnvelope,
  type StudioDocumentEnvelopeLimits,
  type StudioDocumentEnvelopeOptions,
} from "../studio-document-envelope";
import type {
  StudioInkEnvelopeAttester,
  StudioInkEnvelopeAttestationVerifier,
} from "@toonstudio/contracts/studio-ink-envelope-attestation-contract";

export const STUDIO_INK_ENVELOPE_CODEC_ID =
  "toonstudio.ink-envelope" as const;
export const STUDIO_INK_ENVELOPE_CODEC_VERSION = 1 as const;
export const STUDIO_INK_ENVELOPE_SERIALIZATION =
  "canonical-json-utf8" as const;
export const STUDIO_INK_ENVELOPE_DIGEST_ALGORITHM = "sha256" as const;
export const STUDIO_INK_ENVELOPE_ATTESTATION_DOMAIN =
  "toonspectrum:ink-envelope-attestation:v1" as const;

export const TEXT_ENCODER = new TextEncoder();
export const TEXT_DECODER = new TextDecoder("utf-8", {
  fatal: true,
  ignoreBOM: true,
});
export const SHA256_PATTERN = /^sha256:[0-9a-f]{64}$/u;
export const ADAPTER_ID_PATTERN = /^[a-z][a-z0-9]*(?:[._-][a-z0-9]+)+$/u;
export const ATTESTATION_TOKEN_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:~-]{0,255}$/u;
export const BASE64URL_PATTERN = /^[A-Za-z0-9_-]{1,16384}$/u;
export const MAX_FORMAT_VERSION = 1_000_000;
const MAX_WIRE_OVERHEAD_BYTES = 32 * 1_024;
const MAX_WIRE_BYTES =
  STUDIO_DOCUMENT_ENVELOPE_LIMITS.maxBytes + MAX_WIRE_OVERHEAD_BYTES;
const ARRAY_BUFFER_BYTE_LENGTH_GETTER = Object.getOwnPropertyDescriptor(
  ArrayBuffer.prototype,
  "byteLength"
)?.get;
const TYPED_ARRAY_PROTOTYPE = Object.getPrototypeOf(Uint8Array.prototype) as object;
const TYPED_ARRAY_TAG_GETTER = Object.getOwnPropertyDescriptor(
  TYPED_ARRAY_PROTOTYPE,
  Symbol.toStringTag
)?.get;
const TYPED_ARRAY_BUFFER_GETTER = Object.getOwnPropertyDescriptor(
  TYPED_ARRAY_PROTOTYPE,
  "buffer"
)?.get;
const TYPED_ARRAY_BYTE_OFFSET_GETTER = Object.getOwnPropertyDescriptor(
  TYPED_ARRAY_PROTOTYPE,
  "byteOffset"
)?.get;
const TYPED_ARRAY_BYTE_LENGTH_GETTER = Object.getOwnPropertyDescriptor(
  TYPED_ARRAY_PROTOTYPE,
  "byteLength"
)?.get;
const SHARED_ARRAY_BUFFER_BYTE_LENGTH_GETTER =
  typeof SharedArrayBuffer === "undefined"
    ? undefined
    : Object.getOwnPropertyDescriptor(
      SharedArrayBuffer.prototype,
      "byteLength"
    )?.get;

export const STUDIO_INK_ENVELOPE_LIMITS = Object.freeze({
  maxWireBytes: MAX_WIRE_BYTES,
  maxAttestationBytes: 12 * 1_024,
});

export const STUDIO_INK_ENVELOPE_CONFORMANCE_PROFILE = Object.freeze({
  id: "toonstudio.ink-envelope.conformance",
  version: 1,
  canonicalSerialization: STUDIO_INK_ENVELOPE_SERIALIZATION,
  contentIntegrity: "sha256-canonical-content",
  unknownFields: "reject",
  unknownWireVersions: "reject",
  productPayload: "opaque-canonical-studio-document",
  attestation: "optional-domain-separated-algorithm-key-bound-signature",
} as const);

export type StudioInkEnvelopeErrorCode =
  | "INVALID_SOURCE"
  | "INVALID_UTF8"
  | "INVALID_JSON"
  | "INVALID_STRUCTURE"
  | "LIMIT_EXCEEDED"
  | "UNKNOWN_FUTURE_VERSION"
  | "UNSUPPORTED_CODEC"
  | "NON_CANONICAL_SERIALIZATION"
  | "INTEGRITY_MISMATCH"
  | "ATTESTATION_REQUIRED"
  | "ATTESTATION_UNVERIFIED"
  | "ATTESTATION_INVALID"
  | "ADAPTER_MISMATCH"
  | "UNKNOWN_FUTURE_PAYLOAD_VERSION"
  | "UNSUPPORTED_PAST_PAYLOAD_VERSION"
  | "ADAPTER_REJECTED";

export class StudioInkEnvelopeError extends Error {
  readonly code: StudioInkEnvelopeErrorCode;
  readonly path?: string;

  constructor(
    code: StudioInkEnvelopeErrorCode,
    message: string,
    options: Readonly<{ path?: string }> = {}
  ) {
    super(message);
    this.name = "StudioInkEnvelopeError";
    this.code = code;
    this.path = options.path;
  }
}

export interface StudioInkEnvelopeAttestation {
  readonly algorithm: string;
  readonly keyId: string;
  readonly signature: string;
}

export interface StudioInkEnvelopeManifest {
  readonly attestation: StudioInkEnvelopeAttestation | null;
  readonly canonicalByteLength: number;
  readonly contentDigest: `sha256:${string}`;
  readonly digestAlgorithm: typeof STUDIO_INK_ENVELOPE_DIGEST_ALGORITHM;
}

/**
 * Product-specific decoder for the opaque canonical content.
 *
 * The codec checks identity and supported version bounds before calling `decode`. A brush engine,
 * input-provenance contract, Studio project, or future interchange format can therefore be
 * swapped independently without weakening the wire conformance boundary.
 */
export interface StudioInkEnvelopePayloadAdapter<Output> {
  readonly id: string;
  readonly formatId: string;
  readonly payloadType: string;
  readonly minimumVersion: number;
  readonly currentVersion: number;
  readonly decode: (
    envelope: CanonicalStudioDocumentEnvelope
  ) => Output | Promise<Output>;
}

export interface StudioInkEnvelopeEncodeOptions
  extends StudioDocumentEnvelopeOptions {
  readonly maxWireBytes?: number;
  readonly attester?: StudioInkEnvelopeAttester;
}

export interface StudioInkEnvelopeDecodeOptions<Output = never>
  extends StudioDocumentEnvelopeOptions {
  readonly maxWireBytes?: number;
  readonly requireAttestation?: boolean;
  readonly attestationVerifier?: StudioInkEnvelopeAttestationVerifier;
  readonly adapter?: StudioInkEnvelopePayloadAdapter<Output>;
}

export interface DecodedStudioInkEnvelope<Output = never> {
  readonly codec: Readonly<{
    id: typeof STUDIO_INK_ENVELOPE_CODEC_ID;
    serialization: typeof STUDIO_INK_ENVELOPE_SERIALIZATION;
    version: typeof STUDIO_INK_ENVELOPE_CODEC_VERSION;
  }>;
  readonly manifest: StudioInkEnvelopeManifest;
  readonly envelope: CanonicalStudioDocumentEnvelope;
  readonly adapted: Output | null;
}

export interface ParsedInkEnvelopeRoot {
  readonly codec: Record<string, unknown>;
  readonly content: unknown;
  readonly manifest: Record<string, unknown>;
}

export function fail(
  code: StudioInkEnvelopeErrorCode,
  message: string,
  path?: string
): never {
  throw new StudioInkEnvelopeError(code, message, path ? { path } : {});
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  try {
    const prototype = Object.getPrototypeOf(value);
    return prototype === Object.prototype || prototype === null;
  } catch {
    return false;
  }
}

export function exactKeys(
  value: Record<string, unknown>,
  expectedKeys: readonly string[],
  path: string
): void {
  const expected = new Set(expectedKeys);
  const keys = Object.keys(value);
  if (
    keys.length !== expected.size ||
    keys.some((key) => !expected.has(key))
  ) {
    fail(
      "INVALID_STRUCTURE",
      "InkEnvelope contains missing or unknown fields.",
      path
    );
  }
}

export function requiredRecord(value: unknown, path: string): Record<string, unknown> {
  if (!isPlainRecord(value)) {
    fail("INVALID_STRUCTURE", "InkEnvelope field must be an object.", path);
  }
  return value;
}

export function requiredString(value: unknown, path: string): string {
  if (typeof value !== "string") {
    fail("INVALID_STRUCTURE", "InkEnvelope field must be a string.", path);
  }
  return value;
}

function preflightLimit(
  limits: Partial<StudioDocumentEnvelopeLimits> | undefined,
  key: keyof StudioDocumentEnvelopeLimits,
  minimum: number
): number {
  const hardMaximum = STUDIO_DOCUMENT_ENVELOPE_LIMITS[key];
  const value = limits?.[key] ?? hardMaximum;
  if (
    !Number.isSafeInteger(value) ||
    value < minimum ||
    value > hardMaximum
  ) {
    fail(
      "LIMIT_EXCEEDED",
      `InkEnvelope ${key} budget must be between ${minimum} and ${hardMaximum}.`
    );
  }
  return value;
}

interface JsonPreflightContainer {
  readonly type: "array" | "object";
  arrayItems: number;
  objectKeys: number;
}

/**
 * Rejects allocation-amplifying JSON before `JSON.parse` creates a large object graph.
 *
 * This is deliberately a conservative lexical budget pass, not a second JSON parser. Exact JSON
 * grammar and canonical key order are still enforced by JSON.parse plus deterministic
 * reserialization. Counting strings (including keys) as nodes can only reject earlier.
 */
export function assertJsonAllocationBudget(
  serialized: string,
  options: StudioDocumentEnvelopeOptions
): void {
  const configured = options.limits;
  // Validate every caller-supplied content budget before parsing. The lexical pass itself must use
  // hard wire budgets rather than those content budgets: the outer codec/manifest fields are not
  // part of `content`, and JSON escapes can occupy more source characters than the decoded UTF-8
  // value. Exact caller budgets are applied to `/content` by the canonical document validator
  // after this global allocation-amplification guard.
  preflightLimit(configured, "maxBytes", 1);
  preflightLimit(configured, "maxDepth", 1);
  preflightLimit(configured, "maxNodes", 1);
  preflightLimit(configured, "maxObjectKeys", 1);
  preflightLimit(configured, "maxArrayItems", 0);
  preflightLimit(configured, "maxStringBytes", 0);
  preflightLimit(configured, "maxKeyBytes", 1);
  preflightLimit(configured, "maxExtensions", 0);

  const maxDepth = STUDIO_DOCUMENT_ENVELOPE_LIMITS.maxDepth + 8;
  const maxNodes = STUDIO_DOCUMENT_ENVELOPE_LIMITS.maxNodes;
  const maxArrayItems = STUDIO_DOCUMENT_ENVELOPE_LIMITS.maxArrayItems;
  const maxObjectKeys = STUDIO_DOCUMENT_ENVELOPE_LIMITS.maxObjectKeys;
  const maxStringCharacters = STUDIO_INK_ENVELOPE_LIMITS.maxWireBytes;
  const maxKeyCharacters = STUDIO_INK_ENVELOPE_LIMITS.maxWireBytes;
  const conservativeNodeCeiling = maxNodes * 2 + 128;
  const stack: JsonPreflightContainer[] = [];
  let nodes = 0;

  const addNode = (): void => {
    nodes += 1;
    if (nodes > conservativeNodeCeiling) {
      fail(
        "LIMIT_EXCEEDED",
        "InkEnvelope JSON node preflight budget was exceeded."
      );
    }
    const parent = stack.at(-1);
    if (parent?.type === "array") {
      parent.arrayItems += 1;
      if (parent.arrayItems > maxArrayItems) {
        fail(
          "LIMIT_EXCEEDED",
          "InkEnvelope JSON array preflight budget was exceeded."
        );
      }
    }
  };

  for (let index = 0; index < serialized.length; index += 1) {
    const character = serialized.charCodeAt(index);
    if (
      character === 0x20 ||
      character === 0x09 ||
      character === 0x0a ||
      character === 0x0d ||
      character === 0x2c ||
      character === 0x3a
    ) continue;

    if (character === 0x7b || character === 0x5b) {
      addNode();
      stack.push({
        type: character === 0x7b ? "object" : "array",
        arrayItems: 0,
        objectKeys: 0,
      });
      if (stack.length > maxDepth) {
        fail(
          "LIMIT_EXCEEDED",
          "InkEnvelope JSON depth preflight budget was exceeded."
        );
      }
      continue;
    }
    if (character === 0x7d || character === 0x5d) {
      stack.pop();
      continue;
    }
    if (character === 0x22) {
      const start = index + 1;
      let escaped = false;
      for (index += 1; index < serialized.length; index += 1) {
        const stringCharacter = serialized.charCodeAt(index);
        if (escaped) {
          escaped = false;
          continue;
        }
        if (stringCharacter === 0x5c) {
          escaped = true;
          continue;
        }
        if (stringCharacter === 0x22) break;
      }
      let next = index + 1;
      while (
        next < serialized.length &&
        /\s/u.test(serialized[next]!)
      ) next += 1;
      const isObjectKey =
        stack.at(-1)?.type === "object" &&
        serialized.charCodeAt(next) === 0x3a;
      nodes += 1;
      if (nodes > conservativeNodeCeiling) {
        fail(
          "LIMIT_EXCEEDED",
          "InkEnvelope JSON node preflight budget was exceeded."
        );
      }
      if (isObjectKey) {
        const container = stack.at(-1)!;
        container.objectKeys += 1;
        if (
          container.objectKeys > maxObjectKeys ||
          index - start > maxKeyCharacters
        ) {
          fail(
            "LIMIT_EXCEEDED",
            "InkEnvelope JSON object-key preflight budget was exceeded."
          );
        }
      } else {
        if (index - start > maxStringCharacters) {
          fail(
            "LIMIT_EXCEEDED",
            "InkEnvelope JSON string preflight budget was exceeded."
          );
        }
        const parent = stack.at(-1);
        if (parent?.type === "array") {
          parent.arrayItems += 1;
          if (parent.arrayItems > maxArrayItems) {
            fail(
              "LIMIT_EXCEEDED",
              "InkEnvelope JSON array preflight budget was exceeded."
            );
          }
        }
      }
      continue;
    }
    if (
      character === 0x2d ||
      (character >= 0x30 && character <= 0x39) ||
      character === 0x74 ||
      character === 0x66 ||
      character === 0x6e
    ) {
      addNode();
      const primitiveStart = index;
      while (
        index + 1 < serialized.length &&
        !/[\s,\]}]/u.test(serialized[index + 1]!)
      ) {
        index += 1;
        if (index - primitiveStart + 1 > 128) {
          fail(
            "LIMIT_EXCEEDED",
            "InkEnvelope JSON primitive token preflight budget was exceeded."
          );
        }
      }
    }
  }
}

export function resolveMaxWireBytes(value: number | undefined): number {
  const candidate = value ?? STUDIO_INK_ENVELOPE_LIMITS.maxWireBytes;
  if (
    !Number.isSafeInteger(candidate) ||
    candidate < 1 ||
    candidate > STUDIO_INK_ENVELOPE_LIMITS.maxWireBytes
  ) {
    fail(
      "LIMIT_EXCEEDED",
      `InkEnvelope maxWireBytes must be between 1 and ${STUDIO_INK_ENVELOPE_LIMITS.maxWireBytes}.`
    );
  }
  return candidate;
}

export function hasArrayBufferInternalSlot(value: unknown): value is ArrayBuffer {
  if (!ARRAY_BUFFER_BYTE_LENGTH_GETTER) return false;
  try {
    ARRAY_BUFFER_BYTE_LENGTH_GETTER.call(value);
    return true;
  } catch {
    return false;
  }
}

export function hasSharedArrayBufferInternalSlot(
  value: unknown
): value is SharedArrayBuffer {
  if (!SHARED_ARRAY_BUFFER_BYTE_LENGTH_GETTER) return false;
  try {
    SHARED_ARRAY_BUFFER_BYTE_LENGTH_GETTER.call(value);
    return true;
  } catch {
    return false;
  }
}

export function intrinsicUint8ArrayView(
  value: unknown
): Readonly<{
  buffer: ArrayBuffer | SharedArrayBuffer;
  byteOffset: number;
  byteLength: number;
}> | null {
  if (
    !TYPED_ARRAY_TAG_GETTER ||
    !TYPED_ARRAY_BUFFER_GETTER ||
    !TYPED_ARRAY_BYTE_OFFSET_GETTER ||
    !TYPED_ARRAY_BYTE_LENGTH_GETTER
  ) return null;
  try {
    if (TYPED_ARRAY_TAG_GETTER.call(value) !== "Uint8Array") return null;
    return Object.freeze({
      buffer: TYPED_ARRAY_BUFFER_GETTER.call(value) as
        | ArrayBuffer
        | SharedArrayBuffer,
      byteOffset: TYPED_ARRAY_BYTE_OFFSET_GETTER.call(value) as number,
      byteLength: TYPED_ARRAY_BYTE_LENGTH_GETTER.call(value) as number,
    });
  } catch {
    return null;
  }
}
