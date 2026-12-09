import { z } from "zod";

import { isPortableCanonReference } from "@toonstudio/contracts/studio-character-canon";

export const COMIC_WORLD_DOCUMENT_VERSION = 1;
export const COMIC_WORLD_SERVER_PATH = "/api/me/comic-world";
export const COMIC_WORLD_PLACES_MAX = 64;
export const COMIC_WORLD_RULES_MAX = 32;
export const COMIC_WORLD_NAME_MAX = 80;
export const COMIC_WORLD_ALIASES_MAX = 8;
export const COMIC_WORLD_DESCRIPTION_MAX = 4_000;
export const COMIC_WORLD_ANCHORS_MAX = 16;
export const COMIC_WORLD_ANCHOR_MAX = 160;
export const COMIC_WORLD_RULE_MAX = 1_000;
export const COMIC_WORLD_REFERENCE_MAX_CHARS = 2 * 1024 * 1024;
export const COMIC_WORLD_DOCUMENT_MAX_BYTES = 8 * 1024 * 1024;

export type StudioComicWorldRightsStatus = "allowed" | "review_required" | "blocked";

export interface StudioComicWorldPlace {
  readonly id: string;
  /** 삭제 후 같은 id로 다시 만든 장소를 이전 장소와 구분하는 서버 정본 식별자. */
  readonly instanceId: string;
  readonly name: string;
  readonly aliases: readonly string[];
  readonly description: string;
  readonly visualAnchors: readonly string[];
  readonly referenceImage: string | null;
  readonly rightsStatus: StudioComicWorldRightsStatus;
  readonly canSendToExternalProvider: boolean;
  readonly active: boolean;
  readonly locked: boolean;
  readonly revision: number;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface StudioComicWorldRule {
  readonly id: string;
  readonly text: string;
  readonly active: boolean;
}

export interface StudioComicWorldDocument {
  readonly version: 1;
  readonly places: readonly StudioComicWorldPlace[];
  readonly rules: readonly StudioComicWorldRule[];
}

/** 계정 자료실의 원본을 바꾸지 않고 이 제작 세션에서 사용할 항목만 고른다. */
export interface StudioComicWorldSelection {
  readonly version: 1;
  readonly ownerId: string | null;
  readonly places: readonly { readonly id: string; readonly instanceId: string }[];
  readonly ruleIds: readonly string[];
}

export interface StudioComicWorldSnapshot {
  readonly ownerId: string;
  readonly revision: number;
  readonly document: StudioComicWorldDocument;
  readonly updatedAt: string | null;
}

const id = z.string().min(1).max(160).refine((value) => value.trim().length > 0);
const timestamp = z.string().datetime({ offset: true });
const text = (maximum: number) => z.string().refine((value) => [...value].length <= maximum);
const nonempty = (maximum: number) => text(maximum).refine((value) => value.trim().length > 0);

export const StudioComicWorldSelectionSchema: z.ZodType<StudioComicWorldSelection> = z.object({
  version: z.literal(1), ownerId: id.nullable(),
  places: z.array(z.object({ id, instanceId: id }).strict()).max(COMIC_WORLD_PLACES_MAX),
  ruleIds: z.array(id).max(COMIC_WORLD_RULES_MAX),
}).strict().superRefine((selection, context) => {
  if (new Set(selection.places.map(place => place.id)).size !== selection.places.length
    || new Set(selection.places.map(place => place.instanceId)).size !== selection.places.length
    || new Set(selection.ruleIds).size !== selection.ruleIds.length) {
    context.addIssue({ code: "custom", message: "선택한 장소나 규칙이 중복됐어요." });
  }
});

export const StudioComicWorldPlaceSchema: z.ZodType<StudioComicWorldPlace> = z.object({
  id, instanceId: id,
  name: nonempty(COMIC_WORLD_NAME_MAX),
  aliases: z.array(nonempty(COMIC_WORLD_NAME_MAX)).max(COMIC_WORLD_ALIASES_MAX).default([]),
  description: text(COMIC_WORLD_DESCRIPTION_MAX),
  visualAnchors: z.array(nonempty(COMIC_WORLD_ANCHOR_MAX)).max(COMIC_WORLD_ANCHORS_MAX).default([]),
  referenceImage: z.string().max(COMIC_WORLD_REFERENCE_MAX_CHARS).refine(isPortableCanonReference).nullable().default(null),
  rightsStatus: z.enum(["allowed", "review_required", "blocked"]),
  canSendToExternalProvider: z.boolean(),
  active: z.boolean().default(true),
  locked: z.boolean().default(false),
  revision: z.number().int().min(1).max(2_147_483_647),
  createdAt: timestamp, updatedAt: timestamp,
}).strict().superRefine((place, context) => {
  if (place.rightsStatus !== "allowed" && place.canSendToExternalProvider) {
    context.addIssue({ code: "custom", message: "권리 확인이 끝나지 않은 장소는 외부 제공자에게 보낼 수 없어요." });
  }
  const aliases = place.aliases.map((alias) => alias.normalize("NFKC").trim().toLowerCase());
  if (new Set(aliases).size !== aliases.length) {
    context.addIssue({ code: "custom", message: "같은 장소의 별칭이 중복됐어요." });
  }
});

export const StudioComicWorldDocumentSchema: z.ZodType<StudioComicWorldDocument> = z.object({
  version: z.literal(COMIC_WORLD_DOCUMENT_VERSION),
  places: z.array(StudioComicWorldPlaceSchema).max(COMIC_WORLD_PLACES_MAX),
  rules: z.array(z.object({ id, text: nonempty(COMIC_WORLD_RULE_MAX), active: z.boolean().default(true) }).strict()).max(COMIC_WORLD_RULES_MAX),
}).strict().superRefine((document, context) => {
  if (new Set(document.places.map((place) => place.id)).size !== document.places.length
    || new Set(document.places.map((place) => place.instanceId)).size !== document.places.length
    || new Set(document.rules.map((rule) => rule.id)).size !== document.rules.length) {
    context.addIssue({ code: "custom", message: "장소나 규칙의 식별자가 중복됐어요." });
  }
  if (new TextEncoder().encode(JSON.stringify(document)).byteLength > COMIC_WORLD_DOCUMENT_MAX_BYTES) {
    context.addIssue({ code: "custom", message: "세계관 자료실은 UTF-8 JSON 8 MiB 이하로 동기화할 수 있어요." });
  }
});

export const SaveStudioComicWorldSchema = z.object({
  expectedOwnerId: id,
  baseRevision: z.number().int().min(0).max(2_147_483_646),
  document: StudioComicWorldDocumentSchema,
}).strict();

export const StudioComicWorldSnapshotSchema: z.ZodType<StudioComicWorldSnapshot> = z.object({
  ownerId: id,
  revision: z.number().int().min(0).max(2_147_483_647),
  document: StudioComicWorldDocumentSchema,
  updatedAt: timestamp.nullable(),
}).strict();

export function emptyStudioComicWorldDocument(): StudioComicWorldDocument {
  return { version: COMIC_WORLD_DOCUMENT_VERSION, places: [], rules: [] };
}

/** 활성·권리·외부 전송 동의를 모두 확인한다. 잠금은 전송 권한을 부여하지 않는다. */
export function canSendStudioComicWorldPlace(place: StudioComicWorldPlace): boolean {
  return place.active && place.rightsStatus === "allowed" && place.canSendToExternalProvider;
}
