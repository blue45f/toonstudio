import type {
  StudioAiVisualBibleDocument,
  StudioAiVisualBibleEntry,
} from "./studio-ai-comic-director-session";

/** 장소 원본은 작품 바이블 안에만 저장한다. 컷에는 생성 당시의 복사본을 보관한다. */
export interface StudioWorldPlaceMetadata {
  readonly aliases: readonly string[];
  readonly description: string;
  readonly contextRules: readonly string[];
  readonly active: boolean;
  readonly locked: boolean;
}

export interface StudioWorldPlace extends StudioWorldPlaceMetadata {
  readonly id: string;
  readonly name: string;
  readonly version: string;
  readonly referenceAssetIds: readonly string[];
  readonly rightsStatus: StudioAiVisualBibleEntry["rightsStatus"];
  readonly canSendToExternalProvider: boolean;
}

export interface StudioWorldPlaceSnapshot {
  readonly version: 1;
  readonly placeId: string;
  readonly placeVersion: string;
  readonly bibleRevision: number;
  readonly name: string;
  readonly description: string;
  readonly contextRules: readonly string[];
  readonly worldRules: readonly string[];
  readonly referenceAssetIds: readonly string[];
  readonly rightsStatus: "allowed";
  readonly canSendToExternalProvider: true;
}

export const STUDIO_WORLD_PLACE_LIMITS = Object.freeze({
  places: 64,
  aliases: 8,
  aliasCharacters: 100,
  nameCharacters: 100,
  descriptionCharacters: 1_000,
  rules: 5,
  ruleCharacters: 240,
  referenceAssets: 6,
});

export type StudioWorldPlaceErrorCode = "invalid" | "limit" | "locked" | "missing" | "conflict";

export class StudioWorldPlaceError extends Error {
  constructor(readonly code: StudioWorldPlaceErrorCode) {
    super(`Studio world place: ${code}`);
    this.name = "StudioWorldPlaceError";
  }
}

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function text(value: unknown, max: number): string {
  return typeof value === "string" ? value.normalize("NFKC").trim().slice(0, max) : "";
}

function normalizedName(value: string): string {
  return value.normalize("NFKC").toLocaleLowerCase().replace(/\s+/gu, " ").trim();
}

function boundedStrings(value: unknown, count: number, max: number): readonly string[] {
  if (!Array.isArray(value)) return Object.freeze([]);
  const output: string[] = [];
  const seen = new Set<string>();
  for (const item of value.slice(0, count * 4)) {
    const clean = text(item, max);
    const key = normalizedName(clean);
    if (!clean || seen.has(key)) continue;
    seen.add(key);
    output.push(clean);
    if (output.length === count) break;
  }
  return Object.freeze(output);
}

export function hydrateStudioWorldRules(value: unknown): readonly string[] {
  return boundedStrings(value, STUDIO_WORLD_PLACE_LIMITS.rules, STUDIO_WORLD_PLACE_LIMITS.ruleCharacters);
}

export function hydrateStudioWorldPlaceMetadata(value: unknown): StudioWorldPlaceMetadata | undefined {
  const source = record(value);
  if (!source) return undefined;
  return Object.freeze({
    aliases: boundedStrings(source.aliases, STUDIO_WORLD_PLACE_LIMITS.aliases, STUDIO_WORLD_PLACE_LIMITS.aliasCharacters),
    description: text(source.description, STUDIO_WORLD_PLACE_LIMITS.descriptionCharacters),
    contextRules: hydrateStudioWorldRules(source.contextRules),
    active: source.active !== false,
    locked: source.locked === true,
  });
}

export function hydrateStudioWorldPlaceSnapshot(value: unknown): StudioWorldPlaceSnapshot | undefined {
  const source = record(value);
  if (!source || source.version !== 1 || typeof source.placeId !== "string"
    || !source.placeId.trim() || source.placeId.length > 128 || typeof source.name !== "string"
    || !source.name.trim() || !Number.isSafeInteger(source.bibleRevision) || Number(source.bibleRevision) < 1
    || source.rightsStatus !== "allowed" || source.canSendToExternalProvider !== true) return undefined;
  return Object.freeze({
    version: 1,
    placeId: source.placeId,
    placeVersion: text(source.placeVersion, 100),
    bibleRevision: Number(source.bibleRevision),
    name: text(source.name, STUDIO_WORLD_PLACE_LIMITS.nameCharacters),
    description: text(source.description, STUDIO_WORLD_PLACE_LIMITS.descriptionCharacters),
    contextRules: hydrateStudioWorldRules(source.contextRules),
    worldRules: hydrateStudioWorldRules(source.worldRules),
    referenceAssetIds: boundedStrings(source.referenceAssetIds, STUDIO_WORLD_PLACE_LIMITS.referenceAssets, 256),
    rightsStatus: "allowed",
    canSendToExternalProvider: true,
  });
}

export function readStudioWorldPlaces(bible: StudioAiVisualBibleDocument): readonly StudioWorldPlace[] {
  return Object.freeze(bible.entries.filter((entry) => entry.kind === "location"
    && entry.id.trim().length > 0 && entry.id.length <= 128 && entry.name.trim().length > 0)
    .slice(0, STUDIO_WORLD_PLACE_LIMITS.places).map((entry) => {
    const metadata = hydrateStudioWorldPlaceMetadata(entry.place);
    // 이전 버전의 장소도 기존 제약을 보존한 채 편집할 수 있다.
    const legacyRules = entry.constraints.map((constraint) =>
      constraint.strength === "forbidden" ? `금지: ${constraint.description}` : constraint.description);
    return Object.freeze({
      id: entry.id,
      name: text(entry.name, STUDIO_WORLD_PLACE_LIMITS.nameCharacters),
      version: text(entry.version, 100),
      referenceAssetIds: boundedStrings(entry.referenceAssetIds, STUDIO_WORLD_PLACE_LIMITS.referenceAssets, 256),
      rightsStatus: entry.rightsStatus,
      canSendToExternalProvider: entry.canSendToExternalProvider,
      aliases: metadata?.aliases ?? Object.freeze([]),
      description: metadata?.description ?? "",
      contextRules: metadata?.contextRules ?? hydrateStudioWorldRules(legacyRules),
      active: metadata?.active ?? true,
      locked: metadata?.locked ?? false,
    });
  }));
}

function checkText(value: string, max: number, required = false): string {
  if (typeof value !== "string" || value.length > max) throw new StudioWorldPlaceError("invalid");
  const clean = value.normalize("NFKC").trim();
  if (clean.length > max || (required && !clean)) throw new StudioWorldPlaceError("invalid");
  return clean;
}

function checkedStrings(value: readonly string[], count: number, max: number): readonly string[] {
  if (!Array.isArray(value) || value.length > count) throw new StudioWorldPlaceError("limit");
  const clean = value.map((item) => checkText(item, max)).filter(Boolean);
  return boundedStrings(clean, count, max);
}

function reviseBible(
  bible: StudioAiVisualBibleDocument,
  patch: Pick<StudioAiVisualBibleDocument, "entries"> | Pick<StudioAiVisualBibleDocument, "worldRules">,
): StudioAiVisualBibleDocument {
  return {
    ...bible,
    ...patch,
    revision: bible.revision + 1,
    status: "draft",
    updatedAt: new Date().toISOString(),
  };
}

export type StudioWorldPlaceInput = Pick<StudioWorldPlace, "id" | "name" | "aliases" | "description" | "contextRules">;

export function putStudioWorldPlace(
  bible: StudioAiVisualBibleDocument,
  input: StudioWorldPlaceInput,
): StudioAiVisualBibleDocument {
  const id = checkText(input.id, 128, true);
  const name = checkText(input.name, STUDIO_WORLD_PLACE_LIMITS.nameCharacters, true);
  const places = readStudioWorldPlaces(bible);
  const existing = places.find((place) => place.id === id);
  if (existing?.locked) throw new StudioWorldPlaceError("locked");
  if (!existing && places.length >= STUDIO_WORLD_PLACE_LIMITS.places) throw new StudioWorldPlaceError("limit");
  if (bible.entries.some((entry) => entry.id === id && entry.kind !== "location")) throw new StudioWorldPlaceError("conflict");
  const metadata: StudioWorldPlaceMetadata = Object.freeze({
    aliases: checkedStrings(input.aliases, STUDIO_WORLD_PLACE_LIMITS.aliases, STUDIO_WORLD_PLACE_LIMITS.aliasCharacters)
      .filter((alias) => normalizedName(alias) !== normalizedName(name)),
    description: checkText(input.description, STUDIO_WORLD_PLACE_LIMITS.descriptionCharacters),
    contextRules: checkedStrings(input.contextRules, STUDIO_WORLD_PLACE_LIMITS.rules, STUDIO_WORLD_PLACE_LIMITS.ruleCharacters),
    active: existing?.active ?? true,
    locked: existing?.locked ?? false,
  });
  if (existing && existing.name === name && JSON.stringify({
    aliases: existing.aliases, description: existing.description, contextRules: existing.contextRules,
    active: existing.active, locked: existing.locked,
  }) === JSON.stringify(metadata)) return bible;
  const oldEntry = bible.entries.find((entry) => entry.id === id);
  const entry: StudioAiVisualBibleEntry = {
    id, kind: "location", name,
    version: `revision-${bible.revision + 1}`,
    referenceAssetIds: oldEntry?.referenceAssetIds ?? [],
    constraints: oldEntry?.constraints ?? [],
    // 새 항목은 사용자가 직접 작성한 설명이다. 기존 참조의 권한은 편집으로 승격하지 않는다.
    rightsStatus: oldEntry?.rightsStatus ?? "allowed",
    canSendToExternalProvider: oldEntry?.canSendToExternalProvider ?? true,
    place: metadata,
  };
  return reviseBible(bible, {
    entries: oldEntry ? bible.entries.map((item) => item.id === id ? entry : item) : [...bible.entries, entry],
  });
}

export function setStudioWorldPlaceState(
  bible: StudioAiVisualBibleDocument,
  id: string,
  patch: { readonly active?: boolean; readonly locked?: boolean },
): StudioAiVisualBibleDocument {
  const place = readStudioWorldPlaces(bible).find((item) => item.id === id);
  if (!place) throw new StudioWorldPlaceError("missing");
  const active = patch.active ?? place.active;
  const locked = patch.locked ?? place.locked;
  if (active === place.active && locked === place.locked) return bible;
  return reviseBible(bible, {
    entries: bible.entries.map((entry) => entry.id === id ? {
      ...entry,
      version: `revision-${bible.revision + 1}`,
      place: { aliases: place.aliases, description: place.description, contextRules: place.contextRules, active, locked },
    } : entry),
  });
}

export function setStudioWorldRules(bible: StudioAiVisualBibleDocument, rules: readonly string[]): StudioAiVisualBibleDocument {
  const next = checkedStrings(rules, STUDIO_WORLD_PLACE_LIMITS.rules, STUDIO_WORLD_PLACE_LIMITS.ruleCharacters);
  if (JSON.stringify(next) === JSON.stringify(bible.worldRules ?? [])) return bible;
  return reviseBible(bible, { worldRules: next });
}

function aliasMatchesText(value: string, alias: string): boolean {
  const escaped = normalizedName(alias).replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
  if (!escaped) return false;
  return new RegExp(`(?:^|[^\\p{L}\\p{N}])${escaped}(?=$|[^\\p{L}\\p{N}]|(?:에서|으로|에|로|의|은|는)(?:$|[^\\p{L}\\p{N}]))`, "u")
    .test(normalizedName(value));
}

export type StudioWorldPlaceMatch =
  | { readonly status: "matched"; readonly place: StudioWorldPlace }
  | { readonly status: "ambiguous"; readonly placeIds: readonly string[] }
  | { readonly status: "missing" | "inactive" };

export function matchStudioWorldPlace(
  bible: StudioAiVisualBibleDocument,
  locationText: string,
  selectedPlaceId?: string | null,
): StudioWorldPlaceMatch {
  const places = readStudioWorldPlaces(bible);
  if (selectedPlaceId) {
    const selected = places.find((place) => place.id === selectedPlaceId);
    return !selected ? { status: "missing" } : !selected.active ? { status: "inactive" } : { status: "matched", place: selected };
  }
  if (!locationText.trim()) return { status: "missing" };
  const matches = places.filter((place) => place.active && [place.name, ...place.aliases].some((alias) => aliasMatchesText(locationText, alias)));
  if (matches.length > 1) return { status: "ambiguous", placeIds: Object.freeze(matches.map((place) => place.id)) };
  const match = matches[0];
  return match ? { status: "matched", place: match } : { status: "missing" };
}

export function createStudioWorldPlaceSnapshot(
  bible: StudioAiVisualBibleDocument,
  input: { readonly selectedPlaceId?: string | null; readonly locationText?: string },
): StudioWorldPlaceSnapshot | null {
  const match = matchStudioWorldPlace(bible, input.locationText ?? "", input.selectedPlaceId);
  if (match.status !== "matched") return null;
  const place = match.place;
  if (place.rightsStatus !== "allowed" || !place.canSendToExternalProvider) return null;
  return Object.freeze({
    version: 1,
    placeId: place.id,
    placeVersion: place.version,
    bibleRevision: bible.revision,
    name: place.name,
    description: place.description,
    contextRules: Object.freeze([...place.contextRules]),
    worldRules: hydrateStudioWorldRules(bible.worldRules),
    referenceAssetIds: Object.freeze([...place.referenceAssetIds]),
    rightsStatus: "allowed",
    canSendToExternalProvider: true,
  });
}

/** 저장 후 권한이 바뀐 장소는 현재 바이블로 다시 확인한다. 휴식은 기존 컷의 사용 권한을 바꾸지 않는다. */
export function isStudioWorldPlaceSnapshotAllowed(snapshot: StudioWorldPlaceSnapshot, bible?: StudioAiVisualBibleDocument): boolean {
  if (snapshot.rightsStatus !== "allowed" || snapshot.canSendToExternalProvider !== true) return false;
  if (!bible) return true;
  const entry = bible.entries.find((item) => item.id === snapshot.placeId && item.kind === "location");
  return entry?.rightsStatus === "allowed" && entry.canSendToExternalProvider === true;
}
