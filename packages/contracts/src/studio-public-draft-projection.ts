/** Public source visibility for the exact saved raster revision, separate from private authoring. */
import { isStudioElementClipped, studioClipTree, type StudioClipNode } from "./studio-clip-run";
import { isStudioCompositePath } from "./studio-composite-folder";
import { hasStudioPublicDraftProjection } from "./studio-public-draft-reader";

export { STUDIO_PUBLIC_DRAFT_PROJECTION_CAPABILITY, hasStudioPublicDraftProjection } from "./studio-public-draft-reader";
export interface StudioPublicDraftProjection {
  readonly version: 1;
  readonly choice: "include" | "exclude";
  readonly pages: readonly { readonly pageId: string; readonly excludedElementIds: readonly string[] }[];
  readonly masterExcludedElementIds: readonly string[];
  readonly rasterOnly?: true;
}
type Json = Record<string, unknown>;
/** 밑그림만 뺄 수 없는 까닭. `clipped`는 밑그림으로 잘리거나 섞이는 레이어, `linked`는 다른 기록이 밑그림을 가리키는 경우다. */
export type StudioPublicDraftIssue = "clipped" | "linked" | "invalid";
export class StudioPublicDraftProjectionError extends Error {
  constructor(readonly issue: StudioPublicDraftIssue, readonly elementId?: string, layerName?: unknown) {
    super(issue === "clipped"
      ? `${typeof layerName === "string" && layerName ? `«${layerName}» 레이어가` : "밑그림이 아닌 레이어가"} 밑그림에 클리핑되거나 섞여 있어 밑그림만 안전하게 분리할 수 없어요. 그 레이어도 밑그림으로 정하거나 클리핑을 푼 뒤 다시 저장해 주세요.`
      : "밑그림 공개 범위가 원고와 일치하지 않거나 안전하게 분리할 수 없어요. 원본 편집기에서 다시 저장해 주세요.");
    this.name = "StudioPublicDraftProjectionError";
  }
}
const object = (value: unknown): value is Json => value !== null && typeof value === "object" && !Array.isArray(value);
const fail = (issue: StudioPublicDraftIssue = "invalid", element?: Json): never => {
  throw new StudioPublicDraftProjectionError(issue, isId(element?.id) ? element.id : undefined, element?.name);
};
const isId = (value: unknown): value is string => typeof value === "string" && value.length > 0 && value.length <= 512;
const hasOnly = (value: Json, keys: readonly string[]): boolean => Object.keys(value).every(key => keys.includes(key));
const hasField = (value: unknown, key: string): boolean => object(value) && Object.hasOwn(value, key);
const draftNames = new Set(["밑그림 (인쇄 제외)", "Rough (not printed)"]);
function classifiedDraft(element: Json, groups: ReadonlyMap<string, Json>): boolean {
  if (element.type === "frame") return false;
  if (element.layerRole) return element.layerRole === "rough" || element.layerRole === "storyboard";
  return Boolean(element.emeresSourceId) || draftNames.has(String(groups.get(String(element.groupId))?.name ?? ""));
}
export function hasStudioPublicDraftElements(document: unknown): boolean {
  if (!object(document)) return false;
  const pages = Array.isArray(document.pagesList) ? document.pagesList : [];
  return [...pages, document.master].some(page => {
    if (!object(page) || !Array.isArray(page.elements)) return false;
    const groups = new Map<string, Json>();
    if (Array.isArray(page.groups)) for (const group of page.groups) {
      if (object(group) && isId(group.id)) groups.set(group.id, group);
    }
    return page.elements.some(element => object(element) && classifiedDraft(element, groups));
  });
}
function container(value: unknown, master = false): { readonly raw: Json; readonly ids: string[]; readonly elements: Json[] } {
  if (!object(value) || !Array.isArray(value.elements) || value.elements.length > 10_000) return fail();
  const ids = new Set<string>(), groups = new Map<string, Json>(), elements: Json[] = [];
  if (!master && value.groups !== undefined) {
    if (!Array.isArray(value.groups) || value.groups.length > 10_000) return fail();
    for (const group of value.groups) {
      if (!object(group) || !isId(group.id) || groups.has(group.id)) return fail();
      groups.set(group.id, group);
    }
  }
  for (const element of value.elements) {
    if (!object(element) || !isId(element.id) || ids.has(element.id)) return fail();
    ids.add(element.id); elements.push(element);
  }
  return { raw: value, elements, ids: elements.filter(element => classifiedDraft(element, groups)).map(element => String(element.id)).sort() };
}
function stripMap(value: unknown, ids: ReadonlySet<string>): unknown {
  return object(value) ? Object.fromEntries(Object.entries(value).filter(([key]) => !ids.has(key))) : value;
}
/**
 * 밑그림을 지우면 잘리는 모양이나 합쳐지는 폴더가 달라지는 첫 레이어. 없으면 숨긴 그림과 지운 원고가 같은 모습이다.
 *
 * 레이어마다 자르는 기준과 자기를 담은 폴더를 적고, 지우기 전과 뒤를 견준다. 폴더는 안에 남는 첫 레이어로 가린다.
 */
function firstRecomposedElement(value: ReturnType<typeof container>, excluded: ReadonlySet<string>): Json | null {
  const paths = new Map((Array.isArray(value.raw.groups) ? value.raw.groups : []).flatMap(group =>
    object(group) && isStudioCompositePath(group.compositePath) ? [[group.id, group.compositePath] as const] : []));
  if (paths.size === 0 && !value.elements.some(isStudioElementClipped)) return null;
  const compose = (elements: readonly Json[]): ReadonlyMap<string, readonly (string | null | undefined)[]> => {
    const { items } = studioClipTree(elements.map(element => ({
      clipped: isStudioElementClipped(element),
      groupId: typeof element.groupId === "string" ? element.groupId : null,
      folders: paths.get(element.groupId),
    })));
    const names = new Map<StudioClipNode, string | undefined>();
    // 없는 기준은 null, 밑그림뿐이라 사라지는 기준은 undefined다.
    const name = (node: StudioClipNode | null): string | null | undefined => {
      if (node === null) return null;
      if (!names.has(node)) {
        const [first, last] = node.kind === "item" ? [node.index, node.index] : [node.first, node.last];
        let kept: string | undefined;
        for (let index = first; index <= last && kept === undefined; index += 1) {
          const id = String(elements[index]?.id);
          if (!excluded.has(id)) kept = node.kind === "item" ? id : `${node.folder.id}/${id}`;
        }
        names.set(node, kept);
      }
      return names.get(node);
    };
    return new Map(items.map(node => {
      const links = [name(node.base)];
      for (let folder = node.parent; folder !== null; folder = folder.parent) links.push(name(folder), name(folder.base));
      return [String(elements[node.index]?.id), links] as const;
    }));
  };
  const kept = value.elements.filter(element => !excluded.has(String(element.id)));
  const before = compose(value.elements), after = compose(kept);
  return kept.find(element => {
    const links = before.get(String(element.id)) ?? [], next = after.get(String(element.id)) ?? [];
    return links.length !== next.length || links.some((link, index) => link === undefined || link !== next[index]);
  }) ?? null;
}
/** Remove only known draft-owned secondary records. Unknown dependencies fail closed below. */
function stripContainer(value: ReturnType<typeof container>, excluded: readonly string[]): Json {
  if (!excluded.length) return value.raw;
  const ids = new Set(excluded);
  // Hiding a clipping base differs from deleting it. Do not repoint an implicit clip chain.
  const changed = firstRecomposedElement(value, ids);
  if (changed) return fail("clipped", changed);
  // Linked/preserved sources and composite group membership can carry private source references.
  for (const element of value.elements.filter(element => ids.has(String(element.id)))) {
    if (["legacyPigmentArchive", "bg3dLtBundleReference", "workAsset", "linked3dRender"].some(key => hasField(element, key))) return fail("linked", element);
  }
  const next: Json = { ...value.raw, elements: value.elements.filter(element => !ids.has(String(element.id))) };
  for (const key of ["dialogueI18n", "dialogueReview"]) if (hasField(next, key)) next[key] = stripMap(next[key], ids);
  if (object(next.animTimeline)) next.animTimeline = { ...next.animTimeline, tracks: stripMap(next.animTimeline.tracks, ids) };
  if (Array.isArray(next.layerComps)) next.layerComps = next.layerComps.map(comp => object(comp)
    ? { ...comp, layerStates: stripMap(comp.layerStates, ids) } : comp);
  return next;
}
/** A retained source must not refer to a removed element (incl. registry/linked/clip metadata). */
function assertNoReferences(value: unknown, ids: ReadonlySet<string>): void {
  if (!ids.size) return;
  const pending = [value], visited = new WeakSet<object>();
  while (pending.length) {
    const entry = pending.pop();
    if (typeof entry === "string") { if (ids.has(entry)) return fail("linked", { id: entry }); continue; }
    if (!entry || typeof entry !== "object") continue;
    if (visited.has(entry)) continue;
    visited.add(entry);
    if (Array.isArray(entry)) { for (const item of entry) pending.push(item); }
    else for (const [key, child] of Object.entries(entry)) {
      if (ids.has(key)) return fail("linked", { id: key });
      pending.push(child);
    }
  }
}
function snapshot(document: { readonly pagesList: readonly unknown[]; readonly master?: unknown }, choice: "include" | "exclude", rasterOnly?: true) {
  if (!Array.isArray(document.pagesList) || document.pagesList.length > 200 || (rasterOnly && choice !== "exclude")) return fail();
  const pageIds = new Set<string>(), elementIds = new Set<string>();
  const pages = document.pagesList.map(raw => {
    const page = container(raw);
    if (!isId(page.raw.id) || pageIds.has(page.raw.id)) return fail();
    pageIds.add(page.raw.id);
    for (const element of page.elements) {
      if (elementIds.has(String(element.id))) return fail();
      elementIds.add(String(element.id));
    }
    return { pageId: page.raw.id, page };
  });
  const master = document.master === undefined ? null : container(document.master, true);
  for (const element of master?.elements ?? []) {
    if (elementIds.has(String(element.id))) return fail();
    elementIds.add(String(element.id));
  }
  const projection: StudioPublicDraftProjection = { version: 1, choice,
    pages: pages.map(({ pageId, page }) => ({ pageId, excludedElementIds: choice === "exclude" ? page.ids : [] })),
    masterExcludedElementIds: choice === "exclude" ? master?.ids ?? [] : [],
    ...(rasterOnly ? { rasterOnly } : {}) };
  const excluded = new Set(projection.masterExcludedElementIds);
  for (const page of projection.pages) for (const id of page.excludedElementIds) excluded.add(id);
  if (choice === "exclude" && !rasterOnly) {
    const filteredPages = pages.map(({ page }, index) => stripContainer(page, projection.pages[index]!.excludedElementIds));
    const filteredMaster = master ? stripContainer(master, projection.masterExcludedElementIds) : undefined;
    // Test actual retained authoring, not the list of policy ids itself.
    assertNoReferences({ pagesList: filteredPages, master: filteredMaster }, excluded);
    return { projection, filteredPages, filteredMaster, excluded };
  }
  return { projection, filteredPages: document.pagesList, filteredMaster: document.master, excluded };
}
export function buildStudioPublicDraftProjection(
  document: { readonly pagesList: readonly unknown[]; readonly master?: unknown },
  choice: "include" | "exclude", options: { readonly rasterOnly?: true } = {},
): StudioPublicDraftProjection { return snapshot(document, choice, options.rasterOnly).projection; }

function recordPolicy(value: unknown): StudioPublicDraftProjection {
  if (!object(value) || !hasOnly(value, ["version", "choice", "pages", "masterExcludedElementIds", "rasterOnly"])
    || value.version !== 1 || (value.choice !== "include" && value.choice !== "exclude")
    || (Object.hasOwn(value, "rasterOnly") && (value.rasterOnly !== true || value.choice !== "exclude"))
    || !Array.isArray(value.pages) || value.pages.length > 200 || !Array.isArray(value.masterExcludedElementIds)) return fail();
  const validIds = (ids: unknown): ids is readonly string[] => Array.isArray(ids) && ids.length <= 10_000
    && ids.every(isId) && new Set(ids).size === ids.length && ids.every((id, index) => index === 0 || ids[index - 1]! < id);
  if (!validIds(value.masterExcludedElementIds)) return fail();
  for (const page of value.pages) {
    if (!object(page) || !hasOnly(page, ["pageId", "excludedElementIds"]) || !isId(page.pageId) || !validIds(page.excludedElementIds)) return fail();
  }
  // Return canonical ordering to avoid object-key ordering differences across JSON serialization.
  return { version: 1, choice: value.choice, pages: value.pages.map(page => ({ pageId: page.pageId, excludedElementIds: page.excludedElementIds })),
    masterExcludedElementIds: value.masterExcludedElementIds, ...(value.rasterOnly === true ? { rasterOnly: true } : {}) };
}
export function readStudioPublicDraftProjection(document: unknown): StudioPublicDraftProjection | null {
  if (!hasStudioPublicDraftProjection(document) || !object(document)) return null;
  const policy = recordPolicy(document.publicDraftProjection);
  const actual = snapshot({ pagesList: document.pagesList as readonly unknown[], master: document.master }, policy.choice, policy.rasterOnly);
  if (JSON.stringify(policy) !== JSON.stringify(actual.projection)) return fail();
  return policy;
}
export function assertStudioPublicDraftProjection(document: unknown): void {
  readStudioPublicDraftProjection(document);
}
/** Used only on a document whose actual public raster is the corresponding saved snapshot. */
export function projectStudioPublicDraftSource(document: Json): Json {
  const { publicDraftProjection: _policy, publicDraftRasterOnly: _untrustedMarker, ...source } = document;
  if (!hasStudioPublicDraftProjection(document)) return hasField(document, "publicDraftRasterOnly") ? source : document;
  const policy = readStudioPublicDraftProjection(document)!;
  if (policy.choice === "include") return source;
  if (policy.rasterOnly) {
    // Raster handoff has no editable source correspondence. Preserve only publication metadata.
    return { ...Object.fromEntries(Object.entries(source).filter(([key]) => ["community", "publication", "publicationSource", "aiProvenance", "publishPack"].includes(key))), publicDraftRasterOnly: true };
  }
  const { filteredPages, filteredMaster, excluded } = snapshot({ pagesList: source.pagesList as readonly unknown[], master: source.master }, "exclude");
  const next: Json = { ...source, pagesList: filteredPages, ...(source.master === undefined ? {} : { master: filteredMaster }) };
  // These fields are removed completely by the public creator doc boundary; private references
  // to a draft must not prevent a safe publication.
  const { comments: _comments, characterBible: _characterBible, writerRoom: _writerRoom,
    releaseSchedule: _releaseSchedule, publicationAnalytics: _publicationAnalytics,
    publicationAudit: _publicationAudit, ...publicCandidate } = next;
  assertNoReferences(publicCandidate, excluded);
  return next;
}
