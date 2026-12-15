// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createStudioProject, readStudioProjectLibrary, STUDIO_PROJECT_LIBRARY_STORAGE_KEY } from "../project/project-library-store";
import { prepareStudioProductionBackup, restoreStudioProductionBackup, type ProductionBackupDevicePorts } from "./studio-production-backup-device";
import { importStudioProjectPackage } from "./studio-project-package-import";
import { importedTestPorts } from "./studio-project-package-import-test-fixture";
import { encodeStudioProductionBackup, decodeStudioProductionBackup, type DecodedStudioProductionBackup } from "./studio-production-backup-codec";
import { uploadPersonalCloudBackup } from "./personal-cloud-backup-transfer";
import { BACKUP_SCOPE, BACKUP_DATE, backupMetadata, backupStory, backupVideo, backupPackage, backupMediaPorts, backupRemote } from "./personal-cloud-backup-test-fixtures";
import type { GeneratedVideoProjectRepository } from "../generative/generated-video-project-storage";
import { readCheckedProductionBackupMetadata } from "./studio-production-backup-metadata";

beforeEach(() => { localStorage.clear(); });
async function decoded(): Promise<DecodedStudioProductionBackup> {
  const draft = await encodeStudioProductionBackup({ scope: BACKUP_SCOPE, projectTitle: backupMetadata().title, basePackage: backupPackage(), story: backupStory(), video: backupVideo() }, backupMediaPorts());
  const h = backupRemote(); const uploaded = await uploadPersonalCloudBackup(draft, h.remote, { validateSource: async () => true });
  return decodeStudioProductionBackup(uploaded.manifest, new Map(draft.parts.map((part) => [part.hash, part.blob])), undefined, backupMediaPorts());
}
function ports() {
  const saved = new Map<string, string>(); const load = vi.fn(async () => backupVideo());
  const save = vi.fn<GeneratedVideoProjectRepository["save"]>(async (scope) => { saved.set(JSON.stringify(scope), "new-revision"); return { revision: "new-revision", savedAtIso: BACKUP_DATE }; });
  const discardImport = vi.fn(async (scope: typeof BACKUP_SCOPE, revision: string) => { if (saved.get(JSON.stringify(scope)) === revision) saved.delete(JSON.stringify(scope)); });
  const repository: GeneratedVideoProjectRepository = { load, save, discardImport };
  const undo = vi.fn(async () => undefined);
  const stageStory = vi.fn(async (story: ReturnType<typeof backupStory>) => ({ document: story, rollback: undo }));
  const importPackage: typeof importStudioProjectPackage = (file, options) => importStudioProjectPackage(file, { ...options, autosavePorts: importedTestPorts(options.storage), createProjectId: () => "cloud-restored", createDocumentId: () => "cloud-document" });
  return { saved, load, save, discardImport, repository, undo, stageStory, importPackage };
}

describe("기존 workspace 가져오기와 새 제작 프로젝트 복원", () => {
  it("일반 파일 가져오기는 비어 있는 원고 목록을 허용하지 않으며 플래그만으로 우회할 수 없다", async () => {
    const input = await decoded(); const h = ports();
    await expect(h.importPackage(input.basePackage, { storage: localStorage })).rejects.toThrow(/작업 문서/u);
    await expect(h.importPackage(input.basePackage, { storage: localStorage, allowProductionOnlyProject: true })).rejects.toThrow(/작업 문서/u);
    expect(readStudioProjectLibrary(localStorage).projects).toHaveLength(0);
    expect(h.stageStory).not.toHaveBeenCalled(); expect(h.save).not.toHaveBeenCalled();
  });
  it("새 ID의 원고·영상 저장 확인 후에만 라이브러리에 공개하고 현재 프로젝트를 보존한다", async () => {
    const existing = createStudioProject(localStorage, { id: "existing", title: "현재 작업", kind: "storyboard" });
    const h = ports(); const prepareStory = h.stageStory;
    h.stageStory.mockImplementationOnce(async (story) => {
      expect(readStudioProjectLibrary(localStorage).projects.map((project) => project.id)).toEqual([existing.id]);
      return { document: story, rollback: h.undo };
    });
    const result = await restoreStudioProductionBackup(await decoded(), { ownerId: "current-owner", storage: localStorage, isCurrent: () => true }, { video: h.repository, stageStory: prepareStory, importPackage: h.importPackage });
    expect(result.result.project.id).toBe("import-cloud-restored"); expect(result.videoHref).toContain("import-cloud-restored");
    expect(h.save).toHaveBeenCalledWith({ ownerId: "current-owner", projectId: "import-cloud-restored" }, expect.objectContaining({ includeSourceAudio: true }), expect.objectContaining({ expectedRevision: null }));
    expect(h.stageStory.mock.calls[0]?.[0].projectId).toBe("import-cloud-restored");
    expect(readStudioProjectLibrary(localStorage).projects.find((project) => project.id === existing.id)).toEqual(existing);
    expect(h.undo).not.toHaveBeenCalled(); expect(h.discardImport).not.toHaveBeenCalled();
  });
  it("video quota 또는 실제 계정 변경은 새 story만 회수하고 라이브러리를 게시하지 않는다", async () => {
    createStudioProject(localStorage, { id: "existing", title: "현재 원본", kind: "storyboard" });
    const before = localStorage.getItem(STUDIO_PROJECT_LIBRARY_STORAGE_KEY); const input = await decoded();
    const h = ports(); h.save.mockRejectedValueOnce(new DOMException("OPFS quota full", "QuotaExceededError"));
    await expect(restoreStudioProductionBackup(input, { ownerId: "owner", storage: localStorage, isCurrent: () => true }, { video: h.repository, stageStory: h.stageStory, importPackage: h.importPackage })).rejects.toThrow("OPFS quota full");
    expect(h.undo).toHaveBeenCalledOnce(); expect(localStorage.getItem(STUDIO_PROJECT_LIBRARY_STORAGE_KEY)).toBe(before);
    let active = true; const second = ports();
    second.save.mockImplementationOnce(async (scope) => { second.saved.set(JSON.stringify(scope), "new-revision"); active = false; return { revision: "new-revision", savedAtIso: BACKUP_DATE }; });
    await expect(restoreStudioProductionBackup(input, { ownerId: "owner", storage: localStorage, isCurrent: () => active }, { video: second.repository, stageStory: second.stageStory, importPackage: second.importPackage })).rejects.toThrow();
    expect(second.discardImport).toHaveBeenCalledOnce(); expect(second.undo).toHaveBeenCalledOnce(); expect(second.saved.size).toBe(0);
    expect(localStorage.getItem(STUDIO_PROJECT_LIBRARY_STORAGE_KEY)).toBe(before);
  });
  it("공개가 확정된 직후 계정이 바뀌어도 완료 영수증을 취소 실패로 되돌리거나 원고를 삭제하지 않는다", async () => {
    const h = ports(); let active = true;
    const result = await restoreStudioProductionBackup(await decoded(), { ownerId: "owner", storage: localStorage, isCurrent: () => active }, {
      video: h.repository, stageStory: h.stageStory, importPackage: async (file, options) => {
        const committed = await h.importPackage(file, options); active = false; return committed;
      },
    });
    expect(result.result.project.id).toBe("import-cloud-restored"); expect(readStudioProjectLibrary(localStorage).projects).toHaveLength(1);
    expect(h.undo).not.toHaveBeenCalled(); expect(h.discardImport).not.toHaveBeenCalled();
  });
  it("기본 ZIP의 작품 범위 불일치와 손상된 현재 목록은 쓰기 전에 거절한다", async () => {
    const input = await decoded(); const h = ports();
    await expect(restoreStudioProductionBackup({ ...input, manifest: { ...input.manifest, projectTitle: "다른 작품" } }, { ownerId: "owner", storage: localStorage, isCurrent: () => true }, { video: h.repository, stageStory: h.stageStory, importPackage: h.importPackage })).rejects.toThrow();
    expect(h.stageStory).not.toHaveBeenCalled(); expect(h.save).not.toHaveBeenCalled();
    localStorage.setItem(STUDIO_PROJECT_LIBRARY_STORAGE_KEY, "corrupt user metadata");
    await expect(restoreStudioProductionBackup(input, { ownerId: "owner", storage: localStorage, isCurrent: () => true }, { video: h.repository, stageStory: h.stageStory, importPackage: h.importPackage })).rejects.toThrow(/손상/u);
    expect(localStorage.getItem(STUDIO_PROJECT_LIBRARY_STORAGE_KEY)).toBe("corrupt user metadata"); expect(h.stageStory).not.toHaveBeenCalled();
  });
  it("다른 기기에 목록이 없는 standalone 영상도 실제 저장본으로 패키징하고 전송 중 수정은 발견한다", async () => {
    const h = ports(); const storyRead = vi.fn(); const encode = vi.fn(encodeStudioProductionBackup);
    const prepared = await prepareStudioProductionBackup({ scope: BACKUP_SCOPE, storage: localStorage, isCurrent: () => true }, {
      video: h.repository, loadStory: storyRead, collectWorkspace: async () => [], encode: (input) => encode(input, backupMediaPorts()),
      exportColor: async () => ({ manifest: { schemaVersion: 1, records: [] }, assets: [], contentKey: "empty-color-fixture" }),
    });
    expect(prepared.draft.video).not.toBeNull(); expect(prepared.draft.story).toBeNull(); expect(storyRead).not.toHaveBeenCalled();
    expect(readStudioProjectLibrary(localStorage).projects).toHaveLength(0); expect(await prepared.validateSource()).toBe(true);
    h.load.mockResolvedValueOnce({ ...backupVideo(), revision: "new-edit" }); expect(await prepared.validateSource()).toBe(false);
  });
  it("기존 목록 reader가 잘못된 항목을 빈 값으로 줄여도 백업은 손상을 알려 준다", () => {
    localStorage.setItem(STUDIO_PROJECT_LIBRARY_STORAGE_KEY, JSON.stringify({ schemaVersion: 1, updatedAt: BACKUP_DATE, projects: [{ id: "damaged" }] }));
    expect(() => readCheckedProductionBackupMetadata(localStorage, "damaged")).toThrow(/읽지 못한/u);
  });
  it("준비할 때 비어 있던 콘티가 새로 저장되면 기존 백업을 완료 처리하지 않는다", async () => {
    createStudioProject(localStorage, { id: BACKUP_SCOPE.projectId, title: "원본 작품", kind: "storyboard" });
    const h = ports();
    const loadStory = vi.fn<NonNullable<ProductionBackupDevicePorts["loadStory"]>>().mockResolvedValue(null);
    let unsaved = false;
    const prepared = await prepareStudioProductionBackup({ scope: BACKUP_SCOPE, storage: localStorage, isCurrent: () => true }, {
      video: h.repository, loadStory, storyIsUnsaved: () => unsaved, collectWorkspace: async () => [],
      encode: (input) => encodeStudioProductionBackup(input, backupMediaPorts()),
      exportColor: async () => ({ manifest: { schemaVersion: 1, records: [] }, assets: [], contentKey: "empty-color-fixture" }),
    });
    expect(prepared.draft.story).toBeNull();
    expect(await prepared.validateSource()).toBe(true);
    loadStory.mockResolvedValue(backupStory());
    expect(await prepared.validateSource()).toBe(false);
    loadStory.mockResolvedValue(null);
    unsaved = true;
    expect(await prepared.validateSource()).toBe(false);
  });
  it("최초 콘티 쓰기가 진행 중인 작품은 빈 원고로 백업하지 않는다", async () => {
    createStudioProject(localStorage, { id: BACKUP_SCOPE.projectId, title: "첫 저장 대기", kind: "storyboard" });
    const h = ports();
    const encode = vi.fn(encodeStudioProductionBackup);
    await expect(prepareStudioProductionBackup({ scope: BACKUP_SCOPE, storage: localStorage, isCurrent: () => true }, {
      video: h.repository, loadStory: async () => null, storyIsUnsaved: () => true,
      encode: (input) => encode(input, backupMediaPorts()),
    })).rejects.toMatchObject({ code: "conflict" });
    expect(encode).not.toHaveBeenCalled();
  });
});
