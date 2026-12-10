/** 모델 삭제와 재질함 저장은 같은 라이브러리 write lock 안에서 서로의 정본을 다시 확인한다. */
import { parseStudioBg3dMaterialLibraryManifest } from "./studio-bg3d-material-library-schema";
import type { Bg3dModelDeletionReceipt } from "./bg3d-model-library";
import type { StudioBg3dLibrariesAuthority } from "./studio-bg3d-libraries-sqlite-opfs-authority";

export class StudioBg3dPersonalMaterialSourceInUseError extends Error {
  constructor() {
    super("개인 재질 보관함에서 이 모델의 원본을 사용하고 있어요. 해당 재질을 개인 재질함에서 먼저 제거한 뒤 모델을 삭제해 주세요.");
    this.name = "StudioBg3dPersonalMaterialSourceInUseError";
  }
}
export async function createStudioBg3dModelDeleteReceipt(authority: StudioBg3dLibrariesAuthority,
  record: { readonly id: string; readonly contentHash: `sha256:${string}` }, deletedAt: number): Promise<Bg3dModelDeletionReceipt> {
  if (await studioBg3dPersonalMaterialsUseModels(authority, [record]))
    throw new StudioBg3dPersonalMaterialSourceInUseError();
  return { id: record.contentHash, contentHash: record.contentHash, storageModelId: record.id, deletedAt };
}
export async function studioBg3dPersonalMaterialsUseModels(authority: StudioBg3dLibrariesAuthority,
  records: readonly { readonly id: string; readonly contentHash: `sha256:${string}` }[]): Promise<boolean> {
  const library = parseStudioBg3dMaterialLibraryManifest(await authority.readManifest("materials"));
  const ids = new Set(records.map(record => record.id)), hashes = new Set<string>(records.map(record => record.contentHash));
  return library.entries.some(entry => ids.has(entry.source.modelId) || hashes.has(entry.source.attachment.hash));
}
