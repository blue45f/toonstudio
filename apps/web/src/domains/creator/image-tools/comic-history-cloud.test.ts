import { beforeEach, describe, expect, it, vi } from "vitest";
import { getPersonalCloudAccessToken } from "../save-first/personal-cloud-client";
import { createPersonalCloudBackupRemote } from "../save-first/personal-cloud-backup-remote";
import { backupRemote } from "../save-first/personal-cloud-backup-test-fixtures";
import { inspectComicCloud, loadComicCloud, storeComicCloud } from "./comic-history-cloud";
import type { ComicResult } from "./comic-image-history";

const auth = vi.hoisted(() => ({ userId: "owner-a", revision: 1 }));
vi.mock("../ai/studio-comic-auth-scope", () => ({
  captureStudioComicAuthScope: () => ({ ...auth }),
  studioComicAuthScopeIsCurrent: (scope: typeof auth) => scope.userId === auth.userId && scope.revision === auth.revision,
}));
vi.mock("../save-first/personal-cloud-client", () => ({
  PERSONAL_CLOUD_PROVIDER_IDS: ["google-drive", "dropbox", "onedrive"],
  getPersonalCloudAccessToken: vi.fn(),
}));
vi.mock("../save-first/personal-cloud-backup-remote", () => ({ createPersonalCloudBackupRemote: vi.fn() }));
vi.mock("./comic-image-io", async load => ({
  ...await load<typeof import("./comic-image-io")>(),
  checkedComicImage: async () => ({ width: 1, height: 1 }),
}));

const image: ComicResult = {
  id: "one", title: "노을", createdAt: "2026-12-12T00:00:00.000Z", width: 1, height: 1,
  dataUrl: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
  provenance: { provider: "studio", action: "edited", transport: "byok" },
};
const account = { provider: "google-drive" as const, accountId: "actual-account", accountLabel: "masked@example.test" };
const active = () => true;
const store = (images = [image]) => storeComicCloud(account, "owner-a", images, new AbortController().signal, active);
const load = (code: string) => loadComicCloud(account, "owner-a", code, new AbortController().signal, active);
let h: ReturnType<typeof backupRemote>;
beforeEach(() => {
  vi.resetAllMocks();
  auth.userId = "owner-a";
  auth.revision = 1;
  h = backupRemote();
  vi.mocked(getPersonalCloudAccessToken).mockResolvedValue({
    accessToken: "fixture-only", tokenType: "Bearer", expiresAt: "2099-01-01T00:00:00.000Z", scope: [], accountLabel: account.accountLabel,
  });
  vi.mocked(createPersonalCloudBackupRemote).mockResolvedValue(h.remote);
});

describe("개인 클라우드에 보관한 그림 기록", () => {
  it("계정 확인은 파일을 전송하지 않고 두 기기에서 같은 그림을 저장해도 원본은 하나만 만든다", async () => {
    expect(await inspectComicCloud(account.provider, new AbortController().signal, active)).toEqual(account);
    expect(h.calls).toEqual([]);
    const code = await store();
    expect(code).toMatch(/^[0-9a-f]{64}$/u);
    expect(await store()).toBe(code);
    expect(h.remote.upload).toHaveBeenCalledOnce();
    expect(h.remote.download).toHaveBeenCalledTimes(2);
    const [folder, name, blob] = vi.mocked(h.remote.upload).mock.calls[0];
    expect(folder).toBe("comic-images");
    expect(name).toMatch(/^history-[0-9a-f]{64}\.toonstudio-comic-images$/u);
    expect(name).not.toContain(code);
    expect(await blob.text()).not.toMatch(/owner-a|actual-account|fixture-only|masked@example/u);
    expect(await load(" " + code.toUpperCase() + " ")).toEqual([image]);
    expect(await store([{ ...image, title: "낮" }])).not.toBe(code);
    expect(await load(code)).toEqual([image]);
  });

  it("업로드 응답 유실은 다시 쓰지 않고 원본을 재검증하며 같은 길이의 변조도 거부한다", async () => {
    const upload = vi.mocked(h.remote.upload).getMockImplementation();
    if (!upload) throw Error("저장 테스트 설정 누락");
    vi.mocked(h.remote.upload).mockImplementationOnce(async (...args) => { await upload(...args); throw Error("응답 유실"); });
    const code = await store();
    const [id, blob] = [...h.blobs][0];
    const bytes = new Uint8Array(await blob.arrayBuffer());
    bytes[1] ^= 1;
    h.blobs.set(id, new Blob([bytes]));
    await expect(load(code)).rejects.toThrow();
    await expect(store()).rejects.toThrow();
    expect(h.remote.upload).toHaveBeenCalledOnce();
  });

  it("게스트·취소·잘못된 코드·초과된 기록은 인증 요청 전에 중단한다", async () => {
    await expect(load("../bad")).rejects.toThrow();
    await expect(store(Array.from({ length: 9 }, (_, index) => ({ ...image, id: String(index) })))).rejects.toThrow();
    const controller = new AbortController();
    controller.abort();
    await expect(inspectComicCloud(account.provider, controller.signal, active)).rejects.toThrow();
    auth.userId = "";
    await expect(store()).rejects.toThrow();
    expect(getPersonalCloudAccessToken).not.toHaveBeenCalled();
  });

  it("같은 개인 드라이브도 툰스튜디오 계정이나 연결이 다르면 복원하지 않는다", async () => {
    const code = await store();
    auth.userId = "owner-b";
    await expect(load(code)).rejects.toThrow();
    await expect(loadComicCloud(account, "owner-b", code, new AbortController().signal, active)).rejects.toThrow();
    auth.userId = "owner-a";
    vi.mocked(createPersonalCloudBackupRemote).mockResolvedValue({ ...h.remote, accountId: "other" });
    await expect(store()).rejects.toThrow();
    expect(h.remote.download).toHaveBeenCalledOnce();
    expect(h.remote.upload).toHaveBeenCalledOnce();
  });

  it("인증 전환·취소·읽기 도중 연결 변경 시 저장 또는 복원 성공을 반환하지 않는다", async () => {
    vi.mocked(h.remote.find).mockImplementationOnce(async () => { auth.revision += 1; return null; });
    await expect(store()).rejects.toThrow();
    expect(h.remote.upload).not.toHaveBeenCalled();
    const code = await store();
    vi.mocked(createPersonalCloudBackupRemote).mockResolvedValueOnce(h.remote)
      .mockResolvedValueOnce({ ...h.remote, accountId: "changed" });
    await expect(load(code)).rejects.toThrow();
    let current = true;
    vi.mocked(h.remote.find).mockImplementationOnce(async () => { current = false; return [...h.files.values()][0]; });
    await expect(loadComicCloud(account, "owner-a", code, new AbortController().signal, () => current)).rejects.toThrow();
    expect(h.remote.download).toHaveBeenCalledTimes(2);
  });
});
