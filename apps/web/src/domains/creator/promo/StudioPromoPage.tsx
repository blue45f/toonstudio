import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";

import { PageExtra } from "@/shared/components/scene/PageExtras";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import { SiteDisclosure } from "@/domains/legal/public/site-disclosure";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { JewelStudioMediaDock } from "@/shared/components/JewelStudioMediaDock";
import { EmptyTeach } from "@/shared/components/library-view-empty";
import { copyText } from "@/shared/lib/copy-text";
import { ArrowLeft, ChevronDown, Clapperboard, Download, Film, ImagePlus, Link2, Music, NotebookPen } from "lucide-react";

import { recordNaturalBrowserSpeechSequence } from "../../../shared/lib/natural-browser-speech";
import { completeAutomaticFreeText } from "../workspace/server-ai-client";
import { usePromoCloudVoiceRecovery } from "./usePromoCloudVoiceRecovery";
import { usePromoDraft } from "./promo-draft";
import { importPromoAudio, importPromoPanels } from "./promo-import";
import { createPromoPoster } from "./promo-poster";
import { createPromoSoundtrack, type PromoSoundtrack } from "./promo-soundtrack";
import { PromoAudioMixer } from "./PromoAudioMixer";
import {
  createPromoHistoryTracker,
  pushPromoSnapshot,
  scopedPromoCoalesceKey,
  type PromoHistoryTracker,
} from "./promo-history";
import { PromoDirectorControls } from "./PromoDirectorControls";
import { PromoDocumentCuts } from "./PromoDocumentCuts";
import { PromoMicrophoneRecorder } from "./PromoMicrophoneRecorder";
import { downloadPromoRemotion } from "./promo-downloads";
import { applyPromoShortPreset, changePromoSeconds, promoSecondsOptions } from "./promo-duration";
import { downloadPromoBlob, importPromoPanel, promoRecorderMime, recordPromoVideo } from "./promo-media";
import { emptyPromoProject, isPromoSeconds, localPromoPlan, parsePromoAiPlan, parsePromoProject, PROMO_ENDING_SECONDS, PROMO_SHORT_MAX_PANELS, PROMO_SHORT_SECONDS, PROMO_STYLES, PROMO_STYLE_LABELS, promoAiPrompt, promoKaraokeVtt, promoMaxPanels, promoShotList, promoSrt, promoTimeline, promoVtt } from "./promo-model";
import { PromoPanelEditor } from "./PromoPanelEditor";
import { PromoPreflight } from "./PromoPreflight";
import { promoPreflight } from "./promo-preflight";
import { PromoPreview } from "./PromoPreview";
import { subStatusText } from "../status-i18n/studio-sub-status-i18n";
import { PROMO_STEP_ANCHOR, promoStepStatuses } from "./promo-steps";
import type { PromoStepId } from "./promo-steps";
import { PromoStepMark, PromoStepNav } from "./PromoStepNav";
import {
  PromoVoiceDirector,
  type PromoVoiceGenerationRequest,
} from "./PromoVoiceDirector";
import {
  buildStudioPromoTimelineCsv,
  downloadStudioPromoCsv,
  parsePromoHookParam,
  parsePromoQualityParam,
  type PromoHookArchetypeId,
} from "./studio-promo-csv";

import type { PromoPanel, PromoProject } from "./promo-model";

import "./promo-studio.css";

import { SHOWCASE_HOME_PATH } from "../publishing/showcase-links";

import { SiteContextualSubNav } from "@/shared/components/site-contextual-subnav";
import { useI18n } from "@/shared/lib/i18n";
import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { toast } from "@/shared/lib/toast-store";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import { PromoHookVisualDiagram, PromoSoundtrackQuickAudition } from "./PromoVisualAudioHud";
import Link from "@/shared/navigation/router-link";

const LazyPromoGoogleFlowBridge = lazyRetry(
  () => import("./PromoGoogleFlowBridge").then((module) => ({ default: module.PromoGoogleFlowBridge })),
  "PromoGoogleFlowBridge",
);
const LazyPromoCardNewsBridge = lazyRetry(
  () => import("./PromoCardNewsBridge").then((module) => ({ default: module.PromoCardNewsBridge })),
  "PromoCardNewsBridge",
);
const LazyPromoImageJobControls = lazyRetry(() =>
  import("./PromoImageJobControls").then((module) => ({ default: module.PromoImageJobControls })),
  "PromoImageJobControls",
);
const PromoLocaleBatch = lazyRetry(() => import("./PromoLocaleBatch").then((module) => ({ default: module.PromoLocaleBatch })), "PromoLocaleBatch");
const LazyStudioPromoBrandBatchPanel = lazyRetry(
  () => import("./batch/StudioPromoBrandBatchPanel").then((module) => ({ default: module.StudioPromoBrandBatchPanel })),
  "StudioPromoBrandBatchPanel",
);

export function StudioPromoPage() {
  const bt = useBilingual("StudioPromoPage");
  const isKo = useI18n((s) => s.lang).startsWith("ko");
  const [searchParams, setSearchParams] = useSearchParams();
  const aiStatus = "자동 무료 AI 우선 · 한도·요청 제한 시 개인 무료 연결";
  const [project, setProject] = useState<PromoProject>(emptyPromoProject);
  const projectRef = useRef(project);
  projectRef.current = project;
  const [undo, setUndo] = useState<PromoProject[]>([]);
  const [redo, setRedo] = useState<PromoProject[]>([]);
  const [splitParts, setSplitParts] = useState<number | "auto">(1);
  const [seekRequest, setSeekRequest] = useState<{ frame: number; token: number }>();
  const draft = usePromoDraft(project, setProject);
  const [phase, setPhase] = useState<"idle" | "import" | "ai" | "record" | "poster" | "voice" | "voice-cloud" | "voice-apply">("idle");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [progress, setProgress] = useState(0);
  const [quality, setQuality] = useState<720 | 1080>(() => parsePromoQualityParam(searchParams.get("quality")));
  const [localeOpen, setLocaleOpen] = useState(false);
  const [brandBatchOpen, setBrandBatchOpen] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [hookArchetype, setHookArchetype] = useState<PromoHookArchetypeId>(() => parsePromoHookParam(searchParams.get("hook")));
  const operation = useRef<AbortController | null>(null);
  const mounted = useRef(true);
  const maxPanels = promoMaxPanels(project.seconds);
  const mime = promoRecorderMime();
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; operation.current?.abort(); };
  }, []);
  useEffect(() => {
    if (!draft.dirty) return;
    const guard = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", guard);
    return () => window.removeEventListener("beforeunload", guard);
  }, [draft.dirty]);
  const syncPromoUrl = (patchUrl: { hook?: PromoHookArchetypeId; quality?: 720 | 1080 }) => {
    const nextHook = patchUrl.hook ?? hookArchetype;
    const nextQuality = patchUrl.quality ?? quality;
    setCopiedLink(false);
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      if (nextHook === "cliffhanger-0to3s") next.delete("hook"); else next.set("hook", nextHook);
      if (nextQuality === 720) next.delete("quality"); else next.set("quality", String(nextQuality));
      return next;
    }, { replace: true });
  };
  const historyTrackerRef = useRef<PromoHistoryTracker | null>(null);
  historyTrackerRef.current ??= createPromoHistoryTracker();
  const apply = (next: PromoProject, coalesceKey?: string) => {
    const previous = projectRef.current;
    if (historyTrackerRef.current?.shouldPush(coalesceKey)) {
      setUndo((history) => pushPromoSnapshot(history, previous));
      setRedo([]);
    }
    projectRef.current = next;
    setProject(next);
  };
  const stepHistory = (direction: "undo" | "redo") => {
    const history = direction === "undo" ? undo : redo;
    const previous = history.at(-1);
    if (!previous) return;
    if (direction === "undo") { setUndo(history.slice(0, -1)); setRedo((items) => [...items.slice(-29), project]); }
    else { setRedo(history.slice(0, -1)); setUndo((items) => [...items.slice(-29), project]); }
    historyTrackerRef.current?.reset();
    projectRef.current = previous;
    setProject(previous); setMessage(direction === "undo" ? "이전 구성을 복원했어요." : "편집을 다시 적용했어요.");
  };
  const patch = (value: Partial<PromoProject>, coalesceKey?: string) => apply({ ...projectRef.current, ...value }, coalesceKey);
  const start = (next: typeof phase): AbortController | null => {
    if (operation.current) return null;
    const controller = new AbortController();
    operation.current = controller;
    setPhase(next); setError(""); setProgress(0);
    return controller;
  };
  const failed = (reason: unknown, signal: AbortSignal) => {
    if (!mounted.current) return;
    if (signal.aborted) setMessage(subStatusText("studio.subStatus.promoPage.workCancelled", "작업을 취소했어요. 원본 프로젝트는 유지돼요."));
    else setError(reason instanceof Error ? reason.message : subStatusText("studio.subStatus.promoPage.workFailed", "작업을 완료하지 못했어요."));
  };
  const finish = (controller: AbortController) => {
    if (operation.current !== controller) return;
    operation.current = null;
    if (mounted.current) setPhase("idle");
  };
  const cloudVoice = usePromoCloudVoiceRecovery({
    getProject: () => projectRef.current,
    onApply: (voiceover) => patch({ voiceover }),
    start: (cacheOnly) => start(cacheOnly ? "voice-apply" : "voice-cloud"),
    finish,
    onError: failed,
    onMessage: setMessage,
    onProgress: setProgress,
  });
  const busy = phase !== "idle" || !draft.ready || cloudVoice.running;
  const uploadPanels = async (files: FileList | null) => {
    if (!files?.length) return;
    const controller = start("import");
    if (!controller) return;
    try {
      if (project.panels.length + files.length * (splitParts === "auto" ? 1 : splitParts) > maxPanels) throw new Error(`${project.seconds}초 영상은 최대 ${maxPanels}컷까지 추가할 수 있어요.`);
      const panels: PromoPanel[] = [];
      for (const file of Array.from(files).sort((a, b) => a.name.localeCompare(b.name, "ko", { numeric: true }))) panels.push(...await importPromoPanels(file, project.panels.length + panels.length, splitParts, controller.signal, maxPanels));
      if (!controller.signal.aborted) { patch({ panels: [...project.panels, ...panels] }); setMessage(`${panels.length}컷을 추가했어요. 컷 설명을 입력하면 AI가 더 정확하게 구성할 수 있어요.`); }
    } catch (reason) { failed(reason, controller.signal); } finally { finish(controller); }
  };
  const importProject = async (file: File | undefined) => {
    if (!file) return;
    const controller = start("import");
    if (!controller) return;
    try {
      if (file.size > 80_000_000) throw new Error("프로젝트 파일은 80MB 이하여야 해요.");
      const next = parsePromoProject(JSON.parse(await file.text()));
      if (!controller.signal.aborted) { apply(next); setMessage("프로젝트를 불러왔어요. 변경 전 상태는 실행 취소로 복원할 수 있어요."); }
    } catch (reason) { failed(reason, controller.signal); } finally { finish(controller); }
  };
  const uploadAudio = async (file: File | undefined) => {
    if (!file) return;
    const controller = start("import");
    if (!controller) return;
    try {
      const { src } = await importPromoAudio(file, controller.signal);
      if (!controller.signal.aborted) { patch({ audio: { src, volume: 0.25 } }); setMessage("BGM을 추가했어요. 영상 길이에 맞춰 반복하고 시작과 끝에 페이드를 적용해요."); }
    } catch (reason) { failed(reason, controller.signal); } finally { finish(controller); }
  };
  const uploadVoice = async (file: File | undefined) => {
    if (!file) return;
    const controller = start("import"); if (!controller) return;
    try {
      const voice = await importPromoAudio(file, controller.signal);
      if (!controller.signal.aborted) { patch({ voiceover: { ...voice, volume: 0.9, startSec: 0 } }); setMessage("내레이션을 추가했어요. 음성 구간에는 BGM을 자동으로 낮춰요."); }
    } catch (reason) { failed(reason, controller.signal); } finally { finish(controller); }
  };
  const importRecordedVoice = async (blob: Blob) => {
    const controller = start("import");
    if (!controller) throw new Error("다른 작업이 끝난 뒤 다시 녹음해 주세요.");
    try {
      const extension = blob.type.includes("mp4") ? "m4a" : blob.type.includes("ogg") ? "ogg" : "webm";
      const file = new File([blob], `toonstudio-microphone.${extension}`, { type: blob.type || "audio/webm" });
      const voice = await importPromoAudio(file, controller.signal);
      if (!controller.signal.aborted) {
        patch({ voiceover: { ...voice, volume: 0.9, startSec: 0 } });
        setMessage("마이크 녹음을 내레이션 트랙에 연결했어요.");
      }
    } catch (reason) { failed(reason, controller.signal); throw reason; } finally { finish(controller); }
  };
  const generateFreeVoice = async (request: PromoVoiceGenerationRequest) => {
    const controller = start("voice"); if (!controller) return;
    try {
      const blob = await recordNaturalBrowserSpeechSequence({ items: request.items, signal: controller.signal });
      if (controller.signal.aborted) throw new DOMException("취소했어요.", "AbortError");
      const extension = blob.type.includes("ogg") ? "ogg" : "webm";
      const file = new File([blob], `toonstudio-system-voice.${extension}`, { type: blob.type || "audio/webm" });
      const voice = await importPromoAudio(file, controller.signal);
      if (!controller.signal.aborted) {
        patch({ voiceover: { ...voice, volume: 0.9, startSec: 0 } });
        setMessage("무료 시스템 음성을 내레이션 트랙에 연결했어요. 영상 저장 전에 미리보기로 발음과 음량을 확인해 주세요.");
      }
    } catch (reason) { failed(reason, controller.signal); } finally { finish(controller); }
  };
  const uploadForeground = async (id: string, file: File) => {
    const controller = start("import"); if (!controller) return;
    try {
      const foreground = await importPromoPanel(file, 0, controller.signal);
      if (!controller.signal.aborted) { patch({ panels: project.panels.map((panel) => panel.id === id ? { ...panel, foregroundSrc: foreground.src } : panel) }); setMessage("전경을 추가했어요. 배경과 다른 속도의 2.5D 움직임을 미리보기에서 확인하세요."); }
    } catch (reason) { failed(reason, controller.signal); } finally { finish(controller); }
  };
  const exportPoster = async (contactSheet: boolean) => {
    const controller = start("poster"); if (!controller) return;
    try {
      const blob = await createPromoPoster(project, contactSheet, controller.signal);
      if (!controller.signal.aborted) { downloadPromoBlob(blob, contactSheet ? "toonstudio-storyboard.png" : "toonstudio-poster.png"); setMessage(contactSheet ? "전체 장면 콘티 시트를 저장했어요." : "첫 장면의 홍보 썸네일을 저장했어요."); }
    } catch (reason) { failed(reason, controller.signal); } finally { finish(controller); }
  };
  const addSoundtrack = (style: PromoSoundtrack) => {
    try { const data = createPromoSoundtrack(project.seconds, style); void uploadAudio(new File([data], `toonstudio-${style}.wav`, { type: "audio/wav" })); }
    catch (reason) { setError(reason instanceof Error ? reason.message : subStatusText("studio.subStatus.promoPage.soundtrackFailed", "사운드트랙을 만들지 못했어요.")); }
  };
  const generate = async () => {
    const controller = start("ai");
    if (!controller) return;
    const timeout = setTimeout(() => controller.abort(), 60_000);
    try {
      const prompt = promoAiPrompt(project);
      const result = await completeAutomaticFreeText(prompt.system, prompt.user, controller.signal);
      if (!result.ok) throw new Error(result.error);
      if (controller.signal.aborted) throw new DOMException("취소했어요.", "AbortError");
      const panels = parsePromoAiPlan(result.data.content, project);
      patch({ panels });
      setMessage("무료 텍스트 AI 구성 적용 · 원본 이미지는 전송하지 않았어요. 공개 전 자막과 순서를 검토해 주세요.");
    } catch (reason) { failed(reason, controller.signal); } finally { clearTimeout(timeout); finish(controller); }
  };
  const exportVideo = async () => {
    const controller = start("record");
    if (!controller) return;
    try {
      const blob = await recordPromoVideo(project, { signal: controller.signal, onProgress: (value) => { if (mounted.current) setProgress(value); }, shortSide: quality });
      if (!controller.signal.aborted) { downloadPromoBlob(blob, `toonstudio-promo.${blob.type.includes("mp4") ? "mp4" : "webm"}`); setMessage(subStatusText("studio.subStatus.promoPage.videoSaved", "영상 파일을 저장했어요. 업로드 전 영상과 BGM을 재생해 확인해 주세요.")); }
    } catch (reason) { failed(reason, controller.signal); } finally { finish(controller); }
  };
  const exportRemotion = () => {
    try { downloadPromoRemotion(project); setMessage(subStatusText("studio.subStatus.promoPage.remotionSaved", "Remotion 프로젝트 ZIP을 저장했어요. 압축 해제 후 README의 명령으로 H.264 MP4를 렌더링할 수 있어요.")); }
    catch (reason) { setError(reason instanceof Error ? reason.message : subStatusText("studio.subStatus.promoPage.exportFailed", "프로젝트 내보내기에 실패했어요.")); }
  };
  const issues = useMemo(() => promoPreflight(project), [project]);
  const steps = useMemo(() => promoStepStatuses(project, issues), [project, issues]);
  const panelInput = useRef<HTMLInputElement>(null);
  const openPromoStep = (id: PromoStepId) => {
    const step = document.getElementById(PROMO_STEP_ANCHOR[id]);
    const fold = step?.closest("details");
    if (fold) fold.open = true;
    (fold ?? step)?.scrollIntoView?.({ block: "start" });
  };
  const handleCopyPromoConfigLink = async () => {
    const suffix = searchParams.toString();
    const url = `${window.location.origin}/showcase/promo${suffix ? `?${suffix}` : ""}`;
    const ok = await copyText(url);
    setCopiedLink(ok);
    toast(ok ? bt("링크를 복사했어요", "Link copied") : bt("링크를 복사하지 못했어요", "Couldn't copy the link"), { tone: ok ? "success" : "error" });
  };
  const handleExportPromoCsv = () => {
    const csv = buildStudioPromoTimelineCsv(project, hookArchetype, quality, issues);
    downloadStudioPromoCsv("toonstudio-promo-timeline.csv", csv);
  };
  const changeSeconds = (value: number) => {
    if (!isPromoSeconds(value)) return;
    const result = changePromoSeconds(project, value);
    if (!result.ok) { setError(result.message); return; }
    setError("");
    apply(result.project);
    if (value === PROMO_SHORT_SECONDS) setMessage(`10초 길이로 바꿨어요. 컷은 최대 ${PROMO_SHORT_MAX_PANELS}개예요. 읽기 시간에 맞춘 상대 길이는 '10초 쇼츠 트레일러' 연출이나 로컬 연출 템플릿을 적용하면 다시 계산돼요.`);
  };
  const applyShortPreset = () => {
    const result = applyPromoShortPreset(project);
    if (!result.ok) { setError(result.message); return; }
    setError("");
    apply(result.project);
    setMessage(`10초 쇼츠 프리셋을 적용했어요. 길이 ${PROMO_SHORT_SECONDS}초(본편 ${PROMO_SHORT_SECONDS - PROMO_ENDING_SECONDS}초 + 마지막 ${PROMO_ENDING_SECONDS}초), 세로 9:16, 하드 컷 전환으로 맞췄어요. 컷 순서와 자막은 그대로예요.`);
  };
  const movePanel = (index: number, direction: -1 | 1) => {
    const panels = [...project.panels];
    const target = index + direction;
    if (target < 0 || target >= panels.length) return;
    const current = panels[index];
    const neighbor = panels[target];
    if (!current || !neighbor) return;
    panels[index] = neighbor; panels[target] = current;
    patch({ panels });
  };
  const attachGoogleFlowPanel = (panel: PromoPanel, summary: string) => {
    if (project.panels.length >= maxPanels) {
      setError(`${project.seconds}초 영상은 최대 ${maxPanels}컷까지 추가할 수 있어요.`);
      return;
    }
    setError("");
    patch({ panels: [...project.panels, panel] });
    setMessage(summary);
  };
  return (
    <div
      className="promo-studio [&_button]:min-h-11 [&_button]:min-w-11 [&_button]:focus-visible:outline-2 [&_button]:focus-visible:outline-offset-2 [&_button]:focus-visible:outline-accent [&_a]:focus-visible:outline-2 [&_a]:focus-visible:outline-offset-2 [&_a]:focus-visible:outline-accent [&_.promo-button-row_button]:!basis-auto"
      data-own-control-size=""
      aria-labelledby="promo-title"
    >
      <SceneHead
        scene="sailscreen"
        size="strip"
        title={bt("예고편 만들기", "Make a trailer")}
        titleId="promo-title"
        corner={<SiteContextualSubNav pathnameOverride="/showcase/promo" />}
        action={project.panels.length && mime
          ? { label: bt("영상 저장", "Save video"), icon: Download, disabled: busy, onSelect: () => { void exportVideo(); } }
          : project.panels.length
            ? { label: bt("내보내기", "Export"), icon: Download, onSelect: () => openPromoStep("export") }
            : { label: bt("컷 추가", "Add panels"), icon: ImagePlus, disabled: busy, onSelect: () => { openPromoStep("cuts"); panelInput.current?.click(); } }}
        moreLabel={bt("더보기", "More")}
        more={[
          { id: "gallery", label: bt("창작 갤러리", "Creator gallery"), icon: ArrowLeft, to: SHOWCASE_HOME_PATH },
          { id: "copy-link", label: copiedLink ? bt("훅·해상도 링크 복사됨", "Copied link") : bt("훅·해상도 링크 복사", "Copy trailer link"), icon: Link2, onSelect: () => { void handleCopyPromoConfigLink(); } },
          { id: "export-csv", label: bt("콘티 타임라인 CSV", "Export timeline CSV"), icon: Download, onSelect: handleExportPromoCsv },
        ]}
      />
      <div>
        <AtelierPageVisualHero
          testId="studio-promo-visual-hero"
          imageSrc="/brand/atelier-page-heroes/studio-promo-screening-atelier-hero.webp"
          jewelIconSrc="/brand/toonstudio-premium-icons/promo.webp"
          imageAlt={bt("웹툰 컷을 예고편 타임라인으로 편집하는 홍보 영상 스튜디오 일러스트", "Illustration of a trailer studio assembling webtoon panels into a moving timeline")}
          eyebrow={bt("모션 예고편 스튜디오", "MOTION COMIC STUDIO")}
          title={bt("웹툰 예고편 바로 만들기", "Build a webtoon trailer right here")}
          subtitle={bt("컷·음악만 고르면 브라우저에서 바로 저장해요.", "Pick your panels and music, then save right from your browser.")}
          chips={[
            { label: bt("길이", "Length"), value: `${project.seconds}${bt("초", "s")}` },
            { label: bt("컷", "Cuts"), value: `${project.panels.length}/${maxPanels}` },
            { label: bt("해상도", "Res"), value: `${quality}p` },
          ]}
          disclosureLabel={bt("제작 안내 · 홍보 경로 바로가기", "Guide & promotion pathways")}
          disclosureCount={6}
        >
          <p className="m-0 tabular-nums">{bt("10 / 15 / 30 / 60초", "10 / 15 / 30 / 60 s")}</p>
          <p className="m-0">{bt("컷을 올리고 분위기를 고르면 예고편, 쇼츠, 모션툰을 이 브라우저에서 바로 만들어 저장해요.", "Add panels, pick a mood, and make trailers, shorts or motion comics right in this browser.")}</p>
          <nav className="promo-button-row" aria-label={bt("영상 홍보 관련 경로", "Video promotion pathways")}>
            <Link href="/community/promote" className="promo-back min-h-11 min-w-11 rounded-lg px-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">{bt("작품 홍보", "Promote")} →</Link>
            <Link href="/promo-library" className="promo-back min-h-11 min-w-11 rounded-lg px-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">{bt("홍보 영상 자료실", "Promo video library")} →</Link>
            <Link href="/cuts/studio" className="promo-back min-h-11 min-w-11 rounded-lg px-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">{bt("숏폼 컷츠 만들기", "Create a Cuts clip")} →</Link>
            <Link href="/studio/motion-webtoon" className="promo-back min-h-11 min-w-11 rounded-lg px-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">{bt("모션 웹툰 스튜디오", "Motion webtoon studio")} →</Link>
            <Link href="/studio" className="promo-back min-h-11 min-w-11 rounded-lg px-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">{bt("내 작업실", "My studio")} →</Link>
          </nav>
          <JewelStudioMediaDock heroId="studio-promo-screening-atelier" ko={isKo} />
        </AtelierPageVisualHero>
      </div>
      <PageExtra>
        <p className="promo-muted m-0">컷에 카메라·전환·입자·자막을 입혀요. 투명 전경을 얹으면 2.5D로 움직여요. 인물 동작·립싱크·새 프레임은 만들지 않아요.</p>
      </PageExtra>
      <p className="promo-draft-status promo-muted m-0" role="status">{draft.status}</p>
      <PromoStepNav steps={steps} panelCount={project.panels.length} onSelect={openPromoStep} />
      <div className="promo-workspace">
        <aside className="promo-output">
          <PromoPreview project={project} disabled={busy} seekRequest={seekRequest} />
          <div className="promo-feedback" aria-live="polite" aria-atomic="true">
            {phase === "ai" ? <p>{subStatusText("studio.subStatus.promoPage.phaseAi", "AI가 홍보 문구와 컷 순서를 구성하고 있어요.")}</p> : null}
            {phase === "poster" ? <p>{subStatusText("studio.subStatus.promoPage.phasePoster", "썸네일과 콘티를 렌더링하고 있어요.")}</p> : null}
            {phase === "import" ? <p>{subStatusText("studio.subStatus.promoPage.phaseImport", "파일을 검사하고 불러오는 중이에요.")}</p> : null}
            {phase === "record" ? <><p>{subStatusText("studio.subStatus.promoPage.phaseRecord", { percent: Math.round(progress * 100) }, "영상 저장 중 · {percent}%")}</p><progress value={progress} max={1} aria-label="영상 저장 진행률" /></> : null}
            {phase === "voice" ? <p>{subStatusText("studio.subStatus.promoPage.phaseVoiceLocal", "무료 시스템 음성을 로컬 오디오 파일로 만들고 있어요. 공유창에서는 현재 탭과 탭 오디오를 선택해 주세요.")}</p> : null}
            {phase === "voice-cloud" || phase === "voice-apply" ? <>
              <p>{phase === "voice-cloud"
                ? subStatusText("studio.subStatus.promoPage.phaseVoiceProgress", { percent: Math.round(progress * 100) }, "클라우드 AI 음성을 자막 타임라인에 맞춰 만드는 중 · {percent}%")
                : formatI18nTemplate(bt("보관한 음성 적용 중 · 추가 생성 없음 · {percent}%", "Applying retained audio · no new generation · {percent}%"), { percent: Math.round(progress * 100) })}</p>
              <progress value={progress} max={1} aria-label={bt("클라우드 음성 작업 진행률", "Cloud audio task progress")} />
            </> : null}
            {!busy ? (message ? <p>{message}</p> : null) : phase !== "idle" ? <button type="button" className="min-h-11 min-w-11 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent" onClick={() => operation.current?.abort()}>작업 취소</button> : <p role="status">{cloudVoice.running ? bt("이전 음성 작업을 마무리하는 중이에요…", "Finishing the previous audio task…") : subStatusText("studio.subStatus.promoPage.draftLoading", "초안을 불러오는 중이에요…")}</p>}
          </div>
          {error ? <p className="promo-error" role="alert">{error}</p> : null}
          <PromoPreflight issues={issues} disabled={busy} onSeek={(frame) => setSeekRequest({ frame, token: Date.now() })} />
        </aside>
        <div className="promo-editing">
          <SiteDisclosure className="promo-fold" title={bt("컷과 장면", "Panels & scenes")} icon={Film} badge={<PromoStepMark step={steps.find((step) => step.id === "cuts")} />}>
          <section className="promo-card" id={PROMO_STEP_ANCHOR.cuts} aria-labelledby="promo-cuts-title">
            <div className="promo-section-head"><h2 id="promo-cuts-title">02 · 컷과 장면 구성</h2><span>{project.panels.length} / {maxPanels}컷</span></div>
            <label htmlFor="promo-split">세로 원고 분할<select id="promo-split" value={splitParts} disabled={busy} onChange={(event) => setSplitParts(event.target.value === "auto" ? "auto" : Number(event.target.value))}><option value="auto">흰 여백 자동 감지 · 원본 보존</option>{[1, 2, 3, 4, 6, 12].map((parts) => <option value={parts} key={parts}>{parts === 1 ? "파일 1개 = 컷 1개" : `파일마다 세로 ${parts}등분`}</option>)}</select></label>
            <label htmlFor="promo-panels" className="promo-upload-label">웹툰 컷 추가 · PNG, JPEG, WebP · 컷당 10MB 이하</label>
            <input ref={panelInput} id="promo-panels" type="file" accept="image/png,image/jpeg,image/webp" multiple disabled={busy} onChange={(event) => { void uploadPanels(event.target.files); event.target.value = ""; }} />
            <PromoDocumentCuts project={project} disabled={busy} onApply={(panels, summary) => { apply({ ...project, panels }); setError(""); setMessage(summary); }} />
            <Suspense fallback={null}>
              <LazyPromoImageJobControls project={project} disabled={busy} onApply={(expected, next, notice, guard) => {
                if (busy || operation.current || !mounted.current || projectRef.current !== expected || !guard()) return false;
                apply(next); setError(""); setMessage(notice); return true;
              }} />
            </Suspense>
            <div className="promo-button-row" role="group" aria-label={bt("콘티 편집 및 실행 취소 동작", "Storyboard editing and history actions")}>
              <button type="button" className="promo-primary min-h-11 min-w-11 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent" disabled={busy || !project.panels.length} onClick={() => void generate()}>자동 무료 AI로 홍보 콘티 구성</button>
              <button type="button" className="min-h-11 min-w-11 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent" disabled={busy || !project.panels.length} onClick={() => { patch({ panels: localPromoPlan(project) }); setMessage("로컬 연출 템플릿을 적용했어요. AI 생성 결과가 아니며 네트워크 요청 없이 동작해요."); }}>로컬 연출 템플릿</button>
              <button type="button" className="min-h-11 min-w-11 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent" disabled={busy || !undo.length} onClick={() => stepHistory("undo")}>실행 취소</button>
              <button type="button" className="min-h-11 min-w-11 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent" disabled={busy || !redo.length} onClick={() => stepHistory("redo")}>다시 실행</button>
            </div>
            <details className="group my-2 rounded-xl border border-line bg-panel/70 px-3 py-1 [word-break:keep-all]">
              <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-xs font-semibold text-fg-2 [&::-webkit-details-marker]:hidden">
                <span>{bt("컷 분할·AI 입력 안내", "Panel splitting & AI input notes")}</span>
                <ChevronDown size={14} aria-hidden="true" className="shrink-0 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none" />
              </summary>
              <div className="grid gap-1.5 border-t border-line/70 py-2">
                <p className="promo-muted m-0">흰색·투명 가로 여백 기준 자동 분할 (원본 보존)</p>
                <p className="promo-muted m-0">{aiStatus} · 텍스트만 전송(원본 이미지 미전송)</p>
              </div>
            </details>
            {!project.panels.length ? (
              <EmptyTeach
                icon={Clapperboard}
                title={subStatusText("studio.subStatus.promoPage.noCutsTitle", "아직 컷이 없어요")}
                desc="3~6컷으로 첫 예고편을 시작해 보세요."
              />
            ) : null}
            <div className="promo-shots">{promoTimeline(project).map((scene, index) => <PromoPanelEditor key={scene.panel.id} scene={scene} index={index} count={project.panels.length} maxPanels={maxPanels} disabled={busy} onSeekFrame={(frame) => setSeekRequest({ frame, token: Date.now() })} onSeek={() => setSeekRequest({ frame: scene.from + Math.floor(scene.duration / 2), token: Date.now() })} onForeground={(file) => { void uploadForeground(scene.panel.id, file); }} onDuplicate={() => {
              if (project.panels.length >= maxPanels) return;
              const panels = [...project.panels]; panels.splice(index + 1, 0, { ...scene.panel, id: crypto.randomUUID() }); patch({ panels });
            }} onChange={(value, field) => patch({ panels: project.panels.map((panel) => panel.id === scene.panel.id ? { ...panel, ...value } : panel) }, scopedPromoCoalesceKey(`panel:${scene.panel.id}`, field))} onMove={(direction) => movePanel(index, direction)} onRemove={() => patch({ panels: project.panels.filter((panel) => panel.id !== scene.panel.id) })} />)}</div>
          </section>
          <Suspense fallback={null}>
            <LazyPromoGoogleFlowBridge
              project={project}
              hookArchetype={hookArchetype}
              maxPanels={maxPanels}
              disabled={busy}
              onAttachPanel={attachGoogleFlowPanel}
              onImportAudioFile={(file) => { void uploadAudio(file); }}
              onStatusMessage={(nextMessage) => setMessage(nextMessage)}
            />
          </Suspense>
          </SiteDisclosure>
          <SiteDisclosure className="promo-fold" title={bt("영상 기획", "Plan")} icon={NotebookPen} badge={<PromoStepMark step={steps.find((step) => step.id === "plan")} />}>
          <fieldset className="promo-card" id={PROMO_STEP_ANCHOR.plan} disabled={busy}>
            <legend>01 · 영상 기획</legend>
            <label htmlFor="promo-work-title">작품 제목</label><input id="promo-work-title" value={project.title} maxLength={80} onChange={(event) => patch({ title: event.target.value }, "field:title")} />
            <label htmlFor="promo-synopsis">줄거리와 홍보 방향</label><textarea id="promo-synopsis" value={project.synopsis} maxLength={2000} rows={3} placeholder="어떤 독자에게, 어떤 매력을 보여주고 싶나요? 스포일러 제외 범위도 적어주세요." onChange={(event) => patch({ synopsis: event.target.value }, "field:synopsis")} />
            <label htmlFor="promo-cta">마지막 2초의 안내 문구</label><input id="promo-cta" value={project.cta} maxLength={80} onChange={(event) => patch({ cta: event.target.value }, "field:cta")} />
            <div className="promo-inline-grid">
              <label htmlFor="promo-ratio">화면 비율<select id="promo-ratio" value={project.ratio} onChange={(event) => patch({ ratio: event.target.value as PromoProject["ratio"] })}><option value="9:16">세로 9:16 · 쇼츠/릴스</option><option value="16:9">가로 16:9 · 예고편</option><option value="1:1">정사각형 1:1 · 피드</option></select></label>
              <label htmlFor="promo-seconds">전체 길이<select id="promo-seconds" aria-describedby="promo-seconds-note" value={project.seconds} onChange={(event) => changeSeconds(Number(event.target.value))}>{promoSecondsOptions(project.panels.length).map((option) => <option key={option.seconds} value={option.seconds} disabled={!option.allowed && option.seconds !== project.seconds}>{option.seconds}초{option.seconds === PROMO_SHORT_SECONDS ? " · 틱톡·쇼츠" : ""}{!option.allowed ? ` · 컷 ${option.maxPanels}개까지` : ""}</option>)}</select></label>
              <label htmlFor="promo-style">연출 분위기<select id="promo-style" value={project.style} onChange={(event) => patch({ style: event.target.value as PromoProject["style"] })}>{PROMO_STYLES.map((style) => <option key={style} value={style}>{PROMO_STYLE_LABELS[style]}</option>)}</select></label>
            </div>
            <p id="promo-seconds-note" className="promo-muted">{project.seconds === PROMO_SHORT_SECONDS
              ? `10초 쇼츠: 본편 ${PROMO_SHORT_SECONDS - PROMO_ENDING_SECONDS}초 + 마지막 ${PROMO_ENDING_SECONDS}초 안내 카드 · 컷은 최대 ${PROMO_SHORT_MAX_PANELS}개 · 컷마다 최소 0.5초를 보장하고 1초 이상을 권장해요.`
              : `전체 길이에 마지막 ${PROMO_ENDING_SECONDS}초 안내 카드가 포함돼요. 컷은 최대 ${maxPanels}개까지 담을 수 있어요.`}</p>
          </fieldset>
          </SiteDisclosure>
          <SiteDisclosure className="promo-fold" title={bt("연출", "Direction")} icon={Clapperboard}>
          <PromoDirectorControls project={project} disabled={busy} onApply={(next) => { apply(next); setError(""); setMessage("연출 프리셋을 적용했어요. 컷별 카메라·자막·효과를 추가로 조절할 수 있어요."); }} onShortPreset={applyShortPreset} onPatch={(value, field) => patch(value, scopedPromoCoalesceKey("presentation", field))} />
        <section
          data-testid="studio-promo-rea-hook-director-bar"
          aria-label={bt("웹툰 예고편 첫 3초 오프닝 훅 연출 프리셋", "Webtoon trailer 3-second opening hook presets")}
          className="text-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <strong className="font-extrabold text-accent">
              {bt("첫 3초 오프닝 훅 연출 프리셋", "First 3-second opening hook presets")}
            </strong>
            <span data-testid="studio-promo-rea-retention-badge" className="rounded-full bg-accent-soft px-2.5 py-0.5 font-mono text-xs font-bold text-accent">
              {bt(
                `비율 ${project.ratio} · ${project.seconds}초 · ${project.panels.length}/${maxPanels}컷 · 권장 오프닝 기준 ${hookArchetype === "cliffhanger-0to3s" ? "88.4%" : hookArchetype === "action-beat-drop" ? "86.1%" : "83.7%"}`,
                `Ratio ${project.ratio} · ${project.seconds}s · ${project.panels.length}/${maxPanels} cuts · Target 3s hold ${hookArchetype === "cliffhanger-0to3s" ? "88.4%" : hookArchetype === "action-beat-drop" ? "86.1%" : "83.7%"}`,
              )}
            </span>
          </div>
          <div className="mt-2.5 grid grid-cols-1 gap-2 sm:flex sm:flex-wrap" role="group" aria-label={bt("예고편 첫 3초 훅 아키타입", "Trailer first 3-second hook archetype")}>
            {([
              { id: "cliffhanger-0to3s", ko: "① 클리프행어 결말 선공개 (0~3초 반전)", en: "1. Cliffhanger cold-open (0–3s)" },
              { id: "worldview-lore-reveal", ko: "② 세계관·배경 시네마틱 타이틀", en: "2. Worldbuilding cinematic title" },
              { id: "character-voice-tease", ko: "③ 캐릭터 핵심 대사·내레이션 오프닝", en: "3. Character voiceover opening" },
              { id: "action-beat-drop", ko: "④ BGM 비트 드롭 & 0.6초 빠른 컷 전환", en: "4. Beat-drop & 0.6s rapid cuts" },
            ] as const).map((hook) => (
              <button
                key={hook.id}
                type="button"
                aria-pressed={hookArchetype === hook.id}
                data-testid={`studio-promo-rea-hook-${hook.id}`}
                onClick={() => { setHookArchetype(hook.id); syncPromoUrl({ hook: hook.id }); }}
                className={`inline-flex min-h-11 min-w-11 items-center justify-start rounded-xl border px-3.5 py-2 text-left text-xs transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent sm:justify-center sm:text-center ${hookArchetype === hook.id ? "border-accent bg-accent-soft font-bold text-fg" : "border-line bg-panel text-fg-2 hover:border-accent/50 hover:text-fg"}`}
              >
                {bt(hook.ko, hook.en)}
              </button>
            ))}
          </div>
          <PromoHookVisualDiagram
            ratio={project.ratio}
            seconds={project.seconds}
            panelCount={project.panels.length}
            maxPanels={maxPanels}
            hookArchetype={hookArchetype}
            isKo={isKo}
          />
          <p data-testid="studio-promo-rea-hook-status" className="mt-2 rounded-xl border border-line bg-panel/70 px-3 py-1.5 text-xs text-fg-2">
            {hookArchetype === "cliffhanger-0to3s"
              ? bt("0.0~1.8초 하이라이트 컷 + 질문형 자막", "0.0–1.8s highlight cut + hook question")
              : hookArchetype === "worldview-lore-reveal"
                ? bt("배경 → 주인공 2.5D 줌인 + 세계관 한 줄", "Wide-to-close 2.5D zoom + world tagline")
                : hookArchetype === "character-voice-tease"
                  ? bt("0.3초 여운 + 캐릭터 대표 대사 동기화", "0.3s beat + synced character line")
                  : bt("120BPM 비트 드롭 + 0.6~0.9초 하드 컷", "120BPM beat-drop + 0.6–0.9s hard cuts")}
          </p>
        </section>
          </SiteDisclosure>
          <SiteDisclosure className="promo-fold" title={bt("음악·내레이션", "Music & narration")} icon={Music} badge={<PromoStepMark step={steps.find((step) => step.id === "sound")} />}>
          <fieldset className="promo-card" id={PROMO_STEP_ANCHOR.sound} disabled={busy}>
            <legend>03 · 배경음악과 내레이션</legend>
            <PromoSoundtrackQuickAudition disabled={busy} isKo={isKo} />
            <div className="promo-button-row" role="group" aria-label={bt("로컬 합성 BGM 생성", "Generate local synth BGM")}><button type="button" className="min-h-11 min-w-11 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent" onClick={() => addSoundtrack("ambient")}>앰비언트 생성</button><button type="button" className="min-h-11 min-w-11 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent" onClick={() => addSoundtrack("pulse")}>펄스 생성</button><button type="button" className="min-h-11 min-w-11 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent" onClick={() => addSoundtrack("suspense")}>서스펜스 생성</button></div>
            <label htmlFor="promo-audio">BGM 파일 · 20MB / 3분 이하 · 사용 권한을 확보한 음원</label><input id="promo-audio" type="file" accept="audio/mpeg,audio/wav,audio/x-wav,audio/ogg,audio/mp4,audio/webm" onChange={(event) => { void uploadAudio(event.target.files?.[0]); event.target.value = ""; }} />
            {project.audio ? <div className="promo-button-row" role="group" aria-label={bt("BGM 음량 및 제거", "BGM volume and removal")}><label htmlFor="promo-volume">BGM 음량 {Math.round(project.audio.volume * 100)}%<input id="promo-volume" type="range" min={0} max={1} step={0.05} value={project.audio.volume} onChange={(event) => { if (project.audio) patch({ audio: { ...project.audio, volume: Number(event.target.value) } }, "audio:volume"); }} /></label><button type="button" className="min-h-11 min-w-11 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent" onClick={() => patch({ audio: null })}>BGM 제거</button></div> : (
              <details className="group my-2 rounded-xl border border-line bg-panel/70 px-3 py-1 [word-break:keep-all]">
                <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-xs font-semibold text-fg-2 [&::-webkit-details-marker]:hidden">
                  <span>{bt("무음 저장·음원 생성 안내", "Silent export & BGM notes")}</span>
                  <ChevronDown size={14} aria-hidden="true" className="shrink-0 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none" />
                </summary>
                <p className="promo-muted m-0 border-t border-line/70 py-2">무음 저장도 가능해요. 위의 합성 BGM은 브라우저에서 생성하며, 사람 목소리를 합성하거나 복제하지 않아요.</p>
              </details>
            )}
            <PromoAudioMixer project={project} disabled={busy} onChange={(mixer, field) => patch({ mixer }, scopedPromoCoalesceKey("mixer", field))} />
            <PromoVoiceDirector project={project} disabled={busy} onChange={(voiceStudio, field) => patch({ voiceStudio }, scopedPromoCoalesceKey("voice-studio", field))} onGenerate={(request) => { void generateFreeVoice(request); }} onGenerateCloud={(request) => { void cloudVoice.run(request); }} cloudRecovery={{ originals: cloudVoice.originals, onApply: (request) => { void cloudVoice.run(request, true); }, onClear: cloudVoice.clear }} />
            <PromoMicrophoneRecorder disabled={busy} onRecorded={importRecordedVoice} />
            <label htmlFor="promo-voice">직접 만든 내레이션 파일 · 20MB / 3분 이하<input id="promo-voice" type="file" accept="audio/mpeg,audio/wav,audio/x-wav,audio/ogg,audio/mp4,audio/webm" onChange={(event) => { void uploadVoice(event.target.files?.[0]); event.target.value = ""; }} /></label>
            {project.voiceover ? <>
              <p className="promo-muted">음성 {project.voiceover.durationSec.toFixed(1)}초 · 반복하지 않고 영상 끝에서 종료 · 내레이션 재생 구간 BGM 자동 감쇠</p>
              <label htmlFor="promo-voice-start">내레이션 시작 {project.voiceover.startSec.toFixed(1)}초<input id="promo-voice-start" type="range" min={0} max={project.seconds - 1} step={0.1} value={Math.min(project.seconds - 1, project.voiceover.startSec)} onChange={(event) => { if (project.voiceover) patch({ voiceover: { ...project.voiceover, startSec: Number(event.target.value) } }, "voice:start"); }} /></label>
              <label htmlFor="promo-voice-volume">음성 음량 {Math.round(project.voiceover.volume * 100)}%<input id="promo-voice-volume" type="range" min={0} max={1} step={0.05} value={project.voiceover.volume} onChange={(event) => { if (project.voiceover) patch({ voiceover: { ...project.voiceover, volume: Number(event.target.value) } }, "voice:volume"); }} /></label>
              {project.voiceover.startSec >= project.seconds ? <p className="promo-error">음성 시작점이 영상 밖에 있어요. 시작 시간을 줄여 주세요.</p> : null}
              <button type="button" className="min-h-11 min-w-11 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent" onClick={() => patch({ voiceover: null })}>내레이션 제거</button>
            </> : null}
          </fieldset>
          </SiteDisclosure>
          <SiteDisclosure className="promo-fold" title={bt("내보내기", "Export")} icon={Download} badge={<PromoStepMark step={steps.find((step) => step.id === "export")} />}>
          <section className="promo-card" id={PROMO_STEP_ANCHOR.export} aria-labelledby="promo-export-title">
            <h2 id="promo-export-title">04 · 내보내기</h2>
            <div className="rounded-xl border border-accent/35 bg-accent-soft/35 p-3.5 [word-break:keep-all]">
              <button type="button" className="promo-primary promo-full mt-0! min-h-11 min-w-11 bg-accent! border-accent! text-on-accent! focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent" disabled={busy || !project.panels.length || !mime} onClick={() => void exportVideo()}>영상 저장 · {mime?.includes("mp4") ? "MP4" : "WebM"}</button>
              <label htmlFor="promo-quality" className="mt-3! mb-0!">브라우저 영상 해상도<select id="promo-quality" value={quality} disabled={busy} onChange={(event) => { const nextQ = Number(event.target.value) as 720 | 1080; setQuality(nextQ); syncPromoUrl({ quality: nextQ }); }}><option value={720}>720p · 빠른 저장</option><option value={1080}>1080p · 높은 해상도</option></select></label>
            </div>
            <div className="promo-button-row" role="group" aria-label={bt("이미지·콘티 시트 저장", "Export still images and storyboard")}>
              <button type="button" className="min-h-11 min-w-11 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent" disabled={busy || !project.panels.length} onClick={() => void exportPoster(false)}>홍보 썸네일 PNG</button>
              <button type="button" className="min-h-11 min-w-11 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent" disabled={busy || !project.panels.length} onClick={() => void exportPoster(true)}>콘티 시트 PNG</button>
            </div>
            <div className="mt-3 rounded-xl border border-line bg-canvas/55 p-3.5 [word-break:keep-all]">
              <p className="m-0 text-xs font-bold text-fg-2">{bt("전문가 · 개발자 포맷 (Remotion · 자막 · JSON)", "Pro & developer formats (Remotion · captions · JSON)")}</p>
              <button type="button" className="promo-full min-h-11 min-w-11 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent" disabled={busy || !project.panels.length} onClick={exportRemotion}>Remotion 프로젝트 ZIP</button>
              <div className="promo-button-row" role="group" aria-label={bt("자막·타임코드·프로젝트 파일 저장", "Export captions, timecodes, and project files")}>
                <button type="button" className="min-h-11 min-w-11 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent" disabled={busy || !project.panels.length} onClick={() => downloadPromoBlob(new Blob([promoSrt(project)], { type: "text/plain;charset=utf-8" }), "toonstudio-captions.srt")}>자막 SRT</button>
                <button type="button" className="min-h-11 min-w-11 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent" disabled={busy || !project.panels.length} onClick={() => downloadPromoBlob(new Blob([promoVtt(project)], { type: "text/vtt;charset=utf-8" }), "toonstudio-captions.vtt")}>자막 VTT</button>
                {project.voiceStudio?.captionMode === "karaoke" ? <button type="button" className="min-h-11 min-w-11 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent" disabled={busy || !project.voiceStudio.clips.length} onClick={() => downloadPromoBlob(new Blob([promoKaraokeVtt(project)], { type: "text/vtt;charset=utf-8" }), "toonstudio-karaoke-captions.vtt")}>단어별 VTT</button> : null}
                <button type="button" className="min-h-11 min-w-11 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent" disabled={busy || !project.panels.length} onClick={() => downloadPromoBlob(new Blob([promoShotList(project)], { type: "application/json" }), "toonstudio-shot-list.json")}>장면·음성 타임코드 JSON</button>
                <button type="button" className="min-h-11 min-w-11 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent" disabled={busy} onClick={() => downloadPromoBlob(new Blob([JSON.stringify(project)], { type: "application/json" }), "toonstudio-promo.json")}>프로젝트 JSON 저장</button>
              </div>
              <label htmlFor="promo-import">프로젝트 JSON 불러오기 (현재 구성 교체)</label><input id="promo-import" type="file" accept="application/json,.json" disabled={busy} onChange={(event) => { void importProject(event.target.files?.[0]); event.target.value = ""; }} />
            </div>
            <details className="group my-2 rounded-xl border border-line bg-panel/70 px-3 py-1 [word-break:keep-all]">
              <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-xs font-semibold text-fg-2 [&::-webkit-details-marker]:hidden">
                <span>{bt("녹화·렌더링·백업 주의사항", "Recording, render & backup notes")}</span>
                <ChevronDown size={14} aria-hidden="true" className="shrink-0 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none" />
              </summary>
              <div className="grid gap-1.5 border-t border-line/70 py-2">
                <p className="promo-muted m-0">{mime ? "실시간 녹화 중 이 탭을 유지해 주세요. 다른 탭으로 이동하면 취소해요. 정확한 프레임 렌더링·H.264 MP4는 Remotion을 사용하세요." : subStatusText("studio.subStatus.promoPage.recordingUnsupported", "이 브라우저는 영상 녹화를 지원하지 않아요. Remotion 프로젝트로 내보낼 수 있어요.")}</p>
                <p className="promo-muted m-0">원본 컷, BGM, 자막, 렌더 코드가 포함돼요. 별도 Node.js 환경에서 MP4로 렌더링하며, 클라우드 서버나 유료 라이선스 구매는 자동 실행하지 않아요.</p>
                <p className="promo-muted m-0">초안은 이 브라우저에 자동 저장해요. 브라우저 데이터 삭제·저장 공간 부족에 대비해 프로젝트 JSON도 백업하세요. 미디어가 포함되므로 공유 대상을 확인하세요.</p>
              </div>
            </details>
            <div className="promo-button-row" role="group" aria-label={bt("완성 영상 배포 동선", "Next steps after exporting")}>
              <Link href="/community/promote/new" className="promo-link-button min-h-11 min-w-11 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">{bt("완성한 트레일러 홍보 글 올리기", "Post your finished trailer")}</Link>
              <Link href="/cuts" className="promo-link-button min-h-11 min-w-11 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">{bt("컷츠 둘러보기", "Browse Cuts")}</Link>
            </div>
          </section>
          <Suspense fallback={null}>
            <LazyPromoCardNewsBridge
              project={project}
              hookArchetype={hookArchetype}
              disabled={busy}
              onStatusMessage={(nextMessage) => setMessage(nextMessage)}
            />
          </Suspense>
          <details className="promo-card promo-locale-details" onToggle={(event) => setLocaleOpen(event.currentTarget.open)}>
            <summary>{bt("로케일별 자막 일괄 출력 · 음성 미리듣기", "Batch captions by locale · voice preview")}</summary>
            {localeOpen ? (
              <Suspense fallback={<p role="status">{bt("로케일 출력 도구를 불러오는 중이에요…", "Loading the locale export tool…")}</p>}>
                <PromoLocaleBatch project={project} disabled={busy} />
              </Suspense>
            ) : null}
          </details>
          <details className="promo-card promo-locale-details" onToggle={(event) => setBrandBatchOpen(event.currentTarget.open)}>
            <summary>{bt("브랜드 키트 일괄 숏츠 · 외부 영상 툴 인계 ZIP", "Brand-kit batch shorts · external video handoff ZIP")}</summary>
            {brandBatchOpen ? (
              <Suspense fallback={<p role="status">{bt("일괄 제작·인계 도구를 불러오는 중이에요…", "Loading batch & handoff tools…")}</p>}>
                <LazyStudioPromoBrandBatchPanel project={project} disabled={busy} onStatusMessage={(nextMessage) => setMessage(nextMessage)} />
              </Suspense>
            ) : null}
          </details>
          </SiteDisclosure>
        </div>
      </div>
    </div>
  );
}
