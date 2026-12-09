import { z } from "zod";

import { api, apiPath } from "@/platform/api";

export const PRODUCTION_PROJECT_COVER_MAX_BYTES = 5 * 1024 * 1024;
export const PRODUCTION_PROJECT_COVER_MAX_DATA_URL_CHARS = 2_000_000;
export const PRODUCTION_PROJECT_COVER_FILE_ACCEPT = "image/png,image/jpeg";

const preparedCoverSchema = z.object({
  coverImageUrl: z.string().max(PRODUCTION_PROJECT_COVER_MAX_DATA_URL_CHARS).regex(/^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/u),
  width: z.number().int().min(1).max(512),
  height: z.number().int().min(1).max(512),
  byteSize: z.number().int().min(1).max(1_500_000),
  mimeType: z.literal("image/png"),
}).strict();

export type PreparedProductionProjectCover = z.infer<typeof preparedCoverSchema>;

export function productionProjectCoverFileError(file: File): "size" | "type" | null {
  if (file.size <= 0 || file.size > PRODUCTION_PROJECT_COVER_MAX_BYTES) return "size";
  if (file.type !== "image/png" && file.type !== "image/jpeg") return "type";
  return null;
}

/** 실제 파일을 서버로 보내 검사한다. 반환값은 미리보기이며 set-project-cover가 성공해야 저장된다. */
export async function prepareProductionProjectCoverUpload(
  projectId: string,
  file: File,
  signal: AbortSignal,
): Promise<PreparedProductionProjectCover> {
  if (productionProjectCoverFileError(file)) throw new Error("production_project_cover_file_invalid");
  const form = new FormData();
  form.set("file", file, file.name);
  const raw = await api.raw.post(
    apiPath(`/production/projects/${encodeURIComponent(projectId)}/cover/prepare`),
    { body: form, signal, retry: 0, timeout: 60_000 },
  ).json<unknown>();
  return preparedCoverSchema.parse(raw);
}
