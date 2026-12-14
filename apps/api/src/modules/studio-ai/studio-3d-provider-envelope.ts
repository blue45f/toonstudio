import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

import { ServiceUnavailableException } from "@nestjs/common";

export function providerIdentity(value: unknown, depth = 0): unknown | undefined {
  if (depth > 8 || !value || typeof value !== "object") return undefined;
  const object = value as Record<string, unknown>;
  const keys = Object.keys(object).map((key) => key.toLowerCase());
  if (keys.some((key) => key === "taskid" || key === "task_id" || key === "uuid" || key === "taskuuid")) return value;
  for (const entry of Object.values(object)) {
    const found = providerIdentity(entry, depth + 1);
    if (found) return found;
  }
  return undefined;
}

export function providerIdentityString(identity: unknown, names: readonly string[]): string | undefined {
  if (!identity || typeof identity !== "object") return undefined;
  const object = identity as Record<string, unknown>;
  for (const [key, value] of Object.entries(object)) {
    if (names.includes(key.toLowerCase()) && typeof value === "string" && value.trim()) return value.trim();
  }
  for (const value of Object.values(object)) {
    const found = providerIdentityString(value, names);
    if (found) return found;
  }
  return undefined;
}

export function providerState(value: unknown): string {
  const states: string[] = [];
  const visit = (entry: unknown, depth = 0): void => {
    if (depth > 7 || entry === undefined || entry === null) return;
    if (typeof entry === "string") {
      states.push(entry.toLowerCase());
      return;
    }
    if (Array.isArray(entry)) {
      entry.forEach((item) => visit(item, depth + 1));
      return;
    }
    if (typeof entry === "object") {
      for (const [key, item] of Object.entries(entry as Record<string, unknown>)) {
        if (/status|state|phase|message|error/iu.test(key)) visit(item, depth + 1);
      }
    }
  };
  visit(value);
  return states.join(" ");
}

export function modelBinary(
  value: unknown,
  depth = 0,
): { readonly bytes: Uint8Array; readonly mimeType: string; readonly filename: string } | undefined {
  if (depth > 10 || !value || typeof value !== "object") return undefined;
  const object = value as Record<string, unknown>;
  if (object.bytes instanceof Uint8Array) {
    const mimeType = typeof object.mimeType === "string" ? object.mimeType : "application/octet-stream";
    const filename = typeof object.filename === "string" ? object.filename : "generated.glb";
    if (/gltf|model|octet-stream/iu.test(mimeType) || /\.(glb|gltf)$/iu.test(filename)) {
      return Object.freeze({ bytes: object.bytes, mimeType, filename });
    }
  }
  for (const entry of Object.values(object)) {
    const found = modelBinary(entry, depth + 1);
    if (found) return found;
  }
  return undefined;
}

export function assertGlb(bytes: Uint8Array): void {
  if (bytes.byteLength < 20) throw new RangeError("generated GLB is too small.");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(0, true) !== 0x46546c67 || view.getUint32(4, true) !== 2) {
    throw new TypeError("generated artifact is not a GLB v2 container.");
  }
  if (view.getUint32(8, true) !== bytes.byteLength) throw new TypeError("generated GLB length is invalid.");
}

function sealKey(): Buffer {
  const secret = process.env.STUDIO_3D_JOB_SECRET?.trim()
    || process.env.SESSION_SECRET?.trim()
    || process.env.AUTH_SECRET?.trim();
  if (!secret) throw new ServiceUnavailableException("3D generation identity encryption is not configured.");
  return createHash("sha256").update(secret).digest();
}

export function sealIdentity(identity: unknown): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", sealKey(), iv, { authTagLength: 16 });
  const plaintext = Buffer.from(JSON.stringify(identity), "utf8");
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), ciphertext]).toString("base64url");
}

export function openIdentity(sealed: string): unknown {
  const payload = Buffer.from(sealed, "base64url");
  if (payload.byteLength < 29) throw new TypeError("sealed 3D provider identity is malformed.");
  const iv = payload.subarray(0, 12);
  const tag = payload.subarray(12, 28);
  const ciphertext = payload.subarray(28);
  const decipher = createDecipheriv("aes-256-gcm", sealKey(), iv, { authTagLength: 16 });
  decipher.setAuthTag(tag);
  return JSON.parse(Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8")) as unknown;
}
