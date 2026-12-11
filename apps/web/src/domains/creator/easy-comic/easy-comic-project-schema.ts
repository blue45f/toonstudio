import {
  EASY_COMIC_ACCESSORIES, EASY_COMIC_BACKGROUNDS, EASY_COMIC_BUBBLE_STYLES,
  EASY_COMIC_EFFECTS, EASY_COMIC_EXPRESSIONS, EASY_COMIC_FORMATS, EASY_COMIC_GENRES,
  EASY_COMIC_POSES, EASY_COMIC_SHOT_ANGLES, getEasyComicFormat,
  type EasyComicCharacter, type EasyComicPanel, type EasyComicProject,
} from "./easy-comic-catalog";
import { buildEasyComicPromptBundle } from "./easy-comic-director";
import { EASY_COMIC_VFX_PRESETS } from "./easy-comic-vfx";

export type EasyComicLibraryErrorCode = "invalid" | "too-large" | "unavailable" | "auth-changed" | "conflict" | "full";
export class EasyComicLibraryError extends Error {
  constructor(readonly code: EasyComicLibraryErrorCode) {
    super(code);
    this.name = "EasyComicLibraryError";
  }
}

export const EASY_COMIC_IMPORT_LIMIT = 1_000_000;
export const EASY_COMIC_PORTABLE_FILE_LIMIT = 64_000_000;
const slots = ["left", "center", "right"] as const;
const emotions = ["flutter", "shock", "anger", "comic", "tension", "warmth"] as const;
const hairStyles = ["bob", "short", "long", "ponytail", "wavy", "spiky"] as const;

export function easyComicRecord(value: unknown): Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) throw new EasyComicLibraryError("invalid");
  return value as Record<string, unknown>;
}
function knownFields(value: Record<string, unknown>, fields: readonly string[]): void {
  if (Object.keys(value).some(key => !fields.includes(key))) throw new EasyComicLibraryError("invalid");
}
export function easyComicText(value: unknown, limit: number, empty = true): string {
  if (typeof value !== "string" || value.length > limit || (!empty && !value.trim())) throw new EasyComicLibraryError("invalid");
  return value;
}
function id(value: unknown): string {
  const result = easyComicText(value, 128, false);
  if (!/^[A-Za-z0-9][A-Za-z0-9_.:-]*$/u.test(result)) throw new EasyComicLibraryError("invalid");
  return result;
}
function choice<T extends string>(value: unknown, choices: readonly T[]): T {
  const result = choices.find(item => item === value);
  if (result === undefined) throw new EasyComicLibraryError("invalid");
  return result;
}
function number(value: unknown, min: number, max: number): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max) throw new EasyComicLibraryError("invalid");
  return value;
}
function list(value: unknown, min: number, max: number): unknown[] {
  if (!Array.isArray(value) || value.length < min || value.length > max) throw new EasyComicLibraryError("invalid");
  return value;
}
function color(value: unknown): string {
  const result = easyComicText(value, 9, false);
  if (!/^#(?:[a-fA-F0-9]{3}|[a-fA-F0-9]{4}|[a-fA-F0-9]{6}|[a-fA-F0-9]{8})$/u.test(result)) throw new EasyComicLibraryError("invalid");
  return result;
}
function character(value: unknown): EasyComicCharacter {
  const raw = easyComicRecord(value);
  knownFields(raw, ["id", "name", "roleKo", "hairStyle", "hairColor", "outfitColor", "skinTone", "accessory"]);
  return {
    id: id(raw.id), name: easyComicText(raw.name, 240), roleKo: easyComicText(raw.roleKo, 1_000),
    hairStyle: choice(raw.hairStyle, hairStyles), hairColor: color(raw.hairColor),
    outfitColor: color(raw.outfitColor), skinTone: color(raw.skinTone),
    accessory: choice(raw.accessory, EASY_COMIC_ACCESSORIES.map(item => item.id)),
  };
}
function cssFilter(value: unknown): string {
  const result = easyComicText(value, 400);
  if (result === "" || result === "none") return result;
  const token = /^(blur|brightness|contrast|saturate|hue-rotate)\((-?\d+(?:\.\d+)?)(px|%|deg)\)$/u;
  const parts = result.split(" ");
  if (parts.length > 5) throw new EasyComicLibraryError("invalid");
  for (const part of parts) {
    const match = token.exec(part);
    if (!match) throw new EasyComicLibraryError("invalid");
    const amount = Number(match[2]);
    const unit = match[3];
    if (match[1] === "blur") { if (unit !== "px") throw new EasyComicLibraryError("invalid"); number(amount, 0, 24); }
    else if (match[1] === "hue-rotate") { if (unit !== "deg") throw new EasyComicLibraryError("invalid"); number(amount, -180, 180); }
    else { if (unit !== "%") throw new EasyComicLibraryError("invalid"); number(amount, 0, 200); }
  }
  return result;
}
function panel(value: unknown, characterIds: ReadonlySet<string>): EasyComicPanel {
  const raw = easyComicRecord(value);
  knownFields(raw, ["id", "caption", "backgroundId", "shotAngle", "cast", "bubble", "effect", "vfxId", "vfxIntensity",
    "sfxText", "bgmMood", "emotion", "cssFilter", "filterValues", "artwork"]);
  let artwork: EasyComicPanel["artwork"];
  if (raw.artwork !== undefined) {
    const ref = easyComicRecord(raw.artwork);
    knownFields(ref, ["assetId", "sourceDocumentId", "handoffId"]);
    artwork = { assetId: id(ref.assetId), sourceDocumentId: id(ref.sourceDocumentId), handoffId: id(ref.handoffId) };
  }
  const cast = list(raw.cast, 0, 3).map(item => {
    const member = easyComicRecord(item);
    knownFields(member, ["characterId", "slot", "expression", "pose"]);
    const characterId = id(member.characterId);
    if (!characterIds.has(characterId)) throw new EasyComicLibraryError("invalid");
    return {
      characterId, slot: choice(member.slot, slots),
      expression: choice(member.expression, EASY_COMIC_EXPRESSIONS.map(entry => entry.id)),
      pose: choice(member.pose, EASY_COMIC_POSES.map(entry => entry.id)),
    };
  });
  if (new Set(cast.map(item => item.slot)).size !== cast.length) throw new EasyComicLibraryError("invalid");
  const bubble = easyComicRecord(raw.bubble);
  knownFields(bubble, ["id", "text", "style", "speakerSlot", "offsetX", "offsetY"]);
  let filterValues: EasyComicPanel["filterValues"];
  if (raw.filterValues !== undefined) {
    const filters = easyComicRecord(raw.filterValues);
    knownFields(filters, ["blurPx", "brightnessPct", "contrastPct", "saturatePct", "hueDeg"]);
    filterValues = {
      blurPx: number(filters.blurPx, 0, 24), brightnessPct: number(filters.brightnessPct, -100, 100),
      contrastPct: number(filters.contrastPct, -100, 100), saturatePct: number(filters.saturatePct, -100, 100),
      hueDeg: number(filters.hueDeg, -180, 180),
    };
  }
  return {
    id: id(raw.id), caption: easyComicText(raw.caption, 10_000),
    backgroundId: choice(raw.backgroundId, EASY_COMIC_BACKGROUNDS.map(item => item.id)),
    shotAngle: choice(raw.shotAngle, EASY_COMIC_SHOT_ANGLES.map(item => item.id)),
    cast,
    bubble: {
      id: id(bubble.id), text: easyComicText(bubble.text, 10_000),
      style: choice(bubble.style, EASY_COMIC_BUBBLE_STYLES.map(item => item.id)),
      speakerSlot: choice(bubble.speakerSlot, slots),
      offsetX: number(bubble.offsetX, -10_000, 10_000), offsetY: number(bubble.offsetY, -10_000, 10_000),
    },
    effect: choice(raw.effect, EASY_COMIC_EFFECTS.map(item => item.id)),
    sfxText: easyComicText(raw.sfxText, 2_000), bgmMood: easyComicText(raw.bgmMood, 2_000),
    emotion: choice(raw.emotion, emotions),
    ...(raw.vfxId === undefined ? {} : { vfxId: choice(raw.vfxId, EASY_COMIC_VFX_PRESETS.map(item => item.id)) }),
    ...(raw.vfxIntensity === undefined ? {} : { vfxIntensity: number(raw.vfxIntensity, 0, 100) }),
    ...(raw.cssFilter === undefined ? {} : { cssFilter: cssFilter(raw.cssFilter) }),
    ...(filterValues === undefined ? {} : { filterValues }),
    ...(artwork === undefined ? {} : { artwork }),
  };
}

/** 내보낸 현행 필드만 받아 새 객체를 만든다. 알 수 없는 필드는 조용히 버리지 않고 가져오기를 거절한다. */
export function validateEasyComicProject(value: unknown): EasyComicProject {
  const raw = easyComicRecord(value);
  knownFields(raw, ["id", "title", "premise", "genre", "formatId", "characters", "panels", "promptBundle"]);
  const formatId = choice(raw.formatId, EASY_COMIC_FORMATS.map(item => item.id));
  const characters = list(raw.characters, 1, 32).map(character);
  const characterIds = new Set(characters.map(item => item.id));
  if (characterIds.size !== characters.length) throw new EasyComicLibraryError("invalid");
  const panels = list(raw.panels, 1, getEasyComicFormat(formatId).maxPanels).map(item => panel(item, characterIds));
  if (new Set(panels.map(item => item.id)).size !== panels.length) throw new EasyComicLibraryError("invalid");
  const project: EasyComicProject = {
    id: id(raw.id), title: easyComicText(raw.title, 240), premise: easyComicText(raw.premise, 10_000),
    genre: choice(raw.genre, EASY_COMIC_GENRES.map(item => item.id)), formatId, characters, panels,
  };
  // 프롬프트 묶음은 저장 원고에서 파생한다. 외부 JSON의 임의 프롬프트를 실행하지 않는다.
  return { ...project, promptBundle: buildEasyComicPromptBundle(project) };
}

/** 기존 JSON 저장 형식을 그대로 받는다. 파싱 오류일 때 현재 작품은 교체하지 않는다. */
export function parseEasyComicProjectJson(raw: string): EasyComicProject {
  if (raw.length > EASY_COMIC_IMPORT_LIMIT) throw new EasyComicLibraryError("too-large");
  let value: unknown;
  try { value = JSON.parse(raw); } catch { throw new EasyComicLibraryError("invalid"); }
  const document = easyComicRecord(value);
  knownFields(document, ["schema", "exportedAt", "project"]);
  if (document.schema !== "toonstudio.easy-comic") throw new EasyComicLibraryError("invalid");
  const project = validateEasyComicProject(document.project);
  if (project.panels.some(panel => panel.artwork)) throw new EasyComicLibraryError("invalid");
  return project;
}
