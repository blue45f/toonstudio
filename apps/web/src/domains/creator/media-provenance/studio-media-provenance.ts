import { z } from "zod";
import { createSha256Portable } from "@/shared/lib/sha256-portable";

function hasControlCharacters(value: string): boolean { return /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u.test(value); }
const cleanText = (maximum: number) => z.string().min(1).max(maximum)
  .refine((value) => value === value.trim() && !hasControlCharacters(value) && !value.includes("://"), "출처에는 제어 문자·URL·빈 이름을 넣을 수 없어요.");
export const studioMediaSha256Schema = z.string().regex(/^[a-f0-9]{64}$/u);
/** 앱이 알고 있는 생성 이력이다. 서명된 C2PA·신원 인증·SynthID 검증을 의미하지 않는다. */
export const studioMediaProvenanceSchema = z.object({
  schemaVersion: z.literal(1),
  origin: z.enum(["ai-generated", "unknown"]),
  provider: cleanText(80).optional(),
  model: cleanText(240).optional(),
  generatedAtIso: z.string().max(40).datetime({ offset: true }).optional(),
  providerRequestId: z.string().regex(/^[A-Za-z0-9_-]{1,128}$/u).optional(),
  inputFingerprint: studioMediaSha256Schema.optional(),
  sourceSha256: studioMediaSha256Schema.optional(),
}).strict();
export type StudioMediaProvenance = Readonly<z.infer<typeof studioMediaProvenanceSchema>>;

export function hasStudioAiMedia(values: readonly (StudioMediaProvenance | undefined)[]): boolean {
  return values.map((value) => value === undefined ? undefined : studioMediaProvenanceSchema.parse(value)).some((value) => value?.origin === "ai-generated");
}

function assertActive(signal?: AbortSignal): void {
  if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
}

/** 최대 1MiB 조각으로 읽으며 해시는 원본 바이트에 대해 계산한다. 파일은 재인코딩하지 않는다. */
export async function studioMediaBlobSha256(blob: Blob, signal?: AbortSignal): Promise<string> {
  assertActive(signal);
  const hash = createSha256Portable();
  for (let offset = 0; offset < blob.size; offset += 1024 * 1024) {
    const bytes = new Uint8Array(await blob.slice(offset, offset + 1024 * 1024).arrayBuffer());
    assertActive(signal); hash.update(bytes);
  }
  assertActive(signal); return hash.finalizeHex();
}

/** 외부 파일은 출처 미확인으로 둔다. 이미 알려진 해시와 다른 파일로 이력을 옮기지 않는다. */
export async function bindStudioMediaOriginal(blob: Blob, value?: StudioMediaProvenance, signal?: AbortSignal): Promise<StudioMediaProvenance> {
  return withStudioMediaSourceHash(value, await studioMediaBlobSha256(blob, signal));
}

export function withStudioMediaSourceHash(value: StudioMediaProvenance | undefined, sourceSha256: string): StudioMediaProvenance {
  studioMediaSha256Schema.parse(sourceSha256);
  const parsed = value === undefined ? { schemaVersion: 1 as const, origin: "unknown" as const } : studioMediaProvenanceSchema.parse(value);
  if ("sourceSha256" in parsed && parsed.sourceSha256 !== undefined && parsed.sourceSha256 !== sourceSha256) throw new Error("출처 기록의 원본 해시와 가져온 파일이 달라요. 원본 파일을 다시 확인해 주세요.");
  return { ...parsed, sourceSha256 };
}

export const STUDIO_AI_DISCLOSURE_LABEL = "AI GENERATED";
/** 생성 또는 포함이 확인된 미디어에만 표시한다. 재인코딩된 출력에 그리며 원본에는 쓰지 않는다. */
export function paintStudioAiDisclosure(context: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, width: number, height: number): void {
  const fontSize = Math.max(14, Math.round(Math.min(width, height) * 0.028));
  const padding = Math.max(6, Math.round(fontSize * 0.5));
  context.save();
  try {
    context.globalAlpha = 1; context.globalCompositeOperation = "source-over";
    context.font = `700 ${fontSize}px sans-serif`; context.textBaseline = "top";
    const boxWidth = Math.ceil(context.measureText(STUDIO_AI_DISCLOSURE_LABEL).width) + padding * 2;
    const boxHeight = Math.ceil(fontSize * 1.35) + padding * 2;
    context.fillStyle = "#10151f"; context.fillRect(padding, padding, boxWidth, boxHeight);
    context.fillStyle = "#ffffff"; context.fillText(STUDIO_AI_DISCLOSURE_LABEL, padding * 2, padding * 2);
  } finally { context.restore(); }
}
