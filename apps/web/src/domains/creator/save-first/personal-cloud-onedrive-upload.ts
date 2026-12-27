import type { StudioStorageBinding } from "./studio-save-profile";
import {
  ONEDRIVE_CHUNK_BYTES, PROJECT_FOLDER, PersonalCloudUploadError,
  bearer, conflict, emitProgress, encodeGraphPathSegment, jsonObject,
  numberField, projectFolderName, request, requireOk, stringField,
  type PersonalCloudUploadResult, type UploadPersonalCloudPackageInput,
} from "./personal-cloud-upload-protocol";

interface OneDriveItem {
  readonly id: string;
  readonly name: string;
  readonly eTag: string;
  readonly modifiedAt: string;
  readonly webUrl: string | null;
  readonly size: number;
  readonly isFolder: boolean;
}

function oneDriveItem(value: unknown): OneDriveItem | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  const id = stringField(row.id);
  if (!id) return null;
  return Object.freeze({
    id,
    name: stringField(row.name),
    eTag: stringField(row.eTag),
    modifiedAt: stringField(row.lastModifiedDateTime),
    webUrl: stringField(row.webUrl) || null,
    size: numberField(row.size),
    isFolder: Boolean(row.folder && typeof row.folder === "object"),
  });
}

const ONEDRIVE_FIELDS = "id,name,eTag,lastModifiedDateTime,webUrl,size,file,folder";
async function oneDriveJson(
  input: UploadPersonalCloudPackageInput,
  url: string,
  init: RequestInit = {},
  allowMissing = false,
): Promise<Record<string, unknown> | null> {
  const response = await request(input, "onedrive", url, {
    ...init,
    headers: {
      Authorization: bearer(input.credential),
      Accept: "application/json",
      ...(init.body !== undefined ? { "Content-Type": "application/json" } : {}),
      ...init.headers,
    },
  });
  if (allowMissing && response.status === 404) return null;
  await requireOk(response, "onedrive", "provider-request-failed");
  return jsonObject(response);
}

async function getOneDriveItemById(
  input: UploadPersonalCloudPackageInput,
  id: string,
): Promise<OneDriveItem | null> {
  const body = await oneDriveJson(
    input,
    `https://graph.microsoft.com/v1.0/me/drive/items/${encodeURIComponent(id)}?$select=${ONEDRIVE_FIELDS}`,
    {},
    true,
  );
  return body ? oneDriveItem(body) : null;
}
async function getOneDriveChild(
  input: UploadPersonalCloudPackageInput,
  parentId: string,
  name: string,
): Promise<OneDriveItem | null> {
  const body = await oneDriveJson(
    input,
    `https://graph.microsoft.com/v1.0/me/drive/items/${encodeURIComponent(parentId)}:/${encodeGraphPathSegment(name)}?$select=${ONEDRIVE_FIELDS}`,
    {},
    true,
  );
  return body ? oneDriveItem(body) : null;
}

async function createOneDriveFolder(
  input: UploadPersonalCloudPackageInput,
  parentId: string,
  name: string,
): Promise<OneDriveItem> {
  const response = await request(
    input,
    "onedrive",
    `https://graph.microsoft.com/v1.0/me/drive/items/${encodeURIComponent(parentId)}/children?$select=${ONEDRIVE_FIELDS}`,
    {
      method: "POST",
      headers: {
        Authorization: bearer(input.credential),
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        name,
        folder: {},
        "@microsoft.graph.conflictBehavior": "fail",
      }),
    },
  );
  if (response.status === 409) {
    const existing = await getOneDriveChild(input, parentId, name);
    if (existing?.isFolder) return existing;
    throw new PersonalCloudUploadError("conflict", "conflict-name-exists", { provider: "OneDrive", name });
  }
  await requireOk(response, "onedrive", "provider-folder-create-failed");
  const created = oneDriveItem(await jsonObject(response));
  if (!created?.isFolder) {
    throw new PersonalCloudUploadError("provider", "folder-result-unconfirmed", { provider: "OneDrive" });
  }
  return created;
}

async function ensureOneDriveProjectFolder(
  input: UploadPersonalCloudPackageInput,
): Promise<OneDriveItem> {
  const appRootBody = await oneDriveJson(
    input,
    `https://graph.microsoft.com/v1.0/me/drive/special/approot?$select=${ONEDRIVE_FIELDS}`,
  );
  const appRoot = oneDriveItem(appRootBody);
  if (!appRoot?.isFolder) {
    throw new PersonalCloudUploadError("provider", "app-folder-open-failed", { provider: "OneDrive" });
  }
  const projects = await createOneDriveFolder(input, appRoot.id, PROJECT_FOLDER);
  return createOneDriveFolder(input, projects.id, projectFolderName(input.projectId));
}

function assertOneDriveVersion(
  binding: StudioStorageBinding | null,
  remote: OneDriveItem | null,
): void {
  if (!remote) return;
  if (!binding?.remoteId) {
    conflict("conflict-same-name-exists", { provider: "OneDrive" });
  }
  if (!binding.remoteVersion || binding.remoteVersion !== remote.eTag) {
    conflict("conflict-remote-changed", { provider: "OneDrive" });
  }
}

async function createOneDriveUploadSession(
  input: UploadPersonalCloudPackageInput,
  folderId: string,
  existing: OneDriveItem | null,
): Promise<string> {
  const endpoint = existing
    ? `https://graph.microsoft.com/v1.0/me/drive/items/${encodeURIComponent(existing.id)}/createUploadSession`
    : `https://graph.microsoft.com/v1.0/me/drive/items/${encodeURIComponent(folderId)}:/${encodeGraphPathSegment(input.result.fileName)}:/createUploadSession`;
  const body = await oneDriveJson(input, endpoint, {
    method: "POST",
    body: JSON.stringify({
      item: {
        "@microsoft.graph.conflictBehavior": existing ? "replace" : "fail",
        name: input.result.fileName,
      },
      deferCommit: false,
    }),
  });
  const uploadUrl = stringField(body?.uploadUrl);
  if (!uploadUrl.startsWith("https://")) {
    throw new PersonalCloudUploadError("provider", "upload-session-url-missing", { provider: "OneDrive" });
  }
  return uploadUrl;
}

async function putOneDriveChunks(
  input: UploadPersonalCloudPackageInput,
  uploadUrl: string,
): Promise<OneDriveItem> {
  const blob = input.result.blob;
  let offset = 0;
  while (offset < blob.size) {
    const endExclusive = Math.min(blob.size, offset + ONEDRIVE_CHUNK_BYTES);
    const response = await request(input, "onedrive", uploadUrl, {
      method: "PUT",
      headers: {
        "Content-Range": `bytes ${offset}-${endExclusive - 1}/${blob.size}`,
        "Content-Type": "application/octet-stream",
      },
      body: blob.slice(offset, endExclusive),
    });
    if (response.status === 202) {
      const progress = await jsonObject(response);
      const ranges = Array.isArray(progress.nextExpectedRanges)
        ? progress.nextExpectedRanges
        : [];
      const next = typeof ranges[0] === "string"
        ? /^(\d+)-/u.exec(ranges[0])
        : null;
      offset = next ? Number(next[1]) : endExclusive;
      emitProgress(input, "uploading", offset);
      continue;
    }
    await requireOk(response, "onedrive", "provider-upload-failed");
    const file = oneDriveItem(await jsonObject(response));
    if (!file) {
      throw new PersonalCloudUploadError("provider", "upload-result-unconfirmed", { provider: "OneDrive" });
    }
    emitProgress(input, "uploading", blob.size);
    return file;
  }
  throw new PersonalCloudUploadError("provider", "project-file-empty");
}
export async function uploadOneDrive(
  input: UploadPersonalCloudPackageInput,
  contentHash: string,
): Promise<PersonalCloudUploadResult> {
  emitProgress(input, "checking", 0);
  const folder = await ensureOneDriveProjectFolder(input);
  const existing = input.binding?.remoteId
    ? await getOneDriveItemById(input, input.binding.remoteId)
    : await getOneDriveChild(input, folder.id, input.result.fileName);
  assertOneDriveVersion(input.binding, existing);
  const uploadUrl = await createOneDriveUploadSession(input, folder.id, existing);
  emitProgress(input, "uploading", 0);
  const file = await putOneDriveChunks(input, uploadUrl);
  emitProgress(input, "finalizing", input.result.blob.size);
  return Object.freeze({
    provider: "onedrive",
    remoteId: file.id,
    remotePath: `${PROJECT_FOLDER}/${projectFolderName(input.projectId)}/${file.name}`,
    remoteVersion: file.eTag,
    contentHash: `sha256:${contentHash}`,
    modifiedAt: file.modifiedAt || new Date().toISOString(),
    webUrl: file.webUrl,
    byteLength: file.size || input.result.blob.size,
  });
}
