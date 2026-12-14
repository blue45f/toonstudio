// 배포 카탈로그 파일 읽기 계층.
//
// 크롤링과 갱신은 로컬 수동 도구에서만 수행한다. 배포된 API는 번들된 catalog.json.gz를
// 부팅 시 한 번 읽을 뿐이며, 파일 쓰기·스탯 폴링·외부 수집 기능을 갖지 않는다.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { gunzipSync } from "node:zlib";

import type { Title } from "@toonstudio/contracts/types";

const CANDIDATES = ["apps/api/data/catalog.json.gz", "data/catalog.json.gz", "catalog.json.gz"];

type EnvLike = Partial<Record<string, string | undefined>>;

function envCatalogPath(env: EnvLike): string | null {
  const raw = env.WEBDEX_CATALOG_FILE || env.WEBDEX_CATALOG_GZ;
  return raw ? path.resolve(raw) : null;
}

// 환경변수로 경로를 지정하면 그 파일만 사용한다. 미지정이면 번들 후보를 상위 디렉터리까지 찾는다.
export function resolveCatalogFile(env: EnvLike = process.env): string | null {
  const envPath = envCatalogPath(env);
  if (envPath) return existsSync(envPath) ? envPath : null;

  let dir = process.cwd();
  for (let i = 0; i < 8; i++) {
    for (const relativePath of CANDIDATES) {
      const candidate = path.resolve(dir, relativePath);
      if (existsSync(candidate)) return candidate;
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return null;
}

interface CatalogFileWrapper {
  titles: Title[];
  sourceVersion?: string;
  runHash?: string;
}

const BYTE_TAB = 0x09;
const BYTE_LF = 0x0a;
const BYTE_CR = 0x0d;
const BYTE_SPACE = 0x20;
const BYTE_QUOTE = 0x22;
const BYTE_COMMA = 0x2c;
const BYTE_COLON = 0x3a;
const BYTE_LBRACKET = 0x5b;
const BYTE_BACKSLASH = 0x5c;
const BYTE_RBRACKET = 0x5d;
const BYTE_LBRACE = 0x7b;
const BYTE_RBRACE = 0x7d;

function isJsonWhitespace(byte: number): boolean {
  return byte === BYTE_SPACE || byte === BYTE_LF || byte === BYTE_CR || byte === BYTE_TAB;
}

function skipWhitespace(buf: Buffer, start: number): number {
  let pos = start;
  const len = buf.length;
  while (pos < len && isJsonWhitespace(buf[pos])) {
    pos += 1;
  }
  return pos;
}

function skipBomAndWhitespace(buf: Buffer): number {
  let start = 0;
  if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) {
    start = 3;
  }
  return skipWhitespace(buf, start);
}

function readJsonStringEnd(buf: Buffer, quotePos: number): number {
  let pos = quotePos + 1;
  const len = buf.length;
  while (pos < len) {
    const byte = buf[pos];
    if (byte === BYTE_BACKSLASH) {
      pos += 2;
      continue;
    }
    if (byte === BYTE_QUOTE) {
      return pos + 1;
    }
    pos += 1;
  }
  return -1;
}

function readJsonContainerEnd(buf: Buffer, startPos: number): number {
  const expectedCloses: number[] = [];
  let pos = startPos;
  const len = buf.length;
  while (pos < len) {
    const byte = buf[pos];
    if (byte === BYTE_QUOTE) {
      pos = readJsonStringEnd(buf, pos);
      if (pos < 0) return -1;
      continue;
    }
    if (byte === BYTE_LBRACE) {
      expectedCloses.push(BYTE_RBRACE);
    } else if (byte === BYTE_LBRACKET) {
      expectedCloses.push(BYTE_RBRACKET);
    } else if (byte === BYTE_RBRACE || byte === BYTE_RBRACKET) {
      if (expectedCloses.pop() !== byte) return -1;
      if (expectedCloses.length === 0) return pos + 1;
    }
    pos += 1;
  }
  return -1;
}

function readJsonValueEnd(buf: Buffer, startPos: number): number {
  if (startPos >= buf.length) return -1;
  const first = buf[startPos];
  if (first === BYTE_QUOTE) return readJsonStringEnd(buf, startPos);
  if (first === BYTE_LBRACE || first === BYTE_LBRACKET) return readJsonContainerEnd(buf, startPos);

  let pos = startPos;
  const len = buf.length;
  while (pos < len) {
    const byte = buf[pos];
    if (isJsonWhitespace(byte) || byte === BYTE_COMMA || byte === BYTE_RBRACE || byte === BYTE_RBRACKET) {
      return pos;
    }
    pos += 1;
  }
  return pos;
}

function parseTitleArrayFromBuffer(buf: Buffer, startPos: number): { titles: Title[]; nextPos: number } | null {
  if (buf[startPos] !== BYTE_LBRACKET) return null;
  const titles: Title[] = [];
  let pos = skipWhitespace(buf, startPos + 1);
  if (pos >= buf.length) return null;
  if (buf[pos] === BYTE_RBRACKET) return { titles, nextPos: pos + 1 };

  while (pos < buf.length) {
    const elemEnd = readJsonValueEnd(buf, pos);
    if (elemEnd <= pos) return null;
    const item = JSON.parse(buf.toString("utf8", pos, elemEnd)) as Title;
    titles.push(item);

    pos = skipWhitespace(buf, elemEnd);
    if (pos >= buf.length) return null;
    if (buf[pos] === BYTE_COMMA) {
      pos = skipWhitespace(buf, pos + 1);
      continue;
    }
    if (buf[pos] === BYTE_RBRACKET) {
      return { titles, nextPos: pos + 1 };
    }
    return null;
  }
  return null;
}

/**
 * 512 MiB 메모리 예산에서 50+ MiB 카탈로그 JSON 전체 문자열 할당을 피하기 위해
 * UTF-8 버퍼를 직접 훑어 `titles` 항목만 개별 파싱하고 `metadata`/`merge` 블록은 건너뛴다.
 */
export function parseCatalogBuffer(buf: Buffer): CatalogFileWrapper | null {
  try {
    let pos = skipBomAndWhitespace(buf);
    if (pos >= buf.length) return null;

    if (buf[pos] === BYTE_LBRACKET) {
      const arr = parseTitleArrayFromBuffer(buf, pos);
      if (!arr) return null;
      if (skipWhitespace(buf, arr.nextPos) !== buf.length) return null;
      return { titles: arr.titles };
    }

    if (buf[pos] !== BYTE_LBRACE) return null;
    pos = skipWhitespace(buf, pos + 1);
    if (pos >= buf.length) return null;
    if (buf[pos] === BYTE_RBRACE) return null;

    let titles: Title[] | null = null;
    let sourceVersion: string | undefined;
    let runHash: string | undefined;

    while (pos < buf.length) {
      if (buf[pos] !== BYTE_QUOTE) return null;
      const keyEnd = readJsonStringEnd(buf, pos);
      if (keyEnd <= pos) return null;
      const key = JSON.parse(buf.toString("utf8", pos, keyEnd)) as string;

      pos = skipWhitespace(buf, keyEnd);
      if (pos >= buf.length || buf[pos] !== BYTE_COLON) return null;
      pos = skipWhitespace(buf, pos + 1);
      if (pos >= buf.length) return null;

      if (key === "titles") {
        const arr = parseTitleArrayFromBuffer(buf, pos);
        if (!arr) return null;
        titles = arr.titles;
        pos = arr.nextPos;
      } else if (key === "sourceVersion" || key === "runHash") {
        const valEnd = readJsonValueEnd(buf, pos);
        if (valEnd <= pos) return null;
        const val = JSON.parse(buf.toString("utf8", pos, valEnd)) as unknown;
        if (typeof val === "string") {
          if (key === "sourceVersion") sourceVersion = val;
          else runHash = val;
        }
        pos = valEnd;
      } else {
        const valEnd = readJsonValueEnd(buf, pos);
        if (valEnd <= pos) return null;
        pos = valEnd;
      }

      pos = skipWhitespace(buf, pos);
      if (pos >= buf.length) return null;
      if (buf[pos] === BYTE_COMMA) {
        pos = skipWhitespace(buf, pos + 1);
        continue;
      }
      if (buf[pos] === BYTE_RBRACE) {
        pos = skipWhitespace(buf, pos + 1);
        if (pos !== buf.length || !Array.isArray(titles)) return null;
        return { titles, sourceVersion, runHash };
      }
      return null;
    }

    return null;
  } catch {
    return null;
  }
}

function readWrapper(file: string): CatalogFileWrapper | null {
  try {
    let rawBuf: Buffer | null = readFileSync(file);
    let jsonBuf: Buffer | null = file.endsWith(".gz") ? gunzipSync(rawBuf) : rawBuf;
    rawBuf = null;
    try {
      return parseCatalogBuffer(jsonBuf);
    } finally {
      jsonBuf = null;
    }
  } catch {
    return null;
  }
}

export function loadCatalogTitlesFromFile(env: EnvLike = process.env): {
  titles: Title[];
  sourceVersion: string;
  file: string;
  runHash: string | null;
} | null {
  const file = resolveCatalogFile(env);
  if (!file) return null;
  const wrapper = readWrapper(file);
  if (!wrapper || wrapper.titles.length === 0) return null;
  return {
    titles: wrapper.titles,
    sourceVersion: wrapper.sourceVersion ?? `file:${path.basename(file)}`,
    file,
    runHash: typeof wrapper.runHash === "string" && wrapper.runHash ? wrapper.runHash : null,
  };
}
