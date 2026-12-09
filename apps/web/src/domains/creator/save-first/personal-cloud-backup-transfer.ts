import { studioProjectPackageFileStem } from "./studio-project-package";
import { decodeStudioProductionBackup, type DecodedStudioProductionBackup } from "./studio-production-backup-codec";
import type { PersonalCloudBackupRemote } from "./personal-cloud-backup-remote";
import {
  PERSONAL_CLOUD_BACKUP_LIMITS, PERSONAL_CLOUD_BACKUP_SUFFIX, PersonalCloudBackupError,
  assertCloudBackupActive, cloudBackupHash, cloudBackupManifestBlob, cloudBackupText as t, invalidCloudBackup,
  parseCloudBackupManifest, verifyCloudBackupPart,
  type BackupRemoteAsset, type BackupRemoteFile, type PersonalCloudBackupDraft, type PersonalCloudBackupManifest,
} from "./personal-cloud-backup-model";

export interface PersonalCloudBackupProgress {
  readonly phase: "preparing" | "uploading" | "verifying" | "publishing" | "downloading" | "restoring";
  readonly completedFiles: number; readonly totalFiles: number;
}
interface TransferOptions {
  readonly signal?: AbortSignal; readonly isCurrent?: () => boolean;
  readonly onProgress?: (progress: PersonalCloudBackupProgress) => void;
}
export interface UploadedPersonalCloudBackup { readonly file: BackupRemoteFile; readonly manifest: PersonalCloudBackupManifest }

/** manifest는 마지막 파일이다. 원본 전부를 다시 내려받아 해시가 맞기 전에는 게시하지 않는다. */
export async function uploadPersonalCloudBackup(draft: PersonalCloudBackupDraft, remote: PersonalCloudBackupRemote, options: TransferOptions & {
  readonly validateSource: () => Promise<boolean>;
}): Promise<UploadedPersonalCloudBackup> {
  const active = () => assertCloudBackupActive(options.signal, options.isCurrent);
  const progress = (phase: PersonalCloudBackupProgress["phase"], completedFiles: number) => { active(); options.onProgress?.({ phase, completedFiles, totalFiles: draft.parts.length + 1 }); };
  active(); const assets: BackupRemoteAsset[] = [];
  for (const part of draft.parts) {
    active(); const name = `source-${part.hash.slice(7)}.toonstudio-source`;
    let file = await remote.find(draft.sourceScope.projectId, name); active();
    if (!file) {
      progress("uploading", assets.length);
      try { file = await remote.upload(draft.sourceScope.projectId, name, part.blob); }
      catch (cause) {
        active();
        // 응답 유실 또는 다른 기기의 동시 업로드도 이름만 믿지 않고 실제 원본을 검증한다.
        file = await remote.find(draft.sourceScope.projectId, name);
        if (!file) throw cause;
      }
    }
    progress("verifying", assets.length);
    const received = await remote.download(file); await verifyCloudBackupPart(part, received, options.signal); active();
    assets.push({ hash: part.hash, bytes: part.bytes, mime: part.mime, remote: file });
  }
  active();
  if (!await options.validateSource()) throw new PersonalCloudBackupError("conflict", t(
    "백업을 준비하는 동안 기기의 원고·영상·완료 채색이 변경됐어요. 이전 백업은 유지했어요. 저장을 마친 뒤 다시 백업해 주세요.",
    "The device document, video or completed coloring changed while preparing the backup. Previous backups were retained. Finish saving and retry.",
  ));
  active();
  const manifest = parseCloudBackupManifest({ format: "toonstudio-production-backup", schemaVersion: 1,
    backupId: draft.backupId, createdAtIso: draft.createdAtIso, provider: remote.provider, providerAccountId: remote.accountId,
    sourceScope: draft.sourceScope, projectTitle: draft.projectTitle, basePackageHash: draft.basePackageHash,
    story: draft.story, video: draft.video, ...(draft.completedColor ? { completedColor: draft.completedColor } : {}), assets });
  const blob = cloudBackupManifestBlob(manifest);
  const title = [...studioProjectPackageFileStem(draft.projectTitle)].slice(0, 32).join("");
  const stamp = draft.createdAtIso.slice(0, 19).replace(/[-:T]/gu, "");
  const name = `${title}-${stamp}-${draft.backupId}${PERSONAL_CLOUD_BACKUP_SUFFIX}`;
  progress("publishing", assets.length);
  let file: BackupRemoteFile;
  try { file = await remote.upload(draft.sourceScope.projectId, name, blob); }
  catch (cause) {
    active(); const confirmed = await remote.find(draft.sourceScope.projectId, name);
    if (!confirmed) throw cause; file = confirmed;
  }
  active();
  const received = await remote.download(file, PERSONAL_CLOUD_BACKUP_LIMITS.manifestBytes);
  if (await cloudBackupHash(received, options.signal) !== await cloudBackupHash(blob, options.signal)) throw invalidCloudBackup("업로드한 백업 목록 원문 / uploaded backup manifest bytes");
  progress("verifying", assets.length + 1); return { file, manifest };
}

export async function inspectPersonalCloudBackup(file: BackupRemoteFile, remote: PersonalCloudBackupRemote, options: TransferOptions = {}): Promise<PersonalCloudBackupManifest> {
  assertCloudBackupActive(options.signal, options.isCurrent);
  const blob = await remote.download(file, PERSONAL_CLOUD_BACKUP_LIMITS.manifestBytes);
  const manifest = parseCloudBackupManifest(JSON.parse(await blob.text()));
  if (manifest.provider !== remote.provider || manifest.providerAccountId !== remote.accountId) throw new PersonalCloudBackupError("conflict", t(
    "선택한 백업의 개인 클라우드 계정이 현재 연결과 달라요. 올바른 계정에서 다시 선택해 주세요.",
    "The selected backup belongs to a different personal cloud account. Select it from the correct connection.",
  ));
  assertCloudBackupActive(options.signal, options.isCurrent); return manifest;
}

export async function downloadPersonalCloudBackup(file: BackupRemoteFile, remote: PersonalCloudBackupRemote, options: TransferOptions = {},
  decode: typeof decodeStudioProductionBackup = decodeStudioProductionBackup,
): Promise<DecodedStudioProductionBackup> {
  const active = () => assertCloudBackupActive(options.signal, options.isCurrent);
  const manifest = await inspectPersonalCloudBackup(file, remote, options); const blobs = new Map<string, Blob>();
  for (const asset of manifest.assets) {
    active(); options.onProgress?.({ phase: "downloading", completedFiles: blobs.size, totalFiles: manifest.assets.length });
    const blob = await remote.download(asset.remote); await verifyCloudBackupPart(asset, blob, options.signal); active();
    blobs.set(asset.hash, blob.type === asset.mime ? blob : blob.slice(0, blob.size, asset.mime));
  }
  active();
  // 원본을 읽는 동안 manifest가 바뀌면 다른 버전들을 섞어 복원하지 않는다.
  const latest = await remote.metadata(file.id);
  if (latest.version !== file.version || latest.bytes !== file.bytes || latest.name !== file.name) throw new PersonalCloudBackupError("conflict", t("복원 중 백업 버전이 바뀌었어요. 목록을 다시 읽어 주세요.", "The backup version changed during restore. Refresh the list."));
  const result = await decode(manifest, blobs, options.signal); active();
  options.onProgress?.({ phase: "restoring", completedFiles: manifest.assets.length, totalFiles: manifest.assets.length });
  return result;
}
