import {
  STUDIO_WRITER_ROOM_LIMITS,
  STUDIO_WRITER_ROOM_SFX_EMPHASIS,
  STUDIO_WRITER_ROOM_SFX_SCALES,
  STUDIO_WRITER_ROOM_STAGES,
  StudioWriterRoomSafeIdSchema as SafeIdSchema,
  type StudioWriterRoomDocument,
  type StudioWriterRoomSfx,
  type StudioWriterRoomStage,
  type StudioWriterRoomSuggestionValue,
} from "@toonstudio/contracts/studio-writer-room";

import { STUDIO_SFX_PRESET_IDS } from "../runtime-leaves/studio-sfx-preset-ids";
import { STUDIO_CHARACTER_BIBLE_MAX_ID_LENGTH } from "../studio-character-bible";

export const PROVENANCE_REF_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:/-]*$/u;
export const BLOCKED_PATH_SEGMENTS = new Set(["__proto__", "prototype", "constructor"]);
export const SFX_PRESET_IDS = new Set<string>(STUDIO_SFX_PRESET_IDS);
export const LEGACY_TIMESTAMP = "1970-01-01T00:00:00.000Z";

export interface ParsedTargetPath {
  stage: StudioWriterRoomStage;
  collection?: "items" | "dialogue" | "sfx";
  itemId?: string;
  field: string;
}

const TARGET_FIELDS = {
  premise: new Set(["text", "characterIds"]),
  synopsis: new Set(["text", "characterIds"]),
  "episode-outline": new Set(["title", "summary", "characterIds"]),
  beats: new Set(["order", "title", "summary", "characterIds"]),
  scenes: new Set([
    "order",
    "beatIds",
    "heading",
    "summary",
    "location",
    "time",
    "characterIds",
  ]),
  "panel-plan": new Set(["order", "sceneId", "shot", "action", "characterIds"]),
  dialogue: new Set(["order", "panelId", "characterId", "text"]),
  sfx: new Set([
    "order",
    "panelId",
    "presetId",
    "customText",
    "style.emphasis",
    "style.scale",
  ]),
} as const;

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function stripUnsafeControls(value: string): string {
  let result = "";
  for (const character of value) {
    const code = character.codePointAt(0) ?? 0;
    if (code <= 8 || code === 11 || code === 12 || (code >= 14 && code <= 31) || code === 127) {
      continue;
    }
    result += character;
  }
  return result;
}

export function normalizeText(value: unknown, maxLength: number): string {
  return typeof value === "string"
    ? stripUnsafeControls(value).trim().slice(0, maxLength)
    : "";
}

export function normalizeSafeId(value: unknown): string | null {
  const id = normalizeText(value, STUDIO_WRITER_ROOM_LIMITS.maxIdLength);
  return SafeIdSchema.safeParse(id).success ? id : null;
}

export function normalizeCharacterId(value: unknown): string | null {
  const id = normalizeText(value, STUDIO_CHARACTER_BIBLE_MAX_ID_LENGTH);
  return id ? id : null;
}

export function normalizeReferenceId(value: unknown): string {
  return normalizeSafeId(value) ?? "";
}

export function normalizeOrder(value: unknown): number {
  const numeric = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(numeric)) return 0;
  return Math.max(0, Math.min(STUDIO_WRITER_ROOM_LIMITS.maxOrder, Math.trunc(numeric)));
}

function normalizeUniqueStrings(
  value: unknown,
  normalizeItem: (candidate: unknown) => string | null,
): string[] {
  const candidates = Array.isArray(value) ? value : [];
  const result = new Set<string>();
  for (const candidate of candidates) {
    const item = normalizeItem(candidate);
    if (item) result.add(item);
  }
  return [...result].sort();
}

export function normalizeCharacterIds(value: unknown): string[] {
  return normalizeUniqueStrings(value, normalizeCharacterId);
}

export function normalizeReferenceIds(value: unknown): string[] {
  return normalizeUniqueStrings(value, normalizeSafeId);
}

export function normalizeTimestamp(value: unknown, fallback = LEGACY_TIMESTAMP): string {
  if (typeof value !== "string") return fallback;
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : fallback;
}

export function normalizeProvenanceRef(value: unknown): string | undefined {
  const normalized = normalizeText(value, STUDIO_WRITER_ROOM_LIMITS.maxProvenanceRefLength);
  if (!normalized || !PROVENANCE_REF_PATTERN.test(normalized)) return undefined;
  if (normalized.split(/[.:/]/u).some((segment) => BLOCKED_PATH_SEGMENTS.has(segment))) {
    return undefined;
  }
  return normalized;
}

export function parseTargetPath(value: unknown): ParsedTargetPath | null {
  if (typeof value !== "string" || value.length > 500) return null;
  const parts = value.split(".");
  if (parts.some((part) => !part || BLOCKED_PATH_SEGMENTS.has(part))) return null;
  if (parts[0] !== "stages") return null;
  const stage = parts[1] as StudioWriterRoomStage;
  if (!STUDIO_WRITER_ROOM_STAGES.includes(stage)) return null;

  if (stage === "premise" || stage === "synopsis" || stage === "episode-outline") {
    if (parts.length !== 3 || !TARGET_FIELDS[stage].has(parts[2])) return null;
    return { stage, field: parts[2] };
  }
  if (stage === "beats" || stage === "scenes" || stage === "panel-plan") {
    if (
      parts.length !== 5 ||
      parts[2] !== "items" ||
      !normalizeSafeId(parts[3]) ||
      !TARGET_FIELDS[stage].has(parts[4])
    ) {
      return null;
    }
    return { stage, collection: "items", itemId: parts[3], field: parts[4] };
  }
  if (stage !== "dialogue-sfx") return null;
  const collection = parts[2];
  if (collection !== "dialogue" && collection !== "sfx") return null;
  const isStyleField = collection === "sfx" && parts.length === 6 && parts[4] === "style";
  const field = isStyleField ? `style.${parts[5]}` : parts[4];
  if (
    (!isStyleField && parts.length !== 5) ||
    !normalizeSafeId(parts[3]) ||
    !TARGET_FIELDS[collection].has(field)
  ) {
    return null;
  }
  return { stage, collection, itemId: parts[3], field };
}

export function isStudioWriterRoomTargetPath(value: unknown): value is string {
  return parseTargetPath(value) !== null;
}

export function cloneSuggestionValue(
  value: StudioWriterRoomSuggestionValue,
): StudioWriterRoomSuggestionValue {
  return Array.isArray(value) ? value.slice() : value;
}

export function findTargetValue(
  document: StudioWriterRoomDocument,
  target: ParsedTargetPath,
): StudioWriterRoomSuggestionValue | undefined {
  if (target.stage === "premise" || target.stage === "synopsis") {
    const content = document.stages[target.stage];
    return target.field === "characterIds" ? content.characterIds.slice() : content.text;
  }
  if (target.stage === "episode-outline") {
    const content = document.stages[target.stage];
    if (target.field === "characterIds") return content.characterIds.slice();
    return target.field === "title" ? content.title : content.summary;
  }
  const itemId = target.itemId;
  if (!itemId) return undefined;
  if (target.stage === "beats") {
    const item = document.stages.beats.items.find(({ id }) => id === itemId);
    if (!item) return undefined;
    if (target.field === "characterIds") return item.characterIds.slice();
    if (target.field === "order") return item.order;
    return target.field === "title" ? item.title : item.summary;
  }
  if (target.stage === "scenes") {
    const item = document.stages.scenes.items.find(({ id }) => id === itemId);
    if (!item) return undefined;
    if (target.field === "characterIds") return item.characterIds.slice();
    if (target.field === "beatIds") return item.beatIds.slice();
    if (target.field === "order") return item.order;
    if (target.field === "heading") return item.heading;
    if (target.field === "summary") return item.summary;
    if (target.field === "location") return item.location;
    return item.time;
  }
  if (target.stage === "panel-plan") {
    const item = document.stages["panel-plan"].items.find(({ id }) => id === itemId);
    if (!item) return undefined;
    if (target.field === "characterIds") return item.characterIds.slice();
    if (target.field === "order") return item.order;
    if (target.field === "sceneId") return item.sceneId;
    if (target.field === "shot") return item.shot;
    return item.action;
  }
  if (target.collection === "dialogue") {
    const item = document.stages["dialogue-sfx"].dialogue.find(({ id }) => id === itemId);
    if (!item) return undefined;
    if (target.field === "order") return item.order;
    if (target.field === "panelId") return item.panelId;
    if (target.field === "characterId") return item.characterId;
    return item.text;
  }
  const item = document.stages["dialogue-sfx"].sfx.find(({ id }) => id === itemId);
  if (!item) return undefined;
  if (target.field === "order") return item.order;
  if (target.field === "panelId") return item.panelId;
  if (target.field === "presetId") return item.presetId;
  if (target.field === "customText") return item.customText;
  if (target.field === "style.emphasis") return item.style.emphasis;
  return item.style.scale;
}

export function coerceTargetValue(
  target: ParsedTargetPath,
  value: unknown,
): StudioWriterRoomSuggestionValue | undefined {
  if (target.field === "order") {
    if (
      typeof value !== "number"
      || !Number.isInteger(value)
      || value < 0
      || value > STUDIO_WRITER_ROOM_LIMITS.maxOrder
    ) {
      return undefined;
    }
    return value;
  }
  if (target.field === "characterIds") {
    if (!Array.isArray(value)) return undefined;
    return normalizeCharacterIds(value);
  }
  if (target.field === "beatIds") {
    if (!Array.isArray(value)) return undefined;
    return normalizeReferenceIds(value);
  }
  if (target.field === "characterId") {
    if (value === null) return null;
    return normalizeCharacterId(value) ?? undefined;
  }
  if (target.field === "presetId") {
    if (value === null) return null;
    const presetId = normalizeText(value, STUDIO_WRITER_ROOM_LIMITS.maxIdLength);
    return SFX_PRESET_IDS.has(presetId) ? presetId : undefined;
  }
  if (target.field === "style.emphasis") {
    return STUDIO_WRITER_ROOM_SFX_EMPHASIS.includes(
      value as (typeof STUDIO_WRITER_ROOM_SFX_EMPHASIS)[number],
    )
      ? (value as (typeof STUDIO_WRITER_ROOM_SFX_EMPHASIS)[number])
      : undefined;
  }
  if (target.field === "style.scale") {
    return STUDIO_WRITER_ROOM_SFX_SCALES.includes(
      value as (typeof STUDIO_WRITER_ROOM_SFX_SCALES)[number],
    )
      ? (value as (typeof STUDIO_WRITER_ROOM_SFX_SCALES)[number])
      : undefined;
  }
  if (typeof value !== "string") return undefined;
  const maximum = target.field === "customText"
    ? STUDIO_WRITER_ROOM_LIMITS.maxSfxTextLength
    : target.field === "text" && target.collection === "dialogue"
      ? STUDIO_WRITER_ROOM_LIMITS.maxDialogueLength
      : ["title", "heading", "location", "time", "shot"].includes(target.field)
        ? STUDIO_WRITER_ROOM_LIMITS.maxShortTextLength
        : target.field.endsWith("Id")
          ? STUDIO_WRITER_ROOM_LIMITS.maxIdLength
          : STUDIO_WRITER_ROOM_LIMITS.maxTextLength;
  const normalized = normalizeText(value, maximum);
  if (target.field.endsWith("Id") && normalized && !normalizeSafeId(normalized)) return undefined;
  return normalized;
}

export function replaceAllowlistedItemField<T extends object>(
  item: T,
  target: ParsedTargetPath,
  value: StudioWriterRoomSuggestionValue,
): T {
  if (target.field === "style.emphasis" || target.field === "style.scale") {
    const sfx = item as T & StudioWriterRoomSfx;
    const styleField = target.field === "style.emphasis" ? "emphasis" : "scale";
    return { ...sfx, style: { ...sfx.style, [styleField]: value } };
  }
  // target.field has already passed the fixed grammar above; no caller-controlled key reaches here.
  return { ...item, [target.field]: cloneSuggestionValue(value) };
}
