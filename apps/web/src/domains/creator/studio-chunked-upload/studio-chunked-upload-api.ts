import { z } from "zod";

import { api, apiPath } from "@/platform/api";

/**
 * 대용량 업로드 이어 올리기 — 웹 클라이언트.
 *
 * 100MB를 넘는 파일만 청크 업로드를 쓴다. 작은 파일은 기존 단발 업로드를 유지한다.
 * 청크는 8MiB 고정, 세션 상한은 512MiB이다. 청크 해시는 X-Chunk-Sha256 헤더로
 * 보내 서버가 검증한다. 같은 청크를 다시 보내면 서버가 멱등하게 받아준다.
 */

export const STUDIO_CHUNKED_UPLOAD_CHUNK_SIZE_BYTES = 8 * 1024 * 1024;
export const STUDIO_CHUNKED_UPLOAD_THRESHOLD_BYTES = 100 * 1024 * 1024;
export const STUDIO_CHUNKED_UPLOAD_MAX_TOTAL_BYTES = 512 * 1024 * 1024;

export function shouldUseChunkedUpload(byteLength: number): boolean {
  return byteLength > STUDIO_CHUNKED_UPLOAD_THRESHOLD_BYTES;
}

export interface StudioChunkedUploadChunkRange {
  readonly index: number;
  readonly start: number;
  readonly end: number;
}

export function chunkRanges(
  totalBytes: number,
  chunkSizeBytes = STUDIO_CHUNKED_UPLOAD_CHUNK_SIZE_BYTES,
): readonly StudioChunkedUploadChunkRange[] {
  if (totalBytes <= 0) return [];
  const totalChunks = Math.ceil(totalBytes / chunkSizeBytes);
  const ranges: StudioChunkedUploadChunkRange[] = [];
  for (let index = 0; index < totalChunks; index += 1) {
    const start = index * chunkSizeBytes;
    ranges.push({ index, start, end: Math.min(start + chunkSizeBytes, totalBytes) });
  }
  return ranges;
}

/** "96MB", "1.2GB"처럼 읽기 쉬운 바이트 표기. 소수점 첫째 자리까지, ".0"은 뗀다. */
export function formatUploadBytes(byteLength: number): string {
  const trim = (value: number) => value.toFixed(1).replace(/\.0$/, "");
  if (byteLength < 1024) return `${byteLength}B`;
  if (byteLength < 1024 * 1024) return `${trim(byteLength / 1024)}KB`;
  if (byteLength < 1024 * 1024 * 1024) {
    return `${trim(byteLength / (1024 * 1024))}MB`;
  }
  return `${trim(byteLength / (1024 * 1024 * 1024))}GB`;
}

/** 남은 시간 추정(ms)을 "약 2분 30초"처럼 표기한다. 없으면 null. */
export function formatUploadEta(remainingMs: number | null): string | null {
  if (remainingMs === null || !Number.isFinite(remainingMs) || remainingMs < 0) return null;
  const totalSeconds = Math.round(remainingMs / 1000);
  if (totalSeconds < 5) return "거의 다 됐어요";
  if (totalSeconds < 60) return `약 ${totalSeconds}초 남았어요`;
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  if (minutes < 60) {
    return seconds === 0 ? `약 ${minutes}분 남았어요` : `약 ${minutes}분 ${seconds}초 남았어요`;
  }
  return `약 ${Math.floor(minutes / 60)}시간 ${minutes % 60}분 남았어요`;
}

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes as BufferSource);
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

const sessionSchema = z
  .object({
    sessionId: z.string(),
    fileName: z.string(),
    contentType: z.string(),
    totalBytes: z.number(),
    chunkSizeBytes: z.number(),
    totalChunks: z.number(),
    receivedChunkIndexes: z.array(z.number()),
    receivedBytes: z.number(),
    percent: z.number(),
    nextMissingChunkIndex: z.number().nullable(),
    state: z.enum(["uploading", "completed", "aborted", "expired"]),
    expiresAt: z.string(),
  })
  .strict();

export type StudioChunkedUploadSession = z.infer<typeof sessionSchema>;

const chunkSchema = z
  .object({
    sessionId: z.string(),
    chunkIndex: z.number(),
    byteLength: z.number(),
    sha256: z.string(),
    alreadyReceived: z.boolean(),
    receivedChunks: z.number(),
    totalChunks: z.number(),
  })
  .strict();

export type StudioChunkedUploadChunk = z.infer<typeof chunkSchema>;

const completeSchema = z
  .object({
    sessionId: z.string(),
    fileName: z.string(),
    contentType: z.string(),
    digest: z.string(),
    byteLength: z.number(),
  })
  .strict();

export type StudioChunkedUploadComplete = z.infer<typeof completeSchema>;

export class StudioChunkedUploadRequestError extends Error {
  constructor(
    message: string,
    readonly status: number | null,
    cause?: unknown,
  ) {
    super(message, cause === undefined ? undefined : { cause });
    this.name = "StudioChunkedUploadRequestError";
  }
}

function uploadsPath(sessionId?: string, suffix?: string): string {
  const base = sessionId
    ? `/creator/uploads/${encodeURIComponent(sessionId)}`
    : "/creator/uploads";
  return suffix ? `${base}/${suffix}` : base;
}

export async function createStudioChunkedUploadSession(
  input: {
    fileName: string;
    contentType: string;
    totalBytes: number;
    expectedSha256?: string;
  },
  signal?: AbortSignal,
): Promise<StudioChunkedUploadSession> {
  const response = await api.raw.post(apiPath(uploadsPath()), {
    json: input,
    signal,
  });
  return sessionSchema.parse(await response.json<unknown>());
}

export async function getStudioChunkedUploadSession(
  sessionId: string,
  signal?: AbortSignal,
): Promise<StudioChunkedUploadSession> {
  const response = await api.raw.get(apiPath(uploadsPath(sessionId)), { signal });
  return sessionSchema.parse(await response.json<unknown>());
}

export async function uploadStudioChunkedUploadChunk(
  sessionId: string,
  index: number,
  chunk: Blob,
  chunkSha256: string,
  signal?: AbortSignal,
): Promise<StudioChunkedUploadChunk> {
  const form = new FormData();
  form.append("chunk", chunk, `chunk-${index}`);
  const response = await api.raw.put(
    apiPath(uploadsPath(sessionId, `chunks/${index}`)),
    {
      body: form,
      headers: { "X-Chunk-Sha256": chunkSha256 },
      signal,
      timeout: false,
    },
  );
  return chunkSchema.parse(await response.json<unknown>());
}

export async function completeStudioChunkedUploadSession(
  sessionId: string,
  signal?: AbortSignal,
): Promise<StudioChunkedUploadComplete> {
  const response = await api.raw.post(apiPath(uploadsPath(sessionId, "complete")), {
    signal,
  });
  return completeSchema.parse(await response.json<unknown>());
}

export async function abortStudioChunkedUploadSession(
  sessionId: string,
  signal?: AbortSignal,
): Promise<StudioChunkedUploadSession> {
  const response = await api.raw.delete(apiPath(uploadsPath(sessionId)), {
    signal,
  });
  return sessionSchema.parse(await response.json<unknown>());
}
