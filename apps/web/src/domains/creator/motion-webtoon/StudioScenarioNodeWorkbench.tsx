import {
  analyzeSynopsisIntoProjectBlueprint,
  appendDirectorShotRetake,
  applyScopedSceneChatEdit,
  batchGenerateAllContiCuts,
  batchGenerateAllWriterBeats,
  computeDirectorShotYieldMetrics,
  parseScenarioToNodeGraph,
  selectDirectorShotRetakeIndex,
  type CameraFramingRule,
  type ScenarioGenrePreset,
  type ScenarioNodeGraphDocument,
  type ToneStyleProfile,
} from "@toonstudio/contracts/scenario-node-pipeline";
import {
  extractScenarioDocumentFromInput,
  MAX_TONE_FILE_BYTES,
  parseToneStyleFileContent,
  serializeToneStyleFileContent,
} from "@toonstudio/studio-format-gateway/docx-scenario-extractor";
import { ChevronDown, ChevronUp, Network, Play } from "lucide-react";
import type { JSX } from "react";
import { useLayoutEffect, useRef, useState } from "react";

import { useAuthActorId } from "@/domains/auth/public/session/use-auth-actor-id";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { resolveJosa } from "@/shared/lib/resolve-josa";

import { StudioDetailSection } from "../components/StudioDetailSection";

import {
  ScenarioProjectActions,
  type AppliedSeasonScenarioEpisodePayload,
} from "./ScenarioProjectActions";

import {
  extractSeedFromComfyWorkflowJson,
  roundtripStageLabelKo,
} from "../ai/studio-conti-layered-roundtrip-bridge";
import {
  stageScenarioGraphToFreshIdeas,
  type PendingScenarioGraphSeedPayload,
} from "../editorial-remix/storyboard/scenario-node-bridge";
import { prepareScenarioComfyExport, stageScenarioContiWithSavedRecipe, useScenarioWorkbenchDevice } from "./use-scenario-workbench-device";
import {
  scenarioCutInputFingerprint,
  scenarioShotInputFingerprint,
} from "./scenario-runtime-identity";
import { useScenarioProject } from "./use-scenario-project";
import {
  ScenarioRuntimeWorkbench,
  type ScenarioRenderedImage,
  type ScenarioRenderedVideo,
} from "./ScenarioRuntimeWorkbench";

import type { CutProvenanceSummary, MotionEpisode } from "./motion-webtoon-model";
import {
  convertScenarioGraphToMotionEpisode,
  parseScenarioGraphOrProvenanceBundle,
  saveCustomToneProfile,
  serializeScenarioGraphWithProvenanceBundle,
} from "./scenario-node-to-motion-bridge";
import {
  downloadScenarioMotionDubbingSrt,
  downloadScenarioTextBlob,
} from "./scenario-motion-srt-cuesheet-sync";
import {
  ScenarioModuleTabsView,
  type ScenarioModuleTabId,
} from "./ScenarioModuleTabsView";
import {
  ScenarioNodeCanvasView,
  type LastChatMutationSummary,
} from "./ScenarioNodeCanvasView";
import { isWordDocument, readWrittenText } from "../text-import/read-written-text";

interface StudioScenarioNodeWorkbenchProps {
  readonly onOpenDraft: (episode: MotionEpisode) => void;
  readonly defaultExpanded?: boolean;
}

export function StudioScenarioNodeWorkbench(
  props: StudioScenarioNodeWorkbenchProps
): JSX.Element {
  const actorId = useAuthActorId();
  const project = useScenarioProject(actorId);
  const bt = useBilingual("StudioScenarioNodeWorkbench");
  if (!project.scopeCurrent) return <section role="status" className="rounded-2xl border border-line bg-card p-4 text-fg">{bt("현재 계정의 원고를 확인하고 있어요.", "Checking the current account's manuscript.")}</section>;
  return (
    <ScenarioWorkspace key={actorId ?? "guest"} {...props} actorId={actorId} project={project} />
  );
}

function ScenarioWorkspace({
  onOpenDraft,
  defaultExpanded = true,
  actorId,
  project,
}: StudioScenarioNodeWorkbenchProps & {
  readonly actorId: string | null;
  readonly project: ReturnType<typeof useScenarioProject>;
}): JSX.Element {
  const bt = useBilingual("StudioScenarioNodeWorkbench");
  useLayoutEffect(() => {
    if (window.location.hash !== "#scenario-node-studio") return;
    const frame = requestAnimationFrame(() =>
      document
        .getElementById("scenario-node-studio")
        ?.scrollIntoView({ block: "start" })
    );
    return () => cancelAnimationFrame(frame);
  }, []);
  const graph = project.graph;
  const rawScenarioText = graph.sourceText;
  const [expanded, setExpanded] = useState(defaultExpanded);
  const device = useScenarioWorkbenchDevice(actorId, graph);
  const { toneProfiles, setToneProfiles } = device;
  const [rendered, setRendered] = useState<{
    projectId: string;
    images: Readonly<Record<string, ScenarioRenderedImage>>;
  }>({ projectId: graph.projectId, images: {} });
  const [renderedVideos, setRenderedVideos] = useState<{
    projectId: string;
    videos: Readonly<Record<string, ScenarioRenderedVideo>>;
  }>({ projectId: graph.projectId, videos: {} });
  const [restoredProvenance, setRestoredProvenance] = useState<{
    projectId: string;
    map: Readonly<Record<string, CutProvenanceSummary>>;
  }>({ projectId: graph.projectId, map: {} });
  const [fileBusy, setFileBusy] = useState(false);
  const fileSequence = useRef(0);
  const alive = useRef(true);
  useLayoutEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      fileSequence.current += 1;
    };
  }, []);
  const [selectedToneId, setSelectedToneId] = useState<string>(
    () => toneProfiles[0]?.id ?? "ton-webnovel-fast"
  );
  const [activeTab, setActiveTab] = useState<ScenarioModuleTabId>("project");
  const [selectedSceneNumber, setSelectedSceneNumber] = useState<number>(1);
  const [projectTitle, setProjectTitle] = useState<string>(graph.title);
  const [genre, setGenre] = useState<ScenarioGenrePreset>(graph.genre);
  const wasHydrating = useRef(project.hydrating);
  useLayoutEffect(() => {
    if (wasHydrating.current && !project.hydrating) { setProjectTitle(graph.title); setGenre(graph.genre); }
    wasHydrating.current = project.hydrating;
  }, [project.hydrating, graph.title, graph.genre]);
  const [synopsisInput, setSynopsisInput] = useState<string>(
    "주은은 중앙역 승강장과 기록보관실을 오가며 도윤과 함께 마지막 회차의 콘티와 디렉터 샷을 완성한다."
  );
  const [treatmentNote, setTreatmentNote] = useState<string>("");
  const [cameraRule, setCameraRule] = useState<CameraFramingRule>(
    "character-and-bg-balanced"
  );
  const [directingRuleKo, setDirectingRuleKo] = useState<string>(
    "인물 시선과 공간 깊이감을 유지하는 연속성 연출"
  );
  const [comfyTarget, setComfyTarget] = useState<
    "comfyui-sdxl-controlnet" | "managed-t2i-backbone"
  >("comfyui-sdxl-controlnet");
  const [lastMutation, setLastMutation] =
    useState<LastChatMutationSummary | null>(null);
  const [statusMessage, setStatusMessage] = useState<string>("");
  const [errorMessage, setErrorMessage] = useState<string>("");

  const commitGraph = (next: ScenarioNodeGraphDocument): void => {
    if (!project.edit(next))
      throw new Error("원고 입력 범위와 노드 연결을 확인해 주세요.");
  };
  const safely = (action: () => void): void => {
    setErrorMessage("");
    try {
      action();
    } catch (cause) {
      setErrorMessage(
        cause instanceof Error
          ? cause.message
          : "원고 편집을 적용하지 못했어요."
      );
    }
  };
  const safelyAsync = async (action: (current: () => boolean) => Promise<void>): Promise<void> => {
    const current = device.capture();
    if (!current()) return;
    setErrorMessage("");
    try { await action(current); }
    catch (cause) { if (current()) setErrorMessage(cause instanceof Error ? cause.message : "기기 저장을 완료하지 못했어요. 현재 내용은 보존했어요."); }
  };
  const openSavedProject = async (projectId: string): Promise<void> => {
    const loaded = await project.load(projectId);
    if (!loaded || !alive.current) return;
    setProjectTitle(loaded.title);
    setGenre(loaded.genre);
    setSelectedSceneNumber(loaded.scenes[0]?.sceneNumber ?? 1);
    setLastMutation(null);
    setStatusMessage("서버에 저장한 작품을 불러왔어요.");
  };
  const saveProject = async (): Promise<void> => {
    try {
      commitGraph({ ...graph, title: projectTitle, genre });
    } catch (cause) {
      setErrorMessage(
        cause instanceof Error ? cause.message : "작품 정보를 확인해 주세요."
      );
      return;
    }
    if (await project.save())
      setStatusMessage("현재 원고를 서버에 저장했어요.");
  };
  const importGraphFile = async (file: File): Promise<void> => {
    const sequence = ++fileSequence.current;
    setFileBusy(true);
    setErrorMessage("");
    try {
      if (file.size > 2_200_000)
        throw new Error("원고 JSON은 2MiB 이하여야 해요.");
      const bundle = parseScenarioGraphOrProvenanceBundle(await file.text());
      if (!alive.current || sequence !== fileSequence.current) return;
      const nextProjectId = crypto.randomUUID();
      const copy = { ...bundle.graph, projectId: nextProjectId };
      commitGraph(copy);
      setRestoredProvenance({ projectId: nextProjectId, map: bundle.cutProvenance });
      setProjectTitle(copy.title);
      setGenre(copy.genre);
      setSelectedSceneNumber(copy.scenes[0]?.sceneNumber ?? 1);
      setLastMutation(null);
      setStatusMessage("원고 JSON을 새 사본으로 복원했어요.");
    } catch (cause) {
      if (alive.current && sequence === fileSequence.current)
        setErrorMessage(
          cause instanceof Error ? cause.message : "원고 JSON을 읽지 못했어요."
        );
    } finally {
      if (alive.current && sequence === fileSequence.current)
        setFileBusy(false);
    }
  };

  const handleApplyChatInstruction = (instruction: string): void => {
    setErrorMessage("");
    const result = applyScopedSceneChatEdit({
      graph,
      chatInstruction: instruction,
      explicitSceneNumber: /(\d+)\s*(?:번\s*)?씬|scene\s*(\d+)/iu.test(
        instruction
      )
        ? undefined
        : selectedSceneNumber,
      toneProfileId: selectedToneId,
      customToneProfile: toneProfiles.find(
        (tone) => tone.id === selectedToneId
      ),
    });
    commitGraph(result.graph);
    setSelectedSceneNumber(result.mutatedSceneNumber);
    setLastMutation({
      mutatedSceneNumber: result.mutatedSceneNumber,
      untouchedSceneNumbers: result.untouchedSceneNumbers,
      instruction,
    });
    setStatusMessage(
      `씬 #${result.mutatedSceneNumber} 단독 수정이 그래프와 콘티·샷 계획에 반영됐어요.`
    );
  };

  const handleAnalyzeSynopsis = (): void => {
    setErrorMessage("");
    const blueprint = analyzeSynopsisIntoProjectBlueprint({
      synopsisText: synopsisInput,
      genre,
    });
    setTreatmentNote(blueprint.treatmentKo);
    commitGraph({
      ...graph,
      genre,
      worldSetting: blueprint.worldSettingKo,
    });
    setStatusMessage(
      "시놉시스로 규칙 기반 트리트먼트·세계관 초안을 만들었어요."
    );
  };

  const handleRebuildGraphFromText = (
    textOverride?: string,
    titleOverride?: string
  ): void => {
    const body = (textOverride ?? rawScenarioText).trim();
    if (!body) return;
    setErrorMessage("");
    const rebuilt = parseScenarioToNodeGraph({
      title: titleOverride ?? projectTitle,
      rawScenarioText: body,
      genre,
      toneProfileId: selectedToneId,
      customToneProfile: toneProfiles.find(
        (tone) => tone.id === selectedToneId
      ),
      defaultCameraRule: cameraRule,
      directingRuleKo,
    });
    commitGraph(rebuilt);
    setSelectedSceneNumber(1);
    setLastMutation(null);
    setStatusMessage(
      `총 ${rebuilt.scenes.length}개 씬, 인물 ${rebuilt.characters.length}명, 장소 ${rebuilt.locations.length}곳을 노드 그래프로 구성했어요.`
    );
  };

  const handleUploadScenarioFile = async (file: File): Promise<void> => {
    const sequence = ++fileSequence.current;
    setFileBusy(true);
    setErrorMessage("");
    try {
      const extracted = await extractScenarioDocumentFromInput(isWordDocument(file.name) ? file : await readWrittenText(file), file.name);
      if (!alive.current || sequence !== fileSequence.current) return;
      if (!extracted.normalizedText) {
        setErrorMessage("업로드한 파일에서 시나리오 문단을 찾지 못했어요.");
        return;
      }
      const baseTitle =
        file.name.replace(/\.(docx|txt|md)$/iu, "").trim() || projectTitle;
      setProjectTitle(baseTitle);
      handleRebuildGraphFromText(extracted.normalizedText, baseTitle);
    } catch (cause) {
      if (alive.current && sequence === fileSequence.current)
        setErrorMessage(
          cause instanceof Error
            ? cause.message
            : "시나리오 파일을 읽는 중 문제가 발생했어요."
        );
    } finally {
      if (alive.current && sequence === fileSequence.current)
        setFileBusy(false);
    }
  };

  const handleUploadToneFile = async (file: File): Promise<void> => {
    const sequence = ++fileSequence.current;
    const current = device.capture();
    setFileBusy(true);
    setErrorMessage("");
    try {
      if (file.size > MAX_TONE_FILE_BYTES)
        throw new Error(".ton 문체 파일은 64KiB 이하여야 해요.");
      const raw = await file.text();
      if (!alive.current || sequence !== fileSequence.current) return;
      const parsed = parseToneStyleFileContent(raw, file.name);
      const customProfile: ToneStyleProfile = {
        id: `custom-ton-${crypto.randomUUID()}`,
        fileName: parsed.fileName,
        labelKo: parsed.labelKo,
        sentenceCadence: parsed.sentenceCadence,
        endingRegister: parsed.endingRegister,
        sensoryDensity: parsed.sensoryDensity,
        signatureDirectivesKo: parsed.signatureDirectivesKo,
      };
      const nextList = await saveCustomToneProfile(
        customProfile,
        actorId,
        toneProfiles,
        current,
      );
      if (!current() || sequence !== fileSequence.current) return;
      setToneProfiles(nextList);
      setSelectedToneId(customProfile.id);
      commitGraph(batchGenerateAllWriterBeats(graph, customProfile));
      setStatusMessage(
        `${customProfile.fileName} 문체 프로필을 적용해 전체 비트를 갱신했어요.`
      );
    } catch (cause) {
      if (alive.current && sequence === fileSequence.current)
        setErrorMessage(
          cause instanceof Error
            ? cause.message
            : ".ton 문체 파일을 해석하지 못했어요."
        );
    } finally {
      if (alive.current && sequence === fileSequence.current)
        setFileBusy(false);
    }
  };

  const handleDownloadActiveTone = (): void => {
    const active =
      toneProfiles.find((p) => p.id === selectedToneId) ?? toneProfiles[0];
    if (!active) return;
    const serialized = serializeToneStyleFileContent({
      fileName: active.fileName,
      labelKo: active.labelKo,
      sentenceCadence: active.sentenceCadence,
      endingRegister: active.endingRegister,
      sensoryDensity: active.sensoryDensity,
      signatureDirectivesKo: active.signatureDirectivesKo,
    });
    downloadScenarioTextBlob(active.fileName, serialized);
  };

  const handleBatchGenerateBeats = (): void => {
    const active =
      toneProfiles.find((p) => p.id === selectedToneId) ?? toneProfiles[0];
    if (!active) return;
    commitGraph(batchGenerateAllWriterBeats(graph, active));
    setStatusMessage(
      `${active.labelKo} 문체로 ${graph.scenes.length}개 씬의 규칙 기반 비트 초안을 만들었어요.`
    );
  };

  const handleEditBeatProse = (
    sceneNumber: number,
    nextProse: string
  ): void => {
    commitGraph({
      ...graph,
      scenes: graph.scenes.map((sc) =>
        sc.sceneNumber !== sceneNumber
          ? sc
          : {
              ...sc,
              beats: sc.beats.map((bt, idx) =>
                idx === 0 ? { ...bt, generatedProse: nextProse } : bt
              ),
            }
      ),
    });
  };

  const handleBatchGenerateConti = (): void => {
    commitGraph(
      batchGenerateAllContiCuts(graph, {
        cameraRule,
        directingRuleKo,
        comfyWorkflowTarget: comfyTarget,
      })
    );
    setStatusMessage(
      `전체 ${graph.scenes.length}개 콘티 컷의 프롬프트·구도 계획을 갱신했어요.`
    );
  };

  const handleExportComfyJson = async (current: () => boolean): Promise<void> => {
    const { json, templateId } = await prepareScenarioComfyExport(actorId, graph, current);
    if (!current()) return;
    downloadScenarioTextBlob(`${graph.projectId}-${templateId}.json`, json);
    setStatusMessage(
      `${templateId} 템플릿 ComfyUI 호환 워크플로 JSON 파일을 내보냈어요.`
    );
  };

  const currentImages: Record<string, string> = {};
  const currentVideos: Record<string, string> = {};
  const currentProvenance: Record<string, CutProvenanceSummary> =
    restoredProvenance.projectId === graph.projectId
      ? { ...restoredProvenance.map }
      : {};
  for (const scene of graph.scenes) {
    if (rendered.projectId === graph.projectId)
      for (const cut of scene.cuts) {
        const result = rendered.images[cut.id];
        if (
          result?.sceneFingerprint ===
          scenarioCutInputFingerprint(graph, scene, cut)
        ) {
          currentImages[cut.id] = result.dataUrl;
          if (result.recipe) {
            currentProvenance[cut.id] = {
              templateId: result.recipe.templateId,
              seed: extractSeedFromComfyWorkflowJson(result.recipe.workflowJson) ?? 0,
              checkpointName: result.recipe.checkpointName ?? "",
              ...(result.recipe.controlNetName ? { controlNetName: result.recipe.controlNetName } : {}),
              commercialRightsVerified: true,
            };
          }
        }
      }
    if (renderedVideos.projectId === graph.projectId)
      for (const shot of scene.shots)
        for (const take of shot.retakes) {
          const key = `${shot.id}:r${take.versionIndex}`;
          const result = renderedVideos.videos[key];
          if (
            result?.sceneFingerprint ===
            scenarioShotInputFingerprint(graph, scene, shot, take)
          )
            currentVideos[key] = result.url;
        }
  }
  const handleOpenInMotionTimeline = (): void => {
    const episode = convertScenarioGraphToMotionEpisode(graph, currentImages, {
      cutProvenance: currentProvenance,
    });
    onOpenDraft(episode);
    setStatusMessage(
      bt(resolveJosa(`"${episode.titleKo}"(${episode.cuts.length}컷)을(를) 모션 웹툰 타임라인으로 보냈어요.`), `Sent "${episode.titleKo}" (${episode.cuts.length} cuts) to the motion comic timeline.`)
    );
  };

  const handleImportFreshIdeasSeed = (
    seed: PendingScenarioGraphSeedPayload
  ): void => {
    const importedGraph: ScenarioNodeGraphDocument = {
      ...seed.graph,
      projectId: `proj-fi-${crypto.randomUUID().slice(0, 12)}`,
    };
    commitGraph(importedGraph);
    setProjectTitle(importedGraph.title);
    setGenre(importedGraph.genre);
    setSynopsisInput(importedGraph.synopsis);
    if (toneProfiles.some((tone) => tone.id === seed.recommendedToneId)) {
      setSelectedToneId(seed.recommendedToneId);
    }
    setSelectedSceneNumber(importedGraph.scenes[0]?.sceneNumber ?? 1);
    setActiveTab("conti");
    setExpanded(true);
    setLastMutation(null);
    setStatusMessage(
      `Fresh Ideas 시드("${seed.sourceTitleKo}" · ${seed.sceneCount}개 씬 · ${seed.totalCutCount}컷)를 5단계 시나리오 노드 그래프로 불러왔어요.`
    );
  };

  const handleApplySeasonBundleEpisode = async (
    payload: AppliedSeasonScenarioEpisodePayload,
  ): Promise<boolean> => {
    setErrorMessage("");
    if (!await project.applySeasonEpisode(payload.graph, payload.restore) || !alive.current) return false;
    setRestoredProvenance({
      projectId: payload.graph.projectId,
      map: payload.cutProvenance,
    });
    setProjectTitle(payload.graph.title);
    setGenre(payload.graph.genre);
    setSynopsisInput(payload.graph.synopsis);
    if (
      payload.recommendedToneId &&
      toneProfiles.some((tone) => tone.id === payload.recommendedToneId)
    ) {
      setSelectedToneId(payload.recommendedToneId);
    }
    setSelectedSceneNumber(payload.graph.scenes[0]?.sceneNumber ?? 1);
    setActiveTab("conti");
    setExpanded(true);
    setLastMutation(null);
    setStatusMessage(payload.statusKo);
    return true;
  };

  const handleSendToFreshIdeas = (): void => {
    const handoff = stageScenarioGraphToFreshIdeas(graph, currentImages);
    setStatusMessage(
      `현재 시나리오 그래프(${graph.scenes.length}개 씬 · ${handoff.cutCount}컷)를 Fresh Ideas 5-Lens 리믹스 작업대로 전송했어요.`
    );
  };

  const handleExportMotionDubbingSrt = (): void =>
    setStatusMessage(downloadScenarioMotionDubbingSrt({ graph, renderedImages: currentImages }));

  const yieldMetrics = computeDirectorShotYieldMetrics(graph);

  return (
    <section
      id="scenario-node-studio"
      data-testid="studio-scenario-node-workbench"
      aria-label={bt("시나리오 작업대", "Scenario workbench")}
      className="mx-auto mt-3 w-full max-w-[80rem] scroll-mt-24 break-keep rounded-3xl border border-line bg-card p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <span className="mt-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-panel text-accent">
            <Network size={18} aria-hidden="true" />
          </span>
          <div>
            <h2 className="text-base font-bold text-fg">
              {bt("이야기에서 영상까지", "From story to motion")}
            </h2>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="scenario-quick-open-timeline-btn"
            onClick={() => safely(handleOpenInMotionTimeline)}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-accent px-3.5 py-2 text-xs font-bold text-on-accent hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            <Play size={14} aria-hidden="true" />
            {bt("타임라인 열기", "Open timeline")} ·{" "}
            {graph.scenes.reduce(
              (total, scene) => total + scene.cuts.length,
              0
            )}
            {bt("컷", " cuts")}
          </button>
          <button
            type="button"
            aria-expanded={expanded}
            data-testid="scenario-workbench-toggle"
            onClick={() => setExpanded((prev) => !prev)}
            className="inline-flex min-h-11 items-center gap-1 rounded-xl bg-panel px-3 py-2 text-xs font-bold text-fg-2 hover:text-fg focus-visible:outline-2 focus-visible:outline-accent"
          >
            {expanded ? (
              <ChevronUp size={15} aria-hidden="true" />
            ) : (
              <ChevronDown size={15} aria-hidden="true" />
            )}
            {expanded ? bt("접기", "Collapse") : bt("펼치기", "Expand")}
          </button>
        </div>
      </div>

      <ScenarioProjectActions
        actorId={actorId} project={project}
        fileBusy={fileBusy}
        onSave={() => { void saveProject(); }}
        onDownload={() => safely(() => downloadScenarioTextBlob(`${graph.projectId}.json`, serializeScenarioGraphWithProvenanceBundle({ graph, cutProvenance: currentProvenance })))}
        onImport={(file) => { void importGraphFile(file); }}
        onCopy={() => safely(() => { const copy = project.copy(); setProjectTitle(copy.title); setGenre(copy.genre); })}
        onOpenProject={(id) => { void openSavedProject(id); }} onRestoreDevice={project.restoreDevice}
        onDeviceRestored={(loaded) => { setProjectTitle(loaded.title); setGenre(loaded.genre); setSelectedSceneNumber(loaded.scenes[0]?.sceneNumber ?? 1); setLastMutation(null); }}
        onImportFreshIdeasSeed={(seed) => safely(() => handleImportFreshIdeasSeed(seed))}
        onSendToFreshIdeas={() => safely(handleSendToFreshIdeas)}
        currentSnapshot={{ graph, cutProvenance: currentProvenance, recommendedToneId: selectedToneId }}
        onApplySeasonBundleEpisode={handleApplySeasonBundleEpisode}
        onExportMotionDubbingSrt={() => safely(handleExportMotionDubbingSrt)}
      />
      <div className="flex flex-wrap gap-2">
        {project.localWarning && <button type="button" className="min-h-11 rounded-lg border border-line px-3" disabled={project.busy} onClick={project.retryLocal}>{bt("기기 저장 다시 확인", "Recheck device storage")}</button>}
        <button type="button" className="min-h-11 rounded-lg border border-line px-3" disabled={!actorId || project.busy || !project.ready || fileBusy} onClick={() => { void project.importLegacy(); }}>{bt("이전 기기 원고 가져오기", "Import an earlier device manuscript")}</button>
        <button type="button" className="min-h-11 rounded-lg border border-line px-3" disabled={!actorId || !device.ready || fileBusy} onClick={() => { void safelyAsync(device.importLegacyProfiles); }}>{bt("이전 기기 문체 가져오기", "Import earlier device writing styles")}</button>
      </div>
      {errorMessage || device.error ? (
        <p
          role="alert"
          className="mt-3 rounded-xl bg-bad/15 px-3.5 py-2 text-xs font-semibold text-bad"
        >
          {errorMessage || device.error}
        </p>
      ) : null}
      {statusMessage ? (
        <p
          role="status"
          data-testid="scenario-workbench-status"
          className="mt-3 rounded-xl bg-panel px-3.5 py-2 text-xs font-semibold text-fg-2"
        >
          {statusMessage}
        </p>
      ) : null}

      <div hidden={!expanded} className="mt-4 space-y-5">
        <fieldset
          disabled={project.busy || !project.ready || fileBusy || !device.ready}
          className="min-w-0 space-y-5"
        >
          <ScenarioModuleTabsView
            activeTab={activeTab}
            onChangeTab={setActiveTab}
            graph={graph}
            selectedSceneNumber={selectedSceneNumber}
            onSelectScene={setSelectedSceneNumber}
            contiImageOverrides={currentImages}
            shotVideoOverrides={currentVideos}
            rawScenarioText={rawScenarioText}
            onChangeRawScenarioText={(sourceText) =>
              safely(() => commitGraph({ ...graph, sourceText }))
            }
            projectTitle={projectTitle}
            onChangeProjectTitle={(title) => {
              setProjectTitle(title);
              if (title.trim()) project.edit({ ...graph, title });
            }}
            genre={genre}
            onChangeGenre={(nextGenre) => {
              setGenre(nextGenre);
              safely(() => commitGraph({ ...graph, genre: nextGenre }));
            }}
            synopsisInput={synopsisInput}
            onChangeSynopsisInput={setSynopsisInput}
            treatmentNote={treatmentNote}
            onAnalyzeSynopsis={() => safely(handleAnalyzeSynopsis)}
            onRebuildGraphFromText={() =>
              safely(() => handleRebuildGraphFromText())
            }
            onUploadScenarioFile={(f) => {
              void handleUploadScenarioFile(f);
            }}
            toneProfiles={toneProfiles}
            selectedToneId={selectedToneId}
            onSelectToneId={setSelectedToneId}
            onUploadToneFile={(f) => {
              void handleUploadToneFile(f);
            }}
            onDownloadActiveTone={() => safely(handleDownloadActiveTone)}
            onBatchGenerateBeats={() => safely(handleBatchGenerateBeats)}
            onEditBeatProse={(sceneNumber, prose) =>
              safely(() => handleEditBeatProse(sceneNumber, prose))
            }
            cameraRule={cameraRule}
            onChangeCameraRule={setCameraRule}
            directingRuleKo={directingRuleKo}
            onChangeDirectingRuleKo={setDirectingRuleKo}
            comfyTarget={comfyTarget}
            onChangeComfyTarget={setComfyTarget}
            onBatchGenerateConti={() => safely(handleBatchGenerateConti)}
            onExportComfyJson={() => { void safelyAsync(handleExportComfyJson); }}
            onAddShotRetake={(shotId) =>
              safely(() => commitGraph(appendDirectorShotRetake(graph, shotId)))
            }
            onSelectShotRetake={(shotId, idx) =>
              safely(() =>
                commitGraph(selectDirectorShotRetakeIndex(graph, shotId, idx))
              )
            }
            yieldMetrics={yieldMetrics}
            onOpenInMotionTimeline={() => safely(handleOpenInMotionTimeline)}
            onSendContiCutToLayeredStage={(sceneNo, cutId, dataUrl, stage) => {
              void safelyAsync(async (current) => {
                const { staged, recorded } = await stageScenarioContiWithSavedRecipe({
                  actorId, graph, sceneNumber: sceneNo, cutId, dataUrl, stage,
                  recipe: rendered.images[cutId]?.recipe, current,
                });
                if (!current()) return;
                setStatusMessage(`"${staged.labelKo}" 콘티와 ComfyUI 레시피(시드 #${staged.recipeSnapshot?.seed ?? 0})를 2D 레이어 작화대 ${roundtripStageLabelKo(stage)} 레이어로 역전송했어요.`);
                if (!recorded) setErrorMessage("2D 작화대에는 전달했지만 제작 기록을 기기에 저장하지 못했어요.");
              });
            }}
          />
          <StudioDetailSection title={bt("장면 한눈에", "Scene overview")} summary={graph.scenes.length} icon={<Network size={16} />}>
          <ScenarioNodeCanvasView
            graph={graph}
            contiImageOverrides={currentImages}
            selectedSceneNumber={selectedSceneNumber}
            onSelectScene={setSelectedSceneNumber}
            onApplyChatInstruction={(instruction) =>
              safely(() => handleApplyChatInstruction(instruction))
            }
            lastMutation={lastMutation}
          />

          </StudioDetailSection>
        </fieldset>
        {toneProfiles[0] ? (
          <ScenarioRuntimeWorkbench
            key={graph.projectId}
            actorId={actorId}
            graph={graph}
            selectedSceneNumber={selectedSceneNumber}
            tone={
              toneProfiles.find((item) => item.id === selectedToneId) ??
              toneProfiles[0]
            }
            onEdit={project.edit}
            onImages={(projectId, images) => setRendered({ projectId, images })}
            onVideos={(projectId, videos) =>
              setRenderedVideos({ projectId, videos })
            }
            onApplied={setActiveTab}
          />
        ) : null}
      </div>
    </section>
  );
}
