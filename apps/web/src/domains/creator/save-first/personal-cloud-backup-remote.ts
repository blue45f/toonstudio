import type { PersonalCloudAccessToken, PersonalCloudProviderId } from "./personal-cloud-client";
import { PersonalCloudUploadError, projectFolderName, uploadPersonalCloudProjectPackage } from "./personal-cloud-upload";
import {
  PERSONAL_CLOUD_BACKUP_LIMITS, PERSONAL_CLOUD_BACKUP_SUFFIX, PersonalCloudBackupError, assertCloudBackupActive,
  backupRemoteFileSchema, cloudBackupText as t, invalidCloudBackup, type BackupRemoteFile,
} from "./personal-cloud-backup-model";

// 공급자 원문 계약: Drive files.get/list, Dropbox download/list_folder, Graph driveItem-get-content.
// https://developers.google.com/workspace/drive/api/reference/rest/v3/files/get
// https://docs.dropboxapi.com/dropbox-api/api-reference/user-endpoints/files/download
// https://learn.microsoft.com/en-us/graph/api/driveitem-get-content?view=graph-rest-1.0
export interface PersonalCloudBackupRemote {
  readonly provider: PersonalCloudProviderId; readonly accountId: string; readonly accountLabel: string;
  listBackups(): Promise<readonly BackupRemoteFile[]>;
  find(projectId: string, name: string): Promise<BackupRemoteFile | null>;
  metadata(id: string): Promise<BackupRemoteFile>;
  download(expected: BackupRemoteFile, maxBytes?: number): Promise<Blob>;
  upload(projectId: string, name: string, blob: Blob): Promise<BackupRemoteFile>;
}
interface RemoteOptions { readonly signal?: AbortSignal; readonly fetchImpl?: typeof fetch; readonly isCurrent?: () => boolean }
type Row = Record<string, unknown>;
function row(value: unknown): Row { if (!value || typeof value !== "object" || Array.isArray(value)) throw invalidCloudBackup("공급자 응답 / provider response"); return Object.fromEntries(Object.entries(value)); }
function text(value: unknown): string { return typeof value === "string" ? value : ""; }
function rows(value: unknown): readonly Row[] { if (!Array.isArray(value)) throw invalidCloudBackup("공급자 목록 / provider listing"); return value.map(row); }
function queryText(value: string): string { return value.replaceAll("\\", "\\\\").replaceAll("'", "\\'"); }
function asciiHeader(value: unknown): string { return JSON.stringify(value).replace(/[^\x20-\x7e]/gu, (character) => character.split("").map((unit) => `\\u${unit.charCodeAt(0).toString(16).padStart(4, "0")}`).join("")); }
function sameVersion(expected: BackupRemoteFile, current: BackupRemoteFile): void {
  if (expected.id !== current.id || expected.version !== current.version || expected.bytes !== current.bytes || expected.name !== current.name) throw new PersonalCloudBackupError("conflict", t(
    "원격 파일이 선택한 버전과 달라요. 현재 원고를 바꾸지 않았어요. 목록을 새로 읽고 다시 선택해 주세요.",
    "The remote file changed after selection. The current document was not changed. Refresh the list and select it again.",
  ));
}
function graphNext(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string" || value.length > 16_384) throw invalidCloudBackup("목록 페이지 주소 / listing page URL");
  const url = new URL(value);
  if (url.origin !== "https://graph.microsoft.com" || !url.pathname.startsWith("/v1.0/") || url.username || url.password) throw invalidCloudBackup("목록 페이지 주소 / listing page URL");
  return url.href;
}
function graphDownloadUrl(value: unknown): string {
  if (typeof value !== "string" || value.length > 16_384) throw invalidCloudBackup("다운로드 주소 / download URL");
  const url = new URL(value);
  const domains = ["1drv.com", "storage.live.com", "onedrive.live.com", "sharepoint.com", "sharepoint-df.com"];
  if (url.protocol !== "https:" || url.username || url.password || !domains.some((domain) => url.hostname === domain || url.hostname.endsWith(`.${domain}`))) throw invalidCloudBackup("다운로드 주소 / download URL");
  return url.href;
}

function assertBackupUploadTarget(provider: PersonalCloudProviderId, input: Parameters<typeof fetch>[0], init?: RequestInit): void {
  const target = new URL(typeof input === "string" || input instanceof URL ? String(input) : input.url);
  const apiOrigins = provider === "google-drive" ? ["https://www.googleapis.com"]
    : provider === "dropbox" ? ["https://api.dropboxapi.com", "https://content.dropboxapi.com"] : ["https://graph.microsoft.com"];
  const api = apiOrigins.includes(target.origin);
  // Graph uploadSession은 사전 인증된 주소다. API Bearer를 이 주소로 전달하지 않는다.
  // https://learn.microsoft.com/en-us/graph/api/driveitem-createuploadsession
  const session = provider === "onedrive" && ["1drv.com", "sharepoint.com", "sharepoint-df.com"].some(domain => target.hostname === domain || target.hostname.endsWith(`.${domain}`));
  const headers = new Headers(init?.headers ?? (typeof input === "string" || input instanceof URL ? undefined : input.headers));
  if (target.protocol !== "https:" || target.username || target.password || target.port || target.hash || (!api && !session)
    || (!api && headers.has("Authorization"))) throw invalidCloudBackup("백업 업로드 요청 대상 또는 인증 범위 / backup upload target or credential scope");
}

function googleResumeReply(response: Response, sentHeaders: Headers): Response {
  const sent = /^bytes (\d+)-(\d+)\/(\d+)$/u.exec(sentHeaders.get("Content-Range") ?? "");
  const start = Number(sent?.[1]); const end = Number(sent?.[2]); const total = Number(sent?.[3]);
  const fail = () => new PersonalCloudBackupError("write-unverified", t(
    "Drive 중간 업로드 응답의 Range·상태 헤더를 확인하지 못했어요. 완료로 표시하지 않았어요. 연결 권한을 확인하고 다시 시도해 주세요.",
    "The Drive upload Range or status header could not be verified. The backup was not marked complete. Check the connection permissions and retry.",
  ));
  if (!sent || ![start, end, total].every(Number.isSafeInteger) || start < 0 || start > end || end >= total) throw fail();
  const override = response.headers.get("X-HTTP-Status-Code-Override");
  if (override === "308") {
    const received = /^bytes=0-(\d+)$/u.exec(response.headers.get("Range") ?? ""); const receivedEnd = Number(received?.[1]);
    if (response.status !== 200 || !received || !Number.isSafeInteger(receivedEnd) || receivedEnd < start || receivedEnd > end || receivedEnd >= total - 1) throw fail();
    // 네트워크 redirect가 아니다. 검증한 누적 수신 범위를 기존 uploader의 재개 응답으로 변환한다.
    return new Response(null, { status: 308, headers: { Range: `bytes=0-${receivedEnd}` } });
  }
  if (override !== null || response.status === 308 || (response.ok && (end !== total - 1 || ![200, 201].includes(response.status)))) throw fail();
  return response;
}

export async function createPersonalCloudBackupRemote(provider: PersonalCloudProviderId, credential: PersonalCloudAccessToken, options: RemoteOptions = {}): Promise<PersonalCloudBackupRemote> {
  const { signal, isCurrent } = options; const active = () => assertCloudBackupActive(signal, isCurrent);
  const fetcher = options.fetchImpl ?? fetch;
  const authorization = `${credential.tokenType || "Bearer"} ${credential.accessToken}`;
  if (!credential.accessToken || !Number.isFinite(Date.parse(credential.expiresAt)) || Date.parse(credential.expiresAt) <= Date.now()) throw new PersonalCloudBackupError("unauthorized", t("개인 클라우드 접근 권한을 새로 확인해 주세요.", "Refresh access to your personal cloud."));

  async function request(url: string, init: RequestInit = {}, authorize = true): Promise<Response> {
    active();
    const target = new URL(url);
    if (authorize && !["https://www.googleapis.com", "https://openidconnect.googleapis.com", "https://api.dropboxapi.com", "https://content.dropboxapi.com", "https://graph.microsoft.com"].includes(target.origin)) throw invalidCloudBackup("인증 요청 대상 / credential request target");
    try {
      const response = await fetcher(url, { ...init, credentials: "omit", signal, headers: { ...(authorize ? { Authorization: authorization } : {}), ...init.headers } });
      active();
      if (response.status === 401 || response.status === 403) throw new PersonalCloudBackupError("unauthorized", t("개인 클라우드 권한이 만료됐거나 이 파일에 접근할 수 없어요. 연결을 확인해 주세요.", "Personal cloud access expired or this file is unavailable. Check the connection."));
      return response;
    } catch (cause) {
      active();
      if (cause instanceof PersonalCloudBackupError) throw cause;
      throw new PersonalCloudBackupError("provider", t("개인 클라우드 통신에 실패했어요. 기존 백업과 현재 원고를 유지했어요.", "The personal cloud request failed. Existing backups and the current document were retained."), { cause });
    }
  }
  async function boundedBlob(response: Response, limit: number): Promise<Blob> {
    active();
    if (!response.ok) throw new PersonalCloudBackupError("provider", t(`개인 클라우드 요청에 실패했어요 (${response.status}).`, `The personal cloud request failed (${response.status}).`));
    const length = response.headers.get("Content-Length");
    if (length !== null && (!/^\d+$/u.test(length) || Number(length) > limit)) throw invalidCloudBackup("다운로드 용량 한도 / download size limit");
    const reader = response.body?.getReader(); if (!reader) throw invalidCloudBackup("다운로드 본문 누락 / missing download body");
    const chunks: ArrayBuffer[] = []; let size = 0;
    try {
      for (;;) {
        active(); const next = await reader.read(); active(); if (next.done) break;
        size += next.value.byteLength;
        if (size > limit) throw invalidCloudBackup("다운로드 용량 한도 / download size limit");
        chunks.push(next.value.slice().buffer);
      }
    } catch (cause) { await reader.cancel().catch(() => undefined); throw cause; }
    finally { reader.releaseLock(); }
    return new Blob(chunks);
  }
  async function json(url: string, init: RequestInit = {}, missing = false): Promise<Row | null> {
    const response = await request(url, { ...init, headers: { Accept: "application/json", ...(init.body !== undefined ? { "Content-Type": "application/json" } : {}), ...init.headers } });
    if (missing && response.status === 404) return null;
    if (missing && provider === "dropbox" && response.status === 409) {
      const detail = await boundedBlob(new Response(response.body, { status: 200 }), 512 * 1024);
      const body = row(JSON.parse(await detail.text()));
      if (text(body.error_summary).startsWith("path/not_found")) return null;
      throw new PersonalCloudBackupError("provider", t("Dropbox 원본 경로를 확인하지 못했어요.", "The Dropbox source path could not be checked."));
    }
    return row(JSON.parse(await (await boundedBlob(response, 2 * 1024 * 1024)).text()));
  }
  const dropbox = (endpoint: string, body: unknown, missing = false) => json(`https://api.dropboxapi.com/2/${endpoint}`, { method: "POST", body: JSON.stringify(body) }, missing);
  const googleFields = "id,name,version,size,modifiedTime,trashed";
  const graphFields = "id,name,eTag,size,lastModifiedDateTime,file,folder,@microsoft.graph.downloadUrl";
  const google = (body: Row): BackupRemoteFile => {
    if (body.trashed === true) throw invalidCloudBackup("삭제된 원격 파일 / trashed remote file");
    return backupRemoteFileSchema.parse({ id: body.id, name: body.name, version: body.version, bytes: Number(body.size), modifiedAt: body.modifiedTime, path: text(body.name) });
  };
  const dropboxFile = (body: Row): BackupRemoteFile => {
    if (body[".tag"] !== "file") throw invalidCloudBackup("원격 파일 형식 / remote file type");
    return backupRemoteFileSchema.parse({ id: body.id, name: body.name, version: body.rev, bytes: body.size, modifiedAt: body.server_modified, path: text(body.path_display) || text(body.path_lower) });
  };
  const graph = (body: Row): BackupRemoteFile => {
    if (!body.file || body.folder) throw invalidCloudBackup("원격 파일 형식 / remote file type");
    return backupRemoteFileSchema.parse({ id: body.id, name: body.name, version: body.eTag, bytes: body.size, modifiedAt: body.lastModifiedDateTime, path: text(body.name) });
  };
  const accountBody = provider === "google-drive" ? await json("https://openidconnect.googleapis.com/v1/userinfo")
    : provider === "dropbox" ? await dropbox("users/get_current_account", null) : await json("https://graph.microsoft.com/v1.0/me?$select=id");
  const accountId = text(accountBody?.[provider === "google-drive" ? "sub" : provider === "dropbox" ? "account_id" : "id"]);
  if (!accountId || accountId.length > 1024) throw invalidCloudBackup("개인 클라우드 계정 ID / personal cloud account ID");

  let graphRoot: string | null = null;
  async function rootId(): Promise<string> {
    if (graphRoot) return graphRoot;
    const body = await json("https://graph.microsoft.com/v1.0/me/drive/special/approot?$select=id,folder");
    if (!body?.folder || !text(body.id)) throw invalidCloudBackup("OneDrive 앱 폴더 / OneDrive app folder");
    graphRoot = text(body.id); return graphRoot;
  }
  function pageBudget(count: number, seen: Set<string>, cursor: string): void {
    if (count > PERSONAL_CLOUD_BACKUP_LIMITS.remoteEntries || seen.size >= PERSONAL_CLOUD_BACKUP_LIMITS.remotePages || seen.has(cursor)) throw invalidCloudBackup("원격 목록 한도 또는 반복 페이지 / remote listing limit or repeated page");
    seen.add(cursor); active();
  }
  async function googleFiles(q: string): Promise<readonly BackupRemoteFile[]> {
    const output: BackupRemoteFile[] = []; const seen = new Set<string>(); let page = "";
    do {
      pageBudget(output.length, seen, page);
      const query = new URLSearchParams({ q: `trashed=false and (${q})`, spaces: "drive", pageSize: "1000", fields: `nextPageToken,incompleteSearch,files(${googleFields})`, ...(page ? { pageToken: page } : {}) });
      const body = await json(`https://www.googleapis.com/drive/v3/files?${query}`); if (!body) throw invalidCloudBackup("Drive 목록 / Drive listing");
      if (body.incompleteSearch === true || (body.nextPageToken !== undefined && typeof body.nextPageToken !== "string")) throw invalidCloudBackup("불완전한 Drive 목록 / incomplete Drive listing");
      output.push(...rows(body.files).map(google)); page = text(body.nextPageToken);
      if (output.length > PERSONAL_CLOUD_BACKUP_LIMITS.remoteEntries) throw invalidCloudBackup("원격 목록 한도 / remote listing limit");
    } while (page);
    return output;
  }
  async function graphChildren(id: string, budget: { pages: number; entries: number }): Promise<readonly Row[]> {
    const output: Row[] = []; const seen = new Set<string>();
    let next: string | null = `https://graph.microsoft.com/v1.0/me/drive/items/${encodeURIComponent(id)}/children?$select=${graphFields}&$top=200`;
    while (next) {
      pageBudget(output.length, seen, next);
      if (++budget.pages > PERSONAL_CLOUD_BACKUP_LIMITS.remotePages) throw invalidCloudBackup("원격 페이지 한도 / remote page limit");
      const body = await json(next); if (!body) throw invalidCloudBackup("OneDrive 목록 / OneDrive listing");
      const entries = rows(body.value); budget.entries += entries.length;
      if (budget.entries > PERSONAL_CLOUD_BACKUP_LIMITS.remoteEntries) throw invalidCloudBackup("원격 목록 한도 / remote listing limit");
      output.push(...entries); next = graphNext(body["@odata.nextLink"]);
    }
    return output;
  }
  async function metadataBody(id: string): Promise<Row> {
    const body = provider === "google-drive" ? await json(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}?fields=${googleFields}`)
      : provider === "dropbox" ? await dropbox("files/get_metadata", { path: id, include_deleted: false })
        : await json(`https://graph.microsoft.com/v1.0/me/drive/items/${encodeURIComponent(id)}?$select=${graphFields}`);
    if (!body || body.id !== id) throw invalidCloudBackup("원격 파일 ID 불일치 또는 누락 / missing or mismatched remote file ID"); return body;
  }
  const fileFrom = (body: Row) => provider === "google-drive" ? google(body) : provider === "dropbox" ? dropboxFile(body) : graph(body);
  const metadata = async (id: string) => fileFrom(await metadataBody(id));
  async function find(projectId: string, name: string): Promise<BackupRemoteFile | null> {
    if (provider === "google-drive") {
      const files = await googleFiles(`name='${queryText(name)}'`);
      if (files.length > 1 && !/^source-[a-f0-9]{64}\.toonstudio-source$/u.test(name)) throw new PersonalCloudBackupError("conflict", t("같은 이름의 원격 파일이 여러 개예요. 파일을 확인해 주세요.", "Multiple remote files have this name. Review the files."));
      // 불변 원본의 동시 업로드 사본은 하나를 선택하되 호출자가 실제 SHA를 다시 검증한다.
      return [...files].sort((left, right) => left.id.localeCompare(right.id))[0] ?? null;
    }
    if (provider === "dropbox") {
      const body = await dropbox("files/get_metadata", { path: `/ToonStudio/Projects/${projectFolderName(projectId)}/${name}`, include_deleted: false }, true);
      return body ? dropboxFile(body) : null;
    }
    const path = ["Projects", projectFolderName(projectId), name].map(encodeURIComponent).join("/");
    const body = await json(`https://graph.microsoft.com/v1.0/me/drive/items/${encodeURIComponent(await rootId())}:/${path}?$select=${graphFields}`, {}, true);
    return body ? graph(body) : null;
  }
  async function listBackups(): Promise<readonly BackupRemoteFile[]> {
    active(); let result: BackupRemoteFile[];
    if (provider === "google-drive") result = [...await googleFiles(`name contains '${PERSONAL_CLOUD_BACKUP_SUFFIX}'`)];
    else if (provider === "dropbox") {
      result = []; const seen = new Set<string>(); let cursor = ""; let count = 0;
      for (;;) {
        pageBudget(count, seen, cursor);
        const body = cursor ? await dropbox("files/list_folder/continue", { cursor }) : await dropbox("files/list_folder", { path: "/ToonStudio/Projects", recursive: true, include_deleted: false, include_mounted_folders: false, limit: 2000 }, true);
        if (!body) break;
        const entries = rows(body.entries); count += entries.length;
        if (count > PERSONAL_CLOUD_BACKUP_LIMITS.remoteEntries) throw invalidCloudBackup("원격 목록 한도 / remote listing limit");
        result.push(...entries.filter((entry) => entry[".tag"] === "file" && text(entry.name).endsWith(PERSONAL_CLOUD_BACKUP_SUFFIX)).map(dropboxFile));
        if (typeof body.has_more !== "boolean") throw invalidCloudBackup("Dropbox 페이지 응답 / Dropbox page response");
        if (!body.has_more) break;
        cursor = text(body.cursor); if (!cursor) throw invalidCloudBackup("Dropbox 다음 페이지 / Dropbox next page");
      }
    } else {
      result = []; const projects = await json(`https://graph.microsoft.com/v1.0/me/drive/items/${encodeURIComponent(await rootId())}:/Projects?$select=id,folder`, {}, true);
      if (projects) {
        if (!projects.folder || !text(projects.id)) throw invalidCloudBackup("OneDrive Projects 폴더 / OneDrive Projects folder");
        const budget = { pages: 0, entries: 0 };
        for (const folder of await graphChildren(text(projects.id), budget)) {
          if (!folder.folder) continue;
          if (!text(folder.id)) throw invalidCloudBackup("원격 폴더 ID / remote folder ID");
          const files = await graphChildren(text(folder.id), budget);
          result.push(...files.filter((item) => item.file && text(item.name).endsWith(PERSONAL_CLOUD_BACKUP_SUFFIX)).map(graph));
        }
      }
    }
    const unique = new Map<string, BackupRemoteFile>();
    for (const file of result.filter((entry) => entry.name.endsWith(PERSONAL_CLOUD_BACKUP_SUFFIX))) {
      const previous = unique.get(file.id); if (previous) sameVersion(previous, file); unique.set(file.id, file);
    }
    active(); return [...unique.values()].sort((left, right) => right.modifiedAt.localeCompare(left.modifiedAt) || left.id.localeCompare(right.id));
  }
  async function download(expected: BackupRemoteFile, maxBytes = PERSONAL_CLOUD_BACKUP_LIMITS.partBytes): Promise<Blob> {
    if (!Number.isSafeInteger(maxBytes) || maxBytes <= 0 || expected.bytes > maxBytes) throw invalidCloudBackup("다운로드 용량 한도 / download size limit");
    const body = await metadataBody(expected.id); sameVersion(expected, fileFrom(body)); let response: Response;
    if (provider === "google-drive") response = await request(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(expected.id)}?alt=media`);
    else if (provider === "dropbox") response = await request("https://content.dropboxapi.com/2/files/download", { method: "POST", headers: { "Dropbox-API-Arg": asciiHeader({ path: expected.id, rev: expected.version }) } });
    else response = await request(graphDownloadUrl(body["@microsoft.graph.downloadUrl"]), {}, false);
    const blob = await boundedBlob(response, Math.min(expected.bytes, maxBytes));
    if (blob.size !== expected.bytes) throw invalidCloudBackup("다운로드 크기 불일치 / download size mismatch");
    sameVersion(expected, await metadata(expected.id)); active(); return blob;
  }
  async function upload(projectId: string, name: string, blob: Blob): Promise<BackupRemoteFile> {
    active();
    if (!name || name.length > 240 || /[\\/]/u.test(name) || [...name].some((character) => character.charCodeAt(0) < 32) || !blob.size || blob.size > PERSONAL_CLOUD_BACKUP_LIMITS.partBytes) throw invalidCloudBackup("업로드 파일 / upload file");
    // 이전 백업·파일을 덮어쓰지 않는다. 동명 원본은 호출자가 실제 해시를 검증해 재사용한다.
    if (await find(projectId, name)) throw new PersonalCloudBackupError("conflict", t("원격 파일 이름이 이미 있어요. 기존 파일을 덮어쓰지 않았어요.", "The remote filename already exists. The existing file was not overwritten."));
    const uploaded = await uploadPersonalCloudProjectPackage(provider, { projectId, result: { blob, fileName: name }, binding: null, credential,
      signal, fetchImpl: async (url, init) => {
        active(); assertBackupUploadTarget(provider, url, init);
        const headers = new Headers(init?.headers); const googleChunk = provider === "google-drive" && init?.method === "PUT";
        // Google 공식 API client의 재개 규약. HTTP 308 대신 200+override를 받아 redirect:error를 유지한다.
        // https://chromium.googlesource.com/external/github.com/google/google-api-go-client/+/refs/tags/v0.191.0/internal/gensupport/resumable.go
        if (googleChunk) headers.set("X-GUploader-No-308", "yes");
        const response = await fetcher(url, { ...init, headers, credentials: "omit", redirect: "error", referrerPolicy: "no-referrer" }); active();
        if (!googleChunk) return response;
        const result = googleResumeReply(response, headers);
        // 정상 중간 응답을 cancel하면 Chromium이 업로드를 ERR_ABORTED로 기록한다. 작은 본문만 끝까지 읽는다.
        if (result !== response && response.body) { await boundedBlob(response, 64 * 1024); active(); }
        return result;
      } }).catch((cause: unknown) => {
      active();
      // 공통 uploader가 감싼 백업 검증 오류는 원래의 가시적 안내를 보존한다.
      if (cause instanceof PersonalCloudUploadError && cause.cause instanceof PersonalCloudBackupError) throw cause.cause;
      throw cause;
    });
    active(); const confirmed = await metadata(uploaded.remoteId);
    if (confirmed.name !== name || confirmed.bytes !== blob.size || !uploaded.remoteVersion || confirmed.version !== uploaded.remoteVersion) throw new PersonalCloudBackupError("write-unverified", t("업로드 결과를 다시 확인하지 못했어요. 완료된 백업으로 표시하지 않았어요.", "The upload could not be verified. It was not marked as a completed backup."));
    return confirmed;
  }
  active(); return { provider, accountId, accountLabel: credential.accountLabel, listBackups, find, metadata, download, upload };
}
