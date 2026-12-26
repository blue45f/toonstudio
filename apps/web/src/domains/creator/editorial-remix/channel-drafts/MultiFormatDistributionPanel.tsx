/**
 * Mode C Ecosystem Chaining Panel:
 * 40/60 Hybrid Promotion, 1-to-3 OSMU, 4-Skill Live Chaining Workbench,
 * 3/4/5-Part Series Curriculum, and Bidirectional Idea Bank + Storyboard Restore + Filtered CSV.
 */

import { memo, useCallback, useMemo, useRef, useState, type KeyboardEvent } from "react";
import {
  ArrowUpRight,
  Clapperboard,
  Copy,
  Database,
  Download,
  FileSpreadsheet,
  FileText,
  GitMerge,
  Layers,
  Shield,
  Trash2,
} from "lucide-react";

import type { KoreanSpeechRegister } from "../contracts";
import type { RelayedModeBChannelDraft } from "./preflight-relay";
import type { FreshIdeaLensCardV2 } from "../lenses/orthogonal-lenses";
import type { SerializedArcBiblePack } from "../pacing/season-arc-bible";
import type { VoicePresetId } from "../advisory/advisory-voice-chain";
import type { StoryboardCutCountOption } from "../storyboard/cut-seed-packet";
import { mapSkillIdToChainingTab, type ChainingTabId } from "../advisory/meeting-brief-builder";
import {
  buildHybridFusedLensCard,
  deidentifyInternalDraftText,
  fuseTwoLensAngles,
  type ChainedSkillHandoffPacket,
  type HybridAngleFusionResult,
  type IdeaBankSpreadsheetRow,
  type ModeCEcosystemBundle,
  type SeriesPartCountOption,
} from "./distribution-quality";
import {
  filterStoredIdeaBankRecords,
  resolveRovingKeyIndex,
  type IdeaBankStatusFilter,
  type StoredIdeaBankRecord,
} from "./archive-export-bridge";
import { FreshIdeasSkillChainingWorkbench } from "../advisory/AdvisoryVoiceChainWorkbench";
import { StudioFreshIdeasSeriesCard } from "../pacing/SerializedArcCard";

const MOTION_BTN =
  "transition-[background-color,border-color,color,opacity,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none";

const OSMU_TABS = [
  ["linkedin", "링크드인"],
  ["newsletter", "뉴스레터"],
  ["shorts", "60초 쇼츠"],
] as const;

const BANK_STATUS_FILTERS: readonly { readonly id: IdeaBankStatusFilter; readonly labelKo: string }[] = [
  { id: "All", labelKo: "전체" },
  { id: "Seed", labelKo: "Seed" },
  { id: "Drafted", labelKo: "Drafted" },
  { id: "Published", labelKo: "Published" },
];

export const FreshIdeasModeCEcosystemPanel = memo(function FreshIdeasModeCEcosystemPanel({
  disabled = false,
  sourceTitle = "",
  register = "haeyo",
  storyboardCutCount = 3,
  preservedUrls = [],
  extraBannedPhrases = [],
  requestedChainTab = null,
  relayedChannelDraft = null,
  persistedVoicePresetId,
  persistedVoiceSampleKo,
  onClearRelayedChannelDraft,
  onPersistVoicePrefs,
  onRequestChainTab,
  lenses,
  modeC,
  exportNoticeKo,
  bankError,
  onImportLegacyBank,
  onReopenBank,
  savedRecords,
  onSaveToIdeaBank,
  onCopyDocsMarkdown,
  onExportSheetsCsv,
  onDownloadSheetsCsvFile,
  onExportFilteredBankCsv,
  onExportStorySeed,
  onExportHybridStorySeed,
  onExportSeriesArcBible,
  onCopySnippet,
  privacyMaskEnabled = false,
  onTogglePrivacyMask,
  seriesPartCount = 5,
  onChangeSeriesPartCount,
  onCopySkillHandoff,
  onPromoteHybridToModeB,
  onPromoteHybridToStoryboard,
  onSelectSeriesEpisodeToModeB,
  onPromoteSeriesEpisodeToStoryboard,
  onChangeRecordStatus,
  onReopenRecordToModeB,
  onReopenRecordToStoryboard,
  onRecallBankSource,
  onDeleteRecord,
}: {
  readonly disabled?: boolean;
  readonly sourceTitle?: string;
  readonly register?: KoreanSpeechRegister;
  readonly storyboardCutCount?: StoryboardCutCountOption;
  readonly preservedUrls?: readonly string[];
  readonly extraBannedPhrases?: readonly string[];
  readonly requestedChainTab?: { readonly tab: ChainingTabId; readonly seq: number } | null;
  readonly relayedChannelDraft?: RelayedModeBChannelDraft | null;
  readonly persistedVoicePresetId?: VoicePresetId;
  readonly persistedVoiceSampleKo?: string;
  readonly onClearRelayedChannelDraft?: () => void;
  readonly onPersistVoicePrefs?: (presetId: VoicePresetId, customSampleKo: string) => void;
  readonly onRequestChainTab?: (tab: ChainingTabId) => void;
  readonly lenses: readonly FreshIdeaLensCardV2[];
  readonly modeC: ModeCEcosystemBundle;
  readonly exportNoticeKo: string;
  readonly bankError: string;
  readonly privacyMaskEnabled?: boolean;
  readonly onTogglePrivacyMask?: () => void;
  readonly seriesPartCount?: SeriesPartCountOption;
  readonly onChangeSeriesPartCount?: (count: SeriesPartCountOption) => void;
  readonly onCopySkillHandoff?: (packet: ChainedSkillHandoffPacket) => void;
  readonly onImportLegacyBank: () => void;
  readonly onReopenBank: () => void;
  readonly savedRecords: readonly StoredIdeaBankRecord[];
  readonly onSaveToIdeaBank: () => void;
  readonly onCopyDocsMarkdown: (customFusion?: HybridAngleFusionResult) => void;
  readonly onExportSheetsCsv: () => void;
  readonly onDownloadSheetsCsvFile?: () => void;
  readonly onExportFilteredBankCsv?: (records: readonly StoredIdeaBankRecord[]) => void;
  readonly onExportStorySeed?: () => void;
  readonly onExportHybridStorySeed?: (hybridLens: FreshIdeaLensCardV2) => void;
  readonly onExportSeriesArcBible?: (arcPack: SerializedArcBiblePack) => void;
  readonly onCopySnippet?: (text: string, labelKo: string) => void;
  readonly onPromoteHybridToModeB?: (hybridLens: FreshIdeaLensCardV2) => void;
  readonly onPromoteHybridToStoryboard?: (hybridLens: FreshIdeaLensCardV2) => void;
  readonly onSelectSeriesEpisodeToModeB?: (lensIndex: number) => void;
  readonly onPromoteSeriesEpisodeToStoryboard?: (lensIndex: number) => void;
  readonly onChangeRecordStatus: (recordId: string, status: IdeaBankSpreadsheetRow["draftStatus"]) => void;
  readonly onReopenRecordToModeB?: (record: StoredIdeaBankRecord) => void;
  readonly onReopenRecordToStoryboard?: (record: StoredIdeaBankRecord) => void;
  readonly onRecallBankSource?: (record: StoredIdeaBankRecord) => void;
  readonly onDeleteRecord?: (recordId: string) => void;
}) {
  const applyMask = useCallback(
    (text: string) => (privacyMaskEnabled ? deidentifyInternalDraftText(text) : text),
    [privacyMaskEnabled],
  );
  const [fusionIdxA, setFusionIdxA] = useState(0);
  const [fusionIdxB, setFusionIdxB] = useState(2);
  const [osmuTab, setOsmuTab] = useState<"newsletter" | "linkedin" | "shorts">("linkedin");
  const [bankStatusFilter, setBankStatusFilter] = useState<IdeaBankStatusFilter>("All");
  const [bankSearchQuery, setBankSearchQuery] = useState("");
  const [fallbackChainTab, setFallbackChainTab] = useState<{
    readonly tab: ChainingTabId;
    readonly seq: number;
  } | null>(null);
  const osmuRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const handleOsmuKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const nextIdx = resolveRovingKeyIndex(event.key, index, OSMU_TABS.length);
    if (nextIdx === null) return;
    event.preventDefault();
    const target = OSMU_TABS[nextIdx];
    if (!target) return;
    setOsmuTab(target[0]);
    osmuRefs.current[nextIdx]?.focus();
  };

  const effectiveRequestedTab = onRequestChainTab ? requestedChainTab : fallbackChainTab;

  const lensA = lenses[fusionIdxA] ?? lenses[0]!;
  const lensB = lenses[fusionIdxB] ?? lenses[Math.min(2, lenses.length - 1)]!;
  const customFusion = useMemo(() => fuseTwoLensAngles(lensA, lensB), [lensA, lensB]);
  const hybridLensCard = useMemo(() => buildHybridFusedLensCard(lensA, lensB), [lensA, lensB]);
  const filteredRecords = useMemo(
    () => filterStoredIdeaBankRecords(savedRecords, { statusFilter: bankStatusFilter, query: bankSearchQuery }),
    [savedRecords, bankStatusFilter, bankSearchQuery],
  );

  const activeOsmuDraft =
    osmuTab === "newsletter"
      ? modeC.osmuPackage.longFormNewsletter
      : osmuTab === "shorts"
        ? modeC.osmuPackage.shortFormThreadsOrShorts
        : modeC.osmuPackage.linkedInFeedCut;

  return (
    <div
      data-testid="fresh-ideas-mode-c-panel"
      className="flex flex-col gap-3 rounded-lg border border-line bg-panel p-3 [word-break:keep-all]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            disabled={disabled}
            data-testid="fresh-ideas-save-bank-btn"
            onClick={onSaveToIdeaBank}
            className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-accent bg-raised px-3 py-1.5 text-xs font-medium text-fg ${MOTION_BTN}`}
          >
            <Database size={14} strokeWidth={1.5} className="shrink-0" aria-hidden />
            <span>아이디어 뱅크 5행 저장</span>
          </button>
          <button
            type="button"
            disabled={disabled}
            data-testid="fresh-ideas-export-story-seed-btn"
            onClick={onExportStorySeed}
            className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-accent bg-card px-3 py-1.5 text-xs font-medium text-fg hover:bg-raised ${MOTION_BTN}`}
          >
            <FileText size={14} strokeWidth={1.5} className="shrink-0 text-accent" aria-hidden />
            <span>스토리 컷 시드로 보내기</span>
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={onImportLegacyBank}
            className={`min-h-11 rounded-lg border border-line bg-card px-3 text-xs text-fg-2 hover:bg-raised ${MOTION_BTN}`}
          >
            이전 브라우저 기록 가져오기
          </button>
          {onTogglePrivacyMask && (
            <button
              type="button"
              disabled={disabled}
              aria-pressed={privacyMaskEnabled}
              data-testid="fresh-ideas-mode-c-privacy-toggle"
              onClick={onTogglePrivacyMask}
              className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs ${
                privacyMaskEnabled ? "border-accent bg-raised font-medium text-fg" : "border-line bg-card text-fg-2 hover:bg-raised"
              } ${MOTION_BTN}`}
            >
              <Shield size={13} strokeWidth={1.5} className="shrink-0" aria-hidden />
              <span>비식별 마스킹</span>
            </button>
          )}
          <button
            type="button"
            disabled={disabled}
            data-testid="fresh-ideas-copy-docs-btn"
            onClick={() => onCopyDocsMarkdown(customFusion)}
            className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-card px-3 py-1.5 text-xs text-fg-2 hover:bg-raised ${MOTION_BTN}`}
          >
            <Copy size={14} strokeWidth={1.5} className="shrink-0" aria-hidden />
            <span>Docs 마크다운+4시드 복사</span>
          </button>
          <button
            type="button"
            disabled={disabled}
            data-testid="fresh-ideas-export-csv-btn"
            onClick={onExportSheetsCsv}
            className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-card px-3 py-1.5 text-xs text-fg-2 hover:bg-raised ${MOTION_BTN}`}
          >
            <Download size={14} strokeWidth={1.5} className="shrink-0" aria-hidden />
            <span>Sheets 7열 CSV 복사</span>
          </button>
          {onDownloadSheetsCsvFile && (
            <button
              type="button"
              disabled={disabled}
              data-testid="fresh-ideas-download-csv-file-btn"
              onClick={onDownloadSheetsCsvFile}
              className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-card px-3 py-1.5 text-xs text-fg-2 hover:bg-raised ${MOTION_BTN}`}
            >
              <FileSpreadsheet size={14} strokeWidth={1.5} className="shrink-0" aria-hidden />
              <span>UTF-8 CSV 파일 저장</span>
            </button>
          )}
        </div>
        {exportNoticeKo && (
          <span role="status" data-testid="fresh-ideas-export-notice" className="font-mono text-xs text-fg-2">
            {exportNoticeKo}
          </span>
        )}
      </div>

      {bankError && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-fg-2">
          <p role="alert">{bankError}</p>
          <button
            type="button"
            disabled={disabled}
            onClick={onReopenBank}
            className={`min-h-11 rounded-lg border border-line bg-card px-3 hover:bg-raised ${MOTION_BTN}`}
          >
            아이디어 뱅크 다시 열기
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 gap-2.5 lg:grid-cols-2">
        <div className="rounded-lg border border-line bg-card p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 font-medium text-fg">
              <GitMerge size={14} strokeWidth={1.5} className="shrink-0 text-fg-2" aria-hidden />
              <span>40/60 하이브리드 각도 결합 ({customFusion.combinedLabelKo})</span>
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              <select
                aria-label="상단 40% 훅 렌즈 선택"
                data-testid="fresh-ideas-fusion-select-a"
                value={fusionIdxA}
                onChange={(e) => setFusionIdxA(Number(e.target.value))}
                className="min-h-11 rounded-lg border border-line bg-panel px-2.5 text-xs text-fg"
              >
                {lenses.map((l, idx) => (
                  <option key={l.id} value={idx}>
                    상단 40%: {l.indexTag} {l.labelKo}
                  </option>
                ))}
              </select>
              <select
                aria-label="하단 60% 전개 렌즈 선택"
                data-testid="fresh-ideas-fusion-select-b"
                value={fusionIdxB}
                onChange={(e) => setFusionIdxB(Number(e.target.value))}
                className="min-h-11 rounded-lg border border-line bg-panel px-2.5 text-xs text-fg"
              >
                {lenses.map((l, idx) => (
                  <option key={l.id} value={idx}>
                    하단 60%: {l.indexTag} {l.labelKo}
                  </option>
                ))}
              </select>
              {onCopySnippet && (
                <button
                  type="button"
                  disabled={disabled}
                  data-testid="fresh-ideas-copy-fusion-btn"
                  onClick={() =>
                    onCopySnippet(
                      applyMask(customFusion.mergedDraftKo),
                      `40/60 하이브리드 결합 (${customFusion.combinedLabelKo})`,
                    )
                  }
                  className={`inline-flex min-h-11 items-center gap-1 rounded-lg border border-line bg-panel px-2.5 text-xs text-fg-2 hover:border-accent hover:bg-raised hover:text-fg ${MOTION_BTN}`}
                >
                  <Copy size={12} strokeWidth={1.5} aria-hidden />
                  <span>결합 복사</span>
                </button>
              )}
            </div>
          </div>
          <p className="mt-2 leading-5 text-fg-2">{applyMask(customFusion.top40HookFrameKo)}</p>
          <p className="mt-1 leading-5 text-fg-3">{applyMask(customFusion.bottom60ProofResolutionKo)}</p>
          {(onPromoteHybridToModeB || onPromoteHybridToStoryboard || onExportHybridStorySeed) && (
            <div className="mt-2.5 flex flex-wrap gap-1.5 border-t border-line pt-2.5">
              {onExportHybridStorySeed && (
                <button
                  type="button"
                  disabled={disabled}
                  data-testid="fresh-ideas-export-hybrid-seed-btn"
                  onClick={() => onExportHybridStorySeed(hybridLensCard)}
                  className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-accent bg-card px-3 py-1.5 text-xs font-medium text-fg hover:bg-raised ${MOTION_BTN}`}
                >
                  <FileText size={13} strokeWidth={1.5} className="shrink-0 text-accent" aria-hidden />
                  <span>이 결합으로 스토리 시드 보내기</span>
                </button>
              )}
              {onPromoteHybridToModeB && (
                <button
                  type="button"
                  disabled={disabled}
                  data-testid="fresh-ideas-promote-hybrid-mode-b-btn"
                  onClick={() => onPromoteHybridToModeB(hybridLensCard)}
                  className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-accent bg-raised px-3 py-1.5 text-xs font-medium text-fg ${MOTION_BTN}`}
                >
                  <span>이 결합으로 채널·스펙 초안 열기</span>
                </button>
              )}
              {onPromoteHybridToStoryboard && (
                <button
                  type="button"
                  disabled={disabled}
                  data-testid="fresh-ideas-promote-hybrid-storyboard-btn"
                  onClick={() => onPromoteHybridToStoryboard(hybridLensCard)}
                  className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-panel px-3 py-1.5 text-xs text-fg-2 hover:bg-raised ${MOTION_BTN}`}
                >
                  <Clapperboard size={13} strokeWidth={1.5} className="shrink-0 text-accent" aria-hidden />
                  <span>이 결합으로 콘티 패킷 생성</span>
                </button>
              )}
            </div>
          )}
        </div>

        <div data-testid="fresh-ideas-mode-c-osmu-card" className="rounded-lg border border-line bg-card p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 font-medium text-fg">
              <Layers size={14} strokeWidth={1.5} className="shrink-0 text-fg-2" aria-hidden />
              <span>1-to-3 OSMU 멀티포맷 패키지</span>
            </span>
            <div className="flex flex-wrap items-center gap-1">
              <div role="group" aria-label="OSMU 포맷 전환" className="flex flex-wrap gap-1">
                {OSMU_TABS.map(([tabId, label], idx) => (
                  <button
                    key={tabId}
                    ref={(el) => {
                      osmuRefs.current[idx] = el;
                    }}
                    type="button"
                    aria-pressed={osmuTab === tabId}
                    data-testid={`fresh-ideas-osmu-${tabId}`}
                    onClick={() => setOsmuTab(tabId)}
                    onKeyDown={(event) => handleOsmuKeyDown(event, idx)}
                    className={`min-h-11 rounded-lg border px-2.5 py-1.5 text-xs ${
                      osmuTab === tabId ? "border-accent bg-raised font-medium text-fg" : "border-line bg-panel text-fg-3 hover:bg-raised"
                    } ${MOTION_BTN}`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {onCopySnippet && (
                <button
                  type="button"
                  disabled={disabled}
                  data-testid="fresh-ideas-copy-osmu-btn"
                  onClick={() =>
                    onCopySnippet(
                      applyMask(
                        `${activeOsmuDraft.headlineVariants.directThesisKo}\n\n${activeOsmuDraft.bodySectionsKo.join("\n\n")}\n\n마무리 제안 (CTA): ${activeOsmuDraft.closingCtaKo}`,
                      ),
                      `OSMU ${activeOsmuDraft.channelLabelKo} 포맷`,
                    )
                  }
                  className={`inline-flex min-h-11 items-center gap-1 rounded-lg border border-line bg-panel px-2.5 text-xs text-fg-2 hover:border-accent hover:bg-raised hover:text-fg ${MOTION_BTN}`}
                >
                  <Copy size={12} strokeWidth={1.5} aria-hidden />
                  <span>포맷 복사</span>
                </button>
              )}
            </div>
          </div>
          <p data-testid="fresh-ideas-osmu-headline" className="mt-2 font-medium text-fg">
            {applyMask(activeOsmuDraft.headlineVariants.directThesisKo)}
          </p>
          <p data-testid="fresh-ideas-osmu-body" className="mt-1 whitespace-pre-line leading-5 text-fg-2">
            {applyMask(activeOsmuDraft.bodySectionsKo[0] ?? "")}
          </p>
        </div>
      </div>

      <FreshIdeasSkillChainingWorkbench
        disabled={disabled}
        sourceTitle={sourceTitle}
        preservedUrls={preservedUrls}
        extraBannedPhrases={extraBannedPhrases}
        lenses={lenses}
        modeC={modeC}
        privacyMaskEnabled={privacyMaskEnabled}
        requestedTab={effectiveRequestedTab}
        relayedChannelDraft={relayedChannelDraft}
        persistedVoicePresetId={persistedVoicePresetId}
        persistedVoiceSampleKo={persistedVoiceSampleKo}
        onClearRelayedChannelDraft={onClearRelayedChannelDraft}
        onPersistVoicePrefs={onPersistVoicePrefs}
        onSelectLensToModeB={onSelectSeriesEpisodeToModeB}
      />

      <div className="grid grid-cols-1 gap-2.5 lg:grid-cols-2">
        <StudioFreshIdeasSeriesCard
          disabled={disabled}
          modeC={modeC}
          lenses={lenses}
          sourceTitle={sourceTitle}
          register={register}
          cutCountOption={storyboardCutCount}
          privacyMaskEnabled={privacyMaskEnabled}
          seriesPartCount={seriesPartCount}
          applyMask={applyMask}
          onChangeSeriesPartCount={onChangeSeriesPartCount}
          onSelectSeriesEpisodeToModeB={onSelectSeriesEpisodeToModeB}
          onPromoteSeriesEpisodeToStoryboard={onPromoteSeriesEpisodeToStoryboard}
          onExportSeriesArcBible={onExportSeriesArcBible}
          onCopySnippet={onCopySnippet}
          onCopySkillHandoff={(pkt) => {
            const targetTab = mapSkillIdToChainingTab(pkt.skillId);
            if (onRequestChainTab) {
              onRequestChainTab(targetTab);
            } else {
              setFallbackChainTab((prev) => ({ tab: targetTab, seq: (prev?.seq ?? 0) + 1 }));
            }
            onCopySkillHandoff?.(pkt);
          }}
        />

        <div className="rounded-lg border border-line bg-card p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-medium text-fg tabular-nums">
              로컬 아이디어 뱅크 상태 관리 ({filteredRecords.length}/{savedRecords.length}건)
            </span>
            {savedRecords.length > 0 && (
              <div className="flex flex-wrap items-center gap-1">
                {BANK_STATUS_FILTERS.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    disabled={disabled}
                    data-testid={`fresh-ideas-bank-filter-${f.id}`}
                    onClick={() => setBankStatusFilter(f.id)}
                    className={`min-h-11 rounded-lg border px-2 py-1 font-mono text-xs ${
                      bankStatusFilter === f.id
                        ? "border-accent bg-raised font-medium text-fg"
                        : "border-line bg-panel text-fg-3 hover:bg-raised"
                    } ${MOTION_BTN}`}
                  >
                    {f.labelKo}
                  </button>
                ))}
                {onExportFilteredBankCsv && filteredRecords.length > 0 && (
                  <button
                    type="button"
                    disabled={disabled}
                    data-testid="fresh-ideas-bank-export-filtered-csv-btn"
                    onClick={() => onExportFilteredBankCsv(filteredRecords)}
                    className={`inline-flex min-h-11 items-center gap-1 rounded-lg border border-accent bg-panel px-2.5 py-1 font-mono text-xs text-fg hover:bg-raised ${MOTION_BTN}`}
                  >
                    <Download size={11} strokeWidth={1.5} className="shrink-0 text-accent" aria-hidden />
                    <span>필터 CSV 복사</span>
                  </button>
                )}
              </div>
            )}
          </div>

          {savedRecords.length > 0 && (
            <input
              type="search"
              disabled={disabled}
              aria-label="아이디어 뱅크 키워드 검색"
              data-testid="fresh-ideas-bank-search-input"
              value={bankSearchQuery}
              placeholder="헤드라인·렌즈·소스 검색"
              onChange={(e) => setBankSearchQuery(e.target.value)}
              className="mt-2 min-h-11 w-full rounded-lg border border-line bg-panel px-2.5 text-xs text-fg"
            />
          )}

          {filteredRecords.length > 0 ? (
            <ul className="mt-2 max-h-64 space-y-1.5 overflow-y-auto overscroll-contain">
              {filteredRecords.slice(0, 25).map((rec) => (
                <li
                  key={rec.id}
                  className="flex flex-wrap items-center justify-between gap-1.5 rounded border border-line bg-panel px-2.5 py-1.5"
                >
                  <span className="min-w-0 flex-1 truncate text-xs text-fg-2">
                    <strong className="font-mono text-fg">{rec.lensId}</strong> · {applyMask(rec.headlineKo)}
                  </span>
                  <div className="flex flex-wrap items-center gap-1">
                    {onReopenRecordToModeB && (
                      <button
                        type="button"
                        disabled={disabled}
                        aria-label={`${rec.lensId} 초안 열기`}
                        data-testid={`fresh-ideas-bank-open-${rec.id}`}
                        onClick={() => onReopenRecordToModeB(rec)}
                        className={`inline-flex min-h-11 items-center gap-1 rounded-lg border border-line bg-card px-2 py-1 text-xs text-fg-2 hover:bg-raised ${MOTION_BTN}`}
                      >
                        <span>초안 열기</span>
                        <ArrowUpRight size={11} strokeWidth={1.5} aria-hidden />
                      </button>
                    )}
                    {onReopenRecordToStoryboard && (
                      <button
                        type="button"
                        disabled={disabled}
                        aria-label={`${rec.lensId} 콘티 생성`}
                        data-testid={`fresh-ideas-bank-storyboard-${rec.id}`}
                        onClick={() => onReopenRecordToStoryboard(rec)}
                        className={`inline-flex min-h-11 items-center gap-1 rounded-lg border border-line bg-card px-2 py-1 text-xs text-fg-2 hover:bg-raised ${MOTION_BTN}`}
                      >
                        <Clapperboard size={11} strokeWidth={1.5} className="shrink-0 text-accent" aria-hidden />
                        <span>콘티 생성</span>
                      </button>
                    )}
                    {onRecallBankSource && (
                      <button
                        type="button"
                        disabled={disabled}
                        aria-label={`${rec.lensId} 출처 불러오기`}
                        data-testid={`fresh-ideas-bank-recall-source-${rec.id}`}
                        onClick={() => onRecallBankSource(rec)}
                        className={`inline-flex min-h-11 items-center rounded-lg border border-line bg-card px-2 py-1 text-xs text-fg-2 hover:bg-raised ${MOTION_BTN}`}
                      >
                        출처 불러오기
                      </button>
                    )}
                    <select
                      aria-label={`${rec.lensId} 진행 상태`}
                      data-testid={`fresh-ideas-bank-status-${rec.id}`}
                      value={rec.draftStatus}
                      onChange={(e) =>
                        onChangeRecordStatus(rec.id, e.target.value as IdeaBankSpreadsheetRow["draftStatus"])
                      }
                      className="min-h-11 rounded-lg border border-line bg-card px-2 font-mono text-xs text-fg"
                    >
                      <option value="Seed">Seed</option>
                      <option value="Drafted">Drafted</option>
                      <option value="Published">Published</option>
                    </select>
                    {onDeleteRecord && (
                      <button
                        type="button"
                        disabled={disabled}
                        aria-label={`${rec.lensId} 시드 삭제`}
                        data-testid={`fresh-ideas-bank-delete-${rec.id}`}
                        onClick={() => onDeleteRecord(rec.id)}
                        className={`inline-flex min-h-11 items-center justify-center rounded-lg border border-line bg-card px-2 text-fg-3 hover:border-bad/50 hover:text-bad ${MOTION_BTN}`}
                      >
                        <Trash2 size={12} strokeWidth={1.5} aria-hidden />
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 text-xs text-fg-3">
              {savedRecords.length === 0
                ? "상단 [아이디어 뱅크 5행 저장] 버튼을 누르면 7열 메타데이터 시드가 브라우저에 보관돼요."
                : "선택한 필터·검색어와 일치하는 아이디어 시드가 없어요."}
            </p>
          )}
        </div>
      </div>
    </div>
  );
});
