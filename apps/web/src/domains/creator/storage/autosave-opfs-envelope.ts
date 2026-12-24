/** 자동저장 체크포인트 하나의 바이트. 원고 글과 그 요약을 봉투에 담고, 읽을 때 같은 요약인지 확인한다. */
import {
  parseStudioAutosaveEnvelope,
  readStudioAutosaveDocument,
  serializeStudioAutosaveSegments,
  StudioAutosaveUnsupportedVersionError,
  type StudioAutosavePayload,
} from "../studio-autosave";
import { sha256HexInBackground, sha256HexPortable } from "../studio-sha256";

import { StudioAutosaveOpfsError } from "./autosave-opfs-error";
import { encodeStudioJsonSegments, nestStudioJsonSegments, type StudioJsonSegment } from "./studio-json-segments";

const STUDIO_AUTOSAVE_OPFS_ENVELOPE_KIND =
  "toonspectrum:studio-autosave-opfs-checkpoint" as const;
const STUDIO_AUTOSAVE_OPFS_ENVELOPE_VERSION = 1 as const;

export const MAX_AUTOSAVE_BYTES = 256 * 1024 * 1024;
/** 이보다 작은 원고는 바로 요약해도 몇 ms 라 다른 스레드로 넘기지 않는다. */
const BACKGROUND_DIGEST_MIN_BYTES = 256 * 1024;
const SHA_256_HEX = /^[a-f0-9]{64}$/u;
const TEXT_ENCODER = new TextEncoder();
const TEXT_DECODER = new TextDecoder("utf-8", { fatal: true });

type StudioAutosaveOpfsEnvelope = Readonly<{
  kind: typeof STUDIO_AUTOSAVE_OPFS_ENVELOPE_KIND;
  version: typeof STUDIO_AUTOSAVE_OPFS_ENVELOPE_VERSION;
  state: "snapshot" | "cleared";
  savedAt: string;
  autosaveKeyDigest: string;
  payloadDigest: string | null;
  payload: string | null;
}>;

function isPlainExactRecord(
  value: unknown,
  keys: readonly string[],
): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) return false;
  const descriptors = Object.getOwnPropertyDescriptors(value);
  const ownKeys = Reflect.ownKeys(descriptors);
  return (
    ownKeys.length === keys.length
    && ownKeys.every((key) => typeof key === "string")
    && keys.every((key) => {
      const descriptor = descriptors[key];
      return descriptor !== undefined
        && descriptor.enumerable
        && "value" in descriptor
        && descriptor.get === undefined
        && descriptor.set === undefined;
    })
  );
}

function validSavedAt(value: unknown): value is string {
  return (
    typeof value === "string"
    && value.length >= 20
    && value.length <= 64
    && Number.isFinite(Date.parse(value))
  );
}

export function autosaveKeyDigest(autosaveKey: string): string {
  return sha256HexPortable(TEXT_ENCODER.encode(autosaveKey));
}

export async function encodeStudioAutosaveOpfsEnvelope(
  autosaveKey: string,
  state: "snapshot" | "cleared",
  savedAt: string,
  payload: StudioAutosavePayload | null,
): Promise<Uint8Array<ArrayBuffer>> {
  if (!validSavedAt(savedAt)) {
    throw new StudioAutosaveOpfsError("invalidTimestamp");
  }
  const head = {
    kind: STUDIO_AUTOSAVE_OPFS_ENVELOPE_KIND,
    version: STUDIO_AUTOSAVE_OPFS_ENVELOPE_VERSION,
    state,
    savedAt,
    autosaveKeyDigest: autosaveKeyDigest(autosaveKey),
  } as const;
  if (payload === null) {
    return TEXT_ENCODER.encode(JSON.stringify({
      ...head, payloadDigest: null, payload: null,
    } satisfies StudioAutosaveOpfsEnvelope));
  }
  // 그림은 문자열에서 바이트로 한 번만 옮기고 봉투는 그 바이트를 복사한다. 두 바이트 묶음은 저장이 끝나면 버린다.
  const encoded = new Map<StudioJsonSegment, Uint8Array>();
  const serialized = serializeStudioAutosaveSegments(payload);
  const payloadDigest = await sha256HexInBackground(encodeStudioJsonSegments(serialized, encoded));
  return encodeStudioJsonSegments(nestStudioJsonSegments({ ...head, payloadDigest }, "payload", serialized), encoded);
}

/** 체크포인트를 확인하고 봉투의 상태와 되살린 원고를 낸다. 지운 원고의 `document` 는 null 이다. */
export async function decodeStudioAutosaveOpfsEnvelope(
  autosaveKey: string,
  bytes: Uint8Array,
): Promise<Readonly<{
  state: StudioAutosaveOpfsEnvelope["state"];
  savedAt: string;
  document: StudioAutosavePayload | null;
}>> {
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_AUTOSAVE_BYTES) {
    throw new StudioAutosaveOpfsError("checkpointTooLarge");
  }
  const text = TEXT_DECODER.decode(bytes);
  let parsed: ReturnType<typeof parseStudioAutosaveEnvelope>;
  try {
    parsed = parseStudioAutosaveEnvelope(text);
  } catch (cause) {
    if (cause instanceof StudioAutosaveUnsupportedVersionError) throw cause;
    throw new StudioAutosaveOpfsError("checkpointNotJson");
  }
  const { value } = parsed;
  if (!isPlainExactRecord(value, [
    "kind",
    "version",
    "state",
    "savedAt",
    "autosaveKeyDigest",
    "payloadDigest",
    "payload",
  ])) {
    throw new StudioAutosaveOpfsError("checkpointSchema");
  }
  if (
    value.kind !== STUDIO_AUTOSAVE_OPFS_ENVELOPE_KIND
    || value.version !== STUDIO_AUTOSAVE_OPFS_ENVELOPE_VERSION
    || (value.state !== "snapshot" && value.state !== "cleared")
    || !validSavedAt(value.savedAt)
    || typeof value.autosaveKeyDigest !== "string"
    || !SHA_256_HEX.test(value.autosaveKeyDigest)
    || value.autosaveKeyDigest !== autosaveKeyDigest(autosaveKey)
  ) {
    throw new StudioAutosaveOpfsError("checkpointIdentity");
  }
  if (value.state === "cleared") {
    if (value.payload !== null || value.payloadDigest !== null) {
      throw new StudioAutosaveOpfsError("deletedCheckpointPayload");
    }
    return Object.freeze({ state: value.state, savedAt: value.savedAt, document: null });
  }
  if (
    typeof value.payload !== "string"
    || typeof value.payloadDigest !== "string"
    || !SHA_256_HEX.test(value.payloadDigest)
  ) {
    throw new StudioAutosaveOpfsError("payloadIntegrity");
  }
  const payload = TEXT_ENCODER.encode(value.payload);
  const digest = payload.byteLength < BACKGROUND_DIGEST_MIN_BYTES
    ? sha256HexPortable(payload)
    : await sha256HexInBackground(payload);
  if (digest !== value.payloadDigest) throw new StudioAutosaveOpfsError("payloadIntegrity");
  const document = readStudioAutosaveDocument(parsed.document);
  if (!document) throw new StudioAutosaveOpfsError("payloadNotDocument");
  return Object.freeze({ state: value.state, savedAt: value.savedAt, document });
}
