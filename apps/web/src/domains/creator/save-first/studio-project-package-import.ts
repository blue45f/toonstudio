import { hasStudioBg3dSixPassAutosaveMarkers } from "../studio-cuttoon-editor/runtime/bg3d-six-pass/studio-bg3d-six-pass-persistence-markers";
import { planStudioImport } from "../workspace/import-compatibility";
import { createSecureRandomUuid } from "@/shared/lib/secure-random-id";

import {
  parseStudioAutosave,
  studioAutosaveKey,
  type StudioAutosavePayload,
} from "../studio-autosave";
import {
  archiveStudioProjectDocument,
  createStudioProjectDocument,
  readStudioProjectDocuments,
  STUDIO_PROJECT_DOCUMENTS_UPDATED_EVENT,
  studioDocumentWorkspaces,
  studioProjectDocumentHref,
  studioProjectDocumentStorageKey,
  trashStudioProjectDocument,
  type StudioDocumentKind,
  type StudioDocumentWorkspace,
  type StudioProjectDocumentEntry,
} from "../project/project-document-store";
import {
  archiveStudioProject,
  createStudioProject,
  markStudioProjectOpened,
  readStudioProjectLibrary,
  STUDIO_PROJECT_LIBRARY_STORAGE_KEY,
  STUDIO_PROJECT_LIBRARY_UPDATED_EVENT,
  updateStudioProjectThumbnailUrl,
  writeSerializedStudioProjectLibrary,
  type StudioProjectKind,
  type StudioProjectLibraryEntry,
} from "../project/project-library-store";
import { readStudioZipArchive } from "../studio-zip-reader";
import {
  ensureStudioSaveProfile,
  markStudioStorageBindingSynced,
  readStudioSaveProfiles,
  recordStudioManualSave,
  STUDIO_SAVE_PROFILE_STORAGE_KEY,
  STUDIO_SAVE_PROFILE_UPDATED_EVENT,
  upsertStudioStorageBinding,
  writeStudioSaveProfiles,
  writeSerializedStudioSaveProfiles,
  type StudioAccessMode,
  type StudioDistributionState,
} from "./studio-save-profile";
import {
  readStudioSubmissions,
  restoreStudioSubmissionsForImportedProject,
  writeSerializedStudioSubmissions,
  STUDIO_SUBMISSION_STORAGE_KEY,
  STUDIO_SUBMISSION_UPDATED_EVENT,
} from "./studio-submission-store";
import {
  STUDIO_PROJECT_WORKSPACE_INDEX_ENTRY,
} from "./studio-project-workspace-snapshots";

import { commitImportedDocumentAutosaves, type StudioImportAutosavePorts } from "./studio-imported-document-autosaves";

const REQUIRED_ENTRIES = Object.freeze([
  "manifest.json",
  "project/project.json",
  "project/documents.json",
  "storage/profile.json",
  "distribution/submissions.json",
  "README.txt",
  `workspace/${STUDIO_PROJECT_WORKSPACE_INDEX_ENTRY}`,
]);
const PACKAGE_ENTRY_PATTERN = /^(?:manifest\.json|README\.txt|project\/(?:project|documents)\.json|storage\/profile\.json|distribution\/submissions\.json|workspace\/documents\/(?:index\.json|document-\d{4}\.autosave\.json))$/u;
const decoder = new TextDecoder("utf-8", { fatal: true });
const VALID_ACCESS_MODES = new Set<StudioAccessMode>([
  "owner-only",
  "collaborators",
  "review-link",
  "public",
]);
const VALID_DISTRIBUTION_STATES = new Set<StudioDistributionState>([
  "none",
  "exported",
  "submitted",
  "published",
]);

interface PackageManifest {
  readonly format: "toonstudio-project";
  readonly formatVersion: 1;
  readonly entryNames: readonly string[];
}

interface WorkspaceIndexItem {
  readonly documentId: string;
  readonly entry: string | null;
}

interface WorkspaceIndex {
  readonly format: "toonstudio-project-workspace";
  readonly formatVersion: 1;
  readonly documents: readonly WorkspaceIndexItem[];
}

interface ParsedProjectPackage {
  readonly project: StudioProjectLibraryEntry;
  readonly documents: readonly StudioProjectDocumentEntry[];
  readonly snapshots: ReadonlyMap<string, StudioAutosavePayload>;
  readonly autoSave: boolean;
  readonly createVersions: boolean;
  readonly accessMode: StudioAccessMode;
  readonly distributionState: StudioDistributionState;
  readonly revision: number;
  readonly lastExportAt: string | null;
  readonly lastSubmissionAt: string | null;
  readonly lastPublicationAt: string | null;
  /** distribution/submissions.json 원본 항목 — 복원은 기록 스토어가 검증·재연결한다. */
  readonly submissions: readonly unknown[];
}

export interface StudioProjectPackageImportResult {
  readonly project: StudioProjectLibraryEntry;
  readonly documents: readonly StudioProjectDocumentEntry[];
  readonly restoredSnapshotCount: number;
  /** 되살린 제출 기록 수 (C5 왕복 무결성 — 예전에는 0으로 버려졌다). */
  readonly restoredSubmissionCount: number;
  readonly href: string;
}

export class StudioProjectPackageStorageError extends Error {}

export interface StudioProjectPackageImportOptions {
  readonly storage: Storage;
  readonly target?: EventTarget;
  readonly authUserId?: string | null;
  readonly now?: string;
  readonly autosavePorts?: StudioImportAutosavePorts;
  readonly createProjectId?: () => string;
  readonly createDocumentId?: () => string;
  readonly signal?: AbortSignal;
  readonly isCurrent?: () => boolean;
  /** 별도 제작 원고를 검증·저장하는 prepareProject가 있을 때만 빈 구형 workspace 목록을 허용한다. */
  readonly allowProductionOnlyProject?: boolean;
  /** 새 ID에 부가 원고·미디어를 먼저 저장한다. 공개 실패 시 자신의 저장분만 되돌린다. */
  readonly prepareProject?: (context: {
    readonly projectId: string; readonly sourceProject: StudioProjectLibraryEntry;
    readonly documentIdBySource: ReadonlyMap<string, string>;
  }) => Promise<{ readonly rollback: () => Promise<void> }>;
}

function importStorageErrorMessage(cause: unknown): string {
  try {
    if (cause && typeof cause === "object") { const message: unknown = Reflect.get(cause, "message"); if (typeof message === "string" && message.trim()) return message; }
  } catch { /* 다른 realm의 오류 객체를 읽을 수 없으면 기본 안내를 사용한다. */ }
  return "기기 저장소에 원고를 복원하지 못했어요.";
}

function assertImportAuthority(options: StudioProjectPackageImportOptions): void {
  throwIfImportAborted(options.signal);
  if (options.isCurrent?.() === false) throw new DOMException("계정·프로젝트가 변경되어 복원을 중단했어요.", "AbortError");
}

function throwIfImportAborted(signal?: AbortSignal): void {
  if (!signal?.aborted) return;
  const reason = signal.reason;
  if (
    reason
    && typeof reason === "object"
    && (
      ("name" in reason && (reason as { name?: unknown }).name === "AbortError")
      || ("code" in reason && (reason as { code?: unknown }).code === "ABORTED")
    )
  ) {
    throw reason;
  }
  throw new DOMException("ToonStudio 프로젝트 패키지 가져오기가 취소됐어요.", "AbortError");
}

function record(value: unknown): Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("ToonStudio 프로젝트 패키지의 JSON 구조가 올바르지 않아요.");
  }
  return value as Record<string, unknown>;
}

function stringValue(value: unknown, label: string): string {
  if (typeof value !== "string" || !value.trim()) {
    throw new Error(`ToonStudio 프로젝트 패키지의 ${label} 값이 올바르지 않아요.`);
  }
  return value;
}

function optionalIsoTimestamp(value: unknown): string | null {
  return typeof value === "string" && Number.isFinite(Date.parse(value)) ? value : null;
}

function jsonValue(bytes: Uint8Array, path: string): unknown {
  try {
    return JSON.parse(decoder.decode(bytes));
  } catch {
    throw new Error(`${path} JSON을 안전하게 읽지 못했어요.`);
  }
}

const SUPPORTED_SNAPSHOT_MAX_VERSION = 6;

function detectFutureSnapshotVersion(raw: string): number | null {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    const outer = parsed as Record<string, unknown>;
    const outerVersion = typeof outer.version === "number" && Number.isFinite(outer.version)
      ? outer.version
      : null;
    if (outerVersion !== null && outerVersion > SUPPORTED_SNAPSHOT_MAX_VERSION) {
      return outerVersion;
    }
    if (outer.payload && typeof outer.payload === "object" && !Array.isArray(outer.payload)) {
      const innerVersion = (outer.payload as Record<string, unknown>).version;
      if (typeof innerVersion === "number" && Number.isFinite(innerVersion) && innerVersion > SUPPORTED_SNAPSHOT_MAX_VERSION) {
        return innerVersion;
      }
    }
    return null;
  } catch {
    return null;
  }
}

function parseManifest(value: unknown): PackageManifest {
  const input = record(value);
  if (input.format !== "toonstudio-project") {
    throw new Error("지원하지 않는 ToonStudio 프로젝트 패키지 형식이에요.");
  }
  if (input.formatVersion !== 1) {
    const versionSuffix = typeof input.formatVersion === "number" && Number.isFinite(input.formatVersion)
      ? ` (파일 v${input.formatVersion}, 현재 지원 v1)`
      : "";
    throw new Error(`지원하지 않는 ToonStudio 프로젝트 패키지 버전이에요${versionSuffix}.`);
  }
  if (!Array.isArray(input.entryNames) || input.entryNames.some((entry) => typeof entry !== "string")) {
    throw new Error("ToonStudio 프로젝트 패키지 manifest의 파일 목록이 올바르지 않아요.");
  }
  return Object.freeze({
    format: "toonstudio-project",
    formatVersion: 1,
    entryNames: Object.freeze([...input.entryNames] as string[]),
  });
}

function parseWorkspaceIndex(value: unknown): WorkspaceIndex {
  const input = record(value);
  if (input.format !== "toonstudio-project-workspace") {
    throw new Error("지원하지 않는 ToonStudio 원고 저장 형식이에요.");
  }
  if (input.formatVersion !== 1) {
    const versionSuffix = typeof input.formatVersion === "number" && Number.isFinite(input.formatVersion)
      ? ` (파일 v${input.formatVersion}, 현재 지원 v1)`
      : "";
    throw new Error(`지원하지 않는 ToonStudio 원고 저장 형식 버전이에요${versionSuffix}.`);
  }
  if (!Array.isArray(input.documents)) {
    throw new Error("ToonStudio 원고 index에 문서 목록이 없어요.");
  }
  const documents = input.documents.map((item) => {
    const entry = record(item);
    const documentId = stringValue(entry.documentId, "원고 문서 ID");
    const snapshotEntry = entry.entry === null
      ? null
      : stringValue(entry.entry, "원고 스냅샷 경로");
    if (snapshotEntry && !/^documents\/document-\d{4}\.autosave\.json$/u.test(snapshotEntry)) {
      throw new Error("ToonStudio 원고 스냅샷 경로가 허용된 형식이 아니에요.");
    }
    return Object.freeze({ documentId, entry: snapshotEntry });
  });
  if (new Set(documents.map((document) => document.documentId)).size !== documents.length) {
    throw new Error("ToonStudio 원고 index에 중복 문서가 있어요.");
  }
  return Object.freeze({
    format: "toonstudio-project-workspace",
    formatVersion: 1,
    documents: Object.freeze(documents),
  });
}

function importedProject(value: unknown): StudioProjectLibraryEntry {
  const project = record(value);
  stringValue(project.id, "프로젝트 ID");
  return project as unknown as StudioProjectLibraryEntry;
}

function importedDocuments(value: unknown, allowEmpty = false): readonly StudioProjectDocumentEntry[] {
  if (!Array.isArray(value) || (!allowEmpty && value.length === 0)) {
    throw new Error("ToonStudio 프로젝트 패키지에 작업 문서가 없어요.");
  }
  return Object.freeze(value.map((item) => {
    const doc = record(item);
    stringValue(doc.id, "원고 문서 ID");
    return doc as unknown as StudioProjectDocumentEntry;
  }));
}

async function parseStudioProjectPackage(
  file: File,
  signal?: AbortSignal,
  allowEmptyDocuments = false,
): Promise<ParsedProjectPackage> {
  throwIfImportAborted(signal);
  const archive = await readStudioZipArchive(file, {
    signal,
    limits: {
      maxArchiveBytes: 520_000_000,
      maxEntries: 2_048,
      maxEntryCompressedBytes: 256_000_000,
      maxEntryUncompressedBytes: 256_000_000,
      maxTotalUncompressedBytes: 512_000_000,
      maxCentralDirectoryBytes: 16_000_000,
      maxPathBytes: 1_024,
      maxCompressionRatio: 100,
      maxCommentBytes: 65_535,
    },
  });
  const actualNames = archive.entries.filter((entry) => !entry.directory).map((entry) => entry.path);
  const manifest = parseManifest(jsonValue(await archive.readEntry("manifest.json", { signal }), "manifest.json"));
  if (new Set(actualNames).size !== actualNames.length) {
    throw new Error("ToonStudio 프로젝트 패키지에 중복 파일이 있어요.");
  }
  if (manifest.entryNames.length !== actualNames.length) {
    throw new Error("ToonStudio 프로젝트 패키지 manifest와 실제 파일 수가 일치하지 않아요.");
  }
  const manifestNames = new Set(manifest.entryNames);
  for (const name of actualNames) {
    if (!manifestNames.has(name) || !PACKAGE_ENTRY_PATTERN.test(name)) {
      throw new Error(`ToonStudio 프로젝트 패키지에 허용되지 않은 파일이 있어요: ${name}`);
    }
  }
  for (const name of REQUIRED_ENTRIES) {
    if (!manifestNames.has(name) || !archive.getEntry(name)) {
      throw new Error(`ToonStudio 프로젝트 패키지에 필수 파일이 없어요: ${name}`);
    }
  }

  const project = importedProject(jsonValue(
    await archive.readEntry("project/project.json", { signal }),
    "project/project.json",
  ));
  const documents = importedDocuments(jsonValue(
    await archive.readEntry("project/documents.json", { signal }),
    "project/documents.json",
  ), allowEmptyDocuments);
  const profile = record(jsonValue(
    await archive.readEntry("storage/profile.json", { signal }),
    "storage/profile.json",
  ));
  const submissionsRaw = jsonValue(
    await archive.readEntry("distribution/submissions.json", { signal }),
    "distribution/submissions.json",
  );
  if (!Array.isArray(submissionsRaw)) {
    throw new Error("ToonStudio 프로젝트 패키지의 제출 기록이 배열이 아니에요.");
  }
  const index = parseWorkspaceIndex(jsonValue(
    await archive.readEntry(`workspace/${STUDIO_PROJECT_WORKSPACE_INDEX_ENTRY}`, { signal }),
    `workspace/${STUDIO_PROJECT_WORKSPACE_INDEX_ENTRY}`,
  ));
  const documentIds = new Set(documents.map((document) => document.id));
  if (documentIds.size !== documents.length) {
    throw new Error("ToonStudio 프로젝트 패키지에 중복 문서 ID가 있어요.");
  }
  if (index.documents.some((document) => !documentIds.has(document.documentId))) {
    throw new Error("ToonStudio 원고 index가 존재하지 않는 문서를 가리켜요.");
  }

  const snapshots = new Map<string, StudioAutosavePayload>();
  for (const item of index.documents) {
    throwIfImportAborted(signal);
    if (!item.entry) continue;
    const path = `workspace/${item.entry}`;
    if (!manifestNames.has(path) || !archive.getEntry(path)) {
      throw new Error(`ToonStudio 프로젝트 패키지에 원고 스냅샷이 없어요: ${path}`);
    }
    const bytes = await archive.readEntry(path, { signal });
    const rawSnapshot = decoder.decode(bytes);
    const snapshot = parseStudioAutosave(rawSnapshot);
    if (!snapshot) {
      const futureVersion = detectFutureSnapshotVersion(rawSnapshot);
      if (futureVersion !== null) {
        throw new Error(
          `지원하지 않는 상위 버전의 ToonStudio 원고 스냅샷이에요 (파일 v${futureVersion}, 현재 지원 최대 v${SUPPORTED_SNAPSHOT_MAX_VERSION}): ${path}`,
        );
      }
      throw new Error(`ToonStudio 원고 스냅샷이 손상됐어요: ${path}`);
    }
    if (hasStudioBg3dSixPassAutosaveMarkers(snapshot)) {
      throw new Error("6패스 묶음의 본문을 포함하지 않는 .toonstudio 파일은 가져올 수 없어요. 원본 원고에서 .toonproject.zip으로 내보낸 파일을 사용해 주세요.");
    }
    snapshots.set(item.documentId, snapshot);
  }
  throwIfImportAborted(signal);
  return Object.freeze({
    project,
    documents,
    snapshots,
    autoSave: profile.autoSave !== false,
    createVersions: profile.createVersions !== false,
    accessMode: VALID_ACCESS_MODES.has(profile.accessMode as StudioAccessMode)
      ? (profile.accessMode as StudioAccessMode)
      : "owner-only",
    distributionState: VALID_DISTRIBUTION_STATES.has(profile.distributionState as StudioDistributionState)
      ? (profile.distributionState as StudioDistributionState)
      : "none",
    revision: Number.isSafeInteger(profile.revision) && Number(profile.revision) >= 0
      ? Number(profile.revision)
      : 0,
    lastExportAt: optionalIsoTimestamp(profile.lastExportAt),
    lastSubmissionAt: optionalIsoTimestamp(profile.lastSubmissionAt),
    lastPublicationAt: optionalIsoTimestamp(profile.lastPublicationAt),
    submissions: Object.freeze([...submissionsRaw]),
  });
}

export async function importStudioProjectPackage(
  file: File,
  options: StudioProjectPackageImportOptions,
): Promise<StudioProjectPackageImportResult> {
  assertImportAuthority(options);
  if (!(file instanceof File) || !file.name.trim() || file.size <= 0) {
    throw new Error("유효한 .toonstudio 프로젝트 파일을 선택해 주세요.");
  }
  const [candidate] = planStudioImport([{ name: file.name, sizeBytes: file.size, mimeType: file.type }]).items;
  if (candidate?.format !== "toonstudio" || candidate.status !== "accepted") {
    throw new Error("유효한 .toonstudio 프로젝트 파일을 선택해 주세요.");
  }
  const parsed = await parseStudioProjectPackage(file, options.signal,
    options.allowProductionOnlyProject === true && typeof options.prepareProject === "function");
  return commitStudioProjectPackage(parsed, options, file);
}

export function commitStudioLocalProjectCopy(
  project: StudioProjectLibraryEntry,
  documents: readonly StudioProjectDocumentEntry[],
  snapshots: ReadonlyMap<string, StudioAutosavePayload>,
  options: StudioProjectPackageImportOptions,
): Promise<StudioProjectPackageImportResult> {
  return commitStudioProjectPackage({
    project, documents, snapshots,
    autoSave: true, createVersions: true,
    accessMode: "owner-only", distributionState: "none",
    revision: 0, lastExportAt: null, lastSubmissionAt: null, lastPublicationAt: null,
    submissions: [],
  }, options, null);
}

async function commitStudioProjectPackage(
  parsed: ParsedProjectPackage, options: StudioProjectPackageImportOptions, file: File | null,
): Promise<StudioProjectPackageImportResult> {
  assertImportAuthority(options);
  const now = options.now ?? new Date().toISOString();
  const prefix = file ? "import" : "copy";
  const createProjectId = options.createProjectId
    ?? (() => createSecureRandomUuid("새 프로젝트 ID를 안전하게 만들 수 없어요."));
  const createDocumentId = options.createDocumentId
    ?? (() => createSecureRandomUuid("원고 가져오기 ID를 안전하게 만들 수 없어요."));
  const current = readStudioProjectLibrary(options.storage);
  let projectId = `${prefix}-${createProjectId()}`.slice(0, 160);
  for (let attempt = 0; current.projects.some((project) => project.id === projectId); attempt += 1) {
    if (attempt >= 10) throw new Error("가져온 프로젝트의 고유 ID를 만들지 못했어요.");
    projectId = `${prefix}-${createProjectId()}`.slice(0, 160);
  }

  const occupiedDocumentIds = new Set(current.projects.flatMap((project) => (
    readStudioProjectDocuments(options.storage, project.id).documents.map((document) => document.id)
  )));
  const documentIdBySource = new Map<string, string>();
  for (const sourceDocument of parsed.documents) {
    let documentId = `${prefix}-document-${createDocumentId()}`.slice(0, 160);
    for (let attempt = 0; occupiedDocumentIds.has(documentId); attempt += 1) {
      if (attempt >= 10) throw new Error("가져온 원고의 고유 ID를 만들지 못했어요.");
      documentId = `${prefix}-document-${createDocumentId()}`.slice(0, 160);
    }
    occupiedDocumentIds.add(documentId);
    documentIdBySource.set(sourceDocument.id, documentId);
  }

  const snapshots = [...documentIdBySource].flatMap(([sourceId, documentId]) => {
    const payload = parsed.snapshots.get(sourceId);
    return payload ? [{ key: studioAutosaveKey({ userId: options.authUserId, workId: documentId }), payload }] : [];
  });
  let prepared: Awaited<ReturnType<NonNullable<StudioProjectPackageImportOptions["prepareProject"]>>> | undefined;
  try {
    assertImportAuthority(options);
    prepared = await options.prepareProject?.({ projectId, sourceProject: parsed.project, documentIdBySource });
    assertImportAuthority(options);
    return await commitImportedDocumentAutosaves({
      snapshots, storage: options.storage, signal: options.signal, ports: options.autosavePorts,
      publish: () => publishImportedProjectMetadata(file, options, parsed, now, projectId, documentIdBySource),
    });
  } catch (cause) {
    try { await prepared?.rollback(); }
    catch (rollbackError) { throw new AggregateError([cause, rollbackError], "새 프로젝트 복원에 실패했고 일부 임시 저장을 정리하지 못했어요.", { cause: rollbackError }); }
    assertImportAuthority(options);
    throw new StudioProjectPackageStorageError(
      importStorageErrorMessage(cause),
      { cause },
    );
  }
}

function publishImportedProjectMetadata(
  file: File | null, options: StudioProjectPackageImportOptions, parsed: ParsedProjectPackage,
  now: string, projectId: string, documentIdBySource: ReadonlyMap<string, string>,
): StudioProjectPackageImportResult {
  assertImportAuthority(options);
  // 내구 저장을 기다린 사이 다른 탭이 추가한 프로젝트·문서에도 덮어쓰지 않는다.
  const newIds = new Set(documentIdBySource.values());
  const collides = readStudioProjectLibrary(options.storage).projects.some(project =>
    project.id === projectId || readStudioProjectDocuments(options.storage, project.id).documents.some(doc => newIds.has(doc.id)));
  if (collides || options.storage.getItem(studioProjectDocumentStorageKey(projectId)) !== null) {
    throw new Error("기존 프로젝트 또는 원고와 복원할 ID가 겹쳐요.");
  }
  const libraryBefore = options.storage.getItem(STUDIO_PROJECT_LIBRARY_STORAGE_KEY);
  const profilesBefore = options.storage.getItem(STUDIO_SAVE_PROFILE_STORAGE_KEY);
  const submissionsBefore = options.storage.getItem(STUDIO_SUBMISSION_STORAGE_KEY);
  try {
    assertImportAuthority(options);
    let project = createStudioProject(options.storage, {
      id: projectId,
      title: parsed.project.title,
      kind: parsed.project.kind as StudioProjectKind,
      templateId: parsed.project.templateId,
      description: parsed.project.description,
      primaryLocale: parsed.project.primaryLocale,
      definition: parsed.project.definition,
      createdAt: now,
    }, { target: options.target });
    if (parsed.project.status === "archived") {
      project = archiveStudioProject(options.storage, project.id, {
        at: now,
        target: options.target,
      });
    }
    // 썸네일 왕복 (C5): createStudioProject는 썸네일을 항상 null로 시작하므로
    // 패키지에 실린 값을 별도 갱신으로 되살린다. 단 blob: 같은 기기 로컬 참조는
    // 다른 기기에서 깨진 링크가 되므로(음성 해설 blob 정책과 동일) 복원하지 않는다.
    const sourceThumbnail = parsed.project.thumbnailUrl;
    if (
      typeof sourceThumbnail === "string"
      && (sourceThumbnail.startsWith("https://") || sourceThumbnail.startsWith("data:image/"))
    ) {
      updateStudioProjectThumbnailUrl(options.storage, project.id, sourceThumbnail, {
        target: options.target,
      });
    }
    const restoredDocuments = parsed.documents.map((sourceDocument) => {
      const kind = sourceDocument.kind as StudioDocumentKind;
      const allowedWorkspaces = studioDocumentWorkspaces(kind) ?? [];
      const defaultWorkspace = allowedWorkspaces.includes(sourceDocument.defaultWorkspace as StudioDocumentWorkspace)
        ? (sourceDocument.defaultWorkspace as StudioDocumentWorkspace)
        : allowedWorkspaces[0];
      let document = createStudioProjectDocument(
        options.storage,
        project.id,
        {
          id: documentIdBySource.get(sourceDocument.id),
          title: sourceDocument.title,
          kind,
          defaultWorkspace,
          width: sourceDocument.width,
          height: sourceDocument.height,
          dpi: sourceDocument.dpi,
          pageCount: sourceDocument.pageCount,
          createdAt: now,
        },
        { target: options.target },
      );
      if (sourceDocument.status === "archived") {
        document = archiveStudioProjectDocument(options.storage, project.id, document.id, {
          at: now,
          target: options.target,
        });
      } else if (sourceDocument.status === "trashed") {
        if (sourceDocument.statusBeforeTrash === "archived") {
          document = archiveStudioProjectDocument(options.storage, project.id, document.id, {
            at: now,
            target: options.target,
          });
        }
        document = trashStudioProjectDocument(options.storage, project.id, document.id, {
          at: now,
          target: options.target,
        });
      }
      return {
        sourceDocumentId: sourceDocument.id,
        document,
      };
    });
    const documents = restoredDocuments.map((restored) => restored.document);
    const opened = restoredDocuments.find((restored) => (
      restored.sourceDocumentId === parsed.project.lastOpenedDocumentId
      && restored.document.status !== "trashed"
    ))?.document
      ?? documents.find((document) => document.status === "active")
      ?? documents.find((document) => document.status !== "trashed")
      ?? null;
    if (opened) {
      markStudioProjectOpened(options.storage, project.id, opened.id, {
        at: now,
        target: options.target,
      });
    }

    ensureStudioSaveProfile(options.storage, project.id, {
      provider: "browser",
      autoSave: parsed.autoSave,
      createVersions: parsed.createVersions,
      now,
      target: options.target,
    });
    let targetRevision = parsed.revision;
    if (file) {
      upsertStudioStorageBinding(options.storage, project.id, {
        id: "local-file:imported",
        provider: "local-file",
        role: "backup",
        label: file.name,
        syncState: "pending",
      }, { now, target: options.target });
      const saved = recordStudioManualSave(options.storage, project.id, {
        now,
        target: options.target,
      });
      targetRevision = Math.max(saved.revision, parsed.revision);
      markStudioStorageBindingSynced(
        options.storage,
        project.id,
        "local-file:imported",
        {
          remotePath: file.name,
          byteLength: file.size,
          revision: targetRevision,
        },
        { now, target: options.target },
      );
    }
    // 제출 기록 왕복 (C5): 패키지에 실린 기록을 새 프로젝트 id로 재연결해 되살린다.
    const restoredSubmissions = file ? restoreStudioSubmissionsForImportedProject(
      options.storage,
      {
        sourceProjectId: parsed.project.id,
        importedProjectId: project.id,
        entries: parsed.submissions,
      },
      { now, target: options.target },
    ) : [];
    const profileState = readStudioSaveProfiles(options.storage);
    const currentProfile = profileState.profiles[project.id];
    if (currentProfile) {
      writeStudioSaveProfiles(options.storage, Object.freeze({
        schemaVersion: 1,
        profiles: Object.freeze({
          ...profileState.profiles,
          [project.id]: Object.freeze({
            ...currentProfile,
            accessMode: parsed.accessMode,
            distributionState: parsed.distributionState,
            revision: Math.max(currentProfile.revision, targetRevision),
            lastExportAt: parsed.lastExportAt ?? currentProfile.lastExportAt,
            lastSubmissionAt: parsed.lastSubmissionAt ?? currentProfile.lastSubmissionAt,
            lastPublicationAt: parsed.lastPublicationAt ?? currentProfile.lastPublicationAt,
            updatedAt: now,
          }),
        }),
        updatedAt: now,
      }), options.target);
    }
    const openedWorkspace = opened
      ? (opened.allowedWorkspaces.includes(opened.defaultWorkspace)
        ? opened.defaultWorkspace
        : opened.allowedWorkspaces[0])
      : undefined;
    return Object.freeze({
      project: readStudioProjectLibrary(options.storage).projects.find(
        (candidate) => candidate.id === project.id,
      ) ?? project,
      documents: Object.freeze(documents),
      restoredSnapshotCount: parsed.snapshots.size,
      restoredSubmissionCount: restoredSubmissions.length,
      href: opened
        ? studioProjectDocumentHref(opened, openedWorkspace)
        : `/studio/p/${encodeURIComponent(project.id)}/overview`,
    });
  } catch (cause) {
    const failures: unknown[] = [];
    try {
      options.storage.removeItem(studioProjectDocumentStorageKey(projectId));
    } catch (rollbackError) {
      failures.push(rollbackError);
    }
    const originalMetadata = [
      [STUDIO_PROJECT_LIBRARY_STORAGE_KEY, libraryBefore, writeSerializedStudioProjectLibrary],
      [STUDIO_SAVE_PROFILE_STORAGE_KEY, profilesBefore, writeSerializedStudioSaveProfiles],
      [STUDIO_SUBMISSION_STORAGE_KEY, submissionsBefore, writeSerializedStudioSubmissions],
    ] as const;
    for (const [key, original, writeOriginal] of originalMetadata) {
      try {
        if (options.storage.getItem(key) === original) continue;
        if (original === null) options.storage.removeItem(key);
        else writeOriginal(options.storage, original);
      } catch (rollbackError) {
        failures.push(rollbackError);
      }
    }
    const rollbackTarget = options.target ?? (typeof window !== "undefined" ? window : undefined);
    try {
      rollbackTarget?.dispatchEvent(
        new CustomEvent(STUDIO_SAVE_PROFILE_UPDATED_EVENT, { detail: readStudioSaveProfiles(options.storage) }),
      );
      rollbackTarget?.dispatchEvent(
        new CustomEvent(STUDIO_SUBMISSION_UPDATED_EVENT, { detail: readStudioSubmissions(options.storage) }),
      );
      rollbackTarget?.dispatchEvent(
        new CustomEvent(STUDIO_PROJECT_LIBRARY_UPDATED_EVENT, {
          detail: readStudioProjectLibrary(options.storage),
        }),
      );
      rollbackTarget?.dispatchEvent(
        new CustomEvent(STUDIO_PROJECT_DOCUMENTS_UPDATED_EVENT, {
          detail: readStudioProjectDocuments(options.storage, projectId),
        }),
      );
    } catch {
      // 이벤트 발행 실패는 원래 예외 전파를 막지 않는다.
    }
    if (failures.length) throw new AggregateError([cause, ...failures], "프로젝트 목록을 복원하지 못했어요.", { cause });
    throw cause;
  }
}
