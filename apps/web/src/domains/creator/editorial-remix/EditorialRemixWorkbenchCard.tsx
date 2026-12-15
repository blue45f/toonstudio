/**
 * `@unslop` 9-Pass Studio Fresh Ideas v3 Workbench Card
 * (100-Capability + Multimodal Structural Anchors + 14-Lens Storyboard Inline Edit + 40/60 Splicing + 3/5-Part Series + Mode B/C Skill Relay + Bidirectional Idea Bank + SQLite/OPFS Prefs Durability).
 */

import { deidentifyInternalDraftText } from "./channel-drafts/distribution-quality";
import { FreshIdeasCrossSurfaceBridgeBar } from "./EditorialHandoffBridgeBar";
import { FreshIdeasModeCEcosystemPanel } from "./channel-drafts/MultiFormatDistributionPanel";
import { FreshIdeasSourceAndDeconstructDrawer } from "./lenses/MultimodalSourceDeconstructDrawer";
import { FreshIdeasSourceRecallNotice } from "./lenses/ArchivedSourceRecallNotice";
import { FreshIdeasModeALensAndStoryboardPanel } from "./lenses/LensStoryboardPanel";
import { StudioFreshIdeasQualityInspector } from "./EditorialQualityInspector";
import { FreshIdeasReviewFeedbackBanner } from "./ReviewFeedbackBanner";
import { StudioFreshIdeasTelemetryBar } from "./pacing/EpisodeTelemetryBar";
import { StudioFreshIdeasToolbar } from "./EditorialRemixToolbar";
import { FreshIdeasModeBChannelPanel } from "./channel-drafts/ChannelDraftPanel";
import { FreshIdeasActionAuthorityContext } from "./use-action-authority";
import {
  useFreshIdeasWorkbenchController,
  type FreshIdeasWorkbenchControllerParams,
} from "./use-workbench-controller";

const MOTION_BTN =
  "transition-[background-color,border-color,color,opacity,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

export type StudioFreshIdeasV2WorkbenchCardProps = FreshIdeasWorkbenchControllerParams;

export function StudioFreshIdeasV2WorkbenchCard(props: StudioFreshIdeasV2WorkbenchCardProps) {
  const { disabled = false, targetWorkId } = props;
  const ctrl = useFreshIdeasWorkbenchController(props);

  return (
    <FreshIdeasActionAuthorityContext.Provider value={ctrl.captureAction}>
      <section
        data-testid="studio-fresh-ideas-v2-workbench"
        className="flex flex-col gap-3 rounded-xl border border-line bg-card p-4 text-xs text-fg [word-break:keep-all]"
      >
        {ctrl.streamError?.current() ? (
          <p
            role="alert"
            className="rounded-lg border border-line bg-panel p-3 text-sm text-fg [overflow-wrap:anywhere]"
          >
            {ctrl.streamError.message}
          </p>
        ) : null}

        <StudioFreshIdeasToolbar
          disabled={disabled}
          activeMode={ctrl.activeMode}
          promotedHybridLens={ctrl.promotedHybridLens}
          privacyMaskEnabled={ctrl.privacyMaskEnabled}
          audit={ctrl.pipeline.audit}
          savedRecordsCount={ctrl.savedRecords.length}
          canAutoUnslop={ctrl.customDraft.enabled}
          crossLabsUnified={ctrl.crossLabsUnified}
          crossLabsTelemetryState={ctrl.pipeline.crossLabsTelemetryState}
          includeExtendedLens={ctrl.includeExtendedLens}
          swapCoreWithExtended={ctrl.swapCoreWithExtended}
          swapLabel={ctrl.pipeline.swapLabel}
          onClearPromotedHybrid={ctrl.handleClearPromotedHybrid}
          onTogglePrivacyMask={ctrl.handleTogglePrivacyMask}
          onAutoUnslopDraft={ctrl.handleAutoUnslopDraft}
          onSelectMode={ctrl.handleSelectMode}
          onToggleCrossLabs={ctrl.handleToggleCrossLabs}
          onSelectExtendedLensId={ctrl.setSelectedExtendedLensId}
          onToggleIncludeExtendedLens={ctrl.handleToggleIncludeExtended}
          onToggleSwapExtendedLens={ctrl.handleToggleSwapExtended}
        >
          <StudioFreshIdeasTelemetryBar telemetry={ctrl.episodeTelemetry} />
          <FreshIdeasCrossSurfaceBridgeBar
            disabled={disabled}
            envelope={ctrl.bridgeEnvelope}
            onImportSpark={ctrl.handleImportSparkHandoff}
            onDismissSpark={ctrl.handleDismissSparkHandoff}
            onImportPace={ctrl.handleImportPaceHandoff}
            onDismissPace={ctrl.handleDismissPaceHandoff}
            onImportMotion={ctrl.handleImportMotionHandoff}
            onDismissMotion={ctrl.handleDismissMotionHandoff}
          />
          <FreshIdeasReviewFeedbackBanner
            disabled={disabled}
            reviewFeedback={ctrl.effectiveReviewFeedback}
            onApplyReviewFocus={ctrl.handleApplyReviewFocus}
          />
          <FreshIdeasSourceAndDeconstructDrawer
            disabled={disabled}
            draft={ctrl.customDraft}
            bundle={ctrl.pipeline.bundle}
            privacyMaskEnabled={ctrl.privacyMaskEnabled}
            onApplyReviewCutCount={ctrl.handleApplyReviewCutCount}
            deconstruction={ctrl.pipeline.deconstruction}
            blindSpotAxes={ctrl.pipeline.blindSpotAxes}
            selectedBlindSpotAxis={ctrl.effectiveBlindSpotAxis}
            onChangeDraft={ctrl.setCustomDraft}
            onResetToLiveSource={ctrl.handleResetToLiveSource}
            onSelectBlindSpotAxis={ctrl.handleSelectBlindSpotAxis}
            onJumpToSkillChain={ctrl.handleJumpToSkillChain}
          />
          <StudioFreshIdeasQualityInspector
            disabled={disabled}
            activeLens={ctrl.pipeline.activeLens}
            audit={ctrl.pipeline.audit}
            privacyMaskEnabled={ctrl.privacyMaskEnabled}
            onTogglePrivacyMask={ctrl.handleTogglePrivacyMask}
          />
          <FreshIdeasSourceRecallNotice
            disabled={disabled}
            onUndo={ctrl.sourceBeforeBankRecall === null ? undefined : ctrl.handleUndoSourceRecall}
          />
        </StudioFreshIdeasToolbar>

        <div
          role="group"
          aria-label="에디토리얼 리믹스 렌즈 목록"
          data-testid="fresh-ideas-lens-grid"
          className={`grid grid-cols-1 gap-2 ${
            ctrl.pipeline.activeLenses.length >= 6
              ? "sm:grid-cols-3 lg:grid-cols-6"
              : "sm:grid-cols-5"
          }`}
        >
          {ctrl.pipeline.activeLenses.map((lens, idx) => {
            const active = !ctrl.promotedHybridLens && idx === ctrl.selectedLensIndex;
            return (
              <button
                key={lens.id}
                ref={(el) => {
                  ctrl.lensCardRefs.current[idx] = el;
                }}
                type="button"
                disabled={disabled}
                aria-pressed={active}
                data-testid={`fresh-ideas-v2-lens-${lens.indexTag}`}
                onClick={() => ctrl.selectLensAt(idx)}
                onKeyDown={(event) => ctrl.handleLensKeyDown(event, idx)}
                className={`flex min-h-11 flex-col items-start justify-between gap-1 rounded-lg border p-2.5 text-left ${
                  active
                    ? "border-accent bg-raised text-fg"
                    : "border-line bg-panel text-fg-2 hover:bg-raised"
                } ${MOTION_BTN}`}
              >
                <div className="flex w-full items-center justify-between gap-1">
                  <span className="shrink-0 whitespace-nowrap rounded bg-card px-1.5 py-0.5 font-mono text-xs tabular-nums text-fg-2">
                    {lens.indexTag}
                  </span>
                  <span className="min-w-0 truncate font-mono text-xs tabular-nums text-fg-3">
                    {lens.recommendedForUser ? `선호 · ${lens.effortTagKo}` : lens.effortTagKo}
                  </span>
                </div>
                <span className="text-xs font-medium text-fg">{lens.labelKo}</span>
                <span className="line-clamp-1 text-xs text-fg-3">
                  {ctrl.privacyMaskEnabled
                    ? deidentifyInternalDraftText(lens.headlineKo)
                    : lens.headlineKo}
                </span>
              </button>
            );
          })}
        </div>

        {ctrl.activeMode === "mode-a-5-lens" && (
          <FreshIdeasModeALensAndStoryboardPanel
            targetWorkId={targetWorkId}
            disabled={disabled}
            activeLens={ctrl.pipeline.activeLens}
            hasPromotedHybrid={Boolean(ctrl.promotedHybridLens)}
            privacyMaskEnabled={ctrl.privacyMaskEnabled}
            crossLabsBadgeKo={ctrl.pipeline.crossLabsBadgeKo}
            crossLabsTelemetryState={ctrl.pipeline.crossLabsTelemetryState}
            targetPersonaKo={ctrl.pipeline.targetPersonaKo}
            storyboardCutCount={ctrl.storyboardCutCount}
            activeStoryboardPacket={ctrl.activeStoryboardPacket}
            personalExperienceNoteKo={ctrl.userConfig.personalExperienceNoteKo ?? ""}
            roiRecommendation={ctrl.pipeline.roiRecommendation}
            onSelectCutCount={ctrl.setStoryboardCutCount}
            onGenerateStoryboard={ctrl.handleGenerateActiveStoryboard}
            onUpdateStoryboardCutDialogue={ctrl.handleUpdateStoryboardCutDialogue}
            onReplaceStoryboardPacket={ctrl.handleReplaceStoryboardPacket}
            onCopyStoryboardScript={ctrl.handleCopyStoryboardScript}
            onApplyPersonalExperience={ctrl.handleApplyPersonalExperience}
            onClearPersonalExperience={ctrl.handleClearPersonalExperience}
            onSelectContrarianMode={ctrl.setContrarianMode}
            onJumpToRecommendedLensModeB={ctrl.handleJumpToRecommendedLensModeB}
          />
        )}

        {ctrl.activeMode === "mode-b-channel-draft" && (
          <FreshIdeasModeBChannelPanel
            disabled={disabled}
            selectedLensIndex={ctrl.selectedLensIndex}
            selectedChannelId={ctrl.selectedChannelId}
            selectedRegister={ctrl.selectedRegister}
            bridgeForeignToKorea={ctrl.bridgeForeignToKorea}
            privacyMaskEnabled={ctrl.privacyMaskEnabled}
            extraBannedPhrases={ctrl.userConfig.extraBannedPhrases}
            persistedGlossarySpec={ctrl.userConfig.customGlossarySpec ?? ""}
            copyNoticeKo={ctrl.modeBCopyNoticeKo}
            isStreaming={ctrl.isStreaming}
            streamedText={ctrl.streamedText}
            streamProgressPct={ctrl.streamProgressPct}
            modeBDraft={ctrl.pipeline.modeBDraft}
            onSelectChannelId={ctrl.handleSelectChannelId}
            onChangeRegister={ctrl.handleChangeRegister}
            onToggleKoreaBridge={ctrl.handleToggleKoreaBridge}
            onTogglePrivacyMask={ctrl.handleTogglePrivacyMask}
            onCopyChannelDraft={ctrl.handleCopyChannelDraft}
            onNotifyStatus={ctrl.handleNotifyModeBStatus}
            onRelayToSkillChain={ctrl.handleRelayModeBToSkillChain}
            onGenerateStoryboardFromModeB={ctrl.handleGenerateStoryboardFromModeB}
            onChangePersistedGlossarySpec={ctrl.handleChangePersistedGlossarySpec}
            onAddBannedPhrase={ctrl.handleAddBannedPhrase}
            onRemoveBannedPhrase={ctrl.handleRemoveBannedPhrase}
            onRunStream={ctrl.handleRunStreamCallback}
            onStopStream={ctrl.handleStopStream}
          />
        )}

        <div
          className={ctrl.activeMode === "mode-c-ecosystem" ? "" : "hidden"}
          aria-hidden={ctrl.activeMode !== "mode-c-ecosystem"}
        >
          <FreshIdeasModeCEcosystemPanel
            disabled={disabled}
            sourceTitle={ctrl.pipeline.effectiveTitle}
            register={ctrl.selectedRegister}
            storyboardCutCount={ctrl.storyboardCutCount}
            preservedUrls={ctrl.pipeline.bundle.preservedUrls}
            extraBannedPhrases={ctrl.userConfig.extraBannedPhrases}
            requestedChainTab={ctrl.chainTabRequest}
            relayedChannelDraft={ctrl.relayedChannelDraft}
            persistedVoicePresetId={ctrl.userConfig.voicePresetId ?? "concise-lead"}
            persistedVoiceSampleKo={ctrl.userConfig.customVoiceSampleKo ?? ""}
            onClearRelayedChannelDraft={ctrl.handleClearRelayedChannelDraft}
            onPersistVoicePrefs={ctrl.handlePersistVoicePrefs}
            onRequestChainTab={ctrl.requestChainTab}
            privacyMaskEnabled={ctrl.privacyMaskEnabled}
            onTogglePrivacyMask={ctrl.handleTogglePrivacyMask}
            seriesPartCount={ctrl.seriesPartCount}
            onChangeSeriesPartCount={ctrl.handleChangeSeriesPartCount}
            onCopySkillHandoff={ctrl.handleCopySkillHandoff}
            lenses={ctrl.pipeline.activeLenses}
            modeC={ctrl.pipeline.modeC}
            exportNoticeKo={ctrl.exportNoticeKo}
            bankError={ctrl.bankError}
            onImportLegacyBank={ctrl.handleImportLegacyBank}
            onReopenBank={ctrl.handleReopenBank}
            savedRecords={ctrl.savedRecords}
            onSaveToIdeaBank={ctrl.handleSaveToIdeaBank}
            onCopyDocsMarkdown={ctrl.handleCopyDocsMarkdown}
            onExportSheetsCsv={ctrl.handleExportSheetsCsv}
            onDownloadSheetsCsvFile={ctrl.handleDownloadSheetsCsvFile}
            onExportFilteredBankCsv={ctrl.handleExportFilteredBankCsv}
            onExportStorySeed={ctrl.handleExportPrimaryStorySeed}
            onExportHybridStorySeed={ctrl.handleExportHybridStorySeed}
            onExportSeriesArcBible={ctrl.handleExportSeriesArcBibleCallback}
            onCopySnippet={ctrl.handleCopySnippet}
            onPromoteHybridToModeB={ctrl.handlePromoteHybridToModeB}
            onPromoteHybridToStoryboard={ctrl.handlePromoteHybridToStoryboard}
            onSelectSeriesEpisodeToModeB={ctrl.handleSelectSeriesEpisodeToModeB}
            onPromoteSeriesEpisodeToStoryboard={ctrl.handlePromoteSeriesEpisodeToStoryboard}
            onChangeRecordStatus={ctrl.handleChangeBankStatus}
            onReopenRecordToModeB={ctrl.handleReopenBankRecordToModeB}
            onReopenRecordToStoryboard={ctrl.handleReopenBankRecordToStoryboard}
            onRecallBankSource={ctrl.handleRecallBankSource}
            onDeleteRecord={ctrl.handleDeleteBankRecord}
          />
        </div>
      </section>
    </FreshIdeasActionAuthorityContext.Provider>
  );
}
