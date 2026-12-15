import { creatorSub2StatusText } from "../status-i18n/studio-sub-extended-status-i18n";
import { useStudioDirectorReviewSession } from "./useStudioDirectorReviewSession";
import { StudioComicCoverActions } from "./StudioComicCoverActions";
import type { StudioComicEditorContext } from "./studio-comic-session-context";
import { useApp } from "@/shared/lib/store";
import { captureStudioComicAuthScope, studioComicAuthScopeIsCurrent } from "./studio-comic-auth-scope";
import { StudioDirectorMaskEditor } from "./StudioDirectorMaskEditor";
import { formatI18nTemplate, translateCurrentStaticSourceText, useBilingual } from "@/shared/lib/i18n-bilingual-copy"; import { r5CreatorStatusText } from "../r5-cat1-status-i18n";
import { parseStudioComicScript, STUDIO_COMIC_SCRIPT_LIMITS } from "./studio-comic-script-import";
import {
  ChevronRight,
  Clapperboard,
  ImagePlus,
  Layers3,
  Loader2,
  ScanSearch,
  ShieldCheck,
  Compass,
  Layers,
  X,
} from "lucide-react";
import {
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
  type ReactElement,
} from "react";
import { createPortal } from "react-dom";

import { STUDIO_EASE, STUDIO_FOCUS_RING } from "../studio-panel-ui";
import { useStudioServerFreeImageStatus } from "../workspace/server-ai-client";
import { SCENARIO_BEAT_LABELS, SCENARIO_BEAT_TYPES, type ScenarioBeatType } from "../studio-story-beats";
import { StudioContinuityMetadataEditor } from "../planning/StudioContinuityMetadataEditor";
import { activateStudioModalSheet } from "../workspace/useStudioModalSheet";
import { StudioAiImageReferencePackEditor, STUDIO_AI_IMAGE_REFERENCE_PROVIDER_SAFE_MAX, type StudioAiImageReferenceAssetOption } from "./StudioAiImageReferencePackEditor";
import {
  appendScenarioImageCandidate, inspectStudioScenarioImageGeneration, reviewedScenarioGenerationRequest,
  scenarioImageCandidates,
  scenarioImageInputFingerprint,
  scenarioImageReferenceSignature,
  selectScenarioImageCandidate,
  type StudioScenarioImageGenerationRequest,
} from "./studio-scenario-candidate-workflow";
import {
  analyzeStudioAiComicCandidate,
  decomposeStudioAiComicCandidate,
  inspectStudioAiComicRepairCapabilities,
  repairStudioAiComicImageRegion,
  singleLayerStudioAiComicManifest,
  type StudioAiComicRepairTarget,
} from "./studio-ai-comic-director-media";
import { resolveStudioAiComicFindingMessage } from "./studio-ai-error-i18n-t4t5";
import { STUDIO_FREE_EXTEND_INSTRUCTION } from "./studio-ai-free-image-extend-prompt";
import { aiStatusText, freeImageDataTermsSuffix } from "./studio-ai-status-i18n";
import {
  createStudioAiComicDirectorApiClient,
  type StudioAiComicDirectorApiClient,
} from "./studio-ai-comic-director-api";
import { StudioDirectorCutSelectionHeader, StudioDirectorGenerationAction } from "./StudioDirectorCutSelection";
import { StudioCharacterCanonDirectorSection } from "./canon/StudioCharacterCanonDirectorSection";
import { useStudioCharacterCanon } from "./canon/useStudioCharacterCanon";
import { useStudioDirectorCanonApplication } from "./canon/useStudioDirectorCanonApplication";
import { StudioAiDirectorPlanGateBanner } from "./StudioAiDirectorPlanGateBanner";
import {
  appendPreviousCutAnchorToDocument,
  evaluateComicDirectorPreRenderPlan,
  resolvePreviousCutVisualAnchor,
} from "./studio-ai-director-plan-gate";
import {
  createStudioAiComicApplyDiff,
  updateStudioAiComicDirectorSession,
  type StudioAiComicDirectorJob,
  type StudioAiComicDirectorSessionDocument,
  type StudioAiComicDirectorStage,
} from "./studio-ai-comic-director-session";

import type { StudioAiImageReferenceDocument } from "./studio-ai-image-reference-roles";
import type { StudioAiSettings, StudioTextAiProvenance } from "./studio-ai-client";
import type { ScenarioImageCandidate, ScenarioPreviewItem } from "../workspace/scenario-layout";

import { AiRecoveryNotice } from "@/shared/ai/AiRecoveryNotice";
import { createSecureRandomUuid } from "@/shared/lib/secure-random-id";
import { cn } from "@/shared/lib/utils";

const STORY_TEXT_MAX = STUDIO_COMIC_SCRIPT_LIMITS.characters;
const STAGES: readonly {
  readonly id: StudioAiComicDirectorStage;
  readonly number: string;
  readonly label: string;
  readonly description: string;
}[] = [
  { id: "brief", number: "01", label: "이야기·기준", description: "대본과 작품 바이블" },
  { id: "direction", number: "02", label: "컷 연출", description: "샷과 스크롤 리듬" },
  { id: "production", number: "03", label: "제작·수리", description: "후보·품질·부분 수리" },
  { id: "finish", number: "04", label: "마감·추가", description: "검수 revision과 인계" },
];

const DIRECTIONS = {
  faithful: {
    label: "기준 충실형",
    directive: "AI 코믹 디렉터 제작 방향: 기준 충실형. 작품 바이블, 현재 카메라, 인물 정체성, 의상, 장소와 소품 상태를 가장 엄격하게 유지합니다.",
  },
  expressive: {
    label: "감정 표현형",
    directive: "AI 코믹 디렉터 제작 방향: 감정 표현형. 인물 정체성과 사건은 유지하면서 표정, 시선, 몸짓과 감정 전달을 강화합니다.",
  },
  cinematic: {
    label: "시네마틱형",
    directive: "AI 코믹 디렉터 제작 방향: 시네마틱형. 이야기와 연속성은 유지하면서 카메라 높이, 전경, 광원과 공간 깊이를 강화합니다.",
  },
  alternate: {
    label: "대안 구도형",
    directive: "AI 코믹 디렉터 제작 방향: 대안 구도형. 같은 이야기 비트를 유지하면서 다른 프레이밍과 네거티브 스페이스를 탐색합니다.",
  },
} as const;
type DirectorDirection = keyof typeof DIRECTIONS;

const REPAIR_TARGETS: readonly { readonly id: StudioAiComicRepairTarget; readonly label: string }[] = [
  { id: "face", label: "얼굴" },
  { id: "expression", label: "표정" },
  { id: "hands", label: "손·손가락" },
  { id: "anatomy", label: "해부·포즈" },
  { id: "costume", label: "의상" },
  { id: "prop", label: "소품" },
  { id: "background", label: "배경" },
  { id: "lighting", label: "광원·색" },
  { id: "composition", label: "구도" },
  { id: "text-artifact", label: "불필요한 글자" },
  { id: "outpaint", label: "영역 확장" },
];

export interface StudioAiComicDirectorPanelProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly textConfigured: boolean;
  readonly imageConfigured: boolean;
  readonly aiSettings?: StudioAiSettings;
  readonly sessionId?: string;
  readonly comicContext?: StudioComicEditorContext;
  readonly baseDocumentRevision?: string | null;
  readonly currentDocumentRevision?: string | null;
  readonly sessionApiClient?: StudioAiComicDirectorApiClient;
  readonly imageReferenceDocument: StudioAiImageReferenceDocument;
  readonly imageReferenceAssetOptions: readonly StudioAiImageReferenceAssetOption[];
  readonly imageReferencesLoading: boolean;
  readonly imageReferenceMissingCount: number;
  readonly onImageReferenceDocumentChange: (value: StudioAiImageReferenceDocument) => void;
  readonly storyText: string;
  readonly onStoryTextChange: (value: string) => void;
  readonly sceneCountHint: number | undefined;
  readonly onSceneCountHintChange: (value: number | undefined) => void;
  readonly applyTarget: "current-page" | "new-page";
  readonly onApplyTargetChange: (value: "current-page" | "new-page") => void;
  readonly busy: boolean;
  readonly stageLabel: string | null;
  readonly progress: { done: number; total: number } | null;
  readonly error: string | null;
  readonly preview: ScenarioPreviewItem[] | null;
  readonly textProvenance: StudioTextAiProvenance | null;
  readonly onGenerate: () => void;
  readonly onGenerateImages: (request?: StudioScenarioImageGenerationRequest, onStarted?: () => void) => void;
  readonly onChangeScene: (index: number, patch: Partial<ScenarioPreviewItem>) => void;
  readonly onRemoveScene: (index: number) => void;
  readonly onRegenerateScene: (index: number) => void;
  readonly regeneratingIndex: number | null;
  readonly onCancel: () => void;
  readonly onApply: () => boolean | void;
  readonly onDiscard: () => void;
}

function uid(prefix: string): string {
  return `${prefix}-${createSecureRandomUuid(
    `이 브라우저에서는 안전한 ${prefix} ID를 만들 수 없어요.`,
  )}`;
}

function stripDirectorDirective(prompt: string): string {
  return prompt
    .split("\n")
    .filter((line) => !line.trim().startsWith("AI 코믹 디렉터 제작 방향:"))
    .join("\n")
    .trim();
}

function selectedCandidate(item: ScenarioPreviewItem | undefined): ScenarioImageCandidate | null {
  if (!item) return null;
  const candidates = scenarioImageCandidates(item);
  return candidates.find((candidate) => candidate.id === item.selectedImageCandidateId)
    ?? candidates.find((candidate) => candidate.imageDataUrl === item.imageDataUrl)
    ?? candidates.at(-1)
    ?? null;
}

function StageThumbnail({ item }: { readonly item: ScenarioPreviewItem }): ReactElement {
  return item.imageDataUrl
    ? <img src={item.imageDataUrl} alt="" className="size-full object-cover" />
    : <div className="grid size-full place-items-center text-fg-3"><ImagePlus size={20} aria-hidden /></div>;
}

export function StudioAiComicDirectorPanel(props: StudioAiComicDirectorPanelProps): ReactElement | null {
  const actorId = useApp(state => state.userId);
  const authGeneration = useApp(state => state.authGeneration);
  return <DirectorReviewSession key={JSON.stringify([props.sessionId, props.comicContext?.deviceSession, actorId, authGeneration, window.location.pathname + window.location.search])} {...props} />;
}

function DirectorReviewSession({
  open,
  onClose,
  textConfigured,
  imageConfigured,
  aiSettings,
  sessionId, comicContext,
  baseDocumentRevision = null,
  currentDocumentRevision = null,
  sessionApiClient,
  imageReferenceDocument,
  imageReferenceAssetOptions,
  imageReferencesLoading,
  imageReferenceMissingCount,
  onImageReferenceDocumentChange,
  storyText,
  onStoryTextChange,
  sceneCountHint,
  onSceneCountHintChange,
  applyTarget,
  onApplyTargetChange,
  busy: generationBusy,
  stageLabel,
  progress,
  error,
  preview,
  onGenerate,
  onGenerateImages,
  onChangeScene,
  onRemoveScene,
  onRegenerateScene,
  regeneratingIndex,
  onCancel,
  onApply,
  onDiscard,
}: StudioAiComicDirectorPanelProps): ReactElement | null {
  const items = useMemo(() => preview ?? [], [preview]);
  const dialogRef = useRef<HTMLDivElement>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const [stage, setStage] = useState<StudioAiComicDirectorStage>(() => {
    if (
      generationBusy ||
      items.some(item => item.imageDataUrl || scenarioImageCandidates(item).length || item.imageError)
    ) {
      return "production";
    }
    return items.length ? "direction" : "brief";
  });
  const [manualIndexes, setSelectedIndexes] = useState<number[] | null>(() => comicContext?.generationIndexes ? [...comicContext.generationIndexes] : null);
  // 개인 이미지 키가 없어도 서버 무료 이미지 AI가 준비돼 있으면 장면 이미지는 그 경로로 그린다(호스트가 경로를 고른다).
  const serverFreeImage = useStudioServerFreeImageStatus();
  const imageReady = imageConfigured || serverFreeImage?.configured === true;
  const missingIndexes = useMemo(() => inspectStudioScenarioImageGeneration(items).indexes, [items]);
  const selectedIndexes = manualIndexes?.filter(index => index < items.length) ?? missingIndexes;
  const request = reviewedScenarioGenerationRequest(items, selectedIndexes);
  const generation = inspectStudioScenarioImageGeneration(items, request);
  const [activeIndex, setActiveIndex] = useState(0);
  const [previousCutAnchorEnabled, setPreviousCutAnchorEnabled] = useState(false);
  const [directions, setDirections] = useState<Record<number, DirectorDirection>>({});
  const [maskDataUrl, setMaskDataUrl] = useState("");
  const [repairTarget, setRepairTarget] = useState<StudioAiComicRepairTarget>("hands");
  const [repairPrompt, setRepairPrompt] = useState("선택 영역만 자연스럽게 고치고, 나머지 그림과 구도·화풍은 그대로 둬요.");
  const [mediaBusy, setMediaBusy] = useState<"quality" | "repair" | "extend" | "layers" | "bible" | null>(null);
  const [mediaMessage, setMediaMessage] = useState<string | null>(null);
  const repairAbortRef = useRef<AbortController | null>(null);
  const mediaInputs = { items, referenceSignature: scenarioImageReferenceSignature(imageReferenceDocument.references) };
  const mediaInputsRef = useRef(mediaInputs);
  mediaInputsRef.current = mediaInputs;
  useEffect(() => () => { repairAbortRef.current?.abort(); repairAbortRef.current = null; }, [open]);
  const [localJobs, setLocalJobs] = useState<StudioAiComicDirectorJob[]>([]);
  const { session, setSession, reviewFailed, reviewBlocked, retryReview } = useStudioDirectorReviewSession({
    open, sessionId, comicContext, baseDocumentRevision, storyText, items, stage, busy: generationBusy, jobs: localJobs, imageReferences: imageReferenceDocument,
  });
  const busy = generationBusy || reviewBlocked;
  const bt = useBilingual("StudioAiComicDirectorPanel");
  const isNumberedScript = useMemo(() => storyText.length <= STORY_TEXT_MAX
    && parseStudioComicScript(storyText).kind !== "plain", [storyText]);
  const canStartScenario = !busy && mediaBusy === null && Boolean(storyText.trim());
  const canPrepareScenario = canStartScenario && !session.cover
    && storyText.length <= STORY_TEXT_MAX && (textConfigured || isNumberedScript);
  const operationIdRef = useRef(uid("apply"));
  const applyPendingRef = useRef(false);
  const [applyRejected, setApplyRejected] = useState(false);
  const api = useMemo(
    () => sessionApiClient ?? (sessionId ? createStudioAiComicDirectorApiClient() : null),
    [sessionApiClient, sessionId],
  );
  const canon = useStudioCharacterCanon();
  const preRenderPlan = evaluateComicDirectorPreRenderPlan({
    items, selectedIndexes, canonSheets: canon.sheets, referenceSignature: mediaInputs.referenceSignature,
    referencesLoading: imageReferencesLoading, missingReferenceCount: imageReferenceMissingCount,
    referenceCount: imageReferenceDocument.references.length, referenceLimit: STUDIO_AI_IMAGE_REFERENCE_PROVIDER_SAFE_MAX,
  });
  const { applyCanonToSelected, autoBindMatchedCanon, error: canonApplicationError } = useStudioDirectorCanonApplication({
    busy, items, selectedIndexes, matchedBindings: preRenderPlan.unboundMatchedCanons,
    sessionId, sessionTitle: session.title, storyText, onChangeScene,
    recordUsage: canon.recordUsage,
    onApplied: () => setSession((current) => updateStudioAiComicDirectorSession(current, { scenes: items, approval: null })),
  });

  useEffect(() => {
    setActiveIndex((current) => Math.min(Math.max(0, current), Math.max(0, items.length - 1)));
  }, [items]);

  useEffect(() => {
    if (!open) return;
    returnFocusRef.current = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;
    const frame = requestAnimationFrame(() => {
      const dialog = dialogRef.current;
      if (!dialog) return;
      returnFocusRef.current = document.activeElement instanceof HTMLElement
        ? document.activeElement
        : returnFocusRef.current;
    });
    return () => cancelAnimationFrame(frame);
  }, [open]);

  const dismissDirector = useEffectEvent(onClose);
  useEffect(() => {
    if (!open || !dialogRef.current || typeof document === "undefined") return;
    return activateStudioModalSheet({
      dialog: dialogRef.current,
      document,
      root: document.body,
      onDismiss: dismissDirector,
      returnFocus: returnFocusRef.current,
      initialFocus: dialogRef.current.querySelector<HTMLElement>("[data-autofocus]"),
    });
  }, [open]);

  if (!open || typeof document === "undefined") return null;

  const referenceBlocked =
    imageReferenceMissingCount > 0 || (imageReferenceDocument.references.length > 0 && imageReferencesLoading)
    || imageReferenceDocument.references.length > STUDIO_AI_IMAGE_REFERENCE_PROVIDER_SAFE_MAX;
  const activeItem = items[activeIndex];
  const activeCandidate = selectedCandidate(activeItem);
  const repairCapabilities = inspectStudioAiComicRepairCapabilities(aiSettings);
  // 개인 키 편집 경로가 없으면 서버 무료 이미지 AI(klein 참조 편집)로 칠한 영역만 다시 그린다.
  const freeRepair = !repairCapabilities.maskEdit && serverFreeImage?.configured && serverFreeImage.references?.configured ? serverFreeImage.references : null;
  const maskRepairReady = repairCapabilities.maskEdit || freeRepair !== null;
  const selected = new Set(selectedIndexes);
  const applyDiff = createStudioAiComicApplyDiff({
    session: { ...session, storyText, scenes: items, jobs: localJobs },
    target: applyTarget,
    operationId: operationIdRef.current,
  });
  const revisionConflict = Boolean(
    baseDocumentRevision
    && currentDocumentRevision
    && baseDocumentRevision !== currentDocumentRevision,
  );

  const mutateLocalSession = (patch: Partial<Omit<StudioAiComicDirectorSessionDocument, "version" | "id" | "revision">>) => {
    setSession((current) => updateStudioAiComicDirectorSession(current, patch));
  };

  const publishBible = async () => {
    if (!api || !sessionId || busy || mediaBusy) return;
    const scope = captureStudioComicAuthScope();
    const issued = session;
    setMediaBusy("bible");
    try {
      const result = await api.publishVisualBibleRevision(sessionId, issued.visualBible, api.knownSessionRevision(sessionId) ?? issued.revision);
      if (!studioComicAuthScopeIsCurrent(scope)) return;
      if (result.ok) setSession(current => current.visualBible === issued.visualBible ? { ...current, revision: result.data.session.revision, visualBible: result.data.bible, approval: null } : current);
      setMediaMessage(result.ok ? `작품 바이블 revision ${result.data.bible.revision} 저장 완료` : result.message);
    } finally { setMediaBusy(null); }
  };

  const persistJob = async (input: {
    readonly operationId: string;
    readonly kind: StudioAiComicDirectorJob["kind"];
    readonly progressTotal: number;
    readonly payload?: Readonly<Record<string, unknown>>;
  }): Promise<StudioAiComicDirectorJob | null> => {
    if (!api || !sessionId) return null;
    const result = await api.createJob(sessionId, input);
    if (!result.ok) {
      setMediaMessage(result.message);
      return null;
    }
    setLocalJobs((current) => [result.data, ...current.filter((job) => job.id !== result.data.id)]);
    return result.data;
  };

  const finishJob = async (
    job: StudioAiComicDirectorJob | null,
    patch: Partial<StudioAiComicDirectorJob> & { readonly eventType?: string },
  ) => {
    if (!job || !api || !sessionId) return;
    const result = await api.updateJob(sessionId, job.id, patch);
    if (result.ok) {
      setLocalJobs((current) => current.map((candidate) => candidate.id === result.data.id ? result.data : candidate));
    }
  };

  const canGeneratePlaces = (indexes: readonly number[]) => {
    const blocked = indexes.some(index => {
      const snapshot = items[index]?.worldPlaceSnapshot;
      if (!snapshot) return false;
      if (reviewBlocked) return true;
      const entry = session.visualBible.entries.find((item) => item.id === snapshot.placeId && item.kind === "location");
      return entry?.rightsStatus !== "allowed" || entry?.canSendToExternalProvider !== true;
    });
    if (blocked) setMediaMessage("컷 연출에서 장소 사용 권한을 확인하거나 장소 연결을 해제해 주세요.");
    return !blocked;
  };
  const generateSelected = () => {
    if (!generation.requestedCount || !generation.withinLimit || busy || mediaBusy !== null || !imageReady || referenceBlocked || preRenderPlan.blockCount > 0 || !canGeneratePlaces(generation.indexes)) return;
    if (previousCutAnchorEnabled && previousCutAnchor?.reference) {
      onImageReferenceDocumentChange(appendPreviousCutAnchorToDocument(imageReferenceDocument, previousCutAnchor));
    }
    const payload = { ...request, indexes: generation.indexes };
    onGenerateImages(payload, () => {
      setStage("production");
      void persistJob({
        operationId: uid("generation"), kind: "generation",
        progressTotal: generation.requestedCount, payload,
      });
    });
  };

  const updateDirection = (index: number, direction: DirectorDirection) => {
    const item = items[index];
    if (!item) return;
    setDirections((current) => ({ ...current, [index]: direction }));
    onChangeScene(index, {
      imagePrompt: [stripDirectorDirective(item.imagePrompt), DIRECTIONS[direction].directive]
        .filter(Boolean)
        .join("\n"),
      approvedImageCandidateId: undefined,
      approvalRevision: undefined,
    });
    mutateLocalSession({ scenes: items, approval: null });
  };

  const previousCutAnchor = resolvePreviousCutVisualAnchor(items, activeIndex);

  const chooseCandidate = (candidateId: string) => {
    if (!activeItem) return;
    const next = selectScenarioImageCandidate(activeItem, candidateId);
    // 마스크는 칠한 후보의 그림에 맞춘 것이다. 다른 후보로 바꾸면 비워서 그 후보에 잘못 쓰이지 않게 한다.
    setMaskDataUrl("");
    onChangeScene(activeIndex, {
      imageCandidates: next.imageCandidates,
      selectedImageCandidateId: next.selectedImageCandidateId,
      imageDataUrl: next.imageDataUrl,
      imageProvenance: next.imageProvenance,
      approvedImageCandidateId: undefined,
      approvalRevision: undefined,
      layerManifest: next.layerManifest,
      qualityReport: next.qualityReport,
    });
    mutateLocalSession({ scenes: items, approval: null });
  };

  const resolveLockedSceneIndex = (preferredIndex: number, candidateId: string, sourceUrl: string): number => {
    const current = mediaInputsRef.current.items;
    const containsSource = (scene: ScenarioPreviewItem) => scenarioImageCandidates(scene)
      .some((candidate) => candidate.id === candidateId && candidate.imageDataUrl === sourceUrl);
    const preferred = current[preferredIndex];
    if (preferred && containsSource(preferred)) return preferredIndex;
    if (candidateId.startsWith("legacy-")) return -1;
    const resolved = current.findIndex(containsSource);
    return resolved >= 0 && current.findLastIndex(containsSource) === resolved ? resolved : -1;
  };

  const analyzeCandidate = async () => {
    if (!activeItem || !activeCandidate || mediaBusy !== null) return;
    const [targetIdx, targetCandidateId, sourceUrl] = [activeIndex, activeCandidate.id, activeCandidate.imageDataUrl];
    setMediaBusy("quality");
    setMediaMessage(null);
    const operationId = uid("quality");
    const job = await persistJob({ operationId, kind: "quality", progressTotal: 1, payload: { panelIndex: targetIdx, candidateId: targetCandidateId } });
    try {
      const report = await analyzeStudioAiComicCandidate(sourceUrl);
      const resolvedIdx = resolveLockedSceneIndex(targetIdx, targetCandidateId, sourceUrl);
      const resolvedItem = resolvedIdx >= 0 ? mediaInputsRef.current.items[resolvedIdx] : undefined;
      if (!resolvedItem) return;
      const candidates = scenarioImageCandidates(resolvedItem).map((c) => (c.id === targetCandidateId ? { ...c, qualityReport: report } : c));
      onChangeScene(resolvedIdx, {
        imageCandidates: candidates,
        ...(selectedCandidate(resolvedItem)?.id === targetCandidateId ? { qualityReport: report } : {}),
      });
      setMediaMessage(`픽셀 품질 분석 완료 · ${report.width}×${report.height}px · 확인 ${report.findings.filter((f) => f.severity === "review").length}개`);
      void api?.createArtifact(sessionId ?? "", { panelId: String(resolvedIdx), parentArtifactId: targetCandidateId, kind: "quality-report", payload: report });
      await finishJob(job, { status: "succeeded", progressDone: 1, progressTotal: 1, result: report as unknown as Record<string, unknown>, eventType: "quality.completed" });
    } catch (qualityError) {
      const message = qualityError instanceof Error ? qualityError.message : r5CreatorStatusText("r5cat1.creator.aiComicDirector.qualityFailed", "후보 품질을 분석하지 못했어요.");
      setMediaMessage(message);
      await finishJob(job, { status: "failed", error: message, eventType: "quality.failed" });
    } finally {
      setMediaBusy(null);
    }
  };

  // mode "extend": 무료 이미지 AI로 후보를 컷 비율에 맞게 넓힌다(마스크 없이, 새 후보로 추가).
  const repairCandidate = async (mode: "repair" | "extend" = "repair") => {
    // 장면 생성 중에는 호스트가 컷 변경을 버리므로 결과를 잃지 않게 시작하지 않는다.
    if (!activeItem || !activeCandidate || !maskRepairReady || (mode === "repair" ? !maskDataUrl : !freeRepair) || mediaBusy !== null || busy || regeneratingIndex !== null) return;
    const [targetIdx, targetCandidateId, sourceUrl, targetAspect] = [activeIndex, activeCandidate.id, activeCandidate.imageDataUrl, activeItem.frame.width / Math.max(1, activeItem.frame.height)];
    const initialInputs = scenarioImageInputFingerprint(activeItem, mediaInputs.referenceSignature);
    const sourceFingerprint = activeCandidate.inputFingerprint;
    const controller = new AbortController();
    repairAbortRef.current = controller;
    setMediaBusy(mode);
    setMediaMessage(null);
    const operationId = uid("repair");
    let job: StudioAiComicDirectorJob | null = null;
    try {
      // 넓히기는 넓힐 곳이 있는지 먼저 확인해, 할 일이 없으면 작업 기록을 남기지 않는다.
      const extendModule = mode === "extend" ? await import("./studio-ai-free-image-extend") : null;
      const extendCheck = extendModule ? await extendModule.checkStudioFreeExtend({ sourceImageDataUrl: sourceUrl, targetAspect }) : null;
      if (extendCheck && !extendCheck.ok) { setMediaMessage(extendCheck.error); return; }
      job = await persistJob({ operationId, kind: "repair", progressTotal: 1, payload: { panelIndex: targetIdx, candidateId: targetCandidateId, target: mode === "extend" ? "outpaint" : repairTarget } });
      const repairInput = { sourceImageDataUrl: sourceUrl, maskDataUrl, prompt: repairPrompt, target: repairTarget, parentCandidateId: targetCandidateId, signal: controller.signal };
      const result = controller.signal.aborted ? null : extendModule && freeRepair
        ? await extendModule.extendStudioAiComicImageWithFreeImage({ sourceImageDataUrl: sourceUrl, targetAspect, parentCandidateId: targetCandidateId, referenceMaxEdge: freeRepair.maxEdge, referenceModel: freeRepair.model, signal: controller.signal })
        : repairCapabilities.maskEdit && aiSettings
        ? await repairStudioAiComicImageRegion({ settings: aiSettings, ...repairInput })
        : freeRepair ? await (await import("./studio-ai-free-image-repair")).repairStudioAiComicImageRegionWithFreeImage({ ...repairInput, referenceMaxEdge: freeRepair.maxEdge, referenceModel: freeRepair.model }) : null;
      if (!result || controller.signal.aborted) {
        setMediaMessage(mode === "extend" ? "컷 비율 넓히기를 취소했어요." : "선택 영역 수리를 취소했어요.");
        await finishJob(job, { status: "cancelled", eventType: "repair.cancelled" });
        return;
      }
      if (!result.ok) {
        setMediaMessage(result.error);
        await finishJob(job, { status: "failed", error: result.error, eventType: "repair.failed" });
        return;
      }
      const resolvedIdx = resolveLockedSceneIndex(targetIdx, targetCandidateId, sourceUrl);
    const { items: latestItems, referenceSignature } = mediaInputsRef.current;
    const resolvedItem = latestItems[resolvedIdx];
    if (!resolvedItem) { await finishJob(job, { status: "cancelled", eventType: "repair.cancelled" }); return; }
    const appended = appendScenarioImageCandidate(resolvedItem, {
      id: operationId, imageDataUrl: result.data.imageDataUrl, inputFingerprint: sourceFingerprint,
      createdAt: result.data.repair.createdAt, ...(result.data.imageProvenance ? { imageProvenance: result.data.imageProvenance } : {}),
    });
    const candidates = (appended.imageCandidates ?? []).map((c) => (c.id === operationId ? { ...c, repair: result.data.repair } : c));
    const selectRepair = selectedCandidate(resolvedItem)?.id === targetCandidateId &&
      scenarioImageInputFingerprint(resolvedItem, referenceSignature) === initialInputs;
    onChangeScene(resolvedIdx, {
      imageCandidates: candidates,
      ...(selectRepair ? { selectedImageCandidateId: operationId, imageDataUrl: result.data.imageDataUrl, ...(result.data.imageProvenance ? { imageProvenance: result.data.imageProvenance } : {}), imageError: undefined, approvedImageCandidateId: undefined, approvalRevision: undefined, layerManifest: undefined, qualityReport: undefined } : {}),
    });
    setMediaMessage(mode === "extend" ? "컷 비율에 맞게 넓힌 결과를 새 후보로 추가했어요." : `${REPAIR_TARGETS.find((t) => t.id === repairTarget)?.label ?? "선택 영역"} 수리 결과를 새 후보로 추가했어요.`);
    void api?.createArtifact(sessionId ?? "", { panelId: String(resolvedIdx), parentArtifactId: targetCandidateId, kind: "repair", payload: result.data.repair });
    await finishJob(job, { status: "succeeded", progressDone: 1, progressTotal: 1, result: { candidateId: operationId }, eventType: "repair.completed" });
    } catch (error) {
      const message = error instanceof Error ? error.message : r5CreatorStatusText("r5cat1.creator.aiComicDirector.repairFailed", "선택 영역을 수리하지 못했어요.");
      setMediaMessage(message);
      await finishJob(job, { status: "failed", error: message, eventType: "repair.failed" });
    } finally {
      if (repairAbortRef.current === controller) repairAbortRef.current = null;
      setMediaBusy(null);
    }
  };

  const decomposeCandidate = async () => {
    if (!activeItem || !activeCandidate || mediaBusy !== null) return;
    const [targetIdx, targetCandidateId, sourceUrl] = [activeIndex, activeCandidate.id, activeCandidate.imageDataUrl];
    setMediaBusy("layers"); setMediaMessage(null);
    const operationId = uid("decomposition");
    const job = await persistJob({ operationId, kind: "decomposition", progressTotal: 1, payload: { panelIndex: targetIdx, candidateId: targetCandidateId } });
    try {
      const manifest = maskDataUrl ? await decomposeStudioAiComicCandidate({ sourceImageDataUrl: sourceUrl, maskDataUrl, sourceCandidateId: targetCandidateId }) : singleLayerStudioAiComicManifest(targetCandidateId, sourceUrl);
      const resolvedIdx = resolveLockedSceneIndex(targetIdx, targetCandidateId, sourceUrl);
      const resolvedItem = resolvedIdx >= 0 ? mediaInputsRef.current.items[resolvedIdx] : undefined;
      if (!resolvedItem) return;
      const candidates = scenarioImageCandidates(resolvedItem).map((c) => (c.id === targetCandidateId ? { ...c, layerManifest: manifest } : c));
      onChangeScene(resolvedIdx, { imageCandidates: candidates, ...(selectedCandidate(resolvedItem)?.id === targetCandidateId ? { layerManifest: manifest } : {}) });
      setMediaMessage(manifest.editable ? "검토한 마스크로 전경과 배경을 실제 PNG 레이어로 분리했어요." : manifest.limitation ?? "단일 장면 레이어로 유지해요.");
      void api?.createArtifact(sessionId ?? "", { panelId: String(resolvedIdx), parentArtifactId: targetCandidateId, kind: "layer-manifest", payload: { method: manifest.method, editable: manifest.editable, layers: manifest.layers.map((l) => ({ id: l.id, name: l.name, role: l.role })) } });
      await finishJob(job, { status: "succeeded", progressDone: 1, progressTotal: 1, result: { method: manifest.method, layerCount: manifest.layers.length }, eventType: "decomposition.completed" });
    } catch (layerError) {
      const message = layerError instanceof Error ? layerError.message : r5CreatorStatusText("r5cat1.creator.aiComicDirector.layerSplitFailed", "레이어를 분리하지 못했어요.");
      setMediaMessage(message);
      await finishJob(job, { status: "failed", error: message, eventType: "decomposition.failed" });
    } finally { setMediaBusy(null); }
  };

  const approveAndApply = async () => {
    if (busy || reviewFailed || revisionConflict || applyPendingRef.current) return;
    const storageKey = `toonspectrum:studio-ai-comic-director:apply:${applyDiff.operationId}`;
    if (sessionStorage.getItem(storageKey)) {
      setMediaMessage("같은 적용 작업은 이미 실행했어요. 중복 추가를 막았어요.");
      return;
    }
    applyPendingRef.current = true;
    try {
      let approvedSession = session;
      if (api && sessionId && !applyDiff.approved) {
        const result = await api.createApproval(sessionId, session.revision, applyDiff.candidateDigest);
        if (!result.ok) {
          setMediaMessage(result.message);
          return;
        }
        approvedSession = { ...session, approval: result.data };
        setSession(approvedSession);
      }
      if (onApply() === false) {
        setApplyRejected(true);
        return;
      }
      sessionStorage.setItem(storageKey, new Date().toISOString());
      setApplyRejected(false);
      mutateLocalSession({ status: "applied", stage: "finish", approval: approvedSession.approval });
    } finally {
      applyPendingRef.current = false;
    }
  };

  const modal = (
    <div className="fixed inset-0 z-[90] bg-[oklch(0.08_0.01_70/0.82)] p-2 text-fg backdrop-blur-sm sm:p-4">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "AI 코믹 디렉터")}
        tabIndex={-1}
        className="mx-auto grid h-full w-full max-w-[96rem] grid-rows-[auto_minmax(0,1fr)_auto] overflow-hidden rounded-2xl border border-line bg-canvas shadow-2xl"
      >
        <header className="flex min-h-16 flex-wrap items-center gap-2 border-b border-line bg-panel px-3 py-2 sm:px-4">
          <span className="grid size-9 place-items-center rounded-xl bg-accent text-on-accent"><Clapperboard size={17} aria-hidden /></span>
          <div className="min-w-0">
            <h2 className="text-sm font-bold">{translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "AI 코믹 디렉터")}</h2>
            <p className="text-xs text-fg-3">{translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "이야기, 기준 → 컷 연출 → 제작, 수리 → 마감, 추가")}</p>
          </div>
          {sessionId || comicContext ? <span className="rounded-full border border-good/35 bg-good/10 px-2 py-1 text-xs font-semibold text-good">{translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "세션 자동 저장")}</span> : null}
          <button type="button" onClick={onClose} aria-label={translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "닫기")} title={translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "닫기 (Esc)")} className={cn("ml-auto grid size-11 place-items-center rounded-lg border border-line bg-card text-fg-3 hover:bg-raised hover:text-fg", STUDIO_FOCUS_RING)}><X size={16} aria-hidden /></button>
        </header>
        {reviewFailed && <div className="flex flex-wrap items-center gap-2 border-b border-line px-4">
          <p role="alert" className="text-sm">{creatorSub2StatusText("studio.creatorSub2.status.router.aiDirector.reviewSaveFailed", "검수 변경을 저장하지 못했어요. 대본 탭에서 최신 저장본을 확인해 주세요.")}</p>
          <button type="button" className={cn("min-h-11 rounded-lg border border-line px-3 text-sm", STUDIO_FOCUS_RING)}
            onClick={retryReview}>{creatorSub2StatusText("studio.creatorSub2.status.router.aiDirector.retryDeviceSave", "이 기기에 다시 저장")}</button>
        </div>}

        <div className="grid min-h-0 md:grid-cols-[12.5rem_minmax(0,1fr)]">
          <nav aria-label={translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "AI 코믹 디렉터 제작 단계")} className="overflow-x-auto border-b border-line bg-panel p-2 md:overflow-y-auto md:border-b-0 md:border-r">
            <ol className="grid min-w-[35rem] grid-cols-4 gap-1 md:min-w-0 md:grid-cols-1">
              {STAGES.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    data-autofocus={item.id === stage ? "true" : undefined}
                    aria-current={item.id === stage ? "step" : undefined}
                    onClick={() => setStage(item.id)}
                    className={cn(
                      "flex min-h-14 w-full items-center gap-2 rounded-xl border px-2.5 text-left",
                      STUDIO_EASE,
                      STUDIO_FOCUS_RING,
                      item.id === stage
                        ? "border-accent/45 bg-accent-soft text-fg"
                        : "border-transparent text-fg-3 hover:bg-card hover:text-fg",
                    )}
                  >
                    <span className={cn("font-mono text-sm font-bold", item.id === stage ? "text-accent" : "text-fg-3")}>{item.number}</span>
                    <span><strong className="block text-xs">{item.label}</strong><span className="hidden text-xs text-fg-3 md:block">{item.description}</span></span>
                  </button>
                </li>
              ))}
            </ol>
          </nav>

          <div className="min-h-0 overflow-y-auto px-3 py-3 [scroll-padding-block:5rem] sm:px-5 sm:py-4">
            {reviewBlocked && !reviewFailed && <p role="status">{creatorSub2StatusText("studio.creatorSub2.status.router.aiDirector.deviceLoading", "대본을 여는 중…")}</p>}
            {session.cover && items[0] && <StudioComicCoverActions key={session.id} session={session} scene={items[0]} referenceSignature={mediaInputs.referenceSignature} disabled={busy || reviewFailed || mediaBusy !== null} onChange={patch => onChangeScene(0, patch)} />}
            {storyText.length > STORY_TEXT_MAX && <p role="alert">{creatorSub2StatusText("studio.creatorSub2.status.router.aiDirector.storyTooLong", "이야기는 12,000자까지 구성할 수 있어요. 원문을 줄인 뒤 다시 시도해 주세요.")}</p>}
            {stage === "brief" ? (
              <div className="mx-auto max-w-5xl space-y-4">
                <section className="border-b border-line pb-4">
                  <div className="mb-2 flex items-start justify-between gap-2"><div><h3 className="text-sm font-bold">{translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "이야기와 제작 기준")}</h3><p className="text-xs text-fg-3">{translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "이미지 비용이 발생하기 전에 대본과 반복 기준을 정해요.")}</p></div><span className="rounded-full border border-line bg-card px-2 py-1 text-xs text-fg-3">{translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "이미지 생성 없음")}</span></div>
                  <label className="block text-xs font-semibold text-fg-2" htmlFor="comic-director-story">{translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "이야기 또는 회차 대본")}</label>
                  <textarea id="comic-director-story" value={storyText} onChange={(event) => onStoryTextChange(event.target.value)} disabled={busy} rows={8} className="mt-1 w-full resize-y rounded-xl border border-line bg-card px-3 py-2 text-sm leading-relaxed outline-none focus:border-accent disabled:opacity-60" />
                  <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-fg-3">
                    <span className="mr-auto">{storyText.length.toLocaleString("ko-KR")} / {STORY_TEXT_MAX.toLocaleString("ko-KR")}{translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "자")}</span>
                    {!isNumberedScript && <label className="flex items-center gap-1.5">{translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "컷 수")}
                      <select value={sceneCountHint ?? ""} onChange={(event) => onSceneCountHintChange(event.target.value ? Number(event.target.value) : undefined)} disabled={busy} className="min-h-11 rounded-lg border border-line bg-card px-2">
                        <option value="">{translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "자동")}</option>
                        {Array.from({ length: 9 }, (_, index) => index + 2).map((count) => <option key={count} value={count}>{count}{translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "컷")}</option>)}
                      </select>
                    </label>}
                    <button type="button" onClick={onGenerate} disabled={!canPrepareScenario} className="min-h-11 rounded-lg bg-accent px-4 text-xs font-bold text-on-accent disabled:opacity-45">
                      <Compass size={13} className="mr-1 inline" aria-hidden />
                      {isNumberedScript ? bt("번호 원고 가져오기", "Import numbered script") : translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "컷 구성 만들기")}
                    </button>
                  </div>
                </section>
                <section>
                  <h3 className="text-xs font-bold">{translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "작품 바이블 · AI 이미지 참조 팩")}</h3>
                  <p className="mb-2 text-xs text-fg-3">{translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "캐릭터 정체성, 구도·연출, 화풍 참조를 역할별로 버전 관리해요.")}</p>
                  <StudioAiImageReferencePackEditor document={imageReferenceDocument} assetOptions={imageReferenceAssetOptions} loading={imageReferencesLoading} disabled={busy} onChange={(next) => { onImageReferenceDocumentChange(next); mutateLocalSession({ approval: null }); }} />
                  {imageReferenceMissingCount > 0 ? <p role="alert" className="mt-2 rounded-lg border border-bad/30 bg-bad/10 p-2 text-xs text-bad">{translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "참조 소재 ")}{imageReferenceMissingCount}{translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "개를 찾을 수 없어요.")}</p> : null}
                  {sessionId && api ? <button type="button" disabled={busy || mediaBusy !== null} onClick={() => void publishBible()} className="mt-2 min-h-11 rounded-lg border border-line bg-card px-3 text-xs font-semibold hover:bg-raised">{translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "현재 작품 바이블 revision 저장")}</button> : null}
                </section>
              </div>
            ) : null}

            {stage === "direction" ? (
              <div className="mx-auto max-w-6xl">
                <StudioDirectorCutSelectionHeader total={items.length} selected={selectedIndexes.length} missing={missingIndexes.length} busy={busy} onMissing={() => setSelectedIndexes(null)} onAll={() => setSelectedIndexes(items.map((_, index) => index))} onClear={() => setSelectedIndexes([])} />
                {!items.length ? <div className="rounded-xl border border-dashed border-line p-8 text-center"><p className="text-sm font-semibold">{translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "아직 컷 구성이 없어요.")}</p><button type="button" onClick={() => setStage("brief")} className="mt-3 min-h-11 rounded-lg bg-accent px-4 text-xs font-bold text-on-accent">{translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "이야기 입력으로 이동")}</button></div> : (
                  <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_23rem]">
                    <ul aria-label={translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "컷 구성")} className="grid gap-2 sm:grid-cols-2">
                      {items.map((item, index) => (
                        <li key={index} className={cn("rounded-xl border bg-card p-2", activeIndex === index ? "border-accent" : "border-line")}>
                          <div className="flex gap-2"><label className="grid size-11 shrink-0 place-items-center rounded-lg border border-line bg-panel"><span className="sr-only">{translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "컷 ")}{index + 1} {translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "제작 선택")}</span><input type="checkbox" checked={selected.has(index)} onChange={() => setSelectedIndexes(selected.has(index) ? selectedIndexes.filter(value => value !== index) : [...selectedIndexes, index].sort((left, right) => left - right))} disabled={busy} className="size-4 accent-accent" /></label><button type="button" onClick={() => setActiveIndex(index)} className={cn("min-h-11 min-w-0 flex-1 rounded-lg text-left", STUDIO_FOCUS_RING)}><strong className="block truncate text-xs">{translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "컷 ")}{index + 1} · {item.summary}</strong><span className="block truncate text-xs text-fg-3">{SCENARIO_BEAT_LABELS[item.beatType]} {translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "· 대사 ")}{item.bubbles.length}{translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "개")}</span></button><div className="h-16 w-20 shrink-0 overflow-hidden rounded-lg bg-raised"><StageThumbnail item={item} /></div></div>
                          <label className="mt-2 block text-xs font-semibold text-fg-3">{translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "제작 방향")}<select aria-label={formatI18nTemplate(translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "{v0}번 장면 제작 방향"), { v0: String(index + 1) })} value={directions[index] ?? translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "en", "faithful")} onChange={(event) => updateDirection(index, event.target.value as DirectorDirection)} disabled={busy} className="mt-1 min-h-11 w-full rounded-lg border border-line bg-panel px-2 text-xs text-fg">{Object.entries(DIRECTIONS).map(([id, meta]) => <option key={id} value={id}>{meta.label}</option>)}</select></label>
                        </li>
                      ))}
                    </ul>
                    {activeItem ? <aside className="rounded-xl border border-line bg-panel p-3"><h3 className="text-xs font-bold">{translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "컷 ")}{activeIndex + 1} {translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "연출")}</h3><label className="mt-2 block text-xs font-semibold text-fg-3">{translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "비트 역할")}<select value={activeItem.beatType} onChange={(event) => onChangeScene(activeIndex, { beatType: event.target.value as ScenarioBeatType })} disabled={busy} className="mt-1 min-h-11 w-full rounded-lg border border-line bg-card px-2 text-xs">{SCENARIO_BEAT_TYPES.map((beat) => <option key={beat} value={beat}>{SCENARIO_BEAT_LABELS[beat]}</option>)}</select></label><label className="mt-2 block text-xs font-semibold text-fg-3">{translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "장면 요약")}<textarea value={activeItem.summary} onChange={(event) => onChangeScene(activeIndex, { summary: event.target.value.slice(0, 240) })} disabled={busy} rows={2} className="mt-1 w-full rounded-lg border border-line bg-card p-2 text-xs" /></label><label className="mt-2 block text-xs font-semibold text-fg-3">{translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "그림 프롬프트")}<textarea aria-label={formatI18nTemplate(translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "{v0}번 장면 그림 프롬프트"), { v0: String(activeIndex + 1) })} value={activeItem.imagePrompt} onChange={(event) => onChangeScene(activeIndex, { imagePrompt: event.target.value.slice(0, 4_000), approvedImageCandidateId: undefined, approvalRevision: undefined })} disabled={busy} rows={6} className="mt-1 w-full rounded-lg border border-line bg-card p-2 text-xs leading-relaxed" /></label><label className="mt-2 block text-xs font-semibold text-fg-3">{translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "대사·지문")}<textarea value={activeItem.dialogue} onChange={(event) => onChangeScene(activeIndex, { dialogue: event.target.value.slice(0, 4_000) })} disabled={busy} rows={4} className="mt-1 w-full rounded-lg border border-line bg-card p-2 text-xs" /></label><details className="mt-2 rounded-lg border border-line bg-card p-2"><summary className="min-h-11 cursor-pointer text-xs font-semibold">{translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "연속성 기준")}</summary><StudioContinuityMetadataEditor value={activeItem.continuity ?? {}} onChange={(continuity) => onChangeScene(activeIndex, { continuity, approvedImageCandidateId: undefined, approvalRevision: undefined })} disabled={busy} compact /></details><button type="button" onClick={() => onRemoveScene(activeIndex)} disabled={busy || mediaBusy !== null || items.length <= 1} className="mt-2 min-h-11 rounded-lg border border-bad/30 bg-bad/10 px-3 text-xs text-bad disabled:opacity-45">{translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "이 컷 삭제")}</button></aside> : null}
                  </div>
                )}
                <StudioCharacterCanonDirectorSection
                  canon={canon}
                  selectedPanelCount={selectedIndexes.length}
                  onApplyCanon={applyCanonToSelected}
                  disabled={busy}
                />
                {canonApplicationError ? <p role="alert" className="mt-2 rounded-lg border border-line bg-card p-3 text-sm text-fg [word-break:keep-all]">{canonApplicationError}</p> : null}
                <StudioAiDirectorPlanGateBanner
                  report={preRenderPlan}
                  previousCutAnchor={previousCutAnchor}
                  previousCutAnchorEnabled={previousCutAnchorEnabled}
                  onTogglePreviousCutAnchor={setPreviousCutAnchorEnabled}
                  onAutoBindMatchedCanon={autoBindMatchedCanon}
                  busy={busy}
                />
                <StudioDirectorGenerationAction imageConfigured={imageReady} generation={generation} selected={selectedIndexes.length} blocked={!imageReady || referenceBlocked || preRenderPlan.blockCount > 0 || busy || mediaBusy !== null} onGenerate={generateSelected} />
              </div>
            ) : null}

            {stage === "production" ? (
              <div className="mx-auto max-w-6xl space-y-3">
                <div className="flex flex-wrap items-center gap-2"><div><h3 className="text-sm font-bold">{translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "후보를 만들고 사용할 결과 선택")}</h3><p className="text-xs text-fg-3">{translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "완료된 컷부터 검토하고, 틀린 영역만 수리하거나 레이어로 분리해요.")}</p></div>{busy ? <button type="button" onClick={onCancel} className="ml-auto min-h-11 rounded-lg border border-line bg-card px-3 text-xs font-semibold hover:bg-raised">{translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "취소")}</button> : null}</div>
                {busy ? <div role="status" aria-live="polite" className="flex items-center gap-2 rounded-xl border border-accent/30 bg-accent-soft p-3 text-xs"><Loader2 size={15} className="animate-spin motion-reduce:animate-none" aria-hidden />{stageLabel ?? translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "제작 중…")}{progress ? ` (${progress.done}/${progress.total})` : ""}</div> : null}
                <div className="grid gap-3 xl:grid-cols-[minmax(0,1fr)_25rem]">
                  <section><div className="mb-2 flex gap-1 overflow-x-auto pb-1">{items.map((item, index) => <button key={index} type="button" onClick={() => { setActiveIndex(index); setMaskDataUrl(""); }} className={cn("min-h-11 shrink-0 rounded-lg border px-3 text-xs", activeIndex === index ? "border-accent bg-accent-soft text-accent" : "border-line bg-card text-fg-3")}>{translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "컷 ")}{index + 1}{item.imageCandidates?.length ? ` · ${item.imageCandidates.length}` : ""}</button>)}</div>{activeItem ? <><div className="grid gap-2 sm:grid-cols-2">{scenarioImageCandidates(activeItem).map((candidate, candidateIndex) => { const chosen = candidate.id === activeCandidate?.id; return <label key={candidate.id} className={cn("overflow-hidden rounded-xl border bg-card", chosen ? "border-accent" : "border-line")}><span className="block aspect-[4/3] bg-raised"><img src={candidate.imageDataUrl} alt={formatI18nTemplate(translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "컷 {v0} 후보 {v1}"), { v0: String(activeIndex + 1), v1: String(candidateIndex + 1) })} className="size-full object-cover" /></span><span className="flex min-h-11 items-center gap-2 px-2"><input type="radio" name={formatI18nTemplate(translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "en", "candidate-{v0}"), { v0: String(activeIndex) })} checked={chosen} onChange={() => chooseCandidate(candidate.id)} className="size-4 accent-accent" /><strong className="text-xs">{translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "후보 ")}{candidateIndex + 1}</strong>{candidate.repair ? <span className="rounded-full bg-good/10 px-2 py-0.5 text-xs text-good">{candidate.repair.target !== "outpaint" ? translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "부분 수리") : candidate.repair.prompt === STUDIO_FREE_EXTEND_INSTRUCTION ? translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "컷 비율 확장") : translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "영역 확장")}</span> : null}{candidate.qualityReport ? <span className="ml-auto text-xs text-fg-3">{translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "분석됨")}</span> : null}</span></label>; })}</div>{!scenarioImageCandidates(activeItem).length ? <div className="rounded-xl border border-dashed border-line p-8 text-center"><p className="text-sm font-semibold">{translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "아직 이미지 후보가 없어요.")}</p><button type="button" onClick={() => { if (canGeneratePlaces([activeIndex])) onRegenerateScene(activeIndex); }} disabled={!imageReady || busy || regeneratingIndex !== null || mediaBusy !== null} className="mt-3 min-h-11 rounded-lg bg-accent px-4 text-xs font-bold text-on-accent disabled:opacity-45">{translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "이 컷 이미지 생성")}</button></div> : null}</> : null}</section>
                  <aside className="space-y-3 rounded-xl border border-line bg-panel p-3"><section><h3 className="flex items-center gap-1.5 text-xs font-bold"><ScanSearch size={14} className="text-accent" aria-hidden />{translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "후보 품질 분석")}</h3><p className="mt-1 text-xs text-fg-3">{translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "해상도, 투명도, 가장자리, 명암을 실제 픽셀로 측정해요. 정체성과 해부는 모르는 상태로 남겨요.")}</p><button type="button" onClick={() => void analyzeCandidate()} disabled={!activeCandidate || mediaBusy !== null} className="mt-2 min-h-11 w-full rounded-lg border border-line bg-card text-xs font-semibold hover:bg-raised disabled:opacity-45">{mediaBusy === "quality" ? translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "분석 중…") : translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "현재 후보 픽셀 품질 분석")}</button>{activeCandidate?.qualityReport ? <ul className="mt-2 space-y-1 text-xs text-fg-2">{activeCandidate.qualityReport.findings.map((finding) => <li key={finding.id} className={cn("rounded-lg border p-2", finding.severity === "review" ? "border-warn/30 bg-warn/10" : "border-line bg-card")}>{resolveStudioAiComicFindingMessage(finding, activeCandidate.qualityReport)}</li>)}</ul> : null}</section><section className="border-t border-line pt-3"><h3 className="flex items-center gap-1.5 text-xs font-bold"><Layers size={14} className="text-accent" aria-hidden />{translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "마스크 영역 수리")}</h3>{!maskRepairReady ? <><p className="mt-1 rounded-lg border border-warn/30 bg-warn/10 p-2 text-xs text-warn">{translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "마스크 영역 수리를 연결하지 않았어요. ")}{repairCapabilities.reason}</p><button type="button" onClick={() => { if (canGeneratePlaces([activeIndex])) onRegenerateScene(activeIndex); }} disabled={!activeItem || busy || regeneratingIndex !== null || mediaBusy !== null} className="mt-2 min-h-11 w-full rounded-lg border border-line bg-card text-xs font-semibold hover:bg-raised disabled:opacity-45">{translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "이 컷 전체 다시 제작")}</button></> : activeCandidate ? <>{freeRepair ? <p data-testid="comic-director-free-repair-notice" className="mt-1 rounded-lg border border-accent/30 bg-accent/5 p-2 text-xs leading-relaxed text-fg-2">{aiStatusText("studio.aiStatus.freeImageRepairNotice", { count: serverFreeImage?.userDailyLimit ?? 0 }, "개인 편집 키 없이 무료 이미지 AI로 칠한 영역만 다시 그려요. 로그인이 필요하고, 칠한 영역 주변 그림이 ToonStudio 서버를 거쳐 Cloudflare Workers AI로 전송돼요. 한국어 지시는 먼저 AI 설정의 텍스트 경로(ToonStudio AI 또는 내 텍스트 키)로 영어로 옮기며, 그 번역에는 해당 텍스트 AI의 데이터 약관이 적용돼요. 칠하지 않은 부분은 그대로 두며, 한 번에 하루 무료 장수({count}장) 중 1장을 써요.")}{freeImageDataTermsSuffix(serverFreeImage)}</p> : null}<StudioDirectorMaskEditor key={activeCandidate.id} source={activeCandidate.imageDataUrl} onChange={setMaskDataUrl} /><label className="mt-2 block text-xs font-semibold text-fg-3">{translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "수리 대상")}<select value={repairTarget} onChange={(event) => setRepairTarget(event.target.value as StudioAiComicRepairTarget)} className="mt-1 min-h-11 w-full rounded-lg border border-line bg-card px-2 text-xs">{REPAIR_TARGETS.filter((target) => !freeRepair || target.id !== "outpaint").map((target) => <option key={target.id} value={target.id}>{target.label}</option>)}</select></label><label className="mt-2 block text-xs font-semibold text-fg-3">{translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "수리 지시")}<textarea value={repairPrompt} onChange={(event) => setRepairPrompt(event.target.value)} rows={3} className="mt-1 w-full rounded-lg border border-line bg-card p-2 text-xs" /></label><button type="button" onClick={() => void repairCandidate()} disabled={!maskDataUrl || mediaBusy !== null || busy || regeneratingIndex !== null || (freeRepair !== null && repairTarget === "outpaint")} className="mt-2 min-h-11 w-full rounded-lg bg-accent px-3 text-xs font-bold text-on-accent disabled:opacity-45">{mediaBusy === "repair" ? translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "선택 영역 수리 중…") : translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "선택 영역만 수리")}</button>{freeRepair ? <><button type="button" data-testid="comic-director-free-extend-btn" onClick={() => void repairCandidate("extend")} disabled={mediaBusy !== null || busy || regeneratingIndex !== null} className="mt-2 min-h-11 w-full rounded-lg border border-accent/40 bg-card px-3 text-xs font-semibold text-accent hover:bg-raised disabled:opacity-45">{mediaBusy === "extend" ? translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "컷 비율에 맞게 넓히는 중…") : translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "컷 비율에 맞게 넓히기")}</button><p data-testid="comic-director-free-extend-notice" className="mt-1 text-xs leading-relaxed text-fg-3">{aiStatusText("studio.aiStatus.freeImageExtendNotice", "마스크 없이 후보를 컷 비율에 맞게 넓혀요. 후보 그림 전체가 ToonStudio 서버를 거쳐 Cloudflare Workers AI로 전송되고, 원래 그림은 그대로 둔 채 모자란 양옆이나 위아래만 이어 그려 새 후보로 추가하며, 하루 무료 장수 1장을 써요.")}{freeImageDataTermsSuffix(serverFreeImage)}</p></> : null}{mediaBusy === "repair" || mediaBusy === "extend" ? <button type="button" data-testid="comic-director-repair-cancel-btn" onClick={() => repairAbortRef.current?.abort()} className="mt-1.5 min-h-11 w-full rounded-lg border border-line bg-card px-3 text-xs font-semibold text-fg hover:bg-raised">{mediaBusy === "extend" ? translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "넓히기 취소") : "수리 취소"}</button> : null}</> : <p className="mt-1 text-xs text-fg-3">{translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "먼저 사용할 후보를 선택하세요.")}</p>}</section><section className="border-t border-line pt-3"><h3 className="flex items-center gap-1.5 text-xs font-bold"><Layers3 size={14} className="text-accent" aria-hidden />{translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "레이어 분리")}</h3><p className="mt-1 text-xs text-fg-3">{translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "검토한 마스크가 있으면 실제 전경·배경 PNG를 만들고, 없으면 단일 레이어 폴백을 명시해요.")}</p><button type="button" onClick={() => void decomposeCandidate()} disabled={!activeCandidate || mediaBusy !== null} className="mt-2 min-h-11 w-full rounded-lg border border-line bg-card text-xs font-semibold hover:bg-raised disabled:opacity-45">{mediaBusy === "layers" ? translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "레이어 분리 중…") : maskDataUrl ? translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "마스크로 전경·배경 분리") : translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "단일 레이어로 유지")}</button>{activeItem?.layerManifest ? <p className={cn("mt-2 rounded-lg border p-2 text-xs", activeItem.layerManifest.editable ? "border-good/30 bg-good/10 text-good" : "border-line bg-card text-fg-3")}>{activeItem.layerManifest.editable ? formatI18nTemplate(translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "{v0}개 편집 레이어 준비됨"), { v0: String(activeItem.layerManifest.layers.length) }) : activeItem.layerManifest.limitation}</p> : null}</section>{mediaMessage ? <p role="status" className="rounded-lg border border-line bg-card p-2 text-xs text-fg-2">{mediaMessage}</p> : null}</aside>
                </div>
              </div>
            ) : null}

            {stage === "finish" ? (
              <div className="mx-auto grid max-w-6xl gap-4 lg:grid-cols-[minmax(0,1fr)_23rem]"><section><h3 className="text-sm font-bold">{translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "독자 흐름과 적용 차이")}</h3><p className="mb-3 text-xs text-fg-3">{translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "이미지, 네이티브 대사·말풍선과 준비된 전경·배경 레이어를 확인해요.")}</p><div className="mx-auto max-w-md overflow-hidden rounded-2xl border border-line-strong bg-[oklch(0.94_0.012_83)] p-2">{items.map((item, index) => <div key={index} className="mb-6 overflow-hidden rounded-lg bg-raised"><div className="aspect-[4/3]"><StageThumbnail item={item} /></div>{item.dialogue ? <p className="m-3 rounded-full bg-[oklch(0.96_0.01_85)] px-4 py-2 text-center text-xs font-semibold text-[oklch(0.2_0.01_70)]">{item.dialogue.split("\n")[0]}</p> : null}</div>)}</div></section><aside className="rounded-xl border border-line bg-panel p-3"><h3 className="text-xs font-bold">{translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "추가 위치")}</h3><label className="mt-2 flex min-h-14 items-center gap-2 rounded-xl border border-line bg-card p-2"><input type="radio" name="apply-target" checked={applyTarget === "current-page"} onChange={() => onApplyTargetChange("current-page")} /><span><strong className="block text-xs">{translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "현재 페이지 아래")}</strong><span className="text-xs text-fg-3">{translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "기존 레이어를 바꾸지 않음")}</span></span></label><label className="mt-2 flex min-h-14 items-center gap-2 rounded-xl border border-line bg-card p-2"><input type="radio" name="apply-target" checked={applyTarget === "new-page"} onChange={() => onApplyTargetChange("new-page")} aria-label={translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "다음 새 페이지")} /><span><strong className="block text-xs">{translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "다음 새 페이지")}</strong><span className="text-xs text-fg-3">{translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "원문 페이지 구분을 새 편집 페이지로 유지")}</span></span></label><h3 className="mt-4 border-t border-line pt-3 text-xs font-bold">{translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "추가될 객체")}</h3><dl className="mt-2 space-y-1.5 text-xs"><div className="flex justify-between"><dt>{translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "컷 프레임")}</dt><dd className="font-bold">{applyDiff.panelCount}</dd></div><div className="flex justify-between"><dt>{translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "장면 이미지")}</dt><dd className="font-bold">{applyDiff.imageCount}</dd></div><div className="flex justify-between"><dt>{translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "네이티브 말풍선")}</dt><dd className="font-bold">{applyDiff.nativeBubbleCount}</dd></div><div className="flex justify-between"><dt>{translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "분리 레이어")}</dt><dd className="font-bold">{applyDiff.decomposedLayerCount}</dd></div><div className="flex justify-between"><dt>{translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "기존 레이어 변경")}</dt><dd className="font-bold text-good">{translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "없음")}</dd></div></dl>{revisionConflict ? <p role="alert" className="mt-3 rounded-lg border border-bad/30 bg-bad/10 p-2 text-xs text-bad">{translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "세션 시작 뒤 원고 revision이 변경됐어요. 최신 위치를 다시 확인해야 해요.")}</p> : <p className="mt-3 rounded-lg border border-good/30 bg-good/10 p-2 text-xs text-good"><ShieldCheck size={12} className="mr-1 inline" aria-hidden />{translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "동일 operation ID 중복 적용 방지 · 한 번의 Undo")}</p>}<p className="mt-2 text-xs text-fg-3">{translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "후보 digest ")}{applyDiff.candidateDigest} · {sessionId ? translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "서버 검수 revision을 만든 뒤 적용") : translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "로컬 선택 기준으로 적용")}</p><button type="button" onClick={() => void approveAndApply()} disabled={busy || revisionConflict || mediaBusy !== null} className="mt-3 min-h-11 w-full rounded-lg bg-accent px-4 text-xs font-bold text-on-accent disabled:opacity-45">{translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "현재 페이지에 적용")}</button></aside></div>
            ) : null}
          </div>
        </div>

        {applyRejected ? (
          <div role="alert" className="flex flex-wrap items-center gap-2 border-t border-line bg-panel px-3 py-2">
            <p className="text-xs text-bad">{error ?? "원고에 적용하지 못했어요. 검토한 초안은 그대로 있어요."}</p>
            <button type="button" disabled={busy || revisionConflict || mediaBusy !== null} onClick={() => void approveAndApply()} className="min-h-11 rounded-lg border border-line bg-card px-3 text-xs font-semibold">
              원고 적용 다시 시도
            </button>
          </div>
        ) : error ? (
          <div className="border-t border-line bg-panel px-3 py-2">
            <AiRecoveryNotice
              message={error}
              onRetry={session.cover && canStartScenario ? generateSelected : canPrepareScenario ? onGenerate : undefined}
              compact
            />
          </div>
        ) : null}
        <footer className="flex min-h-14 flex-wrap items-center gap-2 border-t border-line bg-panel px-3 py-2 text-xs text-fg-3">
          <span className="font-semibold text-fg-2">Activity</span>
          {busy ? (
            <span role="status" aria-live="polite" className="inline-flex items-center gap-1.5">
              <Loader2 size={12} className="animate-spin motion-reduce:animate-none" aria-hidden />
              {stageLabel ?? "작업 중"}{progress ? ` (${progress.done}/${progress.total})` : ""}
            </span>
          ) : (
            <span>{localJobs.length ? `${localJobs.length}개 durable 작업 기록` : "대기 중"}</span>
          )}
          <button type="button" onClick={onDiscard} disabled={busy || mediaBusy !== null} className="ml-auto min-h-11 rounded-lg border border-line bg-card px-3 text-xs font-semibold hover:bg-raised disabled:opacity-45">초안 버리기</button>
          {stage !== "finish" ? <button type="button" onClick={() => setStage(STAGES[Math.min(STAGES.length - 1, STAGES.findIndex((item) => item.id === stage) + 1)]!.id)} className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-line bg-card px-3 text-xs font-semibold hover:bg-raised">다음 단계<ChevronRight size={13} aria-hidden /></button> : null}
        </footer>
      </div>
    </div>
  );

  return createPortal(modal, document.body);
}
