import { readStudioProjectLibrary, STUDIO_PROJECT_LIBRARY_STORAGE_KEY } from "../project/project-library-store";
import { readStudioProjectDocuments, studioProjectDocumentStorageKey } from "../project/project-document-store";
import { readStudioSaveProfiles, STUDIO_SAVE_PROFILE_STORAGE_KEY } from "./studio-save-profile";
import { readStudioSubmissions, STUDIO_SUBMISSION_STORAGE_KEY } from "./studio-submission-store";
import { invalidCloudBackup } from "./personal-cloud-backup-model";

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? Object.fromEntries(Object.entries(value)) : null;
}
function rawState(storage: Storage, key: string): Record<string, unknown> | null {
  const raw = storage.getItem(key); if (raw === null) return null;
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch { throw invalidCloudBackup("기기 프로젝트 목록 원문 손상 / damaged device project metadata"); }
  const value = record(parsed);
  if (!value || value.schemaVersion !== 1) throw invalidCloudBackup("기기 프로젝트 목록 형식 / device project metadata format");
  return value;
}
function checkList(value: unknown, items: readonly { readonly id: string }[]): void {
  if (!Array.isArray(value) || value.length !== items.length) throw invalidCloudBackup("읽지 못한 프로젝트·원고 항목 / unreadable project or document entry");
  const ids = value.map((item) => record(item)?.id);
  if (ids.some((id) => typeof id !== "string") || new Set(ids).size !== ids.length || items.some((item) => !ids.includes(item.id))) throw invalidCloudBackup("프로젝트·원고 ID 형식 / project or document identity");
}

/** 구형 목록 reader의 빈 값 폴백을 백업·복원 성공으로 오해하지 않도록 원문 존재도 확인한다. */
export function readCheckedProductionBackupMetadata(storage: Storage, projectId: string) {
  const libraryRaw = rawState(storage, STUDIO_PROJECT_LIBRARY_STORAGE_KEY); const library = readStudioProjectLibrary(storage);
  if (libraryRaw) checkList(libraryRaw.projects, library.projects);
  const project = library.projects.find((item) => item.id === projectId) ?? null;
  const documentRaw = rawState(storage, studioProjectDocumentStorageKey(projectId)); const allDocuments = readStudioProjectDocuments(storage, projectId).documents;
  if (documentRaw) {
    if (documentRaw.projectId !== projectId) throw invalidCloudBackup("원고 목록의 프로젝트 범위 / document project scope");
    checkList(documentRaw.documents, allDocuments);
    if (!project && allDocuments.length) throw invalidCloudBackup("기존 원고의 프로젝트 목록 누락 / missing project metadata for existing documents");
  }
  const profileRaw = rawState(storage, STUDIO_SAVE_PROFILE_STORAGE_KEY); const profiles = readStudioSaveProfiles(storage).profiles;
  if (profileRaw) {
    const rawProfiles = record(profileRaw.profiles);
    if (!rawProfiles || Object.keys(rawProfiles).length !== Object.keys(profiles).length || Object.entries(rawProfiles).some(([id, value]) => record(value)?.projectId !== id || !profiles[id])) throw invalidCloudBackup("읽지 못한 저장 정책 / unreadable storage preferences");
  }
  const submissionRaw = rawState(storage, STUDIO_SUBMISSION_STORAGE_KEY); const allSubmissions = readStudioSubmissions(storage).submissions;
  if (submissionRaw) checkList(submissionRaw.submissions, allSubmissions);
  return { project, documents: allDocuments, profile: profiles[projectId] ?? null, submissions: allSubmissions.filter((item) => item.projectId === projectId) };
}
