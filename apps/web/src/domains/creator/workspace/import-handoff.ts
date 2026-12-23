import { createSecureRandomUuid } from "@/shared/lib/secure-random-id";

import type { StudioImportFormat } from "./import-compatibility";

export const STUDIO_IMPORT_HANDOFF_QUERY_KEY = "importHandoff";
export const STUDIO_IMPORT_HANDOFF_ACCEPT =
  ".toonstudio,.toonproject.zip,.zip,.json,.psd,.ora,.cbz,.clip,.cmc,.abr,.myb,.kpp,image/*,.tif,.tiff,application/vnd.toonstudio.project+zip";

export type StudioImportHandoffTarget =
  | "brush-pack"
  | "image"
  | "interchange"
  | "project-archive"
  | "project-json"
  | "psd";

export interface StudioImportHandoff {
  readonly token: string;
  readonly target: StudioImportHandoffTarget;
  readonly file: File;
  /** `file`과 한 작품으로 읽을 파일들(여러 쪽짜리 CLIP 작품의 페이지 파일). */
  readonly companions: readonly File[];
  readonly createdAt: number;
  readonly expiresAt: number;
}

const HANDOFF_TTL_MS = 5 * 60 * 1000;
const handoffs = new Map<string, StudioImportHandoff>();

function pruneExpired(now: number): void {
  for (const [token, handoff] of handoffs) {
    if (handoff.expiresAt <= now) handoffs.delete(token);
  }
}

export function isStudioProjectArchiveHandoffFile(
  file: Pick<File, "name" | "type">,
): boolean {
  const lowerName = file.name.trim().toLowerCase();
  if (lowerName.endsWith(".toonproject.zip") || lowerName.endsWith(".zip")) {
    return true;
  }
  const mime = file.type.trim().toLowerCase();
  return mime === "application/vnd.toonstudio.project+zip" || mime === "application/zip";
}

export function studioImportHandoffTargetForFormat(
  format: StudioImportFormat,
): StudioImportHandoffTarget | null {
  if (format === "json") return "project-json";
  if (format === "psd") return "psd";
  // .clip도 편집기의 교환 문서 가져오기(#3090)가 편집 가능한 요소로 바꾼다. 빠지면 가져오기 화면이
  // "변환 내용 확인 필요"라고 안내하면서도 [편집기에서 가져오기]를 막아 버린다.
  if (format === "ora" || format === "cbz" || format === "clip" || format === "cmc") return "interchange";
  if (format === "abr" || format === "myb" || format === "kpp") return "brush-pack";
  if (
    format === "png"
    || format === "jpg"
    || format === "jpeg"
    || format === "webp"
    || format === "avif"
    || format === "tif"
    || format === "tiff"
    || format === "svg"
    || format === "gif"
  ) {
    return "image";
  }
  return null;
}

export function registerStudioImportHandoff(
  file: File,
  format: StudioImportFormat,
  now = Date.now(),
  companions: readonly File[] = [],
): StudioImportHandoff {
  if (!(file instanceof File) || file.size <= 0 || !file.name.trim()) {
    throw new Error("A non-empty browser File is required for Studio import handoff.");
  }
  const baseTarget = studioImportHandoffTargetForFormat(format);
  if (!baseTarget) throw new Error(`Studio import has no operational handoff for ${format}.`);
  const target: StudioImportHandoffTarget =
    baseTarget === "project-json" && isStudioProjectArchiveHandoffFile(file)
      ? "project-archive"
      : baseTarget;
  pruneExpired(now);
  const token = createSecureRandomUuid(
    "이 브라우저에서는 안전한 Studio 가져오기 전달 ID를 만들 수 없어요.",
  );
  const handoff = Object.freeze({
    token,
    target,
    file,
    companions: Object.freeze([...companions]),
    createdAt: now,
    expiresAt: now + HANDOFF_TTL_MS,
  });
  handoffs.set(token, handoff);
  return handoff;
}

export function peekStudioImportHandoff(
  token: string,
  now = Date.now(),
): StudioImportHandoff | null {
  pruneExpired(now);
  return handoffs.get(token) ?? null;
}

export function consumeStudioImportHandoff(
  token: string,
  now = Date.now(),
): StudioImportHandoff | null {
  const handoff = peekStudioImportHandoff(token, now);
  if (!handoff) return null;
  handoffs.delete(token);
  return handoff;
}

export function studioImportHandoffHref(handoff: Pick<StudioImportHandoff, "token">): string {
  const params = new URLSearchParams({ [STUDIO_IMPORT_HANDOFF_QUERY_KEY]: handoff.token });
  return `/studio/canvas?${params.toString()}`;
}

export function clearStudioImportHandoffsForTests(): void {
  handoffs.clear();
}
