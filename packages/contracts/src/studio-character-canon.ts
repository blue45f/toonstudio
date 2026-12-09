import { z } from "zod";

/** 웹의 캐릭터 시트와 개인 계정 저장 API가 함께 사용하는 경계 계약. */
export const CHARACTER_CANON_DOCUMENT_VERSION = 1;
export const CHARACTER_CANON_SERVER_PATH = "/api/me/canon-characters";
export const CANON_NAME_MAX = 40;
export const CANON_APPEARANCE_MAX = 800;
export const CANON_OUTFIT_MAX = 400;
export const CANON_TAGS_MAX = 12;
export const CANON_TAG_MAX = 24;
export const CANON_USAGE_MAX = 200;
export const CANON_SHEETS_MAX = 1_000;
export const CANON_DOCUMENT_MAX_BYTES = 8 * 1024 * 1024;
export const CANON_REFERENCE_MAX_CHARS = 2 * 1024 * 1024;
export const CANON_GUIDE_LABEL_MAX = 120;
export const CANON_GUIDE_ITEMS_MAX = 8;
export const CANON_GUIDE_LINE_MAX = 1_000;
export const CANON_GUIDE_DIRECTION_MAX = 1_000;

export type CanonReferenceSource = "upload" | "avatar" | "shaper" | "url";

/** 집필 유형의 원문을 보존한다. 행동 연출은 캐릭터 외모·의상과 별개다. */
export interface CanonWritingGuide {
  readonly sourceId: string;
  readonly label: string;
  readonly speechEndings: readonly string[];
  readonly sampleLines: readonly string[];
  readonly forbiddenLines: readonly string[];
  readonly visualDirection: string;
}

export interface CharacterCanonSheet {
  readonly id: string;
  readonly name: string;
  readonly appearance: string;
  readonly outfit: string;
  readonly tags: readonly string[];
  readonly referenceImage: string | null;
  readonly referenceSource: CanonReferenceSource | null;
  readonly referenceLabel: string | null;
  readonly writingGuide?: CanonWritingGuide;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface CanonPanelUsage {
  readonly id: string;
  readonly characterId: string;
  readonly sessionId: string;
  readonly sessionLabel: string;
  readonly panelIndex: number;
  readonly panelSummary: string;
  readonly injectedAt: string;
}

export interface CharacterCanonDocument {
  readonly version: number;
  readonly sheets: readonly CharacterCanonSheet[];
  readonly usage: readonly CanonPanelUsage[];
}

export interface CharacterCanonSnapshot {
  readonly ownerId: string;
  readonly revision: number;
  readonly document: CharacterCanonDocument;
  readonly updatedAt: string | null;
}

const text = (max: number) => z.string().refine((value) => [...value].length <= max);
const id = z.string().min(1).max(160);
const timestamp = z.string().datetime({ offset: true });

function isPortableGuideText(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code === 0 || (code >= 0xDC00 && code <= 0xDFFF)) return false;
    if (code >= 0xD800 && code <= 0xDBFF) {
      const next = value.charCodeAt(index + 1);
      if (!(next >= 0xDC00 && next <= 0xDFFF)) return false;
      index += 1;
    }
  }
  return true;
}
const guideText = (max: number) => text(max).refine(isPortableGuideText, "집필 가이드에는 NUL이나 짝이 없는 유니코드 문자를 저장할 수 없어요.");

export const CanonWritingGuideSchema: z.ZodType<CanonWritingGuide> = z.object({
  sourceId: id.refine(isPortableGuideText),
  label: guideText(CANON_GUIDE_LABEL_MAX).refine((value) => value.trim().length > 0),
  speechEndings: z.array(guideText(CANON_GUIDE_LINE_MAX)).max(CANON_GUIDE_ITEMS_MAX),
  sampleLines: z.array(guideText(CANON_GUIDE_LINE_MAX)).max(CANON_GUIDE_ITEMS_MAX),
  forbiddenLines: z.array(guideText(CANON_GUIDE_LINE_MAX)).max(CANON_GUIDE_ITEMS_MAX),
  visualDirection: guideText(CANON_GUIDE_DIRECTION_MAX),
}).strict();

/** blob: 주소는 브라우저 세션에만 유효하므로 동기화한 영속 참조로 받지 않는다. */
export function isPortableCanonReference(value: string): boolean {
  if (value.startsWith("/") && !value.startsWith("//") && !value.includes("\\")) return true;
  if (/^data:image\/(?:apng|avif|bmp|gif|jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/iu.test(value)) return true;
  try {
    const url = new URL(value);
    return (url.protocol === "https:" || url.protocol === "http:") && !url.username && !url.password;
  } catch {
    return false;
  }
}

const sheetSchema = z.object({
  id,
  name: text(CANON_NAME_MAX).refine((value) => value.trim().length > 0),
  appearance: text(CANON_APPEARANCE_MAX).refine((value) => value.trim().length > 0),
  outfit: text(CANON_OUTFIT_MAX),
  tags: z.array(text(CANON_TAG_MAX)).max(CANON_TAGS_MAX),
  referenceImage: z.string().max(CANON_REFERENCE_MAX_CHARS).refine(isPortableCanonReference).nullable(),
  referenceSource: z.enum(["upload", "avatar", "shaper", "url"]).nullable(),
  referenceLabel: text(60).nullable(),
  writingGuide: CanonWritingGuideSchema.optional(),
  createdAt: timestamp,
  updatedAt: timestamp,
}).strict();

const usageSchema = z.object({
  id,
  characterId: id,
  sessionId: z.string().max(160),
  sessionLabel: text(500),
  panelIndex: z.number().int().min(0).max(100_000),
  panelSummary: text(10_000),
  injectedAt: timestamp,
}).strict();

export const CharacterCanonDocumentSchema: z.ZodType<CharacterCanonDocument> = z.object({
  version: z.literal(CHARACTER_CANON_DOCUMENT_VERSION),
  sheets: z.array(sheetSchema).max(CANON_SHEETS_MAX),
  usage: z.array(usageSchema).max(CANON_USAGE_MAX),
}).strict().superRefine((document, context) => {
  const ids = new Set(document.sheets.map((sheet) => sheet.id));
  if (ids.size !== document.sheets.length || new Set(document.usage.map((item) => item.id)).size !== document.usage.length) {
    context.addIssue({ code: "custom", message: "캐논 식별자가 중복됐어요." });
  }
  if (document.usage.some((usage) => !ids.has(usage.characterId))) {
    context.addIssue({ code: "custom", message: "사용 기록의 캐릭터를 찾을 수 없어요." });
  }
  if (new TextEncoder().encode(JSON.stringify(document)).byteLength > CANON_DOCUMENT_MAX_BYTES) {
    context.addIssue({ code: "custom", message: "캐논 자료실은 8 MiB 이하로 동기화할 수 있어요." });
  }
});

export const SaveCharacterCanonSchema = z.object({
  expectedOwnerId: id,
  baseRevision: z.number().int().min(0).max(2_147_483_646),
  document: CharacterCanonDocumentSchema,
}).strict();

export const CharacterCanonSnapshotSchema: z.ZodType<CharacterCanonSnapshot> = z.object({
  ownerId: id,
  revision: z.number().int().min(0).max(2_147_483_647),
  document: CharacterCanonDocumentSchema,
  updatedAt: timestamp.nullable(),
}).strict();

export function emptyCharacterCanonDocument(): CharacterCanonDocument {
  return { version: CHARACTER_CANON_DOCUMENT_VERSION, sheets: [], usage: [] };
}
