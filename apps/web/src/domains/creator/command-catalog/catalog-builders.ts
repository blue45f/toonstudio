/**
 * Types and declaration-only helper builders for the Studio command catalog.
 */

import {
  STUDIO_FILTER_ALL_LABELS,
  type StudioFilterCoreKindName,
  type StudioFilterPackKind,
} from "../filter/studio-filter-pack-registry";

import type {
  CommandId,
  LocaleTag,
  LocalizedLabel,
  TerminologyAlias,
  TerminologyVendor,
} from "@toonstudio/studio-command-registry";

/* ------------------------------------------------------------------ types */

export type StudioCommandSource =
  | "menu"
  | "edit-menu"
  | "quick-access"
  | "radial"
  | "keymap"
  | "help"
  | "drawing-options";

/**
 * `wired` — a reachable execution path exists.
 * `dead` — the entry exists in its list but nothing routes to it.
 * `advertised-only` — a chord is displayed but no handler claims it.
 * `documented-only` — a help row that describes host behaviour, not a command.
 */
export type StudioCommandOriginStatus =
  | "wired"
  | "dead"
  | "advertised-only"
  | "documented-only"
  | "legacy";

export interface StudioCommandOrigin {
  source: StudioCommandSource;
  /**
   * The id exactly as the source list spells it. Menu items stay qualified
   * `<group>/<item>` — bare ids became globally unique in Wave C (conflict
   * `menu-item-id-collision`, resolved), but the group is the useful half of the
   * provenance. Help rows use their `labelKey` suffix.
   */
  nativeId: string;
  /** Chord as that list advertises it — display text, not a parsed chord. */
  shortcut?: string;
  status?: StudioCommandOriginStatus;
  note?: string;
}

export interface StudioCommandCatalogEntry {
  id: CommandId;
  /** Namespace segment of `id`. §15.3 menu group where one exists. */
  category: string;
  labels: readonly LocalizedLabel[];
  aliases: readonly TerminologyAlias[];
  /** Chord this command should own after consolidation. */
  shortcut?: string;
  helpNodeId: string;
  origins: readonly StudioCommandOrigin[];
  note?: string;
}

export type StudioCommandConflictKind =
  /** One chord claimed by two different commands. */
  | "shortcut-collision"
  /** One command documented with different chords across lists. */
  | "shortcut-divergence"
  /** One command called by different ids across lists. */
  | "id-divergence"
  /** Same name or chord, different observable result. */
  | "behavior-divergence"
  /** A chord is displayed but nothing binds it. */
  | "unbound-shortcut"
  /** The entry exists but is unreachable. */
  | "dead-entry"
  /** One source row stands in for more than one command. */
  | "row-covers-multiple-commands";

export interface StudioCommandConflict {
  id: string;
  kind: StudioCommandConflictKind;
  /** Chord involved, when the conflict is about a chord. */
  key?: string;
  commandIds: readonly CommandId[];
  detail: string;
  /** file:line evidence, measured — not inferred. */
  evidence: readonly string[];
  /** Intended resolution; the absorbing wave is expected to implement it. */
  resolution: string;
}

export interface StudioCommandSourceInfo {
  label: string;
  file: string;
  /**
   * Further files the drift guard must read alongside `file`. The menu source
   * became several modules when the catalogue was regrouped to §15.3; the guard
   * scans the union so nothing hides in a sibling module.
   */
  extraFiles?: readonly string[];
  declarationRef: string;
  /** Entry count measured 2026-08-08. Drift guards assert against this. */
  measuredCount: number;
}

/* ---------------------------------------------------------------- helpers */

export const ko = (label: string, description?: string): LocalizedLabel =>
  description === undefined ? { locale: "ko", label } : { locale: "ko", label, description };

export const en = (label: string, description?: string): LocalizedLabel =>
  description === undefined ? { locale: "en", label } : { locale: "en", label, description };

/**
 * Korean label of a Filter-menu row, read from the filter-pack registry — the same string the
 * menu row, the dialog gallery and the inspector chips show. #771 (c9ef0ff7) renamed twelve
 * filters in the registry (JPEG 아티팩트 감소 → JPEG 압축 깨짐 제거, 볼류메트릭 광선 → 빛줄기, …) and a
 * hand-written copy here kept the old names, so command search named a filter differently from
 * the row it opens. The registry is import-free data, so the catalog stays declaration-only.
 */
export const filterLabel = (kind: StudioFilterCoreKindName | StudioFilterPackKind): LocalizedLabel =>
  ko(STUDIO_FILTER_ALL_LABELS[kind]);

export const vendorAlias =
  (vendor: TerminologyVendor, locale: LocaleTag) =>
  (term: string, note?: string): TerminologyAlias =>
    note === undefined ? { vendor, term, locale } : { vendor, term, locale, note };

/** CLIP STUDIO PAINT (Korean UI). */
export const csp = vendorAlias("csp", "ko");
/** CLIP STUDIO PAINT (English UI). */
export const cspEn = vendorAlias("csp", "en");
export const ps = vendorAlias("photoshop", "en");
/** Photoshop as Korean users actually say it, which is not always the ko UI string. */
export const psKo = vendorAlias("photoshop", "ko");
export const krita = vendorAlias("krita", "en");
export const procreate = vendorAlias("procreate", "en");
/** Our own legacy wording, kept searchable so renames do not orphan habits. */
export const ours = vendorAlias("toonstudio", "ko");

const helpNode = (id: CommandId): string => `help/${id.replace(/\./gu, "/")}`;

interface CommandSpec {
  id: CommandId;
  labels: readonly LocalizedLabel[];
  aliases?: readonly TerminologyAlias[];
  shortcut?: string;
  helpNodeId?: string;
  origins: readonly StudioCommandOrigin[];
  note?: string;
}

export function defineCommand(spec: CommandSpec): StudioCommandCatalogEntry {
  return {
    id: spec.id,
    category: spec.id.split(".")[0] ?? "",
    labels: spec.labels,
    aliases: spec.aliases ?? [],
    ...(spec.shortcut === undefined ? {} : { shortcut: spec.shortcut }),
    helpNodeId: spec.helpNodeId ?? helpNode(spec.id),
    origins: spec.origins,
    ...(spec.note === undefined ? {} : { note: spec.note }),
  };
}

type OriginExtra = Omit<StudioCommandOrigin, "source" | "nativeId">;
const origin = (source: StudioCommandSource) => (nativeId: string, extra: OriginExtra = {}): StudioCommandOrigin => ({ source, nativeId, ...extra });
export const menu = origin("menu");
export const editMenu = origin("edit-menu");
export const quickAccess = origin("quick-access");
export const radial = origin("radial");
export const keymap = origin("keymap");
export const help = origin("help");
/** 그리기 옵션 줄(행2) 토글. 간단히에서는 `옵션 · N개 켜짐` 팝오버로 옮기므로 검색에서도 닿아야 한다. */
export const drawingOption = origin("drawing-options");

export function selectMenuTool(
  id: string, label: string, labelEn: string, aliases: readonly TerminologyAlias[] = [], note?: string,
): StudioCommandCatalogEntry {
  return defineCommand({
    id: `tool.${id}`, labels: [ko(label), en(labelEn)], aliases, origins: [menu(`select/${id}`)], note,
  });
}
