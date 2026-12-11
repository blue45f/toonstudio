import { z } from "zod";

import {
  EASY_COMIC_ACCESSORIES, EASY_COMIC_BACKGROUNDS, EASY_COMIC_BUBBLE_STYLES,
  EASY_COMIC_EFFECTS, EASY_COMIC_EXPRESSIONS, EASY_COMIC_FORMATS, EASY_COMIC_GENRES,
  EASY_COMIC_POSES, EASY_COMIC_SHOT_ANGLES, getEasyComicFormat,
  type EasyComicProject,
} from "./easy-comic-catalog";
import { EASY_COMIC_VFX_PRESETS } from "./easy-comic-vfx";

export const easyComicIdSchema = z.string().min(1).max(200).refine((value) => Array.from(value).every((character) => character.charCodeAt(0) >= 32));
const text = z.string().max(4000);
const coordinate = z.number().finite().min(-10_000).max(10_000);
const color = z.string().regex(/^#[0-9a-f]{6}$/iu);
const slot = z.enum(["left", "center", "right"]);
function option<T extends string>(values: readonly { readonly id: T }[]) {
  return z.custom<T>((value) => typeof value === "string" && values.some((item) => item.id === value));
}

export const easyComicArtworkSchema = z.object({
  assetId: easyComicIdSchema,
  sourceDocumentId: easyComicIdSchema,
  handoffId: easyComicIdSchema,
});
export const easyComicProjectSchema = z.object({
  id: easyComicIdSchema, title: text, premise: text,
  genre: option(EASY_COMIC_GENRES), formatId: option(EASY_COMIC_FORMATS),
  characters: z.array(z.object({
    id: easyComicIdSchema, name: text, roleKo: text,
    hairStyle: z.enum(["bob", "short", "long", "ponytail", "wavy", "spiky"]),
    hairColor: color, outfitColor: color, skinTone: color, accessory: option(EASY_COMIC_ACCESSORIES),
  })).min(1).max(32),
  panels: z.array(z.object({
    id: easyComicIdSchema, caption: text, backgroundId: option(EASY_COMIC_BACKGROUNDS),
    shotAngle: option(EASY_COMIC_SHOT_ANGLES),
    cast: z.array(z.object({ characterId: easyComicIdSchema, slot, expression: option(EASY_COMIC_EXPRESSIONS), pose: option(EASY_COMIC_POSES) })).max(3),
    bubble: z.object({ id: easyComicIdSchema, text, style: option(EASY_COMIC_BUBBLE_STYLES), speakerSlot: slot, offsetX: coordinate, offsetY: coordinate }),
    effect: option(EASY_COMIC_EFFECTS), vfxId: option(EASY_COMIC_VFX_PRESETS).optional(),
    vfxIntensity: z.number().finite().min(0).max(100).optional(),
    sfxText: text, bgmMood: text, emotion: z.enum(["flutter", "shock", "anger", "comic", "tension", "warmth"]),
    cssFilter: z.string().max(1000).optional(),
    filterValues: z.object({ blurPx: coordinate, brightnessPct: coordinate, contrastPct: coordinate, saturatePct: coordinate, hueDeg: coordinate }).optional(),
    artwork: easyComicArtworkSchema.optional(),
  })).min(1).max(12),
  promptBundle: z.array(z.object({ panelIndex: z.number().int().min(0).max(12), shotSummary: text, positivePrompt: text, consistencyTag: text })).max(12).optional(),
}).superRefine((project, ctx) => {
  if (new Set(project.panels.map((panel) => panel.id)).size !== project.panels.length
    || new Set(project.characters.map((character) => character.id)).size !== project.characters.length) {
    ctx.addIssue({ code: "custom", message: "컷과 인물의 식별자가 중복돼요." });
  }
  if (project.panels.length > getEasyComicFormat(project.formatId).maxPanels) ctx.addIssue({ code: "custom", message: "선택한 형식의 컷 수를 넘었어요." });
  const characters = new Set(project.characters.map((character) => character.id));
  if (project.panels.some((panel) => panel.cast.some((cast) => !characters.has(cast.characterId)))) ctx.addIssue({ code: "custom", message: "컷의 출연진을 찾을 수 없어요." });
});

export function parseEasyComicProject(value: unknown): EasyComicProject {
  return easyComicProjectSchema.parse(value);
}

// 과거 원고의 UUID와 SQLite 보관함의 양의 정수 revision을 모두 읽는다.
const revisionSchema = z.union([z.string().uuid(), z.string().regex(/^[1-9][0-9]{0,15}$/u)
  .refine(value => Number.isSafeInteger(Number(value)))]);
export const easyComicOriginSchema = z.object({
  handoffId: easyComicIdSchema,
  projectId: easyComicIdSchema,
  panelId: easyComicIdSchema,
  projectRevision: revisionSchema,
});
export type EasyComicOrigin = z.infer<typeof easyComicOriginSchema>;

export const easyComicHandoffSchema = z.object({
  schemaVersion: z.literal(1),
  id: easyComicIdSchema,
  actorId: easyComicIdSchema.nullable(),
  direction: z.enum(["to-artwork", "to-comic"]),
  origin: easyComicOriginSchema,
  documentId: z.string().min(1).max(100),
  assetId: easyComicIdSchema,
  status: z.enum(["pending", "applied"]),
  createdAtIso: z.string().datetime(),
});
export type EasyComicHandoff = z.infer<typeof easyComicHandoffSchema>;

export interface SavedEasyComicProject {
  readonly schemaVersion: 1;
  readonly actorId: string | null;
  readonly project: EasyComicProject;
  readonly revision: string;
  readonly savedAtIso: string;
  readonly appliedHandoffIds: readonly string[];
}
export const savedEasyComicProjectSchema = z.object({
  schemaVersion: z.literal(1), actorId: easyComicIdSchema.nullable(), project: easyComicProjectSchema,
  revision: revisionSchema, savedAtIso: z.string().datetime(),
  appliedHandoffIds: z.array(easyComicIdSchema).max(2000),
});

export class EasyComicConflictError extends Error {
  constructor() {
    super("다른 탭이나 원고에서 작품이 바뀌어 저장과 적용을 멈췄어요. 현재 작업을 JSON으로 보관한 뒤 저장된 작품을 다시 열어 주세요.");
    this.name = "EasyComicConflictError";
  }
}

export function easyComicFailureMessage(error: unknown): string {
  if (error instanceof DOMException && error.name === "QuotaExceededError") return "작품 저장 공간이 부족해요. 현재 작업을 JSON으로 보관하고 공간을 확보한 뒤 다시 저장해 주세요.";
  return error instanceof Error ? error.message : "작품 저장에 실패했어요. 현재 작업은 화면에 보존되어 있어요.";
}
