import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { readStudioCuttoonEditorSource } from "../studio-cuttoon-editor/read-studio-cuttoon-editor-source";

function source(fileName: string): string {
  return readFileSync(new URL(fileName, import.meta.url), "utf8");
}

function sourceSection(
  contents: string,
  startMarker: string,
  endMarker: string,
): string {
  const start = contents.indexOf(startMarker);
  const end = contents.indexOf(endMarker, start + startMarker.length);
  if (start < 0 || end < 0) {
    throw new Error(`Source boundary markers were not found: ${startMarker} -> ${endMarker}`);
  }
  return contents.slice(start, end);
}

const studioPage = readStudioCuttoonEditorSource();
const menubar = source("../StudioMenubarContent.tsx");
const studioPageModalLazyBoundaries = source("./page-modal-lazy-boundaries.ts");
const menuCatalogue = source("../studio-main-menu-items-document.ts");
const archiveApply = source("../studio-archive-import-apply.ts");
const deviceProfile = source("./document-import-device-profile.ts");
const interchangeCommit = source("./document-interchange-commit.ts");
const interchangePreview = source("./document-interchange-preview.ts");
const pageSetAdmission = source("../page/studio-page-set-commit-admission.ts");

describe("Studio document interchange UI boundary", () => {
  // 회귀 가드(2026-07-24): 가져오기 파일 입력이 "프로젝트 도구" 패널(projectActionsOpen) 조건 안에
  // 들어가 있으면, 파일 메뉴의 가져오기 항목이 부르는 ref.current?.click()이 패널이 닫혀 있을 때
  // null 이라 조용히 무시된다(실측된 "가져오기 아무 반응 없음" 버그). 네 입력은 반드시 패널 게이트
  // 앞(=항상 마운트)에 있어야 한다.
  it("always mounts the four import file inputs on StudioPage, not behind menubar/panel gates", () => {
    // 2026-07-24 hardening: inputs live on StudioPage root so LazyStudioMenubarContent
    // chunk load timing cannot leave File → 가져오기 as a silent no-op.
    expect(studioPage).toContain('data-studio-document-import-inputs="true"');
    for (const ref of [
      "ref={projectImportInputRef}",
      "ref={projectArchiveImportInputRef}",
      "ref={psdImportInputRef}",
      "ref={interchangeImportInputRef}",
    ]) {
      expect(studioPage.indexOf(ref), `${ref} must exist on StudioPage`).toBeGreaterThan(0);
    }
    // Menubar must not re-gate inputs behind projectActionsOpen (no duplicate JSX refs there).
    const gate = menubar.indexOf("projectActionsOpen &&");
    expect(gate).toBeGreaterThan(0);
    for (const ref of [
      "ref={projectImportInputRef}",
      "ref={projectArchiveImportInputRef}",
      "ref={psdImportInputRef}",
      "ref={interchangeImportInputRef}",
    ]) {
      expect(menubar.includes(ref), `${ref} must not re-mount inside menubar`).toBe(false);
    }
    // 파일 메뉴 요청 핸들러가 각 ref 를 직접 click 한다 (null 시 사용자에게 안내).
    expect(studioPage).toContain("projectImportInputRef.current.click()");
    expect(studioPage).toContain("psdImportInputRef.current.click()");
    expect(studioPage).toContain("interchangeImportInputRef.current.click()");
  });

  it("connects the ORA/CBZ/WILL menu command to one format-scoped file input", () => {
    const menuItem = sourceSection(
      menuCatalogue,
      'id: "import-ora-cbz"',
      'id: "project"',
    );
    const input = sourceSection(
      studioPage,
      'data-studio-document-import-inputs="true"',
      "{pendingInterchangeImport ?",
    );

    expect(menuItem).toContain("state.interchangeImportBusy");
    expect(menuItem).toContain("state.collaborationDocumentLocked");
    expect(menuItem).toContain("ui.requestInterchangeImport()");
    expect(studioPage).toContain("interchangeImportInputRef.current.click()");
    expect(input).toContain(
      'accept=".ora,.cbz,.will,.clip,.cmc,image/openraster,application/vnd.comicbook+zip,application/vnd.toonstudio.will-v1-bounded+zip,application/octet-stream"',
    );
    // 여러 쪽짜리 CLIP 작품은 작품 파일과 페이지 파일을 함께 고른다.
    expect(input).toMatch(/ref=\{interchangeImportInputRef\}\s+type="file"\s+multiple\s/u);
    expect(input).toContain("handleImportInterchangeArchive(event)");
    expect(input).toContain('aria-label="OpenRaster, CBZ, WILL v1 또는 CLIP 가져오기"');
  });

  it("loads archive codecs and the loss adapter only after selection and makes parsing cancellable", () => {
    const interchangeCancel = readFileSync(
      new URL("../runtime-leaves/studio-interchange-import-cancel.ts", import.meta.url),
      "utf8",
    );
    const cancelFlow = sourceSection(
      studioPage,
      "function cancelInterchangeImport()",
      "async function handleImportInterchangeArchive",
    );
    const importFlow = sourceSection(
      studioPage,
      "async function handleImportInterchangeArchive",
      "// PSD 레이어 가져오기",
    );

    expect(cancelFlow).toContain("cancelStudioInterchangeImport(input)");
    expect(interchangeCancel).toContain("export function cancelStudioInterchangeImport");
    expect(interchangeCancel).toContain("interchangeImportAbortRef.current?.abort()");
    expect(interchangeCancel).toContain("setInterchangeImportBusy(false)");
    expect(importFlow).toContain("const controller = new AbortController()");
    expect(importFlow).toMatch(/import\("\.\.\/project\/document-interchange-commit"\)/u);
    expect(importFlow).toMatch(/import\("\.\.\/project\/document-import-device-profile"\)/u);
    expect(importFlow).toContain('"../workspace/will-v1-import-bridge"');
    expect(importFlow).toContain("inspectStudioWillV1Import(file, file.name, {");
    expect(importFlow).toContain("inspectStudioDocumentInterchangeArchive(file, {");
    expect(interchangeCommit).toContain('import("../studio-openraster-interchange")');
    expect(interchangeCommit).toContain('import("../workspace/cbz-interchange")');
    expect(interchangeCommit).toContain('import("./document-interchange-preview")');
    expect(interchangePreview).not.toContain('from "../studio-archive-import-apply"');
    expect(interchangeCommit).not.toContain('from "./studio-pages"');
    expect(interchangeCommit).toContain("importStudioOpenRaster(file, {");
    expect(interchangeCommit).toContain("limits: options.openRasterLimits");
    expect(interchangeCommit).toContain("importStudioCbz(file, {");
    expect(interchangeCommit).toContain("limits: options.cbzLimits");
    expect(importFlow).toContain("signal: controller.signal");
    expect(importFlow).toContain("controller.signal.aborted");
    expect(importFlow).toContain("interchangeImportAbortRef.current !== controller");
    expect(importFlow).toContain("documentImportOperationRef.current !== null");
    expect(importFlow).toContain('kind: "archive-inspect"');
  });

  it("routes PSD through the shared loss preview instead of a native confirm dialog", () => {
    const psdFlow = sourceSection(
      studioPage,
      "async function handleImportPsd",
      "function dismissPendingInterchangeImport",
    );

    expect(psdFlow).toMatch(/import\("\.\.\/project\/document-interchange-preview"\)/u);
    expect(psdFlow).toContain("createStudioPsdImportLossPreview(file.name, result");
    expect(psdFlow).toContain('setPendingInterchangeImport({ kind: "psd"');
    expect(psdFlow).not.toMatch(/\b(?:globalThis\.)?confirm\s*\(/u);
  });

  it("keeps ORA placement selectable while importing every CBZ image as a new page batch", () => {
    const applyFlow = sourceSection(
      studioPage,
      "async function applyPendingInterchangeImport",
      "const pendingBrushDelete =",
    );
    const openRasterApply = sourceSection(
      interchangeCommit,
      'pending.kind === "ora"',
      "const drafts = await runtime.prepareStudioCbzImportPages",
    );
    const cbzApply = sourceSection(
      interchangeCommit,
      "const drafts = await runtime.prepareStudioCbzImportPages",
      "return {\n    pages,",
    );

    expect(applyFlow).toMatch(/import\("\.\.\/project\/document-interchange-commit"\)/u);
    expect(applyFlow).toContain("prepareStudioDocumentInterchangeCommit(pending");
    expect(applyFlow).toContain("commitImportedPages(draft.pages)");
    expect(interchangeCommit).toContain('import("../studio-archive-import-apply")');
    expect(openRasterApply).toContain('options.choice === "current-page"');
    expect(openRasterApply).toContain("elements: [...page.elements, ...draft.elements]");
    expect(openRasterApply).toContain("const page = importedPage(draft, options)");
    expect(openRasterApply).toContain("pages.splice(index + 1, 0, page)");

    expect(cbzApply).toContain("const addedPages = drafts.map");
    expect(cbzApply).toContain("pages.splice(index + 1, 0, ...addedPages)");
    expect(interchangeCommit).toContain("selectedPageId: addedPages[0].id");
    expect(cbzApply).not.toContain("options.choice");
  });

  it("renders one shared loss dialog and preserves mobile/desktop project embed budgets", () => {
    const dialog = sourceSection(
      studioPage,
      "{pendingInterchangeImport ? (",
      "\n    </>\n  );\n}",
    );

    expect(studioPage).toContain("./project/page-modal-lazy-boundaries");
    expect(studioPageModalLazyBoundaries).toContain('import("../StudioInterchangeLossPreviewDialog")');
    expect(dialog).toContain("<LazyStudioInterchangeLossPreviewDialog");
    expect(dialog).toContain("preview={pendingInterchangeImport.preview}");
    expect(dialog).toContain('pendingInterchangeImport.kind === "cbz"');
    expect(dialog).toContain('pendingInterchangeImport.kind === "will-v1"');
    expect(dialog).toContain("STUDIO_WILL_V1_IMPORT_PLACEMENT_CHOICES.map");
    expect(dialog).toContain("interchangeImportChoice");
    expect(dialog).toContain(": STUDIO_INTERCHANGE_IMPORT_PLACEMENT_CHOICES");
    expect(dialog).toContain("onConfirm={(choiceId) => void applyPendingInterchangeImport(choiceId)}");
    expect(dialog).toContain("onCancel={dismissPendingInterchangeImport}");
    expect(studioPage).toContain("studioDocumentImportDeviceProfile(isMobile, pages.length)");
    expect(studioPage).toContain("openRasterLimits: deviceProfile.openRasterLimits");
    expect(studioPage).toContain("cbzLimits: deviceProfile.cbzLimits");
    expect(studioPage).toContain("maxEmbeddedBytes: deviceProfile.maxEmbeddedBytes");
    expect(studioPage).toContain("const pageSetError = studioAuthoringDocumentError({ pagesList: nextPages }) ?? studioPageSetCommitAdmissionError(pagesHistoryRef.current[pagesHiRef.current] ?? pages, nextPages)");
    expect(studioPage).toContain("if (pageSetError)");
    expect(pageSetAdmission).toContain("after.length > STUDIO_PROJECT_MAX_PAGES");
    expect(pageSetAdmission).toContain("studioPageCanvasHeightAdmissionError(page.canvasH)");
    expect(pageSetAdmission).toContain("Number.isFinite(height) && height > 0 && height <= STUDIO_PROJECT_MAX_CANVAS_HEIGHT");
    expect(deviceProfile).toContain("(mobile ? 64 : 128) * MiB");
    expect(deviceProfile).toContain("Math.floor(maxEmbeddedBytes * 3 / 4) - 64 * 1024");
    expect(deviceProfile).toContain("STUDIO_PROJECT_MAX_PAGES - currentPageCount");
    expect(archiveApply).toContain("const DEFAULT_MAX_EMBEDDED_BYTES = 128 * 1024 * 1024");
  });
});
