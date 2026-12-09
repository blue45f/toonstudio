// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { uploadPersonalCloudProjectPackage } from "./personal-cloud-upload";
import { createPersonalCloudBackupRemote } from "./personal-cloud-backup-remote";
import type { PersonalCloudAccessToken, PersonalCloudProviderId } from "./personal-cloud-client";
import { BACKUP_DATE } from "./personal-cloud-backup-test-fixtures";

const credential: PersonalCloudAccessToken = { accessToken: "fixture-only", tokenType: "Bearer", expiresAt: "2099-01-01T00:00:00.000Z", scope: [], accountLabel: "masked" };
const response = (body: unknown) => new Response(JSON.stringify(body), { headers: { "Content-Type": "application/json" } });
const googleFile = { id: "file", name: "작품.toonstudio-backup", version: "17", size: "3", modifiedTime: BACKUP_DATE, trashed: false };
const invalidResumeReplies: readonly { name: string; status?: number; headers: Record<string, string> }[] = [
  { name: "Range 비노출", headers: { "X-HTTP-Status-Code-Override": "308" } },
  { name: "override 비노출", headers: { Range: "bytes=0-8388607" } },
  { name: "비정상 override", headers: { "X-HTTP-Status-Code-Override": "307", Range: "bytes=0-8388607" } },
  { name: "보내지 않은 바이트 수신 주장", headers: { "X-HTTP-Status-Code-Override": "308", Range: "bytes=0-8388608" } },
  { name: "비정상 Range", headers: { "X-HTTP-Status-Code-Override": "308", Range: "bytes=0-0x10" } },
  { name: "공식 override 없는 raw 308", status: 308, headers: { Range: "bytes=0-8388607" } },
];

function uploadProtocol(provider: PersonalCloudProviderId, sessionUrl: string, size = 3) {
  const name = "original.toonstudio-source";
  const file = provider === "google-drive" ? { ...googleFile, name, size: String(size) }
    : { id: "file", name, eTag: "17", size, lastModifiedDateTime: BACKUP_DATE, file: {} };
  const mock = vi.fn<typeof fetch>(async (request, init) => {
    const url = new URL(String(request)); const method = init?.method ?? "GET";
    if (url.origin === "https://openidconnect.googleapis.com") return response({ sub: "actual" });
    if (url.origin === "https://graph.microsoft.com" && url.pathname === "/v1.0/me") return response({ id: "actual" });
    if (method === "PUT") return response(file);
    if (provider === "google-drive") {
      if (method === "POST" && url.pathname.startsWith("/upload/drive/")) return new Response(null, { headers: { Location: sessionUrl } });
      if (url.pathname === "/drive/v3/files") return response({ files: url.searchParams.get("q")?.includes("mimeType=") ? [{ id: "folder", name: "folder" }] : [] });
      if (url.pathname === "/drive/v3/files/file") return response(file);
    } else {
      if (url.pathname.endsWith("/approot")) return response({ id: "root", name: "app", folder: {} });
      if (method === "POST" && url.pathname.endsWith("/children")) return response({ id: "folder", name: "folder", folder: {} });
      if (method === "POST" && url.pathname.endsWith("/createUploadSession")) return response({ uploadUrl: sessionUrl });
      if (url.pathname.includes(":/")) return new Response(null, { status: 404 });
      if (url.pathname.endsWith("/items/file")) return response(file);
    }
    throw new Error("Unexpected upload protocol fixture: " + method + " " + url.pathname);
  });
  return { mock, name };
}

describe("공식 개인 클라우드 읽기 경로와 권한", () => {
  it.each([200, 201])("Drive 8MiB 초과 원본은 no-308·Range 확인 뒤 다음 바이트를 보내고 마지막 %i metadata를 별도 조회한다", async (finalStatus) => {
    const chunk = 8 * 1024 * 1024; const blob = new Blob([new Uint8Array(chunk + 3).fill(71)]);
    const h = uploadProtocol("google-drive", "https://www.googleapis.com/upload/drive/v3/files?upload_id=fixture", blob.size);
    const original = h.mock.getMockImplementation(); if (!original) throw new Error("HTTP fixture 누락");
    let puts = 0; const sent: string[] = [];
    h.mock.mockImplementation(async (url, init) => {
      if (init?.method === "PUT") {
        const headers = new Headers(init.headers); expect(headers.get("X-GUploader-No-308")).toBe("yes"); expect(init.redirect).toBe("error");
        sent.push(headers.get("Content-Range") ?? "");
        if (++puts === 1) return new Response(null, { status: 200, headers: { "X-HTTP-Status-Code-Override": "308", Range: `bytes=0-${chunk - 1}` } });
        const final = await original(url, init);
        return new Response(await final.text(), { status: finalStatus, headers: final.headers });
      }
      return original(url, init);
    });
    const remote = await createPersonalCloudBackupRemote("google-drive", credential, { fetchImpl: h.mock });
    expect(await remote.upload("project", h.name, blob)).toMatchObject({ id: "file", version: "17", bytes: blob.size });
    expect(sent).toEqual([`bytes 0-${chunk - 1}/${blob.size}`, `bytes ${chunk}-${blob.size - 1}/${blob.size}`]);
    expect(String(h.mock.mock.calls.at(-1)?.[0])).toContain("/drive/v3/files/file?fields=");
  });
  it.each(invalidResumeReplies)("Drive $name 상태는 다음 chunk나 완료 metadata로 진행하지 않는다", async ({ headers, status }) => {
    const blob = new Blob([new Uint8Array(8 * 1024 * 1024 + 3)]);
    const h = uploadProtocol("google-drive", "https://www.googleapis.com/upload/drive/v3/files?upload_id=fixture", blob.size);
    const original = h.mock.getMockImplementation(); if (!original) throw new Error("HTTP fixture 누락");
    h.mock.mockImplementation(async (url, init) => init?.method === "PUT" ? new Response(null, { status: status ?? 200, headers }) : original(url, init));
    const remote = await createPersonalCloudBackupRemote("google-drive", credential, { fetchImpl: h.mock });
    await expect(remote.upload("project", h.name, blob)).rejects.toThrow(/Range/u);
    expect(h.mock.mock.calls.filter(([, init]) => init?.method === "PUT")).toHaveLength(1);
    expect(h.mock.mock.calls.some(([url]) => String(url).includes("/drive/v3/files/file?fields="))).toBe(false);
  });
  it("Drive가 이전 Range를 반복하면 중복 chunk를 무한 전송하거나 완료 처리하지 않는다", async () => {
    const blob = new Blob([new Uint8Array(8 * 1024 * 1024 + 3)]);
    const h = uploadProtocol("google-drive", "https://www.googleapis.com/upload/drive/v3/files?upload_id=fixture", blob.size);
    const original = h.mock.getMockImplementation(); if (!original) throw new Error("HTTP fixture 누락");
    h.mock.mockImplementation(async (url, init) => init?.method === "PUT" ? new Response(null, { status: 200, headers: { "X-HTTP-Status-Code-Override": "308", Range: "bytes=0-8388607" } }) : original(url, init));
    const remote = await createPersonalCloudBackupRemote("google-drive", credential, { fetchImpl: h.mock });
    await expect(remote.upload("project", h.name, blob)).rejects.toThrow(/Range/u);
    expect(h.mock.mock.calls.filter(([, init]) => init?.method === "PUT")).toHaveLength(2);
  });
  it("Drive 중간 응답 본문이 64KiB를 넘으면 읽기 한도에서 멈추고 다음 원본 조각을 보내지 않는다", async () => {
    const blob = new Blob([new Uint8Array(8 * 1024 * 1024 + 3)]);
    const h = uploadProtocol("google-drive", "https://www.googleapis.com/upload/drive/v3/files?upload_id=fixture", blob.size);
    const original = h.mock.getMockImplementation(); if (!original) throw new Error("HTTP fixture 누락");
    h.mock.mockImplementation(async (url, init) => init?.method === "PUT"
      ? new Response(new Uint8Array(64 * 1024 + 1), { headers: { "X-HTTP-Status-Code-Override": "308", Range: "bytes=0-8388607" } })
      : original(url, init));
    const remote = await createPersonalCloudBackupRemote("google-drive", credential, { fetchImpl: h.mock });
    await expect(remote.upload("project", h.name, blob)).rejects.toThrow(/download size limit|용량 한도/u);
    expect(h.mock.mock.calls.filter(([, init]) => init?.method === "PUT")).toHaveLength(1);
    expect(h.mock.mock.calls.some(([url]) => String(url).includes("/drive/v3/files/file?fields="))).toBe(false);
  });
  it.each(["google-drive", "onedrive"] as const)("%s의 임의 업로드 세션 주소에는 원본 바이트를 전송하지 않는다", async (provider) => {
    const h = uploadProtocol(provider, "https://attacker.example/originals");
    const remote = await createPersonalCloudBackupRemote(provider, credential, { fetchImpl: h.mock });
    await expect(remote.upload("project", h.name, new Blob(["abc"]))).rejects.toThrow();
    expect(h.mock.mock.calls.some(([url]) => String(url).includes("attacker.example"))).toBe(false);
    expect(h.mock.mock.calls.some(([, init]) => init?.method === "PUT")).toBe(false);
  });
  it.each([
    ["google-drive", "https://www.googleapis.com/upload/drive/v3/files?upload_id=fixture"],
    ["onedrive", "https://sn3302.up.1drv.com/up/fixture"],
  ] as const)("%s의 공식 세션은 redirect를 금지하고 OAuth 없이 원본을 전송한다", async (provider, sessionUrl) => {
    const h = uploadProtocol(provider, sessionUrl);
    const remote = await createPersonalCloudBackupRemote(provider, credential, { fetchImpl: h.mock });
    const result = await remote.upload("project", h.name, new Blob(["abc"]));
    expect(result.id).toBe("file");
    const sent = h.mock.mock.calls.find(([, init]) => init?.method === "PUT");
    expect(sent?.[0]).toBe(sessionUrl); expect(sent?.[1]).toMatchObject({ redirect: "error", credentials: "omit", referrerPolicy: "no-referrer" });
    expect(new Headers(sent?.[1]?.headers).has("Authorization")).toBe(false);
  });
  it("Dropbox의 한글·이모지 이름도 ASCII API header를 통과한 뒤 원문과 같고 add 모드만 사용한다", async () => {
    const fileName = "그림😀.toonstudio-backup"; const expectedPath = `/ToonStudio/Projects/project/${fileName}`;
    const mock = vi.fn<typeof fetch>(async (request, init) => {
      const url = String(request);
      if (url.endsWith("/files/create_folder_v2")) return response({ metadata: { ".tag": "folder" } });
      if (url.endsWith("/files/get_metadata")) return new Response(JSON.stringify({ error_summary: "path/not_found/" }), { status: 409 });
      if (url.endsWith("/files/upload")) {
        const argument: unknown = JSON.parse(new Headers(init?.headers).get("Dropbox-API-Arg") ?? "null");
        expect(argument).toMatchObject({ path: expectedPath, mode: { ".tag": "add" }, strict_conflict: true, autorename: false });
        return response({ ".tag": "file", id: "id:uploaded", path_display: expectedPath, rev: "1", content_hash: "provider-hash", server_modified: BACKUP_DATE, size: 3 });
      }
      throw new Error("unexpected fixture request");
    });
    const result = await uploadPersonalCloudProjectPackage("dropbox", { projectId: "project", result: { blob: new Blob(["abc"]), fileName }, binding: null, credential, fetchImpl: mock });
    expect(result.remotePath).toBe(expectedPath);
  });
  it("Drive의 실제 profile ID와 목록을 사용하고 파일을 읽기 전후 동일 version을 확인한다", async () => {
    const mock = vi.fn<typeof fetch>().mockResolvedValueOnce(response({ sub: "actual-google-account" }))
      .mockResolvedValueOnce(response({ files: [googleFile] })).mockResolvedValueOnce(response(googleFile))
      .mockResolvedValueOnce(new Response("abc")).mockResolvedValueOnce(response(googleFile));
    const remote = await createPersonalCloudBackupRemote("google-drive", credential, { fetchImpl: mock });
    expect(remote.accountId).toBe("actual-google-account"); expect(remote.accountId).not.toBe(credential.accountLabel);
    const [file] = await remote.listBackups(); if (!file) throw new Error("file missing");
    expect(await (await remote.download(file)).text()).toBe("abc"); expect(mock).toHaveBeenCalledTimes(5);
    expect(String(mock.mock.calls[3]?.[0])).toContain("alt=media");
  });
  it("Drive 다운로드 후 version 변경은 완료로 바꾸지 않는다", async () => {
    const mock = vi.fn<typeof fetch>().mockResolvedValueOnce(response({ sub: "account" })).mockResolvedValueOnce(response(googleFile))
      .mockResolvedValueOnce(new Response("abc")).mockResolvedValueOnce(response({ ...googleFile, version: "18" }));
    const remote = await createPersonalCloudBackupRemote("google-drive", credential, { fetchImpl: mock });
    await expect(remote.download({ id: "file", name: googleFile.name, version: "17", bytes: 3, modifiedAt: BACKUP_DATE, path: googleFile.name })).rejects.toMatchObject({ code: "conflict" });
  });
  it("Dropbox는 실제 account_id·원본 rev로 읽으며 다른 계정의 표시 이름을 식별자로 쓰지 않는다", async () => {
    const file = { ".tag": "file", id: "id:dropbox", name: "backup.toonstudio-backup", rev: "rev-1", size: 3, server_modified: BACKUP_DATE, path_display: "/ToonStudio/Projects/p/backup.toonstudio-backup" };
    const mock = vi.fn<typeof fetch>().mockResolvedValueOnce(response({ account_id: "dbid:actual" }))
      .mockResolvedValueOnce(response({ entries: [file], cursor: "last", has_more: false }))
      .mockResolvedValueOnce(response(file)).mockResolvedValueOnce(new Response("abc")).mockResolvedValueOnce(response(file));
    const remote = await createPersonalCloudBackupRemote("dropbox", credential, { fetchImpl: mock }); const [entry] = await remote.listBackups();
    if (!entry) throw new Error("missing file"); await remote.download(entry);
    expect(remote.accountId).toBe("dbid:actual"); const request = mock.mock.calls[3];
    expect(new Headers(request?.[1]?.headers).get("Dropbox-API-Arg")).toBe(JSON.stringify({ path: file.id, rev: file.rev }));
  });
  it("OneDrive preauthenticated 다운로드에는 OAuth Authorization을 보내거나 URL을 보관하지 않는다", async () => {
    const file = { id: "item", name: "backup.toonstudio-backup", eTag: "etag", size: 3, lastModifiedDateTime: BACKUP_DATE, file: {}, "@microsoft.graph.downloadUrl": "https://public.example.1drv.com/content?temporary=fixture" };
    const mock = vi.fn<typeof fetch>().mockResolvedValueOnce(response({ id: "actual-microsoft" })).mockResolvedValueOnce(response(file))
      .mockResolvedValueOnce(new Response("abc")).mockResolvedValueOnce(response(file));
    const remote = await createPersonalCloudBackupRemote("onedrive", credential, { fetchImpl: mock });
    const expected = { id: "item", name: file.name, version: "etag", bytes: 3, modifiedAt: BACKUP_DATE, path: file.name };
    await remote.download(expected); const download = mock.mock.calls[2];
    expect(new Headers(download?.[1]?.headers).has("Authorization")).toBe(false);
    expect(JSON.stringify(expected)).not.toContain("temporary"); expect(remote.accountId).toBe("actual-microsoft");
  });
  it("허용되지 않은 download URL·다른 ID 응답·취소된 권한은 파일 요청 전에 거절한다", async () => {
    const file = { id: "item", name: "backup", eTag: "etag", size: 3, lastModifiedDateTime: BACKUP_DATE, file: {}, "@microsoft.graph.downloadUrl": "https://attacker.test/content" };
    const mock = vi.fn<typeof fetch>().mockResolvedValueOnce(response({ id: "account" })).mockResolvedValueOnce(response(file));
    const remote = await createPersonalCloudBackupRemote("onedrive", credential, { fetchImpl: mock });
    await expect(remote.download({ id: "item", name: file.name, version: "etag", bytes: 3, modifiedAt: BACKUP_DATE, path: file.name })).rejects.toThrow();
    expect(mock).toHaveBeenCalledTimes(2);
    mock.mockResolvedValueOnce(response({ ...file, id: "someone-else" })); await expect(remote.metadata("item")).rejects.toThrow(/ID/u);
    const blocked = vi.fn<typeof fetch>();
    await expect(createPersonalCloudBackupRemote("google-drive", credential, { fetchImpl: blocked, isCurrent: () => false })).rejects.toMatchObject({ code: "cancelled" });
    expect(blocked).not.toHaveBeenCalled();
  });
});
