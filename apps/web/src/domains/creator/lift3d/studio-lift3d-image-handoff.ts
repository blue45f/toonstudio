/**
 * Studio Lift 3D 이미지 단일 소비 핸드오프.
 *
 * workspace/import-handoff.ts 패턴을 그대로 따라 5분 TTL 메모리 Map에 파일을
 * 잠시 보관하고, /studio/lift3d 진입 시 단 한 번만 꺼내 사용한다.
 */

import { createSecureRandomUuid } from "@/shared/lib/secure-random-id";

import type { PanelImportRights } from "@toonstudio/contracts/panel-import-rights";
import type { StudioLift3dSubject } from "./studio-lift3d-contract";

export const STUDIO_LIFT3D_HANDOFF_QUERY_KEY = "liftHandoff";
export const STUDIO_LIFT3D_HANDOFF_ACCEPTED_MIME_TYPES = Object.freeze([
  "image/png",
  "image/jpeg",
  "image/webp",
] as const);
export const STUDIO_LIFT3D_HANDOFF_MAX_BYTES = 16 * 1024 * 1024;
const HANDOFF_TTL_MS = 5 * 60 * 1000;

export type StudioLift3dHandoffMimeType =
  (typeof STUDIO_LIFT3D_HANDOFF_ACCEPTED_MIME_TYPES)[number];

export interface StudioLift3dImageHandoff {
  readonly token: string;
  readonly file: File;
  readonly mimeType: StudioLift3dHandoffMimeType;
  readonly name?: string;
  readonly subject?: StudioLift3dSubject;
  readonly sourceRights?: PanelImportRights;
  readonly createdAt: number;
  readonly expiresAt: number;
}

export interface RegisterStudioLift3dImageHandoffInput {
  readonly file: File;
  readonly name?: string;
  readonly subject?: StudioLift3dSubject;
  readonly sourceRights?: PanelImportRights;
}

const handoffs = new Map<string, StudioLift3dImageHandoff>();

function pruneExpired(now: number): void {
  for (const [token, handoff] of handoffs) {
    if (handoff.expiresAt <= now) handoffs.delete(token);
  }
}

function validateMimeType(mime: string): StudioLift3dHandoffMimeType {
  const normalized = mime.trim().toLowerCase();
  if ((STUDIO_LIFT3D_HANDOFF_ACCEPTED_MIME_TYPES as readonly string[]).includes(normalized)) {
    return normalized as StudioLift3dHandoffMimeType;
  }
  throw new Error("Lift3D 전달은 PNG, JPEG, WebP 이미지만 지원해요.");
}

export function registerStudioLift3dImageHandoff(
  input: RegisterStudioLift3dImageHandoffInput,
  now = Date.now(),
): StudioLift3dImageHandoff {
  const { file } = input;
  if (!(file instanceof File) || file.size <= 0 || !file.name.trim()) {
    throw new Error("비어 있지 않은 이미지 파일이 필요해요.");
  }
  if (file.size > STUDIO_LIFT3D_HANDOFF_MAX_BYTES) {
    throw new Error("Lift3D로 보낼 이미지는 최대 16MB까지 지원해요.");
  }
  const mimeType = validateMimeType(file.type);
  pruneExpired(now);
  const token = createSecureRandomUuid(
    "이 브라우저에서는 안전한 Lift3D 전달 ID를 만들 수 없어요.",
  );
  const handoff: StudioLift3dImageHandoff = Object.freeze({
    token,
    file,
    mimeType,
    ...(input.name?.trim() ? { name: input.name.trim() } : {}),
    ...(input.subject ? { subject: input.subject } : {}),
    ...(input.sourceRights ? { sourceRights: input.sourceRights } : {}),
    createdAt: now,
    expiresAt: now + HANDOFF_TTL_MS,
  });
  handoffs.set(token, handoff);
  return handoff;
}

export function peekStudioLift3dImageHandoff(
  token: string,
  now = Date.now(),
): StudioLift3dImageHandoff | null {
  pruneExpired(now);
  return handoffs.get(token) ?? null;
}

export function consumeStudioLift3dImageHandoff(
  token: string,
  now = Date.now(),
): StudioLift3dImageHandoff | null {
  const handoff = peekStudioLift3dImageHandoff(token, now);
  if (!handoff) return null;
  handoffs.delete(token);
  return handoff;
}

export function studioLift3dImageHandoffHref(
  handoff: Pick<StudioLift3dImageHandoff, "token" | "subject">,
  subjectOverride?: StudioLift3dSubject,
): string {
  const params = new URLSearchParams({
    [STUDIO_LIFT3D_HANDOFF_QUERY_KEY]: handoff.token,
  });
  const subject = subjectOverride ?? handoff.subject;
  if (subject) params.set("subject", subject);
  return `/studio/lift3d?${params.toString()}`;
}

export function clearStudioLift3dImageHandoffsForTests(): void {
  handoffs.clear();
}
