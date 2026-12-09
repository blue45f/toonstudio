import { createHash } from "node:crypto";
import { BadGatewayException, BadRequestException } from "@nestjs/common";

export const MOTION_UPLOAD_LIMIT = 8 * 1024 * 1024;
export const MOTION_ARTIFACT_LIMIT = 64 * 1024 * 1024;
export interface MotionArtifact {
  readonly bytes: Uint8Array<ArrayBuffer>;
  readonly mime: string;
  readonly sha256: string;
}

/** 산출물은 공식 미디어 호스트에서만 읽으며 사용자 키·세션 쿠키를 전달하지 않는다. */
export function isMotionArtifactUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.hostname === "media.pixverse.ai"
      && !url.username && !url.password && !url.port && !url.hash;
  } catch { return false; }
}

function ascii(bytes: Uint8Array, start: number, end: number): string {
  return String.fromCharCode(...bytes.subarray(start, end));
}

export function motionMediaMime(bytes: Uint8Array, kind: "image" | "video" | "audio"): string {
  if (bytes.length < 12) throw new BadRequestException({ code: "MOTION_MEDIA_INVALID", message: "미디어 파일의 서명을 확인하지 못했어요." });
  const png = [137, 80, 78, 71, 13, 10, 26, 10].every((value, index) => bytes[index] === value);
  const jpeg = bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
  const riff = ascii(bytes, 0, 4) === "RIFF";
  const webp = riff && ascii(bytes, 8, 12) === "WEBP";
  if (kind === "image") {
    if (png) return "image/png";
    if (jpeg) return "image/jpeg";
    if (webp) return "image/webp";
  }
  const mp4 = ascii(bytes, 4, 8) === "ftyp";
  const webm = [26, 69, 223, 163].every((value, index) => bytes[index] === value);
  if (kind === "video") {
    if (mp4) return "video/mp4";
    if (webm) return "video/webm";
  }
  if (kind === "audio") {
    if (riff && ascii(bytes, 8, 12) === "WAVE") return "audio/wav";
    if (ascii(bytes, 0, 3) === "ID3" || (bytes[0] === 255 && (bytes[1] & 224) === 224)) return "audio/mpeg";
    if (mp4 && ["M4A ", "M4B ", "isom", "mp42"].includes(ascii(bytes, 8, 12))) return "audio/mp4";
  }
  throw new BadRequestException({ code: "MOTION_MEDIA_INVALID", message: "지원하는 이미지·영상·음성 원본을 선택해 주세요." });
}

export function decodeMotionUpload(value: unknown, kind: "image" | "video" | "audio") {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new BadRequestException({ code: "MOTION_UPLOAD_INVALID", message: "업로드 입력을 확인해 주세요." });
  const record = value as Record<string, unknown>;
  if (Object.keys(record).some((key) => key !== "data" && key !== "name")
    || typeof record.data !== "string" || record.data.length > Math.ceil(MOTION_UPLOAD_LIMIT / 3) * 4 + 100
    || typeof record.name !== "string" || !record.name.trim() || record.name.length > 160) {
    throw new BadRequestException({ code: "MOTION_UPLOAD_INVALID", message: "8MiB 이하의 미디어 파일을 선택해 주세요." });
  }
  const match = /^data:([a-z]+\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/]+={0,2})$/u.exec(record.data);
  if (!match || match[2].length % 4 !== 0) throw new BadRequestException({ code: "MOTION_UPLOAD_INVALID", message: "파일 인코딩을 확인해 주세요." });
  const decoded = Buffer.from(match[2], "base64");
  if (!decoded.length || decoded.length > MOTION_UPLOAD_LIMIT || decoded.toString("base64") !== match[2]) {
    throw new BadRequestException({ code: "MOTION_UPLOAD_INVALID", message: "파일 크기 또는 인코딩이 올바르지 않아요." });
  }
  const mimeType = motionMediaMime(decoded, kind);
  const aliases: Record<string, readonly string[]> = {
    "audio/mpeg": ["audio/mp3", "audio/mpeg"], "audio/mp4": ["audio/mp4", "audio/x-m4a"],
    "video/mp4": ["video/mp4", "video/quicktime"],
  };
  if (!(aliases[mimeType] ?? [mimeType]).includes(match[1])) {
    throw new BadRequestException({ code: "MOTION_UPLOAD_INVALID", message: "파일 확장자와 실제 형식이 일치하지 않아요." });
  }
  const filename = record.name.normalize("NFKC").replace(/[^A-Za-z0-9가-힣._-]/gu, "_").slice(0, 120);
  return { bytes: new Uint8Array(decoded), filename, mimeType };
}

export async function downloadMotionArtifact(
  url: string, kind: "video" | "image", fetchImpl: typeof fetch = fetch,
): Promise<MotionArtifact> {
  if (!isMotionArtifactUrl(url)) throw new BadGatewayException({ code: "MOTION_OUTPUT_HOST_UNVERIFIED", retryable: false });
  const signal = AbortSignal.timeout(60_000);
  const response = await fetchImpl(url, { signal, method: "GET", credentials: "omit", redirect: "error" });
  const declared = response.headers.get("content-length");
  if (!response.ok || !response.body || (declared !== null && (!/^[0-9]+$/u.test(declared) || Number(declared) > MOTION_ARTIFACT_LIMIT))) {
    await response.body?.cancel();
    throw new BadGatewayException({ code: "MOTION_OUTPUT_UNAVAILABLE", retryable: false });
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let size = 0;
  try {
    for (;;) {
      signal.throwIfAborted();
      const part = await reader.read();
      signal.throwIfAborted();
      if (part.done) break;
      size += part.value.byteLength;
      if (size > MOTION_ARTIFACT_LIMIT) throw new BadGatewayException({ code: "MOTION_OUTPUT_TOO_LARGE", retryable: false });
      chunks.push(new Uint8Array(part.value));
    }
  } catch (error) {
    try { await reader.cancel(); } catch { /* 이미 종료된 스트림의 정리 실패는 원래 오류를 보존한다. */ }
    throw error;
  } finally { reader.releaseLock(); }
  if (!size || (declared !== null && Number(declared) !== size)) throw new BadGatewayException({ code: "MOTION_OUTPUT_INCOMPLETE", retryable: false });
  const bytes = new Uint8Array(new ArrayBuffer(size));
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return { bytes, mime: motionMediaMime(bytes, kind), sha256: createHash("sha256").update(bytes).digest("hex") };
}
