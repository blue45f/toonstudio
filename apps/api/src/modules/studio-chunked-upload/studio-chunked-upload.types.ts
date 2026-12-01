import { createZodDto } from "nestjs-zod";
import { z } from "zod";

/**
 * 대용량 업로드 이어 올리기 — 상수.
 *
 * 청크는 8MiB 고정이다. 1차 조립 상한은 512MiB(64청크)이다. 최종 조립이 전체
 * 바이트를 메모리에 적재하므로 저장소 상한 5GB까지의 스트리밍 조립은
 * S3 multipart 포트 확장이 필요하며 후속 작업이다.
 */
export const STUDIO_CHUNK_SIZE_BYTES = 8 * 1024 * 1024;
export const STUDIO_CHUNKED_UPLOAD_MAX_TOTAL_BYTES = 512 * 1024 * 1024;
export const STUDIO_CHUNKED_UPLOAD_MAX_CHUNKS = 64;
export const STUDIO_CHUNKED_UPLOAD_TTL_MS = 24 * 60 * 60 * 1000;
export const STUDIO_CHUNKED_UPLOAD_CHUNK_PURPOSE = "derived" as const;
export const STUDIO_CHUNKED_UPLOAD_FINAL_PURPOSE = "source" as const;

export const StudioChunkedUploadSessionStateSchema = z.enum([
  "uploading",
  "completed",
  "aborted",
  "expired",
]);

export type StudioChunkedUploadSessionState = z.infer<
  typeof StudioChunkedUploadSessionStateSchema
>;

export const CreateStudioChunkedUploadSessionSchema = z
  .object({
    fileName: z.string().trim().min(1).max(255),
    contentType: z
      .string()
      .min(3)
      .max(160)
      .regex(/^[a-z0-9][a-z0-9!#$&^_.+-]*\/[a-z0-9][a-z0-9!#$&^_.+-]*$/u),
    totalBytes: z
      .number()
      .int()
      .min(1)
      .max(STUDIO_CHUNKED_UPLOAD_MAX_TOTAL_BYTES),
    expectedSha256: z
      .string()
      .regex(/^sha256:[a-f0-9]{64}$/u)
      .optional(),
  })
  .strict();

export class CreateStudioChunkedUploadSessionDto extends createZodDto(
  CreateStudioChunkedUploadSessionSchema,
) {}

export const StudioChunkedUploadSessionParamsSchema = z
  .object({
    sessionId: z.string().trim().min(1).max(160),
  })
  .strict();

export class StudioChunkedUploadSessionParamsDto extends createZodDto(
  StudioChunkedUploadSessionParamsSchema,
) {}

export const StudioChunkedUploadChunkParamsSchema = z
  .object({
    sessionId: z.string().trim().min(1).max(160),
    index: z.coerce
      .number()
      .int()
      .min(0)
      .max(STUDIO_CHUNKED_UPLOAD_MAX_CHUNKS - 1),
  })
  .strict();

export class StudioChunkedUploadChunkParamsDto extends createZodDto(
  StudioChunkedUploadChunkParamsSchema,
) {}

export interface StudioChunkedUploadSessionResponse {
  readonly sessionId: string;
  readonly fileName: string;
  readonly contentType: string;
  readonly totalBytes: number;
  readonly chunkSizeBytes: number;
  readonly totalChunks: number;
  readonly receivedChunkIndexes: readonly number[];
  readonly receivedBytes: number;
  readonly percent: number;
  readonly nextMissingChunkIndex: number | null;
  readonly state: StudioChunkedUploadSessionState;
  readonly expiresAt: string;
}

export interface StudioChunkedUploadChunkResponse {
  readonly sessionId: string;
  readonly chunkIndex: number;
  readonly byteLength: number;
  readonly sha256: string;
  readonly alreadyReceived: boolean;
  readonly receivedChunks: number;
  readonly totalChunks: number;
}

export interface StudioChunkedUploadCompleteResponse {
  readonly sessionId: string;
  readonly fileName: string;
  readonly contentType: string;
  readonly digest: string;
  readonly byteLength: number;
}
