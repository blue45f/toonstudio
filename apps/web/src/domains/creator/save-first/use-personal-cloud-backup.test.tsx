// @vitest-environment jsdom
import { act, render, renderHook, screen, waitFor, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { usePersonalCloudBackup, type PersonalCloudBackupDependencies } from "./use-personal-cloud-backup";
import { StudioPersonalCloudBackupPanel } from "./StudioPersonalCloudBackupPanel";
import { encodeStudioProductionBackup, decodeStudioProductionBackup } from "./studio-production-backup-codec";
import { uploadPersonalCloudBackup, downloadPersonalCloudBackup } from "./personal-cloud-backup-transfer";
import type { prepareStudioProductionBackup, restoreStudioProductionBackup } from "./studio-production-backup-device";
import { BACKUP_SCOPE, BACKUP_DATE, backupMetadata, backupPackage, backupStory, backupMediaPorts, backupRemote } from "./personal-cloud-backup-test-fixtures";

const auth = vi.hoisted(() => ({ owner: "owner" as string | null, revision: 1, listeners: new Set<() => void>() }));
vi.mock("@/domains/auth/public/session/auth-session-state", () => ({ getAuthUserId: () => auth.owner, getAuthSessionRevision: () => auth.revision, listeners: auth.listeners }));
beforeEach(() => { auth.owner = "owner"; auth.revision = 1; auth.listeners.clear(); localStorage.clear(); });
function deferred<T>() { let resolve: (value: T) => void = () => undefined; const promise = new Promise<T>((done) => { resolve = done; }); return { promise, resolve }; }
async function harness() {
  const ports = backupMediaPorts(); const draft = await encodeStudioProductionBackup({ scope: BACKUP_SCOPE, projectTitle: backupMetadata().title, basePackage: backupPackage(), story: backupStory(), video: null }, ports);
  const remote = backupRemote();
  const prepare = vi.fn<typeof prepareStudioProductionBackup>(async () => ({ draft, validateSource: async () => true }));
  const restored = { result: { project: { ...backupMetadata(), id: "import-new" }, documents: [], restoredSnapshotCount: 0, restoredSubmissionCount: 0, href: "/studio/p/import-new/overview" }, storyHref: "/studio/p/import-new/story", videoHref: null };
  const restore = vi.fn<typeof restoreStudioProductionBackup>(async () => restored);
  const createRemote = vi.fn(async () => remote.remote);
  const upload = vi.fn(uploadPersonalCloudBackup);
  const connections = [{ provider: "google-drive" as const, label: "Google Drive", configured: true, connected: true, reason: null,
    accountLabel: "masked", scope: [], accessTokenExpiresAt: BACKUP_DATE, updatedAt: BACKUP_DATE, lastUsedAt: null }];
  const listConnections = vi.fn(async () => connections);
  const deps: PersonalCloudBackupDependencies = {
    listConnections, createRemote, prepare, upload, restore,
    getCredential: async () => ({ accessToken: "fixture-only", tokenType: "Bearer", expiresAt: "2099-01-01T00:00:00.000Z", scope: [], accountLabel: "masked" }),
    storage: () => localStorage,
    download: (file, source, options) => downloadPersonalCloudBackup(file, source, options, (manifest, blobs, signal) => decodeStudioProductionBackup(manifest, blobs, signal, ports)),
  };
  return { draft, remote, prepare, restore, restored, createRemote, upload, listConnections, deps };
}
const options = { provider: "google-drive" as const, scope: BACKUP_SCOPE };

async function ready(result: { readonly current: ReturnType<typeof usePersonalCloudBackup> }) { await waitFor(() => expect(result.current.connection?.connected).toBe(true)); }

describe("개인 클라우드 작업의 실제 계정·프로젝트 권한", () => {
  it("영상 flush가 완료되기 전에 실제 계정이 바뀌면 React 재렌더 전에도 원본 읽기·원격 쓰기를 시작하지 않는다", async () => {
    const h = await harness(); const gate = deferred<boolean>(); const beforeBackup = vi.fn(() => gate.promise);
    const hook = renderHook(() => usePersonalCloudBackup({ ...options, beforeBackup }, h.deps)); await ready(hook.result);
    let pending: Promise<void> = Promise.resolve(); act(() => { pending = hook.result.current.backup(); });
    auth.owner = "other-account"; auth.revision += 1;
    await act(async () => { gate.resolve(true); await pending; });
    expect(h.prepare).not.toHaveBeenCalled(); expect(h.createRemote).not.toHaveBeenCalled(); expect(h.upload).not.toHaveBeenCalled(); hook.unmount();
  });
  it("세션 알림은 React commit을 기다리지 않고 대기 중인 기기·원격 작업 signal을 취소한다", async () => {
    const h = await harness(); const gate = deferred<Awaited<ReturnType<typeof prepareStudioProductionBackup>>>();
    let signal: AbortSignal | undefined;
    h.prepare.mockImplementationOnce(async (input) => { signal = input.signal; return gate.promise; });
    const hook = renderHook(() => usePersonalCloudBackup(options, h.deps)); await ready(hook.result);
    let pending: Promise<void> = Promise.resolve(); act(() => { pending = hook.result.current.backup(); });
    await waitFor(() => expect(h.prepare).toHaveBeenCalledOnce());
    act(() => { auth.owner = "other"; auth.revision += 1; for (const listener of auth.listeners) listener(); expect(signal?.aborted).toBe(true); });
    await act(async () => { gate.resolve({ draft: h.draft, validateSource: async () => true }); await pending; });
    expect(h.createRemote).not.toHaveBeenCalled(); hook.unmount();
  });
  it("프로젝트 교체·같은 계정 재로그인의 지연 결과가 새 화면으로 돌아오지 않는다", async () => {
    const h = await harness(); const gate = deferred<Awaited<ReturnType<typeof prepareStudioProductionBackup>>>(); h.prepare.mockReturnValueOnce(gate.promise);
    const hook = renderHook(({ projectId }) => usePersonalCloudBackup({ ...options, scope: { ownerId: "owner", projectId } }, h.deps), { initialProps: { projectId: BACKUP_SCOPE.projectId } });
    await ready(hook.result); let pending: Promise<void> = Promise.resolve(); act(() => { pending = hook.result.current.backup(); });
    await waitFor(() => expect(h.prepare).toHaveBeenCalledOnce());
    hook.rerender({ projectId: "other-project" });
    auth.owner = "other"; auth.revision += 1; auth.owner = "owner"; auth.revision += 1;
    await act(async () => { gate.resolve({ draft: h.draft, validateSource: async () => true }); await pending; });
    expect(h.createRemote).not.toHaveBeenCalled(); expect(h.upload).not.toHaveBeenCalled(); hook.unmount();
  });
  it("같은 scope 객체 재생성은 작업을 취소하거나 연결 조회를 반복하지 않는다", async () => {
    const h = await harness(); const hook = renderHook(({ renderCount }) => {
      void renderCount; return usePersonalCloudBackup({ ...options, scope: { ...BACKUP_SCOPE } }, h.deps);
    }, { initialProps: { renderCount: 0 } });
    await ready(hook.result); hook.rerender({ renderCount: 1 }); hook.rerender({ renderCount: 2 });
    expect(h.listConnections).toHaveBeenCalledOnce(); await act(async () => { await hook.result.current.backup(); });
    expect(hook.result.current.message).toMatch(/백업을 완료/u); expect(hook.result.current.inspection?.manifest.sourceScope).toEqual(BACKUP_SCOPE); hook.unmount();
  });
  it("실패 원문과 이전 백업 목록을 유지하며 명시 재시도하고 취소된 지연 업로드를 성공으로 표시하지 않는다", async () => {
    const h = await harness(); const hook = renderHook(() => usePersonalCloudBackup(options, h.deps)); await ready(hook.result);
    await act(async () => { await hook.result.current.backup(); }); const oldFile = hook.result.current.selectedFile;
    h.upload.mockRejectedValueOnce(new DOMException("provider quota full", "QuotaExceededError"));
    await act(async () => { await hook.result.current.backup(); }); expect(hook.result.current.error).toContain("provider quota full"); expect(hook.result.current.selectedFile).toEqual(oldFile);
    const gate = deferred<Awaited<ReturnType<typeof uploadPersonalCloudBackup>>>(); h.upload.mockReturnValueOnce(gate.promise);
    let pending: Promise<void> = Promise.resolve(); act(() => { pending = hook.result.current.backup(); }); await waitFor(() => expect(h.upload).toHaveBeenCalledTimes(3));
    act(() => { hook.result.current.cancel(); });
    const first = h.upload.mock.results[0]; if (!first || first.type !== "return") throw new Error("backup receipt missing");
    await act(async () => { gate.resolve(await first.value); await pending; });
    expect(hook.result.current.message).toMatch(/중단/u); expect(hook.result.current.busy).toBe(false); hook.unmount();
  });
  it("전송 도중 같은 표시 이름의 실제 cloud 계정이 바뀌면 manifest를 게시하지 않는다", async () => {
    const h = await harness(); h.createRemote.mockResolvedValueOnce(h.remote.remote).mockResolvedValueOnce({ ...h.remote.remote, accountId: "new-cloud-account" });
    const hook = renderHook(() => usePersonalCloudBackup(options, h.deps)); await ready(hook.result);
    await act(async () => { await hook.result.current.backup(); });
    expect(hook.result.current.error).toMatch(/계정이 바뀌었어요/u);
    expect([...h.remote.files.values()].some((file) => file.name.endsWith(".toonstudio-backup"))).toBe(false); hook.unmount();
  });
  it("프로젝트가 없는 새 기기 UI에서도 실제 원격 목록 확인 후 새 프로젝트로 복원한다", async () => {
    const h = await harness(); await uploadPersonalCloudBackup(h.draft, h.remote.remote, { validateSource: async () => true });
    render(<MemoryRouter><StudioPersonalCloudBackupPanel projects={[]} dependencies={h.deps} /></MemoryRouter>);
    const list = await screen.findByRole("button", { name: "백업 목록 새로 읽기" });
    await waitFor(() => expect((list as HTMLButtonElement).disabled).toBe(false)); fireEvent.click(list);
    const select = await screen.findByRole("combobox", { name: "복원할 백업" });
    const file = [...h.remote.files.values()].find((item) => item.name.endsWith(".toonstudio-backup")); if (!file) throw new Error("manifest missing");
    fireEvent.change(select, { target: { value: file.id } }); fireEvent.click(screen.getByRole("button", { name: "선택한 백업 내용 확인" }));
    const restore = await screen.findByRole("button", { name: "새 프로젝트로 복원" });
    await waitFor(() => expect((restore as HTMLButtonElement).disabled).toBe(false)); fireEvent.click(restore);
    expect((await screen.findByRole("link", { name: "복원한 콘티 열기" })).getAttribute("href")).toBe("/studio/p/import-new/story");
    expect(h.restore).toHaveBeenCalledWith(expect.objectContaining({ story: expect.objectContaining({ projectId: BACKUP_SCOPE.projectId }) }), expect.objectContaining({ ownerId: "owner" }));
    expect(h.prepare).not.toHaveBeenCalled();
  });
});
