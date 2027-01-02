/**
 * 통합 스토리 아틀리에 워크벤치 (React.lazy 전용).
 *
 * - 기본값은 '간편 모드'로 모바일(<768px)에서도 핵심 행동만 선명하게 노출한다.
 * - 마인드맵(가지 확장·시각 노드·양방향 동기화), 대본 2단계(간결·정밀 글콘티) 및 다중 손그림 콘티 통합 분석,
 *   장면별 구체 시각 프롬프트 생성, 장면별 AI·온디바이스 이미지 생성과 2D/3D 원고 인계를 한 자리에서 다룬다.
 */
import {
  Compass,
  FileText,
  GitMerge,
  LayoutGrid,
  Map,
  SlidersHorizontal,
} from "lucide-react";
import { Suspense, lazy, useCallback, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useAuthActorId } from "@/domains/auth/public/session/use-auth-actor-id";
import { getAuthUserId } from "@/domains/auth/public/session/auth-session-state";
import { resolveJosa } from "@/shared/lib/resolve-josa";
import type { EpisodePlanWithSynopsis } from "../studio-episode-synopsis";
import {
  buildEpisodePlanPatchFromPlotr,
  createConsistencyAsset,
  exportPlotrTextConti,
} from "./story-beat-consistency-and-batch";
import {
  createPlotrDocumentFromTemplate,
} from "./story-beat-device-store";
import {
  extractConsistencyAssetsFromScript,
} from "./story-beat-genre-templates";
import type {
  PlotrDocumentState,
  PlotrGenreTemplateId,
  PlotrInputMode,
  StoryScriptAnalysisDepth,
  StoryWorkflowStageFilter,
} from "./story-beat-types";
import { StoryCutCountEditor } from "./StoryCutCountEditor";
import { PlotrCutStripAndAssetsPane } from "./StoryBeatCutStripAndAssetsPane";
import { PlotrIdeaToWebtoonBar } from "./StoryPremiseToWebtoonBar";
import type { AttachedReferenceImagePayload } from "./StoryMultimodalComposerBar";
import {
  buildSpeechPreviewText,
  serializeSeparatedLayerCutBundle,
  triggerStoryTextDownload,
} from "./story-motion-and-layered-export";
import {
  applyAudiencePresetToDocument,
  type StoryAudienceQuickPreset,
} from "./story-atelier-presets-and-blocking";
import { StoryExportPreviewDrawer } from "./StoryVisualFormatCards";
import { useStoryDocument } from "./use-story-document";
import { useStoryDocumentReplacement } from "./use-story-document-replacement";
import { useStoryImageTrash } from "./use-story-image-trash";
import { StoryImageTrashControls } from "./StoryImageTrashControls";
import { storyImageChangesBeforeDiscard } from "./story-image-trash";
import { storyDocumentContentKey } from "./story-document-validation";
import { useStoryScriptAssistance } from "./use-story-script-assistance";
import {
  STUDIO_STORY_CONTI_DOCUMENT_MAX_BYTES,
  type StudioStoryContiDocument,
} from "@toonstudio/contracts/studio-story-conti-persistence";
import { StudioProjectDocumentSyncBar } from "../../project/StudioProjectDocumentSyncBar";
import { useStudioProjectDocumentSync } from "../../project/use-studio-project-document-sync";
import { storyScriptInputFingerprint } from "./story-script-assistance";
import { reconcileStoryCuts } from "./story-cut-reconciliation";
import { StoryDocumentSaveStatus } from "./StoryDocumentSaveStatus";
import { StoryScriptCandidatePanel } from "./StoryScriptCandidatePanel";
import { useStoryMotionHandoff } from "./use-story-motion-handoff";
import { StoryScriptInputSection } from "./StoryScriptInputSection";
import {
  analyzeScriptToCutsWithDepth,
  type SynthesizedContiResult,
} from "./story-hand-drawn-conti-analysis";
import {
  buildSpatialMindmapFromStoryDocument,
  promoteMindmapNodeToConsistencyAsset,
} from "./story-mindmap-branch-expansion";
import {
  syncScriveningsScenesToStoryDocument,
  syncStoryCutsToScriveningsAndCodex,
  syncStoryDocumentToDualSubwayTimeline,
} from "./story-cross-view-synchronizer";
import "./story-beat-story-atelier.css";

const LazyScriveningsCodexView = lazy(() =>
  import("./StoryBeatScriveningsCodexView").then((m) => ({
    default: m.PlotrScriveningsCodexView,
  })),
);
const LazyDualSubwayTimelineView = lazy(() =>
  import("./StoryBeatDualSubwayTimelineView").then((m) => ({
    default: m.PlotrDualSubwayTimelineView,
  })),
);
const LazySpatialBoardView = lazy(() =>
  import("./StoryBeatSpatialBoardView").then((m) => ({
    default: m.PlotrSpatialBoardView,
  })),
);

type ExpertSubTab = "cuts" | "scrivenings" | "subway" | "spatial";

export interface PlotrStoryAtelierWorkbenchProps {
  readonly projectId: string;
  readonly activeEpisodePlan?: EpisodePlanWithSynopsis | null;
  readonly onApplyToEpisodePlan?: (plan: EpisodePlanWithSynopsis) => boolean | void;
  readonly storyboardHref?: string | null;
}

const BTN =
  "plotr-btn-tactile inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border px-3 text-xs font-semibold [word-break:keep-all] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";

const WORKFLOW_STAGES: readonly { readonly id: StoryWorkflowStageFilter; readonly labelKo: string }[] =
  Object.freeze([
    { id: "all", labelKo: "전체 흐름" },
    { id: "script", labelKo: "01 대본 · 콘티" },
    { id: "assets", labelKo: "02 소재 · 화풍" },
    { id: "cuts", labelKo: "03 컷 · 부분편집" },
    { id: "output", labelKo: "04 채색 · 무비 · 출력" },
  ]);

function resolveBeginnerGuideStep(doc: PlotrDocumentState): {
  readonly stepIndex: 1 | 2 | 3 | 4 | 5;
  readonly stepLabel: string;
  readonly messageKo: string;
} {
  if (!doc.rawScript.trim() && doc.cuts.length === 0) {
    return {
      stepIndex: 1,
      stepLabel: "1단계 · 시작",
      messageKo: "장르 샘플을 고르거나 대본·손그림 콘티를 넣어 보세요.",
    };
  }
  if (doc.cuts.length === 0) {
    return {
      stepIndex: 2,
      stepLabel: "2단계 · 컷 나누기",
      messageKo: "‘대본을 컷으로 나누기’를 누르면 장면 구도가 자동 생성돼요.",
    };
  }
  const emptyAssets = doc.assets.filter(
    (asset) => !asset.visualNote.trim() && !asset.referenceImageDataUrl && !asset.generatedImage,
  ).length;
  if (emptyAssets > 0) {
    return {
      stepIndex: 3,
      stepLabel: "3단계 · 소재 고정",
      messageKo: `비어 있는 소재 ${emptyAssets}개를 채우거나 컷으로 끌어다 연결하세요.`,
    };
  }
  const unreadyCuts = doc.cuts.filter((c) => !c.generatedImage).length;
  if (unreadyCuts > 0) {
    return {
      stepIndex: 4,
      stepLabel: "4단계 · 작화 생성",
      messageKo: `남은 빈 컷 ${unreadyCuts}개를 AI 또는 로컬 콘티로 그려 보세요.`,
    };
  }
  return {
    stepIndex: 5,
    stepLabel: "5단계 · 인계 준비 완료",
    messageKo: "채색·무비·원고 파일을 내보내거나 2D 편집기로 넘기세요.",
  };
}

export function PlotrStoryAtelierWorkbench({
  projectId,
  activeEpisodePlan = null,
  onApplyToEpisodePlan,
  storyboardHref = null,
}: PlotrStoryAtelierWorkbenchProps) {
  const headingId = useId();
  const story = useStoryDocument(projectId);
  const { document: doc, commit, read } = story;
  const actorId = useAuthActorId();
  const trashScope = useMemo(() => ({ ownerId: actorId ?? "local", projectId: doc.projectId }), [actorId, doc.projectId]);
  const commitRecoveredImage = useCallback((update: (previous: PlotrDocumentState) => PlotrDocumentState) => {
    if ((getAuthUserId() ?? "local") !== trashScope.ownerId || read().projectId !== trashScope.projectId) return false;
    return commit(update);
  }, [commit, read, trashScope]);
  const trash = useStoryImageTrash({ scope: trashScope, readCurrent: read, commit: commitRecoveredImage, readOnly: story.readOnly });
  const archiveBeforeChange = trash.archiveBeforeChange;
  const changeLock = useRef(false);
  const mounted = useRef(true);
  useLayoutEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const protectedCommit = useCallback((updater: (previous: PlotrDocumentState) => PlotrDocumentState, guard?: () => boolean): boolean | Promise<boolean> => {
    if (changeLock.current || story.readOnly || guard?.() === false) return false;
    const before = read();
    const next = updater(before);
    const current = () =>
      mounted.current &&
      (getAuthUserId() ?? "local") === trashScope.ownerId &&
      read().projectId === trashScope.projectId &&
      guard?.() !== false;
    if (!current()) return false;
    if (!storyImageChangesBeforeDiscard(before, next).length) return commit(() => next);
    const fingerprint = storyDocumentContentKey(before);
    changeLock.current = true;
    return (async () => {
      try {
        const valid = () => current() && storyDocumentContentKey(read()) === fingerprint;
        if (!(await archiveBeforeChange(before, next, valid)) || !valid()) return false;
        return commit(() => next);
      } finally {
        changeLock.current = false;
      }
    })();
  }, [story.readOnly, read, commit, trashScope, archiveBeforeChange]);

  const replacement = useStoryDocumentReplacement(read, protectedCommit, projectId);
  // 콘티 서버 정본 동기화. 로그인한 경우에만 연결하고, 크기 상한을 넘으면
  // 이 기기에만 저장된다는 상태를 그대로 보여 준다.
  const contiTooLargeForServer = useMemo(
    () =>
      new TextEncoder().encode(JSON.stringify(doc)).byteLength >
      STUDIO_STORY_CONTI_DOCUMENT_MAX_BYTES,
    [doc],
  );
  const contiSync = useStudioProjectDocumentSync({
    kind: "story-conti",
    ownerId: contiTooLargeForServer ? null : actorId,
    projectId: doc.projectId,
    document: doc as unknown as StudioStoryContiDocument,
    onRemoteDocument: (remote) => {
      commit(() => remote as unknown as PlotrDocumentState);
    },
  });
  const scriptAi = useStoryScriptAssistance(doc);
  const [expertMode, setExpertMode] = useState(false);
  const [activeTab, setActiveTab] = useState<ExpertSubTab>("cuts");
  const [stageFilter, setStageFilter] = useState<StoryWorkflowStageFilter>("all");
  const [analysisDepth, setAnalysisDepth] = useState<StoryScriptAnalysisDepth>("detailed");
  const [showHandDrawnContiDrawer, setShowHandDrawnContiDrawer] = useState(false);
  const [sceneEntryId, setSceneEntryId] = useState<string>();
  const sceneMapTabRef = useRef<HTMLButtonElement>(null);
  const cutsTabRef = useRef<HTMLButtonElement>(null);
  const focusCutsTab = useRef(false);
  const focusSceneMapTab = useRef(false);

  useLayoutEffect(() => {
    if (expertMode && activeTab === "cuts" && focusCutsTab.current) {
      focusCutsTab.current = false;
      cutsTabRef.current?.focus();
    }
    if (expertMode && activeTab === "spatial" && focusSceneMapTab.current) {
      focusSceneMapTab.current = false;
      sceneMapTabRef.current?.focus();
    }
  }, [expertMode, activeTab]);

  const openSceneMap = () => {
    if (expertMode && activeTab === "spatial") {
      sceneMapTabRef.current?.focus();
      return;
    }
    focusSceneMapTab.current = true;
    setExpertMode(true);
    setActiveTab("spatial");
  };

  const [noticeKo, setNoticeKo] = useState<string | null>(null);
  const [exportedContiPreview, setExportedContiPreview] = useState<string | null>(null);
  const [layeredBundlePreview, setLayeredBundlePreview] = useState<string | null>(null);
  const motionHandoff = useStoryMotionHandoff(read, setNoticeKo);

  const commitDocument = useCallback((updater: (previous: PlotrDocumentState) => PlotrDocumentState, feedback?: string, guard?: () => boolean): boolean | Promise<boolean> => {
    const report = (applied: boolean) => {
      if (applied && feedback && mounted.current) setNoticeKo(feedback);
      return applied;
    };
    const failed = (cause: unknown) => {
      if (mounted.current) setNoticeKo(cause instanceof Error ? cause.message : "수정 내용을 적용하지 못했어요.");
      return false;
    };
    try {
      const applied = protectedCommit(updater, guard);
      return typeof applied === "boolean" ? report(applied) : applied.then(report, failed);
    } catch (cause) {
      return failed(cause);
    }
  }, [protectedCommit]);

  const guide = useMemo(() => resolveBeginnerGuideStep(doc), [doc]);
  const readyImageCount = useMemo(() => doc.cuts.filter((c) => Boolean(c.generatedImage)).length, [doc.cuts]);

  const handleApplyGenreTemplate = (templateId: PlotrGenreTemplateId) => {
    void replacement.replace(() => createPlotrDocumentFromTemplate(projectId, templateId)).then((applied) => {
      if (applied) {
        setExportedContiPreview(null);
        setNoticeKo("이전 콘티를 보관하고 장르 샘플을 적용했어요.");
      }
    });
  };
  const handleGenerateFourCutFromIdea = (idea: string) => {
    void scriptAi.run("draft", idea, { ...doc.helper, logline: idea, length: "short" });
  };
  const handleGenerateDraftFromHelper = () => { void scriptAi.run("draft"); };
  const handleApplyRewrite = (directive: string) => {
    if (directive.trim() && doc.rawScript.trim()) void scriptAi.run("rewrite", directive);
  };
  const handleApplyScriptCandidate = () => {
    const candidate = scriptAi.candidate;
    if (!candidate?.script || !scriptAi.canApply) return;
    const script = candidate.script;
    void replacement.replace((previous) => {
      if (storyScriptInputFingerprint(previous) !== candidate.inputFingerprint) {
        throw new Error("원고가 바뀌어 후보를 적용하지 않았어요.");
      }
      return { ...previous, rawScript: script, inputMode: "script" };
    }).then((applied) => {
      if (applied) {
        scriptAi.discard();
        setNoticeKo("검토한 AI 후보를 원고에 적용했어요. 컷 나누기로 이어서 편집하세요.");
      }
    });
  };

  const handleExtractCharacters = () => {
    const extracted = extractConsistencyAssetsFromScript(doc.rawScript, doc.assets);
    const addedCount = extracted.length - doc.assets.length;
    commitDocument(
      (prev) => ({ ...prev, assets: extracted }),
      addedCount > 0
        ? `대본에서 인물, 장소, 소품 ${addedCount}건을 찾아 일관성 줄에 올렸어요.`
        : "대본의 주요 인물·장소가 이미 일관성 줄에 등록되어 있어요.",
    );
  };

  const handleSplitScriptToCuts = () => {
    const analyzed = analyzeScriptToCutsWithDepth({ doc, depth: analysisDepth });
    const nextCuts = analyzed.cuts;
    const enrichedAssets = analyzed.assets;
    const derivedScenes =
      doc.scenes.length > 0
        ? doc.scenes
        : nextCuts.map((cut, idx) => ({
            id: `scene-from-cut-${idx + 1}`,
            episodeId: activeEpisodePlan?.episodeId ?? "ep-1",
            title: `${cut.sceneTitle} · ${cut.emotionBeat}`,
            body: [
              cut.actionSummary,
              ...cut.dialogues.map((d) =>
                d.kind === "narration" ? `(나레이션) ${d.text}` : `${d.speaker}: "${d.text}"`,
              ),
            ].join("\n"),
            cutNotes: cut.cameraShot,
            orderIndex: idx,
          }));
    void replacement.replace((prev) => ({
      ...prev,
      assets: enrichedAssets,
      cuts: prev.cuts.length > 0 ? reconcileStoryCuts(prev.cuts, nextCuts) : nextCuts,
      scenes: derivedScenes,
    })).then((applied) => {
      if (applied) setNoticeKo(analyzed.summaryKo);
    });
  };

  const handleApplySynthesizedHandDrawnConti = (synthesized: SynthesizedContiResult) => {
    void replacement.replace((prev) => {
      if (storyDocumentContentKey(prev) !== synthesized.sourceContentKey) {
        throw new Error("콘티를 준비하는 동안 원고가 바뀌었어요. 최신 원고에서 다시 적용해 주세요.");
      }
      return {
        ...prev,
        rawScript: prev.rawScript.trim() ? prev.rawScript : synthesized.companionScript || synthesized.compiledScript,
        assets: synthesized.assets,
        cuts: synthesized.cuts,
      };
    }).then((applied) => {
      if (applied) {
        setShowHandDrawnContiDrawer(false);
        setNoticeKo(synthesized.summaryKo);
      }
    });
  };

  const handleExportTextConti = () => {
    const txt = exportPlotrTextConti(doc);
    setExportedContiPreview(txt);
    triggerStoryTextDownload("storyboard.txt", txt);
    setNoticeKo("글콘티(.txt)를 만들었어요. 그림이 없어도 바로 복사·저장할 수 있어요.");
  };

  const handleExportLayeredBundle = () => {
    const jsonText = serializeSeparatedLayerCutBundle(doc);
    setLayeredBundlePreview(jsonText);
    const safeName = (doc.title.trim() || "story-conti").replace(/[^가-힣A-Za-z0-9_-]+/gu, "-");
    triggerStoryTextDownload(`${safeName}-layered-cuts.json`, jsonText);
    setNoticeKo(
      "컷별 제작 지시와 대사 정보를 JSON으로 내보냈어요. 이미지 파일은 제작 파일 내보내기에서 선택하세요.",
    );
  };

  const handleApplyAudiencePreset = (preset: StoryAudienceQuickPreset) => {
    void replacement.replace((prev) => applyAudiencePresetToDocument(prev, preset)).then((applied) => {
      if (applied) {
        setNoticeKo(`‘${preset.labelKo}’ 프리셋을 적용하고 이전 콘티를 보관했어요.`);
        setExportedContiPreview(null);
        setLayeredBundlePreview(null);
      }
    });
  };

  const handleAttachManuscript = (text: string, fileName: string, guard: () => boolean) => {
    const nextInputMode: PlotrInputMode = /\[컷\s*\d+\]/u.test(text) ? "script" : "webnovel-story";
    return replacement.replace((prev) => ({ ...prev, rawScript: text, inputMode: nextInputMode }), guard).then((applied) => {
      if (applied) setNoticeKo(`이전 원고를 보관하고 '${fileName}' 파일을 대본 편집기에 불러왔어요.`);
      return applied;
    });
  };

  const handleAttachReferenceImage = (payload: AttachedReferenceImagePayload, guard: () => boolean) => {
    return commitDocument(
      (prev) => ({
        ...prev,
        assets: createConsistencyAsset(prev.assets, {
          category: payload.category,
          name: payload.name,
          visualNote: `${payload.fileName} 참조 이미지 고정`,
          costumeOrMaterial: `참조 이미지(${payload.fileName})`,
          swatchOklch: payload.swatchOklch,
          referenceImageDataUrl: payload.dataUrl,
        }),
      }),
      resolveJosa`참조 이미지 '${payload.name}'을(를) 대표 OKLCH 색과 함께 일관성 소재로 등록했어요.`,
      guard,
    );
  };

  const handleVoiceTranscript = (transcript: string) => {
    commitDocument(
      (prev) => ({
        ...prev,
        rawScript: prev.rawScript.trim() ? `${prev.rawScript.trim()}\n${transcript}` : transcript,
      }),
      "음성으로 말한 줄거리를 대본 편집기에 추가했어요.",
    );
  };

  const speechPreviewText = useMemo(() => buildSpeechPreviewText(doc), [doc]);

  const handleApplyToEpisode = () => {
    if (!activeEpisodePlan || !onApplyToEpisodePlan) return;
    const patch = buildEpisodePlanPatchFromPlotr(activeEpisodePlan, doc);
    const saved = onApplyToEpisodePlan(patch);
    if (saved !== false) {
      setNoticeKo(
        `${activeEpisodePlan.episodeNumber}화 줄거리·핵심 사건(${patch.turningPoints.length}컷)·마무리 훅에 반영해 저장했어요.`,
      );
    }
  };

  return (
    <section
      aria-labelledby={headingId}
      data-testid="plotr-story-atelier-workbench"
      data-mode={expertMode ? "expert" : "simple"}
      className="plotr-atelier-root text-fg [word-break:keep-all]"
    >
      <div className="plotr-spectrum-ribbon" aria-hidden="true" />

      <div className="space-y-4 p-4 sm:p-5">
        <StoryDocumentSaveStatus
          document={doc}
          state={story.saveState}
          error={story.error ?? replacement.error}
          retry={story.retrySave}
          reload={story.reload}
          restore={() => { void replacement.restore(); }}
          busy={replacement.busy}
        />
        <StoryImageTrashControls trash={trash} disabled={story.readOnly || replacement.busy} />
        {actorId ? (
          <StudioProjectDocumentSyncBar kind="story-conti" sync={contiSync} />
        ) : null}
        {actorId && contiTooLargeForServer ? (
          <p className="text-sm text-fg-2">
            콘티가 8 MiB를 넘어 이 기기에만 저장 중이에요. 이미지를 줄이면
            서버 저장으로 돌아가요.
          </p>
        ) : null}
        <fieldset disabled={story.readOnly || replacement.busy || trash.busy} className="min-w-0 space-y-4 border-0 p-0">
          <header className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 id={headingId} className="text-base font-bold tracking-tight text-fg">
                스토리·컷 콘티 작업실
              </h2>
              {doc.cuts.length > 0 ? (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-card px-2.5 py-1 text-xs font-semibold tabular-nums text-fg-2">
                  <span>{doc.cuts.length}컷</span>
                  <span aria-hidden="true">·</span>
                  <span>작화 {readyImageCount}/{doc.cuts.length}</span>
                  <span aria-hidden="true">·</span>
                  <span>소재 {doc.assets.length}</span>
                </span>
              ) : null}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={openSceneMap}
                className={`${BTN} border-line bg-card text-fg hover:bg-raised`}
              >
                <Map className="size-4" aria-hidden="true" />
                장면 지도 열기
              </button>
              <button
                type="button"
                data-testid="plotr-toggle-expert-mode"
                aria-pressed={expertMode}
                onClick={() => setExpertMode((prev) => !prev)}
                className={`${BTN} ${
                  expertMode
                    ? "border-accent bg-accent-soft text-accent"
                    : "border-line bg-card text-fg hover:bg-raised"
                }`}
              >
                <SlidersHorizontal className="size-3.5" aria-hidden="true" />
                <span>{expertMode ? "간편 모드로 접기" : "전문가 도구 열기"}</span>
              </button>
            </div>
          </header>

          <div
            role="region"
            aria-label="지금 할 일 길잡이"
            data-testid="plotr-beginner-guide"
            className="plotr-guide-strip flex flex-wrap items-center justify-between gap-2.5 rounded-xl px-3.5 py-2.5 text-xs"
          >
            <div className="flex min-w-0 items-center gap-2">
              <Compass className="size-4 shrink-0 text-accent" aria-hidden="true" />
              <span className="min-w-0">
                <strong className="font-bold text-accent">{guide.stepLabel}</strong>
                <span className="ml-2 text-fg">{guide.messageKo}</span>
              </span>
            </div>
            <span className="inline-flex items-center gap-1" aria-hidden="true">
              {[1, 2, 3, 4, 5].map((step) => (
                <span
                  key={step}
                  className={`h-1.5 w-5 rounded-full ${
                    step <= guide.stepIndex ? "bg-accent" : "bg-line"
                  }`}
                />
              ))}
            </span>
          </div>

          {(!expertMode || activeTab === "cuts") ? (
            <nav
              aria-label="콘티 제작 단계 집중 보기"
              data-testid="story-workflow-stage-bar"
              className="flex flex-wrap items-center gap-1.5"
            >
              {WORKFLOW_STAGES.map((st) => {
                const active = stageFilter === st.id;
                return (
                  <button
                    key={st.id}
                    type="button"
                    data-testid={`story-stage-filter-${st.id}`}
                    aria-pressed={active}
                    onClick={() => setStageFilter(st.id)}
                    className={`${BTN} tabular-nums ${
                      active
                        ? "border-accent bg-accent text-on-accent"
                        : "border-line bg-card text-fg-2 hover:bg-raised hover:text-fg"
                    }`}
                  >
                    {st.labelKo}
                  </button>
                );
              })}
            </nav>
          ) : null}

          {(stageFilter === "all" || stageFilter === "script") ? (
            <PlotrIdeaToWebtoonBar
              initialIdea={doc.helper.logline}
              cutCount={doc.cuts.length}
              busy={scriptAi.busy}
              onGenerateFromIdea={handleGenerateFourCutFromIdea}
              onAttachManuscript={handleAttachManuscript}
              onAttachReferenceImage={handleAttachReferenceImage}
              attachmentScope={trashScope}
              captureAttachmentTarget={() => {
                const fingerprint = storyDocumentContentKey(read());
                return () => storyDocumentContentKey(read()) === fingerprint;
              }}
              onVoiceTranscript={handleVoiceTranscript}
              speechPreviewText={speechPreviewText}
            />
          ) : null}

          <StoryScriptCandidatePanel
            candidate={scriptAi.candidate}
            busy={scriptAi.busy}
            error={scriptAi.error}
            canApply={scriptAi.canApply}
            onApply={handleApplyScriptCandidate}
            onDiscard={scriptAi.discard}
            onCancel={scriptAi.cancel}
          />

          <StoryScriptInputSection
            document={doc}
            readCurrent={read}
            expertMode={expertMode}
            stageFilter={stageFilter}
            readOnlyOrBusy={story.readOnly || replacement.busy}
            scriptAiBusy={scriptAi.busy}
            analysisDepth={analysisDepth}
            onChangeAnalysisDepth={setAnalysisDepth}
            showHandDrawnContiDrawer={showHandDrawnContiDrawer}
            onToggleHandDrawnContiDrawer={(next) =>
              setShowHandDrawnContiDrawer((prev) => (typeof next === "boolean" ? next : !prev))
            }
            activeEpisodePlan={activeEpisodePlan}
            canApplyToEpisodePlan={Boolean(onApplyToEpisodePlan)}
            storyboardHref={storyboardHref}
            motionHandoffBusy={motionHandoff.busy}
            motionHandoffHref={motionHandoff.href}
            onPrepareMotionHandoff={motionHandoff.prepare}
            onCommitDocument={commitDocument}
            onProtectedChange={(next, guard) => protectedCommit(() => next, guard)}
            onApplyGenreTemplate={handleApplyGenreTemplate}
            onApplyAudiencePreset={handleApplyAudiencePreset}
            onApplySynthesizedHandDrawnConti={handleApplySynthesizedHandDrawnConti}
            onGenerateDraftFromHelper={handleGenerateDraftFromHelper}
            onExtractCharacters={handleExtractCharacters}
            onSplitScriptToCuts={handleSplitScriptToCuts}
            onExportTextConti={handleExportTextConti}
            onExportLayeredBundle={handleExportLayeredBundle}
            onApplyToEpisode={handleApplyToEpisode}
            onRunScriptAnalyze={() => { void scriptAi.run("analyze"); }}
            onApplyRewrite={handleApplyRewrite}
          />

          {noticeKo ? (
            <p
              role="status"
              aria-live="polite"
              data-testid="plotr-status-notice"
              className="rounded-xl border border-line bg-card px-3.5 py-2.5 text-xs text-fg"
            >
              {noticeKo}
            </p>
          ) : null}

          <StoryExportPreviewDrawer
            textContiPreview={exportedContiPreview}
            layeredBundlePreview={layeredBundlePreview}
            btnClass={BTN}
            onClose={() => {
              setExportedContiPreview(null);
              setLayeredBundlePreview(null);
            }}
          />

          {expertMode ? (
            <div
              role="tablist"
              aria-label="전문가 스토리 도구 전환"
              className="flex flex-wrap gap-1.5"
            >
              {(
                [
                  { id: "cuts", label: "컷 · 소재 · 그림체", icon: LayoutGrid },
                  { id: "scrivenings", label: "연속 대본 · 버전 보관 · 설정 탐지", icon: FileText },
                  { id: "subway", label: "이중 지하철 타임라인", icon: GitMerge },
                  { id: "spatial", label: "장면 지도 · 마인드맵", icon: Map },
                ] as const
              ).map(({ id, label, icon: Icon }) => {
                const selected = activeTab === id;
                return (
                  <button
                    key={id}
                    type="button"
                    role="tab"
                    ref={id === "spatial" ? sceneMapTabRef : id === "cuts" ? cutsTabRef : undefined}
                    aria-selected={selected}
                    data-testid={`plotr-expert-tab-${id}`}
                    onClick={() => setActiveTab(id)}
                    className={`${BTN} ${
                      selected
                        ? "border-accent bg-accent text-on-accent"
                        : "border-line bg-card text-fg-2 hover:bg-raised hover:text-fg"
                    }`}
                  >
                    <Icon className="size-3.5" aria-hidden="true" />
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>
          ) : null}

          {(!expertMode || activeTab === "cuts") && <StoryCutCountEditor key={projectId} document={doc} replace={replacement.replace} read={read} />}
          {!expertMode || activeTab === "cuts" ? (
            <PlotrCutStripAndAssetsPane
              document={doc}
              initialSceneId={sceneEntryId}
              expertMode={expertMode}
              stageFilter={stageFilter}
              onUpdateDocument={commitDocument}
              readOnly={story.readOnly || replacement.busy}
              readCurrent={read}
            />
          ) : (
            <Suspense
              fallback={
                <p role="status" className="rounded-xl border border-line bg-card p-4 text-xs text-fg-2">
                  도구를 여는 중…
                </p>
              }
            >
              {activeTab === "scrivenings" ? (
                <LazyScriveningsCodexView
                  scenes={doc.scenes}
                  snapshots={doc.sceneSnapshots}
                  codexEntries={doc.codexEntries}
                  onPullFromCuts={() => commitDocument((prev) => syncStoryCutsToScriveningsAndCodex(prev, activeEpisodePlan?.episodeId ?? "ep-1").nextDocument, "현재 컷 스트립과 일관성 소재를 연속 대본·설정 사전으로 가져왔어요.")}
                  onSyncToCuts={() => { void replacement.replace((prev) => syncScriveningsScenesToStoryDocument(prev, { depth: analysisDepth }).nextDocument).then((ok) => { if (ok) setNoticeKo("연속 대본 편집본을 원고와 컷 스트립에 동기화했어요(기존 생성 이미지는 보존)."); }); }}
                  onChange={({ scenes, snapshots }) => commitDocument((prev) => ({ ...prev, scenes, sceneSnapshots: snapshots }))}
                />
              ) : activeTab === "subway" ? (
                <LazyDualSubwayTimelineView
                  document={doc.subwayTimeline}
                  canSyncFromCuts={doc.cuts.length > 0}
                  onSyncFromCuts={() => commitDocument((prev) => ({ ...prev, subwayTimeline: syncStoryDocumentToDualSubwayTimeline(prev, activeEpisodePlan?.episodeNumber ?? 1) }), "현재 컷 흐름과 회상·장소 정보를 이중 지하철 노선도와 세계 지도에 반영했어요.")}
                  onChange={(subwayTimeline) => commitDocument((prev) => ({ ...prev, subwayTimeline }))}
                />
              ) : (
                <LazySpatialBoardView
                  document={doc.spatialBoard}
                  worldContext={doc.helper.worldSettingNote || doc.helper.logline}
                  canSyncFromStory={doc.cuts.length > 0 || doc.assets.length > 0}
                  onSyncFromStory={(targetBoardId) =>
                    commitDocument(
                      (prev) => ({
                        ...prev,
                        spatialBoard: buildSpatialMindmapFromStoryDocument(prev, targetBoardId),
                      }),
                      "현재 대본·컷·소재 구조로 마인드맵 노드를 자동 배치했어요.",
                    )
                  }
                  onPromoteNodeToAsset={(node, category) =>
                    commitDocument((prev) => {
                      const promoted = promoteMindmapNodeToConsistencyAsset(prev.assets, node, category);
                      return { ...prev, assets: promoted.nextAssets };
                    }, `'${node.titleKo}' 카드를 일관성 소재 줄에 등록했어요.`)
                  }
                  onOpenSceneCuts={(sceneId) => {
                    focusCutsTab.current = true;
                    setSceneEntryId(sceneId);
                    setActiveTab("cuts");
                  }}
                  onChange={(spatialBoard) =>
                    commitDocument((prev) => ({ ...prev, spatialBoard }))
                  }
                  onCompileBranchToConti={(compiled) => {
                    if (!compiled.compiledScript.trim()) return;
                    void replacement.replace((prev) => {
                      let mergedAssets = extractConsistencyAssetsFromScript(compiled.compiledScript, prev.assets);
                      for (const draftAsset of compiled.extractedAssets) {
                        const existing = mergedAssets.find(
                          (a) => a.name.trim() === draftAsset.name.trim() && a.category === draftAsset.category,
                        );
                        if (!existing) {
                          mergedAssets = createConsistencyAsset(mergedAssets, {
                            category: draftAsset.category,
                            name: draftAsset.name,
                            visualNote: draftAsset.visualNote,
                            costumeOrMaterial: draftAsset.visualNote,
                            referenceImageDataUrl: draftAsset.imageDataUrl,
                          });
                        }
                      }
                      const analyzed = analyzeScriptToCutsWithDepth({
                        doc: { ...prev, rawScript: compiled.compiledScript, assets: mergedAssets },
                        depth: analysisDepth,
                      });
                      const withNodeImages = analyzed.cuts.map((cut, idx) => {
                        const nodeImg = compiled.cutDrafts[idx]?.imageDataUrl;
                        return nodeImg && !cut.contiSketchDataUrl
                          ? { ...cut, contiSketchDataUrl: nodeImg }
                          : cut;
                      });
                      return {
                        ...prev,
                        rawScript: compiled.compiledScript,
                        assets: analyzed.assets,
                        cuts: withNodeImages,
                      };
                    }).then((applied) => {
                      if (applied) setNoticeKo(compiled.summaryKo);
                    });
                  }}
                />
              )}
            </Suspense>
          )}
        </fieldset>
      </div>
    </section>
  );
}

export default PlotrStoryAtelierWorkbench;
