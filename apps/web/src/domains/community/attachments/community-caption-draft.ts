import { COMMUNITY_ATTACHMENT_TEXT_MAX_BYTES } from "@toonstudio/contracts/community-attachments";

import { parseCommunityCaptions } from "./community-video-captions";

export const CAPTION_WAVE_LIMIT = 25 * 1024 * 1024;

export function isCaptionWave(file: File) {
  return /\.wav$/iu.test(file.name) && file.size >= 46 && file.size <= CAPTION_WAVE_LIMIT;
}

/** 원본 이름, 녹음기 태그, 이미지 등 부가 청크를 보내지 않는다. PCM16 스트림 하나만 새 WAV로 쓴다. */
export async function prepareCaptionWave(source: File): Promise<File> {
  if (!isCaptionWave(source)) throw new Error("invalid-wave");
  const buffer = await source.arrayBuffer();
  const view = new DataView(buffer);
  const read = (offset: number) => view.getUint32(offset, true);
  const word = (offset: number) => view.getUint16(offset, true);
  const tag = (offset: number) => view.getUint32(offset, false);
  if (buffer.byteLength !== source.size || tag(0) !== 0x52494646 || tag(8) !== 0x57415645
    || read(4) !== source.size - 8) throw new Error("invalid-wave");

  let format = 0;
  let data = 0;
  let size = 0;
  let chunks = 0;
  for (let offset = 12; offset < source.size;) {
    if (++chunks > 1024 || offset + 8 > source.size) throw new Error("invalid-wave");
    const length = read(offset + 4);
    const start = offset + 8;
    const next = start + length + (length % 2);
    if (next > source.size) throw new Error("invalid-wave");
    if (tag(offset) === 0x666d7420) { // fmt
      if (format || length < 16 || word(start) !== 1 || word(start + 14) !== 16) throw new Error("invalid-wave");
      const channels = word(start + 2);
      const rate = read(start + 4);
      const stride = channels * 2;
      if ((channels !== 1 && channels !== 2) || rate < 8000 || rate > 192000
        || word(start + 12) !== stride || read(start + 8) !== stride * rate) throw new Error("invalid-wave");
      format = start;
    } else if (tag(offset) === 0x64617461) { // data
      if (data || !format || !length || length % word(format + 12)) throw new Error("invalid-wave");
      data = start;
      size = length;
    }
    offset = next;
  }
  if (!format || !data) throw new Error("invalid-wave");
  const header = new ArrayBuffer(44);
  const out = new DataView(header);
  out.setUint32(0, 0x52494646);
  out.setUint32(4, 36 + size, true);
  out.setUint32(8, 0x57415645);
  out.setUint32(12, 0x666d7420);
  out.setUint32(16, 16, true);
  new Uint8Array(header, 20, 16).set(new Uint8Array(buffer, format, 16));
  out.setUint32(36, 0x64617461);
  out.setUint32(40, size, true);
  return new File([header, new Uint8Array(buffer, data, size)], "speech.wav", { type: "audio/wav" });
}

interface Segment {
  readonly startSeconds: number;
  readonly endSeconds: number;
  readonly text: string;
}

function timestamp(seconds: number) {
  if (!Number.isFinite(seconds) || seconds < 0 || seconds >= 86_400) throw new Error("invalid-time");
  return new Date(Math.round(seconds * 1000)).toISOString().slice(11, 23);
}

/** 전사 결과는 평문으로만 표시한다. 제공자 응답이 새 큐나 태그를 삽입할 수 없도록 변환한다. */
export function buildCaptionDraft(segments: readonly Segment[], secret: string): string {
  if (!segments.length || segments.length > 5000 || !secret) throw new Error("invalid-segments");
  let draft = "WEBVTT\n\n";
  for (const segment of segments) {
    const text = segment.text.replace(/\s+/gu, " ").trim();
    if (!text || text.length > 4096 || text.includes(secret) || segment.text.includes(secret)) throw new Error("invalid-text");
    const escaped = text.replace(/&/gu, "&amp;").replace(/</gu, "&lt;").replace(/>/gu, "&gt;");
    draft += timestamp(segment.startSeconds) + " --> " + timestamp(segment.endSeconds) + "\n" + escaped + "\n\n";
    if (draft.length > COMMUNITY_ATTACHMENT_TEXT_MAX_BYTES) throw new Error("too-large");
  }
  if (new TextEncoder().encode(draft).length > COMMUNITY_ATTACHMENT_TEXT_MAX_BYTES || !parseCommunityCaptions(draft)) {
    throw new Error("invalid-captions");
  }
  return draft;
}
