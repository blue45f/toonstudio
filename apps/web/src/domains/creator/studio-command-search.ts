/**
 * Unified Command Search — one registry-backed index behind every Studio search surface.
 *
 * Results use the same command catalogue as menus and expose familiar-editor aliases,
 * but always describe the location that is actually visible in ToonStudio's composite menu.
 */

import { TerminologyIndex } from "@toonstudio/studio-command-registry";

import { STUDIO_COMMAND_CATALOG } from "./studio-command-catalog";
import { STUDIO_FEATURE_TUTORIALS } from "./workspace/feature-tutorials";
import { inspectorSectionLabel } from "./studio-inspector-density";
import { studioInspectorActions } from "./inspector/studio-inspector-actions";
import { STUDIO_SEARCH_CORPUS } from "./workspace/search-corpus";
import {
  STUDIO_SEARCH_INSPECTOR_NAMES_EN,
  STUDIO_SEARCH_TUTORIAL_NAMES_EN,
} from "./planning/studio-command-search-copy";
import { studioCommandPlace } from "./planning/studio-command-search-place";
import { STUDIO_SETTINGS_SECTIONS, studioSettingsSectionPlace } from "./planning/studio-settings-sections";
import {
  EXTRA_COMPETITOR_SEARCH_ENTRIES,
  mergeCompetitorAliases,
} from "./planning/studio-competitor-search-aliases";
import {
  normalizeStudioSearchText,
  tokenizeStudioSearchQuery,
} from "./workspace/search-text";

import type { StudioSelectionNeed } from "./planning/studio-settings-sections";
import type { StudioInspectorAction, StudioInspectorActionContext } from "./inspector/studio-inspector-actions";
import type {
  StudioSearchKind,
  StudioSearchTarget,
} from "./workspace/search-corpus";
import type { TerminologyAlias } from "@toonstudio/studio-command-registry";

export type { StudioSearchKind, StudioSearchTarget } from "./workspace/search-corpus";
export {
  normalizeStudioSearchText,
  studioSearchTextMatches,
  tokenizeStudioSearchQuery,
} from "./workspace/search-text";

/* ------------------------------------------------------------------ types */

export interface StudioSearchEntry {
  id: string;
  kind: StudioSearchKind;
  /** Canonical Korean name — the one name this thing is called everywhere. */
  label: string;
  labelEn?: string;
  description?: string;
  /** Korean breadcrumb telling the user where the thing actually lives. */
  location: string;
  shortcut?: string;
  aliases: readonly TerminologyAlias[];
  keywords: readonly string[];
  helpNodeId: string;
  target: StudioSearchTarget | { type: "command"; commandId: string };
  /** Selection-only rows remain discoverable while their action is unavailable. */
  requiresSelection: boolean;
  /** 정해진 종류의 요소를 골라야 나오는 설정이면, 그때 고를 것. */
  needs?: StudioSelectionNeed;
}

export interface StudioSearchResult {
  entry: StudioSearchEntry;
  score: number;
  /** Which field produced the strongest hit — drives the result subtitle. */
  matchedOn: "label" | "alias" | "keyword" | "description" | "shortcut" | "id";
  /** The vendor wording that matched, when it was an alias. */
  matchedAlias?: TerminologyAlias;
}

export interface StudioSearchSection {
  kind: StudioSearchKind;
  label: string;
  results: readonly StudioSearchResult[];
  /** Matches in this section before the cap was applied. */
  matched: number;
  truncated: boolean;
}

export interface StudioSearchOutcome {
  query: string;
  sections: readonly StudioSearchSection[];
  /** Rows actually returned across all sections. Never exceeds `totalLimit`. */
  totalShown: number;
  /** Rows that matched before capping. Shown as "외 N건" rather than rendered. */
  totalMatched: number;
  truncated: boolean;
}

export interface StudioSearchOptions {
  /** Max rows per section. Defaults to 5. */
  sectionLimit?: number;
  /** Max rows overall. Defaults to 12. */
  totalLimit?: number;
  /** Rows scoring below this are dropped as noise. Defaults to 15. */
  minScore?: number;
  /** Restrict to one section. */
  kind?: StudioSearchKind;
  /** Restrict to several sections — the unified dialog's scope chips. */
  kinds?: readonly StudioSearchKind[];
}

export interface StudioSearchIndex {
  entries: readonly StudioSearchEntry[];
  terminology: TerminologyIndex;
}

/* ------------------------------------------------------------- sectioning */

/**
 * Section order is also the tie-break order: something the user can do now beats
 * a settings destination, which beats a screen destination, which beats learning content.
 */
export const STUDIO_SEARCH_SECTION_ORDER: readonly StudioSearchKind[] =
  Object.freeze(["command", "property", "panel", "tutorial"]);

export const STUDIO_SEARCH_SECTION_LABELS: Readonly<
  Record<StudioSearchKind, string>
> = Object.freeze({
  command: "바로 할 수 있는 작업",
  property: "설정으로 이동",
  panel: "열 수 있는 화면",
  tutorial: "사용법",
});

const KIND_BONUS: Readonly<Record<StudioSearchKind, number>> = Object.freeze({
  command: 6,
  property: 4,
  panel: 3,
  tutorial: 0,
});

export const STUDIO_SEARCH_DEFAULT_SECTION_LIMIT = 5;
export const STUDIO_SEARCH_DEFAULT_TOTAL_LIMIT = 12;
export const STUDIO_SEARCH_DEFAULT_MIN_SCORE = 15;

/* ------------------------------------------------------------ index build */

/**
 * The navigator's vocabulary (`panel` | `property` | `tool`) mapped onto the
 * index's four user-facing result groups.
 */
const INSPECTOR_ACTION_KIND: Readonly<
  Record<NonNullable<StudioInspectorAction["kind"]>, StudioSearchKind>
> = Object.freeze({
  panel: "panel",
  property: "property",
  tool: "property",
});

const ALL_INSPECTOR_ROUTES: StudioInspectorActionContext = {
  hasSelection: true,
  selectedType: "image",
  drawing: true,
  imageToolsAvailable: true,
};

function koLabel(labels: readonly { locale: string; label: string }[]): string {
  return (
    labels.find((entry) => entry.locale === "ko")?.label ??
    labels[0]?.label ??
    ""
  );
}

function enLabel(
  labels: readonly { locale: string; label: string }[],
): string | undefined {
  return labels.find((entry) => entry.locale === "en")?.label;
}

function koDescription(
  labels: readonly { locale: string; description?: string }[],
): string | undefined {
  return (
    labels.find((entry) => entry.locale === "ko")?.description ??
    labels.find((entry) => entry.description !== undefined)?.description
  );
}

/** 경로에 남은 옛 탭 이름 «대상»을 화면의 «선택 항목»으로 바꾼다. */
function plainInspectorPath(path: string): string {
  return path.replace(/^대상 › /u, "선택 항목 › ");
}

/** 결과가 여는 구역의 화면 이름. 그 이름으로도 찾게 검색 낱말에 넣는다. */
function sectionNameWords(target: StudioSearchTarget): string[] {
  const name = target.type === "inspector" && target.focusTarget ? inspectorSectionLabel(target.focusTarget) : null;
  return name ? [name] : [];
}

export function buildStudioSearchIndex(
  inspectorContext: StudioInspectorActionContext = ALL_INSPECTOR_ROUTES,
): StudioSearchIndex {
  const entries: StudioSearchEntry[] = [];

  /* 1 — commands, straight from the command catalogue. */
  for (const command of STUDIO_COMMAND_CATALOG) {
    const entry: StudioSearchEntry = {
      id: command.id,
      kind: "command",
      label: koLabel(command.labels),
      location: studioCommandPlace(command),
      aliases: mergeCompetitorAliases(command.id, command.aliases),
      keywords: [command.id, command.category],
      helpNodeId: command.helpNodeId,
      target: { type: "command", commandId: command.id },
      requiresSelection: false,
    };
    const en = enLabel(command.labels);
    if (en !== undefined) entry.labelEn = en;
    const description = koDescription(command.labels);
    if (description !== undefined) entry.description = description;
    if (command.shortcut !== undefined) entry.shortcut = command.shortcut;
    entries.push(entry);
  }

  /* 2 — properties and panels that are not commands. */
  const superseded = new Set<string>();
  for (const item of STUDIO_SEARCH_CORPUS) {
    for (const id of item.supersedes ?? []) superseded.add(id);
    entries.push({
      id: item.id,
      kind: item.kind,
      label: item.label,
      labelEn: item.labelEn,
      description: item.description,
      location: item.location,
      aliases: mergeCompetitorAliases(item.id, item.aliases),
      keywords: [...(item.keywords ?? []), ...sectionNameWords(item.target)],
      helpNodeId: item.helpNodeId,
      target: item.target,
      requiresSelection: item.requiresSelection === true,
      ...(item.needs ? { needs: item.needs } : {}),
    });
  }
  for (const item of STUDIO_SETTINGS_SECTIONS) {
    entries.push({
      id: `section.${item.section}`,
      kind: "property",
      label: inspectorSectionLabel(item.section) ?? item.section,
      labelEn: item.labelEn,
      description: item.description,
      location: studioSettingsSectionPlace(item.section),
      aliases: item.aliases ?? [],
      keywords: item.words,
      helpNodeId: `help/section/${item.section}`,
      target: { type: "inspector", primary: "properties", focusTarget: item.section },
      requiresSelection: false,
      ...(item.needs ? { needs: item.needs } : {}),
    });
  }

  const existingIds = new Set(entries.map((entry) => entry.id));
  for (const extra of EXTRA_COMPETITOR_SEARCH_ENTRIES) {
    if (!existingIds.has(extra.id)) entries.push(extra);
  }

  /* 3 — inspector routes (the navigator's own corpus), minus absorbed rows. */
  for (const action of studioInspectorActions(inspectorContext)) {
    if (superseded.has(action.id)) continue;
    const target: StudioSearchTarget = {
      type: "inspector",
      primary: action.route.primary,
      ...(action.route.image ? { image: action.route.image } : {}),
      ...(action.route.document ? { document: action.route.document } : {}),
      ...(action.focusTarget ? { focusTarget: action.focusTarget } : {}),
    };
    entries.push({
      id: `inspector.${action.id}`,
      kind: INSPECTOR_ACTION_KIND[action.kind ?? "panel"],
      label: action.label,
      labelEn: STUDIO_SEARCH_INSPECTOR_NAMES_EN[action.id],
      description: action.description,
      aliases: mergeCompetitorAliases(`inspector.${action.id}`, []),
      keywords: [...action.keywords, ...sectionNameWords(target)],
      helpNodeId: `help/inspector/${action.id}`,
      requiresSelection: false,
      location: action.path ? `설정 › ${plainInspectorPath(action.path)}` : "설정",
      target,
    });
  }

  /* 4 — tutorials. */
  for (const tutorial of STUDIO_FEATURE_TUTORIALS) {
    entries.push({
      id: `tutorial.${tutorial.id}`,
      kind: "tutorial",
      label: tutorial.title,
      labelEn: STUDIO_SEARCH_TUTORIAL_NAMES_EN[tutorial.id],
      description: tutorial.summary,
      location: "도움말 › 배우기",
      aliases: [],
      keywords: [tutorial.category, tutorial.tryAction ?? ""].filter(
        (value) => value.length > 0,
      ),
      helpNodeId: `help/tutorial/${tutorial.id}`,
      target: { type: "tutorial", tutorialId: tutorial.id },
      requiresSelection: false,
    });
  }

  const terminology = new TerminologyIndex();
  for (const entry of entries) {
    if (entry.aliases.length > 0) terminology.add(entry.id, entry.aliases);
  }

  return { entries, terminology };
}

/** Built once — the corpora are frozen declaration data. */
let sharedIndex: StudioSearchIndex | null = null;

export function studioSearchIndex(): StudioSearchIndex {
  sharedIndex ??= buildStudioSearchIndex();
  return sharedIndex;
}

/* ---------------------------------------------------------------- scoring */

type FieldKind = StudioSearchResult["matchedOn"];

interface ScoredField {
  text: string;
  weight: number;
  kind: FieldKind;
  alias?: TerminologyAlias;
}

/** 1.0 exact · 0.7 prefix · 0.45 substring · 0 miss. */
function tokenMatchStrength(field: string, token: string): number {
  if (field === token) return 1;
  if (field.startsWith(token)) return 0.7;
  if (field.includes(token)) return 0.45;
  return 0;
}

function scoredFields(entry: StudioSearchEntry): ScoredField[] {
  const fields: ScoredField[] = [
    { text: normalizeStudioSearchText(entry.label), weight: 1, kind: "label" },
  ];
  if (entry.labelEn) {
    fields.push({
      text: normalizeStudioSearchText(entry.labelEn),
      weight: 0.95,
      kind: "label",
    });
  }
  for (const alias of entry.aliases) {
    fields.push({
      text: normalizeStudioSearchText(alias.term),
      weight: 0.85,
      kind: "alias",
      alias,
    });
  }
  for (const keyword of entry.keywords) {
    fields.push({
      text: normalizeStudioSearchText(keyword),
      weight: 0.6,
      kind: "keyword",
    });
  }
  if (entry.description) {
    fields.push({
      text: normalizeStudioSearchText(entry.description),
      weight: 0.45,
      kind: "description",
    });
  }
  if (entry.shortcut) {
    fields.push({
      text: normalizeStudioSearchText(entry.shortcut),
      weight: 0.5,
      kind: "shortcut",
    });
  }
  fields.push({
    text: normalizeStudioSearchText(entry.id),
    weight: 0.4,
    kind: "id",
  });
  return fields;
}

interface EntryScore {
  score: number;
  matchedOn: FieldKind;
  matchedAlias?: TerminologyAlias;
}

function scoreEntry(
  entry: StudioSearchEntry,
  tokens: readonly string[],
  wholeQuery: string,
): EntryScore | null {
  const fields = scoredFields(entry);
  let total = 0;
  let bestFieldScore = 0;
  let matchedOn: FieldKind = "label";
  let matchedAlias: TerminologyAlias | undefined;

  for (const token of tokens) {
    let best = 0;
    let bestField: ScoredField | null = null;
    for (const field of fields) {
      if (field.text.length === 0) continue;
      const strength = tokenMatchStrength(field.text, token) * field.weight;
      if (strength > best) {
        best = strength;
        bestField = field;
      }
    }
    // AND semantics: one unmatched token disqualifies the row.
    if (best === 0 || !bestField) return null;
    total += best;
    if (best > bestFieldScore) {
      bestFieldScore = best;
      matchedOn = bestField.kind;
      matchedAlias = bestField.alias;
    }
  }

  let score = (total / tokens.length) * 100;

  const labelKey = normalizeStudioSearchText(entry.label);
  const exactAlias = entry.aliases.find(
    (alias) => normalizeStudioSearchText(alias.term) === wholeQuery,
  );
  if (labelKey === wholeQuery || (entry.labelEn && normalizeStudioSearchText(entry.labelEn) === wholeQuery)) score += 40;
  else if (exactAlias) {
    score += 25;
  }
  if (!matchedAlias && exactAlias) {
    matchedAlias = exactAlias;
  }

  score += KIND_BONUS[entry.kind];
  score -= Math.min(labelKey.length, 30) * 0.1;

  const result: EntryScore = { score, matchedOn };
  if (matchedAlias !== undefined) result.matchedAlias = matchedAlias;
  return result;
}

/* ----------------------------------------------------------------- search */

export function searchStudio(
  query: string,
  options: StudioSearchOptions = {},
  index: StudioSearchIndex = studioSearchIndex(),
): StudioSearchOutcome {
  const sectionLimit =
    options.sectionLimit ?? STUDIO_SEARCH_DEFAULT_SECTION_LIMIT;
  const totalLimit = options.totalLimit ?? STUDIO_SEARCH_DEFAULT_TOTAL_LIMIT;
  const minScore = options.minScore ?? STUDIO_SEARCH_DEFAULT_MIN_SCORE;

  const tokens = tokenizeStudioSearchQuery(query);
  if (tokens.length === 0) {
    return {
      query,
      sections: [],
      totalShown: 0,
      totalMatched: 0,
      truncated: false,
    };
  }

  const wholeQuery = normalizeStudioSearchText(query);
  const byKind = new Map<StudioSearchKind, StudioSearchResult[]>();

  for (const entry of index.entries) {
    if (options.kind && entry.kind !== options.kind) continue;
    if (options.kinds && !options.kinds.includes(entry.kind)) continue;
    const scored = scoreEntry(entry, tokens, wholeQuery);
    if (!scored || scored.score < minScore) continue;
    const row: StudioSearchResult = {
      entry,
      score: scored.score,
      matchedOn: scored.matchedOn,
    };
    if (scored.matchedAlias !== undefined) row.matchedAlias = scored.matchedAlias;
    const bucket = byKind.get(entry.kind);
    if (bucket) bucket.push(row);
    else byKind.set(entry.kind, [row]);
  }

  const sections: StudioSearchSection[] = [];
  let totalShown = 0;
  let totalMatched = 0;

  for (const kind of STUDIO_SEARCH_SECTION_ORDER) {
    const bucket = byKind.get(kind);
    if (!bucket || bucket.length === 0) continue;
    bucket.sort(
      (a, b) => b.score - a.score || a.entry.label.localeCompare(b.entry.label),
    );
    totalMatched += bucket.length;

    const room = Math.max(0, Math.min(sectionLimit, totalLimit - totalShown));
    const results = bucket.slice(0, room);
    totalShown += results.length;
    sections.push({
      kind,
      label: STUDIO_SEARCH_SECTION_LABELS[kind],
      results,
      matched: bucket.length,
      truncated: results.length < bucket.length,
    });
  }

  return {
    query,
    sections,
    totalShown,
    totalMatched,
    truncated: totalShown < totalMatched,
  };
}

/**
 * Vendor-wording lookup on its own — "이 이름으로 부르던 기능이 우리 쪽에서는
 * 무엇인가". Backs the familiar-editor terminology affordance in search.
 */
export function resolveStudioTerminology(
  term: string,
  index: StudioSearchIndex = studioSearchIndex(),
): readonly StudioSearchEntry[] {
  const byId = new Map(index.entries.map((entry) => [entry.id, entry]));
  const matches = index.terminology.resolve(term, { fuzzy: true });
  const seen = new Set<string>();
  const resolved: StudioSearchEntry[] = [];
  for (const match of matches) {
    if (seen.has(match.commandId)) continue;
    seen.add(match.commandId);
    const entry = byId.get(match.commandId);
    if (entry) resolved.push(entry);
  }
  return resolved;
}
