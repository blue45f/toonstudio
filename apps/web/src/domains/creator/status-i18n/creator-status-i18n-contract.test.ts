// 로딩·실패·에러 문자열의 키 기반 강제 계약 테스트.
// creator-a11y-contract 패턴 확장: 등록된 표면 파일들이 로딩·실패·에러 문구를
// 호출부에 하드코딩으로 다시 들여오지 않도록 정적 검사한다.
// 근거: inclusion 발견 1(a) — 신규 표면부터 키 기반(useT 키 / useBilingual 쌍 /
// defineBilingualText 등록)으로 강제하고, 한국어 원문은 키 폴백·*_KEYS 짝 맵으로만 허용.
//
// 신규 표면을 만들면 그 파일을 GUARDED_FILES에 등록하는 것이 이 계약의 일부다.
// 등록된 파일에 하드코딩 상태 문자열이 들어오면 이 테스트가 실패한다.
// 정당한 예외는 해당 줄에 "i18n-exempt: <사유>" 주석을 단다.
import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { readStudioCuttoonEditorHostSource } from "../studio-cuttoon-editor/read-studio-cuttoon-editor-source";
import { scanHardcodedStatusStrings } from "../../../shared/language/status-i18n";

/**
 * 이 계약이 지키는 표면들 — 1차 등록: 스튜디오 셸(라우트 로딩·실패 표면).
 * 표시 정본은 studio.canvas.shell.* 키 (studio-route-shell-i18n 계약과 짝).
 * 2차 등록 (A4, 2026-10-22): 에디터 패널 로딩 라벨 표면 24파일.
 * 표시 정본은 studio.canvas.panelLoading.* 키 (studio-panel-loading-i18n 계약과 짝).
 * 3차 등록 (A4 트랜치 2, 2026-10-22): 일정·게시·production-hub·ai 표면 32파일.
 * 표시 정본은 productionHub.status.* (app/productionHub 사전)·studio.aiStatus.*
 * (ai/studio-ai-status-i18n 등록)·studio.publish.status.* (publishing/quick-publish/publish-status-i18n
 * 등록)·studio.aiToolPopover.* 키와 useBilingual 쌍 (studio-status-i18n-workflow 계약과 짝).
 * 4차 등록 (A4 잔여 배치 1, 2026-10-22): creator 루트 패널 7파일.
 * 표시 정본은 studio.panelStatus.* (studio-panel-status-i18n 등록)·
 * studio.customFonts.* (public/i18n/studio/customFonts 사전) 키
 * (studio-panel-status-i18n 계약과 짝).
 * 5차 등록 (A4 잔여 배치 2, 2026-10-22): StudioCuttoonEditorHost 1파일.
 * 표시 정본은 studio.hostStatus.* (studio-host-status-i18n 등록) 키
 * (studio-host-status-i18n 계약과 짝).
 * 6차 등록 (A4 잔여 배치 3, 2026-10-22): VRM 패널 3파일·bg3d 패널 6파일.
 * 7차 등록 (A4 3라운드, 2026-10-22): creator 전 도메인 이관 표면 322파일.
 * 표시 정본은 각 배치 등록 모듈(studio-panel-primary-status-i18n/-r3c07,
 * studio-sub-status-i18n, studio-sub-extended-status-i18n,
 * studio-brush-canvas-status-i18n, studio-library-export-status-i18n,
 * studio-host-reason-i18n, storyworld-status-i18n 등)과 app/productionHub
 * 사전 키 (r3-c02~c14·동결·WriterRoom 배치 계약과 짝).
 * 8차 등록 (A4 4라운드, 2026-10-22): r3-c06 잔여 6건이 남아 7차 등록에서
 * 제외됐던 5파일(StudioAssetRightsManifestPanel, StudioFinishQualityView,
 * StudioLocalAssetManager, StudioLocalizationQaReport,
 * StudioProductionInsightsPanel) — 잔여 6건을 형제 모듈
 * studio-panel-status-i18n-r4.ts의 studio.panelStatus.* 키로 이관해
 * 탐지기 위반 0건을 확인하고 등록한다 (studio-status-i18n-r4 계약과 짝).
 * 표시 정본은 studio.vrmPanelStatus.* (studio-vrm-panel-status-i18n 등록)·
 * studio.bg3dPanelStatus.* (studio-bg3d-panel-status-i18n 등록) 키
 * (studio-vrm-bg3d-panel-status-i18n 계약과 짝).
 * 9차 등록 (VRM 스튜디오 대응, 2026-10-29): 조형 패널 "새 VRM 캐릭터" 구역 4파일
 * (StudioVrmAvatarForgeGenerateSection·StudioVrmGenerateExpressionEditor·
 * StudioVrmGenerateHairSwayControls·StudioVrmGenerateExportInfoForm), 2026-11-30 에 의상 컨트롤
 * (StudioVrmGenerateOutfitControls)·썸네일 촬영(StudioVrmGenerateThumbnailShot)을 더해 6파일.
 * 표시 정본은 studio.vrmGenerateStatus.* (status-i18n/studio-vrm-generate-status-i18n 등록) 키
 * (studio-vrm-generate-status-i18n 계약과 짝).
 * 10차 등록 (REA 7 기기 안 만화 페이지 현지화, 2026-11-30): 대사 번역 패널 E 화면 2파일
 * (lettering/StudioDialogueOcrImportSection·StudioDialogueOcrDeviceControls).
 * 표시 정본은 studio.dialogueOcr.* (lettering/studio-dialogue-ocr-i18n 등록) 키
 * (studio-dialogue-ocr-i18n 계약과 짝).
 * 11차 등록 (REA 8 그림 레이어 AI 지우기·채우기·넓히기, 2026-12-01): ai/StudioFreeImageLayerEdit* 3파일.
 * 표시 정본은 studio.freeImageLayerEdit.* (ai/studio-free-image-layer-edit-i18n 등록) 키
 * (studio-free-image-layer-edit-i18n 계약과 짝).
 * 12차 등록 (REA 9 자동 명암 AI 입체, 2026-12-01): shading/StudioShadingDepthControls·StudioShadingPreview·
 * useStudioShadingDepth, ai/StudioAiQueueMovedSkillsNotice 4파일. 표시 정본은 studio.shadingDepth.*
 * (shading/studio-shading-depth-i18n 등록) 키(studio-shading-depth-i18n 계약과 짝).
 * 13차 등록 (REA 10 자동 명암 선화 참조, 2026-12-01): shading/StudioShadingLineArtControls·useStudioShadingLineArt 2파일.
 * 표시 정본은 studio.shadingLineArt.* (shading/studio-shading-lineart-i18n 등록) 키(studio-shading-lineart-i18n 계약과 짝).
 * 14차 등록 (REA 11 AI 작업 바로가기, 2026-12-01): ai/StudioAiGenerationQueuePanel·StudioAiGenerationQueueGateway 2파일.
 * 표시 정본은 studio.aiQueue.* (ai/studio-ai-queue-route-i18n 등록) 키(studio-ai-queue-route-i18n 계약과 짝).
 * 15차 등록 (REA 13 독자 배지 미리보기를 예시로 표시, 2026-12-03): export/StudioReaderTrustSealPreviewCard 1파일.
 * 표시 정본은 studio.trustSealPreview.* (export/studio-reader-trust-seal-preview-i18n 등록) 키
 * (studio-reader-trust-seal-preview-i18n 계약과 짝).
 * 16차 등록 (REA 13 포트폴리오 일괄 재발급을 예시로 표시, 2026-12-03): export/StudioPortfolioBatchReissuanceCard 1파일.
 * 표시 정본은 studio.portfolioBatchReissue.* (export/studio-portfolio-batch-reissue-i18n 등록) 키
 * (studio-portfolio-batch-reissue-i18n 계약과 짝).
 * 17차 등록 (REA 14 확장 도구 엔진 예시 실행, 2026-12-03): studio-cuttoon-editor/StudioExpandedToolRunnerHost·
 * StudioExpandedEngineRealToolCard 2파일.
 * 표시 정본은 studio.expandedToolSample.* (studio-cuttoon-editor/studio-expanded-tool-sample-i18n 등록) 키
 * (studio-expanded-tool-sample-i18n 계약과 짝).
 * 18차 등록 (연속 렌즈·정확한 출력 크기, 2026-12-03): character-platform/sculpt-workspace/CharacterCameraLensControl·
 * CharacterOutputSizeControls·use-character-output-size-issue 3파일. 표시 정본은 useBilingual 쌍이다.
 * 19차 등록 (REA 12 화풍 학습 정직화, 2026-12-03): ai/StudioAiLoraKeylessRoutes 1파일.
 * 표시 정본은 studio.loraStyle.* (ai/studio-lora-style-i18n 등록) 키(studio-lora-style-i18n 계약과 짝).
 * 20차 등록 (REA 12 후속 제작 보조 템플릿 정직화, 2026-12-03): ai/StudioProductionAssistWardrobeWeatherTabs·
 * StudioStoryboardBorderGripStrip·StudioWebtoonProductionAssistPanel(실시간 감수 실패 알림) 3파일.
 * 표시 정본은 studio.productionAssist.* (ai/studio-production-assist-i18n 등록) 키(studio-production-assist-i18n 계약과 짝).
 * 21차 등록 (REA 15 모션 웹툰 키 없는 오디오 전사, 2026-12-03): motion-webtoon/MotionWebtoonTranscriptionSection·
 * MotionWebtoonGroqTranscriptionBlock·on-device-asr/MotionWebtoonOnDeviceTranscription·
 * on-device-asr/useMotionWebtoonOnDeviceTranscription 4파일.
 * 표시 정본은 studio.motionWebtoonAsr.* (motion-webtoon/on-device-asr/motion-webtoon-asr-i18n 등록) 키
 * (motion-webtoon-asr-i18n 계약과 짝). 섹션·Groq 블록은 motion-webtoon-labels(useBilingual) 라벨만 쓴다.
 * 22차 등록 (REA 16 포토 필터 퀵 액션을 실제 레이어 편집으로, 2026-12-03): filter/StudioLayerQuickActionsSection 1파일.
 * 표시 정본은 studio.photoFilterActions.* (filter/studio-photo-filter-actions-i18n 등록) 키
 * (studio-photo-filter-actions-i18n 계약과 짝).
 * 23차 등록 (REA 17 연재 스위트 대본 초안 AI, 2026-12-03): ai/StudioSerialScriptDraftSection 1파일.
 * 표시 정본은 studio.serialSuite.* (ai/studio-serial-suite-i18n 등록) 키(studio-serial-suite-i18n 계약과 짝).
 * 24차 등록 (REA 18 쉬운 웹툰 대사 번역, 2026-12-22): easy-comic/EasyComicDialogueTranslator 1파일. 문구는 useBilingual 쌍만 쓴다.
 * 25차 등록 (REA 19 내 대사 검사와 검수 예시, 2026-12-22): ai-qa-compliance/PastedDialogueQaSection·
 * StudioAiQaCompliancePanel·AiQaContinuityTabs·AiQaPixelLicenseVoiceTabs 4파일. 문구는 useBilingual 쌍만 쓴다.
 * 26차 등록 (REA 20 제작 보조 결과 출처와 한 줄 연출 버튼, 2026-12-22): ai/StudioAssistResultSource·
 * StudioOneClickDirectionBar 2파일. 문구는 useBilingual 쌍만 쓴다.
 * 파일 크기 래칫 기준선 파일 3개(StudioInspectorImageToolsSection·
 * StudioBg3dEditorSidebarExtras·StudioLift3dPage)는 훅 대신
 * StudioPanelLoading의 labelKey/labelFallback 소품으로 키를 경유한다.
 */
const GUARDED_FILES = [
  "StudioLazySurfaceFallback.tsx",
  "studio-router/StudioRouteFallbacks.tsx",
  "studio-router/routes/StudioEditorRoute.tsx",
  "studio-router/routes/StudioProductionRoute.tsx",
  "studio-router/routes/StudioPublishRoute.tsx",
  "studio-router/routes/StudioStoryworldRoute.tsx",
  "studio-router/routes/StudioWorkAssetsRoute.tsx",
  "studio-router/routes/StudioAiComicDirectorRoute.tsx",
  "studio-router/StudioRouter.tsx",
  "StudioAssetLegacyPanel.tsx",
  "StudioAssetRightsManifestPanel.tsx",
  "StudioFinishQualityView.tsx",
  "StudioLocalAssetManager.tsx",
  "StudioLocalizationQaReport.tsx",
  "StudioProductionInsightsPanel.tsx",
  "StudioAssetToolPopoverBody.tsx",
  "StudioAssetToolPopoverWorkspace.tsx",
  "StudioInspectorBubbleAppearanceControls.tsx",
  "StudioInspectorDrawingSection.tsx",
  "StudioInspectorFocusSpeedFrameControls.tsx",
  "StudioInspectorImageToolsSection.tsx",
  "StudioInspectorSelectionSection.tsx",
  "StudioInspectorShapeSection.tsx",
  "StudioInspectorTypographySection.tsx",
  "StudioInspectorUnselectedImageTools.tsx",
  "StudioInspectorUtilityPanels.tsx",
  "StudioSceneToolPopoverBody.tsx",
  "StudioStyleToolPopoverBody.tsx",
  "StudioToolBeltCreateModeGroups.tsx",
  "StudioToolBeltCreateModeInsertTools.tsx",
  "bg3d/StudioBg3dEditorSidebar.tsx",
  "bg3d/StudioBg3dEditorSidebarExtras.tsx",
  "bg3d/StudioBg3dProSuitePanel.tsx",
  "bg3d/StudioBg3dProSuitePanelContent.tsx",
  "bg3d/StudioBg3dSpatialStoryboardLauncher.tsx",
  "bg3d/StudioBg3dViewPanelLazy.tsx",
  "lift3d/StudioLift3dPage.tsx",
  "StudioInspectorSection.tsx",
  "StudioInspectorOrderAlignSection.tsx",
  "StudioInspectorRulersSection.tsx",
  "publishing/quick-publish/PublishSpecAutoOptimizeSection.tsx",
  "production-hub/ProductionIntegrationsPanel.tsx",
  "production-hub/ProductionManuscriptSnapshotPanel.tsx",
  "production-hub/ProductionOperationsControlWorkspace.tsx",
  "production-hub/ProductionManuscriptDeliveryHub.tsx",
  "production-hub/ProductionManuscriptWorkspace.tsx",
  "production-hub/ProductionPageManifestBuilder.tsx",
  "production-hub/ProductionStudioRevisionWorkspace.tsx",
  "production-hub/ProductionRiskWorkspace.tsx",
  "production-hub/ProductionTaskBulkEditor.tsx",
  "production-hub/ProductionQuickExportPanel.tsx",
  "production-hub/ProductionRecoveryScenarioPanel.tsx",
  "production-hub/ProductionWorkflowDesigner.tsx",
  "production-hub/ProductionWorkBoard.tsx",
  "production-hub/ProductionEpisodeOperationsWorkspace.tsx",
  "production-hub/ProductionTaskEditor.tsx",
  "production-hub/ProductionExternalReviewWizard.tsx",
  "production-hub/ReviewVoiceCommentaryPanel.tsx",
  "production-hub/ProductionRiskEditorDialog.tsx",
  "production-hub/ProductionEpisodeProcessMatrix.tsx",
  "production-hub/ProductionFocusedAiWorkflow.tsx",
  "production-hub/ProductionRiskResponseCard.tsx",
  "production-hub/ProductionRiskResponseComposer.tsx",
  "production-hub/CollabNotificationInbox.tsx",
  "ai/StudioAiProvenancePanel.tsx",
  "ai/StudioAiImageReferencePackEditor.tsx",
  "ai/StudioAiEpisodeProductionModal.tsx",
  "ai/StudioAiSuperSuiteGateway.tsx",
  "ai/StudioStrokeProposalReviewPanel.tsx",
  "ai/StudioToonProductionBoard.tsx",
  "ai/StudioAiProductionLaunchpad.tsx",
  "ai/StudioAiToolPopoverBody.tsx",
  "ai/StudioFreeImageLayerEditDialog.tsx",
  "ai/StudioFreeImageLayerEditLauncher.tsx",
  "ai/StudioFreeImageLayerExpandControls.tsx",
  "ai/StudioAiQueueMovedSkillsNotice.tsx",
  "ai/StudioAiGenerationQueuePanel.tsx",
  "ai/StudioAiGenerationQueueGateway.tsx",
  "ai/StudioAiLoraKeylessRoutes.tsx",
  "ai/StudioProductionAssistWardrobeWeatherTabs.tsx",
  "ai/StudioStoryboardBorderGripStrip.tsx",
  "ai/StudioWebtoonProductionAssistPanel.tsx",
  "ai/StudioAssistResultSource.tsx",
  "ai/StudioOneClickDirectionBar.tsx",
  "StudioFileControlCenter.tsx",
  "StudioSharedWorksPanel.tsx",
  "StudioCommunityMarketplaceLifecycle.tsx",
  "CreatorCommunityPublicationPanel.tsx",
  "StudioSceneSnapshotPanel.tsx",
  "StudioSelectionWorkbenchPanel.tsx",
  "StudioCustomFontsPanel.tsx",
  "StudioCuttoonEditorHost.tsx",
  "vrm/StudioVrmPoseMaterialPanel.tsx",
  "vrm/StudioVrmAvatarReferenceRecommendationsPanel.tsx",
  "vrm/StudioVrmCharacterLibraryPanel.tsx",
  "bg3d/StudioBg3dImmersivePanel.tsx",
  "bg3d/StudioReferenceRebuildPresets.tsx",
  "bg3d/StudioBg3dSharedStagePanel.tsx",
  "bg3d/StudioBg3dAssetLibraryPanel.tsx",
  "bg3d/StudioBg3dMultiPassExporterPanelContent.tsx",
  "bg3d/StudioBg3dBundleThemePackPanel.tsx",
  "CreateSeriesPage.tsx",
  "MarketplaceBrushPublishShortcut.tsx",
  "PublishedWorkReader.tsx",
  "Studio2dSceneBrowser.tsx",
  "Studio2dScenePreview.tsx",
  "Studio3dAssetQualityPanel.tsx",
  "StudioActiveBrushSummary.tsx",
  "StudioAdvancedRulerPanel.tsx",
  "StudioAllToolsCatalog.tsx",
  "StudioAllToolsCatalogSlot.tsx",
  "StudioAssetLibraryCollections.tsx",
  "StudioAutoActionsPanel.tsx",
  "StudioAutoColorHintsPanel.tsx",
  "StudioBgRemoveButton.tsx",
  "StudioBibleDocumentsPanel.tsx",
  "StudioBrandKitPanel.tsx",
  "StudioBrowserWorkspaceTransfer.tsx",
  "StudioBundleAssetLibraryPanel.tsx",
  "StudioCanonicalVNextDryMediaCanvas.tsx",
  "StudioCc0AssetLibraryPanel.tsx",
  "StudioCheckpointPanel.tsx",
  "StudioColorMatchPanel.tsx",
  "StudioColorPalettePanel.tsx",
  "StudioCommandSearchDialog.tsx",
  "StudioCommentsPanel.tsx",
  "StudioCommentsPanelSession.tsx",
  "StudioCompanionWindowLayoutControls.tsx",
  "StudioCompanionWindowManager.tsx",
  "StudioContactSheetPanel.tsx",
  "StudioCreatorPackMarketplacePanel.tsx",
  "StudioDraftOperationSyncAssistant.tsx",
  "StudioDrawingPracticeBar.tsx",
  "StudioEffectsWorkspacePanel.tsx",
  "StudioElementsPanel.tsx",
  "StudioEmeresLibraryPanel.tsx",
  "StudioAutolayoutDesignPanel.tsx",
  "StudioFloodFillPanel.tsx",
  "StudioGeneric3dModelModePanel.tsx",
  "StudioGradientEnginePanel.tsx",
  "StudioHistoryPanel.tsx",
  "StudioHokusaiNaturalMediaInspectorSection.tsx",
  "StudioInspectorAsideShell.tsx",
  "StudioInspectorBatchRenameSection.tsx",
  "StudioInspectorCanvasControls.tsx",
  "StudioInspectorMultiSelectionSection.tsx",
  "StudioIntegrationsSettingsPanel.tsx",
  "StudioInterchangeLossPreviewDialog.tsx",
  "StudioIsometricGridPanel.tsx",
  "StudioLineCleanupPanel.tsx",
  "StudioLivingInkControls.tsx",
  "StudioLooksPanel.tsx",
  "StudioMotionExportPanel.tsx",
  "StudioMultiObjectPanel.tsx",
  "StudioNovelConvertPanel.tsx",
  "StudioOnnxLineExtractPanel.tsx",
  "StudioOnnxUpscalePanel.tsx",
  "StudioPageOrganizerGrid.tsx",
  "StudioPageOrganizerToolbar.tsx",
  "StudioPageReviewPanel.tsx",
  "StudioPageThumbnails.tsx",
  "StudioPaletteLibraryPanel.tsx",
  "StudioPathBooleanPanel.tsx",
  "StudioPatternFillPanel.tsx",
  "StudioPercentGuideControls.tsx",
  "StudioPointCommentComposer.tsx",
  "StudioPressureCalibrationPanel.tsx",
  "StudioProceduralArtisticBrushController.tsx",
  "StudioProceduralArtisticBrushInspectorSection.tsx",
  "StudioProceduralArtisticBrushPanel.tsx",
  "StudioProcessReplayPanel.tsx",
  "StudioProductionBibleWorkspace.tsx",
  "StudioProjectHealthSummary.tsx",
  "StudioPublishPreflightPanel.tsx",
  "StudioPublishResultReceipt.tsx",
  "StudioPuppetWarpPanel.tsx",
  "StudioQuickActionsMenu.tsx",
  "StudioRasterAssetGrid.tsx",
  "StudioRasterCrdtSurface.tsx",
  "StudioRasterToolRecoveryPanel.tsx",
  "StudioRasterVectorizeButton.tsx",
  "StudioReferencePanel.tsx",
  "StudioReliabilityStatusRail.tsx",
  "StudioRetouchQuickGuide.tsx",
  "StudioRevisionCompareView.tsx",
  "StudioScenarioCandidateDesk.tsx",
  "StudioSceneAssetLibrary.tsx",
  "StudioSceneAssetReusePanel.tsx",
  "StudioScrollPreviewPanel.tsx",
  "StudioScrollRhythmPanel.tsx",
  "StudioScrollRhythmSfxStrip.tsx",
  "StudioSelectOptionsBar.tsx",
  "StudioSettingChangeImpactPanel.tsx",
  "StudioSketchAssetRecommendPanel.tsx",
  "StudioSmartShapeEditDialog.tsx",
  "StudioStockImagePanel.tsx",
  "StudioSvgAssetPreview.tsx",
  "StudioThreeDPreviewPanelStack.tsx",
  "StudioTimelapsePanel.tsx",
  "StudioToolBeltCreateModeUtilityButtons.tsx",
  "StudioToolBeltQuickActions.tsx",
  "StudioToolbarConfigurator.tsx",
  "StudioTransformField.tsx",
  "StudioTransformPrecisionControls.tsx",
  "StudioUnifiedAssetPreviewSurface.tsx",
  "StudioUnifiedAssetSmartManager.tsx",
  "StudioUnifiedAssetToolPopoverContent.tsx",
  "StudioWorkflowAccess.tsx",
  "StudioWorkspaceArrangementControls.tsx",
  "StudioWorkspaceArrangementToolbar.tsx",
  "StudioWorkspaceMenuGate.tsx",
  "StudioWorldWikiPanel.tsx",
  "StudioWrapAroundCanvas.tsx",
  "StudioWriterRoomNovelImport.tsx",
  "StudioWriterRoomReviewSurfaces.tsx",
  "WebtoonFxPlayer.tsx",
  "WorkFxPanel.tsx",
  "ai/StudioAi3dGenerationPanel.tsx",
  "ai/StudioAiAssistHub.tsx",
  "ai/StudioAiLoraTrainingPanel.tsx",
  "ai/StudioAiSuperSuiteControls.tsx",
  "ai/StudioSerialScriptDraftSection.tsx",
  "ai/canon/StudioCharacterCanonEditor.tsx",
  "animatic/StudioAnimaticKeyframeLane.tsx",
  "animatic/StudioAnimaticWorkspaceControls.tsx",
  "animatic/StudioAnimaticWorkspacePanel.tsx",
  "bg3d/StudioBg3dActionFooter.tsx",
  "bg3d/StudioBg3dAssetLibraryPanelWithPresets.tsx",
  "bg3d/StudioBg3dAuthoredEnvironmentCyclesPanel.tsx",
  "bg3d/StudioBg3dCinematicDirectorPanelContent.tsx",
  "bg3d/StudioBg3dCompositionLensPanel.tsx",
  "bg3d/StudioBg3dCutStripPanel.tsx",
  "bg3d/StudioBg3dEnginePanel.tsx",
  "bg3d/StudioBg3dGpuDiagnostics.tsx",
  "bg3d/StudioBg3dInferenceKeyboardPicker.tsx",
  "bg3d/StudioBg3dKitbashCharacterModelerPanel.tsx",
  "bg3d/StudioBg3dLtPanel.tsx",
  "bg3d/StudioBg3dMeasurementPanel.tsx",
  "bg3d/StudioBg3dPlaceSetPackagePanel.tsx",
  "bg3d/StudioBg3dProceduralStarterPanel.tsx",
  "bg3d/StudioBg3dProductionMultiPassExporterPanel.tsx",
  "bg3d/StudioBg3dProductionWorkflowBoundary.tsx",
  "bg3d/StudioBg3dProductionWorkflowPanel.tsx",
  "bg3d/StudioBg3dRetainedOwnerHost.tsx",
  "bg3d/StudioBg3dRoomBuilderPanel.tsx",
  "bg3d/StudioBg3dSceneOutliner.tsx",
  "bg3d/StudioBg3dSceneTemplatePanel.tsx",
  "bg3d/StudioBg3dSharedCharacterPlacementPanel.tsx",
  "bg3d/StudioBg3dSharedCharacterStatusOverlay.tsx",
  "bg3d/StudioBg3dSkpImportPanel.tsx",
  "bg3d/StudioBg3dSpatialStoryboardPanel.tsx",
  "bg3d/StudioBg3dTexturePaintPanel.tsx",
  "bg3d/StudioBg3dUserTemplateLibraryPanel.tsx",
  "bg3d/StudioBg3dViewPanel.tsx",
  "bg3d/StudioMarketplaceModelImport.tsx",
  "bg3d/StudioMarketplaceModelImportMount.tsx",
  "bg3d/studio-bg3d-bundled-environment-library.ts",
  "bg3d/studio-bg3d-editor-recipe-run.ts",
  "brush/stroke-sandbox/StudioBrushIntegratedWorkbench.tsx",
  "brush/stroke-sandbox/StudioBrushProductCataloguePanel.tsx",
  "brush/stroke-sandbox/StudioBrushComposer.tsx",
  "brush/stroke-sandbox/StudioBrushDraftGuard.tsx",
  "brush/stroke-sandbox/StudioBrushRecipeShelf.tsx",
  "brush/stroke-sandbox/StudioBrushWorkbench.tsx",
  "brush/StudioBrushLibraryPanel.tsx",
  "brush/StudioBrushOriginalSourceActions.tsx",
  "brush/StudioBrushTray.tsx",
  "brush/StudioDrawingInputDeck.tsx",
  "brush/StudioDrawingInputDeckPanel.tsx",
  "brush/StudioDrawingInputProfileLibraryPanel.tsx",
  "brush/StudioMaterialBrushControls.tsx",
  "brush/StudioNativeBrushDocumentInspector.tsx",
  "brush/StudioNativeBrushDocumentInspectorMount.tsx",
  "brush/StudioNativeBrushEngineProbe.tsx",
  "brush/StudioSubToolPalette.tsx",
  "canvas/StudioCanvasStickyBanners.tsx",
  "canvas/StudioCanvasViewportDomOverlays.tsx",
  "canvas/StudioLiveAdjustmentGroup.tsx",
  "canvas/StudioRecoveryNotice.tsx",
  "canvas/StudioViewInspectorHud.tsx",
  "catalog/StudioCatalogControls.tsx",
  "catalog/StudioIllustrationScenePreview.tsx",
  "catalog/StudioSceneTemplateBrowser.tsx",
  "character-platform/ui/CharacterCanonicalPartsPanel.tsx",
  "character-platform/ui/CharacterPlatformWorkbench.tsx",
  "character-platform/sculpt-workspace/CharacterCameraLensControl.tsx",
  "character-platform/sculpt-workspace/CharacterOutputSizeControls.tsx",
  "character-platform/sculpt-workspace/CharacterSculptBlenderPackage.tsx",
  "character-platform/sculpt-workspace/CharacterSculptOutputDock.tsx",
  "character-platform/sculpt-workspace/CharacterSculptShelf.tsx",
  "character-platform/sculpt-workspace/CharacterSculptSummaryBar.tsx",
  "character-platform/sculpt-workspace/CharacterSculptViewportHud.tsx",
  "character-platform/sculpt-workspace/StudioCharacterSculptDialog.tsx",
  "character-platform/sculpt-workspace/StudioStcGuidedFlowPanel.tsx",
  "character-platform/sculpt-workspace/use-character-output-size-issue.ts",
  "color/StudioColorEditor.tsx",
  "color/StudioColorHistoryPanel.tsx",
  "color/StudioColorProofContext.tsx",
  "color/StudioColorProofDialog.tsx",
  "color/StudioColorSwatches.tsx",
  "color/StudioPinnedColorPanelSlot.tsx",
  "creator-community-ui.tsx",
  "drawing/StudioVectorLinePanel.tsx",
  "ecosystem/CreatorEcosystemPage.tsx",
  "ecosystem/CreatorEcosystemViewerPage.tsx",
  "ecosystem/CreatorEcosystemWorkbench.tsx",
  "easy-comic/EasyComicDialogueTranslator.tsx",
  "ai-qa-compliance/PastedDialogueQaSection.tsx",
  "ai-qa-compliance/StudioAiQaCompliancePanel.tsx",
  "ai-qa-compliance/AiQaContinuityTabs.tsx",
  "ai-qa-compliance/AiQaPixelLicenseVoiceTabs.tsx",
  "export/StudioEnhancedExportMenuPanel.tsx",
  "export/StudioExportMenuPanel.tsx",
  "export/StudioPortfolioBatchReissuanceCard.tsx",
  "export/StudioPromoHandoffSection.tsx",
  "export/StudioPsdSourceDownloads.tsx",
  "export/StudioReaderTrustSealPreviewCard.tsx",
  "filter/StudioFinishingEffectsPanel.tsx",
  "filter/StudioLayerQuickActionsSection.tsx",
  "hybrid-dcc/StudioHybridDccMeshSelectionTools.tsx",
  "hybrid-dcc/StudioHybridDccPrecisionTools.tsx",
  "hybrid-dcc/StudioHybridDccTransformGizmo.tsx",
  "hybrid-dcc/StudioHybridDccTransformUtilities.tsx",
  "hybrid-dcc/StudioHybridDccViewportParts.tsx",
  "layer/StudioLayerCompsPanel.tsx",
  "layer/StudioLayerEffectsStackPanel.tsx",
  "layer/StudioLayerNavigatorBatchBar.tsx",
  "layer/StudioLayerNavigatorTree.tsx",
  "lettering/StudioBubbleAnchorPanel.tsx",
  "lettering/StudioBubbleShapePanel.tsx",
  "lettering/StudioDialogueBubbleFitSection.tsx",
  "lettering/StudioDialogueGlossaryEditor.tsx",
  "lettering/StudioDialogueLengthBudgetSection.tsx",
  "lettering/StudioDialogueOcrDeviceControls.tsx",
  "lettering/StudioDialogueOcrImportSection.tsx",
  "lettering/StudioDialogueReviewSection.tsx",
  "lettering/StudioDialogueVoiceSection.tsx",
  "lettering/StudioScenePlacementSuggestionPanel.tsx",
  "lettering/StudioStoryEditorSurface.tsx",
  "lettering/StudioTextPathPanel.tsx",
  "lift3d/StudioLift3dPreview.tsx",
  "live/StudioLiveCollaborationCommandCenter.tsx",
  "live/StudioLiveQuickCollaborationControls.tsx",
  "live/huddle/StudioP2pHuddleLauncher.tsx",
  "lt-convert/StudioPhotoLtBackgroundPanel.tsx",
  "motion-webtoon/MotionWebtoonGroqTranscriptionBlock.tsx",
  "motion-webtoon/MotionWebtoonTranscriptionSection.tsx",
  "motion-webtoon/on-device-asr/MotionWebtoonOnDeviceTranscription.tsx",
  "motion-webtoon/on-device-asr/useMotionWebtoonOnDeviceTranscription.ts",
  "music/MusicExternalImportPanel.tsx",
  "music/MusicProviderToolkit.tsx",
  "music/MusicTrackCard.tsx",
  "offline/StudioOfflinePanel.tsx",
  "offline/StudioOfflinePanelBoundary.tsx",
  "offline/StudioOfflineRuntime.tsx",
  "panel-detect/ui/PanelSourceStep.tsx",
  "pdf-workbench/pdf-workbench-metadata-panel.tsx",
  "planning/StudioCharacterAppearanceList.tsx",
  "planning/StudioCharacterCoverageMap.tsx",
  "planning/StudioCharacterSheetCitation.tsx",
  "planning/StudioCharacterSheetPanel.tsx",
  "planning/StudioEpisodeContinuityTimeline.tsx",
  "planning/StudioEpisodeStoryPage.tsx",
  "planning/StudioFactConcordancePanel.tsx",
  "planning/StudioForeshadowLedgerPanel.tsx",
  "planning/StudioLoreChangeImpactPanel.tsx",
  "planning/StudioLoreGraph.tsx",
  "planning/StudioLoreNameCheckPanel.tsx",
  "planning/StudioLoreTimeline.tsx",
  "planning/StudioMoodboardPanel.tsx",
  "planning/StudioPlotlineTimeline.tsx",
  "planning/StudioProjectMoodboard.tsx",
  "planning/StudioProjectStoryPlanning.tsx",
  "planning/StudioSceneSettingReferencePanel.tsx",
  "planning/StudioSeasonBeatBoard.tsx",
  "planning/StudioStorySeedBuilder.tsx",
  "planning/StudioWorldLoreHub.tsx",
  "production-hub/ProductionAdoptionCenter.tsx",
  "production-hub/ProductionCommandPalette.tsx",
  "production-hub/ProductionCommercialSurfaces.tsx",
  "production-hub/ProductionPlanningSurface.tsx",
  "production-hub/ProductionScheduleWorkspace.tsx",
  "production-hub/ProductionStudioRevisionBridgePanel.tsx",
  "production-hub/ProductionTaskBriefEditor.tsx",
  "production-hub/TeamWorkspaceUsagePage.tsx",
  "production-hub/board/BoardSelectionBar.tsx",
  "promo/PromoDirectorControls.tsx",
  "promo/PromoMicrophoneRecorder.tsx",
  "promo/PromoPreflight.tsx",
  "promo/PromoPreview.tsx",
  "promo/StudioPromoPage.tsx",
  "review/share/StudioPinnedReviewSharePage.tsx",
  "scene-3d/StudioEmotionStagingSuggestionPanel.tsx",
  "scene-3d/StudioWebtoonPosePresetGrid.tsx",
  "shading/StudioShadingDepthControls.tsx",
  "shading/StudioShadingPreview.tsx",
  "shading/useStudioShadingDepth.ts",
  "shading/StudioShadingLineArtControls.tsx",
  "shading/useStudioShadingLineArt.ts",
  "scene-assembly/StudioSceneAssemblyPanel.tsx",
  "spatial/SpatialWebtoonReader.tsx",
  "spatial/SpatialWebtoonReaderLauncher.tsx",
  "storyworld/StudioStoryworldBoard.tsx",
  "storyworld/StudioStoryworldIssues.tsx",
  "storyworld/StudioStoryworldSettings.tsx",
  "storyworld/StudioStoryworldUniverse.tsx",
  "storyworld/plausibility/StudioStoryPlausibilityDetail.tsx",
  "storyworld/plausibility/StudioStoryPlausibilityFindingList.tsx",
  "storyworld/plausibility/StudioStoryPlausibilityHub.tsx",
  "storyworld/plausibility/StudioStoryPlausibilityManuscript.tsx",
  "storyworld/plausibility/StudioStoryPlausibilityQuestionForms.tsx",
  "storyworld/plausibility/StudioStoryPlausibilityQuestionnaire.tsx",
  "storyworld/plausibility/StudioStoryPlausibilityReportView.tsx",
  "storyworld/plausibility/StudioStoryPlausibilityScopePanel.tsx",
  "studio-creative-visuals.tsx",
  "studio-cuttoon-editor/StudioCuttoonEditorDialogs.tsx",
  "studio-cuttoon-editor/StudioCuttoonEditorHosts.tsx",
  "studio-cuttoon-editor/StudioCuttoonEditorSessionDialogs.tsx",
  "studio-cuttoon-editor/StudioCuttoonEditorWorkspace.tsx",
  "studio-cuttoon-editor/StudioImportHandoffHost.tsx",
  "studio-cuttoon-editor/StudioExpandedToolRunnerHost.tsx",
  "studio-cuttoon-editor/StudioExpandedEngineRealToolCard.tsx",
  "studio-mobile-dock-presets.tsx",
  "production-workflow/CreatorProjectRoleSwitcher.tsx",
  "production-workflow/CreatorRoleNotificationCenter.tsx",
  "production-workflow/CreatorRoleTaskInbox.tsx",
  "production-workflow/CreatorRoleTodayQueue.tsx",
  "production-workflow/StudioExternalReviewPanel.tsx",
  "production-workflow/StudioPitchDocumentCard.tsx",
  "production-workflow/StudioPitchPptxCard.tsx",
  "production-workflow/StudioProductionHubPage.tsx",
  "production-workflow/StudioProductionReviewBoard.tsx",
  "production-workflow/StudioProductionTaskBoard.tsx",
  "production-workflow/StudioReviewLinkManager.tsx",
  "production-workflow/StudioServerVersionsCard.tsx",
  "studio-shell/StudioShellFloatingLayoutManager.tsx",
  "toolchain/StudioProductionJobWorkspace.tsx",
  "useStudioSmartShapeEditing.tsx",
  "vector-layer/VectorStrokeEditor.tsx",
  "virtual-space/StudioVirtualSpaceCustomFurniturePicker.tsx",
  "vrm/StudioVrmAvatarForgeGenerateSection.tsx",
  "vrm/StudioVrmBroadcastPreview.tsx",
  "vrm/StudioVrmGenerateExportInfoForm.tsx",
  "vrm/StudioVrmGenerateExpressionEditor.tsx",
  "vrm/StudioVrmGenerateHairSwayControls.tsx",
  "vrm/StudioVrmGenerateOutfitControls.tsx",
  "vrm/StudioVrmGenerateThumbnailShot.tsx",
  "vrm/StudioVrmPoserPanelBodyC.tsx",
  "vrm/StudioVrmProjectArchiveAttestationDialog.tsx",
  "vrm/StudioVrmProjectArchiveAttestationHost.tsx",
  "vrm/StudioVrmTextureExportButton.tsx",
  "vrm/StudioVrmTexturePaintPanel.tsx",
  "writing-polish/StudioWritingPolishPanel.tsx",
] as const;

function readGuarded(file: (typeof GUARDED_FILES)[number]): string {
  if (file === "StudioCuttoonEditorHost.tsx") return readStudioCuttoonEditorHostSource();
  return readFileSync(new URL(`../${file}`, import.meta.url), "utf-8");
}

describe("로딩·실패·에러 문자열 키 기반 계약", () => {
  it("등록 표면에 하드코딩된 로딩·실패·에러 문자열이 없다", () => {
    const violations: string[] = [];
    for (const file of GUARDED_FILES) {
      for (const violation of scanHardcodedStatusStrings(readGuarded(file))) {
        violations.push(
          `${file}:${violation.line} → [${violation.kind}/${violation.rule}] ${violation.snippet}`,
        );
      }
    }
    expect(violations).toEqual([]);
  });

  it("탐지기가 신규 하드코딩을 실제로 잡는다 (게이트 무력화 방지)", () => {
    const planted = [
      `const NEW_FETCH_ERROR = "새 데이터를 불러오지 못했습니다.";`,
      `export function NewLoading({ label = "새 화면을 여는 중..." }: Props) {}`,
      `<StudioRouteLoading label="새 편집기를 여는 중..." />`,
    ].join("\n");
    const violations = scanHardcodedStatusStrings(planted);
    expect(violations.length).toBeGreaterThanOrEqual(3);
    expect(violations.some((v) => v.kind === "failure")).toBe(true);
    expect(violations.some((v) => v.kind === "loading")).toBe(true);
  });

  it("키 기반 표시(폴백 포함)는 위반이 아니다", () => {
    const compliant = [
      `<StudioRouteLoading label={t("studio.canvas.shell.loadingEditor", "Studio 편집기를 여는 중...")} />`,
      `const label = t("새 데이터를 불러오지 못했습니다.", "Failed to load new data.");`,
    ].join("\n");
    expect(scanHardcodedStatusStrings(compliant)).toEqual([]);
  });
});
