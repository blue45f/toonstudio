import type { DragEvent } from "react";
import { studioTransferCanInsert, studioTransferHasFiles } from "../assets/asset-transfer";
import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";

const COPY_SCOPE = "StudioCanvasDropImport";

export const PSD_EXTENSIONS: ReadonlySet<string> = new Set(["psd"]);
export const SCENE_3D_EXTENSIONS: ReadonlySet<string> = new Set(["glb", "gltf", "obj", "skp"]);
export const CHARACTER_VRM_EXTENSIONS: ReadonlySet<string> = new Set(["vrm"]);
export const MOTION_VRMA_EXTENSIONS: ReadonlySet<string> = new Set(["vrma"]);
export const INTERCHANGE_EXTENSIONS: ReadonlySet<string> = new Set(["ora", "cbz", "will", "clip", "cmc"]);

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

/** 끌어 오는 동안(파일 이름은 보이지 않는다) 작업·3D·VRM 파일일 수 있는 형식 표시. */
const DOCUMENT_TRANSFER_TYPES: ReadonlySet<string> = new Set([
  "application/zip", "application/x-zip-compressed", "application/vnd.comicbook+zip",
  "application/vnd.toonstudio.will-v1-bounded+zip", "application/x-photoshop", "application/octet-stream",
  "image/vnd.adobe.photoshop", "model/gltf-binary", "model/gltf+json", "model/obj", "model/vrm",
  "application/vnd.sketchup.skp", "text/plain",
]);

interface StudioCanvasTransferItemLike {
  readonly kind?: string;
  readonly type?: string;
}

/** 놓은 것 가운데 폴더. 브라우저는 놓는 순간에만 알려 주므로 다른 일을 기다리기 전에 부른다. */
export function studioDroppedFolders(items: ArrayLike<DataTransferItem> | null | undefined): readonly FileSystemDirectoryEntry[] {
  return Array.from(items ?? []).flatMap((item) => {
    const entry = typeof item.webkitGetAsEntry === "function" ? item.webkitGetAsEntry() : null;
    return entry?.isDirectory === true ? [entry as FileSystemDirectoryEntry] : [];
  });
}

export function studioTransferMayCarryCanvasDocument(
  items: ArrayLike<StudioCanvasTransferItemLike> | null | undefined,
): boolean {
  if (!items) return false;
  for (let index = 0; index < items.length; index += 1) {
    const item = items[index];
    const mime = (item?.type ?? "").split(";")[0]?.trim().toLowerCase() ?? "";
    if (item?.kind === "file" && DOCUMENT_TRANSFER_TYPES.has(mime)) return true;
  }
  return false;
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
