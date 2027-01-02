import { Brush, Download, FileVideo, ImageIcon, Link2, LoaderCircle, Network, Play, SlidersHorizontal, X } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { Suspense, useCallback, useEffect, useId, useRef, useState } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";

import { useAuthActorId } from "@/domains/auth/public/session/use-auth-actor-id";
import { useUserAi } from "@/shared/ai/user-ai-store";
import { Container } from "@/shared/components/section";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import type { SceneId } from "@/shared/components/scene/scene-media";
import { SceneSwitch } from "@/shared/components/scene/SceneSwitch";
import { SiteArtSurfaceSpotlight } from "@/shared/components/site-experience/SiteArtSurfaceSpotlight";
import { copyText } from "@/shared/lib/copy-text";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import { toast } from "@/shared/lib/toast-store";
import { useApp } from "@/shared/lib/store";
import { cn } from "@/shared/lib/utils";
import { useDocumentTitle } from "@/shared/seo/use-document-title";

import { useAiStudioSurfaceItems } from "../ai/ai-studio-surface-items";
import { stageContiForLayeredStage } from "../ai/studio-conti-layered-roundtrip-bridge";
import {
  stageStudioComfyLineartGuide,
  type StudioComfyLineartGuideOrigin,
} from "../ai/studio-comfy-lineart-guide-bridge";
import { StudioDetailSection } from "../components/StudioDetailSection";
import { formatStudio3dByteLimit, resolveStudio3dUploadLimitPolicy } from "../import-safety/studio-3d-upload-limit-policy";
import { localSpatialImage } from "../spatial-reader/spatial-book";
import { creativeBlobDataUrl } from "./creative-tools/creative-input";
import { hasConfiguredUserApiKey } from "./cloud-credit-media-adapter";
import { CloudCreditPriorityPanel } from "./CloudCreditPriorityPanel";
import { useCreditManuscriptVisibility } from "./useCreditManuscriptVisibility";
import { GeneratedClipEditor, type IncomingGeneratedVideo } from "./GeneratedClipEditor";
import { creativeVideoStorySources, type GeneratedVideoStorySource } from "./generated-video-batch";
import { GeneratedVideoProviderPanel } from "./GeneratedVideoProviderPanel";
import {
  ASPECT_OPTIONS,
  GENERATIVE_MODES,
  generativeMode,
  generativeModeReadiness,
  inferenceStateLabel,
  isAspectOption,
  isVideoFrameOption,
  VIDEO_FRAME_OPTIONS,
  VIDEO_FRAMES_PER_SECOND,
  type GenerativeMode,
} from "./generative-modes";
import {
  FileDropZone,
  GenerativeModePicker,
  MediaServerStatusCard,
} from "./GenerativeParts";
import { GenerativeResultSection } from "./GenerativeResultSection";
import { GenerativeStageVisualStrip } from "./GenerativeStageVisualStrip";
import { GlbCapture } from "./GlbCapture";
import { isInferenceTerminal, type InferenceKind, type InferenceRequest } from "./media-inference-client";
import {
  buildGenerativeJobsAndModesCsv,
  downloadGenerativeCsv,
  parseGenerativeAspectParam,
  parseGenerativeKindParam,
} from "./studio-generative-csv";
import { layeredProjectDocumentId } from "./use-layered-stage-document";
import { StudioLayeredStageWorkbench, type LayeredStageWorkbenchActivity } from "./StudioLayeredStageWorkbench";
import { useMediaInference, type MediaInferenceError } from "./useMediaInference";
import type { MotionWorkflowRequest } from "./motion-workflow-editor";
import type { IncomingBoardImage } from "./creative-workspace/creative-board-handoff";
import type { IncomingLayeredPsd } from "./LayeredStageIncomingPsdBanner";

const MotionProductionWorkspace = lazyRetry(() => import("./MotionProductionWorkspace").then((module) => ({ default: module.MotionProductionWorkspace })), "MotionProductionWorkspace");
const StudioCreativeWorkspace = lazyRetry(() => import("./creative-workspace/StudioCreativeWorkspace").then((module) => ({ default: module.StudioCreativeWorkspace })), "StudioCreativeWorkspace");
const StudioCreativeImageWorkspace = lazyRetry(() => import("./StudioCreativeImageWorkspace").then((module) => ({ default: module.StudioCreativeImageWorkspace })), "StudioCreativeImageWorkspace");
const INPUT = "min-h-11 w-full rounded-xl border border-line bg-panel px-3 py-2 text-sm text-fg outline-none focus:border-accent focus-visible:ring-2 focus-visible:ring-accent/35";
const SECONDARY_BUTTON = "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-line bg-card px-3 text-sm font-bold text-fg-2 hover:text-fg focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-45";
const IMAGE_ACCEPT = "image/png,image/jpeg,image/webp";
const INPUT_IMAGE_EDGE = 1024;
const PROMPT_LIMIT = 2_000;
const NEGATIVE_LIMIT = 1_000;
const MAX_SEED = 2_147_483_647;
const DEFAULT_PROMPTS = new Set(GENERATIVE_MODES.flatMap((mode) => [mode.defaultPrompt.ko, mode.defaultPrompt.en]));
const CreativeMediaWorkbench = lazyRetry(() => import("./creative-tools/CreativeMediaWorkbench"), "CreativeMediaWorkbench");
const WORKSPACES = ["layers", "images", "tools", "media", "creative"] as const;
type GenerativeWorkspace = typeof WORKSPACES[number];

interface PreparedInputImage {
  readonly scope: string;
  readonly source: string;
  readonly name: string;
  readonly revision: number;
}

function download(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

type MediaToolPanel = "provider" | "motion" | "edit";
const FOLD_SUMMARY = "flex min-h-12 cursor-pointer items-center text-base font-bold text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
const WORKSPACE_ART: Record<GenerativeWorkspace, SceneId> = {
  layers: "draw",
  images: "tophat",
  tools: "brushes",
  media: "zoetrope",
  creative: "desk",
};
const WORKSPACE_ICONS: Readonly<Record<GenerativeWorkspace, LucideIcon>> = {
  layers: Brush,
  images: ImageIcon,
  tools: SlidersHorizontal,
  media: FileVideo,
  creative: Network,
};

/**
 * `/studio/generate` — 생성 실험실.
 * 변환 방식 선택 → 서버 준비 상태·조건 확인 → 입력 준비 → 결과 확인 → 홍보 영상 잇기 순서로 구성한다.
 * 추론 서버가 준비되지 않으면 생성 버튼을 막고 실제로 쓸 수 있는 대안을 보여준다.
 */
export function StudioGenerativePage() {
  const actorId = useAuthActorId();
  const authGeneration = useApp((state) => state.authGeneration);
  const bt = useBilingual("StudioGenerativePage");
  useDocumentTitle(bt("생성 실험실 · ToonStudio", "Generative lab · ToonStudio"));
  const formId = useId();
  const [searchParams, setSearchParams] = useSearchParams();
  const workspace = searchParams.get("view") === "creative" ? "creative" : searchParams.get("view") === "images" ? "images"
    : searchParams.get("view") === "tools" ? "tools" : searchParams.get("view") === "layers" ? "layers"
    : searchParams.get("view") === "media" || searchParams.has("mode") || searchParams.has("aspect") ? "media" : "layers";
  const [layersVisited, setLayersVisited] = useState(workspace === "layers");
  const [imagesOpened, setImagesOpened] = useState(workspace === "images");
  const [toolsOpened, setToolsOpened] = useState(workspace === "tools");
  const [mediaVisited, setMediaVisited] = useState(workspace === "media");
  const [creativeVisited, setCreativeVisited] = useState(workspace === "creative");
  // 방문한 작업실만 시작하고, URL·이전/다음 탐색 뒤에도 입력·저장·생성 작업을 유지한다.
  if (workspace === "layers" && !layersVisited) setLayersVisited(true);
  if (workspace === "images" && !imagesOpened) setImagesOpened(true);
  if (workspace === "tools" && !toolsOpened) setToolsOpened(true);
  if (workspace === "media" && !mediaVisited) setMediaVisited(true);
  if (workspace === "creative" && !creativeVisited) setCreativeVisited(true);
  const selectWorkspace = (nextWorkspace: GenerativeWorkspace) => {
    setSearchParams((previous) => { const next = new URLSearchParams(previous); next.set("view", nextWorkspace); return next; }, { replace: true });
  };
  const switchRef = useRef<HTMLDivElement>(null);
  const surfaceItems = useAiStudioSurfaceItems("generate");
  /** 이미지로 만들기 아래의 이어지는 도구. 접어도 안의 입력과 작업은 그대로 있다. */
  const [toolPanels, setToolPanels] = useState<Readonly<Record<MediaToolPanel, boolean>>>({ provider: false, motion: false, edit: false });
  const openToolPanel = (panel: MediaToolPanel, open: boolean) => {
    setToolPanels((current) => current[panel] === open ? current : { ...current, [panel]: open });
  };
  // 편집기 주소로 들어오면 접힌 판을 펴고 그 자리로 옮긴다. 같은 링크를 다시 눌러도 열리게 key도 본다.
  const { hash, key: locationKey } = useLocation();
  useEffect(() => {
    if (hash !== "#creative-video-editor") return undefined;
    setToolPanels((current) => current.edit ? current : { ...current, edit: true });
    const frame = requestAnimationFrame(() => document.getElementById("creative-video-editor")?.scrollIntoView?.({ block: "start" }));
    return () => cancelAnimationFrame(frame);
  }, [hash, locationKey]);
  const workspaceLabels: Readonly<Record<GenerativeWorkspace, string>> = {
    layers: bt("레이어 작화", "Draw with layers"),
    images: bt("이미지 제작", "Create images"),
    tools: bt("제작 도구", "Creative tools"),
    media: bt("이미지로 만들기", "Create from an image"),
    creative: bt("창작 작업실", "Creative workspace"),
  };
  const { configuration: userAiConfiguration } = useUserAi();
  const inference = useMediaInference(workspace === "media");
  const [kind, setKind] = useState<InferenceKind>(() => parseGenerativeKindParam(searchParams.get("mode")));
  const routeKind = parseGenerativeKindParam(searchParams.get("mode"));
  const [lastRouteKind, setLastRouteKind] = useState(routeKind);
  if (routeKind !== lastRouteKind) { setLastRouteKind(routeKind); setKind(routeKind); }
  const hasUserApiKey = hasConfiguredUserApiKey(userAiConfiguration.connections, kind);
  const mode = generativeMode(kind);
  const [preparedImage, setImage] = useState<PreparedInputImage | null>(null);
  const [imageReading, setImageReading] = useState(false);
  const [glb, setGlb] = useState<File | null>(null);
  const [prompt, setPrompt] = useState(() => bt(mode.defaultPrompt.ko, mode.defaultPrompt.en));
  const [negative, setNegative] = useState("");
  const [seed, setSeed] = useState(42);
  const [frames, setFrames] = useState<InferenceRequest["frames"]>(81);
  const [aspect, setAspect] = useState<InferenceRequest["aspect"]>(() => parseGenerativeAspectParam(searchParams.get("aspect")));
  const [strength, setStrength] = useState(0.45);
  const [localError, setLocalError] = useState("");
  const [layerActivity, setLayerActivity] = useState<LayeredStageWorkbenchActivity | null>(null);
  const [bridgeNotice, setBridgeNotice] = useState("");
  const mediaProject = { ownerId: actorId ?? "local", projectId: searchParams.get("id") ?? searchParams.get("projectId") ?? "local" };
  const mediaScope = JSON.stringify([mediaProject.ownerId, mediaProject.projectId, authGeneration]);
  const image = preparedImage?.scope === mediaScope ? preparedImage : null;
  const { manuscriptVisibility, onPublicationChange } = useCreditManuscriptVisibility(
    workspace === "media" && !imageReading ? { mediaScope, kind, aspect, frames, strength, imageRevision: image?.revision, glb, prompt, negative } : null,
  );
  const [motionPreparation, setMotionPreparation] = useState<(MotionWorkflowRequest & { readonly ownerId: string; readonly projectId: string; readonly scope: string }) | undefined>();
  const currentMotionPreparation = motionPreparation?.scope === mediaScope ? motionPreparation : undefined;
  const [preparedShots, setPreparedShots] = useState<{ scope: string; sources: readonly GeneratedVideoStorySource[] } | null>(null);
  const shotSources = preparedShots?.scope === mediaScope ? preparedShots.sources : undefined;
  const currentMediaScope = useRef(mediaScope); currentMediaScope.current = mediaScope;
  const layerTransfer = useRef<AbortController | null>(null);
  const [incomingBoard, setIncomingBoard] = useState<(IncomingBoardImage & { readonly scope: string }) | undefined>();
  // 같은 렌더에서 원본 읽기와 도구 전달이 연달아 끝나도 먼저 요청한 이미지를 보존한다.
  const boardSlot = useRef<{ scope: string; id: string } | null>(null);
  const sendToBoard = (item: IncomingBoardImage) => {
    if (currentMediaScope.current !== mediaScope) throw new Error(bt("프로젝트가 바뀌어 전달을 멈췄어요.", "The project changed during handoff."));
    if (boardSlot.current?.scope === mediaScope) throw new Error(bt("창작 작업실에서 대기 중인 이미지를 추가하거나 취소한 뒤 다시 보내 주세요.", "Add or dismiss the pending image in the creative workspace first."));
    boardSlot.current = { scope: mediaScope, id: item.id };
    setIncomingBoard({ ...item, scope: mediaScope });
    selectWorkspace("creative");
  };
  const finishBoardImage = (id: string) => {
    if (currentMediaScope.current !== mediaScope || boardSlot.current?.scope !== mediaScope || boardSlot.current.id !== id) return;
    boardSlot.current = null;
    setIncomingBoard(undefined);
  };
  const [incomingPsd, setIncomingPsd] = useState<(IncomingLayeredPsd & { readonly scope: string }) | undefined>();
  useEffect(() => () => { layerTransfer.current?.abort(); }, [mediaScope]);
  const [incomingClip, setIncomingClip] = useState<(IncomingGeneratedVideo & { readonly scope: string }) | undefined>();
  const [videoProgress, setVideoProgress] = useState<{ readonly scope: string; readonly value: number | null } | null>(null);
  const exportProgress = videoProgress?.scope === mediaScope ? videoProgress.value : null;
  const updateVideoExportProgress = useCallback((value: number | null) => setVideoProgress({ scope: mediaScope, value }), [mediaScope]);
  const [copiedLink, setCopiedLink] = useState(false);
  const imageSequence = useRef(0);
  useEffect(() => {
    imageSequence.current += 1;
    setImage(null); setImageReading(false); setMotionPreparation(undefined); setIncomingPsd(undefined); boardSlot.current = null; setIncomingBoard(undefined); setPreparedShots(null);
  }, [mediaScope]);
  const selectVideoProject = (projectId: string) => {
    imageSequence.current += 1; setImage(null); setIncomingClip(undefined);
    setSearchParams((previous) => {
      const next = new URLSearchParams(previous); next.delete("id"); next.set("projectId", projectId); next.set("view", "media"); return next;
    });
  };

  const sendGuideToControlNet = (origin: StudioComfyLineartGuideOrigin, labelKo: string, dataUrl: string, suggestedFileName: string) => {
    setLocalError("");
    try {
      const staged = stageStudioComfyLineartGuide({ actorId, origin, labelKo, suggestedFileName, dataUrl });
      setBridgeNotice(bt(`"${staged.labelKo}"(${staged.width}×${staged.height}) ControlNet 전송 완료`, `Sent "${staged.labelKo}" (${staged.width}×${staged.height}) to ControlNet`));
    } catch (cause) {
      setLocalError(cause instanceof Error ? cause.message : bt("ControlNet 가이드로 전송하지 못했어요.", "Could not send to ControlNet guide."));
    }
  };

  const syncGenerativeUrl = (patch: { mode?: InferenceKind; aspect?: InferenceRequest["aspect"] }) => {
    const nextMode = patch.mode ?? kind;
    const nextAspect = patch.aspect ?? aspect;
    setCopiedLink(false);
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      if (nextMode === "image-to-video") { next.delete("mode"); next.set("view", "media"); }
      else next.set("mode", nextMode);
      if (nextAspect === "landscape") next.delete("aspect"); else next.set("aspect", nextAspect);
      return next;
    }, { replace: true });
  };

  const status = inference.probe.phase === "ready" ? inference.probe.status : null;
  const statusFailed = inference.probe.phase === "failed";
  const readinessOf = (target: InferenceKind) => generativeModeReadiness(status, statusFailed, target);
  const readiness = readinessOf(kind);
  const job = inference.job;
  const active = Boolean(job && !isInferenceTerminal(job.state));
  const canGenerate = readiness.state === "ready" && Boolean(image) && !imageReading && !inference.busy && !active;

  const chooseMode = (next: GenerativeMode) => {
    if (next.kind === kind) return;
    setKind(next.kind);
    syncGenerativeUrl({ mode: next.kind });
    inference.clearResult();
    setLocalError("");
    if (DEFAULT_PROMPTS.has(prompt.trim())) setPrompt(bt(next.defaultPrompt.ko, next.defaultPrompt.en));
  };

  const chooseImage = async (file: File) => {
    const revision = ++imageSequence.current;
    setImageReading(true);
    setLocalError("");
    try {
      const source = await localSpatialImage(file, INPUT_IMAGE_EDGE);
      if (revision !== imageSequence.current) return;
      setPreparedShots(null); setMotionPreparation(undefined);
      setImage({ scope: mediaScope, source, name: file.name, revision });
    } catch (cause) {
      if (revision !== imageSequence.current) return;
      setLocalError(cause instanceof Error ? cause.message : String(cause));
      setImage((previous) => previous ? { ...previous, revision } : null);
    } finally {
      if (revision === imageSequence.current) setImageReading(false);
    }
  };

  const clearImage = () => {
    imageSequence.current += 1;
    setImageReading(false);
    setPreparedShots(null); setMotionPreparation(undefined); setImage(null);
  };

  const run = () => {
    if (!canGenerate || !image || image.revision !== imageSequence.current) return;
    setLocalError("");
    void inference.submit({ kind, image: image.source, prompt, negative, seed, frames, aspect, strength });
  };

  const copyModeLink = async () => {
    const suffix = searchParams.toString();
    const url = `${window.location.origin}/studio/generate${suffix ? `?${suffix}` : ""}`;
    const ok = await copyText(url);
    setCopiedLink(ok);
    toast(ok ? bt("링크를 복사했어요", "Link copied") : bt("링크를 복사하지 못했어요", "Couldn't copy the link"), { tone: ok ? "success" : "error" });
  };

  const exportGenerativeCsv = () => {
    const states: Record<InferenceKind, string> = {
      "image-to-video": readinessOf("image-to-video").state,
      "image-to-3d": readinessOf("image-to-3d").state,
      "render-to-2d": readinessOf("render-to-2d").state,
    };
    const csv = buildGenerativeJobsAndModesCsv(states, inference.history);
    downloadGenerativeCsv("toonstudio-generative-lab-report.csv", csv);
  };

  const result = inference.result;
  const errorText = inference.error ? mediaErrorText(inference.error, bt) : "";
  const layerErrors = [...new Set([layerActivity?.storageError, layerActivity?.operationError].filter((error): error is string => Boolean(error)))];
  const showLayerActivity = workspace !== "layers" && (layerErrors.length > 0 || layerActivity?.saving || layerActivity?.processing);
  const disabledReason = imageReading
    ? bt("새 입력 이미지를 확인하는 중이에요.", "Checking the new input image.")
    : readiness.state !== "ready"
    ? bt("서버가 준비되면 만들 수 있어요.", "You can generate once the server is ready for this mode.")
    : !image
      ? bt("그림을 넣으면 만들 수 있어요.", "Add an input image to enable generation.")
      : active
        ? bt("진행 중인 작업이 끝나면 새로 생성할 수 있어요.", "Wait for the current job to finish.")
        : "";

  return (
    <div data-ai-hub="generate" className="min-w-0 break-keep">
      <Container size="wide" className={workspace === "layers" ? "space-y-3 py-4 sm:space-y-4" : "space-y-6 py-7 sm:space-y-8 sm:py-10"}>
        <div ref={switchRef}>
          <SceneHead
            scene="tophat"
            size={workspace === "layers" ? "compact" : "strip"}
            title={bt("그림에서 영상까지", "From artwork to motion")}
            moreLabel={bt("더보기", "More")}
            more={[
              { id: "script", label: bt("대본으로 영상 만들기", "Create motion from a script"), icon: Network, to: "/studio/motion-webtoon#scenario-node-studio" },
              { id: "copy", label: copiedLink ? bt("모드 링크 복사됨", "Copied link") : bt("모드 링크 복사", "Copy mode link"), icon: Link2, onSelect: () => void copyModeLink() },
              { id: "csv", label: bt("작업·모드 현황 CSV", "Export lab status CSV"), icon: Download, onSelect: exportGenerativeCsv },
              ...surfaceItems,
            ]}
          >
            <SceneSwitch
              label={bt("만들기 방식", "Creation workspace")}
              items={WORKSPACES.map((value) => ({
                id: value,
                label: workspaceLabels[value],
                icon: WORKSPACE_ICONS[value],
                scene: WORKSPACE_ART[value],
                active: workspace === value,
                onSelect: () => selectWorkspace(value),
              }))}
            />
          </SceneHead>
        </div>

        <GenerativeStageVisualStrip />

        {workspace !== "media" && (Boolean(job) || exportProgress !== null) ? <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-accent-soft px-3 py-2 text-sm text-fg">
          <span>{exportProgress !== null ? bt(`영상 연결 중 ${Math.round(exportProgress * 100)}%`, `Stitching video ${Math.round(exportProgress * 100)}%`) : job ? bt(inferenceStateLabel(job.state).ko, inferenceStateLabel(job.state).en) : ""}</span>
          <button type="button" className={SECONDARY_BUTTON} onClick={() => selectWorkspace("media")}>{bt("생성 작업 보기", "View generation job")}</button>
        </div> : null}
        {showLayerActivity ? <div role={layerErrors.length > 0 ? "alert" : "status"} data-testid="layered-workspace-activity"
          className={cn("flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 text-sm text-fg",
            layerErrors.length > 0 ? "border-bad/40 bg-bad/10" : "border-line bg-panel")}>
          <div className="min-w-0 flex-1">
            <p className="font-semibold">{layerErrors.length > 0 ? bt("레이어 작화 확인 필요", "Layered artwork needs attention")
              : layerActivity?.processing ? bt("레이어 작화 작업 처리 중", "Layered artwork is processing") : bt("레이어 원고 저장 중", "Saving layered artwork")}</p>
            {layerErrors.map((error) => <p key={error} className="mt-1 text-xs leading-5 [overflow-wrap:anywhere]">{error}</p>)}
          </div>
          <button type="button" className={SECONDARY_BUTTON} onClick={() => {
            selectWorkspace("layers");
            switchRef.current?.querySelector<HTMLButtonElement>(".scene-switch")?.focus();
          }}>{bt("레이어 작화 보기", "View layered artwork")}</button>
        </div> : null}
        {localError || errorText ? (
          <p role="alert" className="rounded-2xl border border-bad/40 bg-bad/10 px-4 py-3 text-sm leading-6 text-fg">{localError || errorText}</p>
        ) : null}

        <div role="region" id={`${formId}-creative-panel`} aria-label={workspaceLabels.creative} hidden={workspace !== "creative"}>
          {creativeVisited || workspace === "creative" ? <Suspense fallback={<p role="status" className="p-6 text-sm text-fg-2">{bt("창작 도구를 불러오는 중이에요.", "Loading creative tools.")}</p>}><StudioCreativeWorkspace key={mediaScope} scope={mediaProject}
            incomingImage={incomingBoard?.scope === mediaScope ? incomingBoard : undefined}
            onImageHandled={finishBoardImage} /></Suspense> : null}
        </div>
        <div role="region" id={`${formId}-images-panel`} aria-label={workspaceLabels.images} hidden={workspace !== "images"}>
          {imagesOpened || workspace === "images" ? <Suspense fallback={<p role="status">{bt("이미지 작업공간을 여는 중이에요.", "Opening the image workspace.")}</p>}>
            <StudioCreativeImageWorkspace ownerId={mediaProject.ownerId} projectId={mediaProject.projectId} onUseBatch={(items) => {
              if (mediaScope !== currentMediaScope.current || active || inference.busy || imageReading) throw new Error(bt("진행 중인 작업이나 작품 전환이 끝난 뒤 다시 시도해 주세요.", "Finish the current task or project switch first."));
              const sources = creativeVideoStorySources(items);
              setPreparedShots({ scope: mediaScope, sources });
              openToolPanel("provider", true);
              selectWorkspace("media");
              requestAnimationFrame(() => document.getElementById(formId + "-provider")?.focus());
            }} onUseForVideo={(result) => {
              if (mediaScope !== currentMediaScope.current || active || inference.busy || imageReading) throw new Error(bt("진행 중인 영상 작업이 끝난 뒤 이미지를 가져와 주세요.", "Finish the current video task before importing an image."));
              setPreparedShots(null);
              const revision = ++imageSequence.current;
              setImage({ scope: mediaScope, source: result.dataUrl, name: "image-" + result.id, revision });
              openToolPanel("motion", true);
              setMotionPreparation({ ...mediaProject, scope: mediaScope, id: "image-" + revision, operation: "image-to-video", prompt: (result.userPrompt ?? result.prompt).slice(0, PROMPT_LIMIT) });
              setImageReading(false); setKind("image-to-video"); inference.clearResult();
              setPrompt((result.userPrompt ?? result.prompt).slice(0, PROMPT_LIMIT));
              setSearchParams((previous) => { const next = new URLSearchParams(previous); next.set("view", "media"); next.delete("mode"); return next; }, { replace: true });
            }} />
          </Suspense> : null}
        </div>
        <div role="region" id={`${formId}-layers-panel`} aria-label={workspaceLabels.layers} hidden={workspace !== "layers"}>
          {layersVisited ? <StudioLayeredStageWorkbench projectId={mediaProject.projectId} onActivityChange={setLayerActivity}
            incomingPsd={incomingPsd?.scope === mediaScope ? incomingPsd : undefined}
            onDismissPsd={(id) => setIncomingPsd((current) => current?.id === id ? undefined : current)} /> : null}
        </div>
        <div role="region" id={`${formId}-media-panel`} aria-label={workspaceLabels.media} hidden={workspace !== "media"} className="space-y-6">
        {mediaVisited ? <>
        <GenerativeModePicker selected={kind} readinessOf={readinessOf} disabled={inference.busy || active} onSelect={chooseMode} />

        <MediaServerStatusCard probe={inference.probe} mode={mode} readiness={readiness} onRetry={inference.retryStatus} />

        {bridgeNotice ? (
          <div
            role="status"
            data-testid="generative-controlnet-bridge-notice"
            className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-accent/40 bg-panel px-4 py-3 text-xs font-semibold text-fg"
          >
            <span>{bridgeNotice}</span>
            <Link
              to="/studio/motion-webtoon#scenario-node-studio"
              className={SECONDARY_BUTTON}
            >
              {bt("시나리오 노드 스튜디오에서 바로 열기", "Open in Scenario Node Studio")}
            </Link>
          </div>
        ) : null}
        <div className="grid gap-5 lg:grid-cols-2">
          <form
            aria-labelledby={`${formId}-input`}
            onSubmit={(event) => {
              event.preventDefault();
              run();
            }}
            className="min-w-0"
          >
            <h2 id={`${formId}-input`} className="sr-only">{bt("입력 준비", "Prepare the input")}</h2>

            <div className="grid gap-4">
              {kind === "render-to-2d" ? (
                <FileDropZone
                  label={bt("3D 캐릭터 GLB 선택", "Choose a 3D character GLB")}
                  hint={bt(`GLB · 최대 ${formatStudio3dByteLimit(resolveStudio3dUploadLimitPolicy().maxLocalModelBytes)}`, `GLB · max ${formatStudio3dByteLimit(resolveStudio3dUploadLimitPolicy().maxLocalModelBytes)}`)}
                  accept=".glb,model/gltf-binary"
                  fileName={glb?.name}
                  disabled={inference.busy || active}
                  onFile={(file) => { setGlb(file); clearImage(); }}
                />
              ) : null}
              {kind === "render-to-2d" && glb ? (
                <GlbCapture
                  file={glb}
                  onCapture={(source) => {
                    const revision = ++imageSequence.current;
                    setImageReading(false); setPreparedShots(null); setMotionPreparation(undefined);
                    setImage({ scope: mediaScope, source, name: bt("3D 구도 캡처", "3D view capture"), revision });
                  }}
                  onSendToControlNet={(source) => sendGuideToControlNet("3d-glb-viewport", glb.name ? `3D GLB 카메라 · ${glb.name}` : "3D GLB 카메라 구도", source, "glb_camera_guide.png")}
                  onError={setLocalError}
                />
              ) : null}
              <FileDropZone
                label={kind === "render-to-2d"
                  ? bt("또는 3D 캡처 PNG 선택", "Or choose a 3D capture PNG")
                  : kind === "image-to-3d"
                    ? bt("캐릭터 정면 이미지 선택", "Choose a front-facing character image")
                    : bt("만화 컷 · 구도 이미지 선택", "Choose a panel or composition image")}
                hint={bt("PNG · JPEG · WebP (최대 1024px)", "PNG · JPEG · WebP (max 1024px)")}
                accept={IMAGE_ACCEPT}
                fileName={image?.name}
                disabled={inference.busy || active}
                onFile={(file) => void chooseImage(file)}
              />
              {image ? (
                <figure className="relative overflow-hidden rounded-2xl border border-line bg-panel">
                  <img src={image.source} alt={bt("변환 입력 미리보기", "Input preview")} className="mx-auto max-h-72 w-full bg-raised object-contain" />
                  <figcaption className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs text-fg-2">
                    <span className="truncate">{image.name}</span>
                    <div className="flex flex-wrap items-center gap-1">
                      <button
                        type="button"
                        data-testid="generative-send-input-to-controlnet-btn"
                        onClick={() =>
                          sendGuideToControlNet(
                            kind === "render-to-2d" ? "3d-glb-viewport" : "2d-layered-canvas",
                            image.name,
                            image.source,
                            "generative_input_guide.png",
                          )
                        }
                        className="inline-flex min-h-11 items-center gap-1 rounded-lg px-2 font-bold text-accent hover:opacity-90"
                      >
                        <Network size={14} aria-hidden="true" />
                        {bt("ControlNet 가이드로 전송", "Send to ControlNet guide")}
                      </button>
                      <button type="button" onClick={clearImage} className="inline-flex min-h-11 items-center gap-1 rounded-lg px-2 font-bold text-fg-2 hover:text-fg">
                        <X size={14} aria-hidden="true" />
                        {bt("입력 지우기", "Clear input")}
                      </button>
                    </div>
                  </figcaption>
                </figure>
              ) : null}

              <label className="grid gap-1.5 text-sm font-bold text-fg">
                {bt("연출·표현 설명", "Direction & description")}
                <textarea className={cn(INPUT, "min-h-24 resize-y leading-6")} value={prompt} maxLength={PROMPT_LIMIT} rows={3} onChange={(event) => setPrompt(event.target.value)} />
              </label>
              <details className="border-y border-line">
                <summary className="flex min-h-11 cursor-pointer items-center text-sm font-bold text-fg">{bt("세부 조절", "Fine controls")}</summary>
                <div className="grid gap-3 pb-3 sm:grid-cols-2">
                  <label className="grid gap-1.5 text-sm font-bold text-fg sm:col-span-2">
                    {bt("피하고 싶은 표현 (선택)", "Things to avoid (optional)")}
                    <textarea className={cn(INPUT, "min-h-16 resize-y leading-6")} value={negative} maxLength={NEGATIVE_LIMIT} rows={2} onChange={(event) => setNegative(event.target.value)} />
                  </label>
                  <label className="grid gap-1 text-xs font-bold text-fg-2">
                    {bt("같은 결과 번호", "Seed")}
                    <input className={INPUT} type="number" min={0} max={MAX_SEED} value={seed} onChange={(event) => setSeed(Math.max(0, Math.min(MAX_SEED, Math.trunc(Number(event.target.value) || 0))))} />
                  </label>
                  {kind === "image-to-video" ? (
                    <>
                      <label className="grid gap-1 text-xs font-bold text-fg-2">
                        {bt("길이", "Length")}
                        <select className={INPUT} value={frames} onChange={(event) => { const value = Number(event.target.value); if (isVideoFrameOption(value)) setFrames(value); }}>
                          {VIDEO_FRAME_OPTIONS.map((value) => (
                            <option key={value} value={value}>{(value / VIDEO_FRAMES_PER_SECOND).toFixed(2)}{bt("초", "s")} · {value}{bt("프레임", " frames")}</option>
                          ))}
                        </select>
                      </label>
                      <label className="grid gap-1 text-xs font-bold text-fg-2">
                        {bt("화면 비율", "Aspect ratio")}
                        <select className={INPUT} value={aspect} onChange={(event) => { if (isAspectOption(event.target.value)) { setAspect(event.target.value); syncGenerativeUrl({ aspect: event.target.value }); } }}>
                          {ASPECT_OPTIONS.map((option) => <option key={option.value} value={option.value}>{bt(option.label.ko, option.label.en)}</option>)}
                        </select>
                      </label>
                    </>
                  ) : null}
                  {kind === "render-to-2d" ? (
                    <label className="grid gap-1 text-xs font-bold text-fg-2 sm:col-span-2">
                      {bt(`변환 강도 ${strength.toFixed(2)}`, `Strength ${strength.toFixed(2)}`)}
                      <input type="range" min={0.15} max={0.8} step={0.05} value={strength} onChange={(event) => setStrength(Number(event.target.value))} className="min-h-11 accent-[var(--color-accent)]" />
                      <span className="flex justify-between text-[11px] font-normal text-fg-3"><span>{bt("원본 구도", "Framing")}</span><span>{bt("2D 스타일", "2D style")}</span></span>
                    </label>
                  ) : null}
                </div>
              </details>

              {kind === "image-to-3d" ? (
                <p className="text-xs text-fg-3">{bt("Hunyuan3D GLB 메시 (리깅·PBR 제외)", "Hunyuan3D GLB mesh (no rigging/PBR)")}</p>
              ) : null}

              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-xs leading-5 text-fg-3" aria-live="polite">{disabledReason}</p>
                <button
                  type="submit"
                  disabled={!canGenerate}
                  className="inline-flex min-h-12 shrink-0 items-center justify-center gap-2 rounded-xl bg-accent px-5 text-sm font-bold text-on-accent shadow-sm hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-45"
                >
                  {inference.busy ? <LoaderCircle size={17} className="animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <Play size={17} aria-hidden="true" />}
                  {inference.busy ? bt("처리 중…", "Working…") : bt("생성 시작", "Start generation")}
                </button>
              </div>
            </div>
          </form>

          <GenerativeResultSection
            headingId={`${formId}-result`}
            job={job}
            history={inference.history}
            result={result}
            busy={inference.busy}
            secondaryButtonClass={SECONDARY_BUTTON}
            bt={bt}
            onCancel={() => void inference.cancel()}
            onLoadResult={() => void inference.loadResult()}
            onLoadHistory={() => void inference.loadHistory()}
            onSelectJob={inference.selectJob}
            onDownloadResult={download}
            onAddVideoToEditor={(generated) =>
              { openToolPanel("edit", true); setIncomingClip({
                id: crypto.randomUUID(),
                blob: generated.blob,
                name: generated.job.artifacts[0]?.name ?? "generated-video.webm",
                scope: mediaScope,
                provenance: {
                  schemaVersion: 1,
                  origin: "ai-generated",
                  provider: "toonstudio-media",
                  providerRequestId: generated.job.id,
                },
              }); }
            }
            onConvertModelTo2d={(generated) => {
              setGlb(new File([generated.blob], `${generated.job.id}.glb`, { type: generated.blob.type }));
              setKind("render-to-2d");
              syncGenerativeUrl({ mode: "render-to-2d" });
              clearImage();
            }}
          />
        </div>

        <StudioDetailSection title={bt("무료 사용량으로 만들기", "Create with free usage")}>
        <CloudCreditPriorityPanel
          manuscriptVisibility={manuscriptVisibility}
          onPublicationChange={onPublicationChange}
          kind={kind}
          prompt={prompt}
          negative={negative}
          aspect={aspect}
          frames={frames}
          strength={strength}
          hasUserApiKey={hasUserApiKey}
          managedRuntimeReady={readiness.state === "ready"}
        />
        </StudioDetailSection>

        <details open={toolPanels.provider} onToggle={(event) => openToolPanel("provider", event.currentTarget.open)} className="border-t border-line">
          <summary className={FOLD_SUMMARY}>{bt("다른 영상 엔진으로 만들기 · 유료 키", "Use another video engine · paid key")}</summary>
        <div id={formId + "-provider"} tabIndex={-1} className="scroll-mt-24 focus-visible:outline-accent">
        <GeneratedVideoProviderPanel key={`provider:${mediaScope}`}
          {...(shotSources ? { shots: shotSources, onClearShots: () => setPreparedShots(null) } : {})}
          {...(image && currentMotionPreparation?.id === "image-" + image.revision ? { imageDirection: currentMotionPreparation.prompt } : {})} ownerId={mediaProject.ownerId} projectId={mediaProject.projectId} image={image?.source ?? null} onProjectChange={selectVideoProject} onGenerated={(value) => setIncomingClip({ ...value, scope: mediaScope })} />
        </div>
        </details>
        <details open={toolPanels.motion} onToggle={(event) => openToolPanel("motion", event.currentTarget.open)} className="border-t border-line">
          <summary className={FOLD_SUMMARY}>{bt("움직임 자세히 만들기", "Build detailed motion")}</summary>
        <Suspense fallback={<p role="status" className="text-sm text-fg-2">{bt("미디어 제작 도구를 여는 중이에요.", "Opening media production tools.")}</p>}>
          <MotionProductionWorkspace key={`motion:${mediaScope}`} ownerId={mediaProject.ownerId} projectId={mediaProject.projectId} image={image?.source ?? null} preparation={currentMotionPreparation}
            onBoard={sendToBoard} boardPending={incomingBoard?.scope === mediaScope} onGenerated={(value) => setIncomingClip({ ...value, scope: mediaScope })} />
        </Suspense>
        </details>
        <details open={toolPanels.edit} onToggle={(event) => openToolPanel("edit", event.currentTarget.open)} className="border-y border-line">
          <summary className={FOLD_SUMMARY}>{bt("영상 이어 붙이고 편집하기", "Join and edit clips")}</summary>
        <div id="creative-video-editor" className="scroll-mt-24"><GeneratedClipEditor key={mediaScope} scope={mediaProject} incoming={incomingClip?.scope === mediaScope ? incomingClip : undefined} onExportProgress={updateVideoExportProgress} /></div>
        </details>
        </> : null}
        </div>
        <div role="region" id={`${formId}-tools-panel`} aria-label={workspaceLabels.tools} hidden={workspace !== "tools"}>
          {toolsOpened ? <Suspense fallback={<p role="status" className="p-6 text-sm text-fg-2">{bt("제작 도구를 여는 중…", "Opening creative tools…")}</p>}>
            <CreativeMediaWorkbench key={mediaScope} ownerId={mediaProject.ownerId} projectId={mediaProject.projectId}
              onLayers={async (file, signal) => {
                signal.throwIfAborted();
                if (currentMediaScope.current !== mediaScope) throw new Error(bt("프로젝트가 바뀌어 레이어 전달을 멈췄어요.", "Layer handoff stopped because the project changed."));
                layerTransfer.current?.abort();
                setIncomingPsd({ id: crypto.randomUUID(), file, scope: mediaScope });
                selectWorkspace("layers");
              }}
              onBoard={sendToBoard}
              onVideo={(artifact, originId, local) => {
                setIncomingClip({ id: crypto.randomUUID(), blob: artifact.blob, name: artifact.name, scope: mediaScope, provenance: local ? { schemaVersion: 1, origin: "unknown", provider: "toonstudio-clay" } : { schemaVersion: 1, origin: "ai-generated", provider: "fal", providerRequestId: originId } });
                selectWorkspace("media");
              }}
              onLayer={async (artifact, targetStage, signal) => {
                layerTransfer.current?.abort(); const controller = new AbortController(); layerTransfer.current = controller;
                const abortTransfer = () => controller.abort();
                signal.addEventListener("abort", abortTransfer, { once: true });
                try {
                  signal.throwIfAborted();
                  const dataUrl = await creativeBlobDataUrl(artifact.blob, controller.signal);
                  signal.throwIfAborted();
                  if (controller.signal.aborted || currentMediaScope.current !== mediaScope) throw new Error(bt("프로젝트가 바뀌어 이미지 전달을 멈췄어요.", "Stopped image handoff because the project changed."));
                  stageContiForLayeredStage({ actorId, documentId: layeredProjectDocumentId(mediaProject.projectId), targetStage, projectTitle: artifact.name, sceneNumber: 1, cutId: crypto.randomUUID(), dataUrl });
                  selectWorkspace("layers");
                } finally {
                  signal.removeEventListener("abort", abortTransfer);
                  if (layerTransfer.current === controller) layerTransfer.current = null;
                }
              }} />
          </Suspense> : null}
        </div>
        <PageExtra>
          <p className="m-0 text-sm text-fg-2">{bt("레이어 작화와 이미지·영상 제작을 이어가요.", "Connect layered artwork with image and video creation.")}</p>
          <SiteArtSurfaceSpotlight cardId="nb-spatial-stage" defaultLensId="workflow" compact />
        </PageExtra>
      </Container>
    </div>
  );
}

function mediaErrorText(error: MediaInferenceError, bt: (ko: string, en: string) => string): string {
  if (error.detail) return error.detail;
  switch (error.kind) {
    case "poll-stopped":
      return bt("상태 자동 확인을 멈췄어요. 작업은 자동으로 다시 생성하지 않아요. ‘내 작업 목록’에서 이어서 확인하세요.", "Stopped checking automatically. Nothing is regenerated. Continue from “Load my jobs”.");
    case "poll-delayed":
      return bt("상태 확인이 지연되고 있어요. 기존 작업 ID는 그대로 유지돼요.", "Status checks are delayed. The existing job ID is kept.");
    case "submit":
      return bt("생성을 접수하지 못했어요. 같은 입력을 다시 제출하면 기존 작업 ID를 재사용해요.", "Couldn't submit. Resubmitting the same input reuses the same job ID.");
    case "result":
      return bt("결과를 불러오지 못했어요.", "Couldn't load the result.");
    case "history":
      return bt("로그인 후 작업 목록을 불러와 주세요.", "Sign in to load your jobs.");
    case "cancel":
      return bt("취소를 확인하지 못했어요.", "Couldn't confirm the cancellation.");
  }
}
