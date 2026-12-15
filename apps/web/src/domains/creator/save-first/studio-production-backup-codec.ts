import type { PlotrDocumentState } from "../planning/story-beats/story-beat-types";
import { storyImageTrashSnapshotDocument } from "../planning/story-beats/story-image-trash";
import { isStoryRasterDataUrl } from "../planning/story-beats/story-image-model";
import { decodeStoryOriginalRaster } from "../planning/story-beats/story-source-archive";
import { decodeStoryImage } from "../planning/story-beats/story-image-raster";
import { storyColorArchiveManifestSchema, storyColorArchiveRefs, type StoryColorArchiveManifest } from "../planning/story-beats/story-color-archive-model";
import { validateCompletedStoryColorArchive, type exportCompletedStoryColorArchive } from "../planning/story-beats/story-color-archive";
import { parseStoredGeneratedVideoProject, snapshotGeneratedVideoProject, type GeneratedVideoProject, type GeneratedVideoProjectScope, type LoadedGeneratedVideoProject, type StoredGeneratedVideoProject } from "../generative/generated-video-project";
import { normalizeGeneratedVideoOutput } from "../generative/generated-video-output";
import { probeGeneratedVideo } from "../generative/generated-video-media";
import { readGeneratedVideoAudio } from "../generative/generated-video-audio";
import type { StudioProjectPackageResult } from "./studio-project-package";
import {
  PERSONAL_CLOUD_BACKUP_LIMITS, assertCloudBackupActive, backupHashSchema, cloudBackupHash, invalidCloudBackup,
  parseCloudBackupManifest, verifyCloudBackupPart,
  type BackupHash, type PersonalCloudBackupDraft, type PersonalCloudBackupManifest, type PersonalCloudBackupPart,
} from "./personal-cloud-backup-model";

type Json = null | boolean | number | string | Json[] | { readonly [key: string]: Json };
export interface MediaReadPorts {
  readonly decodeImage?: typeof decodeStoryImage;
  readonly probeVideo?: typeof probeGeneratedVideo;
  readonly decodeAudio?: typeof readGeneratedVideoAudio;
}
interface SourceImage { readonly dataUrl: string; readonly width?: number; readonly height?: number }

function storyImages(document: PlotrDocumentState): readonly SourceImage[] {
  return [
    ...document.cuts.flatMap((cut) => [...(cut.generatedImage ? [cut.generatedImage] : []), ...(cut.sourceImages ?? [])]),
    ...document.assets.flatMap((asset) => [...(asset.generatedImage ? [asset.generatedImage] : []),
      ...(asset.referenceImageDataUrl ? [{ dataUrl: asset.referenceImageDataUrl }] : []),
      ...(asset.originalVisualSnapshot?.referenceImageDataUrl ? [{ dataUrl: asset.originalVisualSnapshot.referenceImageDataUrl }] : [])]),
    ...[document.artStyle, ...document.customStylePresets].flatMap((style) => (style.referenceImages ?? []).map((dataUrl) => ({ dataUrl }))),
  ];
}

async function validateStoryImages(document: PlotrDocumentState, ports: MediaReadPorts, signal?: AbortSignal): Promise<void> {
  const decoded = new Map<string, { width: number; height: number }>();
  for (const image of storyImages(document)) {
    assertCloudBackupActive(signal);
    if (!isStoryRasterDataUrl(image.dataUrl)) throw invalidCloudBackup("외부 이미지 링크 대신 PNG·JPEG·WebP 원본을 첨부해 주세요 / attach the original raster instead of an external image link");
    let size = decoded.get(image.dataUrl);
    if (!size) { size = await (ports.decodeImage ?? decodeStoryImage)(image.dataUrl, signal); decoded.set(image.dataUrl, size); }
    if (image.width !== undefined && (size.width !== image.width || size.height !== image.height)) throw invalidCloudBackup("이미지 실제 크기와 생성 기록이 달라요 / image dimensions do not match their record");
  }
}

function mapJson(value: unknown, replace: (value: string) => Json, depth = 0): Json {
  if (depth > PERSONAL_CLOUD_BACKUP_LIMITS.jsonDepth) throw invalidCloudBackup("JSON 중첩 한도 / JSON depth limit");
  if (typeof value === "string") return replace(value);
  if (value === null || typeof value === "boolean") return value;
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (Array.isArray(value)) return value.map((item) => mapJson(item, replace, depth + 1));
  if (value && typeof value === "object") {
    if ("$backupMedia" in value) throw invalidCloudBackup("예약된 원본 참조 키 / reserved media key");
    return Object.fromEntries(Object.entries(value).filter(([, child]) => child !== undefined).map(([key, child]) => [key, mapJson(child, replace, depth + 1)]));
  }
  throw invalidCloudBackup("지원하지 않는 편집 정보 / unsupported editing metadata");
}

function hydrateJson(value: unknown, images: ReadonlyMap<string, string>, used: Set<string>, depth = 0): Json {
  if (depth > PERSONAL_CLOUD_BACKUP_LIMITS.jsonDepth) throw invalidCloudBackup("JSON 중첩 한도 / JSON depth limit");
  if (value === null || typeof value === "string" || typeof value === "boolean") return value;
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (Array.isArray(value)) return value.map((item) => hydrateJson(item, images, used, depth + 1));
  if (value && typeof value === "object") {
    if ("$backupMedia" in value) {
      if (Object.keys(value).length !== 1) throw invalidCloudBackup("원본 참조 구조 / media reference structure");
      const hash = backupHashSchema.parse(value.$backupMedia); const image = images.get(hash);
      if (!image) throw invalidCloudBackup("누락된 이미지 원본 / missing original image");
      used.add(hash); return image;
    }
    return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, hydrateJson(child, images, used, depth + 1)]));
  }
  throw invalidCloudBackup("지원하지 않는 편집 정보 / unsupported editing metadata");
}

function storyMediaHashes(value: unknown, hashes = new Set<string>(), depth = 0): ReadonlySet<string> {
  if (depth > PERSONAL_CLOUD_BACKUP_LIMITS.jsonDepth) throw invalidCloudBackup("JSON 중첩 한도 / JSON depth limit");
  if (Array.isArray(value)) for (const child of value) storyMediaHashes(child, hashes, depth + 1);
  else if (value && typeof value === "object") {
    if ("$backupMedia" in value) {
      if (Object.keys(value).length !== 1) throw invalidCloudBackup("원본 참조 구조 / media reference structure");
      hashes.add(backupHashSchema.parse(value.$backupMedia));
    } else for (const child of Object.values(value)) storyMediaHashes(child, hashes, depth + 1);
  }
  return hashes;
}

function dataUrl(bytes: Uint8Array, mime: string): string {
  const parts: string[] = [];
  for (let offset = 0; offset < bytes.length; offset += 32_768) parts.push(String.fromCharCode(...bytes.subarray(offset, offset + 32_768)));
  const result = `data:${mime};base64,${btoa(parts.join(""))}`;
  if (!isStoryRasterDataUrl(result)) throw invalidCloudBackup("이미지 파일 형식 / raster file format");
  return result;
}

/** 앱 설정·자격증명 저장소는 읽지 않는다. 명시한 원고·미디어와 기존 workspace 패키지만 수집한다. */
export async function encodeStudioProductionBackup(input: {
  readonly scope: GeneratedVideoProjectScope; readonly projectTitle: string; readonly basePackage: StudioProjectPackageResult;
  readonly story: PlotrDocumentState | null; readonly video: LoadedGeneratedVideoProject | null;
  readonly completedColor?: Awaited<ReturnType<typeof exportCompletedStoryColorArchive>>;
  readonly signal?: AbortSignal; readonly backupId?: string; readonly createdAtIso?: string;
}, ports: MediaReadPorts = {}): Promise<PersonalCloudBackupDraft> {
  const { signal } = input; assertCloudBackupActive(signal);
  if (input.basePackage.manifest.projectId !== input.scope.projectId || input.basePackage.manifest.projectTitle !== input.projectTitle) throw invalidCloudBackup("프로젝트 범위 / project scope");
  const parts = new Map<string, PersonalCloudBackupPart>(); const cached = new WeakMap<Blob, BackupHash>();
  let totalBytes = 0;
  const add = async (blob: Blob, mime: string): Promise<PersonalCloudBackupPart> => {
    const hash = cached.get(blob) ?? await cloudBackupHash(blob, signal); cached.set(blob, hash);
    const known = parts.get(hash);
    if (known) {
      if (known.bytes !== blob.size || known.mime !== mime) throw invalidCloudBackup("같은 원본의 형식 충돌 / conflicting source metadata");
      return known;
    }
    totalBytes += blob.size;
    if (parts.size >= PERSONAL_CLOUD_BACKUP_LIMITS.assets || totalBytes > PERSONAL_CLOUD_BACKUP_LIMITS.totalBytes) throw invalidCloudBackup("원본 4096개·합계 2 GiB 한도 / source count or size limit");
    const value = { hash, bytes: blob.size, mime, blob }; parts.set(hash, value); return value;
  };
  const base = await add(input.basePackage.blob, input.basePackage.blob.type || "application/vnd.toonstudio.project+zip");
  let story: Json | null = null;
  if (input.story) {
    const original = storyImageTrashSnapshotDocument(input.story, input.scope.projectId);
    await validateStoryImages(original, ports, signal);
    const replacements = new Map<string, BackupHash>();
    for (const image of storyImages(original)) {
      if (replacements.has(image.dataUrl)) continue;
      const raster = decodeStoryOriginalRaster(image.dataUrl);
      const ref = await add(new Blob([raster.bytes.slice().buffer], { type: raster.mimeType }), raster.mimeType);
      replacements.set(image.dataUrl, ref.hash);
    }
    story = mapJson(original, (value) => { const hash = replacements.get(value); return hash ? { $backupMedia: hash } : value; });
  }
  let video: StoredGeneratedVideoProject | null = null;
  if (input.video) {
    const source = snapshotGeneratedVideoProject(input.video.value);
    const clips: StoredGeneratedVideoProject["clips"] = [];
    for (const { blob, ...item } of source.clips) {
      const { hash, bytes, mime } = await add(blob, item.source.mimeType); clips.push({ ...item, asset: { hash, bytes, mime } });
    }
    const audioTracks: StoredGeneratedVideoProject["audioTracks"] = [];
    for (const { blob, sampleRate: _rate, channels: _channels, ...item } of source.audioTracks) {
      const { hash, bytes, mime } = await add(blob, blob.type || "application/octet-stream"); audioTracks.push({ ...item, asset: { hash, bytes, mime } });
    }
    video = parseStoredGeneratedVideoProject({ schemaVersion: 2, scope: input.scope, revision: input.video.revision, savedAtIso: input.video.savedAtIso,
      clips, audioTracks, captions: source.captions, includeAudio: source.includeAudio, includeSourceAudio: source.includeSourceAudio,
      ...(source.sourceAudioVolumes ? { sourceAudioVolumes: source.sourceAudioVolumes } : {}), outputSettings: normalizeGeneratedVideoOutput(source.outputSettings) });
  }
  let completedColor: StoryColorArchiveManifest | undefined;
  if (input.completedColor) {
    const manifest = storyColorArchiveManifestSchema.parse(input.completedColor.manifest);
    const refs = new Map(storyColorArchiveRefs(manifest).map(ref => [ref.hash, ref]));
    const source = new Map(input.completedColor.assets.map(asset => [asset.hash, asset]));
    if (source.size !== input.completedColor.assets.length || source.size !== refs.size) throw invalidCloudBackup("완료 채색 원본 개수 / completed coloring source count");
    const media = new Map<string, Blob>();
    for (const ref of refs.values()) {
      const asset = source.get(ref.hash);
      if (!asset || asset.bytes !== ref.bytes || asset.mime !== ref.mime) throw invalidCloudBackup("완료 채색 원본 참조 / completed coloring source reference");
      const part = await add(asset.blob, asset.mime);
      if (part.hash !== ref.hash || part.bytes !== ref.bytes) throw invalidCloudBackup("완료 채색 원본 해시 / completed coloring source hash");
      media.set(ref.hash, asset.blob);
    }
    await validateCompletedStoryColorArchive(manifest, media, signal);
    if (manifest.records.length) completedColor = manifest;
  }
  assertCloudBackupActive(signal);
  return { backupId: input.backupId ?? crypto.randomUUID(), createdAtIso: input.createdAtIso ?? new Date().toISOString(), sourceScope: input.scope,
    projectTitle: input.projectTitle, basePackageHash: base.hash, story, video, ...(completedColor ? { completedColor } : {}), parts: [...parts.values()] };
}

export interface DecodedStudioProductionBackup {
  readonly manifest: PersonalCloudBackupManifest; readonly basePackage: File;
  readonly story: PlotrDocumentState | null; readonly video: GeneratedVideoProject | null;
  readonly completedColor?: { readonly manifest: StoryColorArchiveManifest; readonly mediaMap: ReadonlyMap<string, Blob> };
}

/** 모든 해시·원본 형식·편집 계약을 확인한 뒤 반환한다. 이 함수는 저장소에 쓰지 않는다. */
export async function decodeStudioProductionBackup(input: unknown, blobs: ReadonlyMap<string, Blob>, signal?: AbortSignal, ports: MediaReadPorts = {}): Promise<DecodedStudioProductionBackup> {
  const manifest = parseCloudBackupManifest(input); const used = new Set<string>([manifest.basePackageHash]); const images = new Map<string, string>();
  const imageHashes = storyMediaHashes(manifest.story);
  const refs = new Map(manifest.assets.map((asset) => [asset.hash, asset]));
  for (const asset of manifest.assets) {
    const blob = blobs.get(asset.hash); if (!blob) throw invalidCloudBackup("누락된 원본 / missing original");
    await verifyCloudBackupPart(asset, blob, signal);
    if (imageHashes.has(asset.hash) && ["image/png", "image/jpeg", "image/webp"].includes(asset.mime)) images.set(asset.hash, dataUrl(new Uint8Array(await blob.arrayBuffer()), asset.mime));
  }
  const base = blobs.get(manifest.basePackageHash); if (!base) throw invalidCloudBackup("기본 프로젝트 파일 / base project file");
  let story: PlotrDocumentState | null = null;
  if (manifest.story !== null) {
    story = storyImageTrashSnapshotDocument(hydrateJson(manifest.story, images, used), manifest.sourceScope.projectId);
    await validateStoryImages(story, ports, signal);
  }
  let video: GeneratedVideoProject | null = null;
  if (manifest.video !== null) {
    const stored = parseStoredGeneratedVideoProject(manifest.video);
    if (stored.scope.ownerId !== manifest.sourceScope.ownerId || stored.scope.projectId !== manifest.sourceScope.projectId) throw invalidCloudBackup("영상 프로젝트 범위 / video project scope");
    const sourceBlob = (asset: StoredGeneratedVideoProject["clips"][number]["asset"]) => {
      const ref = refs.get(asset.hash); const blob = blobs.get(asset.hash);
      if (!ref || !blob || ref.bytes !== asset.bytes || ref.mime !== asset.mime) throw invalidCloudBackup("영상·오디오 원본 참조 / video or audio source reference");
      used.add(asset.hash); return blob.type === asset.mime ? blob : blob.slice(0, blob.size, asset.mime);
    };
    const clips: GeneratedVideoProject["clips"][number][] = [];
    const probes = new Map<string, Awaited<ReturnType<typeof probeGeneratedVideo>>>();
    for (const { asset, ...item } of stored.clips) {
      const blob = sourceBlob(asset); let actual = probes.get(asset.hash);
      if (!actual) { actual = await (ports.probeVideo ?? probeGeneratedVideo)(blob, signal); probes.set(asset.hash, actual); }
      if (actual.width !== item.source.width || actual.height !== item.source.height || actual.mimeType !== item.source.mimeType || Math.abs(actual.durationSec - item.source.durationSec) > 0.001) throw invalidCloudBackup("실제 영상 정보 불일치 / actual video metadata mismatch");
      clips.push({ ...item, blob }); assertCloudBackupActive(signal);
    }
    const audioTracks: GeneratedVideoProject["audioTracks"][number][] = []; const decoded = new Map<string, Awaited<ReturnType<typeof readGeneratedVideoAudio>>>();
    for (const { asset, ...item } of stored.audioTracks) {
      const blob = sourceBlob(asset); let audio = decoded.get(asset.hash);
      if (!audio) { audio = await (ports.decodeAudio ?? readGeneratedVideoAudio)(new File([blob], item.name, { type: asset.mime }), signal); decoded.set(asset.hash, audio); }
      used.add(asset.hash);
      if (Math.abs(audio.durationSec - item.durationSec) > 0.001) throw invalidCloudBackup("실제 오디오 길이 불일치 / actual audio duration mismatch");
      audioTracks.push({ ...audio, ...item });
      snapshotGeneratedVideoProject({ clips: [], audioTracks, captions: [], includeAudio: false, includeSourceAudio: false });
      assertCloudBackupActive(signal);
    }
    video = snapshotGeneratedVideoProject({ clips, audioTracks, captions: stored.captions, includeAudio: stored.includeAudio,
      includeSourceAudio: stored.includeSourceAudio, ...(stored.sourceAudioVolumes ? { sourceAudioVolumes: stored.sourceAudioVolumes } : {}), outputSettings: stored.outputSettings });
  }
  let completedColor: DecodedStudioProductionBackup["completedColor"];
  if (manifest.completedColor) {
    const mediaMap = new Map<string, Blob>();
    for (const ref of storyColorArchiveRefs(manifest.completedColor)) {
      const asset = refs.get(ref.hash); const blob = blobs.get(ref.hash);
      if (!asset || !blob || asset.bytes !== ref.bytes || asset.mime !== ref.mime) throw invalidCloudBackup("완료 채색 원본 참조 / completed coloring source reference");
      used.add(ref.hash); mediaMap.set(ref.hash, blob.type === ref.mime ? blob : blob.slice(0, blob.size, ref.mime));
    }
    await validateCompletedStoryColorArchive(manifest.completedColor, mediaMap, signal);
    if (manifest.completedColor.records.length) completedColor = { manifest: manifest.completedColor, mediaMap };
  }
  if (used.size !== refs.size || [...refs.keys()].some((hash) => !used.has(hash))) throw invalidCloudBackup("사용하지 않는 원본 참조 / unreferenced media");
  assertCloudBackupActive(signal);
  return { manifest, story, video, ...(completedColor ? { completedColor } : {}), basePackage: new File([base], "restored-project.toonstudio", { type: "application/vnd.toonstudio.project+zip" }) };
}
