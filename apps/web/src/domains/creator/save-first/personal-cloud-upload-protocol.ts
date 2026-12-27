import type { StudioProjectPackageResult } from "./studio-project-package";
import type { StudioStorageBinding } from "./studio-save-profile";
import type {
  PersonalCloudAccessToken,
  PersonalCloudProviderId,
} from "./personal-cloud-client";

export type { PersonalCloudProviderId };

export type PersonalCloudUploadPhase =
  | "preparing"
  | "checking"
  | "uploading"
  | "finalizing";

export interface PersonalCloudUploadProgress {
  readonly phase: PersonalCloudUploadPhase;
  readonly uploadedBytes: number;
  readonly totalBytes: number;
}

export interface PersonalCloudUploadResult {
  readonly provider: PersonalCloudProviderId;
  readonly remoteId: string;
  readonly remotePath: string;
  readonly remoteVersion: string;
  readonly contentHash: string;
  readonly modifiedAt: string;
  readonly webUrl: string | null;
  readonly byteLength: number;
}
export interface UploadPersonalCloudPackageInput {
  readonly projectId: string;
  readonly result: Pick<StudioProjectPackageResult, "blob" | "fileName">;
  readonly binding: StudioStorageBinding | null;
  readonly credential: PersonalCloudAccessToken;
  readonly fetchImpl?: typeof fetch;
  readonly signal?: AbortSignal;
  readonly onProgress?: (progress: PersonalCloudUploadProgress) => void;
}

export type PersonalCloudDetailCode =
  | "cancelled" | "response-invalid" | "unauthorized" | "network-failed" | "binding-provider-mismatch" | "content-hash-failed"
  | "provider-request-failed" | "provider-remote-version-failed" | "provider-upload-failed" | "provider-upload-session-failed" | "provider-folder-create-failed"
  | "conflict-remote-changed" | "conflict-path-occupied" | "conflict-same-name-exists" | "conflict-name-exists" | "folder-create-failed" | "folder-result-unconfirmed"
  | "upload-result-unconfirmed" | "upload-session-url-missing" | "upload-session-start-failed" | "app-folder-open-failed" | "project-file-empty";

export class PersonalCloudUploadError extends Error {
  constructor(
    readonly code: "conflict" | "unauthorized" | "provider" | "network" | "cancelled",
    readonly detailCode: PersonalCloudDetailCode,
    readonly params?: Readonly<Record<string, string>>,
    options: { readonly cause?: unknown } = {},
  ) { super(detailCode, options.cause === undefined ? undefined : { cause: options.cause }); this.name = "PersonalCloudUploadError"; }
}

export const GOOGLE_CHUNK_BYTES = 8 * 1024 * 1024;
export const DROPBOX_CHUNK_BYTES = 8 * 1024 * 1024;
export const ONEDRIVE_CHUNK_BYTES = 10 * 1024 * 1024;
export const PROJECT_FOLDER = "Projects";
export const ROOT_FOLDER = "ToonStudio";

function replaceUnsafeFileCharacters(value: string): string {
  let output = "";
  let replacing = false;
  for (const character of value) {
    const codePoint = character.codePointAt(0) ?? 0;
    const unsafe = codePoint < 32 || "\\/:*?\"<>|".includes(character);
    if (unsafe) {
      if (!replacing) output += "-";
      replacing = true;
    } else {
      output += character;
      replacing = false;
    }
  }
  return output;
}

function cleanSegment(value: string, fallback: string): string {
  const clean = replaceUnsafeFileCharacters(value.normalize("NFKC"))
    .replace(/\s+/gu, " ")
    .trim()
    .slice(0, 120);
  return clean || fallback;
}

export function projectFolderName(projectId: string): string {
  return cleanSegment(projectId, "project");
}

export function encodeGraphPathSegment(value: string): string {
  return encodeURIComponent(value).replace(/%2F/giu, "%252F");
}

export function asciiJsonHeader(value: unknown): string {
  return JSON.stringify(value).replace(/[^\x20-\x7e]/gu, (character) => {
    return character.split("").map((unit) => `\\u${unit.charCodeAt(0).toString(16).padStart(4, "0")}`).join("");
  });
}

function providerMessage(provider: PersonalCloudProviderId): string {
  if (provider === "google-drive") return "Google Drive";
  if (provider === "dropbox") return "Dropbox";
  return "OneDrive";
}
function abortError(signal?: AbortSignal): PersonalCloudUploadError | null {
  return signal?.aborted
    ? new PersonalCloudUploadError("cancelled", "cancelled")
    : null;
}

export function emitProgress(
  input: UploadPersonalCloudPackageInput,
  phase: PersonalCloudUploadPhase,
  uploadedBytes: number,
): void {
  input.onProgress?.({
    phase,
    uploadedBytes: Math.max(0, Math.min(input.result.blob.size, uploadedBytes)),
    totalBytes: input.result.blob.size,
  });
}

async function boundedText(response: Response): Promise<string> {
  const text = await response.text();
  return text.length > 16_384 ? `${text.slice(0, 16_384)}…` : text;
}

export async function jsonObject(response: Response): Promise<Record<string, unknown>> {
  const text = await boundedText(response);
  if (!text) return {};
  try {
    const parsed: unknown = JSON.parse(text);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? parsed as Record<string, unknown>
      : {};
  } catch {
    throw new PersonalCloudUploadError("provider", "response-invalid", { status: String(response.status) });
  }
}
export function stringField(value: unknown): string {
  return typeof value === "string" ? value : "";
}

export function numberField(value: unknown): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
}

export async function requireOk(
  response: Response,
  provider: PersonalCloudProviderId,
  failureDetailCode: PersonalCloudDetailCode,
): Promise<Response> {
  if (response.ok) return response;
  if (response.status === 401 || response.status === 403) {
    throw new PersonalCloudUploadError("unauthorized", "unauthorized", { provider: providerMessage(provider) });
  }
  const detail = await boundedText(response);
  // 서버 응답 detail은 번역 대상이 아닌 패스스루다(설계 §3.12) — 선행 공백을 포함해 {detail}로 싣는다.
  throw new PersonalCloudUploadError("provider", failureDetailCode, {
    provider: providerMessage(provider),
    status: String(response.status),
    detail: detail ? ` ${detail.slice(0, 240)}` : "",
  });
}

export async function sha256Hex(blob: Blob): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", await blob.arrayBuffer());
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}
export async function request(
  input: UploadPersonalCloudPackageInput,
  provider: PersonalCloudProviderId,
  url: string,
  init: RequestInit,
): Promise<Response> {
  const cancelled = abortError(input.signal);
  if (cancelled) throw cancelled;
  try {
    return await (input.fetchImpl ?? fetch)(url, {
      ...init,
      signal: input.signal,
    });
  } catch (error) {
    if (input.signal?.aborted) {
      throw new PersonalCloudUploadError("cancelled", "cancelled", undefined, { cause: error });
    }
    throw new PersonalCloudUploadError("network", "network-failed", { provider: providerMessage(provider) }, { cause: error });
  }
}

export function bearer(credential: PersonalCloudAccessToken): string {
  return `${credential.tokenType || "Bearer"} ${credential.accessToken}`;
}

export function conflict(detailCode: PersonalCloudDetailCode, params?: Readonly<Record<string, string>>): never {
  throw new PersonalCloudUploadError("conflict", detailCode, params);
}
