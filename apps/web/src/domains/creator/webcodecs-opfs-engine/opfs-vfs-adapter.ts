/**
 * OPFS(`navigator.storage.getDirectory`) 어댑터 · 메모리 VFS 폴백 · 콘텐츠 주소 해싱(FNV-1a / SHA-256).
 *
 * - OPFS API가 없는 런타임만 메모리를 사용한다. 접근·용량 오류는 호출자에게 전달한다.
 * - WebCrypto SHA-256과 순수 TypeScript 결정적 SHA-256 폴백 및 고속 64비트 FNV-1a 해시를 제공한다.
 */

export type VfsBackendKind = "opfs" | "memory-vfs";
export type VcsHashAlgorithm = "sha-256" | "fnv1a-64";

export interface OpfsWritableLike {
  write(data: Uint8Array | ArrayBuffer | string): Promise<void>;
  close(): Promise<void>;
  abort?: () => Promise<void>;
}

export interface OpfsFileHandleLike {
  getFile(): Promise<{ arrayBuffer(): Promise<ArrayBuffer> }>;
  createWritable(): Promise<OpfsWritableLike>;
}

export interface OpfsDirectoryHandleLike {
  getDirectoryHandle(name: string, options?: { readonly create?: boolean }): Promise<OpfsDirectoryHandleLike>;
  getFileHandle(name: string, options?: { readonly create?: boolean }): Promise<OpfsFileHandleLike>;
  removeEntry(name: string, options?: { readonly recursive?: boolean }): Promise<void>;
  keys?: () => AsyncIterable<string>;
}

export interface OpfsVfsAdapter {
  readonly backendKind: VfsBackendKind;
  readFile(relPath: string): Promise<Uint8Array | null>;
  writeFile(relPath: string, data: Uint8Array): Promise<void>;
  deleteFile(relPath: string): Promise<void>;
  exists(relPath: string): Promise<boolean>;
  listFiles(dirPath: string): Promise<readonly string[]>;
}

const SHA256_K: readonly number[] = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];

function rotr32(x: number, n: number): number {
  return (x >>> n) | (x << (32 - n));
}

/** 64비트 FNV-1a 결정적 해시(16자리 소문자 16진 문자열). */
export function hashBytesFnv1a64Hex(bytes: Uint8Array): string {
  let hash = BigInt("0xcbf29ce484222325");
  const prime = BigInt("0x100000001b3");
  const mask = BigInt("0xffffffffffffffff");
  for (let i = 0; i < bytes.length; i += 1) {
    hash ^= BigInt(bytes[i] ?? 0);
    hash = (hash * prime) & mask;
  }
  return hash.toString(16).padStart(16, "0");
}

/** 순수 TypeScript 결정적 SHA-256 구현(WebCrypto 미지원/jsdom 폴백용). */
export function hashBytesSha256PureHex(bytes: Uint8Array): string {
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const buf = new Uint8Array(paddedLen);
  buf.set(bytes);
  buf[bytes.length] = 0x80;
  const view = new DataView(buf.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);
  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i += 1) w[i] = view.getUint32(offset + i * 4, false);
    for (let i = 16; i < 64; i += 1) {
      const w15 = w[i - 15] ?? 0;
      const w2 = w[i - 2] ?? 0;
      const s0 = rotr32(w15, 7) ^ rotr32(w15, 18) ^ (w15 >>> 3);
      const s1 = rotr32(w2, 17) ^ rotr32(w2, 19) ^ (w2 >>> 10);
      w[i] = ((w[i - 16] ?? 0) + s0 + (w[i - 7] ?? 0) + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i += 1) {
      const s1 = rotr32(e, 6) ^ rotr32(e, 11) ^ rotr32(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + s1 + ch + (SHA256_K[i] ?? 0) + (w[i] ?? 0)) >>> 0;
      const s0 = rotr32(a, 2) ^ rotr32(a, 13) ^ rotr32(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (s0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7].map((v) => v.toString(16).padStart(8, "0")).join("");
}

/** 지정 알고리즘으로 콘텐츠 주소 해시를 계산한다(WebCrypto SHA-256 우선, 안전 폴백 포함). */
export async function computeContentAddressHash(
  bytes: Uint8Array,
  algorithm: VcsHashAlgorithm = "sha-256",
): Promise<string> {
  if (algorithm === "fnv1a-64") {
    return `fnv1a64-${hashBytesFnv1a64Hex(bytes)}`;
  }
  const subtle = globalThis.crypto?.subtle;
  if (subtle && typeof subtle.digest === "function") {
    try {
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      const digest = await subtle.digest("SHA-256", copy.buffer);
      const hex = Array.from(new Uint8Array(digest))
        .map((byte) => byte.toString(16).padStart(2, "0"))
        .join("");
      return `sha256-${hex}`;
    } catch {
      // jsdom cross-realm ArrayBuffer 거부 등 예외 시 순수 TS SHA-256으로 안전 폴백한다.
    }
  }
  return `sha256-${hashBytesSha256PureHex(bytes)}`;
}

export function normalizeVfsRelPath(relPath: string): string {
  return relPath
    .split("/")
    .map((part) => part.trim())
    .filter((part) => part.length > 0 && part !== "." && part !== "..")
    .join("/");
}

function isNotFoundError(error: unknown): boolean {
  return typeof error === "object" && error !== null && "name" in error && error.name === "NotFoundError";
}

/** 테스트·미지원 브라우저용 메모리 VFS 어댑터(웹 스토리지 비사용). */
export class InMemoryVfsAdapter implements OpfsVfsAdapter {
  readonly backendKind: VfsBackendKind = "memory-vfs";
  private readonly fileEntries = new Map<string, Uint8Array>();

  async readFile(relPath: string): Promise<Uint8Array | null> {
    const found = this.fileEntries.get(normalizeVfsRelPath(relPath));
    return found ? new Uint8Array(found) : null;
  }

  async writeFile(relPath: string, data: Uint8Array): Promise<void> {
    this.fileEntries.set(normalizeVfsRelPath(relPath), new Uint8Array(data));
  }

  async deleteFile(relPath: string): Promise<void> {
    this.fileEntries.delete(normalizeVfsRelPath(relPath));
  }

  async exists(relPath: string): Promise<boolean> {
    return this.fileEntries.has(normalizeVfsRelPath(relPath));
  }

  async listFiles(dirPath: string): Promise<readonly string[]> {
    const prefix = normalizeVfsRelPath(dirPath);
    const fullPrefix = prefix.length > 0 ? `${prefix}/` : "";
    const names = new Set<string>();
    for (const key of this.fileEntries.keys()) {
      if (!key.startsWith(fullPrefix)) continue;
      const rest = key.slice(fullPrefix.length);
      if (!rest.includes("/") && rest.length > 0) names.add(rest);
    }
    return Array.from(names).sort();
  }
}

/** 브라우저 OPFS(`FileSystemDirectoryHandle`) 기반 영구 VFS 어댑터. */
export class BrowserOpfsVfsAdapter implements OpfsVfsAdapter {
  readonly backendKind: VfsBackendKind = "opfs";
  private readonly rootHandle: OpfsDirectoryHandleLike;

  constructor(rootHandle: OpfsDirectoryHandleLike) {
    this.rootHandle = rootHandle;
  }

  private async resolveParent(
    relPath: string,
    create: boolean,
  ): Promise<{ readonly dir: OpfsDirectoryHandleLike; readonly fileName: string } | null> {
    const parts = normalizeVfsRelPath(relPath).split("/").filter(Boolean);
    const fileName = parts.pop();
    if (!fileName) return null;
    let current = this.rootHandle;
    for (const seg of parts) {
      try {
        current = await current.getDirectoryHandle(seg, { create });
      } catch (error) {
        if (!create && isNotFoundError(error)) return null;
        throw error;
      }
    }
    return { dir: current, fileName };
  }

  async readFile(relPath: string): Promise<Uint8Array | null> {
    const resolved = await this.resolveParent(relPath, false);
    if (!resolved) return null;
    try {
      const fh = await resolved.dir.getFileHandle(resolved.fileName, { create: false });
      const file = await fh.getFile();
      return new Uint8Array(await file.arrayBuffer());
    } catch (error) {
      if (isNotFoundError(error)) return null;
      throw error;
    }
  }

  async writeFile(relPath: string, data: Uint8Array): Promise<void> {
    const resolved = await this.resolveParent(relPath, true);
    if (!resolved) throw new Error("저장할 파일 경로가 비어 있어요.");
    const fh = await resolved.dir.getFileHandle(resolved.fileName, { create: true });
    const writable = await fh.createWritable();
    try {
      await writable.write(new Uint8Array(data));
      await writable.close();
    } catch (error) {
      if (writable.abort) {
        try {
          await writable.abort();
        } catch (abortError) {
          throw new AggregateError([error, abortError], "파일을 저장하지 못했고 저장 중단도 실패했어요.", { cause: abortError });
        }
      }
      throw error;
    }
  }

  async deleteFile(relPath: string): Promise<void> {
    const resolved = await this.resolveParent(relPath, false);
    if (!resolved) return;
    try {
      await resolved.dir.removeEntry(resolved.fileName);
    } catch (error) {
      if (!isNotFoundError(error)) throw error;
    }
  }

  async exists(relPath: string): Promise<boolean> {
    const resolved = await this.resolveParent(relPath, false);
    if (!resolved) return false;
    try {
      await resolved.dir.getFileHandle(resolved.fileName, { create: false });
      return true;
    } catch (error) {
      if (isNotFoundError(error)) return false;
      throw error;
    }
  }

  async listFiles(dirPath: string): Promise<readonly string[]> {
    const parts = normalizeVfsRelPath(dirPath).split("/").filter(Boolean);
    let current = this.rootHandle;
    for (const seg of parts) {
      try {
        current = await current.getDirectoryHandle(seg, { create: false });
      } catch (error) {
        if (isNotFoundError(error)) return [];
        throw error;
      }
    }
    if (typeof current.keys !== "function") return [];
    const names: string[] = [];
    for await (const key of current.keys()) {
      names.push(key);
    }
    return names.sort();
  }
}

interface NavigatorStorageHost {
  readonly storage?: {
    readonly getDirectory?: () => Promise<OpfsDirectoryHandleLike>;
  };
}

/** OPFS API가 없을 때만 메모리를 선택하고, 기존 저장소의 접근·용량 오류는 보존한다. */
export async function createOpfsVfsAdapter(options?: {
  readonly namespaceDir?: string;
  readonly getDirectoryOverride?: () => Promise<OpfsDirectoryHandleLike>;
}): Promise<OpfsVfsAdapter> {
  const nav = (globalThis as unknown as { readonly navigator?: NavigatorStorageHost }).navigator;
  const getter = options?.getDirectoryOverride ?? nav?.storage?.getDirectory?.bind(nav.storage);
  if (typeof getter !== "function") {
    return new InMemoryVfsAdapter();
  }
  const root = await getter();
  const ns = normalizeVfsRelPath(options?.namespaceDir ?? "toonstudio-vcs");
  const target = ns.length > 0 ? await root.getDirectoryHandle(ns, { create: true }) : root;
  return new BrowserOpfsVfsAdapter(target);
}
