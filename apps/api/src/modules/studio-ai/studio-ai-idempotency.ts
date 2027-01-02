import { createHash } from "node:crypto";

import type { StudioAiImageRequest } from "./studio-ai-image.dto";
import type { StudioAiMessagesRequest } from "./studio-ai-messages.dto";
import type { StudioAiChatDto } from "./studio-ai.dto";

export const STUDIO_AI_IDEMPOTENCY_KEY_MIN_LENGTH = 16;
export const STUDIO_AI_IDEMPOTENCY_KEY_MAX_LENGTH = 128;
/**
 * Replay protection intentionally outlives the maximum 120 s provider timeout plus the 15 s
 * fenced-lease grace by more than 13x, while allowing a creator to deliberately repeat identical
 * work later instead of suppressing the same prompt for an entire day.
 */
export const STUDIO_AI_IDEMPOTENCY_RECEIPT_RETENTION_MS = 30 * 60 * 1_000;

const IDEMPOTENCY_KEY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{15,127}$/u;
const SHA256_BYTES = 32;

export class StudioAiIdempotencyKeyError extends TypeError {
  constructor() {
    super(
      `Studio AI Idempotency-Key must be ${STUDIO_AI_IDEMPOTENCY_KEY_MIN_LENGTH}-${STUDIO_AI_IDEMPOTENCY_KEY_MAX_LENGTH} ASCII characters.`
    );
    this.name = "StudioAiIdempotencyKeyError";
  }
}

/**
 * Accept one exact opaque HTTP key. Whitespace folding, truncation, or Unicode normalization would
 * let two callers disagree about which durable receipt owns a paid request, so invalid keys fail
 * before quota reservation or provider I/O.
 */
export function parseStudioAiIdempotencyKey(value: unknown): string {
  if (
    typeof value !== "string"
    || value.length < STUDIO_AI_IDEMPOTENCY_KEY_MIN_LENGTH
    || value.length > STUDIO_AI_IDEMPOTENCY_KEY_MAX_LENGTH
    || !IDEMPOTENCY_KEY_PATTERN.test(value)
  ) {
    throw new StudioAiIdempotencyKeyError();
  }
  return value;
}

function digestCanonicalTuple(value: readonly unknown[]): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(
    createHash("sha256").update(JSON.stringify(value), "utf8").digest()
  );
}

/** The database receives only this user-bound digest, never the raw operation key. */
export function studioAiUserIdempotencyKeyHash(userId: string, key: string): Uint8Array<ArrayBuffer> {
  if (typeof userId !== "string" || userId.trim().length === 0) {
    throw new TypeError("Studio AI idempotency requires an authenticated user id.");
  }
  return digestCanonicalTuple(["toonstudio-studio-ai-user-key-v1", userId, parseStudioAiIdempotencyKey(key)]);
}

/**
 * Hash the exact validated provider request without retaining prompt text. Fixed tuple order avoids
 * object-key-order ambiguity; an omitted provider is canonically identical to explicit `auto`.
 */
export function studioAiCanonicalRequestHash(input: StudioAiChatDto): Uint8Array<ArrayBuffer> {
  return digestCanonicalTuple([
    "toonstudio-studio-ai-request-v1",
    input.task,
    input.provider ?? "auto",
    input.promptVersion,
    input.system,
    input.user,
    ...(input.dataClass !== undefined || input.openRouterPolicyVersion !== undefined
      ? [[input.dataClass ?? "unknown", input.openRouterPolicyVersion ?? null]] : []),
    ...(input.maxCredits === undefined ? [] : ["credit-limit-v1", input.maxCredits, input.providerOrder ?? [], input.allowTrainingProviders ?? null]),
    ...(input.organizationId === undefined ? [] : ["organization-pool-v1", input.organizationId]),
  ]);
}

/**
 * 보조 기능 요청의 정규 해시. 스키마가 검증한 값만 고정 순서 튜플로 묶으므로 같은 요청은 같은 해시가 되고,
 * 이미지·프롬프트 원문은 DB에 남지 않는다(해시만 영수증에 기록된다).
 */
/**
 * 보조 기능 요청의 영수증 해시. 같은 내용으로 "다시 실행"해 새 결과를 받는 것이 정상 동작이므로 멱등 키를 함께 넣는다 —
 * 같은 키로 다시 보낸 요청만 같은 요청으로 보고(자동 재전송 방지), 새 키의 같은 내용은 막지 않는다.
 */
export function studioAiCanonicalMessagesRequestHash(
  input: StudioAiMessagesRequest,
  idempotencyKey: string,
): Uint8Array<ArrayBuffer> {
  return digestCanonicalTuple([
    "toonstudio-studio-ai-messages-v2",
    idempotencyKey,
    input.model ?? "",
    input.max_tokens,
    input.system ?? null,
    input.messages,
    input.output_config ?? null,
    ...(input.dataClass !== undefined || input.openRouterPolicyVersion !== undefined
      ? [[input.dataClass ?? "unknown", input.openRouterPolicyVersion ?? null]] : []),
  ]);
}

export function studioAiCanonicalImageRequestHash(
  input: StudioAiImageRequest,
  idempotencyKey: string,
): Uint8Array<ArrayBuffer> {
  // 참조 이미지는 원본 대신 형식·바이트 지문만 넣는다. 참조가 없으면 튜플이 이전과 같다.
  const references = input.references?.map((reference) => [
    reference.contentType,
    createHash("sha256").update(reference.base64, "utf8").digest("hex"),
  ]);
  return digestCanonicalTuple([
    "toonstudio-studio-ai-image-v1",
    idempotencyKey,
    input.promptVersion,
    input.prompt,
    input.seed ?? null,
    ...(references?.length ? [references] : []),
  ]);
}

export function isStudioAiSha256Digest(value: unknown): value is Uint8Array {
  return value instanceof Uint8Array && value.byteLength === SHA256_BYTES;
}
