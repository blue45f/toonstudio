import { loadStudioBrushLibrarySqliteRepository } from "../../project/page-editor-runtime-loaders";
import { createBrushStudioV6ExactEditorProgram, migrateBrushStudioV6LegacyMixboxMaterial } from "./brush-studio-authoring-document";

/** Read only: opening never rewrites the saved library entry or guesses a similar recipe. */
export async function loadBrushStudioSavedMaterial(id: string) {
  if (!id.trim() || id.length > 240) throw new Error("브러시 식별자를 읽을 수 없어요.");
  const { openProductBrushLibraryRepository } = await loadStudioBrushLibrarySqliteRepository();
  const product = await openProductBrushLibraryRepository();
  const saved = await product.repository.getById(id);
  if (!saved || saved.id !== id) throw new Error("저장된 브러시 원본을 찾지 못했어요. 기본 브러시로 바꾸지 않았어요.");
  if (!saved.enginePrograms?.material) {
    throw new Error("이 브러시의 원본 엔진 편집은 아직 지원하지 않아요. 원본은 그대로 사용할 수 있어요.");
  }
  try {
    return {
      program: createBrushStudioV6ExactEditorProgram(saved.enginePrograms.material, saved.id, saved.name, saved),
      persistent: product.authority === "sqlite",
    };
  } catch (error) {
    const migration = migrateBrushStudioV6LegacyMixboxMaterial(saved.enginePrograms.material);
    if (!migration) throw error;
    return {
      program: createBrushStudioV6ExactEditorProgram(migration.material, saved.id, saved.name, saved),
      persistent: product.authority === "sqlite",
      migration: { ...migration, sourceSavedBrush: JSON.stringify(saved) },
    };
  }
}
