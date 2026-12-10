import { BadRequestException } from "@nestjs/common";

const invalid = () => new BadRequestException({ code: "community_attachment_video_invalid" });

/** 크기 경계가 닫힌 ISO BMFF 컨테이너만 허용한다. 실제 재생 코덱 지원은 브라우저가 판정한다. */
export function validateCommunityMp4(bytes: Buffer): void {
  let offset = 0;
  let boxes = 0;
  let brand = false;
  let movie = false;
  let media = false;
  while (offset < bytes.length && boxes < 8192) {
    if (offset + 8 > bytes.length) throw invalid();
    const declared = bytes.readUInt32BE(offset);
    const type = bytes.toString("ascii", offset + 4, offset + 8);
    let header = 8;
    let length = declared;
    if (declared === 1) {
      if (offset + 16 > bytes.length) throw invalid();
      const extended = bytes.readBigUInt64BE(offset + 8);
      if (extended > BigInt(bytes.length)) throw invalid();
      length = Number(extended); header = 16;
    } else if (declared === 0) length = bytes.length - offset;
    if (length < header || length > bytes.length - offset) throw invalid();
    if (boxes === 0 && type !== "ftyp") throw invalid();
    if (type === "ftyp") {
      if (offset !== 0 || length < header + 8 || (length - header) % 4 !== 0) throw invalid();
      const brands: string[] = [bytes.toString("ascii", offset + header, offset + header + 4)];
      for (let at = offset + header + 8; at < offset + length; at += 4) brands.push(bytes.toString("ascii", at, at + 4));
      brand = brands.some((value) => /^(?:isom|iso[2-9]|mp41|mp42|avc1|M4V )$/u.test(value));
    }
    if (type === "moov") {
      if (movie || length <= header + 8) throw invalid();
      const content = bytes.subarray(offset + header, offset + length);
      movie = content.includes(Buffer.from("mvhd")) && content.includes(Buffer.from("trak"));
    }
    if (type === "mdat" && length > header) media = true;
    offset += length; boxes += 1;
  }
  if (offset !== bytes.length || !brand || !movie || !media) throw invalid();
}

function vint(bytes: Buffer, offset: number, id: boolean) {
  const first = bytes[offset];
  if (first === undefined || first === 0) throw invalid();
  let length = 1;
  while (length <= 8 && (first & (1 << (8 - length))) === 0) length += 1;
  if (length > (id ? 4 : 8) || offset + length > bytes.length) throw invalid();
  let value = BigInt(id ? first : first & ((1 << (8 - length)) - 1));
  for (let index = 1; index < length; index += 1) value = (value << 8n) | BigInt(bytes[offset + index]);
  const unknown = !id && value === (1n << BigInt(7 * length)) - 1n;
  if (!unknown && value > BigInt(Number.MAX_SAFE_INTEGER)) throw invalid();
  return { length, value: Number(value), unknown };
}

function element(bytes: Buffer, offset: number, boundary: number, allowUnknown = false) {
  const id = vint(bytes, offset, true);
  const size = vint(bytes, offset + id.length, false);
  const start = offset + id.length + size.length;
  if (size.unknown && !allowUnknown) throw invalid();
  const end = size.unknown ? boundary : start + size.value;
  if (start > boundary || end > boundary || end < start) throw invalid();
  return { id: id.value, start, end, unknown: size.unknown };
}

/** Matroska의 임의 문서 유형을 받지 않고 WebM의 EBML·Tracks·Cluster 경계를 확인한다. */
export function validateCommunityWebm(bytes: Buffer): void {
  const header = element(bytes, 0, bytes.length);
  if (header.id !== 0x1a45dfa3 || header.end > 4096) throw invalid();
  let offset = header.start;
  let webm = false;
  let count = 0;
  while (offset < header.end && count++ < 64) {
    const entry = element(bytes, offset, header.end);
    if (entry.id === 0x4282) webm = bytes.toString("ascii", entry.start, entry.end) === "webm";
    offset = entry.end;
  }
  if (!webm || offset !== header.end) throw invalid();
  const segment = element(bytes, header.end, bytes.length, true);
  if (segment.id !== 0x18538067 || segment.end !== bytes.length) throw invalid();
  offset = segment.start;
  let tracks = false;
  let cluster = false;
  count = 0;
  while (offset < segment.end && count++ < 8192) {
    const entry = element(bytes, offset, segment.end, true);
    if (entry.unknown && entry.id !== 0x1f43b675) throw invalid();
    if (entry.id === 0x1654ae6b) {
      const content = bytes.subarray(entry.start, entry.end);
      tracks = ["V_VP8", "V_VP9", "V_AV1"].some((codec) => content.includes(Buffer.from(codec)));
    }
    if (entry.id === 0x1f43b675 && entry.end > entry.start) cluster = true;
    offset = entry.end;
  }
  if (offset !== segment.end || !tracks || !cluster) throw invalid();
}
