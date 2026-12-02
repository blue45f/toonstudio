/**
 * education-portfolio-zip.ts — 교육 포트폴리오 ZIP 생성기.
 *
 * review-delivery-zip.ts와 같은 방식의 저장형(무압축) ZIP 작성기다.
 * 새 라이브러리를 쓰지 않고 node:crypto CRC32로 만든다.
 * 포트폴리오 경로만 허용하고, 파일 수·전체 크기에 상한을 둔다.
 * 제출물 원본 파일은 education 모듈에 없으므로(제출물은 contentRef
 * 텍스트 링크·설명만 있다) ZIP에는 포트폴리오 요약 문서(JSON·마크다운)
 * 만 담는다.
 */
import { createHash } from "node:crypto";

export interface EducationPortfolioZipEntry {
  readonly path: string;
  readonly bytes: Buffer;
}

export interface EducationPortfolioZipResult {
  readonly bytes: Buffer;
  readonly sha256: string;
}

const MAX_ARCHIVE_BYTES = 20 * 1024 * 1024;
const MAX_FILES = 201;
const UTF8_FLAG = 0x0800;
const DOS_DATE_1980_01_01 = 0x0021;

const table = (() => {
  const values = new Uint32Array(256);
  for (let index = 0; index < values.length; index += 1) {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1) {
      value = (value >>> 1) ^ ((value & 1) ? 0xedb88320 : 0);
    }
    values[index] = value >>> 0;
  }
  return values;
})();

function crc32(bytes: Uint8Array): number {
  let value = 0xffffffff;
  for (const byte of bytes) {
    value = (value >>> 8) ^ (table[(value ^ byte) & 0xff] ?? 0);
  }
  return (value ^ 0xffffffff) >>> 0;
}

function safePath(value: string): Buffer {
  if (
    !/^(?:portfolio\.(?:json|md)|manifest\.json|README\.md|students\/[0-9a-f-]{36}\/portfolio\.(?:json|md))$/u.test(
      value,
    )
  ) {
    throw new Error("education_portfolio_zip_path");
  }
  const bytes = Buffer.from(value, "utf8");
  if (bytes.length === 0 || bytes.length > 240) {
    throw new Error("education_portfolio_zip_path");
  }
  return bytes;
}

function localHeader(name: Buffer, data: Buffer, checksum: number): Buffer {
  const header = Buffer.alloc(30 + name.length);
  header.writeUInt32LE(0x04034b50, 0);
  header.writeUInt16LE(20, 4);
  header.writeUInt16LE(UTF8_FLAG, 6);
  header.writeUInt16LE(0, 8);
  header.writeUInt16LE(0, 10);
  header.writeUInt16LE(DOS_DATE_1980_01_01, 12);
  header.writeUInt32LE(checksum, 14);
  header.writeUInt32LE(data.length, 18);
  header.writeUInt32LE(data.length, 22);
  header.writeUInt16LE(name.length, 26);
  header.writeUInt16LE(0, 28);
  name.copy(header, 30);
  return header;
}

function centralHeader(
  name: Buffer,
  data: Buffer,
  checksum: number,
  offset: number,
): Buffer {
  const header = Buffer.alloc(46 + name.length);
  header.writeUInt32LE(0x02014b50, 0);
  header.writeUInt16LE(20, 4);
  header.writeUInt16LE(20, 6);
  header.writeUInt16LE(UTF8_FLAG, 8);
  header.writeUInt16LE(0, 10);
  header.writeUInt16LE(0, 12);
  header.writeUInt16LE(DOS_DATE_1980_01_01, 14);
  header.writeUInt32LE(checksum, 16);
  header.writeUInt32LE(data.length, 20);
  header.writeUInt32LE(data.length, 24);
  header.writeUInt16LE(name.length, 28);
  header.writeUInt16LE(0, 30);
  header.writeUInt16LE(0, 32);
  header.writeUInt16LE(0, 34);
  header.writeUInt16LE(0, 36);
  header.writeUInt32LE(0, 38);
  header.writeUInt32LE(offset, 42);
  name.copy(header, 46);
  return header;
}

export function buildEducationPortfolioZip(
  entries: readonly EducationPortfolioZipEntry[],
): EducationPortfolioZipResult {
  if (
    entries.length < 1 ||
    entries.length > MAX_FILES ||
    new Set(entries.map((entry) => entry.path)).size !== entries.length
  ) {
    throw new Error("education_portfolio_zip_entries");
  }
  const local: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  let sourceBytes = 0;
  for (const entry of entries) {
    const name = safePath(entry.path);
    const data = Buffer.from(entry.bytes);
    const checksum = crc32(data);
    if (data.length <= 0) throw new Error("education_portfolio_zip_empty");
    sourceBytes += data.length;
    if (sourceBytes > MAX_ARCHIVE_BYTES) {
      throw new Error("education_portfolio_zip_budget");
    }
    const header = localHeader(name, data, checksum);
    local.push(header, data);
    central.push(centralHeader(name, data, checksum, offset));
    offset += header.length + data.length;
  }
  const centralOffset = offset;
  const centralBytes = central.reduce((sum, item) => sum + item.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralBytes, 12);
  end.writeUInt32LE(centralOffset, 16);
  end.writeUInt16LE(0, 20);
  const bytes = Buffer.concat([...local, ...central, end]);
  if (bytes.length > MAX_ARCHIVE_BYTES) {
    throw new Error("education_portfolio_zip_budget");
  }
  return { bytes, sha256: createHash("sha256").update(bytes).digest("hex") };
}
