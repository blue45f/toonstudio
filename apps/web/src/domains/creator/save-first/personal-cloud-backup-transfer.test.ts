// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { encodeStudioProductionBackup } from "./studio-production-backup-codec";
import { uploadPersonalCloudBackup, downloadPersonalCloudBackup, inspectPersonalCloudBackup } from "./personal-cloud-backup-transfer";
import { BACKUP_SCOPE, backupPackage, backupStory, backupMediaPorts, backupRemote } from "./personal-cloud-backup-test-fixtures";

async function draft() { return encodeStudioProductionBackup({ scope: BACKUP_SCOPE, projectTitle: "원본을 가진 작품", basePackage: backupPackage(), story: backupStory(), video: null }, backupMediaPorts()); }

describe("개인 클라우드 manifest 마지막 게시와 버전 보호", () => {
  it("모든 원본의 실제 다운로드 해시를 확인한 후에만 manifest를 게시하고 재시도는 원본을 재사용한다", async () => {
    const data = await draft(); const h = backupRemote(); const validateSource = vi.fn(async () => true);
    const result = await uploadPersonalCloudBackup(data, h.remote, { validateSource });
    expect(h.calls.slice(0, 4).map((call) => call.split(":")[0])).toEqual(["upload", "download", "upload", "download"]);
    expect(h.calls[4]).toMatch(/^upload:.*\.toonstudio-backup$/u); expect(h.calls[5]).toMatch(/^download:.*\.toonstudio-backup$/u);
    expect(validateSource).toHaveBeenCalledOnce(); expect(result.manifest.assets).toHaveLength(2);
    const before = vi.mocked(h.remote.upload).mock.calls.length;
    await uploadPersonalCloudBackup({ ...data, backupId: crypto.randomUUID() }, h.remote, { validateSource });
    expect(vi.mocked(h.remote.upload).mock.calls.length - before).toBe(1);
    expect(h.files.size).toBe(4); // 중복 원본 없이 manifest 두 개
  });
  it("업로드 응답 유실은 같은 이름을 read-only 재조회하고 실제 바이트를 검증하며 POST를 중복하지 않는다", async () => {
    const h = backupRemote(); const upload = vi.mocked(h.remote.upload).getMockImplementation();
    if (!upload) throw new Error("업로드 시험 구현이 없어요.");
    vi.spyOn(h.remote, "upload").mockImplementationOnce(async (...args) => { await upload(...args); throw new Error("response lost"); });
    await uploadPersonalCloudBackup(await draft(), h.remote, { validateSource: async () => true });
    expect(vi.mocked(h.remote.upload).mock.calls).toHaveLength(3); expect(h.files.size).toBe(3);
  });
  it("원본 readback 손상·기기 수정·취소에서는 manifest를 완료로 게시하지 않는다", async () => {
    const h = backupRemote(); const data = await draft();
    vi.spyOn(h.remote, "download").mockResolvedValueOnce(new Blob(["wrong original"]));
    await expect(uploadPersonalCloudBackup(data, h.remote, { validateSource: async () => true })).rejects.toThrow();
    expect([...h.files.values()].some((file) => file.name.endsWith(".toonstudio-backup"))).toBe(false);
    const other = backupRemote();
    await expect(uploadPersonalCloudBackup(data, other.remote, { validateSource: async () => false })).rejects.toMatchObject({ code: "conflict" });
    expect([...other.files.values()].every((file) => file.name.endsWith(".toonstudio-source"))).toBe(true);
    const controller = new AbortController(); controller.abort();
    await expect(uploadPersonalCloudBackup(data, other.remote, { signal: controller.signal, validateSource: async () => true })).rejects.toMatchObject({ code: "cancelled" });
  });
  it("선택한 실제 cloud 계정과 다른 백업은 내려받거나 복원하지 않는다", async () => {
    const h = backupRemote(); const result = await uploadPersonalCloudBackup(await draft(), h.remote, { validateSource: async () => true });
    const before = vi.mocked(h.remote.download).mock.calls.length;
    await expect(inspectPersonalCloudBackup(result.file, { ...h.remote, accountId: "different-account" })).rejects.toMatchObject({ code: "conflict" });
    expect(vi.mocked(h.remote.download).mock.calls.length - before).toBe(1); // manifest만 읽고 원본은 요청하지 않는다.
  });
  it("다운로드 중 바뀐 manifest 버전·새 범위를 발견하면 해독·기기 쓰기 전 중단한다", async () => {
    const h = backupRemote(); const result = await uploadPersonalCloudBackup(await draft(), h.remote, { validateSource: async () => true });
    vi.spyOn(h.remote, "metadata").mockResolvedValueOnce({ ...result.file, version: "2" });
    await expect(downloadPersonalCloudBackup(result.file, h.remote)).rejects.toMatchObject({ code: "conflict" });
    let active = true; const read = vi.mocked(h.remote.download).getMockImplementation();
    if (!read) throw new Error("다운로드 시험 구현이 없어요.");
    vi.spyOn(h.remote, "download").mockImplementationOnce(async (file) => { const blob = await read(file); active = false; return blob; });
    await expect(downloadPersonalCloudBackup(result.file, h.remote, { isCurrent: () => active })).rejects.toMatchObject({ code: "cancelled" });
  });
  it("변경된 manifest 쓰기 readback은 성공으로 반환하지 않는다", async () => {
    const h = backupRemote(); const read = vi.mocked(h.remote.download).getMockImplementation();
    if (!read) throw new Error("다운로드 시험 구현이 없어요.");
    vi.spyOn(h.remote, "download").mockImplementation(async (file) => file.name.endsWith(".toonstudio-backup") ? new Blob(["altered manifest"]) : read(file));
    await expect(uploadPersonalCloudBackup(await draft(), h.remote, { validateSource: async () => true })).rejects.toThrow(/manifest|목록/u);
  });
});
