import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { readStudioCuttoonEditorHostSource } from "../studio-cuttoon-editor/read-studio-cuttoon-editor-source";

function source(relative: string): string {
  return readFileSync(new URL(relative, import.meta.url), "utf8");
}

describe("palette, Brand Kit and clip product SQLite authority", () => {
  it("routes both product panels to V12 repositories with no legacy boot read", () => {
    const palettePanel = source("../StudioPaletteLibraryPanel.tsx");
    const brandPanel = source("../StudioBrandKitPanel.tsx");

    expect(palettePanel).toContain("getProductStudioPaletteSqliteRepository");
    expect(palettePanel).not.toContain("globalThis.localStorage");
    expect(palettePanel).not.toContain("listPalettes(");
    expect(palettePanel).not.toContain("savePalette(");
    expect(brandPanel).toContain("getProductStudioBrandKitSqliteRepository");
    expect(brandPanel).toContain("getProductStudioPaletteSqliteRepository");
    expect(brandPanel).not.toContain("globalThis.localStorage");
    expect(brandPanel).not.toContain("listBrandKits(");
    expect(brandPanel).not.toContain("listPalettes(");
  });

  it("routes the editor's AI palette and clip list/save/delete to queued repositories", () => {
    const page = readStudioCuttoonEditorHostSource("host-relative");
    const host = source("../StudioCuttoonEditorHost.tsx");
    const persistence = source("../cuttoon-editor/slices/useWorkspacePersistenceSlice.ts");
    const aiPalette = source("../cuttoon-editor/slices/useImageAiAndDialogueSlice.ts");
    const clipLibrary = source("../cuttoon-editor/useStudioSavedClipLibrary.ts");
    const pixelSelection = source("../cuttoon-editor/slices/usePixelSelectionSlice.ts");
    const layerHelpers = source("../cuttoon-edit/studio-host-layer-and-canvas-sync-helpers.ts");

    expect(host).toContain("const workspacePersistenceSlice = useWorkspacePersistenceSlice({");
    expect(host).toMatch(/const pixelSelectionSlice = usePixelSelectionSlice\(\{[^}]*workspacePersistenceSlice/u);
    expect(host).toContain("const imageAiAndDialogueSlice = useImageAiAndDialogueSlice({");
    expect(persistence).toContain("useStudioSavedClipLibrary({");
    expect(persistence).toContain("ownerId: studioAuthUserId, ownerScope: currentWorkspaceOwnerScope, documentKey: autosaveKey");
    expect(persistence).toContain('ready: editorNavigationCrdtSlice.studioAuthReady, open: workspacePanelsSlice.menu === "clip"');
    expect(persistence).toContain("clips, commitSavedClipMutation, isClipLibraryCurrent");
    expect(aiPalette).toMatch(/import\(\s*["']\.\.\/\.\.\/color\/palette-sqlite-repository["']\s*\)/u);
    expect(aiPalette).toContain("await getProductStudioPaletteSqliteRepository().save(palette)");
    expect(clipLibrary).toMatch(/import\(\s*["']\.\.\/workspace\/saved-clip-sqlite-repository["']\s*\)/u);
    expect(clipLibrary).toContain("module.getProductStudioSavedClipSqliteRepository(identity.ownerScope)");
    expect(clipLibrary).toContain("session.tail.then(run, run)");
    expect(clipLibrary).toContain("repository.list()");
    expect(clipLibrary).toContain("repository.subscribe(() => { void reload(); })");
    expect(pixelSelection).toContain("prepareStudioSavedClipElements(clip.els)");
    expect(pixelSelection).toContain("repository.save(preparedClip())");
    expect(pixelSelection).toContain("if (!isClipLibraryCurrent()) return;");
    expect(pixelSelection).toContain("if (!target || !isClipLibraryCurrent(target)) return;");
    expect(pixelSelection).toContain("runStudioDeleteClip({ id, commitSavedClipMutation, deleteInMemory: deleteSavedClipInMemory })");
    expect(layerHelpers).toContain("export function runStudioDeleteClip(");
    expect(layerHelpers).toContain("(repository) => repository.delete(input.id)");
    const product = [page, clipLibrary, aiPalette, pixelSelection].join("\n");
    for (const legacy of ["savePalette", "listClips", "saveClip", "removeClip"]) {
      expect(product).not.toContain(legacy + "(globalThis.localStorage");
    }
    expect(clipLibrary).not.toContain("localStorage");
    expect(layerHelpers).not.toContain("globalThis.localStorage");
  });

  it("pins three separate V12 KV namespaces to the shared database handle", () => {
    const palette = source("./palette-sqlite-repository.ts");
    const brand = source("../workspace/brand-kit-sqlite-repository.ts");
    const clip = source("../workspace/saved-clip-sqlite-repository.ts");

    expect(palette).toContain('"studio-named-palettes-v12"');
    expect(brand).toContain('"studio-brand-kits-v12"');
    expect(clip).toContain('"studio-saved-clips-v12"');
    for (const repository of [palette, brand, clip]) {
      expect(repository).toContain("acquireStudioLocalDatabase");
      expect(repository).toContain("mutationTail.then(work, work)");
      expect(repository).not.toContain("localStorage");
      expect(repository).not.toContain("indexedDB");
    }
  });

  it("keeps durable failure, memory-only state and stale-generation rejection visible", () => {
    const palettePanel = source("../StudioPaletteLibraryPanel.tsx");
    const brandPanel = source("../StudioBrandKitPanel.tsx");
    const clipLibrary = source("../cuttoon-editor/useStudioSavedClipLibrary.ts");
    const aiPalette = source("../cuttoon-editor/slices/useImageAiAndDialogueSlice.ts");
    const messages = source("../studio-host-status-i18n.ts");

    expect(palettePanel).toContain("data-studio-palette-authority");
    expect(palettePanel).toContain("현재 탭 메모리 임시");
    expect(palettePanel).toContain("loadGenerationRef");
    expect(palettePanel).toContain("mutationGenerationRef");
    expect(brandPanel).toContain("data-studio-brand-kit-authority");
    expect(brandPanel).toMatch(/storageState === "memory"\s*\?\s*creatorStorageText\("현재 탭에만 유지 · 새로고침하면 사라짐"/u);
    expect(brandPanel).toContain("This tab only · lost on refresh");
    expect(brandPanel).toContain('panelStatusText("studio.panelStatus.brandKit.saveFailedMemoryOnly"');
    expect(brandPanel).toContain('<StudioDeviceStorageMessage message={error} />');
    expect(brandPanel).toContain("paletteLoadGenerationRef");
    // 원고·계정이 바뀌면 세션 자체가 폐기되며, 동일 세션의 읽기도 쓰기 뒤에는 채택하지 않는다.
    expect(clipLibrary).toContain("[ownerId, ownerScope, account, documentKey, ready]");
    expect(clipLibrary).toContain("active.current === session && getAuthUserId() === identity.ownerId");
    expect(clipLibrary).toContain("if (active.current && !active.current.current()) active.current = null");
    expect(clipLibrary).toContain("if (!valid() || revision !== session.revision) return");
    expect(clipLibrary).toContain('if (!current.current()) return "rejected"');
    expect(clipLibrary).toContain('return publish(session, await persisted(repository), "durable")');
    expect(clipLibrary).toContain('cause.code !== "unavailable"');
    expect(clipLibrary).toContain('return publish(session, next, "memory")');
    expect(clipLibrary).toContain('translateNow("studio.hostStatus.clipSaveFallback"');
    expect(messages).toContain("클립 변경을 현재 탭 메모리에만 유지해요. 새로고침하면 사라져요");
    expect(aiPalette).toContain("generation !== aiPaletteSaveGenerationRef.current");
    expect(aiPalette).toContain("setAiPaletteSuggestSavedMsg(null)");
    expect(aiPalette).toContain('t("studio.hostStatus.paletteSaveFailed"');
    expect(messages).toContain("제안은 현재 탭 메모리에만 남고 라이브러리에는 저장되지 않았어요");
  });
});
