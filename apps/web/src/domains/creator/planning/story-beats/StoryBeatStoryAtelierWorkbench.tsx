/**
 * Plotr 통합 스토리 아틀리에 워크벤치 (React.lazy 전용).
 *
 * - 기본값은 '간편 모드'로 모바일(<768px)에서도 핵심 행동 3~4개만 보여 복잡도를 0으로 억제한다.
 * - 초보자는 장르 샘플 4종(로판·회귀헌터·학원로맨스·스릴러) 원탭으로
 *   시놉시스 → 대본 → 컷 분해 → 인물·배경·소품 일관성 고정 → 글콘티/2D 원고 인계까지 즉시 체험한다.
 * - '전문가 도구 켜기'를 누르면 연속 대본·스냅샷·설정 탐지 / 이중 지하철 타임라인 / 자유 공간 스토리보드를
 *   한 자리에서 전환해 다룰 수 있다.
 */
import {
  Compass,
  Download,
  FileText,
  GitMerge,
  Layers,
  LayoutGrid,
  Map,
  Send,
  SlidersHorizontal,
  Wand2,
} from "lucide-react";
import { Suspense, lazy, useCallback, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useAuthActorId } from "@/domains/auth/public/session/use-auth-actor-id";
import { getAuthUserId } from "@/domains/auth/public/session/auth-session-state";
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
  PLOTR_GENRE_TEMPLATES,
  PLOTR_REWRITE_DIRECTIVES,
  extractConsistencyAssetsFromScript,
} from "./story-beat-genre-templates";
import { parseScriptToPlotrCuts } from "./story-beat-script-cut-engine";
import {
  PLOTR_FORMAT_META,
  type PlotrDocumentState,
  type PlotrGenreTemplateId,
  type PlotrInputMode,
} from "./story-beat-types";
import { PlotrCutStripAndAssetsPane } from "./StoryBeatCutStripAndAssetsPane";
import { PlotrIdeaToWebtoonBar } from "./StoryPremiseToWebtoonBar";
import { PlotrScriptHelperDrawer } from "./StoryBeatScriptHelperDrawer";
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
import {
  StoryExportPreviewDrawer,
  StoryMotionHandoffControl,
  StoryVisualFormatCards,
} from "./StoryVisualFormatCards";
import { useStoryDocument } from "./use-story-document";
import { useStoryDocumentReplacement } from "./use-story-document-replacement";
import { useStoryImageTrash } from "./use-story-image-trash";
import { StoryImageTrashControls } from "./StoryImageTrashControls";
import { storyImageChangesBeforeDiscard } from "./story-image-trash";
import { storyDocumentContentKey } from "./story-document-validation";
import { useStoryScriptAssistance } from "./use-story-script-assistance";
import { storyScriptInputFingerprint } from "./story-script-assistance";
import { reconcileStoryCuts } from "./story-cut-reconciliation";
import { StoryDocumentSaveStatus } from "./StoryDocumentSaveStatus";
import { StoryScriptCandidatePanel } from "./StoryScriptCandidatePanel";
import { StoryImageExportControls } from "./StoryImageExportControls";
import { StoryLipSyncControls } from "./StoryLipSyncControls";
import { StoryDurableImageControls } from "./StoryDurableImageControls";
import { StoryNativeEditorHandoffControl } from "./StoryNativeEditorHandoffControl";
import { useStoryMotionHandoff } from "./use-story-motion-handoff";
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

function resolveBeginnerGuideStep(doc: PlotrDocumentState): {
  readonly stepLabel: string;
  readonly messageKo: string;
} {
  if (!doc.rawScript.trim()) {
    return {
      stepLabel: "1단계 · 시작하기",
      messageKo: "아래 장르 샘플 4개 중 하나를 누르거나, 대본·줄거리를 붙여 넣어 바로 시작하세요.",
    };
  }
  if (doc.cuts.length === 0) {
    return {
      stepLabel: "2단계 · 컷 나누기",
      messageKo: "‘대본을 컷으로 나누기’를 누르면 장면, 대사, 카메라가 컷 카드로 자동 정리돼요.",
    };
  }
  const emptyAssets = doc.assets.filter((asset) =>
    !asset.visualNote.trim() && !asset.referenceImageDataUrl && !asset.generatedImage
  ).length;
  if (emptyAssets > 0) {
    return {
      stepLabel: "3단계 · 인물·소품 고정",
      messageKo: `비어 있는 소재(+) ${emptyAssets}개를 채우거나 ‘빈 컷 한꺼번에 조립’을 눌러 일관성을 맞추세요.`,
    };
  }
  const unreadyCuts = doc.cuts.filter((c) => !c.generatedImage).length;
  if (unreadyCuts > 0) {
    return {
      stepLabel: "4단계 · 콘티 조립",
      messageKo: `남은 빈 컷 ${unreadyCuts}개를 한꺼번에 조립하고 말풍선을 올려 보세요.`,
    };
  }
  return {
    stepLabel: "5단계 · 원고 인계 준비 완료",
    messageKo: "제작 파일을 내려받거나 기존 원고를 선택해 이미지와 대사를 2D 편집기로 넘기세요.",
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
  const changeLock = useRef(false); const mounted = useRef(true);
  useLayoutEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const protectedCommit = useCallback((updater: (previous: PlotrDocumentState) => PlotrDocumentState, guard?: () => boolean): boolean | Promise<boolean> => {
    if (changeLock.current || story.readOnly || guard?.() === false) return false;
    const before = read(); const next = updater(before);
    const current = () => mounted.current && (getAuthUserId() ?? "local") === trashScope.ownerId && read().projectId === trashScope.projectId && guard?.() !== false;
    if (!current()) return false;
    if (!storyImageChangesBeforeDiscard(before, next).length) return commit(() => next);
    const fingerprint = storyDocumentContentKey(before); changeLock.current = true;
    return (async () => {
      try {
        const valid = () => current() && storyDocumentContentKey(read()) === fingerprint;
        if (!await archiveBeforeChange(before, next, valid) || !valid()) return false;
        return commit(() => next);
      } finally { changeLock.current = false; }
    })();
  }, [story.readOnly, read, commit, trashScope, archiveBeforeChange]);
  const replacement = useStoryDocumentReplacement(read, protectedCommit, projectId);
  const scriptAi = useStoryScriptAssistance(doc);
  const [expertMode, setExpertMode] = useState(false);
  const [activeTab, setActiveTab] = useState<ExpertSubTab>("cuts");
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
  const [showScriptHelper, setShowScriptHelper] = useState(false);
  const [rewriteDirective, setRewriteDirective] = useState("");
  const [noticeKo, setNoticeKo] = useState<string | null>(null);
  const [exportedContiPreview, setExportedContiPreview] = useState<string | null>(null);
  const [layeredBundlePreview, setLayeredBundlePreview] = useState<string | null>(null);
  const motionHandoff = useStoryMotionHandoff(read, setNoticeKo);

  const commitDocument = useCallback((updater: (previous: PlotrDocumentState) => PlotrDocumentState, feedback?: string, guard?: () => boolean): boolean | Promise<boolean> => {
    const report = (applied: boolean) => { if (applied && feedback && mounted.current) setNoticeKo(feedback); return applied; };
    const failed = (cause: unknown) => { if (mounted.current) setNoticeKo(cause instanceof Error ? cause.message : "수정 내용을 적용하지 못했어요."); return false; };
    try {
      const applied = protectedCommit(updater, guard);
      return typeof applied === "boolean" ? report(applied) : applied.then(report, failed);
    } catch (cause) { return failed(cause); }
  }, [protectedCommit]);

  const guide = useMemo(() => resolveBeginnerGuideStep(doc), [doc]);

  const handleApplyGenreTemplate = (templateId: PlotrGenreTemplateId) => {
    void replacement.replace(() => createPlotrDocumentFromTemplate(projectId, templateId)).then((applied) => {
      if (applied) { setExportedContiPreview(null); setNoticeKo("이전 콘티를 보관하고 장르 샘플을 적용했어요."); }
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
      if (storyScriptInputFingerprint(previous) !== candidate.inputFingerprint) throw new Error("원고가 바뀌어 후보를 적용하지 않았어요.");
      return { ...previous, rawScript: script, inputMode: "script" };
    }).then((applied) => { if (applied) { scriptAi.discard(); setNoticeKo("검토한 AI 후보를 원고에 적용했어요. 컷 나누기로 이어서 편집하세요."); } });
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
    const enrichedAssets = extractConsistencyAssetsFromScript(doc.rawScript, doc.assets);
    const nextCuts = parseScriptToPlotrCuts({
      script: doc.rawScript,
      format: doc.format,
      inputMode: doc.inputMode,
      worldSettingNote: doc.helper.worldSettingNote,
      assets: enrichedAssets,
      panelBorderEnabled: doc.panelBorderEnabled,
      panelBorderWidthPx: doc.panelBorderWidthPx,
    });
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
      ...prev, assets: enrichedAssets, cuts: reconcileStoryCuts(prev.cuts, nextCuts), scenes: derivedScenes,
    })).then((applied) => { if (applied) setNoticeKo(`${nextCuts.length}컷으로 나누고 기존 원본과 편집을 보존했어요.`); });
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
      if (applied) { setNoticeKo(`‘${preset.labelKo}’ 프리셋을 적용하고 이전 콘티를 보관했어요.`); setExportedContiPreview(null); setLayeredBundlePreview(null); }
    });
  };

  const handleAttachManuscript = (text: string, fileName: string, guard: () => boolean) => {
    const nextInputMode: PlotrInputMode = /\[컷\s*\d+\]/u.test(text) ? "script" : "webnovel-story";
    return replacement.replace((prev) => ({ ...prev, rawScript: text, inputMode: nextInputMode }), guard).then((applied) => {
      if (applied) setNoticeKo(`이전 원고를 보관하고 '${fileName}'을 대본 편집기에 불러왔어요.`);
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
      `참조 이미지 '${payload.name}'를 대표 OKLCH 색과 함께 일관성 소재로 등록했어요.`,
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
        <StoryDocumentSaveStatus document={doc} state={story.saveState} error={story.error ?? replacement.error} retry={story.retrySave} reload={story.reload} restore={() => { void replacement.restore(); }} busy={replacement.busy} />
        <StoryImageTrashControls trash={trash} disabled={story.readOnly || replacement.busy} />
        <fieldset disabled={story.readOnly || replacement.busy || trash.busy} className="min-w-0 space-y-4 border-0 p-0">
        {/* 상단 헤더: 간편 모드(기본) ↔ 전문가 도구 원탭 전환 */}
        <header className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <h2 id={headingId} className="text-base font-bold tracking-tight text-fg">
              스토리·컷 콘티 작업실
            </h2>
            <p className="text-xs leading-relaxed text-fg-2">
              한 줄 아이디어와 대본을 컷으로 나누고, 인물·배경 일관성을 고정해 원고로 바로 넘겨요.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={openSceneMap} className={`${BTN} border-line bg-card text-fg hover:bg-raised`}>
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

        {/* 현재 화면 길잡이 (1줄 직관 행동 안내) */}
        <div
          role="region"
          aria-label="지금 할 일 길잡이"
          data-testid="plotr-beginner-guide"
          className="plotr-guide-strip flex flex-wrap items-center justify-between gap-2 rounded-xl px-3.5 py-2.5 text-xs"
        >
          <div className="flex items-center gap-2">
            <Compass className="size-4 shrink-0 text-accent" aria-hidden="true" />
            <span>
              <strong className="font-bold text-accent">{guide.stepLabel}</strong>
              <span className="ml-2 text-fg">{guide.messageKo}</span>
            </span>
          </div>
          {doc.cuts.length > 0 ? (
            <span className="tabular-nums text-fg-2">
              {doc.cuts.length}컷 · 소재 {doc.assets.length}건
            </span>
          ) : null}
        </div>

        {/* 1문장 아이디어 → 4컷 비주얼 웹툰 즉시 생성 바 + 멀티모달·음성 바 */}
        <PlotrIdeaToWebtoonBar
          initialIdea={doc.helper.logline}
          cutCount={doc.cuts.length}
          busy={scriptAi.busy}
          onGenerateFromIdea={handleGenerateFourCutFromIdea}
          onAttachManuscript={handleAttachManuscript}
          onAttachReferenceImage={handleAttachReferenceImage}
          attachmentScope={trashScope}
          captureAttachmentTarget={() => { const fingerprint = storyDocumentContentKey(read()); return () => storyDocumentContentKey(read()) === fingerprint; }}
          onVoiceTranscript={handleVoiceTranscript}
          speechPreviewText={speechPreviewText}
        />

        <StoryScriptCandidatePanel candidate={scriptAi.candidate} busy={scriptAi.busy} error={scriptAi.error} canApply={scriptAi.canApply} onApply={handleApplyScriptCandidate} onDiscard={scriptAi.discard} onCancel={scriptAi.cancel} />

        {/* 1클릭 장르 샘플 시작 카드 4종 */}
        <section aria-label="장르 샘플로 바로 시작하기" className="space-y-2">
          <h3 className="text-xs font-bold text-fg-2">
            처음이라면 장르 샘플 1클릭으로 바로 체험해 보세요
          </h3>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {PLOTR_GENRE_TEMPLATES.map((tpl) => {
              const active = doc.templateId === tpl.id;
              return (
                <button
                  key={tpl.id}
                  type="button"
                  data-testid={`plotr-template-${tpl.id}`}
                  data-active={active ? "true" : "false"}
                  style={{ ["--tpl-accent" as string]: tpl.accentOklch }}
                  onClick={() => handleApplyGenreTemplate(tpl.id)}
                  className="plotr-template-card flex min-h-11 flex-col items-start gap-1 rounded-xl p-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                >
                  <div className="flex w-full items-center justify-between gap-2">
                    <span className="text-xs font-bold text-fg">{tpl.labelKo} 시작하기</span>
                    <span className="text-xs font-medium text-fg-3">{tpl.badgeKo}</span>
                  </div>
                  <p className="line-clamp-2 text-xs leading-relaxed text-fg-2">
                    {tpl.summaryKo}
                  </p>
                </button>
              );
            })}
          </div>
        </section>

        {/* 대본 작성 & 컷 나누기 핵심 카드 */}
        <section
          aria-label="대본 입력과 컷 나누기"
          className="space-y-3 rounded-xl border border-line bg-card p-3.5"
        >
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-fg">
                빠른 제작 형식 6종 (화면비 미니어처)
              </span>
              <button
                type="button"
                data-testid="plotr-open-script-helper"
                onClick={() => setShowScriptHelper((v) => !v)}
                className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
              >
                <Wand2 className="size-3.5 text-accent" aria-hidden="true" />
                <span>{showScriptHelper ? "대본 도우미 닫기" : "대본이 없어요 · 초안 만들기"}</span>
              </button>
            </div>
            <StoryVisualFormatCards
              activeFormat={doc.format}
              onSelectFormat={(fmt) =>
                commitDocument((prev) => ({ ...prev, format: fmt }))
              }
              onSelectAudiencePreset={handleApplyAudiencePreset}
            />
          </div>

          {showScriptHelper ? (
            <PlotrScriptHelperDrawer
              document={doc}
              busy={scriptAi.busy}
              onUpdateDocument={commitDocument}
              onGenerateDraft={handleGenerateDraftFromHelper}
              onExtractCharacters={handleExtractCharacters}
            />
          ) : null}

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-fg-2">
            <span>{PLOTR_FORMAT_META[doc.format].hintKo}</span>
            <div role="group" aria-label="입력 글 형식" className="inline-flex gap-1">
              {(["script", "webnovel-story"] as PlotrInputMode[]).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  aria-pressed={doc.inputMode === mode}
                  onClick={() =>
                    commitDocument((prev) => ({ ...prev, inputMode: mode }))
                  }
                  className={`${BTN} ${
                    doc.inputMode === mode
                      ? "border-accent bg-accent-soft text-accent"
                      : "border-line bg-panel text-fg-2"
                  }`}
                >
                  {mode === "script" ? "대본([컷 1])" : "소설 문장"}
                </button>
              ))}
            </div>
          </div>

          <textarea
            rows={5}
            data-testid="plotr-script-textarea"
            aria-label="대본 또는 줄거리 원고 입력"
            value={doc.rawScript}
            onChange={(e) =>
              commitDocument((prev) => ({ ...prev, rawScript: e.target.value }))
            }
            placeholder="[컷 1] 장면 설명과 대사를 적거나 소설 문장을 그대로 붙여 넣으세요."
            className="w-full rounded-xl border border-line bg-panel p-3 text-xs leading-relaxed text-fg placeholder:text-fg-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          />

          {/* 핵심 액션 3종 (모바일에서도 한눈에 들어오게 정리) */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="plotr-split-cuts-btn"
              disabled={!doc.rawScript.trim()}
              title={!doc.rawScript.trim() ? "대본을 입력하거나 위 샘플을 먼저 선택해 주세요" : undefined}
              onClick={handleSplitScriptToCuts}
              className={`${BTN} border-accent bg-accent text-on-accent disabled:opacity-40`}
            >
              대본을 컷으로 나누기
            </button>

            <button
              type="button"
              data-testid="plotr-export-conti-btn"
              disabled={doc.cuts.length === 0}
              title={doc.cuts.length === 0 ? "먼저 컷을 나눠 주세요" : undefined}
              onClick={handleExportTextConti}
              className={`${BTN} border-line bg-panel text-fg hover:bg-raised disabled:opacity-40`}
            >
              <Download className="size-3.5" aria-hidden="true" />
              <span>글콘티(.txt) 뽑기</span>
            </button>

            <button
              type="button"
              data-testid="story-export-layered-btn"
              disabled={doc.cuts.length === 0}
              title={doc.cuts.length === 0 ? "먼저 컷을 나눠 주세요" : undefined}
              onClick={handleExportLayeredBundle}
              className={`${BTN} border-line bg-panel text-fg hover:bg-raised disabled:opacity-40`}
            >
              <Layers className="size-3.5 text-accent" aria-hidden="true" />
              <span>제작 지시서(.json)</span>
            </button>

            <StoryMotionHandoffControl
              disabled={doc.cuts.length === 0 || motionHandoff.busy}
              handoffHref={motionHandoff.href}
              btnClass={BTN}
              onTrigger={motionHandoff.prepare}
            />

            {activeEpisodePlan && onApplyToEpisodePlan ? (
              <button
                type="button"
                data-testid="plotr-apply-episode-plan-btn"
                disabled={doc.cuts.length === 0}
                title={doc.cuts.length === 0 ? "먼저 컷을 나눠 주세요" : undefined}
                onClick={handleApplyToEpisode}
                className={`${BTN} border-accent/50 bg-accent-soft text-accent disabled:opacity-40`}
              >
                <Send className="size-3.5" aria-hidden="true" />
                <span>{activeEpisodePlan.episodeNumber}화 줄거리에 반영하기</span>
              </button>
            ) : null}

            {storyboardHref ? (
              <StoryNativeEditorHandoffControl document={doc} href={storyboardHref} disabled={story.readOnly || replacement.busy} />
            ) : null}
          </div>

          <StoryDurableImageControls document={doc} readCurrent={read} onChange={(next, guard) => protectedCommit(() => next, guard)} readOnly={story.readOnly || replacement.busy} />
              <StoryLipSyncControls document={doc} readOnly={story.readOnly || replacement.busy} />
              <StoryImageExportControls document={doc} />

          <button type="button" className={BTN} disabled={!doc.rawScript.trim() || scriptAi.busy} onClick={() => { void scriptAi.run("analyze"); }}>원고 AI 분석</button>

          {expertMode && doc.rawScript.trim() ? (
            <div className="flex flex-wrap items-center gap-1.5 border-t border-line pt-2.5">
              <input
                type="text"
                value={rewriteDirective}
                onChange={(e) => setRewriteDirective(e.target.value)}
                placeholder="지시문으로 대본 다듬기 (예: 주인공을 더 냉소적으로)"
                aria-label="대본 수정 지시문"
                className="min-h-11 min-w-[14rem] flex-1 rounded-lg border border-line bg-panel px-2.5 text-xs text-fg"
              />
              <button
                type="button"
                disabled={!rewriteDirective.trim()}
                title={!rewriteDirective.trim() ? "수정 방향을 입력해 주세요" : undefined}
                onClick={() => handleApplyRewrite(rewriteDirective)}
                className={`${BTN} border-line bg-panel text-fg hover:bg-raised disabled:opacity-40`}
              >
                지시대로 다듬기
              </button>
              {PLOTR_REWRITE_DIRECTIVES.slice(0, 2).map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => handleApplyRewrite(preset)}
                  className={`${BTN} border-line bg-panel text-fg-2 hover:text-fg`}
                >
                  {preset}
                </button>
              ))}
            </div>
          ) : null}
        </section>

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

        {/* 전문가 모드 탭 전환기 */}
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

        {/* 본문 패널: 간편 모드에서는 컷·소재 보드만 깔끔하게 표시 */}
        {!expertMode || activeTab === "cuts" ? (
          <PlotrCutStripAndAssetsPane
            document={doc}
            initialSceneId={sceneEntryId}
            expertMode={expertMode}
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
                onChange={({ scenes, snapshots }) =>
                  commitDocument((prev) => ({
                    ...prev,
                    scenes,
                    sceneSnapshots: snapshots,
                  }))
                }
              />
            ) : activeTab === "subway" ? (
              <LazyDualSubwayTimelineView
                document={doc.subwayTimeline}
                onChange={(subwayTimeline) =>
                  commitDocument((prev) => ({ ...prev, subwayTimeline }))
                }
              />
            ) : (
              <LazySpatialBoardView
                document={doc.spatialBoard}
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
                    const enrichedAssets = extractConsistencyAssetsFromScript(compiled.compiledScript, prev.assets);
                    const nextCuts = parseScriptToPlotrCuts({
                      script: compiled.compiledScript,
                      format: prev.format,
                      inputMode: prev.inputMode,
                      worldSettingNote: prev.helper.worldSettingNote,
                      assets: enrichedAssets,
                      panelBorderEnabled: prev.panelBorderEnabled,
                      panelBorderWidthPx: prev.panelBorderWidthPx,
                    });
                    return { ...prev, rawScript: compiled.compiledScript, assets: enrichedAssets, cuts: reconcileStoryCuts(prev.cuts, nextCuts) };
                  }).then((applied) => { if (applied) setNoticeKo(compiled.summaryKo); });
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
