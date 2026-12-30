import * as Y from "yjs";
import { sha256HexPortable } from "@toonstudio/contracts/sha256-portable";
import { STUDIO_OFFLINE_BRANCH_LIMITS } from "./studio-offline-branch-contract";

// A journal is a detached, immutable full snapshot, not a raw incremental Y.Doc
// replica. Peers merge validated semantic records in the engine; combining raw
// updates could otherwise silently choose a winner or apply a delete set.
export const STUDIO_OFFLINE_BRANCH_YJS_ROOT = "studioOfflineBranchYjsV1";
const textEncoder = new TextEncoder();

function canonicalJson(value: unknown): string {
  return JSON.stringify(value, (_key, entry: unknown) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) return entry;
    return Object.fromEntries(Object.entries(entry).sort(([left], [right]) =>
      left < right ? -1 : left > right ? 1 : 0));
  });
}

export function studioOfflineBranchSemanticDigest(value: unknown): string {
  return sha256HexPortable(textEncoder.encode(canonicalJson(value)));
}

export function encodeStudioOfflineBranchYjsDocument(value: unknown): Uint8Array {
  const serialized = canonicalJson(value);
  const doc = new Y.Doc();
  try {
    doc.getArray<string>(STUDIO_OFFLINE_BRANCH_YJS_ROOT).push([serialized]);
    const bytes = Y.encodeStateAsUpdate(doc);
    if (bytes.byteLength > STUDIO_OFFLINE_BRANCH_LIMITS.maxDocumentBytes) {
      throw new Error("offline branch document byte budget is exceeded");
    }
    return bytes;
  } finally {
    doc.destroy();
  }
}

export function decodeStudioOfflineBranchYjsDocument(bytes: Uint8Array): unknown {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength === 0
    || bytes.byteLength > STUDIO_OFFLINE_BRANCH_LIMITS.maxDocumentBytes) {
    throw new Error("offline branch document bytes are invalid");
  }
  const doc = new Y.Doc();
  try {
    // Only one immutable record from a single fresh snapshot is valid. Reject
    // merged updates, tombstones and delete-only updates before applying them.
    const decoded = Y.decodeUpdate(bytes);
    if (decoded.structs.length !== 1 || decoded.ds.clients.size !== 0) {
      throw new Error("offline branch snapshot must have exactly one immutable record");
    }
    Y.applyUpdate(doc, bytes);
    const root = doc.getArray<unknown>(STUDIO_OFFLINE_BRANCH_YJS_ROOT);
    if (doc.share.size !== 1 || root.length !== 1) throw new Error("offline branch snapshot root is invalid");
    const serialized = root.get(0);
    if (typeof serialized !== "string") throw new Error("offline branch snapshot content is invalid");
    const parsed: unknown = JSON.parse(serialized);
    if (canonicalJson(parsed) !== serialized) throw new Error("offline branch snapshot is not canonical");
    const encoded = Y.encodeStateAsUpdate(doc);
    if (encoded.byteLength !== bytes.byteLength || encoded.some((byte, index) => byte !== bytes[index])) {
      throw new Error("offline branch snapshot has trailing or incompatible bytes");
    }
    return parsed;
  } catch (cause) {
    throw new Error("offline branch document encoding is invalid", { cause });
  } finally {
    doc.destroy();
  }
}
