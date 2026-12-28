import type {
  StudioTemplateDefinition,
  StudioTemplateValue,
} from "./template-system";
import { STUDIO_TEMPLATE_CATALOG } from "./template-catalog-entries";

export { STUDIO_TEMPLATE_CATALOG } from "./template-catalog-entries";

export const STUDIO_TEMPLATE_CATEGORIES = [
  "all",
  "webtoon",
  "illustration",
  "promotion",
  "presentation",
  "storyboard",
] as const;

export type StudioTemplateCategory =
  (typeof STUDIO_TEMPLATE_CATEGORIES)[number];
export type StudioTemplateDifficulty = "easy" | "professional";
export type StudioTemplateWorkspace =
  | "comic"
  | "design"
  | "draw"
  | "slides"
  | "storyboard";

export interface StudioTemplateCatalogItem {
  readonly id: string;
  readonly category: Exclude<StudioTemplateCategory, "all">;
  readonly titleKo: string;
  readonly titleEn: string;
  readonly descriptionKo: string;
  readonly descriptionEn: string;
  readonly tags: readonly string[];
  readonly difficulty: StudioTemplateDifficulty;
  readonly recommendedWorkspace: StudioTemplateWorkspace;
  readonly definition: StudioTemplateDefinition;
}

export interface StudioTemplateCatalogQuery {
  readonly text?: string;
  readonly category?: StudioTemplateCategory;
  readonly favoriteIds?: readonly string[];
  readonly favoritesOnly?: boolean;
}

export interface StudioTemplateHandoff {
  readonly schemaVersion: 1;
  readonly templateId: string;
  readonly workspace: StudioTemplateWorkspace;
  readonly createdAt: string;
  readonly expiresAt: string;
}

export interface StudioTemplateStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

export const STUDIO_TEMPLATE_FAVORITES_KEY =
  "toonspectrum:studio-template-favorites:v1";
export const STUDIO_TEMPLATE_HANDOFF_KEY =
  "toonspectrum:studio-template-handoff:v1";

const TEMPLATE_BY_ID: ReadonlyMap<string, StudioTemplateCatalogItem> = new Map(
  STUDIO_TEMPLATE_CATALOG.map((template) => [template.id, template]),
);

function normalizedText(value: string): string {
  return value.trim().toLocaleLowerCase();
}

export function studioTemplateById(
  templateId: string | null | undefined,
): StudioTemplateCatalogItem | null {
  if (!templateId) return null;
  return TEMPLATE_BY_ID.get(templateId.trim()) ?? null;
}

export function searchStudioTemplates(
  query: StudioTemplateCatalogQuery = {},
): readonly StudioTemplateCatalogItem[] {
  const text = normalizedText(query.text ?? "");
  const category = query.category ?? "all";
  const favorites = new Set(query.favoriteIds ?? []);
  return Object.freeze(STUDIO_TEMPLATE_CATALOG.filter((template) => {
    if (category !== "all" && template.category !== category) return false;
    if (query.favoritesOnly && !favorites.has(template.id)) return false;
    if (!text) return true;
    const searchable = normalizedText([
      template.titleKo,
      template.titleEn,
      template.descriptionKo,
      template.descriptionEn,
      ...template.tags,
    ].join(" "));
    return searchable.includes(text);
  }));
}

export function defaultStudioTemplateValues(
  template: StudioTemplateCatalogItem,
): Readonly<Record<string, StudioTemplateValue>> {
  return Object.freeze(Object.fromEntries(
    template.definition.slots.flatMap((slot) => slot.defaultValue
      ? [[slot.id, slot.defaultValue] as const]
      : []),
  ));
}

export function readStudioTemplateFavorites(
  storage: StudioTemplateStorage,
): readonly string[] {
  const raw = storage.getItem(STUDIO_TEMPLATE_FAVORITES_KEY);
  if (!raw) return Object.freeze([]);
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return Object.freeze([]);
    return Object.freeze([...new Set(parsed.filter((value): value is string => (
      typeof value === "string" && TEMPLATE_BY_ID.has(value)
    )))].sort());
  } catch {
    return Object.freeze([]);
  }
}

export function writeStudioTemplateFavorites(
  storage: StudioTemplateStorage,
  favoriteIds: readonly string[],
): readonly string[] {
  const next = Object.freeze([...new Set(favoriteIds.filter((id) => TEMPLATE_BY_ID.has(id)))].sort());
  storage.setItem(STUDIO_TEMPLATE_FAVORITES_KEY, JSON.stringify(next));
  return next;
}

export function studioTemplateStartHref(templateId: string): string {
  const template = studioTemplateById(templateId);
  if (!template) throw new Error("A known Studio template is required.");
  const params = new URLSearchParams({
    template: template.id,
    workspace: template.recommendedWorkspace,
  });
  params.sort();
  return `/studio/new?${params.toString()}`;
}

export function createStudioTemplateHandoff(
  templateId: string,
  createdAt = new Date().toISOString(),
  ttlMs = 15 * 60 * 1000,
): StudioTemplateHandoff {
  const template = studioTemplateById(templateId);
  const createdAtMs = Date.parse(createdAt);
  if (!template || !Number.isFinite(createdAtMs) || !Number.isSafeInteger(ttlMs) || ttlMs <= 0) {
    throw new Error("A known template, valid time and positive TTL are required.");
  }
  return Object.freeze({
    schemaVersion: 1,
    templateId: template.id,
    workspace: template.recommendedWorkspace,
    createdAt,
    expiresAt: new Date(createdAtMs + ttlMs).toISOString(),
  });
}

export function writeStudioTemplateHandoff(
  storage: StudioTemplateStorage,
  handoff: StudioTemplateHandoff,
): StudioTemplateHandoff {
  if (!studioTemplateById(handoff.templateId)
    || handoff.schemaVersion !== 1
    || !Number.isFinite(Date.parse(handoff.createdAt))
    || !Number.isFinite(Date.parse(handoff.expiresAt))) {
    throw new Error("A valid Studio template handoff is required.");
  }
  storage.setItem(STUDIO_TEMPLATE_HANDOFF_KEY, JSON.stringify(handoff));
  return handoff;
}

export function readStudioTemplateHandoff(
  storage: StudioTemplateStorage,
  now = new Date().toISOString(),
): StudioTemplateHandoff | null {
  const raw = storage.getItem(STUDIO_TEMPLATE_HANDOFF_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<StudioTemplateHandoff> | null;
    const template = studioTemplateById(parsed?.templateId);
    const nowMs = Date.parse(now);
    const expiresAtMs = Date.parse(parsed?.expiresAt ?? "");
    if (!parsed
      || parsed.schemaVersion !== 1
      || !template
      || parsed.workspace !== template.recommendedWorkspace
      || !Number.isFinite(nowMs)
      || !Number.isFinite(expiresAtMs)
      || expiresAtMs <= nowMs) {
      storage.removeItem?.(STUDIO_TEMPLATE_HANDOFF_KEY);
      return null;
    }
    return Object.freeze({
      schemaVersion: 1,
      templateId: template.id,
      workspace: template.recommendedWorkspace,
      createdAt: String(parsed.createdAt),
      expiresAt: String(parsed.expiresAt),
    });
  } catch {
    storage.removeItem?.(STUDIO_TEMPLATE_HANDOFF_KEY);
    return null;
  }
}
