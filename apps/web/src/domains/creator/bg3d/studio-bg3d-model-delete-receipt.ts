/** 모델 삭제와 개인 보관함 저장은 같은 라이브러리 write lock 안에서 서로의 정본을 다시 확인한다. */
import { translateCurrentBilingualValue } from "@/shared/lib/i18n-bilingual-copy";
import { parseStudioBg3dMaterialLibraryManifest } from "./studio-bg3d-material-library-schema";
import type { Bg3dModelDeletionReceipt } from "./bg3d-model-library";
import type { StudioBg3dLibrariesAuthority } from "./studio-bg3d-libraries-sqlite-opfs-authority";

export class StudioBg3dPersonalLibrarySourceInUseError extends Error {
  constructor(source: "materials" | "propTemplates" = "materials") {
    super(source === "propTemplates"
      ? translateCurrentBilingualValue("StudioStagePropTemplates", "내 소품 조합에서 이 모델을 사용하고 있어요. 조합을 먼저 삭제해 주세요.",
        "This model is used in My prop sets. Remove the set first.")
      : "개인 재질 보관함에서 이 모델의 원본을 사용하고 있어요. 해당 재질을 개인 재질함에서 먼저 제거한 뒤 모델을 삭제해 주세요.");
    this.name = "StudioBg3dPersonalLibrarySourceInUseError";
  }
}
export async function createStudioBg3dModelDeleteReceipt(authority: StudioBg3dLibrariesAuthority,
  record: { readonly id: string; readonly contentHash: `sha256:${string}` }, deletedAt: number): Promise<Bg3dModelDeletionReceipt> {
  const source = await studioBg3dPersonalModelUse(authority, [record]);
  if (source) throw new StudioBg3dPersonalLibrarySourceInUseError(source);
  return { id: record.contentHash, contentHash: record.contentHash, storageModelId: record.id, deletedAt };
}
export async function studioBg3dPersonalModelUse(authority: StudioBg3dLibrariesAuthority,
  records: readonly { readonly id: string; readonly contentHash: `sha256:${string}` }[]): Promise<"materials" | "propTemplates" | null> {
  const library = parseStudioBg3dMaterialLibraryManifest(await authority.readManifest("materials"));
  const ids = new Set(records.map(record => record.id)), hashes = new Set<string>(records.map(record => record.contentHash));
  if (library.entries.some(entry => ids.has(entry.source.modelId) || hashes.has(entry.source.attachment.hash))) return "materials";
  const raw = await authority.readManifest("propTemplates");
  if (raw === null) return null;
  const { readStagePropTemplates } = await import("./studio-stage-prop-template-records");
  return readStagePropTemplates(raw).refs.some(hash => hashes.has(hash)) ? "propTemplates" : null;
}
