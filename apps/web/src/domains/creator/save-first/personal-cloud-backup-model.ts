import { z } from "zod";
import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";
import { generatedVideoProjectScopeSchema } from "../generative/generated-video-project";
import { storyColorArchiveManifestSchema, type StoryColorArchiveManifest } from "../planning/story-beats/story-color-archive-model";
import { PERSONAL_CLOUD_PROVIDER_IDS } from "./personal-cloud-client";

export const cloudBackupText = (ko: string, en: string) => translateBilingualPair("studio.personalCloudBackup", ko, en);
export const PERSONAL_CLOUD_BACKUP_SUFFIX = ".toonstudio-backup";
export const PERSONAL_CLOUD_BACKUP_MIME = "application/vnd.toonstudio.backup+json";
export const PERSONAL_CLOUD_BACKUP_LIMITS = Object.freeze({
  manifestBytes: 16 * 1024 * 1024, partBytes: 520_000_000, totalBytes: 2 * 1024 * 1024 * 1024,
  assets: 4096, remoteEntries: 20_000, remotePages: 200, jsonDepth: 64,
});
const identity = z.string().min(1).max(1024).refine((value) => value.trim().length > 0);
export const backupHashSchema = z.string().regex(/^sha256:[a-f0-9]{64}$/u);
export type BackupHash = z.infer<typeof backupHashSchema>;
export const backupAssetSchema = z.object({
  hash: backupHashSchema, bytes: z.number().int().positive().max(PERSONAL_CLOUD_BACKUP_LIMITS.partBytes),
  mime: z.string().min(1).max(128),
}).strict();
export type BackupAsset = z.infer<typeof backupAssetSchema>;
export const backupRemoteFileSchema = z.object({
  id: identity, name: z.string().min(1).max(1024), version: identity,
  bytes: z.number().int().positive().max(PERSONAL_CLOUD_BACKUP_LIMITS.partBytes),
  modifiedAt: z.string().datetime(), path: z.string().max(2048),
}).strict();
export type BackupRemoteFile = z.infer<typeof backupRemoteFileSchema>;
export const backupRemoteAssetSchema = backupAssetSchema.extend({ remote: backupRemoteFileSchema }).strict()
  .refine((asset) => asset.remote.bytes === asset.bytes, "원본 파일의 크기가 원격 기록과 달라요.");
export type BackupRemoteAsset = z.infer<typeof backupRemoteAssetSchema>;

export const personalCloudBackupManifestSchema = z.object({
  format: z.literal("toonstudio-production-backup"), schemaVersion: z.literal(1),
  backupId: z.string().uuid(), createdAtIso: z.string().datetime(),
  provider: z.enum(PERSONAL_CLOUD_PROVIDER_IDS), providerAccountId: identity,
  sourceScope: generatedVideoProjectScopeSchema, projectTitle: z.string().min(1).max(1024),
  basePackageHash: backupHashSchema,
  story: z.unknown().refine((value) => value !== undefined).nullable(), video: z.unknown().refine((value) => value !== undefined).nullable(),
  completedColor: storyColorArchiveManifestSchema.optional(),
  assets: z.array(backupRemoteAssetSchema).min(1).max(PERSONAL_CLOUD_BACKUP_LIMITS.assets),
}).strict();
export type PersonalCloudBackupManifest = z.infer<typeof personalCloudBackupManifestSchema>;
export interface PersonalCloudBackupPart extends BackupAsset { readonly blob: Blob }
export interface PersonalCloudBackupDraft {
  readonly backupId: string; readonly createdAtIso: string;
  readonly sourceScope: z.infer<typeof generatedVideoProjectScopeSchema>; readonly projectTitle: string;
  readonly basePackageHash: BackupHash; readonly story: unknown | null; readonly video: unknown | null;
  readonly completedColor?: StoryColorArchiveManifest;
  readonly parts: readonly PersonalCloudBackupPart[];
}
export type PersonalCloudBackupErrorCode = "invalid" | "conflict" | "cancelled" | "unauthorized" | "provider" | "write-unverified";
export class PersonalCloudBackupError extends Error {
  constructor(readonly code: PersonalCloudBackupErrorCode, message: string, options?: ErrorOptions) {
    super(message, options); this.name = "PersonalCloudBackupError";
  }
}
export function assertCloudBackupActive(signal?: AbortSignal, isCurrent?: () => boolean): void {
  if (signal?.aborted || isCurrent?.() === false) throw new PersonalCloudBackupError("cancelled", cloudBackupText(
    "백업·복원을 중단했어요. 현재 원고는 바꾸지 않았어요.", "Backup or restore was stopped. The current document was not changed.",
  ));
}
export function invalidCloudBackup(detail: string): PersonalCloudBackupError {
  return new PersonalCloudBackupError("invalid", cloudBackupText(`백업을 검증하지 못했어요: ${detail}`, `The backup could not be verified: ${detail}`));
}
export function cloudBackupErrorMessage(cause: unknown): string {
  if (cause && typeof cause === "object") {
    try { const message: unknown = Reflect.get(cause, "message"); if (typeof message === "string" && message.trim()) return message; }
    catch { /* 실패한 오류 객체 대신 안전한 기본 안내를 쓴다. */ }
  }
  return cloudBackupText("개인 클라우드 백업·복원을 완료하지 못했어요. 원본은 유지했어요.", "Personal cloud backup or restore could not be completed. The original was retained.");
}
export async function cloudBackupHash(blob: Blob, signal?: AbortSignal): Promise<BackupHash> {
  assertCloudBackupActive(signal);
  if (blob.size <= 0 || blob.size > PERSONAL_CLOUD_BACKUP_LIMITS.partBytes) throw invalidCloudBackup("원본 파일 크기 / media size");
  const digest = await crypto.subtle.digest("SHA-256", await blob.arrayBuffer()); assertCloudBackupActive(signal);
  const value = `sha256:${Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
  return backupHashSchema.parse(value);
}
export async function verifyCloudBackupPart(asset: BackupAsset, blob: Blob, signal?: AbortSignal): Promise<void> {
  if (blob.size !== asset.bytes || await cloudBackupHash(blob, signal) !== asset.hash) throw invalidCloudBackup("원본 SHA-256 또는 크기가 달라요 / source hash or size mismatch");
}
export function parseCloudBackupManifest(input: unknown): PersonalCloudBackupManifest {
  const manifest = personalCloudBackupManifestSchema.parse(input);
  const unique = new Set(manifest.assets.map((asset) => asset.hash));
  const bytes = manifest.assets.reduce((total, asset) => total + asset.bytes, 0);
  if (unique.size !== manifest.assets.length || !unique.has(manifest.basePackageHash) || bytes > PERSONAL_CLOUD_BACKUP_LIMITS.totalBytes) throw invalidCloudBackup("중복·누락 원본 또는 2 GiB 합계 초과 / duplicate, missing, or oversized sources");
  return manifest;
}
export function cloudBackupManifestBlob(input: unknown): Blob {
  const manifest = parseCloudBackupManifest(input);
  const blob = new Blob([JSON.stringify(manifest)], { type: PERSONAL_CLOUD_BACKUP_MIME });
  if (blob.size > PERSONAL_CLOUD_BACKUP_LIMITS.manifestBytes) throw invalidCloudBackup("편집 정보가 16 MiB를 넘어요 / metadata exceed 16 MiB");
  return blob;
}
