import {
  analyzeSynopsisIntoProjectBlueprint,
  appendDirectorShotRetake,
  applyScopedSceneChatEdit,
  batchGenerateAllContiCuts,
  batchGenerateAllWriterBeats,
  computeDirectorShotYieldMetrics,
  exportComfyUiContiWorkflowJson,
  parseScenarioToNodeGraph,
  scenarioNodeGraphDocumentSchema,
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

import {
  scenarioCutInputFingerprint,
  scenarioShotInputFingerprint,
} from "./scenario-runtime-identity";
import { useScenarioProject } from "./use-scenario-project";
import {
  ScenarioRuntimeWorkbench,
  type ScenarioRenderedVideo,
} from "./ScenarioRuntimeWorkbench";

import type { MotionEpisode } from "./motion-webtoon-model";
import {
  convertScenarioGraphToMotionEpisode,
  loadSavedToneProfiles,
  saveCustomToneProfile,
} from "./scenario-node-to-motion-bridge";
import {
  ScenarioModuleTabsView,
  type ScenarioModuleTabId,
} from "./ScenarioModuleTabsView";
import {
  ScenarioNodeCanvasView,
  type LastChatMutationSummary,
} from "./ScenarioNodeCanvasView";

interface StudioScenarioNodeWorkbenchProps {
  readonly onOpenDraft: (episode: MotionEpisode) => void;
  readonly defaultExpanded?: boolean;
}

function downloadTextBlob(
  filename: string,
  content: string,
  mime = "application/json"
): void {
  const blob = new Blob([content], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function StudioScenarioNodeWorkbench(
  props: StudioScenarioNodeWorkbenchProps
): JSX.Element {
  const actorId = useAuthActorId();
  return (
    <ScenarioWorkspace key={actorId ?? "guest"} {...props} actorId={actorId} />
  );
}

function ScenarioWorkspace({
  onOpenDraft,
  defaultExpanded = true,
  actorId,
}: StudioScenarioNodeWorkbenchProps & {
  readonly actorId: string | null;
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
  const project = useScenarioProject(actorId);
  const graph = project.graph;
  const rawScenarioText = graph.sourceText;
  const [expanded, setExpanded] = useState(defaultExpanded);
  const [toneProfiles, setToneProfiles] = useState<readonly ToneStyleProfile[]>(
    () => loadSavedToneProfiles(actorId)
  );
  const [rendered, setRendered] = useState<{
    projectId: string;
    images: Readonly<
      Record<string, { dataUrl: string; sceneFingerprint: string }>
    >;
  }>({ projectId: graph.projectId, images: {} });
  const [renderedVideos, setRenderedVideos] = useState<{
    projectId: string;
    videos: Readonly<Record<string, ScenarioRenderedVideo>>;
  }>({ projectId: graph.projectId, videos: {} });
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
      const parsed = scenarioNodeGraphDocumentSchema.parse(
        JSON.parse(await file.text())
      );
      if (!alive.current || sequence !== fileSequence.current) return;
      const copy = { ...parsed, projectId: crypto.randomUUID() };
      commitGraph(copy);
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
      const extracted = await extractScenarioDocumentFromInput(file, file.name);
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
      const nextList = saveCustomToneProfile(
        customProfile,
        actorId,
        toneProfiles
      );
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
    downloadTextBlob(active.fileName, serialized);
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

  const handleExportComfyJson = (): void => {
    const json = exportComfyUiContiWorkflowJson(graph);
    downloadTextBlob(`${graph.projectId}-comfyui-conti.json`, json);
    setStatusMessage("ComfyUI 호환 콘티 워크플로 JSON 파일을 내보냈어요.");
  };

  const currentImages: Record<string, string> = {};
  const currentVideos: Record<string, string> = {};
  for (const scene of graph.scenes) {
    if (rendered.projectId === graph.projectId)
      for (const cut of scene.cuts) {
        const result = rendered.images[cut.id];
        if (
          result?.sceneFingerprint ===
          scenarioCutInputFingerprint(graph, scene, cut)
        )
          currentImages[cut.id] = result.dataUrl;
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
    const episode = convertScenarioGraphToMotionEpisode(graph, currentImages);
    onOpenDraft(episode);
    setStatusMessage(
      `"${episode.titleKo}"(${episode.cuts.length}컷)을 아래 모션 웹툰 타임라인에 바로 불러왔어요.`
    );
  };

  const yieldMetrics = computeDirectorShotYieldMetrics(graph);

  return (
    <section
      id="scenario-node-studio"
      data-testid="studio-scenario-node-workbench"
      aria-label="시나리오 노드 그래프 및 5단계 웹툰·영상 디렉터 워크벤치"
      className="mx-auto mt-3 w-full max-w-[80rem] scroll-mt-24 break-keep rounded-3xl border border-line bg-card p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <span className="mt-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-panel text-accent">
            <Network size={18} aria-hidden="true" />
          </span>
          <div>
            <p className="text-xs font-bold text-accent">
              서사 노드 파이프라인 · 프로젝트 → 라이터(.ton) → 콘티 →
              디렉터(리테이크)
            </p>
            <h2 className="text-base font-bold text-fg">
              시나리오·워드(.docx) 노드 그래프 스튜디오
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
            모션 웹툰 타임라인으로 바로 열기 (
            {graph.scenes.reduce(
              (total, scene) => total + scene.cuts.length,
              0
            )}
            컷)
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
            {expanded ? "노드 스튜디오 접기" : "노드 스튜디오 펼치기"}
          </button>
        </div>
      </div>

      <div className="mt-3 space-y-2 rounded-xl bg-panel p-3">
        <p className="text-xs text-fg-2">
          {actorId
            ? bt(
                "이 계정의 최근 작업 1개를 로컬에 복구하고, 여러 작품은 서버에 저장해요.",
                "One recent local draft and server projects are isolated to this account."
              )
            : bt(
                "로그인 없이 편집할 수 있어요. 탭을 닫기 전에 원고 JSON을 다운로드해 주세요.",
                "You can edit without signing in. Download the draft JSON before closing this tab."
              )}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={!actorId || project.busy || fileBusy}
            onClick={() => {
              void saveProject();
            }}
            className="min-h-11 rounded-xl bg-accent px-3 py-2 text-xs font-semibold text-on-accent disabled:opacity-50"
          >
            {bt("서버 저장", "Save to server")}
          </button>
          <button
            type="button"
            disabled={project.busy || fileBusy}
            onClick={() =>
              safely(() =>
                downloadTextBlob(
                  `${graph.projectId}.json`,
                  JSON.stringify(graph, null, 2)
                )
              )
            }
            className="min-h-11 rounded-xl bg-card px-3 py-2 text-xs font-semibold"
          >
            {bt("원고 JSON 다운로드", "Download draft JSON")}
          </button>
          <label className="inline-flex min-h-11 cursor-pointer items-center rounded-xl bg-card px-3 py-2 text-xs font-semibold">
            {bt("원고 JSON 복원", "Restore draft JSON")}
            <input
              type="file"
              accept=".json,application/json"
              disabled={project.busy || fileBusy}
              className="sr-only"
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                if (file) void importGraphFile(file);
              }}
            />
          </label>
          <button
            type="button"
            disabled={project.busy || fileBusy}
            onClick={() =>
              safely(() => {
                const copy = project.copy();
                setProjectTitle(copy.title);
                setGenre(copy.genre);
              })
            }
            className="min-h-11 rounded-xl bg-card px-3 py-2 text-xs font-semibold"
          >
            {bt("새 사본 만들기", "Create a copy")}
          </button>
          <span className="text-xs text-fg-2">
            {project.dirty
              ? bt("저장할 변경 있음", "Unsaved changes")
              : bt("서버 저장됨", "Saved on server")}{" "}
            · {project.revision}
          </span>
          {project.busy ? (
            <button
              type="button"
              className="min-h-11 rounded-xl bg-card px-3 text-xs"
              onClick={project.cancel}
            >
              {bt("요청 취소", "Cancel request")}
            </button>
          ) : null}
        </div>
        {actorId ? (
          <div className="flex flex-wrap items-center gap-2">
            <label className="text-xs">
              {bt("저장한 작품", "Saved projects")}
              <select
                aria-label={bt("저장한 작품 불러오기", "Load a saved project")}
                value=""
                disabled={project.busy || fileBusy}
                onChange={(event) => {
                  if (event.target.value)
                    void openSavedProject(event.target.value);
                }}
                className="ml-2 min-h-11 max-w-full rounded-xl bg-card px-3 text-xs"
              >
                <option value="">{bt("작품 선택", "Select a project")}</option>
                {project.projects.map((item) => (
                  <option key={item.projectId} value={item.projectId}>
                    {item.title} · r{item.revision}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              disabled={project.listing || project.busy}
              onClick={() => {
                void project.refresh();
              }}
              className="min-h-11 rounded-xl bg-card px-3 text-xs"
            >
              {bt("목록 새로고침", "Refresh list")}
            </button>
          </div>
        ) : null}
        {project.localWarning ? (
          <p role="alert" className="text-xs text-bad">
            {project.localWarning}
          </p>
        ) : null}
        {project.error ? (
          <p role="alert" className="text-xs text-bad">
            {project.error}
          </p>
        ) : null}
      </div>
      {errorMessage ? (
        <p
          role="alert"
          className="mt-3 rounded-xl bg-bad/15 px-3.5 py-2 text-xs font-semibold text-bad"
        >
          {errorMessage}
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
          disabled={project.busy || fileBusy}
          className="min-w-0 space-y-5"
        >
          <ScenarioNodeCanvasView
            graph={graph}
            selectedSceneNumber={selectedSceneNumber}
            onSelectScene={setSelectedSceneNumber}
            onApplyChatInstruction={(instruction) =>
              safely(() => handleApplyChatInstruction(instruction))
            }
            lastMutation={lastMutation}
          />

          <ScenarioModuleTabsView
            activeTab={activeTab}
            onChangeTab={setActiveTab}
            graph={graph}
            selectedSceneNumber={selectedSceneNumber}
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
            onExportComfyJson={() => safely(handleExportComfyJson)}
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
          />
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
