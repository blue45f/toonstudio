/** 개인 재질은 원본 모델 manifest와 CAS를 참조한다. 프로젝트의 편집 ID는 다른 프로젝트에 그대로 적용하지 않는다. */
import { normalizeStudioBg3dMaterialEditing, type StudioBg3dMaterialDefinition } from "../contracts/studio-bg3d-material-editing";
import { jsonStructuresEqual } from "../contracts/studio-bg3d-scene-document-primitives";
import { normalizeStudioBg3dGlbAttachment } from "./studio-bg3d-scene-document";
import { isSafeStudioBg3dModelSourceRestrictionRecordId, parseStudioBg3dModelSourceRestriction, type StudioBg3dModelSourceRestrictionV1 } from "./studio-bg3d-model-source-restriction";
import type { StudioBg3dModelAttachment } from "./studio-bg3d-scene-document-types";
import type { StudioOpfsContentHash } from "../storage/opfs-asset-store";

export const STUDIO_BG3D_MATERIAL_LIBRARY_MAX_ENTRIES = 128;
export const STUDIO_BG3D_MATERIAL_LIBRARY_MAX_BYTES = 8 * 1024 * 1024;
export interface StudioBg3dPersonalMaterial {
  readonly id: string; readonly owner: string; readonly name: string;
  readonly createdAt: number; readonly updatedAt: number;
  readonly source: { readonly modelId: string; readonly attachment: StudioBg3dModelAttachment; readonly restriction: StudioBg3dModelSourceRestrictionV1 };
  readonly definition: StudioBg3dMaterialDefinition;
}
export interface StudioBg3dMaterialLibraryManifest {
  readonly version: 1; readonly revision: number; readonly entries: readonly StudioBg3dPersonalMaterial[];
}
function invalid(): never { throw new TypeError("개인 재질 보관함의 형식·원본 연결·저장 한도를 확인하지 못했어요. 기존 자료는 유지했어요."); }
function record(value: unknown): value is Record<string, unknown> { return value !== null && typeof value === "object" && !Array.isArray(value); }
function exact(value: Record<string, unknown>, keys: readonly string[]): void {
  if (Object.keys(value).length !== keys.length || keys.some(key => !Object.hasOwn(value, key))) invalid();
}
function timestamp(value: unknown): value is number { return typeof value === "number" && Number.isSafeInteger(value) && value >= 0; }
export function isStudioBg3dMaterialLibraryHash(value: unknown): value is StudioOpfsContentHash {
  return typeof value === "string" && /^sha256:[a-f0-9]{64}$/u.test(value);
}
export function checkedStudioBg3dMaterialLibraryOwner(value: unknown): string {
  if (typeof value !== "string" || !value || value.length > 192 || value.trim() !== value || [...value].some(c => c.charCodeAt(0) < 32)) invalid();
  return value;
}
export function checkedStudioBg3dMaterialLibraryName(value: unknown): string {
  if (typeof value !== "string" || !value || value.length > 80 || value.trim() !== value || [...value].some(c => c.charCodeAt(0) < 32)) invalid();
  return value;
}
export function readStudioBg3dPersonalMaterial(value: unknown): StudioBg3dPersonalMaterial {
  if (!record(value)) return invalid();
  exact(value, ["id", "owner", "name", "createdAt", "updatedAt", "source", "definition"]);
  if (typeof value.id !== "string" || !/^material-[a-z0-9-]{1,80}$/u.test(value.id) || !timestamp(value.createdAt)
    || !timestamp(value.updatedAt) || value.updatedAt < value.createdAt || !record(value.source)) return invalid();
  exact(value.source, ["modelId", "attachment", "restriction"]);
  const attachment = normalizeStudioBg3dGlbAttachment(value.source.attachment), restriction = parseStudioBg3dModelSourceRestriction(value.source.restriction);
  if (!isSafeStudioBg3dModelSourceRestrictionRecordId(value.source.modelId) || !attachment || !restriction
    || !isStudioBg3dMaterialLibraryHash(attachment.hash) || !jsonStructuresEqual(value.source.attachment, attachment)) return invalid();
  const editing = normalizeStudioBg3dMaterialEditing({ version: 1, definitions: [value.definition] }, [], [attachment]);
  const definition = editing?.definitions[0];
  if (!definition || definition.source.attachmentHash !== attachment.hash || !jsonStructuresEqual(value.definition, definition)) return invalid();
  return { id: value.id, owner: checkedStudioBg3dMaterialLibraryOwner(value.owner), name: checkedStudioBg3dMaterialLibraryName(value.name),
    createdAt: value.createdAt, updatedAt: value.updatedAt, source: { modelId: value.source.modelId, attachment, restriction }, definition };
}
export function parseStudioBg3dMaterialLibraryManifest(raw: string | null): StudioBg3dMaterialLibraryManifest {
  if (raw === null) return { version: 1, revision: 0, entries: [] };
  if (raw.length > STUDIO_BG3D_MATERIAL_LIBRARY_MAX_BYTES || new TextEncoder().encode(raw).length > STUDIO_BG3D_MATERIAL_LIBRARY_MAX_BYTES) return invalid();
  let value: unknown;
  try { value = JSON.parse(raw); } catch { return invalid(); }
  if (!record(value)) return invalid();
  exact(value, ["version", "revision", "entries"]);
  if (value.version !== 1 || !timestamp(value.revision) || !Array.isArray(value.entries) || value.entries.length > STUDIO_BG3D_MATERIAL_LIBRARY_MAX_ENTRIES) return invalid();
  const entries = value.entries.map(readStudioBg3dPersonalMaterial);
  if (new Set(entries.map(entry => entry.id)).size !== entries.length) return invalid();
  const result: StudioBg3dMaterialLibraryManifest = { version: 1, revision: value.revision, entries };
  if (JSON.stringify(result) !== raw) return invalid();
  return result;
}
export function serializeStudioBg3dMaterialLibraryManifest(value: StudioBg3dMaterialLibraryManifest): string {
  const raw = JSON.stringify(value); parseStudioBg3dMaterialLibraryManifest(raw); return raw;
}
export function studioBg3dMaterialLibraryRefs(raw: string | null): readonly StudioOpfsContentHash[] {
  return [...new Set(parseStudioBg3dMaterialLibraryManifest(raw).entries.map(entry => {
    const hash = entry.source.attachment.hash; if (!isStudioBg3dMaterialLibraryHash(hash)) return invalid(); return hash;
  }))].sort();
}
