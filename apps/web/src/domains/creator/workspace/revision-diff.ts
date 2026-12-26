import {
  canonicalStudioRevisionDocumentExtensions,
  STUDIO_REVISION_DOCUMENT_EXTENSIONS_FIELD,
} from "../studio-revision-document-extensions";
import {
  STUDIO_REVISION_CHANGE_DETAIL_LIMIT,
  STUDIO_REVISION_CHANGE_FIELD_LIMIT,
  STUDIO_REVISION_CHANGE_KINDS,
  STUDIO_REVISION_DESCRIPTOR_STRING_LIMIT,
  SemanticComparator,
  addCategorizedChange,
  allFieldNames,
  boundedDescriptorString,
  changedFields,
  compareElements,
  compareStrings,
  fieldsIn,
  fieldsOutside,
  type IndexedElement,
  type IndexedPage,
  type ProjectIndex,
  type StudioRevisionChange,
  type StudioRevisionChangeKind,
  type StudioRevisionChangeScope,
  type StudioRevisionChangeSink,
  type StudioRevisionDiffSide,
  type StudioRevisionNumericSnapshot,
  type UnknownRecord,
} from "./revision-element-comparator";

import type { StudioProjectFile } from "../project/project-file";

export {
  STUDIO_REVISION_CHANGE_DETAIL_LIMIT,
  STUDIO_REVISION_CHANGE_FIELD_LIMIT,
  STUDIO_REVISION_CHANGE_KINDS,
  STUDIO_REVISION_DESCRIPTOR_STRING_LIMIT,
};
export type {
  StudioRevisionChange,
  StudioRevisionChangeKind,
  StudioRevisionChangeScope,
  StudioRevisionDiffSide,
  StudioRevisionNumericSnapshot,
};

export interface StudioRevisionDiff {
  hasChanges: boolean;
  totalChanges: number;
  truncated: boolean;
  summary: Readonly<Record<StudioRevisionChangeKind, number>>;
  changes: readonly StudioRevisionChange[];
}

export type StudioRevisionDiffErrorCode =
  | "DUPLICATE_PAGE_ID"
  | "INVALID_ELEMENT_ID"
  | "DUPLICATE_ELEMENT_ID"
  | "STABLE_ID_TOO_LONG";

export class StudioRevisionDiffError extends Error {
  readonly code: StudioRevisionDiffErrorCode;
  readonly side: StudioRevisionDiffSide;
  readonly stableId?: string;
  readonly pageId?: string;

  constructor(options: {
    code: StudioRevisionDiffErrorCode;
    message: string;
    side: StudioRevisionDiffSide;
    stableId?: string;
    pageId?: string;
  }) {
    super(options.message);
    this.name = "StudioRevisionDiffError";
    this.code = options.code;
    this.side = options.side;
    this.stableId = options.stableId;
    this.pageId = options.pageId;
  }
}

const DEFAULT_CANVAS_WIDTH = 720;

const IGNORED_DOCUMENT_FIELDS = new Set([
  STUDIO_REVISION_DOCUMENT_EXTENSIONS_FIELD,
  "currentPageId",
  "pagesList",
  "savedAt",
  "version",
  // Width is projected into each surviving page's semantic size below.
  "width",
]);

const DOCUMENT_METADATA_FIELDS = new Set([
  "description",
  "panelGutter",
  "tagsText",
  "title",
  "webtoonTheme",
]);

const DOCUMENT_CONTENT_FIELDS = new Set([
  "aiProvenance",
  "characterBible",
  "master",
  "writerRoom",
]);

const DOCUMENT_REVIEW_FIELDS = new Set(["comments"]);

const PUBLICATION_METADATA_FIELDS = new Set([
  "challengeId",
  "episodeNo",
  "format",
  "linkedChallengeId",
  "linkedSeriesId",
  "linkedTitleId",
  "publicationAnalytics",
  "publishPack",
  "releaseSchedule",
  "remixFromId",
  "seriesId",
  "status",
  "titleId",
]);

const PAGE_SIZE_FIELDS = new Set(["canvasH", "canvasW", "height", "width"]);
const PAGE_STYLE_FIELDS = new Set(["bg", "bgGrad", "grade"]);
const PAGE_GROUP_FIELDS = new Set(["groups"]);
const PAGE_ANIMATION_FIELDS = new Set(["animTimeline"]);
const PAGE_METADATA_FIELDS = new Set([
  "cameraAngle",
  "dialogueI18n",
  "hideMaster",
  "name",
  "note",
  "review",
  "shotType",
]);

const KIND_ORDER = new Map<StudioRevisionChangeKind, number>(
  STUDIO_REVISION_CHANGE_KINDS.map((kind, index) => [kind, index])
);

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function positiveFiniteNumber(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : fallback;
}

function indexProject(
  project: Readonly<StudioProjectFile>,
  side: StudioRevisionDiffSide
): ProjectIndex {
  const record = project as unknown as UnknownRecord;
  const pages: IndexedPage[] = [];
  const pagesById = new Map<string, IndexedPage>();
  const elementsById = new Map<string, IndexedElement>();

  project.pagesList.forEach((page, pageIndex) => {
    const pageRecord = page as unknown as UnknownRecord;
    const pageId = page.id;
    if (pageId.length > STUDIO_REVISION_DESCRIPTOR_STRING_LIMIT) {
      throw new StudioRevisionDiffError({
        code: "STABLE_ID_TOO_LONG",
        message: `${side} revision contains an overlong stable ID`,
        side,
        stableId: boundedDescriptorString(pageId),
      });
    }
    if (pagesById.has(pageId)) {
      throw new StudioRevisionDiffError({
        code: "DUPLICATE_PAGE_ID",
        message: `${side} revision contains a duplicate page ID`,
        side,
        stableId: pageId,
        pageId,
      });
    }

    const indexedPage: IndexedPage = {
      id: pageId,
      index: pageIndex,
      record: pageRecord,
      elements: [],
    };
    pages.push(indexedPage);
    pagesById.set(pageId, indexedPage);

    page.elements.forEach((element, elementIndex) => {
      if (!isRecord(element) || typeof element.id !== "string" || element.id.length === 0) {
        throw new StudioRevisionDiffError({
          code: "INVALID_ELEMENT_ID",
          message: `${side} revision contains an element without a stable ID`,
          side,
          pageId,
        });
      }
      if (element.id.length > STUDIO_REVISION_DESCRIPTOR_STRING_LIMIT) {
        throw new StudioRevisionDiffError({
          code: "STABLE_ID_TOO_LONG",
          message: `${side} revision contains an overlong stable ID`,
          side,
          stableId: boundedDescriptorString(element.id),
          pageId,
        });
      }
      if (elementsById.has(element.id)) {
        throw new StudioRevisionDiffError({
          code: "DUPLICATE_ELEMENT_ID",
          message: `${side} revision contains a duplicate element ID`,
          side,
          stableId: element.id,
          pageId,
        });
      }
      const indexedElement: IndexedElement = {
        id: element.id,
        pageId,
        index: elementIndex,
        record: element,
      };
      indexedPage.elements.push(indexedElement);
      elementsById.set(element.id, indexedElement);
    });
  });

  return {
    project,
    record,
    pages,
    pagesById,
    elementsById,
    canvasWidth: positiveFiniteNumber(record.width, DEFAULT_CANVAS_WIDTH),
  };
}

function normalizedPageField(record: UnknownRecord, field: string): unknown {
  const value = record[field];
  if (value !== undefined) return value;
  if (field === "groups") return [];
  if (field === "hideMaster") return false;
  if (field === "name" || field === "note") return "";
  return undefined;
}

function pageSize(index: ProjectIndex, page: IndexedPage): StudioRevisionNumericSnapshot {
  return {
    canvasWidth: positiveFiniteNumber(
      page.record.canvasW,
      positiveFiniteNumber(page.record.width, index.canvasWidth)
    ),
    canvasHeight: positiveFiniteNumber(
      page.record.canvasH,
      positiveFiniteNumber(page.record.height, 1)
    ),
  };
}

function compareDocumentFields(
  before: ProjectIndex,
  after: ProjectIndex,
  comparator: SemanticComparator,
  changes: StudioRevisionChangeSink
): void {
  for (const field of allFieldNames(before.record, after.record)) {
    if (IGNORED_DOCUMENT_FIELDS.has(field)) continue;
    if (comparator.equal(before.record[field], after.record[field])) continue;

    let kind: StudioRevisionChangeKind = "document-extension-changed";
    if (DOCUMENT_METADATA_FIELDS.has(field)) kind = "document-metadata-changed";
    else if (DOCUMENT_CONTENT_FIELDS.has(field)) kind = "document-content-changed";
    else if (DOCUMENT_REVIEW_FIELDS.has(field)) kind = "document-review-changed";
    else if (PUBLICATION_METADATA_FIELDS.has(field)) kind = "publication-metadata-changed";
    changes.push({ kind, scope: "document", field: boundedDescriptorString(field) });
  }
}

function compareDocumentExtensions(
  before: ProjectIndex,
  after: ProjectIndex,
  comparator: SemanticComparator,
  changes: StudioRevisionChangeSink
): void {
  const beforeExtensions = new Map(
    canonicalStudioRevisionDocumentExtensions(
      before.record[STUDIO_REVISION_DOCUMENT_EXTENSIONS_FIELD]
    )
  );
  const afterExtensions = new Map(
    canonicalStudioRevisionDocumentExtensions(
      after.record[STUDIO_REVISION_DOCUMENT_EXTENSIONS_FIELD]
    )
  );
  const extensionKeys = [...new Set([
    ...beforeExtensions.keys(),
    ...afterExtensions.keys(),
  ])].sort(compareStrings);

  for (const field of extensionKeys) {
    if (comparator.equal(beforeExtensions.get(field), afterExtensions.get(field))) continue;
    changes.push({
      kind: "document-extension-changed",
      scope: "document",
      field: boundedDescriptorString(field),
    });
  }
}

function comparePages(
  before: ProjectIndex,
  after: ProjectIndex,
  comparator: SemanticComparator,
  changes: StudioRevisionChangeSink
): Set<string> {
  const commonPageIds = new Set<string>();

  for (const page of before.pages) {
    if (after.pagesById.has(page.id)) commonPageIds.add(page.id);
    else {
      changes.push({
        kind: "page-removed",
        scope: "page",
        pageId: page.id,
        beforeIndex: page.index,
        elementCount: page.elements.length,
      });
    }
  }
  for (const page of after.pages) {
    if (!before.pagesById.has(page.id)) {
      changes.push({
        kind: "page-added",
        scope: "page",
        pageId: page.id,
        afterIndex: page.index,
        elementCount: page.elements.length,
      });
    }
  }

  const beforeCommonOrder = before.pages.filter((page) => commonPageIds.has(page.id)).map((page) => page.id);
  const afterCommonOrder = after.pages.filter((page) => commonPageIds.has(page.id)).map((page) => page.id);
  if (!comparator.equal(beforeCommonOrder, afterCommonOrder)) {
    changes.push({
      kind: "page-order-changed",
      scope: "page",
      beforePageIds: beforeCommonOrder,
      afterPageIds: afterCommonOrder,
    });
  }

  const pageCategories = [
    PAGE_SIZE_FIELDS,
    PAGE_STYLE_FIELDS,
    PAGE_GROUP_FIELDS,
    PAGE_ANIMATION_FIELDS,
    PAGE_METADATA_FIELDS,
  ];

  for (const pageId of [...commonPageIds].sort(compareStrings)) {
    const beforePage = before.pagesById.get(pageId)!;
    const afterPage = after.pagesById.get(pageId)!;
    const beforeSize = pageSize(before, beforePage);
    const afterSize = pageSize(after, afterPage);
    if (!comparator.equal(beforeSize, afterSize)) {
      const sizeFields = Object.keys(beforeSize).filter(
        (field) => !comparator.equal(beforeSize[field], afterSize[field])
      );
      changes.push({
        kind: "page-resized",
        scope: "page",
        pageId,
        fields: sizeFields,
        before: beforeSize,
        after: afterSize,
      });
    }

    const changed = changedFields(
      beforePage.record,
      afterPage.record,
      comparator,
      normalizedPageField,
      new Set(["canvasH", "canvasW", "elements", "height", "id", "width"])
    );
    addCategorizedChange(changes, "page-style-changed", "page", fieldsIn(changed, PAGE_STYLE_FIELDS), { pageId });
    addCategorizedChange(changes, "page-groups-changed", "page", fieldsIn(changed, PAGE_GROUP_FIELDS), { pageId });
    addCategorizedChange(changes, "page-animation-changed", "page", fieldsIn(changed, PAGE_ANIMATION_FIELDS), { pageId });
    addCategorizedChange(changes, "page-metadata-changed", "page", fieldsIn(changed, PAGE_METADATA_FIELDS), { pageId });
    addCategorizedChange(
      changes,
      "page-properties-changed",
      "page",
      fieldsOutside(changed, pageCategories),
      { pageId }
    );
  }
  return commonPageIds;
}

function compareChanges(left: StudioRevisionChange, right: StudioRevisionChange): number {
  const scopeOrder: Record<StudioRevisionChangeScope, number> = { document: 0, page: 1, element: 2 };
  return scopeOrder[left.scope] - scopeOrder[right.scope]
    || compareStrings(left.pageId ?? left.previousPageId ?? "", right.pageId ?? right.previousPageId ?? "")
    || compareStrings(left.elementId ?? "", right.elementId ?? "")
    || (KIND_ORDER.get(left.kind) ?? 0) - (KIND_ORDER.get(right.kind) ?? 0)
    || compareStrings(left.field ?? left.fields?.join("\u0000") ?? "", right.field ?? right.fields?.join("\u0000") ?? "")
    || (left.beforeIndex ?? -1) - (right.beforeIndex ?? -1)
    || (left.afterIndex ?? -1) - (right.afterIndex ?? -1)
    || compareStrings(left.firstChangedElementId ?? "", right.firstChangedElementId ?? "");
}

class BoundedStudioRevisionChangeCollector implements StudioRevisionChangeSink {
  private readonly details: StudioRevisionChange[] = [];
  private readonly counts = Object.fromEntries(
    STUDIO_REVISION_CHANGE_KINDS.map((kind) => [kind, 0])
  ) as Record<StudioRevisionChangeKind, number>;

  private count = 0;

  push(...changes: StudioRevisionChange[]): number {
    for (const change of changes) {
      this.count += 1;
      this.counts[change.kind] += 1;

      let low = 0;
      let high = this.details.length;
      while (low < high) {
        const middle = (low + high) >>> 1;
        if (compareChanges(this.details[middle], change) <= 0) low = middle + 1;
        else high = middle;
      }
      if (low < STUDIO_REVISION_CHANGE_DETAIL_LIMIT) {
        this.details.splice(low, 0, change);
        if (this.details.length > STUDIO_REVISION_CHANGE_DETAIL_LIMIT) this.details.pop();
      }
    }
    return this.count;
  }

  result(): StudioRevisionDiff {
    return {
      hasChanges: this.count > 0,
      totalChanges: this.count,
      truncated: this.count > this.details.length,
      summary: this.counts,
      changes: this.details,
    };
  }
}

/**
 * Computes an ID-stable, semantic Studio revision diff from already-normalized project models.
 * Runtime parsing belongs at the persistence boundary (`parseStudioProjectFile`), not here.
 * Complexity is linear in pages/elements plus the fields that actually need deep comparison;
 * this function intentionally never serializes either project.
 */
export function diffStudioProjectRevisions(
  beforeProject: Readonly<StudioProjectFile>,
  afterProject: Readonly<StudioProjectFile>
): StudioRevisionDiff {
  const before = indexProject(beforeProject, "before");
  const after = indexProject(afterProject, "after");
  const comparator = new SemanticComparator();
  const changes = new BoundedStudioRevisionChangeCollector();

  compareDocumentFields(before, after, comparator, changes);
  compareDocumentExtensions(before, after, comparator, changes);
  const commonPageIds = comparePages(before, after, comparator, changes);
  compareElements(before, after, commonPageIds, comparator, changes);
  return changes.result();
}
