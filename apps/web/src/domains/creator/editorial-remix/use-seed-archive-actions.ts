import { useCallback, useMemo, type Dispatch, type MutableRefObject, type SetStateAction } from "react";

import type { FreshIdeasMode, KoreanSpeechRegister, TargetChannelId } from "./contracts";
import type { FreshIdeasEpisodeTelemetrySnapshot } from "./pacing/episode-cut-telemetry";
import { freshIdeasIdeaBank } from "./seed-archive-repository";
import type { FreshIdeaLensCardV2, FreshIdeasReviewFeedbackSignal } from "./lenses/orthogonal-lenses";
import {
  deidentifyInternalDraftText,
  type ChainedSkillHandoffPacket,
  type HybridAngleFusionResult,
  type IdeaBankSpreadsheetRow,
} from "./channel-drafts/distribution-quality";
import type { SerializedArcBiblePack } from "./pacing/season-arc-bible";
import {
  buildFreshIdeasToPaceStoryboardSync,
  clearFreshIdeasInboundHandoff,
  publishStoryboardToPaceBoard,
  type FreshIdeasCrossSurfaceBridgeEnvelope,
  type MotionToFreshIdeasHandoffPacket,
  type PaceToFreshIdeasHandoffPacket,
  type SparkToFreshIdeasHandoffPacket,
} from "./pacing/spark-pace-motion-bridge";
import {
  buildFreshIdeasStorySeedPayload,
  type FreshIdeasStorySeedPayload,
} from "./storyboard/story-seed-bridge";
import {
  applyStoryboardCutDialogueOverride,
  buildThreeCutStoryboardSeedPacket,
  type FreshIdeasThreeCutStoryboardPacket,
  type StoryboardCutCountOption,
} from "./storyboard/cut-seed-packet";
import {
  buildFreshIdeasStoryboardKey,
  type FreshIdeasWorkbenchPipelineResult,
} from "./workbench-pipeline";
import {
  buildIdeaBankSourceDraft,
  buildStructuredGoogleDocMarkdown,
  rehydrateIdeaBankRecordForModeB,
  serializeIdeaBankCsv,
  serializeIdeaBankCsvWithBom,
  type StoredIdeaBankRecord,
} from "./channel-drafts/archive-export-bridge";
import type { CustomSourceDraftState } from "./lenses/MultimodalSourceDeconstructDrawer";
import type { FreshIdeasAuthoritySource } from "./use-action-authority";
import { studioLocalDatabaseOwnershipBusyUserMessage } from "../workspace/local-database-ownership";

const IDEA_BANK_BUSY_MESSAGE =
  "다른 Studio 탭이 로컬 저장소를 사용 중이에요. 그 탭을 닫고 다시 열어 주세요.";

export function formatFreshIdeasBankError(cause: unknown, fallback: string): string {
  return studioLocalDatabaseOwnershipBusyUserMessage(cause, IDEA_BANK_BUSY_MESSAGE) ?? fallback;
}

export interface FreshIdeasBankAndBridgeLatestSnapshot {
  readonly captureAction: FreshIdeasAuthoritySource;
  readonly pipeline: FreshIdeasWorkbenchPipelineResult;
  readonly selectedRegister: KoreanSpeechRegister;
  readonly storyboardCutCount: StoryboardCutCountOption;
  readonly privacyMaskEnabled: boolean;
  readonly episodeTelemetry: FreshIdeasEpisodeTelemetrySnapshot;
  readonly activeStoryboardPacket: FreshIdeasThreeCutStoryboardPacket | null;
  readonly currentPacketKey: string;
  readonly customDraft: CustomSourceDraftState;
  readonly inboundMotionFeedback: FreshIdeasReviewFeedbackSignal | null | undefined;
  readonly sourceBeforeBankRecall: {
    readonly draft: CustomSourceDraftState;
    readonly motionFeedback: FreshIdeasReviewFeedbackSignal | null | undefined;
  } | null;
  readonly onExportStorySeed?: (payload: FreshIdeasStorySeedPayload) => void;
  readonly onCreateStoryboardSeedPacket?: (packet: FreshIdeasThreeCutStoryboardPacket) => void;
  readonly onExportSeriesArcBible?: (arcPack: SerializedArcBiblePack) => void;
}

export interface UseFreshIdeasBankAndBridgeActionsParams {
  readonly latestRef: MutableRefObject<FreshIdeasBankAndBridgeLatestSnapshot>;
  readonly hasExportSeriesArcBible: boolean;
  readonly emitStatus: (notice: string) => void;
  readonly publishWithClipboard: (
    text: string,
    formatMessage: (copied: boolean) => string,
    target?: "mode-c" | "mode-b",
  ) => Promise<void>;
  readonly setActiveMode: Dispatch<SetStateAction<FreshIdeasMode>>;
  readonly setSelectedLensIndex: Dispatch<SetStateAction<number>>;
  readonly setPromotedHybridLens: Dispatch<SetStateAction<FreshIdeaLensCardV2 | null>>;
  readonly setStoryboardCutCount: Dispatch<SetStateAction<StoryboardCutCountOption>>;
  readonly setSelectedChannelId: Dispatch<SetStateAction<TargetChannelId>>;
  readonly setCustomDraft: Dispatch<SetStateAction<CustomSourceDraftState>>;
  readonly setSavedRecords: Dispatch<SetStateAction<readonly StoredIdeaBankRecord[]>>;
  readonly setBankError: Dispatch<SetStateAction<string>>;
  readonly setExportNoticeKo: Dispatch<SetStateAction<string>>;
  readonly setSourceBeforeBankRecall: Dispatch<
    SetStateAction<{
      readonly draft: CustomSourceDraftState;
      readonly motionFeedback: FreshIdeasReviewFeedbackSignal | null | undefined;
    } | null>
  >;
  readonly setInboundMotionFeedback: Dispatch<
    SetStateAction<FreshIdeasReviewFeedbackSignal | null | undefined>
  >;
  readonly setBridgeEnvelope: Dispatch<SetStateAction<FreshIdeasCrossSurfaceBridgeEnvelope>>;
  readonly setStoryboardPacketState: Dispatch<
    SetStateAction<{
      readonly key: string;
      readonly packet: FreshIdeasThreeCutStoryboardPacket;
    } | null>
  >;
}

export function useFreshIdeasBankAndBridgeActions({
  latestRef,
  hasExportSeriesArcBible,
  emitStatus,
  publishWithClipboard,
  setActiveMode,
  setSelectedLensIndex,
  setPromotedHybridLens,
  setStoryboardCutCount,
  setSelectedChannelId,
  setCustomDraft,
  setSavedRecords,
  setBankError,
  setExportNoticeKo,
  setSourceBeforeBankRecall,
  setInboundMotionFeedback,
  setBridgeEnvelope,
  setStoryboardPacketState,
}: UseFreshIdeasBankAndBridgeActionsParams) {
  const generateStoryboardForLens = useCallback(
    async (lens: FreshIdeaLensCardV2, cutCount: StoryboardCutCountOption) => {
      const cur = latestRef.current;
      if (!cur.captureAction()) return;
      const secondaryCandidate = lens.secondaryLensId
        ? cur.pipeline.activeLenses.find((item) => item.id === lens.secondaryLensId)
        : undefined;
      const packet = buildThreeCutStoryboardSeedPacket({
        lens,
        secondaryLens: secondaryCandidate,
        telemetry: cur.episodeTelemetry,
        sourceTitle: cur.pipeline.effectiveTitle,
        register: cur.selectedRegister,
        preservedUrls: cur.pipeline.bundle.preservedUrls,
        cutCountOption: cutCount,
      });
      setStoryboardPacketState({
        key: buildFreshIdeasStoryboardKey({
          lens,
          cutCount,
          effectiveTitle: cur.pipeline.effectiveTitle,
          selectedRegister: cur.selectedRegister,
          episodeTelemetry: cur.episodeTelemetry,
        }),
        packet,
      });
      publishStoryboardToPaceBoard(buildFreshIdeasToPaceStoryboardSync(packet, lens));
      cur.onCreateStoryboardSeedPacket?.(packet);
      const mdOut = cur.privacyMaskEnabled
        ? deidentifyInternalDraftText(packet.clipboardMarkdownKo)
        : packet.clipboardMarkdownKo;
      await publishWithClipboard(
        mdOut,
        (copied) => `${packet.summaryKo}${copied ? " · 클립보드 복사됨" : ""}`,
      );
    },
    [latestRef, publishWithClipboard, setStoryboardPacketState],
  );

  const runIdeaBankTask = useCallback(
    async (
      task: () => Promise<{
        readonly records: readonly StoredIdeaBankRecord[];
        readonly notice?: string;
        readonly emitStatus?: boolean;
      }>,
      fallbackError: string,
      clearNotice = true,
    ) => {
      const allowed = latestRef.current.captureAction();
      if (!allowed) return;
      if (clearNotice) setExportNoticeKo("");
      try {
        const { records, notice, emitStatus: shouldEmit } = await task();
        if (!allowed()) return;
        setSavedRecords(records);
        setBankError("");
        if (notice) {
          setExportNoticeKo(notice);
          if (shouldEmit) emitStatus(notice);
        }
      } catch (cause) {
        if (allowed()) setBankError(formatFreshIdeasBankError(cause, fallbackError));
      }
    },
    [emitStatus, latestRef, setBankError, setExportNoticeKo, setSavedRecords],
  );

  const handleSaveToIdeaBank = useCallback(() => {
    void runIdeaBankTask(async () => {
      const records = await freshIdeasIdeaBank.append(latestRef.current.pipeline.modeC.ideaBankRows);
      return {
        records,
        notice: `로컬 아이디어 뱅크 저장 완료 (누적 ${records.length}건)`,
        emitStatus: true,
      };
    }, "아이디어 뱅크에 저장하지 못했어요. 필요하면 CSV로 복사하세요.");
  }, [latestRef, runIdeaBankTask]);

  const handleChangeBankStatus = useCallback(
    (recordId: string, status: IdeaBankSpreadsheetRow["draftStatus"]) => {
      void runIdeaBankTask(async () => {
        const records = await freshIdeasIdeaBank.updateStatus(recordId, status);
        return { records, notice: `아이디어 뱅크 상태 변경: ${status}`, emitStatus: true };
      }, "아이디어 뱅크 상태를 바꾸지 못했어요. 다시 시도해 주세요.");
    },
    [runIdeaBankTask],
  );

  const handleDeleteBankRecord = useCallback(
    (recordId: string) => {
      void runIdeaBankTask(async () => {
        const records = await freshIdeasIdeaBank.remove(recordId);
        return {
          records,
          notice: `아이디어 뱅크 시드 삭제 완료 (잔여 ${records.length}건)`,
          emitStatus: true,
        };
      }, "아이디어 뱅크 시드를 삭제하지 못했어요.");
    },
    [runIdeaBankTask],
  );

  const handleRecallBankSource = useCallback(
    (record: StoredIdeaBankRecord) => {
      const cur = latestRef.current;
      const { matchedLensIndex } = rehydrateIdeaBankRecordForModeB(record, cur.pipeline.activeLenses);
      setSourceBeforeBankRecall({ draft: cur.customDraft, motionFeedback: cur.inboundMotionFeedback });
      setInboundMotionFeedback(undefined);
      setCustomDraft(buildIdeaBankSourceDraft(record));
      if (matchedLensIndex !== null) setSelectedLensIndex(matchedLensIndex);
      setPromotedHybridLens(null);
      setActiveMode("mode-a-5-lens");
      emitStatus("저장한 출처를 렌즈 작업으로 불러왔어요.");
    },
    [
      emitStatus,
      latestRef,
      setActiveMode,
      setCustomDraft,
      setInboundMotionFeedback,
      setPromotedHybridLens,
      setSelectedLensIndex,
      setSourceBeforeBankRecall,
    ],
  );

  const handleUndoSourceRecall = useCallback(() => {
    const prev = latestRef.current.sourceBeforeBankRecall;
    if (!prev) return;
    setInboundMotionFeedback(prev.motionFeedback);
    setCustomDraft(prev.draft);
    setSourceBeforeBankRecall(null);
  }, [latestRef, setCustomDraft, setInboundMotionFeedback, setSourceBeforeBankRecall]);

  const handleReopenBankRecordToModeB = useCallback(
    (record: StoredIdeaBankRecord) => {
      const resolved = rehydrateIdeaBankRecordForModeB(record, latestRef.current.pipeline.activeLenses);
      if (resolved.channelId) setSelectedChannelId(resolved.channelId);
      if (resolved.matchedLensIndex !== null) {
        setPromotedHybridLens(null);
        setSelectedLensIndex(resolved.matchedLensIndex);
      } else {
        setPromotedHybridLens(resolved.lens);
      }
      setActiveMode("mode-b-channel-draft");
      emitStatus(`아이디어 뱅크 시드 복원 완료: ${record.lensId}`);
    },
    [emitStatus, latestRef, setActiveMode, setPromotedHybridLens, setSelectedChannelId, setSelectedLensIndex],
  );

  const handleReopenBankRecordToStoryboard = useCallback(
    (record: StoredIdeaBankRecord) => {
      const cur = latestRef.current;
      const resolved = rehydrateIdeaBankRecordForModeB(record, cur.pipeline.activeLenses);
      if (resolved.matchedLensIndex !== null) {
        setPromotedHybridLens(null);
        setSelectedLensIndex(resolved.matchedLensIndex);
      } else {
        setPromotedHybridLens(resolved.lens);
      }
      setActiveMode("mode-a-5-lens");
      void generateStoryboardForLens(resolved.lens, cur.storyboardCutCount);
    },
    [generateStoryboardForLens, latestRef, setActiveMode, setPromotedHybridLens, setSelectedLensIndex],
  );

  const handleImportLegacyBank = useCallback(() => {
    void runIdeaBankTask(async () => {
      const { records, imported } = await freshIdeasIdeaBank.importLegacy();
      return {
        records,
        notice:
          imported > 0
            ? `기존 아이디어 뱅크에서 ${imported}건을 가져왔어요.`
            : "가져올 새 브라우저 기록이 없어요.",
      };
    }, "기존 기록을 가져오지 못했어요. 브라우저 원본은 바뀌지 않았어요.");
  }, [runIdeaBankTask]);

  const handleReopenBank = useCallback(() => {
    void runIdeaBankTask(
      async () => {
        const { retryFailedStudioLocalDatabaseOpen } = await import("../workspace/local-database-runtime");
        await retryFailedStudioLocalDatabaseOpen();
        return { records: await freshIdeasIdeaBank.list() };
      },
      "아이디어 뱅크를 다시 열지 못했어요.",
      false,
    );
  }, [runIdeaBankTask]);

  const handleCopyDocsMarkdown = useCallback(
    (customFusion?: HybridAngleFusionResult) => {
      const cur = latestRef.current;
      const md = buildStructuredGoogleDocMarkdown(cur.pipeline.modeC, {
        deidentify: cur.privacyMaskEnabled,
        customFusion,
      });
      void publishWithClipboard(
        md,
        (copied) =>
          `Google Docs 마크다운+${cur.pipeline.modeC.serializedSeries.length}부작 준비 (${md.length}자${cur.privacyMaskEnabled ? " · 비식별" : ""}${copied ? " · 클립보드 복사됨" : ""})`,
      );
    },
    [latestRef, publishWithClipboard],
  );

  const handleExportSheetsCsv = useCallback(() => {
    const cur = latestRef.current;
    const csv = serializeIdeaBankCsv(cur.pipeline.modeC.ideaBankRows, { deidentify: cur.privacyMaskEnabled });
    void publishWithClipboard(
      csv,
      (copied) =>
        `Google Sheets 7열 CSV 직렬화 완료 (${cur.pipeline.modeC.ideaBankRows.length}행${copied ? " · 클립보드 복사됨" : ""})`,
    );
  }, [latestRef, publishWithClipboard]);

  const handleExportFilteredBankCsv = useCallback(
    (records: readonly StoredIdeaBankRecord[]) => {
      const cur = latestRef.current;
      const csv = serializeIdeaBankCsv(records, { deidentify: cur.privacyMaskEnabled });
      void publishWithClipboard(
        csv,
        (copied) =>
          `필터된 아이디어 뱅크 CSV 준비 완료 (${records.length}행${cur.privacyMaskEnabled ? " · 비식별" : ""}${copied ? " · 클립보드 복사됨" : ""})`,
      );
    },
    [latestRef, publishWithClipboard],
  );

  const handleCopySkillHandoff = useCallback(
    (pkt: ChainedSkillHandoffPacket) => {
      const cur = latestRef.current;
      const out = cur.privacyMaskEnabled ? deidentifyInternalDraftText(pkt.promptTextKo) : pkt.promptTextKo;
      void publishWithClipboard(
        out,
        (copied) =>
          `${pkt.badgeLabelKo} 프롬프트 준비 (${out.length}자${cur.privacyMaskEnabled ? " · 비식별" : ""}${copied ? " · 클립보드 복사됨" : ""})`,
      );
    },
    [latestRef, publishWithClipboard],
  );

  const handleDownloadSheetsCsvFile = useCallback(() => {
    const cur = latestRef.current;
    if (!cur.captureAction()) return;
    const bomCsv = serializeIdeaBankCsvWithBom(cur.pipeline.modeC.ideaBankRows, {
      deidentify: cur.privacyMaskEnabled,
    });
    try {
      const blob = new Blob([bomCsv], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `fresh-ideas-bank-${cur.pipeline.modeC.ideaBankRows[0]?.dateIso ?? "export"}.csv`;
      anchor.click();
      URL.revokeObjectURL(url);
    } catch {
      /* JSDOM 안전 폴백 */
    }
    const msg = `UTF-8 BOM 7열 CSV 파일 준비 완료 (${cur.pipeline.modeC.ideaBankRows.length}행)`;
    setExportNoticeKo(msg);
    emitStatus(msg);
  }, [emitStatus, latestRef, setExportNoticeKo]);

  const runExportStorySeed = useCallback(
    (lensOverride?: FreshIdeaLensCardV2) => {
      const cur = latestRef.current;
      if (!cur.captureAction()) return;
      const payload = buildFreshIdeasStorySeedPayload({
        sourceTitle: cur.privacyMaskEnabled
          ? deidentifyInternalDraftText(cur.pipeline.effectiveTitle)
          : cur.pipeline.effectiveTitle,
        lens: lensOverride ?? cur.pipeline.activeLens,
        modeC: lensOverride ? undefined : cur.pipeline.modeC,
        lenses: cur.pipeline.activeLenses,
        targetPersonaKo: cur.pipeline.targetPersonaKo,
        register: cur.selectedRegister,
        preservedUrls: cur.pipeline.bundle.preservedUrls,
      });
      cur.onExportStorySeed?.(payload);
      const serialized = cur.privacyMaskEnabled
        ? deidentifyInternalDraftText(payload.clipboardTextKo)
        : payload.clipboardTextKo;
      void publishWithClipboard(
        serialized,
        (copied) =>
          `${payload.summaryKo}${cur.privacyMaskEnabled ? " · 비식별" : ""}${copied ? " · 클립보드 복사됨" : ""}`,
      );
    },
    [latestRef, publishWithClipboard],
  );

  const handleExportPrimaryStorySeed = useCallback(() => runExportStorySeed(), [runExportStorySeed]);
  const handleExportHybridStorySeed = useCallback(
    (hybrid: FreshIdeaLensCardV2) => runExportStorySeed(hybrid),
    [runExportStorySeed],
  );

  const handleGenerateActiveStoryboard = useCallback(() => {
    const cur = latestRef.current;
    void generateStoryboardForLens(cur.pipeline.activeLens, cur.storyboardCutCount);
  }, [generateStoryboardForLens, latestRef]);

  const handleUpdateStoryboardCutDialogue = useCallback(
    (cutNumber: number, nextDialogueKo: string) => {
      const cur = latestRef.current;
      if (!cur.captureAction() || !cur.activeStoryboardPacket) return;
      const updatedPacket = applyStoryboardCutDialogueOverride(
        cur.activeStoryboardPacket,
        cutNumber,
        nextDialogueKo,
      );
      setStoryboardPacketState({ key: cur.currentPacketKey, packet: updatedPacket });
      cur.onCreateStoryboardSeedPacket?.(updatedPacket);
    },
    [latestRef, setStoryboardPacketState],
  );

  const handleReplaceStoryboardPacket = useCallback(
    (nextPacket: FreshIdeasThreeCutStoryboardPacket, noticeKo?: string) => {
      const cur = latestRef.current;
      if (!cur.captureAction()) return;
      setStoryboardPacketState({ key: cur.currentPacketKey, packet: nextPacket });
      publishStoryboardToPaceBoard(buildFreshIdeasToPaceStoryboardSync(nextPacket, cur.pipeline.activeLens));
      cur.onCreateStoryboardSeedPacket?.(nextPacket);
      if (noticeKo) emitStatus(noticeKo);
    },
    [emitStatus, latestRef, setStoryboardPacketState],
  );

  const handleCopyStoryboardScript = useCallback(
    (script: string) => {
      void publishWithClipboard(
        script,
        (copied) => `콘티 대본 복사 준비 (${script.length}자${copied ? " · 클립보드 복사됨" : ""})`,
      );
    },
    [publishWithClipboard],
  );

  const handleImportSparkHandoff = useCallback(
    (spark: SparkToFreshIdeasHandoffPacket) => {
      if (!latestRef.current.captureAction()) return;
      setInboundMotionFeedback(undefined);
      setPromotedHybridLens(null);
      setCustomDraft((prev) => ({
        ...prev,
        enabled: true,
        kind: "visual-diagram",
        titleKo: spark.sourceTitleKo,
        contentKo: spark.sourceContentKo,
        secondDocTitleKo: "",
        secondDocContentKo: "",
      }));
      setSelectedLensIndex(spark.recommendedLensIndex);
      setStoryboardCutCount(spark.recommendedCutCount);
      setActiveMode("mode-a-5-lens");
      setBridgeEnvelope(clearFreshIdeasInboundHandoff("spark"));
      emitStatus(`챌린지 3컷 스파크 연동 완료: ${spark.challengeTitle}`);
    },
    [
      emitStatus,
      latestRef,
      setActiveMode,
      setBridgeEnvelope,
      setCustomDraft,
      setInboundMotionFeedback,
      setPromotedHybridLens,
      setSelectedLensIndex,
      setStoryboardCutCount,
    ],
  );

  const handleDismissSparkHandoff = useCallback(() => {
    if (latestRef.current.captureAction()) setBridgeEnvelope(clearFreshIdeasInboundHandoff("spark"));
  }, [latestRef, setBridgeEnvelope]);

  const handleImportPaceHandoff = useCallback(
    (pace: PaceToFreshIdeasHandoffPacket) => {
      if (!latestRef.current.captureAction()) return;
      setInboundMotionFeedback(undefined);
      setPromotedHybridLens(null);
      setCustomDraft((prev) => ({
        ...prev,
        enabled: true,
        kind: "sheet-csv",
        titleKo: pace.sourceTitleKo,
        contentKo: pace.sourceContentKo,
        secondDocTitleKo: "",
        secondDocContentKo: "",
      }));
      setSelectedLensIndex(pace.recommendedLensIndex);
      setStoryboardCutCount(pace.recommendedCutCount);
      setActiveMode("mode-a-5-lens");
      setBridgeEnvelope(clearFreshIdeasInboundHandoff("pace"));
      emitStatus(`연재 마감 페이스 시드 연동 완료: ${pace.episodeLabel}`);
    },
    [
      emitStatus,
      latestRef,
      setActiveMode,
      setBridgeEnvelope,
      setCustomDraft,
      setInboundMotionFeedback,
      setPromotedHybridLens,
      setSelectedLensIndex,
      setStoryboardCutCount,
    ],
  );

  const handleDismissPaceHandoff = useCallback(() => {
    if (latestRef.current.captureAction()) setBridgeEnvelope(clearFreshIdeasInboundHandoff("pace"));
  }, [latestRef, setBridgeEnvelope]);

  const handleImportMotionHandoff = useCallback(
    (motion: MotionToFreshIdeasHandoffPacket) => {
      const cur = latestRef.current;
      if (!cur.captureAction()) return;
      setSourceBeforeBankRecall({ draft: cur.customDraft, motionFeedback: cur.inboundMotionFeedback });
      setPromotedHybridLens(null);
      setInboundMotionFeedback(motion.reviewFeedback);
      setCustomDraft((prev) => ({
        ...prev,
        enabled: true,
        kind: "youtube-transcript",
        titleKo: motion.sourceTitleKo,
        contentKo: motion.sourceContentKo,
        secondDocTitleKo: "",
        secondDocContentKo: "",
      }));
      setSelectedLensIndex(motion.recommendedLensIndex);
      setStoryboardCutCount(motion.recommendedCutCount);
      setSelectedChannelId(motion.recommendedChannelId);
      setActiveMode("mode-a-5-lens");
      setBridgeEnvelope(clearFreshIdeasInboundHandoff("motion"));
      emitStatus(`모션 웹툰 회차 리믹스·홍보 시드 연동 완료: ${motion.episodeTitleKo}`);
    },
    [
      emitStatus,
      latestRef,
      setActiveMode,
      setBridgeEnvelope,
      setCustomDraft,
      setInboundMotionFeedback,
      setPromotedHybridLens,
      setSelectedChannelId,
      setSelectedLensIndex,
      setSourceBeforeBankRecall,
      setStoryboardCutCount,
    ],
  );

  const handleDismissMotionHandoff = useCallback(() => {
    if (latestRef.current.captureAction()) setBridgeEnvelope(clearFreshIdeasInboundHandoff("motion"));
  }, [latestRef, setBridgeEnvelope]);

  const handleExportSeriesArcBibleCallback = useMemo(() => {
    if (!hasExportSeriesArcBible) return undefined;
    return (arcPack: SerializedArcBiblePack) => {
      const cur = latestRef.current;
      if (!cur.captureAction()) return;
      cur.onExportSeriesArcBible?.(arcPack);
      void publishWithClipboard(
        arcPack.arcBibleMarkdownKo,
        (copied) =>
          `${arcPack.partCount}부작 연재 아크(${arcPack.totalArcCuts}컷) 작업대 전달 준비${copied ? " · 클립보드 복사됨" : ""}`,
      );
    };
  }, [hasExportSeriesArcBible, latestRef, publishWithClipboard]);

  return {
    generateStoryboardForLens,
    handleSaveToIdeaBank,
    handleChangeBankStatus,
    handleDeleteBankRecord,
    handleRecallBankSource,
    handleUndoSourceRecall,
    handleReopenBankRecordToModeB,
    handleReopenBankRecordToStoryboard,
    handleImportLegacyBank,
    handleReopenBank,
    handleCopyDocsMarkdown,
    handleExportSheetsCsv,
    handleExportFilteredBankCsv,
    handleCopySkillHandoff,
    handleDownloadSheetsCsvFile,
    handleExportPrimaryStorySeed,
    handleExportHybridStorySeed,
    handleGenerateActiveStoryboard,
    handleUpdateStoryboardCutDialogue,
    handleReplaceStoryboardPacket,
    handleCopyStoryboardScript,
    handleImportSparkHandoff,
    handleDismissSparkHandoff,
    handleImportPaceHandoff,
    handleDismissPaceHandoff,
    handleImportMotionHandoff,
    handleDismissMotionHandoff,
    handleExportSeriesArcBibleCallback,
  };
}
