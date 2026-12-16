"use no memo";
import "./studio-host-status-i18n";
import { StudioColorProofProvider } from "./color/StudioColorProofContext";
import { Suspense } from "react";
import {
  StudioFormalSaveDialogMount as StudioFormalSaveDialog
} from "./save-first/StudioFormalSaveDialogMount";
import { studioAiSuperSuiteModalLoader } from "./ai/studio-ai-super-suite-loader";
import { runStudioApplyOneLineDirectorBundle } from "./cuttoon-edit/studio-host-director-bundle-helpers";
import { StudioWebtoonAssistantModal } from "./assistant/StudioWebtoonAssistantModal";
import { StudioCanvasEyedropperProvider } from "./drawing/StudioCanvasEyedropperProvider";
import { StudioFilterDialogIntentContext } from "./filter/filter-dialog-intent";
import { preloadStudioFilterDialog } from "./studio-page-lazy-ui";
import { StudioDccWorkbenchRoute } from "./studio-router/StudioDccWorkbenchRoute";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import type { LegacyStudioEditorAdapterProps } from "./studio-legacy-editor-adapter";
import { bi } from "./cuttoon-editor/host/bi";
import { createEditorForwardSlots } from "./cuttoon-editor/host/editorForwardSlots";
import { useEditorSlice01 } from "./cuttoon-editor/slices/editorSlice01";
import { useEditorSlice02 } from "./cuttoon-editor/slices/editorSlice02";
import { useEditorSlice03 } from "./cuttoon-editor/slices/editorSlice03";
import { useEditorSlice04 } from "./cuttoon-editor/slices/editorSlice04";
import { useEditorSlice05 } from "./cuttoon-editor/slices/editorSlice05";
import { useEditorSlice06 } from "./cuttoon-editor/slices/editorSlice06";
import { useEditorSlice07 } from "./cuttoon-editor/slices/editorSlice07";
import { useEditorSlice08 } from "./cuttoon-editor/slices/editorSlice08";
import { useEditorSlice09 } from "./cuttoon-editor/slices/editorSlice09";
import { useEditorSlice10 } from "./cuttoon-editor/slices/editorSlice10";
import { useEditorSlice11 } from "./cuttoon-editor/slices/editorSlice11";
import { useEditorSlice12 } from "./cuttoon-editor/slices/editorSlice12";
import { useEditorSlice13 } from "./cuttoon-editor/slices/editorSlice13";
import { useEditorSlice14 } from "./cuttoon-editor/slices/editorSlice14";
import { useEditorSlice15 } from "./cuttoon-editor/slices/editorSlice15";
import { useEditorSlice16 } from "./cuttoon-editor/slices/editorSlice16";
import { useEditorSlice17 } from "./cuttoon-editor/slices/editorSlice17";
import { useEditorSlice18 } from "./cuttoon-editor/slices/editorSlice18";
import { useEditorSlice19 } from "./cuttoon-editor/slices/editorSlice19";
import { useEditorSlice20 } from "./cuttoon-editor/slices/editorSlice20";
import { useEditorSlice21 } from "./cuttoon-editor/slices/editorSlice21";
import { useEditorSlice22 } from "./cuttoon-editor/slices/editorSlice22";
import { useEditorSlice23 } from "./cuttoon-editor/slices/editorSlice23";
import { useEditorSlice24 } from "./cuttoon-editor/slices/editorSlice24";
import { useEditorSlice25 } from "./cuttoon-editor/slices/editorSlice25";
import { useEditorSlice26 } from "./cuttoon-editor/slices/editorSlice26";
import { useEditorSlice27 } from "./cuttoon-editor/slices/editorSlice27";
import { useEditorSlice28 } from "./cuttoon-editor/slices/editorSlice28";
import { useEditorSlice29 } from "./cuttoon-editor/slices/editorSlice29";
import { useEditorSlice30 } from "./cuttoon-editor/slices/editorSlice30";
import { useEditorSlice31 } from "./cuttoon-editor/slices/editorSlice31";
import { useEditorSlice32 } from "./cuttoon-editor/slices/editorSlice32";
import { useEditorSlice33 } from "./cuttoon-editor/slices/editorSlice33";
import { useEditorSlice34 } from "./cuttoon-editor/slices/editorSlice34";
import { useEditorSlice35 } from "./cuttoon-editor/slices/editorSlice35";
import { useEditorSlice36 } from "./cuttoon-editor/slices/editorSlice36";
import { useEditorSlice37 } from "./cuttoon-editor/slices/editorSlice37";
import { useEditorSlice38 } from "./cuttoon-editor/slices/editorSlice38";
import { useEditorSlice39 } from "./cuttoon-editor/slices/editorSlice39";
import { useEditorSlice40 } from "./cuttoon-editor/slices/editorSlice40";
import { useEditorSlice41 } from "./cuttoon-editor/slices/editorSlice41";
import { useEditorSlice42 } from "./cuttoon-editor/slices/editorSlice42";
import { useEditorSlice43 } from "./cuttoon-editor/slices/editorSlice43";
import { useEditorSlice44 } from "./cuttoon-editor/slices/editorSlice44";
import { useEditorSlice45 } from "./cuttoon-editor/slices/editorSlice45";
import { useEditorSlice46 } from "./cuttoon-editor/slices/editorSlice46";
import { useEditorSlice47 } from "./cuttoon-editor/slices/editorSlice47";
import { useEditorSlice48 } from "./cuttoon-editor/slices/editorSlice48";
import { useEditorSlice49 } from "./cuttoon-editor/slices/editorSlice49";
import { useEditorSlice50 } from "./cuttoon-editor/slices/editorSlice50";

const StudioAiSuperSuiteModal = lazyRetry(studioAiSuperSuiteModalLoader.load, "StudioAiSuperSuiteModal");
export function StudioCuttoonEditor({ remixId, studioRoute, renderEpisodeHandoff }: LegacyStudioEditorAdapterProps) {
  const props: LegacyStudioEditorAdapterProps = { remixId, studioRoute, renderEpisodeHandoff };
  // Fresh per render: closures created during this render resolve forward slots to this render's
  // functions, matching the hoisted function-declaration semantics of the original single component.
  const forwardSlots = createEditorForwardSlots();
  const editorSlice01 = useEditorSlice01({ props, forwardSlots });
  const editorSlice02 = useEditorSlice02({ props, editorSlice01, forwardSlots });
  const editorSlice03 = useEditorSlice03({ props, editorSlice01, editorSlice02, forwardSlots });
  const editorSlice04 = useEditorSlice04({
    props, editorSlice01, editorSlice02, editorSlice03, forwardSlots
  });
  const editorSlice05 = useEditorSlice05({
    editorSlice01, editorSlice02, editorSlice03, editorSlice04, forwardSlots
  });
  const editorSlice06 = useEditorSlice06({ editorSlice01, editorSlice03, editorSlice05, forwardSlots });
  const editorSlice07 = useEditorSlice07({
    props, editorSlice01, editorSlice02, editorSlice03, editorSlice04, editorSlice05, editorSlice06,
    forwardSlots
  });
  const editorSlice08 = useEditorSlice08({
    props, editorSlice01, editorSlice02, editorSlice03, editorSlice04, editorSlice07, forwardSlots
  });
  const editorSlice09 = useEditorSlice09({
    props, editorSlice01, editorSlice02, editorSlice03, editorSlice04, editorSlice05, editorSlice07,
    editorSlice08, forwardSlots
  });
  const editorSlice10 = useEditorSlice10({
    props, editorSlice01, editorSlice02, editorSlice04, editorSlice09, forwardSlots
  });
  const editorSlice11 = useEditorSlice11({
    props, editorSlice01, editorSlice02, editorSlice04, editorSlice05, editorSlice06, editorSlice07,
    editorSlice09, editorSlice10, forwardSlots
  });
  const editorSlice12 = useEditorSlice12({ editorSlice01, editorSlice05, forwardSlots });
  const editorSlice13 = useEditorSlice13({
    props, editorSlice01, editorSlice02, editorSlice05, editorSlice11, editorSlice12, forwardSlots
  });
  const editorSlice14 = useEditorSlice14({
    editorSlice01, editorSlice02, editorSlice04, editorSlice05, editorSlice08, editorSlice09, editorSlice13,
    forwardSlots
  });
  const editorSlice15 = useEditorSlice15({
    editorSlice01, editorSlice02, editorSlice05, editorSlice06, editorSlice07, editorSlice12, editorSlice13,
    editorSlice14, forwardSlots
  });
  const editorSlice16 = useEditorSlice16({
    editorSlice01, editorSlice04, editorSlice06, editorSlice13, editorSlice14, editorSlice15, forwardSlots
  });
  const editorSlice17 = useEditorSlice17({
    editorSlice01, editorSlice12, editorSlice13, editorSlice14, editorSlice15, editorSlice16
  });
  const editorSlice18 = useEditorSlice18({
    editorSlice01, editorSlice03, editorSlice04, editorSlice06, editorSlice13, editorSlice14, editorSlice15,
    editorSlice16, editorSlice17, forwardSlots
  });
  const editorSlice19 = useEditorSlice19({
    editorSlice01, editorSlice02, editorSlice04, editorSlice05, forwardSlots
  });
  const editorSlice20 = useEditorSlice20({ editorSlice01, editorSlice04, editorSlice05, editorSlice19 });
  const editorSlice21 = useEditorSlice21({
    editorSlice01, editorSlice02, editorSlice03, editorSlice04, editorSlice05, editorSlice08, editorSlice09,
    editorSlice19, editorSlice20, forwardSlots
  });
  const editorSlice22 = useEditorSlice22({
    editorSlice01, editorSlice02, editorSlice03, editorSlice04, editorSlice05, editorSlice06, editorSlice08,
    editorSlice09, editorSlice11, editorSlice13, editorSlice14, editorSlice15, editorSlice16, editorSlice18,
    editorSlice21, forwardSlots
  });
  const editorSlice23 = useEditorSlice23({
    editorSlice01, editorSlice02, editorSlice03, editorSlice04, editorSlice05, editorSlice08, editorSlice09,
    editorSlice14, editorSlice19, editorSlice22, forwardSlots
  });
  const editorSlice24 = useEditorSlice24({
    props, editorSlice01, editorSlice02, editorSlice03, editorSlice04, editorSlice05, editorSlice07,
    editorSlice08, editorSlice09, editorSlice11, editorSlice19, editorSlice20, editorSlice21, editorSlice22,
    editorSlice23, forwardSlots
  });
  const editorSlice25 = useEditorSlice25({
    editorSlice01, editorSlice02, editorSlice03, editorSlice09, editorSlice11, editorSlice24, forwardSlots
  });
  const editorSlice26 = useEditorSlice26({
    props, editorSlice01, editorSlice02, editorSlice03, editorSlice04, editorSlice05, editorSlice07,
    editorSlice08, editorSlice09, editorSlice11, editorSlice13, editorSlice14, editorSlice15, editorSlice16,
    editorSlice18, editorSlice19, editorSlice21, editorSlice24, editorSlice25, forwardSlots
  });
  const editorSlice27 = useEditorSlice27({
    editorSlice01, editorSlice02, editorSlice04, editorSlice05, editorSlice07, editorSlice13, editorSlice14,
    editorSlice15, editorSlice16, editorSlice18, editorSlice19, editorSlice20, editorSlice21, editorSlice22,
    editorSlice26, forwardSlots
  });
  const editorSlice28 = useEditorSlice28({
    props, editorSlice01, editorSlice02, editorSlice03, editorSlice04, editorSlice05, editorSlice07,
    editorSlice08, editorSlice09, editorSlice11, editorSlice18, editorSlice20, editorSlice21, editorSlice22,
    editorSlice26, editorSlice27, forwardSlots
  });
  const editorSlice29 = useEditorSlice29({
    editorSlice01, editorSlice02, editorSlice03, editorSlice04, editorSlice05, editorSlice08, editorSlice09,
    editorSlice11, editorSlice12, editorSlice13, editorSlice14, editorSlice15, editorSlice16, editorSlice18,
    editorSlice19, editorSlice21, editorSlice22, editorSlice24, editorSlice26, editorSlice27, editorSlice28,
    forwardSlots
  });
  const editorSlice30 = useEditorSlice30({
    editorSlice01, editorSlice02, editorSlice03, editorSlice04, editorSlice05, editorSlice06, editorSlice07,
    editorSlice08, editorSlice09, editorSlice13, editorSlice14, editorSlice19, editorSlice20, editorSlice21,
    editorSlice22, editorSlice23, editorSlice24, editorSlice26, editorSlice27, editorSlice28, editorSlice29,
    forwardSlots
  });
  const editorSlice31 = useEditorSlice31({
    editorSlice01, editorSlice02, editorSlice03, editorSlice04, editorSlice05, editorSlice07, editorSlice22,
    editorSlice25, editorSlice26, editorSlice27, editorSlice28, editorSlice30, forwardSlots
  });
  const editorSlice32 = useEditorSlice32({
    editorSlice01, editorSlice02, editorSlice03, editorSlice04, editorSlice05, editorSlice07, editorSlice09,
    editorSlice11, editorSlice19, editorSlice20, editorSlice21, editorSlice22, editorSlice25, editorSlice26,
    editorSlice27, editorSlice28, editorSlice29, editorSlice30, forwardSlots
  });
  const editorSlice33 = useEditorSlice33({
    editorSlice01, editorSlice02, editorSlice04, editorSlice05, editorSlice11, editorSlice19, editorSlice20,
    editorSlice21, editorSlice22, editorSlice23, editorSlice26, editorSlice27, forwardSlots
  });
  const editorSlice34 = useEditorSlice34({
    editorSlice01, editorSlice02, editorSlice03, editorSlice04, editorSlice05, editorSlice08, editorSlice19,
    editorSlice21, editorSlice22, editorSlice23, editorSlice27, forwardSlots
  });
  const editorSlice35 = useEditorSlice35({
    editorSlice01, editorSlice02, editorSlice03, editorSlice04, editorSlice05, editorSlice06, editorSlice07,
    editorSlice08, editorSlice12, editorSlice13, editorSlice14, editorSlice15, editorSlice16, editorSlice17,
    editorSlice18, editorSlice19, editorSlice21, editorSlice22, editorSlice23, editorSlice24, editorSlice26,
    editorSlice27, editorSlice29, editorSlice34, forwardSlots
  });
  const editorSlice36 = useEditorSlice36({
    editorSlice01, editorSlice02, editorSlice04, editorSlice05, editorSlice06, editorSlice09, editorSlice11,
    editorSlice12, editorSlice13, editorSlice14, editorSlice15, editorSlice16, editorSlice17, editorSlice18,
    editorSlice19, editorSlice21, editorSlice22, editorSlice24, editorSlice26, editorSlice27, editorSlice28,
    editorSlice35, forwardSlots
  });
  const editorSlice37 = useEditorSlice37({
    editorSlice01, editorSlice02, editorSlice04, editorSlice05, editorSlice06, editorSlice07, editorSlice09,
    editorSlice11, editorSlice12, editorSlice13, editorSlice14, editorSlice15, editorSlice16, editorSlice17,
    editorSlice18, editorSlice19, editorSlice20, editorSlice21, editorSlice22, editorSlice23, editorSlice24,
    editorSlice26, editorSlice27, editorSlice28, editorSlice29, editorSlice32, editorSlice33, editorSlice34,
    editorSlice35, editorSlice36, forwardSlots
  });
  const editorSlice38 = useEditorSlice38({
    props, editorSlice01, editorSlice02, editorSlice03, editorSlice04, editorSlice05, editorSlice07,
    editorSlice08, editorSlice09, editorSlice11, editorSlice12, editorSlice15, editorSlice19, editorSlice20,
    editorSlice21, editorSlice22, editorSlice23, editorSlice26, editorSlice27, editorSlice28, editorSlice29,
    editorSlice30, editorSlice32, editorSlice37, forwardSlots
  });
  const editorSlice39 = useEditorSlice39({
    editorSlice01, editorSlice02, editorSlice03, editorSlice04, editorSlice05, editorSlice06, editorSlice07,
    editorSlice08, editorSlice09, editorSlice15, editorSlice19, editorSlice20, editorSlice21, editorSlice22,
    editorSlice23, editorSlice27, editorSlice29, editorSlice30, editorSlice33, editorSlice34, editorSlice35,
    editorSlice38, forwardSlots
  });
  const editorSlice40 = useEditorSlice40({
    editorSlice01, editorSlice02, editorSlice03, editorSlice04, editorSlice05, editorSlice07, editorSlice08,
    editorSlice09, editorSlice14, editorSlice15, editorSlice19, editorSlice20, editorSlice21, editorSlice22,
    editorSlice23, editorSlice24, editorSlice26, editorSlice27, editorSlice28, editorSlice29, editorSlice30,
    editorSlice33, editorSlice34, editorSlice35, editorSlice38, editorSlice39, forwardSlots
  });
  const editorSlice41 = useEditorSlice41({
    editorSlice01, editorSlice02, editorSlice03, editorSlice04, editorSlice05, editorSlice07, editorSlice08,
    editorSlice09, editorSlice11, editorSlice16, editorSlice19, editorSlice21, editorSlice22, editorSlice23,
    editorSlice30, editorSlice34, editorSlice37, editorSlice38, editorSlice39, editorSlice40, forwardSlots
  });
  const editorSlice42 = useEditorSlice42({
    props, editorSlice01, editorSlice02, editorSlice03, editorSlice04, editorSlice08, editorSlice09,
    editorSlice10, editorSlice15, editorSlice16, editorSlice18, editorSlice21, editorSlice26, editorSlice29,
    editorSlice34, editorSlice35, editorSlice41, forwardSlots
  });
  const editorSlice43 = useEditorSlice43({
    editorSlice01, editorSlice02, editorSlice04, editorSlice05, editorSlice06, editorSlice07, editorSlice08,
    editorSlice09, editorSlice13, editorSlice14, editorSlice16, editorSlice21, editorSlice23, editorSlice24
  });
  const editorSlice44 = useEditorSlice44({
    editorSlice01, editorSlice02, editorSlice05, editorSlice09, editorSlice11, editorSlice26
  });
  const editorSlice45 = useEditorSlice45({
    editorSlice01, editorSlice02, editorSlice03, editorSlice04, editorSlice05, editorSlice06, editorSlice07,
    editorSlice08, editorSlice09, editorSlice11, editorSlice13, editorSlice14, editorSlice20, editorSlice21,
    editorSlice22, editorSlice23, editorSlice24, editorSlice25, editorSlice26, editorSlice27, editorSlice28,
    editorSlice29, editorSlice30, editorSlice31, editorSlice32, editorSlice33, editorSlice34, editorSlice35,
    editorSlice37, editorSlice38, editorSlice39, editorSlice40, editorSlice41, editorSlice42, editorSlice44
  });
  const editorSlice46 = useEditorSlice46({
    editorSlice01, editorSlice02, editorSlice03, editorSlice04, editorSlice05, editorSlice06, editorSlice07,
    editorSlice12, editorSlice14, editorSlice15, editorSlice19, editorSlice20, editorSlice21, editorSlice22,
    editorSlice26, editorSlice27, editorSlice28, editorSlice29, editorSlice30, editorSlice32, editorSlice34,
    editorSlice35, editorSlice37, editorSlice39, editorSlice41, editorSlice45, forwardSlots
  });
  const editorSlice47 = useEditorSlice47({ editorSlice05, editorSlice13, editorSlice14, editorSlice15 });
  const editorSlice48 = useEditorSlice48({ editorSlice01, editorSlice02, editorSlice15, editorSlice21 });
  const editorSlice49 = useEditorSlice49({
    editorSlice01, editorSlice02, editorSlice03, editorSlice04, editorSlice05, editorSlice06, editorSlice09,
    editorSlice11, editorSlice12, editorSlice13, editorSlice14, editorSlice15, editorSlice16, editorSlice23,
    editorSlice25, editorSlice26, editorSlice27, editorSlice28, editorSlice29, editorSlice30, editorSlice32,
    editorSlice34, editorSlice35, editorSlice37, editorSlice38, editorSlice39, editorSlice42, editorSlice43
  });
  const editorSlice50 = useEditorSlice50({
    props, editorSlice01, editorSlice02, editorSlice03, editorSlice04, editorSlice05, editorSlice06,
    editorSlice07, editorSlice08, editorSlice09, editorSlice11, editorSlice12, editorSlice13, editorSlice14,
    editorSlice15, editorSlice16, editorSlice19, editorSlice20, editorSlice21, editorSlice22, editorSlice23,
    editorSlice24, editorSlice25, editorSlice26, editorSlice27, editorSlice28, editorSlice29, editorSlice30,
    editorSlice31, editorSlice32, editorSlice33, editorSlice35, editorSlice38, editorSlice39, editorSlice40,
    editorSlice41, editorSlice42, editorSlice43, editorSlice45, editorSlice46, editorSlice47, editorSlice48,
    editorSlice49
  });
  const {
    studioSaveLocale, setError, formalSaveOpen, setFormalSaveOpen, formalSaveBusy, formalSaveError,
    setFormalSaveError, formalSaveFirstSave, formalSaveProjectTitle, markStudioDocumentChanged,
    setStatusNotice, pagesHistoryRef, pagesHiRef, pages, currentPageId, currentPageIdRef, masterEditMode,
    master, activePage, webtoonAssistantDocumentAnalysis, activePageMutationLocked
  } = editorSlice01;
  const {
    canvasH, canvasW, hybridDccRouteRequested, hybridDccRouteAccess, flushHybridDccWorkspacePersistence,
    closeHybridDccWorkspace
  } = editorSlice02;
  const { projectBackupUnavailableReason, initialRecoveryBlocked, setTool, setSelectedId } = editorSlice04;
  const { announceDrawingShortcut, color } = editorSlice05;
  const {
    webtoonAssistantOpen, setWebtoonAssistantOpen, aiSuperSuiteOpen, setAiSuperSuiteOpen
  } = editorSlice08;
  const { title } = editorSlice09;
  const { setAiBgPrompt, setAiAssistTool } = editorSlice25;
  const { commitPages } = editorSlice26;
  const { commitInitializedPages } = editorSlice28;
  const { canvasEyedropper } = editorSlice35;
  const { saveLocalStudioProjectFile, openLocalStudioPersonalDrive } = editorSlice38;
  const { smartShapeDialog } = editorSlice40;
  const { rasterExportOrchestration, reviewCapture } = editorSlice41;
  const { editorSurface } = editorSlice50;
  return (
    <StudioCanvasEyedropperProvider value={canvasEyedropper}>
    <StudioFilterDialogIntentContext value={preloadStudioFilterDialog}>
      <StudioColorProofProvider page={activePage} color={color} disabled={activePageMutationLocked || masterEditMode}
        getCurrentPage={() => (pagesHistoryRef.current[pagesHiRef.current] ?? pages).find(page => page.id === currentPageIdRef.current)}
        capture={() => rasterExportOrchestration.handleCapturePagesForPreset("current")}
        commitProfile={(source, colorProof) => {
          const latest = pagesHistoryRef.current[pagesHiRef.current] ?? pages;
          if (activePageMutationLocked || masterEditMode || currentPageIdRef.current !== source.id || latest.find(page => page.id === source.id) !== source || !markStudioDocumentChanged()) return false;
          return commitPages(latest.map(page => page === source ? { ...page, colorProof } : page));
        }}>
      <StudioDccWorkbenchRoute
        dccRouteAccess={hybridDccRouteAccess}
        dccRouteRequested={hybridDccRouteRequested}
        onCloseWorkbench={closeHybridDccWorkspace}
        onFlushWorkspacePersistence={flushHybridDccWorkspacePersistence}
      >
        {editorSurface}
        {renderEpisodeHandoff?.({
          pages, writable: !activePageMutationLocked && !masterEditMode && master.elements.length === 0
            && !initialRecoveryBlocked && projectBackupUnavailableReason === null,
          apply: commitInitializedPages,
        })}
        {smartShapeDialog}
        {reviewCapture.dialog}
        <StudioFormalSaveDialog
          open={formalSaveOpen}
          locale={studioSaveLocale}
          projectTitle={formalSaveProjectTitle || title || (bi("제목 없는 프로젝트", "Untitled project"))}
          firstSave={formalSaveFirstSave}
          busy={formalSaveBusy}
          error={formalSaveError}
          onClose={() => {
            if (formalSaveBusy) return;
            setFormalSaveOpen(false);
            setFormalSaveError(null);
          }}
          onSaveFile={() => { void saveLocalStudioProjectFile(); }}
          onOpenPersonalDrive={openLocalStudioPersonalDrive}
        />
        <StudioWebtoonAssistantModal
          open={webtoonAssistantOpen}
          onClose={() => setWebtoonAssistantOpen(false)}
          canvasWidth={canvasW} canvasHeight={canvasH}
          protectedRegions={webtoonAssistantDocumentAnalysis.protectedRegions}
          panels={webtoonAssistantDocumentAnalysis.panels}
          pages={pages} currentPageId={currentPageId} onCommitPages={commitPages}
        />
        {aiSuperSuiteOpen !== null ? (
          <Suspense fallback={aiSuperSuiteOpen ? (
            <div className="fixed inset-0 z-[120] grid place-items-center bg-bg/80 p-4 backdrop-blur-sm" role="status">
              <div className="rounded-xl border border-line bg-panel px-4 py-3 text-sm font-semibold text-fg shadow-xl">
                {bi("AI 웹툰 레시피 도구를 여는 중…", "Opening AI webtoon recipe tools…")}<button type="button" className="ml-3 min-h-11 rounded-lg border border-line px-3" onClick={() => setAiSuperSuiteOpen(false)}>{bi("열기 취소", "Cancel opening")}</button>
              </div>
            </div>
          ) : null}>
            <StudioAiSuperSuiteModal open={aiSuperSuiteOpen} onClose={() => setAiSuperSuiteOpen(false)}
              onApplyPrompt={(prompt) => { setAiBgPrompt(prompt); setAiAssistTool("background"); setAiSuperSuiteOpen(false); }}
              onApplyDirectorBundle={(view, session) => runStudioApplyOneLineDirectorBundle({
                view, session, canvasWidth: canvasW, pages, pagesHistoryRef, pagesHiRef, currentPageId, currentPageIdRef,
                activePageMutationLocked, masterEditMode, markStudioDocumentChanged, commitPages, setSelectedId, setTool,
                setStatusNotice, announceDrawingShortcut, setError, setAiSuperSuiteOpen,
              })}
            />
          </Suspense>
        ) : null}
      </StudioDccWorkbenchRoute>
      </StudioColorProofProvider>
    </StudioFilterDialogIntentContext>
    </StudioCanvasEyedropperProvider>
  );
}
