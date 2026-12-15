import type { StudioProjectLibraryEntry } from "../project/project-library-store";
import { loadPlotrDocument, stageNewPlotrDocument, storyDocumentIsUnsaved } from "../planning/story-beats/story-beat-device-store";
import { storyDocumentContentKey } from "../planning/story-beats/story-document-validation";
import { exportCompletedStoryColorArchive, stageCompletedStoryColorArchive } from "../planning/story-beats/story-color-archive";
import { generatedVideoProjectRepository, type GeneratedVideoProjectRepository } from "../generative/generated-video-project-storage";
import { generatedVideoProjectScopeSchema, type GeneratedVideoProjectScope, type LoadedGeneratedVideoProject } from "../generative/generated-video-project";
import { buildStudioProjectPackage } from "./studio-project-package";
import { collectStudioProjectWorkspaceSnapshots, buildStudioProjectWorkspacePackageEntries } from "./studio-project-workspace-snapshots";
import { importStudioProjectPackage, type StudioProjectPackageImportResult } from "./studio-project-package-import";
import { createDefaultStudioSaveProfile } from "./studio-save-profile";
import { readCheckedProductionBackupMetadata as sourceMetadata } from "./studio-production-backup-metadata";
import { encodeStudioProductionBackup, type DecodedStudioProductionBackup } from "./studio-production-backup-codec";
import { assertCloudBackupActive, PersonalCloudBackupError, cloudBackupText as t, invalidCloudBackup, type PersonalCloudBackupDraft } from "./personal-cloud-backup-model";

interface DeviceOptions { readonly storage: Storage; readonly signal?: AbortSignal; readonly isCurrent: () => boolean }
export interface ProductionBackupDevicePorts {
  readonly video?: GeneratedVideoProjectRepository;
  readonly loadStory?: (projectId: string) => Promise<Awaited<ReturnType<typeof loadPlotrDocument>> | null>;
  readonly storyIsUnsaved?: typeof storyDocumentIsUnsaved;
  readonly stageStory?: typeof stageNewPlotrDocument;
  readonly exportColor?: typeof exportCompletedStoryColorArchive;
  readonly stageColor?: typeof stageCompletedStoryColorArchive;
  readonly collectWorkspace?: typeof collectStudioProjectWorkspaceSnapshots;
  readonly buildPackage?: typeof buildStudioProjectPackage;
  readonly encode?: typeof encodeStudioProductionBackup;
  readonly importPackage?: typeof importStudioProjectPackage;
}
export interface PreparedStudioProductionBackup {
  readonly draft: PersonalCloudBackupDraft;
  /** 업로드 동안 수정된 원고를 오래된 백업으로 완료 표시하지 않는다. */
  readonly validateSource: () => Promise<boolean>;
}

function standaloneVideoProject(scope: GeneratedVideoProjectScope, video: LoadedGeneratedVideoProject): StudioProjectLibraryEntry {
  return { id: scope.projectId, title: t("기기 영상 편집", "Device video edit"), kind: "animation", status: "active", statusBeforeTrash: null,
    templateId: null, description: "", primaryLocale: "ko-KR", createdAt: video.savedAtIso, updatedAt: video.savedAtIso,
    lastOpenedAt: video.savedAtIso, lastOpenedDocumentId: null, thumbnailUrl: null };
}

/** 실제 저장본을 읽는다. API 키·OAuth 토큰·생성 접수 영수증 저장소는 수집하지 않는다. */
export async function prepareStudioProductionBackup(
  input: DeviceOptions & { readonly scope: GeneratedVideoProjectScope }, ports: ProductionBackupDevicePorts = {},
): Promise<PreparedStudioProductionBackup> {
  const scope = generatedVideoProjectScopeSchema.parse(input.scope);
  const active = () => assertCloudBackupActive(input.signal, input.isCurrent); active();
  const repository = ports.video ?? generatedVideoProjectRepository;
  const loadStory = ports.loadStory ?? loadPlotrDocument; const unsaved = ports.storyIsUnsaved ?? storyDocumentIsUnsaved;
  const metadata = sourceMetadata(input.storage, scope.projectId); const metadataKey = JSON.stringify(metadata);
  const video = await repository.load(scope, input.signal); active();
  if (!metadata.project && !video) throw invalidCloudBackup("백업할 기기 프로젝트를 찾지 못했어요 / no saved device project");
  if (metadata.project?.status === "trashed") throw invalidCloudBackup("휴지통 프로젝트를 먼저 복원해 주세요 / restore the trashed project first");
  let project = metadata.project;
  if (!project) { if (!video) throw invalidCloudBackup("영상 저장본 누락 / missing video save"); project = standaloneVideoProject(scope, video); }
  const story = metadata.project ? await loadStory(scope.projectId) : null; active();
  const isStoryUnsaved = () => Boolean(metadata.project) && unsaved(scope.projectId);
  if (isStoryUnsaved()) throw new PersonalCloudBackupError("conflict", t("콘티의 기기 저장이 아직 끝나지 않았어요. 저장을 마친 뒤 백업해 주세요.", "The storyboard has not finished saving to this device. Finish saving before backup."));
  const storyKey = story ? storyDocumentContentKey(story) : null;
  const colorScope = { ownerId: scope.ownerId === "local" ? null : scope.ownerId, projectId: scope.projectId };
  const exportColor = ports.exportColor ?? exportCompletedStoryColorArchive;
  const completedColor = await exportColor(colorScope, input.signal, input.isCurrent); active();
  const collect = ports.collectWorkspace ?? collectStudioProjectWorkspaceSnapshots;
  const workspaceInput = { storage: input.storage, projectId: project.id, documents: metadata.documents, authUserId: scope.ownerId === "local" ? null : scope.ownerId,
    allowGuestFallback: false, requireReadableSource: true, lastOpenedDocumentId: project.lastOpenedDocumentId };
  const snapshots = await collect(workspaceInput); active();
  const workspaceKey = JSON.stringify(snapshots.map(({ documentId, payload }) => ({ documentId, payload })));
  const defaultProfile = createDefaultStudioSaveProfile(project.id, { now: project.updatedAt });
  // 연결 주소·세션 관련 오류 문자열은 프로젝트 내용이 아니다. 복원은 새 기기의 연결을 쓴다.
  const profile = { ...(metadata.profile ?? defaultProfile), storageMode: defaultProfile.storageMode, bindings: defaultProfile.bindings };
  const basePackage = (ports.buildPackage ?? buildStudioProjectPackage)({ project, documents: metadata.documents, profile, submissions: metadata.submissions,
    additionalEntries: buildStudioProjectWorkspacePackageEntries(metadata.documents, snapshots) });
  const draft = await (ports.encode ?? encodeStudioProductionBackup)({ scope, projectTitle: project.title, basePackage, story, video, completedColor, signal: input.signal }); active();
  return { draft, validateSource: async () => {
    active();
    if (JSON.stringify(sourceMetadata(input.storage, scope.projectId)) !== metadataKey || isStoryUnsaved()) return false;
    const latestStory = metadata.project ? await loadStory(scope.projectId) : null; active();
    if ((latestStory ? storyDocumentContentKey(latestStory) : null) !== storyKey || isStoryUnsaved()) return false;
    const latestVideo = await repository.load(scope, input.signal); active();
    if (latestVideo?.revision !== video?.revision) return false;
    const latestSnapshots = await collect(workspaceInput); active();
    const latestColor = await exportColor(colorScope, input.signal, input.isCurrent); active();
    return JSON.stringify(sourceMetadata(input.storage, scope.projectId)) === metadataKey
      && JSON.stringify(latestSnapshots.map(({ documentId, payload }) => ({ documentId, payload }))) === workspaceKey
      && latestColor.contentKey === completedColor.contentKey;
  } };
}

export interface RestoredStudioProductionBackup {
  readonly result: StudioProjectPackageImportResult;
  readonly storyHref: string | null; readonly videoHref: string | null; readonly colorHref?: string | null;
}

/** 원본을 덮어쓰는 옵션은 없다. 기존 가져오기에서 확보한 새 ID에만 부가 미디어를 먼저 저장한다. */
export async function restoreStudioProductionBackup(
  decoded: DecodedStudioProductionBackup, input: DeviceOptions & { readonly ownerId: string }, ports: ProductionBackupDevicePorts = {},
): Promise<RestoredStudioProductionBackup> {
  const active = () => assertCloudBackupActive(input.signal, input.isCurrent); active();
  const repository = ports.video ?? generatedVideoProjectRepository;
  if (decoded.video && !repository.discardImport) throw invalidCloudBackup("새 영상 복원의 정리 기능을 사용할 수 없어요 / import rollback is unavailable");
  const importAuthority = () => {
    if (input.signal?.aborted || !input.isCurrent()) return false;
    sourceMetadata(input.storage, decoded.manifest.sourceScope.projectId);
    return true;
  };
  if (!importAuthority()) active();
  const result = await (ports.importPackage ?? importStudioProjectPackage)(decoded.basePackage, {
    storage: input.storage, authUserId: input.ownerId === "local" ? null : input.ownerId,
    signal: input.signal, isCurrent: importAuthority,
    allowProductionOnlyProject: decoded.story !== null || decoded.video !== null || decoded.completedColor !== undefined,
    prepareProject: async ({ projectId, sourceProject }) => {
      active();
      if (sourceProject.id !== decoded.manifest.sourceScope.projectId || sourceProject.title !== decoded.manifest.projectTitle || projectId === sourceProject.id) throw invalidCloudBackup("기본 프로젝트와 백업 범위 불일치 / base package and backup scope mismatch");
      const rollback: Array<() => Promise<void>> = [];
      const cleanup = async () => {
        const failures: unknown[] = [];
        for (const undo of [...rollback].reverse()) { try { await undo(); } catch (cause) { failures.push(cause); } }
        if (failures.length) throw new AggregateError(failures, t("새 프로젝트의 임시 복원 일부를 정리하지 못했어요. 현재 원본은 유지했어요.", "Some temporary restore data could not be cleaned up. The current originals were retained."));
      };
      try {
        if (decoded.story) {
          const staged = await (ports.stageStory ?? stageNewPlotrDocument)({ ...decoded.story, projectId }, () => !input.signal?.aborted && input.isCurrent());
          rollback.push(staged.rollback); active();
        }
        if (decoded.video) {
          const scope = generatedVideoProjectScopeSchema.parse({ ownerId: input.ownerId, projectId });
          const receipt = await repository.save(scope, decoded.video, { expectedRevision: null, signal: input.signal });
          rollback.push(async () => { if (!repository.discardImport) throw invalidCloudBackup("복원 정리 기능 / restore rollback"); await repository.discardImport(scope, receipt.revision); });
          active();
        }
        if (decoded.completedColor) {
          const scope = { ownerId: input.ownerId === "local" ? null : input.ownerId, projectId };
          const staged = await (ports.stageColor ?? stageCompletedStoryColorArchive)(scope, decoded.completedColor.manifest,
            decoded.completedColor.mediaMap, () => !input.signal?.aborted && input.isCurrent(), input.signal);
          rollback.push(staged.rollback); active();
        }
        return { rollback: cleanup };
      } catch (cause) {
        try { await cleanup(); }
        catch (cleanupError) { throw new AggregateError([cause, cleanupError], t("복원에 실패했고 임시 저장의 일부가 남아 있어요.", "Restore failed and some temporary data remain."), { cause: cleanupError }); }
        throw cause;
      }
    },
  });
  // import가 반환한 순간 새 프로젝트는 이미 공개됐다. 이후 취소를 저장 실패로 바꾸지 않는다.
  return { result, storyHref: decoded.story ? `/studio/p/${encodeURIComponent(result.project.id)}/story` : null,
    videoHref: decoded.video ? `/studio/generate?projectId=${encodeURIComponent(result.project.id)}` : null,
    ...(decoded.completedColor ? { colorHref: `/studio/p/${encodeURIComponent(result.project.id)}/story?view=episodes` } : {}) };
}
