import { useEffect, useRef, useState } from "react";

import { triggerBinaryDownload } from "./cut-production-browser-io";
import { analyzeScriptToStoryboardCuts } from "./cut-script-consistency-workbench-engine";
import { loadSerialAssetDrawerEntries } from "./serial-asset-drawer-store";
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
  const formDirtyRef = useRef(false);
  const dueDateTouchedRef = useRef(false);
  const loadedEpisodeKeyRef = useRef<string | null>(null);
  const fallbackAssetCountRef = useRef<number | null>(null);
  const prevDrawerCountRef = useRef(director.drawerEntries.length);
  const [trackId, setTrackIdState] = useState<ProductionTrackId>("webtoon-serial");
  const [episodes, setEpisodes] = useState<readonly SerialProductionEpisodeRecord[]>([]);
  const [boardLoadError, setBoardLoadError] = useState<string | null>(null);
  const [episodeNumber, setEpisodeNumberState] = useState(1);
  const [episodeTitle, setEpisodeTitleState] = useState("1화 초안");
  const [dueDateIso, setDueDateIsoState] = useState("");
  const [assignedRoleKo, setAssignedRoleKoState] = useState("총괄 PD");
  const [fallbackAssetCount, setFallbackAssetCount] = useState<number | null>(null);
  const [importedWorldview, setImportedWorldview] = useState<SharedWorldviewBibleBundle | null>(null);
  const [agentState, setAgentState] = useState<{
    readonly snapshotKey: string;
    readonly result: AutonomousProductionAgentResult;
  } | null>(null);
  const [boardBusy, setBoardBusy] = useState(false);

  const markFormDirty = () => {
    formDirtyRef.current = true;
  };
  const setTrackId = (value: ProductionTrackId) => {
    if (value !== trackId) {
      loadedEpisodeKeyRef.current = null;
      if (dueDateIso === "") dueDateTouchedRef.current = false;
    }
    setTrackIdState(value);
  };
  const setEpisodeNumber = (value: number) => {
    formDirtyRef.current = true;
    if (value !== episodeNumber) {
      loadedEpisodeKeyRef.current = null;
      if (dueDateIso === "") dueDateTouchedRef.current = false;
    }
    setEpisodeNumberState(value);
  };
  const setEpisodeTitle = (value: string) => {
    formDirtyRef.current = true;
    setEpisodeTitleState(value);
  };
  const setDueDateIso = (value: string) => {
    formDirtyRef.current = true;
    dueDateTouchedRef.current = true;
    setDueDateIsoState(value);
  };
  const setAssignedRoleKo = (value: string) => {
    formDirtyRef.current = true;
    setAssignedRoleKoState(value);
  };

  useEffect(() => {
    const prev = prevDrawerCountRef.current;
    prevDrawerCountRef.current = director.drawerEntries.length;
    if (director.drawerEntries.length > 0) {
      fallbackAssetCountRef.current = director.drawerEntries.length;
    } else if (prev > 0) {
      fallbackAssetCountRef.current = null;
      setFallbackAssetCount(null);
    }
  }, [director.drawerEntries.length]);

  const effectiveAssetDrawerCount = director.drawerEntries.length > 0
    ? director.drawerEntries.length
    : (fallbackAssetCount ?? 0);

  const effectiveWorldRules = [...new Set([
    ...worldview.wikiReport.worldRules.map((rule) => rule.labelKo),
    ...(importedWorldview?.worldRules.map((rule) => rule.labelKo) ?? []),
  ])];
  const buildSnapshotKey = (assetCount: number): string => [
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
    String(assetCount),
    pipe.rightsStatus,
  ].join("\u001f");
  const snapshotKey = buildSnapshotKey(effectiveAssetDrawerCount);

  const agentResult = agentState?.result ?? null;
  const isAgentResultStale = Boolean(agentState && agentState.snapshotKey !== snapshotKey);
  const matchingEpisode = episodes.find(
    (item) => item.episodeNumber === episodeNumber && item.trackId === trackId,
  ) ?? null;
  const isDuplicateEpisode = matchingEpisode !== null;

  const loadEpisodeIntoForm = (ep: SerialProductionEpisodeRecord) => {
    formDirtyRef.current = true;
    loadedEpisodeKeyRef.current = `${ep.trackId}:${ep.episodeNumber}`;
    dueDateTouchedRef.current = false;
    setTrackIdState(ep.trackId);
    setEpisodeNumberState(ep.episodeNumber);
    setEpisodeTitleState(ep.titleKo);
    setDueDateIsoState(ep.dueDateIso);
    setAssignedRoleKoState(ep.assignedRoleKo);
    pipe.setErrorMessage(null);
    pipe.setStatusMessage(`${ep.episodeNumber}화 '${ep.titleKo}' 정보를 편집 폼에 불러왔어요.`);
  };

  useEffect(() => {
    mountedRef.current = true;
    const seq = ++boardOpSeqRef.current;
    void loadSerialProductionBoard()
      .then((rows) => {
        if (!mountedRef.current || seq !== boardOpSeqRef.current) return;
        setBoardLoadError(null);
        setEpisodes(rows);
        if (rows.length > 0 && !formDirtyRef.current) {
          const maxEp = rows.reduce((max, item) => Math.max(max, item.episodeNumber), 0);
          const nextEp = Math.min(9999, maxEp + 1);
          setEpisodeNumberState(nextEp);
          setEpisodeTitleState(`${nextEp}화 초안`);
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

  const resolveAssetDrawerCount = async (): Promise<number> => {
    if (director.drawerEntries.length > 0) {
      fallbackAssetCountRef.current = director.drawerEntries.length;
      return director.drawerEntries.length;
    }
    if (fallbackAssetCountRef.current !== null) return fallbackAssetCountRef.current;
    try {
      const entries = await loadSerialAssetDrawerEntries();
      const count = entries.length;
      fallbackAssetCountRef.current = count;
      if (mountedRef.current) setFallbackAssetCount(count);
      return count;
    } catch {
      fallbackAssetCountRef.current = 0;
      if (mountedRef.current) setFallbackAssetCount(0);
      return 0;
    }
  };

  const shouldForwardDueDate =
    dueDateIso.trim().length > 0
    || dueDateTouchedRef.current
    || loadedEpisodeKeyRef.current === `${trackId}:${episodeNumber}`;

  const buildFreshAgentResult = (assetDrawerCount: number) =>
    runAutonomousProductionAgent({
      trackId,
      episodeNumber,
      titleKo: episodeTitle.trim() || `${episodeNumber}화`,
      ...(shouldForwardDueDate ? { dueDateIso } : {}),
      assignedRoleKo,
      scriptText: studio.scriptText,
      novelText: storyFlow.novelText,
      cuts: parseCurrentCuts(),
      worldRules: effectiveWorldRules,
      hasLockedDna: Boolean(pipe.lockedDna),
      assetDrawerCount,
      rightsStatus: pipe.rightsStatus,
    });

  const runAutonomousAgent = async () => {
    const preSeq = ++boardOpSeqRef.current;
    setBoardBusy(true);
    const assetCount = await resolveAssetDrawerCount();
    if (!mountedRef.current || preSeq !== boardOpSeqRef.current) return;
    const result = buildFreshAgentResult(assetCount);
    setAgentState({ snapshotKey: buildSnapshotKey(assetCount), result });
    await applyBoardMutation(
      () => upsertSerialProductionEpisode(result.suggestedEpisode),
      result.summaryKo,
      "자율 에이전트 결과를 연재 보드에 저장하지 못했어요.",
    );
  };

  const saveCurrentEpisodeToBoard = async () => {
    const preSeq = ++boardOpSeqRef.current;
    setBoardBusy(true);
    const assetCount = await resolveAssetDrawerCount();
    if (!mountedRef.current || preSeq !== boardOpSeqRef.current) return;
    const currentSnapshotKey = buildSnapshotKey(assetCount);
    const liveCuts = parseCurrentCuts();
    const qaReport = agentState && agentState.snapshotKey === currentSnapshotKey
      ? agentState.result.qaReport
      : auditManuscriptAndProductionPack({
          scriptText: studio.scriptText,
          novelText: storyFlow.novelText,
          cuts: liveCuts,
          trackId,
          worldRules: effectiveWorldRules,
          hasLockedDna: Boolean(pipe.lockedDna),
          assetDrawerCount: assetCount,
          rightsStatus: pipe.rightsStatus,
        });
    await applyBoardMutation(
      () => upsertSerialProductionEpisode({
        episodeNumber,
        titleKo: episodeTitle.trim() || `${episodeNumber}화`,
        trackId,
        preserveExistingStage: true,
        ...(shouldForwardDueDate ? { dueDateIso } : {}),
        assignedRoleKo,
        cutCount: liveCuts.length,
        linkedAssetCount: assetCount,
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

  const resolveDeliverable = (assetCount: number) => {
    if (agentState && agentState.snapshotKey === buildSnapshotKey(assetCount)) {
      return agentState.result.deliverable;
    }
    return buildFreshAgentResult(assetCount).deliverable;
  };

  const downloadDeliverableJson = async () => {
    const assetCount = await resolveAssetDrawerCount();
    if (!mountedRef.current) return;
    const deliverable = resolveDeliverable(assetCount);
    const bytes = new TextEncoder().encode(JSON.stringify(deliverable.json, null, 2));
    triggerBinaryDownload(bytes, "application/json;charset=utf-8", `toonstudio-deliverable-${deliverable.trackId}-${nextSerialStamp()}.json`);
    pipe.setStatusMessage(`${deliverable.trackLabelKo} 납품 시트 JSON을 내려받았어요.`);
  };

  const downloadDeliverableMarkdown = async () => {
    const assetCount = await resolveAssetDrawerCount();
    if (!mountedRef.current) return;
    const deliverable = resolveDeliverable(assetCount);
    const bytes = new TextEncoder().encode(deliverable.markdown);
    triggerBinaryDownload(bytes, "text/markdown;charset=utf-8", `toonstudio-deliverable-${deliverable.trackId}-${nextSerialStamp()}.md`);
    pipe.setStatusMessage(`${deliverable.trackLabelKo} 납품 시트 마크다운을 내려받았어요.`);
  };

  const downloadSharedWorldviewJson = () => {
    const contextSource = worldview.extraScriptText.trim() || studio.scriptText;
    const isSameTitle = Boolean(
      importedWorldview && importedWorldview.titleKo.trim() === worldview.wikiReport.titleKo.trim(),
    );
    const isUnsetEra = (era: string) => {
      const trimmed = era.trim();
      return !trimmed || trimmed === "미지정" || trimmed === "현대·미정";
    };
    const reportForExport = isSameTitle && importedWorldview
      ? (() => {
          const mergedEra = !isUnsetEra(worldview.wikiReport.inferredEraKo)
            ? worldview.wikiReport.inferredEraKo
            : !isUnsetEra(importedWorldview.inferredEraKo)
              ? importedWorldview.inferredEraKo
              : worldview.wikiReport.inferredEraKo;
          const mergedSoundtrack = importedWorldview.soundtrackCueKo.trim() || worldview.wikiReport.soundtrackCueKo;
          const existingCharNames = new Set(worldview.wikiReport.characters.map((c) => c.nameKo));
          const mergedCharacters = [
            ...worldview.wikiReport.characters,
            ...importedWorldview.characters
              .filter((c) => !existingCharNames.has(c.nameKo))
              .map((c, idx) => ({
                id: `imported-char-${idx}`,
                nameKo: c.nameKo,
                appearanceCount: 0,
                speechStyleKo: c.speechStyleKo,
                dominantToneKo: c.dominantToneKo,
                traitTags: c.traitTags,
                sampleQuote: "",
              })),
          ];
          const ruleKey = (r: { category: string; labelKo: string }) => `${r.category}\u0000${r.labelKo}`;
          const existingRuleKeys = new Set(worldview.wikiReport.worldRules.map(ruleKey));
          const mergedWorldRules = [
            ...worldview.wikiReport.worldRules,
            ...importedWorldview.worldRules
              .filter((r) => !existingRuleKeys.has(ruleKey(r)))
              .map((r) => ({
                category: r.category,
                labelKo: r.labelKo,
                noteKo: r.noteKo,
                evidenceCount: 0,
              })),
          ];
          return {
            ...worldview.wikiReport,
            inferredEraKo: mergedEra,
            soundtrackCueKo: mergedSoundtrack,
            characters: mergedCharacters,
            worldRules: mergedWorldRules,
          };
        })()
      : worldview.wikiReport;
    const basePalette = (pipe.lockedDna?.paletteHexes ?? []).map((h) => h.trim().toUpperCase());
    const mergedPalette = isSameTitle && importedWorldview
      ? [...new Set([...basePalette, ...importedWorldview.stylePaletteHexes.map((h) => h.trim().toUpperCase())])]
      : basePalette;
    const bundle = exportSharedWorldviewBundle(
      reportForExport,
      mergedPalette,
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
    matchingEpisode,
    isDuplicateEpisode,
    isAgentResultStale,
    agentResult,
    boardBusy,
    markFormDirty,
    loadEpisodeIntoForm,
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
