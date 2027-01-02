import { useEffect, useRef, useState } from "react";

import { triggerBinaryDownload } from "./cut-production-browser-io";
import { analyzeScriptToStoryboardCuts } from "./cut-script-consistency-workbench-engine";
import {
  advanceSerialEpisodeStage,
  auditManuscriptAndProductionPack,
  exportSharedWorldviewBundle,
  loadSerialProductionBoard,
  parseSharedWorldviewBundle,
  removeSerialProductionEpisode,
  runAutonomousProductionAgent,
  SHARED_WORLDVIEW_MAX_BYTES,
  upsertSerialProductionEpisode,
  type AutonomousProductionAgentResult,
  type ProductionTrackId,
  type SerialProductionEpisodeRecord,
  type SharedWorldviewBibleBundle,
} from "./serial-production-agent-and-qa-engine";

import type { useStudioCutAllInOneStudioActions } from "./useStudioCutAllInOneStudioActions";
import type { useStudioCutDirectorActions } from "./useStudioCutDirectorActions";
import type { useStudioCutNovelAndMotionBookActions } from "./useStudioCutNovelAndMotionBookActions";
import type { useStudioCutProductionPipeline } from "./useStudioCutProductionPipeline";
import type { useStudioCutWorldviewActions } from "./useStudioCutWorldviewActions";

let serialStampSeq = 0;
const nextSerialStamp = (): string => {
  serialStampSeq += 1;
  return `${Date.now().toString(36)}-${serialStampSeq.toString(36)}`;
};

export function useStudioCutSerialBoardAndAgentActions(
  pipe: ReturnType<typeof useStudioCutProductionPipeline>,
  studio: ReturnType<typeof useStudioCutAllInOneStudioActions>,
  worldview: ReturnType<typeof useStudioCutWorldviewActions>,
  storyFlow: ReturnType<typeof useStudioCutNovelAndMotionBookActions>,
  director: ReturnType<typeof useStudioCutDirectorActions>,
) {
  const mountedRef = useRef(true);
  const boardOpSeqRef = useRef(0);
  const importSeqRef = useRef(0);
  const [trackId, setTrackId] = useState<ProductionTrackId>("webtoon-serial");
  const [episodes, setEpisodes] = useState<readonly SerialProductionEpisodeRecord[]>([]);
  const [boardLoadError, setBoardLoadError] = useState<string | null>(null);
  const [episodeNumber, setEpisodeNumber] = useState(1);
  const [episodeTitle, setEpisodeTitle] = useState("1화 초안");
  const [dueDateIso, setDueDateIso] = useState("");
  const [assignedRoleKo, setAssignedRoleKo] = useState("총괄 PD");
  const [importedWorldview, setImportedWorldview] = useState<SharedWorldviewBibleBundle | null>(null);
  const [agentState, setAgentState] = useState<{
    readonly snapshotKey: string;
    readonly result: AutonomousProductionAgentResult;
  } | null>(null);
  const [boardBusy, setBoardBusy] = useState(false);

  const effectiveWorldRules = [...new Set([
    ...worldview.wikiReport.worldRules.map((rule) => rule.labelKo),
    ...(importedWorldview?.worldRules.map((rule) => rule.labelKo) ?? []),
  ])];
  const snapshotKey = [
    trackId,
    String(episodeNumber),
    episodeTitle.trim(),
    dueDateIso,
    assignedRoleKo.trim(),
    studio.format,
    studio.scriptText,
    storyFlow.novelText,
    effectiveWorldRules.join("|"),
    pipe.lockedDna ? "dna" : "no-dna",
    String(director.drawerEntries.length),
    pipe.rightsStatus,
  ].join("\u001f");

  const agentResult = agentState?.result ?? null;
  const isAgentResultStale = Boolean(agentState && agentState.snapshotKey !== snapshotKey);
  const isDuplicateEpisode = episodes.some((item) => item.episodeNumber === episodeNumber && item.trackId === trackId);

  useEffect(() => {
    mountedRef.current = true;
    const seq = ++boardOpSeqRef.current;
    void loadSerialProductionBoard()
      .then((rows) => {
        if (!mountedRef.current || seq !== boardOpSeqRef.current) return;
        setBoardLoadError(null);
        setEpisodes(rows);
        if (rows.length > 0) {
          const maxEp = rows.reduce((max, item) => Math.max(max, item.episodeNumber), 0);
          const nextEp = Math.min(9999, maxEp + 1);
          setEpisodeNumber(nextEp);
          setEpisodeTitle(`${nextEp}화 초안`);
        }
      })
      .catch((error: unknown) => {
        if (!mountedRef.current || seq !== boardOpSeqRef.current) return;
        setBoardLoadError(error instanceof Error ? error.message : "이 기기의 연재 회차 보드를 불러오지 못했어요.");
      });
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const parseCurrentCuts = () =>
    analyzeScriptToStoryboardCuts({ text: studio.scriptText, inputMode: "script", format: studio.format });

  const applyBoardMutation = async (
    task: () => Promise<readonly SerialProductionEpisodeRecord[]>,
    successMessage: string,
    fallbackError: string,
  ) => {
    const seq = ++boardOpSeqRef.current;
    setBoardBusy(true);
    try {
      const next = await task();
      if (!mountedRef.current || seq !== boardOpSeqRef.current) return;
      setBoardLoadError(null);
      setEpisodes(next);
      pipe.setErrorMessage(null);
      pipe.setStatusMessage(successMessage);
    } catch (error) {
      if (!mountedRef.current || seq !== boardOpSeqRef.current) return;
      pipe.setErrorMessage(error instanceof Error ? error.message : fallbackError);
    } finally {
      if (mountedRef.current && seq === boardOpSeqRef.current) setBoardBusy(false);
    }
  };

  const buildFreshAgentResult = () =>
    runAutonomousProductionAgent({
      trackId,
      episodeNumber,
      titleKo: episodeTitle.trim() || `${episodeNumber}화`,
      dueDateIso,
      assignedRoleKo,
      scriptText: studio.scriptText,
      novelText: storyFlow.novelText,
      cuts: parseCurrentCuts(),
      worldRules: effectiveWorldRules,
      hasLockedDna: Boolean(pipe.lockedDna),
      assetDrawerCount: director.drawerEntries.length,
      rightsStatus: pipe.rightsStatus,
    });

  const runAutonomousAgent = async () => {
    const result = buildFreshAgentResult();
    setAgentState({ snapshotKey, result });
    await applyBoardMutation(
      () => upsertSerialProductionEpisode(result.suggestedEpisode),
      result.summaryKo,
      "자율 에이전트 결과를 연재 보드에 저장하지 못했어요.",
    );
  };

  const saveCurrentEpisodeToBoard = async () => {
    const liveCuts = parseCurrentCuts();
    const qaReport = agentState && agentState.snapshotKey === snapshotKey
      ? agentState.result.qaReport
      : auditManuscriptAndProductionPack({
          scriptText: studio.scriptText,
          novelText: storyFlow.novelText,
          cuts: liveCuts,
          trackId,
          worldRules: effectiveWorldRules,
          hasLockedDna: Boolean(pipe.lockedDna),
          assetDrawerCount: director.drawerEntries.length,
          rightsStatus: pipe.rightsStatus,
        });
    await applyBoardMutation(
      () => upsertSerialProductionEpisode({
        episodeNumber,
        titleKo: episodeTitle.trim() || `${episodeNumber}화`,
        trackId,
        preserveExistingStage: true,
        dueDateIso,
        assignedRoleKo,
        cutCount: liveCuts.length,
        linkedAssetCount: director.drawerEntries.length,
        qaScore: qaReport.score,
        qaStatus: qaReport.readyForDelivery ? "ready" : "blocked",
        notesKo: qaReport.summaryKo,
      }),
      `'${episodeTitle.trim() || `${episodeNumber}화`}' 회차를 연재 보드에 저장했어요.`,
      "연재 회차 보드 저장 중 오류가 발생했어요.",
    );
  };

  const advanceEpisodeStage = async (id: string) => {
    await applyBoardMutation(
      () => advanceSerialEpisodeStage(id),
      "회차 제작 단계를 한 칸 앞으로 이동했어요.",
      "회차 단계를 변경하지 못했어요.",
    );
  };

  const deleteEpisode = async (id: string) => {
    await applyBoardMutation(
      () => removeSerialProductionEpisode(id),
      "연재 보드에서 회차를 삭제했어요.",
      "회차를 삭제하지 못했어요.",
    );
  };

  const ensureDeliverable = () => {
    if (agentState && agentState.snapshotKey === snapshotKey) return agentState.result.deliverable;
    const fresh = buildFreshAgentResult();
    setAgentState({ snapshotKey, result: fresh });
    return fresh.deliverable;
  };

  const downloadDeliverableJson = () => {
    const deliverable = ensureDeliverable();
    const bytes = new TextEncoder().encode(JSON.stringify(deliverable.json, null, 2));
    triggerBinaryDownload(bytes, "application/json;charset=utf-8", `toonstudio-deliverable-${deliverable.trackId}-${nextSerialStamp()}.json`);
    pipe.setStatusMessage(`${deliverable.trackLabelKo} 납품 시트 JSON을 내려받았어요.`);
  };

  const downloadDeliverableMarkdown = () => {
    const deliverable = ensureDeliverable();
    const bytes = new TextEncoder().encode(deliverable.markdown);
    triggerBinaryDownload(bytes, "text/markdown;charset=utf-8", `toonstudio-deliverable-${deliverable.trackId}-${nextSerialStamp()}.md`);
    pipe.setStatusMessage(`${deliverable.trackLabelKo} 납품 시트 마크다운을 내려받았어요.`);
  };

  const downloadSharedWorldviewJson = () => {
    const contextSource = worldview.extraScriptText.trim() || studio.scriptText;
    const bundle = exportSharedWorldviewBundle(
      worldview.wikiReport,
      pipe.lockedDna?.paletteHexes ?? importedWorldview?.stylePaletteHexes ?? [],
      contextSource,
    );
    const bytes = new TextEncoder().encode(JSON.stringify(bundle, null, 2));
    triggerBinaryDownload(bytes, "application/json;charset=utf-8", `toonstudio-worldview-bible-${nextSerialStamp()}.json`);
    pipe.setStatusMessage("팀 공유용 세계관 바이블 JSON을 내려받았어요.");
  };

  const importSharedWorldviewFile = async (file: File) => {
    if (file.size > SHARED_WORLDVIEW_MAX_BYTES) {
      pipe.setErrorMessage("세계관 공유 파일은 최대 2MB까지 가져올 수 있어요.");
      return;
    }
    const seq = ++importSeqRef.current;
    try {
      const bundle = parseSharedWorldviewBundle(await file.text());
      if (!mountedRef.current || seq !== importSeqRef.current) return;
      setImportedWorldview(bundle);
      worldview.setWikiTitle(bundle.titleKo);
      worldview.setExtraScriptText(bundle.worldContextText);
      pipe.setErrorMessage(null);
      pipe.setStatusMessage(`'${bundle.titleKo}' 세계관 바이블(인물 ${bundle.characters.length}명 · 규칙 ${bundle.worldRules.length}건 · 팔레트 ${bundle.stylePaletteHexes.length}색)을 불러왔어요.`);
    } catch (error) {
      if (!mountedRef.current || seq !== importSeqRef.current) return;
      pipe.setErrorMessage(error instanceof Error ? error.message : "세계관 바이블 파일을 읽지 못했어요.");
    }
  };

  return {
    trackId, setTrackId,
    episodes,
    boardLoadError,
    episodeNumber, setEpisodeNumber,
    episodeTitle, setEpisodeTitle,
    dueDateIso, setDueDateIso,
    assignedRoleKo, setAssignedRoleKo,
    importedWorldview,
    isDuplicateEpisode,
    isAgentResultStale,
    agentResult,
    boardBusy,
    runAutonomousAgent,
    saveCurrentEpisodeToBoard,
    advanceEpisodeStage,
    deleteEpisode,
    downloadDeliverableJson,
    downloadDeliverableMarkdown,
    downloadSharedWorldviewJson,
    importSharedWorldviewFile,
  };
}
