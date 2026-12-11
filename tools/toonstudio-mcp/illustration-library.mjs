import { createHash, randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { access, lstat, mkdir, open, opendir, realpath, rename, rm } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { crc32, inflateSync } from "node:zlib";

const MAX_BYTES = 12 * 1024 * 1024;
const MAX_RASTER_BYTES = 64 * 1024 * 1024;
const RECORD_ID = /^[a-f0-9]{64}$/u;
const PNG_MAGIC = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const MIME = new Map([["image/png", "png"], ["image/jpeg", "jpg"]]);
const sha256 = value => createHash("sha256").update(value).digest("hex");
const validKind = kind => kind === "comic" || kind === "character";
const validId = id => typeof id === "string" && RECORD_ID.test(id);
const validOperation = id => typeof id === "string" && /^[A-Za-z0-9][A-Za-z0-9._:-]{15,127}$/u.test(id);
const failure = code => ({ ok: false, code });

function exactFields(value, fields) {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    && Object.keys(value).length === fields.length && fields.every(key => Object.hasOwn(value, key));
}

function validDescription({ kind, title, styleId, images }) {
  return validKind(kind) && typeof title === "string" && title.trim().length > 0 && title.length <= 160
    && !/[\p{Cc}\p{Cf}]|data:image\/|bearer\s+|(?:token|api[_-]?key)\s*[:=]/iu.test(title)
    && typeof styleId === "string" && /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$/u.test(styleId)
    && Array.isArray(images) && images.length >= 1 && images.length <= (kind === "comic" ? 5 : 1);
}

function dimensionsSafe(width, height) {
  return width > 0 && height > 0 && width <= 8192 && height <= 8192;
}

// 생성 결과는 정지 화상만 보관한다. PNG의 청크·CRC·압축 해제 크기·행 필터를 모두 확인한다.
function validPng(bytes) {
  if (!bytes.subarray(0, 8).equals(PNG_MAGIC)) return false;
  const data = [];
  let rowLength = 0;
  let height = 0;
  let indexed = false;
  let palette = false;
  let closedData = false;
  for (let offset = 8; offset + 12 <= bytes.length;) {
    const size = bytes.readUInt32BE(offset);
    const end = offset + 8 + size;
    if (end + 4 > bytes.length || bytes.readUInt32BE(end) !== crc32(bytes.subarray(offset + 4, end))) return false;
    const type = bytes.toString("latin1", offset + 4, offset + 8);
    const body = bytes.subarray(offset + 8, end);
    if (offset === 8 && type !== "IHDR") return false;
    if (type === "IHDR") {
      if (offset !== 8 || size !== 13) return false;
      const width = body.readUInt32BE(0);
      height = body.readUInt32BE(4);
      const depth = body[8];
      const color = body[9];
      const channels = [1, 0, 3, 1, 2, 0, 4][color];
      indexed = color === 3;
      if (!dimensionsSafe(width, height) || !channels || body[10] || body[11] || body[12]
        || ![1, 2, 4, 8, 16].includes(depth) || (indexed && depth === 16)
        || (depth < 8 && !indexed && color !== 0)) return false;
      rowLength = 1 + Math.ceil(width * channels * depth / 8);
      if (height * rowLength > MAX_RASTER_BYTES) return false;
    } else if (type === "PLTE") {
      if (palette || data.length || size === 0 || size > 768 || size % 3) return false;
      palette = true;
    } else if (type === "IDAT") {
      if (closedData || (indexed && !palette)) return false;
      data.push(body);
    } else if (type === "IEND") {
      if (size !== 0 || end + 4 !== bytes.length || !data.length) return false;
      const compressed = Buffer.concat(data);
      const raw = inflateSync(compressed, { maxOutputLength: rowLength * height, info: true });
      if (raw.engine.bytesWritten !== compressed.length || raw.buffer.length !== rowLength * height) return false;
      for (let pos = 0; pos < raw.buffer.length; pos += rowLength) if (raw.buffer[pos] > 4) return false;
      return true;
    } else {
      if (!/^[a-z][A-Za-z][A-Z][A-Za-z]$/u.test(type) || ["acTL", "fcTL", "fdAT"].includes(type)) return false;
      if (data.length) closedData = true;
    }
    offset = end + 4;
  }
  return false;
}

// JPEG는 순차·점진 프레임의 크기와 세그먼트 경계, 스캔 데이터 및 종료 마커를 검사한다.
function validJpeg(bytes) {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return false;
  let frame = false;
  let quantization = false;
  let huffman = false;
  let scanned = false;
  let pos = 2;
  while (pos < bytes.length) {
    if (bytes[pos++] !== 0xff) return false;
    while (bytes[pos] === 0xff) pos++;
    const marker = bytes[pos++];
    if (marker === 0xd9) return scanned && pos === bytes.length;
    if (pos + 2 > bytes.length) return false;
    const length = bytes.readUInt16BE(pos);
    if (length < 2 || pos + length > bytes.length) return false;
    const payload = bytes.subarray(pos + 2, pos + length);
    pos += length;
    if (marker >= 0xc0 && marker <= 0xc2) {
      if (frame || payload.length < 9 || payload[0] !== 8 || ![1, 3, 4].includes(payload[5])
        || payload.length !== 6 + 3 * payload[5]
        || !dimensionsSafe(payload.readUInt16BE(3), payload.readUInt16BE(1))) return false;
      frame = true;
    } else if (marker === 0xdb) {
      if (payload.length < 65) return false;
      quantization = true;
    } else if (marker === 0xc4) {
      if (payload.length < 18) return false;
      huffman = true;
    } else if (marker === 0xda) {
      if (!frame || !quantization || !huffman || !payload[0] || payload[0] > 4
        || payload.length !== 4 + 2 * payload[0]) return false;
      const start = pos;
      while (pos < bytes.length) {
        if (bytes[pos] !== 0xff) { pos++; continue; }
        if (bytes[pos + 1] === 0 || (bytes[pos + 1] >= 0xd0 && bytes[pos + 1] <= 0xd7)) pos += 2;
        else break;
      }
      if (pos === start) return false;
      scanned = true;
    } else if (marker !== 0xdd && marker !== 0xfe && !(marker >= 0xe0 && marker <= 0xef)) return false;
  }
  return false;
}

function imageBytes(image) {
  if (!exactFields(image, ["base64", "mimeType"]) || !MIME.has(image.mimeType)
    || typeof image.base64 !== "string" || !image.base64.length || image.base64.length > MAX_BYTES / 3 * 4) return null;
  const bytes = Buffer.from(image.base64, "base64");
  if (bytes.toString("base64") !== image.base64) return null;
  const valid = image.mimeType === "image/png" ? validPng(bytes) : validJpeg(bytes);
  return valid ? bytes : null;
}

export function isValidIllustrationImage(image) {
  try { return imageBytes(image) !== null; }
  catch { return false; }
}

class InvalidRecord extends Error {}
function check(condition) { if (!condition) throw new InvalidRecord(); }

function requireOwner(stat) {
  if (process.platform !== "win32") check(stat.uid === process.getuid() && (stat.mode & 0o077) === 0);
}

async function stateParent(path, create) {
  // macOS의 표준 /tmp와 /var 별칭 이외에는 상태 경로의 중간 링크도 허용하지 않는다.
  const anchor = process.platform === "darwin" ? path.replace(/^\/(tmp|var)(?=\/|$)/u, "/private/$1") : path;
  try { check(await realpath(anchor) === anchor); }
  catch (error) {
    if (!create || error.code !== "ENOENT" || dirname(anchor) === anchor) throw error;
    await stateParent(dirname(anchor), true);
    try { await mkdir(anchor, { mode: 0o700 }); }
    catch (cause) { if (cause.code !== "EEXIST") throw cause; }
    check(await realpath(anchor) === anchor);
  }
  return anchor;
}

async function privateDirectory(path, create) {
  if (create) {
    try { await mkdir(path, { mode: 0o700 }); }
    catch (error) { if (error.code !== "EEXIST") throw error; }
  }
  const stat = await lstat(path);
  check(stat.isDirectory() && await realpath(path) === path);
  requireOwner(stat);
}

async function readPrivate(path, maxBytes) {
  const before = await lstat(path);
  check(before.isFile() && before.nlink === 1 && before.size > 0 && before.size <= maxBytes);
  requireOwner(before);
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const actual = await file.stat();
    check(actual.dev === before.dev && actual.ino === before.ino && actual.nlink === 1 && actual.size === before.size);
    const bytes = Buffer.alloc(actual.size + 1);
    let count = 0;
    while (count < bytes.length) {
      const { bytesRead } = await file.read(bytes, count, bytes.length - count, count);
      if (!bytesRead) break;
      count += bytesRead;
    }
    check(count === actual.size);
    return bytes.subarray(0, count);
  } finally { await file.close(); }
}

async function writePrivate(path, data) {
  const file = await open(path, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600);
  try { await file.writeFile(data); await file.sync(); }
  finally { await file.close(); }
}

async function syncDirectory(path) {
  if (process.platform === "win32") return;
  const handle = await open(path, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW);
  try { await handle.sync(); }
  finally { await handle.close(); }
}

const pageName = (index, mimeType) => `page-0${index + 1}.${MIME.get(mimeType)}`;

function summary(record) {
  const { id, kind, title, styleId, createdAt } = record;
  return { id, kind, title, styleId, createdAt, pageCount: record.images.length, storage: "local-device" };
}

function validRecord(record, owner, id) {
  return exactFields(record, ["version", "owner", "id", "kind", "title", "styleId", "createdAt", "images"])
    && record.version === 1 && record.owner === owner && record.id === id && validDescription(record)
    && typeof record.createdAt === "string" && Number.isFinite(Date.parse(record.createdAt))
    && new Date(record.createdAt).toISOString() === record.createdAt
    && record.images.every(image => exactFields(image, ["mimeType", "byteLength", "sha256"])
      && MIME.has(image.mimeType) && Number.isSafeInteger(image.byteLength)
      && image.byteLength > 0 && image.byteLength <= MAX_BYTES && validId(image.sha256));
}

/** 서명 세션의 소유자별로 이 기기에만 보관한다. 원고·토큰·원본 base64는 기록하거나 반환하지 않는다. */
export function createIllustrationLibrary({ stateFile, ownerId } = {}) {
  const configured = typeof stateFile === "string" && stateFile.trim().length > 0
    && typeof ownerId === "string" && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,159}$/u.test(ownerId);
  const owner = configured ? sha256(ownerId) : "";
  const state = configured ? resolve(stateFile) : "";
  const rootName = basename(state) + ".illustrations";
  const recordId = operationId => sha256(JSON.stringify([owner, operationId]));

  async function directory(create) {
    if (!configured) throw new Error("invalid-scope");
    const anchor = await stateParent(dirname(state), create);
    const root = join(anchor, rootName);
    await privateDirectory(root, create);
    const path = join(root, owner);
    await privateDirectory(path, create);
    return path;
  }

  async function manifest(directoryPath, id) {
    const path = join(directoryPath, id);
    await privateDirectory(path, false);
    try {
      const bytes = await readPrivate(join(path, "record.json"), 8192);
      const wrapper = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
      check(exactFields(wrapper, ["record", "digest"]) && validRecord(wrapper.record, owner, id)
        && sha256(JSON.stringify(wrapper.record)) === wrapper.digest);
      return wrapper.record;
    } catch (error) {
      if (error instanceof SyntaxError || error instanceof TypeError || error.code === "ENOENT") throw new InvalidRecord();
      throw error;
    }
  }

  async function detail(directoryPath, record) {
    const images = [];
    const path = join(directoryPath, record.id);
    await privateDirectory(path, false);
    for (const [index, metadata] of record.images.entries()) {
      const name = pageName(index, metadata.mimeType);
      let bytes;
      try { bytes = await readPrivate(join(path, name), metadata.byteLength); }
      catch (error) { if (error.code === "ENOENT") throw new InvalidRecord(); throw error; }
      check(bytes.length === metadata.byteLength && sha256(bytes) === metadata.sha256);
      images.push({ ...metadata, page: index + 1, fileName: [rootName, owner, record.id, name].join("/") });
    }
    return { ...summary(record), images };
  }

  // 생성 전에는 장수·쓰기 경로와 이 작업의 기존 기록만 확인한다. 실행 예약은 계정 원장이 맡는다.
  async function checkOperation(input) {
    if (!exactFields(input, ["operationId", "kind", "title", "styleId", "pageCount"])
      || !validOperation(input.operationId) || !Number.isSafeInteger(input.pageCount)
      || input.pageCount < 1 || input.pageCount > 5
      || !validDescription({ ...input, images: Array(input.pageCount) })) return failure("invalid-input");
    const id = recordId(input.operationId);
    const path = await directory(true);
    await access(path, constants.W_OK | constants.X_OK);
    try { await manifest(path, id); return failure("already-saved"); }
    catch (error) { if (error.code === "ENOENT") return { ok: true }; throw error; }
  }

  async function save(input) {
    let pages;
    try {
      if (!exactFields(input, ["operationId", "kind", "title", "styleId", "images"])
        || !validOperation(input.operationId)
        || !validDescription(input)) return failure("invalid-input");
      pages = Array.from(input.images, image => ({ bytes: imageBytes(image), mimeType: image.mimeType }));
      if (pages.some(page => !page.bytes)) return failure("invalid-input");
    } catch { return failure("invalid-input"); }
    const { operationId, kind, title, styleId } = input;
    const id = recordId(operationId);
    const record = { version: 1, owner, id, kind, title, styleId, createdAt: new Date().toISOString(),
      images: pages.map(({ bytes, mimeType }) => ({ mimeType, byteLength: bytes.length, sha256: sha256(bytes) })) };
    const path = await directory(true);
    const target = join(path, id);
    try {
      await detail(path, await manifest(path, id));
      return failure("already-saved");
    } catch (error) { if (error.code !== "ENOENT") throw error; }
    const pending = join(path, ".pending-" + randomUUID());
    await mkdir(pending, { mode: 0o700 });
    let committed = false;
    try {
      for (const [index, page] of pages.entries()) await writePrivate(join(pending, pageName(index, page.mimeType)), page.bytes);
      await writePrivate(join(pending, "record.json"), JSON.stringify({ record, digest: sha256(JSON.stringify(record)) }));
      await syncDirectory(pending);
      await privateDirectory(path, false);
      try {
        // 기존 결과 폴더가 비어 있지 않으므로 동시 저장도 한 번만 확정된다.
        await rename(pending, target);
      } catch (error) {
        if (["ENOTEMPTY", "EEXIST", "ENOTDIR", "EPERM"].includes(error.code)) {
          await detail(path, await manifest(path, id));
          return failure("already-saved");
        }
        throw error;
      }
      committed = true;
      await syncDirectory(path);
      return { ok: true, item: await detail(path, await manifest(path, id)) };
    } finally {
      if (!committed) {
        await privateDirectory(path, false);
        await rm(pending, { force: true, recursive: true });
      }
    }
  }

  async function list(kind) {
    if (!validKind(kind)) return failure("invalid-input");
    let path;
    try { path = await directory(false); }
    catch (error) { if (error.code === "ENOENT") return { ok: true, items: [] }; throw error; }
    const recent = [];
    for await (const entry of await opendir(path)) {
      if (entry.name.startsWith(".pending-")) continue;
      check(validId(entry.name) && entry.isDirectory());
      const record = await manifest(path, entry.name);
      if (record.kind !== kind) continue;
      recent.push(record);
      recent.sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));
      if (recent.length > 10) recent.pop();
    }
    const items = [];
    for (const record of recent) {
      const { images } = await detail(path, record);
      const item = summary(record);
      items.push(kind === "character" ? { ...item, fileName: images[0].fileName } : item);
    }
    return { ok: true, items };
  }

  async function get(kind, id) {
    if (!validKind(kind) || !validId(id)) return failure("invalid-input");
    try {
      const path = await directory(false);
      const record = await manifest(path, id);
      if (record.kind !== kind) return failure("not-found");
      return { ok: true, item: await detail(path, record) };
    } catch (error) { if (error.code === "ENOENT") return failure("not-found"); throw error; }
  }

  const guard = method => async (...args) => {
    try { return await method(...args); }
    catch (error) { return failure(error instanceof InvalidRecord ? "corrupt-record" : "storage-unavailable"); }
  };
  return { check: guard(checkOperation), save: guard(save), list: guard(list), get: guard(get) };
}
