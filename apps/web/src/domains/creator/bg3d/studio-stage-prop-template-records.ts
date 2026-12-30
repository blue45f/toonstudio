/** 장면 전체 템플릿과 구분한다. 소품의 장면 정본과 원본 출처 제한만 보관한다. */
import {
  BG3D_TEMPLATE_LIBRARY_MAX_ENTRIES, BG3D_TEMPLATE_LIBRARY_MAX_NAME_LENGTH, UTF8_ENCODER,
  entryFromStoredRecord, type Bg3dTemplateLibraryEntry, type StoredBg3dTemplateRecord,
} from "./bg3d-template-library-records";
import { parseStudioBg3dModelSourceRestriction, type StudioBg3dModelSourceRestrictionV1 } from "./studio-bg3d-model-source-restriction";
import type { StudioBg3dSceneDocument } from "./studio-bg3d-scene-document";
import type { StudioOpfsContentHash } from "../storage/opfs-asset-store";

const MAX_BYTES = 48 * 1024 * 1024;
export type StudioStagePropTemplateErrorCode = "name" | "duplicate" | "missing" | "source" | "full" | "corrupt" | "changed" | "selection";
export class StudioStagePropTemplateError extends Error {
  constructor(readonly code: StudioStagePropTemplateErrorCode) { super(code); }
}
export interface StoredStagePropTemplate {
  readonly owner: string;
  readonly template: StoredBg3dTemplateRecord;
  readonly restrictions: readonly StudioBg3dModelSourceRestrictionV1[];
}
export interface StagePropTemplate extends Bg3dTemplateLibraryEntry {
  readonly owner: string;
  readonly restrictions: StoredStagePropTemplate["restrictions"];
}
export function stagePropTemplateName(name: string) {
  const normalized = name.normalize("NFKC").trim().replace(/\s+/gu, " ");
  if (!normalized || normalized.length > BG3D_TEMPLATE_LIBRARY_MAX_NAME_LENGTH || /[\p{Cc}]/u.test(normalized)) {
    throw new StudioStagePropTemplateError("name");
  }
  return normalized;
}
export function checkStagePropTemplateOwner(owner: unknown): asserts owner is string {
  if (typeof owner !== "string" || !owner || owner.length > 1024 || owner.trim() !== owner || /[\p{Cc}]/u.test(owner)) {
    throw new StudioStagePropTemplateError("corrupt");
  }
}
export function isStagePropTemplateDocument(document: StudioBg3dSceneDocument) {
  return document.nodes.length > 0 && !document.shots && !document.activeShotId && !document.measurements
    && !document.pinnedVersionedCut && !document.sceneRecipe && !document.meta
    && !document.nodes.some(node => !node.visible || node.locked || (node.kind === "model"
      && (node.stagePlacement || node.handGrip || node.bodyProportions || node.pose)))
    && document.attachments.every(attachment => !attachment.generic3dWorkflow?.classification
      || attachment.generic3dWorkflow.classification === "prop");
}
function invalid(): never { throw new StudioStagePropTemplateError("corrupt"); }
function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function hash(value: string): StudioOpfsContentHash {
  if (!/^sha256:[0-9a-f]{64}$/u.test(value)) return invalid();
  return value as StudioOpfsContentHash;
}

export function readStagePropTemplates(raw: string | null) {
  const entries: StagePropTemplate[] = [], rows: StoredStagePropTemplate[] = [];
  const ids = new Set<string>(), names = new Set<string>(), refs = new Set<StudioOpfsContentHash>();
  if (raw !== null) {
    if (raw.length > MAX_BYTES || UTF8_ENCODER.encode(raw).length > MAX_BYTES) return invalid();
    let manifest: unknown;
    try { manifest = JSON.parse(raw); } catch { return invalid(); }
    if (!record(manifest) || manifest.version !== 1 || !Array.isArray(manifest.entries)
      || manifest.entries.length > BG3D_TEMPLATE_LIBRARY_MAX_ENTRIES) return invalid();
    for (const item of manifest.entries as unknown[]) {
      if (!record(item) || !Array.isArray(item.restrictions)) return invalid();
      const owner = item.owner;
      checkStagePropTemplateOwner(owner);
      const entry = entryFromStoredRecord(item.template);
      if (!entry || !entry.id.startsWith("props-") || ids.has(entry.id) || stagePropTemplateName(entry.name) !== entry.name
        || !isStagePropTemplateDocument(entry.document) || item.restrictions.length !== entry.document.attachments.length) return invalid();
      const name = JSON.stringify([owner, entry.name.toLowerCase()]);
      if (names.has(name)) return invalid();
      ids.add(entry.id);
      names.add(name);
      const restrictions = (item.restrictions as unknown[]).map(value => parseStudioBg3dModelSourceRestriction(value) ?? invalid());
      for (const attachment of entry.document.attachments) {
        const contentHash = hash(attachment.hash);
        if (attachment.source !== "bundled") refs.add(contentHash);
      }
      entries.push({ ...entry, owner, restrictions });
      // entryFromStoredRecord가 모든 필드와 sceneJson의 정본 왕복을 확인했다.
      rows.push({ owner, template: item.template as StoredBg3dTemplateRecord, restrictions });
    }
    if (JSON.stringify({ version: 1, entries: rows }) !== raw) return invalid();
  }
  return { entries, rows, refs: [...refs].sort() };
}

export function writeStagePropTemplates(rows: readonly StoredStagePropTemplate[]) {
  const nextRaw = JSON.stringify({ version: 1, entries: rows });
  if (rows.length > BG3D_TEMPLATE_LIBRARY_MAX_ENTRIES || UTF8_ENCODER.encode(nextRaw).length > MAX_BYTES) {
    throw new StudioStagePropTemplateError("full");
  }
  const { entries, refs } = readStagePropTemplates(nextRaw);
  return { nextRaw, nextRefs: refs, entries };
}
