import { z } from "zod";

export const STUDIO_AI_COMIC_DIRECTOR_MAX_PAYLOAD_BYTES = 2 * 1024 * 1024;

export const StudioAiVisualBibleStatusSchema = z.enum([
  "draft", "recommended", "approved", "deprecated",
]);
export type StudioAiVisualBibleStatus = z.infer<typeof StudioAiVisualBibleStatusSchema>;

/** 원고와 자료의 UTF-8 JSON 크기를 API와 저장소에서 같은 상한으로 검사한다. */
export function isStudioAiComicDirectorPayloadWithinLimit(value: unknown): boolean {
  try {
    const serialized = JSON.stringify(value);
    return typeof serialized === "string"
      && new TextEncoder().encode(serialized).byteLength <= STUDIO_AI_COMIC_DIRECTOR_MAX_PAYLOAD_BYTES;
  } catch {
    return false;
  }
}

export const StudioAiVisualBiblePublicationSchema = z.object({
  expectedSessionRevision: z.number().int().min(1).max(2_147_483_647),
  status: StudioAiVisualBibleStatusSchema.default("draft"),
  payload: z.record(z.string(), z.unknown()).refine(isStudioAiComicDirectorPayloadWithinLimit, {
    message: "작품 기준은 UTF-8 JSON 2 MiB 이내여야 해요.",
  }),
}).strict();

export interface StudioAiVisualBiblePublicationRequest<TBible extends object = Record<string, unknown>> {
  readonly expectedSessionRevision: number;
  readonly status?: StudioAiVisualBibleStatus;
  readonly payload: TBible;
}

/** session은 바이블 게시와 같은 트랜잭션에서 갱신된 정본이다. */
export interface StudioAiVisualBiblePublicationResponse<
  TBible extends object = Record<string, unknown>,
  TSession extends object = Record<string, unknown>,
> {
  readonly id: string;
  readonly sessionId: string;
  readonly revision: number;
  readonly status: StudioAiVisualBibleStatus;
  readonly sourceDigest: string;
  readonly payload: TBible;
  readonly createdAt: string;
  readonly session: TSession;
}
