/**
 * 캔버스에 로컬 파일을 끌어 놓았을 때 이미지·작업 문서·3D·VRM·브러시 팩을
 * 확장자·MIME 일관성·크기 기준으로 분류하고 알맞은 지연 가져오기 흐름으로 보내는 규칙.
 *
 * Three.js / VRM / BG3D 런타임을 정적으로 import 하지 않고, 파일 메타데이터 판별과
 * 지연 콜백(또는 대기 슬롯) 전달만 맡아 Studio 초기 번들 경계(`check:studio-eager-graph`)를 지킨다.
 *
 * 프로젝트 백업(.json·.toonstudio·.zip)은 문서 전체를 바꾸는 파일이라 끌어 놓기 한 번으로 열지 않고,
 * 어디서 여는지만 알려 준다(실수로 놓았다가 작업이 바뀌는 일을 막는다).
 */

import type { ChangeEvent, DragEvent } from "react";

import { studioTransferCanInsert, studioTransferHasFiles } from "../studio-asset-transfer";
import { createStudioFileChangeEvent } from "../studio-cuttoon-editor/studio-synthetic-file-change-event";

import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";

export type StudioCanvasDropFileCategory =
  | "image"
  | "psd"
  | "3d-scene"
  | "3d-character-vrm"
  | "3d-motion-vrma"
  | "unsupported";

export type StudioCanvasDropImportTarget =
  | "psd"
  | "interchange"
  | "brush-pack"
  | "3d-scene"
  | "3d-character-vrm"
  | "3d-motion-vrma";

export type StudioCanvasDrop3dTarget = "3d-scene" | "3d-character-vrm" | "3d-motion-vrma";

export type StudioCanvasDropRejectionReason =
  | "unsupported-extension"
  | "mime-mismatch"
  | "empty-file"
  | "file-too-large"
  | "batch-limit"
  | "batch-size-limit";

export type StudioCanvasFileLike = Pick<File, "name"> & Partial<Pick<File, "size" | "type">>;

export interface StudioCanvasDropFileClassification {
  readonly category: StudioCanvasDropFileCategory;
  readonly importTarget: StudioCanvasDropImportTarget | null;
  readonly extension: string | null;
  readonly valid: boolean;
  readonly maxBytes: number | null;
  readonly rejectionReason?: StudioCanvasDropRejectionReason;
  readonly notice?: string;
  readonly errorMessage?: string;
}

export type StudioCanvasFileDropPlan<TFile extends StudioCanvasFileLike = File> =
  /** 해당 가져오기 흐름에 이 파일을 넘긴다. */
  | { readonly kind: "import"; readonly target: StudioCanvasDropImportTarget; readonly file: TFile }
  /** 알아본 파일이지만 끌어 놓기로는 열지 않는다 — 안내 문구만 보여 준다. */
  | { readonly kind: "guide"; readonly message: string }
  /** 크기 초과·빈 파일·위조 MIME 등으로 거절된 파일이다 — 사유를 바로 알린다. */
  | { readonly kind: "reject"; readonly reason: StudioCanvasDropRejectionReason; readonly file: TFile; readonly message: string }
  /** 이 규칙이 다루지 않는 파일(이미지·알 수 없는 형식)이다. 기존 이미지 드롭 경로가 이어서 판단한다. */
  | { readonly kind: "none" };

export interface StudioCanvasDropRejectedFile<TFile extends StudioCanvasFileLike = File> {
  readonly file: TFile;
  readonly category: StudioCanvasDropFileCategory;
  readonly reason: StudioCanvasDropRejectionReason;
  readonly message: string;
}

export interface StudioCanvasMultiFileDropPlan<TFile extends StudioCanvasFileLike = File> {
  readonly primaryImport: { readonly target: StudioCanvasDropImportTarget; readonly file: TFile } | null;
  readonly images: readonly TFile[];
  readonly projectBackupGuide: string | null;
  readonly rejected: readonly StudioCanvasDropRejectedFile<TFile>[];
  readonly notice: string | null;
  readonly errorMessage: string | null;
}

export const STUDIO_CANVAS_DROP_MAX_FILE_BYTES: Readonly<
  Record<Exclude<StudioCanvasDropFileCategory, "unsupported">, number>
> = {
  image: 12 * 1024 * 1024,
  psd: 128 * 1024 * 1024,
  "3d-scene": 100 * 1024 * 1024,
  "3d-character-vrm": 100 * 1024 * 1024,
  "3d-motion-vrma": 32 * 1024 * 1024,
};

export const STUDIO_CANVAS_DROP_MAX_INTERCHANGE_BYTES = 128 * 1024 * 1024;
export const STUDIO_CANVAS_DROP_MAX_BRUSH_PACK_BYTES = 64 * 1024 * 1024;
export const STUDIO_CANVAS_DROP_MAX_MULTI_FILES = 12;
export const STUDIO_CANVAS_DROP_MAX_IMAGE_BATCH_BYTES = 48 * 1024 * 1024;

const IMAGE_EXTENSIONS: ReadonlySet<string> = new Set([
  "png", "jpg", "jpeg", "webp", "svg", "gif", "bmp", "dib", "tga", "icb", "vda", "vst", "ppm", "pam", "qoi", "tif", "tiff",
]);
const PSD_EXTENSIONS: ReadonlySet<string> = new Set(["psd"]);
const SCENE_3D_EXTENSIONS: ReadonlySet<string> = new Set(["glb", "gltf", "obj", "skp"]);
const CHARACTER_VRM_EXTENSIONS: ReadonlySet<string> = new Set(["vrm"]);
const MOTION_VRMA_EXTENSIONS: ReadonlySet<string> = new Set(["vrma"]);
const INTERCHANGE_EXTENSIONS: ReadonlySet<string> = new Set(["ora", "cbz", "will", "clip"]);
const BRUSH_PACK_EXTENSIONS: ReadonlySet<string> = new Set(["abr", "myb", "kpp", "sut", "sutg", "bundle"]);
const PROJECT_BACKUP_EXTENSIONS: ReadonlySet<string> = new Set(["toonstudio", "json", "zip"]);

const DANGEROUS_MIME_TYPES: ReadonlySet<string> = new Set([
  "text/html", "application/xhtml+xml", "text/javascript", "application/javascript", "application/ecmascript",
  "application/x-msdownload", "application/x-dosexec", "application/x-executable",
  "application/x-sh", "application/x-csh", "application/x-bat", "application/x-httpd-php",
]);
const PSD_ALLOWED_MIME_TYPES: ReadonlySet<string> = new Set([
  "image/vnd.adobe.photoshop", "application/x-photoshop", "application/photoshop", "image/x-photoshop", "image/psd",
]);
const GENERIC_BINARY_MIME_TYPES: ReadonlySet<string> = new Set(["", "application/octet-stream", "binary/octet-stream"]);

const COPY_SCOPE = "StudioCanvasDropImport";

function formatMegabytes(bytes: number): string {
  return `${Math.round(bytes / (1024 * 1024))}MB`;
}

function extractFileExtension(name: string): string | null {
  const trimmed = name.trim();
  if (!trimmed || trimmed.includes("\0")) return null;
  const slashIndex = Math.max(trimmed.lastIndexOf("/"), trimmed.lastIndexOf("\\"));
  const baseName = slashIndex >= 0 ? trimmed.slice(slashIndex + 1) : trimmed;
  const dotIndex = baseName.lastIndexOf(".");
  if (dotIndex <= 0 || dotIndex === baseName.length - 1) return null;
  return baseName.slice(dotIndex + 1).toLowerCase();
}

function isMimeConsistent(
  extension: string,
  category: StudioCanvasDropFileCategory,
  importTarget: StudioCanvasDropImportTarget | null,
  rawType: string | undefined,
): boolean {
  const mime = (rawType ?? "").split(";")[0]?.trim().toLowerCase() ?? "";
  if (GENERIC_BINARY_MIME_TYPES.has(mime)) return true;
  if (DANGEROUS_MIME_TYPES.has(mime)) return false;

  if (category === "image") return extension === "svg" ? mime === "image/svg+xml" : mime.startsWith("image/");
  if (category === "psd") return PSD_ALLOWED_MIME_TYPES.has(mime);
  if (category === "3d-scene") {
    if (mime.startsWith("model/")) return true;
    if (extension === "gltf") return mime === "application/json";
    if (extension === "obj") return mime === "text/plain";
    if (extension === "skp") return mime === "application/vnd.sketchup.skp" || mime === "application/x-koan";
    return false;
  }
  if (category === "3d-character-vrm" || category === "3d-motion-vrma") {
    return mime.startsWith("model/") || mime === "application/vrm" || mime === "application/json";
  }
  if (importTarget === "interchange" || importTarget === "brush-pack") {
    return mime.includes("zip") || mime.startsWith("application/") || mime.startsWith("image/");
  }
  return false;
}

/** 사용자 문구는 호출 시점의 언어로 고른다(모듈 로드 시점에 굳히면 언어를 바꿔도 그대로 남는다). */
export const studioCanvasDropProjectBackupGuide = (): string => translateBilingualPair(
  COPY_SCOPE,
  "프로젝트 백업 파일은 끌어 놓아 열지 않아요. 프로젝트 센터의 '복구 (.json)' 또는 '아카이브 복구'에서 열어 주세요.",
  "Project backups are not opened by dropping. Use Restore (.json) or Restore archive in the Project Center.",
);

export const studioCanvasDropUnsupportedMessage = (): string => translateBilingualPair(
  COPY_SCOPE,
  "이 파일은 캔버스에 놓을 수 없어요. 이미지(PNG·JPEG·WebP·SVG·GIF·BMP·TGA·TIFF), 문서(PSD·ORA·CBZ·WILL·CLIP), 3D 배경(.glb·.gltf·.obj·.skp), 캐릭터(.vrm·.vrma), 브러시 팩(.abr·.myb·.kpp·.sut·.sutg·.bundle)을 놓아 주세요.",
  "This file can't be dropped on the canvas. Drop an image (PNG, JPEG, WebP, SVG, GIF, BMP, TGA, TIFF), a document (PSD, ORA, CBZ, WILL, CLIP), a 3D scene (.glb, .gltf, .obj, .skp), a character/motion (.vrm, .vrma), or a brush pack (.abr, .myb, .kpp, .sut, .sutg, .bundle).",
);

const upperList = (extensions: ReadonlySet<string>): string => [...extensions].map((ext) => ext.toUpperCase()).join("·");

/**
 * 끌어 오는 동안 놓을 수 없는 파일이면 바로 보여 줄 짧은 안내. 형식 목록은 위 확장자 집합에서 만든다
 * (이미지 확장자는 길어서 '이미지'로 묶는다).
 */
export const studioCanvasDropRejectHint = (): string => {
  const documents = [...PSD_EXTENSIONS, ...INTERCHANGE_EXTENSIONS].map((ext) => ext.toUpperCase()).join("·");
  const scene = upperList(SCENE_3D_EXTENSIONS);
  const character = upperList(new Set([...CHARACTER_VRM_EXTENSIONS, ...MOTION_VRMA_EXTENSIONS]));
  return translateBilingualPair(
    COPY_SCOPE,
    `이 형식은 놓을 수 없어요 · 이미지, ${documents}, 3D(${scene}), ${character}, 브러시 팩`,
    `This file type can't be dropped · images, ${documents}, 3D (${scene}), ${character}, brush packs`,
  );
};

export const studioCanvasDropEmptyFileMessage = (): string => translateBilingualPair(
  COPY_SCOPE,
  "비어 있는 파일은 불러올 수 없어요. 파일 내용을 확인한 뒤 다시 놓아 주세요.",
  "Empty files can't be imported. Check the file contents and drop it again.",
);

export const studioCanvasDropMimeMismatchMessage = (): string => translateBilingualPair(
  COPY_SCOPE,
  "파일 확장자와 실제 형식이 맞지 않아 안전을 위해 차단했어요.",
  "Blocked for safety because the file extension doesn't match its content type.",
);

export function studioCanvasDropFileTooLargeMessage(label: string, maxBytes: number): string {
  const limit = formatMegabytes(maxBytes);
  return translateBilingualPair(
    COPY_SCOPE,
    `${label} 파일이 너무 커요. 한 번에 최대 ${limit}까지 놓을 수 있어요.`,
    `This ${label} file is too large. The maximum size is ${limit}.`,
  );
}

export function studioCanvasDropBatchLimitMessage(maxFiles = STUDIO_CANVAS_DROP_MAX_MULTI_FILES): string {
  return translateBilingualPair(
    COPY_SCOPE,
    `한 번에 최대 ${maxFiles}개 파일까지 놓을 수 있어요. 나머지 파일은 건너뛰었어요.`,
    `Up to ${maxFiles} files can be dropped at once. Extra files were skipped.`,
  );
}

export function studioCanvasDropImageBatchSizeMessage(maxBytes = STUDIO_CANVAS_DROP_MAX_IMAGE_BATCH_BYTES): string {
  const limit = formatMegabytes(maxBytes);
  return translateBilingualPair(
    COPY_SCOPE,
    `여러 이미지를 한 번에 놓을 때는 합계 ${limit}까지만 불러올 수 있어요.`,
    `Multi-image drops are limited to ${limit} in total.`,
  );
}

export function studioCanvasDropTargetNotice(target: StudioCanvasDropImportTarget): string {
  switch (target) {
    case "3d-scene":
      return translateBilingualPair(COPY_SCOPE, "3D 배경 파일을 바로 장면 도우미로 불러옵니다.", "Opening your 3D scene file in the 3D Background helper.");
    case "3d-character-vrm":
      return translateBilingualPair(COPY_SCOPE, "캐릭터(VRM) 파일을 포즈 작업대로 연결합니다.", "Connecting your VRM character file to the Pose workbench.");
    case "3d-motion-vrma":
      return translateBilingualPair(COPY_SCOPE, "캐릭터 모션(VRMA) 파일을 포즈 작업대로 연결합니다.", "Connecting your VRMA motion file to the Pose workbench.");
    case "psd":
      return translateBilingualPair(COPY_SCOPE, "PSD 문서를 레이어 가져오기 흐름으로 엽니다.", "Opening the PSD document in the layer import flow.");
    case "interchange":
      return translateBilingualPair(COPY_SCOPE, "작업 문서를 레이어 가져오기 흐름으로 엽니다.", "Opening the work document in the layer import flow.");
    case "brush-pack":
      return translateBilingualPair(COPY_SCOPE, "브러시 팩을 라이브러리로 불러옵니다.", "Importing the brush pack into your library.");
  }
}

export function studioCanvasDropMultiImageNotice(placedCount: number, skippedCount = 0): string {
  if (skippedCount > 0) {
    return translateBilingualPair(
      COPY_SCOPE,
      `이미지 ${placedCount}장을 캔버스에 놓았고, 조건에 맞지 않는 파일 ${skippedCount}개는 건너뛰었어요.`,
      `Placed ${placedCount} image(s) on the canvas and skipped ${skippedCount} incompatible file(s).`,
    );
  }
  if (placedCount === 1) {
    return translateBilingualPair(COPY_SCOPE, "이미지 1장을 캔버스에 놓았어요.", "Placed 1 image on the canvas.");
  }
  return translateBilingualPair(
    COPY_SCOPE,
    `이미지 ${placedCount}장을 캔버스에 차례로 놓았어요.`,
    `Placed ${placedCount} images on the canvas.`,
  );
}

function sizeLimitLabel(category: StudioCanvasDropFileCategory, importTarget: StudioCanvasDropImportTarget | null): string {
  if (category === "3d-scene") return "3D 배경";
  if (category === "3d-character-vrm") return "캐릭터(VRM)";
  if (category === "3d-motion-vrma") return "모션(VRMA)";
  if (category === "psd") return "PSD";
  if (category === "image") return "이미지";
  if (importTarget === "interchange") return "작업 문서";
  if (importTarget === "brush-pack") return "브러시 팩";
  return "선택한";
}

function resolveExtensionInfo(extension: string | null): {
  category: StudioCanvasDropFileCategory;
  importTarget: StudioCanvasDropImportTarget | null;
  maxBytes: number | null;
} {
  if (!extension) return { category: "unsupported", importTarget: null, maxBytes: null };
  if (PSD_EXTENSIONS.has(extension)) return { category: "psd", importTarget: "psd", maxBytes: STUDIO_CANVAS_DROP_MAX_FILE_BYTES.psd };
  if (SCENE_3D_EXTENSIONS.has(extension)) return { category: "3d-scene", importTarget: "3d-scene", maxBytes: STUDIO_CANVAS_DROP_MAX_FILE_BYTES["3d-scene"] };
  if (CHARACTER_VRM_EXTENSIONS.has(extension)) return { category: "3d-character-vrm", importTarget: "3d-character-vrm", maxBytes: STUDIO_CANVAS_DROP_MAX_FILE_BYTES["3d-character-vrm"] };
  if (MOTION_VRMA_EXTENSIONS.has(extension)) return { category: "3d-motion-vrma", importTarget: "3d-motion-vrma", maxBytes: STUDIO_CANVAS_DROP_MAX_FILE_BYTES["3d-motion-vrma"] };
  if (IMAGE_EXTENSIONS.has(extension)) return { category: "image", importTarget: null, maxBytes: STUDIO_CANVAS_DROP_MAX_FILE_BYTES.image };
  if (INTERCHANGE_EXTENSIONS.has(extension)) return { category: "unsupported", importTarget: "interchange", maxBytes: STUDIO_CANVAS_DROP_MAX_INTERCHANGE_BYTES };
  if (BRUSH_PACK_EXTENSIONS.has(extension)) return { category: "unsupported", importTarget: "brush-pack", maxBytes: STUDIO_CANVAS_DROP_MAX_BRUSH_PACK_BYTES };
  return { category: "unsupported", importTarget: null, maxBytes: null };
}

/**
 * 단일 로컬 파일의 확장자·MIME 일관성·파일 크기를 검증해 캔버스 드롭 카테고리를 판별한다.
 * 원시 MIME 타입만 신뢰하지 않으며, 확장자가 지원 목록에 없으면 항상 `"unsupported"`로 분류한다.
 */
export function classifyStudioCanvasDropFile(file: StudioCanvasFileLike): StudioCanvasDropFileClassification {
  const extension = extractFileExtension(file.name);
  const { category, importTarget, maxBytes } = resolveExtensionInfo(extension);
  if (!extension || (category === "unsupported" && importTarget === null)) {
    return { category: "unsupported", importTarget: null, extension, valid: false, maxBytes: null, rejectionReason: "unsupported-extension", errorMessage: studioCanvasDropUnsupportedMessage() };
  }
  if (!isMimeConsistent(extension, category, importTarget, file.type)) {
    return { category, importTarget, extension, valid: false, maxBytes, rejectionReason: "mime-mismatch", errorMessage: studioCanvasDropMimeMismatchMessage() };
  }
  if (typeof file.size === "number") {
    if (!Number.isFinite(file.size) || file.size <= 0) {
      return { category, importTarget, extension, valid: false, maxBytes, rejectionReason: "empty-file", errorMessage: studioCanvasDropEmptyFileMessage() };
    }
    if (maxBytes !== null && file.size > maxBytes) {
      return {
        category, importTarget, extension, valid: false, maxBytes, rejectionReason: "file-too-large",
        errorMessage: studioCanvasDropFileTooLargeMessage(sizeLimitLabel(category, importTarget), maxBytes),
      };
    }
  }
  return { category, importTarget, extension, valid: true, maxBytes, ...(importTarget ? { notice: studioCanvasDropTargetNotice(importTarget) } : {}) };
}

/**
 * 놓은 파일 목록에서 가져오기 흐름으로 보낼 파일을 하나 고른다(한 번에 한 파일).
 * 이미지와 섞여 있어도 작업 파일(PSD·ORA·CBZ·WILL·CLIP·브러시 팩·3D·VRM·VRMA)을 우선한다.
 */
export function planStudioCanvasFileDrop<TFile extends StudioCanvasFileLike>(
  files: readonly TFile[],
): StudioCanvasFileDropPlan<TFile> {
  let firstReject: Extract<StudioCanvasFileDropPlan<TFile>, { readonly kind: "reject" }> | null = null;
  for (const file of files) {
    const info = classifyStudioCanvasDropFile(file);
    if (!info.importTarget) continue;
    if (info.valid) return { kind: "import", target: info.importTarget, file };
    if (!firstReject && info.rejectionReason && info.errorMessage) {
      firstReject = { kind: "reject", reason: info.rejectionReason, file, message: info.errorMessage };
    }
  }
  if (firstReject) return firstReject;
  if (files.some((file) => {
    const extension = extractFileExtension(file.name);
    return extension !== null && PROJECT_BACKUP_EXTENSIONS.has(extension);
  })) {
    return { kind: "guide", message: studioCanvasDropProjectBackupGuide() };
  }
  return { kind: "none" };
}

/**
 * 다중 로컬 파일 드롭 전체를 안전하게 분류·검증한다.
 * 파일 수 상한(`STUDIO_CANVAS_DROP_MAX_MULTI_FILES`)과 다중 이미지 총량(`48MB`)을 초과한 파일은 건너뛴다.
 */
export function planStudioCanvasMultiFileDrop<TFile extends StudioCanvasFileLike>(
  files: readonly TFile[],
): StudioCanvasMultiFileDropPlan<TFile> {
  let primaryImport: { readonly target: StudioCanvasDropImportTarget; readonly file: TFile } | null = null;
  const images: TFile[] = [];
  const rejected: StudioCanvasDropRejectedFile<TFile>[] = [];
  let hasProjectBackup = false;
  let imageBatchBytes = 0;

  for (let index = 0; index < files.length; index += 1) {
    const file = files[index]!;
    if (index >= STUDIO_CANVAS_DROP_MAX_MULTI_FILES) {
      rejected.push({ file, category: classifyStudioCanvasDropFile(file).category, reason: "batch-limit", message: studioCanvasDropBatchLimitMessage() });
      continue;
    }
    const extension = extractFileExtension(file.name);
    if (extension !== null && PROJECT_BACKUP_EXTENSIONS.has(extension)) {
      hasProjectBackup = true;
      continue;
    }
    const info = classifyStudioCanvasDropFile(file);
    if (info.importTarget) {
      if (info.valid) {
        if (!primaryImport) primaryImport = { target: info.importTarget, file };
      } else if (info.rejectionReason && info.errorMessage) {
        rejected.push({ file, category: info.category, reason: info.rejectionReason, message: info.errorMessage });
      }
      continue;
    }
    if (info.category === "image") {
      if (!info.valid && info.rejectionReason && info.errorMessage) {
        rejected.push({ file, category: info.category, reason: info.rejectionReason, message: info.errorMessage });
        continue;
      }
      const bytes = typeof file.size === "number" && Number.isFinite(file.size) ? file.size : 0;
      if (imageBatchBytes + bytes > STUDIO_CANVAS_DROP_MAX_IMAGE_BATCH_BYTES) {
        rejected.push({ file, category: "image", reason: "batch-size-limit", message: studioCanvasDropImageBatchSizeMessage() });
        continue;
      }
      imageBatchBytes += bytes;
      images.push(file);
      continue;
    }
    rejected.push({
      file,
      category: "unsupported",
      reason: info.rejectionReason ?? "unsupported-extension",
      message: info.errorMessage ?? studioCanvasDropUnsupportedMessage(),
    });
  }

  const projectBackupGuide = !primaryImport && images.length === 0 && hasProjectBackup ? studioCanvasDropProjectBackupGuide() : null;
  const notice = primaryImport
    ? studioCanvasDropTargetNotice(primaryImport.target)
    : images.length > 0
      ? studioCanvasDropMultiImageNotice(images.length, rejected.length)
      : null;
  const errorMessage = !primaryImport && images.length === 0
    ? projectBackupGuide ?? rejected[0]?.message ?? (files.length > 0 ? studioCanvasDropUnsupportedMessage() : null)
    : null;

  return { primaryImport, images, projectBackupGuide, rejected, notice, errorMessage };
}

/** 3D·VRM·VRMA 지연 패널이 열릴 때 끌어 놓은 로컬 파일을 전달하는 경량 메모리 슬롯(3D 모듈 의존 0). */
export interface StudioCanvasPending3dDrop {
  readonly target: StudioCanvasDrop3dTarget;
  readonly file: File;
  readonly stagedAt: number;
}

const pending3dDrops = new Map<StudioCanvasDrop3dTarget, StudioCanvasPending3dDrop>();

export function stageStudioCanvasPending3dDrop(target: StudioCanvasDrop3dTarget, file: File): StudioCanvasPending3dDrop {
  const entry: StudioCanvasPending3dDrop = { target, file, stagedAt: Date.now() };
  pending3dDrops.set(target, entry);
  return entry;
}

export function peekStudioCanvasPending3dDrop(target: StudioCanvasDrop3dTarget): StudioCanvasPending3dDrop | null {
  return pending3dDrops.get(target) ?? null;
}

export function consumeStudioCanvasPending3dDrop(target: StudioCanvasDrop3dTarget): StudioCanvasPending3dDrop | null {
  const entry = pending3dDrops.get(target) ?? null;
  if (entry) pending3dDrops.delete(target);
  return entry;
}

export function clearStudioCanvasPending3dDrops(): void {
  pending3dDrops.clear();
}

/** 끌어 오는 동안(파일 이름은 보이지 않는다) 작업·3D·VRM 파일일 수 있는 형식 표시. */
const DOCUMENT_TRANSFER_TYPES: ReadonlySet<string> = new Set([
  "application/zip", "application/x-zip-compressed", "application/vnd.comicbook+zip",
  "application/vnd.toonstudio.will-v1-bounded+zip", "application/x-photoshop", "application/octet-stream",
  "image/vnd.adobe.photoshop", "model/gltf-binary", "model/gltf+json", "model/obj", "model/vrm",
  "application/vnd.sketchup.skp",
]);

interface StudioCanvasTransferItemLike {
  readonly kind?: string;
  readonly type?: string;
}

export function studioTransferMayCarryCanvasDocument(
  items: ArrayLike<StudioCanvasTransferItemLike> | null | undefined,
): boolean {
  if (!items) return false;
  for (let index = 0; index < items.length; index += 1) {
    const item = items[index];
    if (item?.kind === "file" && DOCUMENT_TRANSFER_TYPES.has((item.type ?? "").toLowerCase())) return true;
  }
  return false;
}

export type StudioCanvasDropImportPlan = Extract<StudioCanvasFileDropPlan, { readonly kind: "import" }>;

export interface StudioCanvasDropImportHandlers {
  readonly psd: (event: ChangeEvent<HTMLInputElement>) => unknown;
  readonly interchange: (event: ChangeEvent<HTMLInputElement>) => unknown;
  readonly brushPack: (event: ChangeEvent<HTMLInputElement>) => unknown;
  readonly scene3d?: (file: File) => unknown;
  readonly characterVrm?: (file: File) => unknown;
  readonly motionVrma?: (file: File) => unknown;
}

export interface StudioCanvasDropImportContext {
  readonly documentLocked: boolean;
  readonly lockMessage: () => string;
  readonly documentImportBusy: boolean;
  readonly brushPackBusy: boolean;
  readonly setError: (message: string | null) => void;
  readonly setNotice?: (message: string | null) => void;
}

export const studioCanvasDropImportBusyMessage = (): string => translateBilingualPair(
  COPY_SCOPE,
  "다른 가져오기가 진행 중이에요. 끝난 뒤 다시 놓아 주세요.",
  "Another import is in progress. Drop the file again once it finishes.",
);
export const studioCanvasDropImportStartFailure = (): string => translateBilingualPair(
  COPY_SCOPE,
  "파일 가져오기를 시작하지 못했어요.",
  "Couldn't start importing the file.",
);

/** 캔버스에 놓은 작업·3D·VRM 파일을 알맞은 지연 핸들러로 넘긴다. */
export function runStudioCanvasDropImport(
  plan: StudioCanvasDropImportPlan,
  handlers: StudioCanvasDropImportHandlers,
  context: StudioCanvasDropImportContext,
): void {
  if (plan.target !== "brush-pack" && context.documentLocked) {
    context.setError(context.lockMessage());
    return;
  }
  if (plan.target === "brush-pack" ? context.brushPackBusy : context.documentImportBusy) {
    context.setError(studioCanvasDropImportBusyMessage());
    return;
  }
  context.setError(null);
  context.setNotice?.(studioCanvasDropTargetNotice(plan.target));
  const fail = (cause: unknown): void => {
    context.setError(cause instanceof Error && cause.message ? cause.message : studioCanvasDropImportStartFailure());
  };
  try {
    if (plan.target === "3d-scene" || plan.target === "3d-character-vrm" || plan.target === "3d-motion-vrma") {
      stageStudioCanvasPending3dDrop(plan.target, plan.file);
      const lazyHandler =
        plan.target === "3d-scene" ? handlers.scene3d : plan.target === "3d-character-vrm" ? handlers.characterVrm : handlers.motionVrma;
      if (!lazyHandler) {
        fail(new Error(studioCanvasDropImportStartFailure()));
        return;
      }
      void Promise.resolve(lazyHandler(plan.file)).catch(fail);
      return;
    }
    const handler = plan.target === "psd" ? handlers.psd : plan.target === "interchange" ? handlers.interchange : handlers.brushPack;
    void Promise.resolve(handler(createStudioFileChangeEvent(plan.file))).catch(fail);
  } catch (cause) {
    fail(cause);
  }
}

export function dispatchStudioCanvasFileDrop(
  files: readonly File[],
  importDocument: (plan: StudioCanvasDropImportPlan) => void,
  setError: (message: string | null) => void,
): boolean {
  const plan = planStudioCanvasFileDrop(files);
  if (plan.kind === "import") importDocument(plan);
  else if (plan.kind === "guide" || plan.kind === "reject") setError(plan.message);
  return plan.kind !== "none";
}

export function clearStudioDropIndicator(target: EventTarget | null): void {
  if (!(target instanceof HTMLElement)) return;
  delete target.dataset.studioAssetDropActive;
  target.style.removeProperty("--studio-asset-drop-x");
  target.style.removeProperty("--studio-asset-drop-y");
}

export function handleStudioCanvasDragOver(e: DragEvent): void {
  const canInsert = studioTransferCanInsert(e.dataTransfer)
    || studioTransferMayCarryCanvasDocument(e.dataTransfer.items);
  if (!canInsert && !studioTransferHasFiles(e.dataTransfer)) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = canInsert ? "copy" : "none";
  const target = e.currentTarget;
  if (!(target instanceof HTMLElement)) return;
  if (!canInsert) {
    // 놓을 수 없는 파일: 놓기 전에 이유를 보이게 한다(표시는 데이터셋만 바꿔 React 렌더 0).
    clearStudioDropIndicator(target);
    target.dataset.studioAssetDropActive = "reject";
    return;
  }
  const rect = target.getBoundingClientRect();
  target.dataset.studioAssetDropActive = "true";
  target.style.setProperty("--studio-asset-drop-x", `${e.clientX - rect.left + target.scrollLeft}px`);
  target.style.setProperty("--studio-asset-drop-y", `${e.clientY - rect.top + target.scrollTop}px`);
}

export function handleStudioCanvasDragLeave(e: DragEvent): void {
  const nextTarget = e.relatedTarget;
  if (nextTarget instanceof Node && e.currentTarget.contains(nextTarget)) return;
  clearStudioDropIndicator(e.currentTarget);
}

/** 검증된 다중 이미지 드롭 배치를 좌표를 조금씩 어긋나게 차례로 배치한다. */
export async function placeStudioCanvasDroppedImages<TLoaded extends { readonly src: string; readonly width: number; readonly height: number; readonly isAnimatedGif?: boolean }>(
  images: readonly File[],
  rejectedCount: number,
  origin: { readonly x: number; readonly y: number },
  ops: {
    readonly loadImage: (file: File) => Promise<TLoaded>;
    readonly isScopeCurrent: () => boolean;
    readonly placeAt: (loaded: TLoaded, point: { readonly x: number; readonly y: number }) => void;
    readonly setNotice: (message: string) => void;
    readonly setError: (message: string) => void;
    readonly fallbackErrorMessage: string;
  },
): Promise<void> {
  let placedCount = 0;
  try {
    for (const imageFile of images) {
      const loaded = await ops.loadImage(imageFile);
      if (!ops.isScopeCurrent()) return;
      const offset = placedCount * 24;
      ops.placeAt(loaded, { x: origin.x + offset, y: origin.y + offset });
      placedCount += 1;
    }
    if (placedCount > 1 || rejectedCount > 0) {
      ops.setNotice(studioCanvasDropMultiImageNotice(placedCount, rejectedCount));
    }
  } catch (err) {
    ops.setError(err instanceof Error ? err.message : ops.fallbackErrorMessage);
  }
}
