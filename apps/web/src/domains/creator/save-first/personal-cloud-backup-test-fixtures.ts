import { vi } from "vitest";
import { createPlotrDocumentFromTemplate } from "../planning/story-beats/story-beat-device-store";
import type { PlotrDocumentState } from "../planning/story-beats/story-beat-types";
import type { StudioProjectLibraryEntry } from "../project/project-library-store";
import { defaultGeneratedVideoEdit } from "../generative/generated-video-edit";
import { emptyGeneratedVideoProject, type LoadedGeneratedVideoProject } from "../generative/generated-video-project";
import type { GeneratedVideoAudioTrack } from "../generative/generated-video-audio";
import { buildStudioProjectPackage } from "./studio-project-package";
import { buildStudioProjectWorkspacePackageEntries } from "./studio-project-workspace-snapshots";
import { createDefaultStudioSaveProfile } from "./studio-save-profile";
import type { PersonalCloudBackupRemote } from "./personal-cloud-backup-remote";
import type { BackupRemoteFile } from "./personal-cloud-backup-model";

export const BACKUP_SCOPE = { ownerId: "owner", projectId: "source-project" };
export const BACKUP_DATE = "2026-12-09T00:00:00.000Z";
export const BACKUP_PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aBTsAAAAASUVORK5CYII=";
export const BACKUP_VIDEO_SOURCE = { durationSec: 4, width: 320, height: 180, mimeType: "video/webm" as const };
export function backupMetadata(): StudioProjectLibraryEntry {
  return { id: BACKUP_SCOPE.projectId, title: "원본을 가진 작품", kind: "storyboard", status: "active", statusBeforeTrash: null, templateId: null,
    description: "복구할 사용자 원고", primaryLocale: "ko-KR", createdAt: BACKUP_DATE, updatedAt: BACKUP_DATE, lastOpenedAt: BACKUP_DATE,
    lastOpenedDocumentId: null, thumbnailUrl: null };
}
export function backupPackage() {
  const project = backupMetadata();
  return buildStudioProjectPackage({ project, documents: [], profile: createDefaultStudioSaveProfile(project.id, { now: BACKUP_DATE }),
    exportedAt: BACKUP_DATE, additionalEntries: buildStudioProjectWorkspacePackageEntries([], []) });
}
export function backupStory(): PlotrDocumentState {
  const original = createPlotrDocumentFromTemplate(BACKUP_SCOPE.projectId, "rofan"); const cut = original.cuts[0]; const asset = original.assets[0];
  if (!cut || !asset) throw new Error("콘티 fixture 없음");
  const image = { dataUrl: BACKUP_PNG, width: 1, height: 1, model: "unit-fixture", prompt: "원본 프롬프트", inputFingerprint: "source-fingerprint", createdAtIso: BACKUP_DATE };
  return { ...original, updatedAtIso: BACKUP_DATE, cuts: [{ ...cut, generatedImage: image, sourceImages: [image] }, ...original.cuts.slice(1)],
    assets: [{ ...asset, generatedImage: image, referenceImageDataUrl: BACKUP_PNG, originalVisualSnapshot: { visualNote: asset.visualNote, costumeOrMaterial: asset.costumeOrMaterial, savedAtIso: BACKUP_DATE, referenceImageDataUrl: BACKUP_PNG } }, ...original.assets.slice(1)],
    artStyle: { ...original.artStyle, referenceImages: [BACKUP_PNG] } };
}
export function backupAudio(file: Blob = new File(["fixture original audio"], "대사.wav", { type: "audio/wav" })): GeneratedVideoAudioTrack {
  return { id: "audio", name: "대사.wav", blob: file, sampleRate: 8000, channels: [new Float32Array(8000).fill(.25)], durationSec: 1,
    timelineStartSec: 1, sourceStartSec: .1, sourceEndSec: .9, volume: .5 };
}
export function backupVideo(): LoadedGeneratedVideoProject {
  const blob = new Blob([Uint8Array.from([0x1a, 0x45, 0xdf, 0xa3, 1, 2, 3])], { type: "video/webm" });
  const base = { name: "원본.webm", blob, caption: "원본 자막", source: BACKUP_VIDEO_SOURCE, edit: defaultGeneratedVideoEdit(4) };
  return { revision: "original-revision", savedAtIso: BACKUP_DATE, value: { ...emptyGeneratedVideoProject(),
    clips: [{ ...base, id: "clip", edit: { ...base.edit, endSec: 2 } }, { ...base, id: "clip-copy", edit: { ...base.edit, startSec: 2, reverse: true, speed: 2, transitionIn: "crossfade", transitionSec: .2 } }],
    audioTracks: [backupAudio()], captions: [{ id: "caption", startSec: 0, endSec: 1, text: "대사 원문" }],
    includeAudio: true, includeSourceAudio: true, sourceAudioVolumes: { clip: 0, "clip-copy": 1.5 },
    outputSettings: { mode: "preset", aspectRatio: "9:16", resolution: "1080p" } } };
}
export function backupMediaPorts() {
  return { decodeImage: vi.fn(async () => ({ width: 1, height: 1, source: {} })),
    probeVideo: vi.fn(async () => BACKUP_VIDEO_SOURCE), decodeAudio: vi.fn(async (file: File) => backupAudio(file)) };
}
export function backupRemote() {
  const files = new Map<string, BackupRemoteFile>(); const blobs = new Map<string, Blob>(); const calls: string[] = [];
  const remote: PersonalCloudBackupRemote = {
    provider: "google-drive", accountId: "actual-account", accountLabel: "masked@example.test",
    listBackups: vi.fn(async () => [...files.values()].filter((file) => file.name.endsWith(".toonstudio-backup"))),
    find: vi.fn(async (_projectId, name) => [...files.values()].find((file) => file.name === name) ?? null),
    metadata: vi.fn(async (id) => { const file = files.get(id); if (!file) throw new Error("remote missing"); return file; }),
    download: vi.fn(async (file) => { calls.push(`download:${file.name}`); const blob = blobs.get(file.id); if (!blob) throw new Error("remote bytes missing"); return blob; }),
    upload: vi.fn(async (_projectId, name, blob) => {
      calls.push(`upload:${name}`); const id = `remote-${files.size}`;
      const file = { id, name, version: "1", bytes: blob.size, modifiedAt: BACKUP_DATE, path: name }; files.set(id, file); blobs.set(id, blob); return file;
    }),
  };
  return { remote, files, blobs, calls };
}
