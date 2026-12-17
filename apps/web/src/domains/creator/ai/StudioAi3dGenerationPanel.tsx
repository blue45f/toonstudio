import {
  formatI18nTemplate,
  translateCurrentStaticSourceText,
} from "@/shared/lib/i18n-bilingual-copy";
import { Box, Image, Images, Palette, ShieldCheck, Type } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import {
  STUDIO_3D_INLINE_INPUT_MAX_BYTES,
  Studio3dGenerationHttpClient,
  Studio3dGenerationRequestError,
  studioFileToGenerationInput,
  type Studio3dGenerationCreateInput,
  type Studio3dGenerationJob,
  type Studio3dGenerationMode,
  type Studio3dGenerationProviderId,
} from "./studio-3d-generation-client";
import {
  STUDIO_3D_PROVIDERS,
  STUDIO_3D_PROVIDER_LABELS,
  studio3dMaxReferenceImages,
  studio3dProviderOptions,
  type Studio3dQualityPreset,
} from "./studio-3d-provider-options";
import { StudioAiConnectionBadge } from "./StudioAiConnectionBadge";
import { aiStatusText } from "./studio-ai-status-i18n";
import { formatStudio3dByteLimit, resolveStudio3dUploadLimitPolicy } from "../import-safety/studio-3d-upload-limit-policy";
import { downloadCreatorBlob } from "../studio-shell/creator-essentials/creator-essentials-download";

const TERMINAL = new Set(["ready", "failed", "cancelled", "expired"]);

const MODE_LABELS: Readonly<Record<Studio3dGenerationMode, string>> = Object.freeze({
  "text-to-3d": "텍스트 → 3D",
  "image-to-3d": "이미지 → 3D",
  "multiview-to-3d": "멀티뷰 → 3D",
  "texture-only": "모델 재질 생성",
});

const MODE_ICONS: Readonly<Record<Studio3dGenerationMode, typeof Type>> = Object.freeze({
  "text-to-3d": Type,
  "image-to-3d": Image,
  "multiview-to-3d": Images,
  "texture-only": Palette,
});

const DIAGRAM_MODES: readonly { readonly id: Studio3dGenerationMode; readonly label: string; readonly y: number }[] = [
  { id: "text-to-3d", label: "텍스트", y: 12 },
  { id: "image-to-3d", label: "1장 이미지", y: 34 },
  { id: "multiview-to-3d", label: "다각도", y: 56 },
  { id: "texture-only", label: "재질", y: 78 },
];

function Ai3dWorkflowDiagram({ activeMode }: { readonly activeMode: Studio3dGenerationMode }) {
  return (
    <div className="rounded-xl border border-line bg-panel/60 p-2.5 [word-break:keep-all]">
      <div className="mb-1.5 flex items-center justify-between gap-2 text-xs">
        <span className="inline-flex items-center gap-1.5 font-semibold text-fg">
          <Box size={14} aria-hidden="true" className="text-accent" />
          입력 → 3D 메쉬 &amp; Rights 검증 경로
        </span>
        <span className="inline-flex items-center gap-1 text-[11px] text-fg-3">
          <Box size={13} aria-hidden="true" /> GLB
        </span>
      </div>
      <svg
        viewBox="0 0 340 94"
        role="img"
        aria-label="텍스트, 1장 이미지, 다각도, 재질 입력에서 3D 메쉬 생성과 Rights 검증까지 이어지는 4모드 흐름"
        className="h-auto w-full"
      >
        {DIAGRAM_MODES.map((item) => {
          const active = item.id === activeMode;
          const cy = item.y + 8;
          return (
            <g key={item.id}>
              <path
                d={`M 92 ${cy} C 122 ${cy}, 126 47, 152 47`}
                fill="none"
                stroke={active ? "var(--color-accent)" : "var(--color-line)"}
                strokeWidth={active ? 1.8 : 1.1}
                strokeDasharray={active ? undefined : "3 2"}
              />
              <rect
                x="6"
                y={item.y - 2}
                width="86"
                height="18"
                rx="6"
                fill={active ? "var(--color-accent)" : "var(--color-card)"}
                fillOpacity={active ? 0.16 : undefined}
                stroke={active ? "var(--color-accent)" : "var(--color-line-strong)"}
                strokeWidth={active ? 1.3 : 1}
              />
              <text
                x="49"
                y={item.y + 10}
                textAnchor="middle"
                fontSize="9.5"
                fontWeight={active ? "700" : "500"}
                fill={active ? "var(--color-accent)" : "var(--color-fg-2)"}
              >
                {item.label}
              </text>
            </g>
          );
        })}
        <line x1="232" y1="47" x2="254" y2="47" stroke="var(--color-good)" strokeWidth="1.6" />
        <rect x="152" y="25" width="80" height="44" rx="9" fill="var(--color-card)" stroke="var(--color-accent)" strokeWidth="1.3" />
        <text x="192" y="44" textAnchor="middle" fontSize="10" fontWeight="700" fill="var(--color-fg)">3D 메쉬</text>
        <text x="192" y="59" textAnchor="middle" fontSize="8.5" fill="var(--color-fg-3)">형상 · 재질</text>
        <rect x="254" y="25" width="80" height="44" rx="9" fill="var(--color-good)" fillOpacity={0.14} stroke="var(--color-good)" strokeWidth="1.3" />
        <text x="294" y="44" textAnchor="middle" fontSize="9.5" fontWeight="700" fill="var(--color-good)">Rights 검증</text>
        <text x="294" y="59" textAnchor="middle" fontSize="8.5" fill="var(--color-fg-2)">GLB 등록</text>
      </svg>
    </div>
  );
}

const PIPELINE_STEPS = ["입력·제출", "형상·재질", "수집·검증", "GLB 완료"] as const;

function resolvePipelineStepIndex(state: Studio3dGenerationJob["state"] | undefined, busy: boolean): number {
  if (!state) return busy ? 0 : -1;
  if (state === "queued" || state === "uploading") return 0;
  if (state === "generating-geometry" || state === "generating-texture") return 1;
  if (state === "downloading" || state === "validating") return 2;
  if (state === "importing" || state === "ready") return 3;
  return 1;
}

function Ai3dProgressStageBar({ job, busy }: { readonly job: Studio3dGenerationJob | null; readonly busy: boolean }) {
  const activeStep = resolvePipelineStepIndex(job?.state, busy);
  const terminalIssue = job?.state === "failed" || job?.state === "cancelled" || job?.state === "expired";
  const ready = job?.state === "ready";
  return (
    <div className="space-y-1.5 rounded-lg border border-line/70 bg-panel/45 p-2 [word-break:keep-all]">
      <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-fg-2">
        <span className="inline-flex items-center gap-1">
          <ShieldCheck size={13} aria-hidden="true" className={ready ? "text-good" : "text-accent"} />
          4단계 3D 생성 파이프라인
        </span>
        <span className="tabular-nums text-fg-3">
          {activeStep < 0 ? "대기" : `${activeStep + 1}/4`}
        </span>
      </div>
      <div className="grid grid-cols-4 gap-1">
        {PIPELINE_STEPS.map((label, index) => {
          const done = activeStep > index || ready;
          const current = activeStep === index && !ready;
          const barClass = terminalIssue && current
            ? "bg-bad"
            : done
              ? "bg-good"
              : current
                ? "bg-accent"
                : "bg-line";
          return (
            <div key={label} className="space-y-1">
              <div className={`h-1.5 w-full rounded-full ${barClass}`} />
              <span className={`block text-[11px] leading-tight ${current ? "font-bold text-fg" : done ? "font-semibold text-good" : "text-fg-3"}`}>
                {label}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

const STATE_LABELS: Readonly<Record<Studio3dGenerationJob["state"], string>> = Object.freeze({
  queued: "대기 중",
  uploading: "입력 전송 중",
  "generating-geometry": "형상 생성 중",
  "generating-texture": "재질 생성 중",
  downloading: "결과 수집 중",
  validating: "안전성 검증 중",
  importing: "내부 자산 등록 중",
  ready: "사용 준비 완료",
  failed: "생성 실패",
  cancelled: "취소됨",
  expired: "기한 만료",
});

const STATE_LABEL_KEYS: Readonly<Record<Studio3dGenerationJob["state"], string>> = Object.freeze({
  queued: "studio.aiStatus.gen3d.queued",
  uploading: "studio.aiStatus.gen3d.uploading",
  "generating-geometry": "studio.aiStatus.gen3d.generatingGeometry",
  "generating-texture": "studio.aiStatus.gen3d.generatingTexture",
  downloading: "studio.aiStatus.gen3d.downloading",
  validating: "studio.aiStatus.gen3d.validating",
  importing: "studio.aiStatus.gen3d.importing",
  ready: "studio.aiStatus.gen3d.ready",
  failed: "studio.aiStatus.gen3d.failed",
  cancelled: "studio.aiStatus.gen3d.cancelled",
  expired: "studio.aiStatus.gen3d.expired",
});

export interface StudioAi3dGenerationPanelProps {
  readonly client: Studio3dGenerationHttpClient;
  readonly availableProviders?: readonly Studio3dGenerationProviderId[];
  readonly onInsertArtifact?: (job: Studio3dGenerationJob, blob: Blob) => Promise<void> | void;
  readonly onSaveArtifact?: (job: Studio3dGenerationJob, blob: Blob) => Promise<void> | void;
  readonly onOpenTextureEditor?: (job: Studio3dGenerationJob, blob: Blob) => Promise<void> | void;
  readonly className?: string;
}

function uniqueRequestKey(): string {
  return `studio-3d-${Date.now()}-${crypto.getRandomValues(new Uint32Array(1))[0]?.toString(36) ?? "0"}`;
}

function providerLabel(value: string): string {
  const provider = STUDIO_3D_PROVIDERS.find((item) => item === value);
  return provider ? STUDIO_3D_PROVIDER_LABELS[provider] : value;
}

export function StudioAi3dGenerationPanel({
  client,
  availableProviders = STUDIO_3D_PROVIDERS,
  onInsertArtifact,
  onSaveArtifact,
  onOpenTextureEditor,
  className = "",
}: StudioAi3dGenerationPanelProps) {
  const [mode, setMode] = useState<Studio3dGenerationMode>("text-to-3d");
  const [prompt, setPrompt] = useState("");
  const [files, setFiles] = useState<readonly File[]>([]);
  const [modelFile, setModelFile] = useState<File | null>(null);
  const [preset, setPreset] = useState<Studio3dQualityPreset>("webtoon");
  const [selectedProvider, setProvider] = useState<Studio3dGenerationProviderId>(availableProviders[0] ?? "hyper3d-rodin");
  const provider = availableProviders.includes(selectedProvider) ? selectedProvider : availableProviders[0] ?? selectedProvider;
  const [advanced, setAdvanced] = useState(false);
  const [seed, setSeed] = useState(73);
  const [targetFaceCount, setTargetFaceCount] = useState(20_000);
  const [job, setJob] = useState<Studio3dGenerationJob | null>(null);
  const [history, setHistory] = useState<readonly Studio3dGenerationJob[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState("");
  const [pollPaused, setPollPaused] = useState(false);
  const [pollResume, setPollResume] = useState(0);
  const abortRef = useRef<AbortController | null>(null);
  const pollAbortRef = useRef<AbortController | null>(null);
  const operationRef = useRef(0);
  const mountedRef = useRef(false);
  const submissionRef = useRef<{ readonly fingerprint: string; readonly key: string } | null>(null);
  const activeJobId = job && !TERMINAL.has(job.state) ? job.id : null;
  const options = useMemo(() => studio3dProviderOptions(provider, preset, seed, advanced ? targetFaceCount : undefined),
    [advanced, preset, provider, seed, targetFaceCount]);
  const maxImages = studio3dMaxReferenceImages(provider);
  const maxPromptLength = provider === "meshy-3d" ? 800 : 1_024;

  const local3dLimitLabel = useMemo(
    () => formatStudio3dByteLimit(resolveStudio3dUploadLimitPolicy().maxLocalModelBytes),
    [],
  );
  const expectedFileCount = mode === "image-to-3d" ? 1 : mode === "multiview-to-3d" ? 2 : mode === "texture-only" && provider !== "meshy-3d" ? 1 : 0;
  const textureSupported = provider !== "tripo-3d";
  const meshStyleValid = provider !== "meshy-3d" || mode !== "texture-only" || (files.length === 1) !== (prompt.trim().length > 0);
  const inputBytes = files.reduce((total, file) => total + file.size, modelFile?.size ?? 0);
  const inputWithinBudget = inputBytes <= STUDIO_3D_INLINE_INPUT_MAX_BYTES;
  const inputValid =
    availableProviders.length > 0 && inputWithinBudget && prompt.trim().length <= maxPromptLength && meshStyleValid &&
    (mode !== "text-to-3d" || prompt.trim().length > 0) &&
    (mode === "text-to-3d" || files.length >= expectedFileCount) &&
    (mode !== "multiview-to-3d" || files.length <= maxImages) &&
    (mode !== "texture-only" || (textureSupported && modelFile !== null));

  useEffect(() => {
    mountedRef.current = true;
    let alive = true;
    const operation = operationRef.current;
    const controller = new AbortController();
    void client.list(controller.signal).then((items) => {
      if (!alive) return;
      setHistory((current) => [...current, ...items.filter((item) => !current.some((saved) => saved.id === item.id))]);
      const active = items.find((item) => !TERMINAL.has(item.state));
      if (active && operationRef.current === operation) setJob((current) => current ?? active);
    }).catch(() => undefined);
    return () => {
      alive = false;
      mountedRef.current = false;
      operationRef.current += 1;
      controller.abort();
      abortRef.current?.abort();
      pollAbortRef.current?.abort();
    };
  }, [client]);

  useEffect(() => {
    if (!activeJobId) return;
    const controller = new AbortController();
    pollAbortRef.current = controller;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let failures = 0;
    const advance = async () => {
      if (controller.signal.aborted) return;
      try {
        const next = await client.advance(activeJobId, controller.signal);
        if (controller.signal.aborted || !mountedRef.current) return;
        setJob((current) => current?.id === next.id && next.generation >= current.generation ? next : current);
        setHistory((current) => current.some((item) => item.id === next.id && item.generation > next.generation)
          ? current : [next, ...current.filter((item) => item.id !== next.id)]);
        setError(null);
        setPollPaused(false);
        failures = 0;
        if (!TERMINAL.has(next.state)) timer = setTimeout(() => void advance(), 4_000);
      } catch (caught) {
        if (controller.signal.aborted || !mountedRef.current) return;
        setError(caught instanceof Error ? caught.message : String(caught));
        failures += 1;
        const transient = caught instanceof TypeError || (caught instanceof Studio3dGenerationRequestError &&
          (caught.status === 429 || caught.status >= 500));
        if (!transient || failures >= 4) { setPollPaused(true); return; }
        const retryAfter = caught instanceof Studio3dGenerationRequestError ? caught.retryAfterMs ?? 0 : 0;
        timer = setTimeout(() => void advance(), Math.max(retryAfter, Math.min(30_000, 4_000 * 2 ** failures)));
      }
    };
    timer = setTimeout(() => void advance(), pollResume > 0 ? 0 : 4_000);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [activeJobId, client, pollResume]);

  const create = async () => {
    if (!inputValid || busy || abortRef.current || activeJobId) return;
    setBusy(true);
    setError(null);
    setStatusMessage("입력 검증 및 제출 중");
    const controller = new AbortController();
    abortRef.current = controller;
    const operation = ++operationRef.current;
    const current = () => mountedRef.current && !controller.signal.aborted && operationRef.current === operation;
    try {
      const encodedImages = await Promise.all(
        files.map((file, index) => studioFileToGenerationInput(file, STUDIO_3D_INLINE_INPUT_MAX_BYTES, `view-${index + 1}`)),
      );
      const encodedModel = modelFile
        ? await studioFileToGenerationInput(modelFile, STUDIO_3D_INLINE_INPUT_MAX_BYTES)
        : undefined;
      if (!current()) return;
      const input: Studio3dGenerationCreateInput = {
          mode,
          ...(prompt.trim() ? { prompt: prompt.trim() } : {}),
          ...(encodedImages.length > 0 ? { images: encodedImages } : {}),
          ...(encodedModel ? { model: encodedModel } : {}),
          transport: "byok",
          options,
      };
      const fingerprint = JSON.stringify(input);
      if (submissionRef.current?.fingerprint !== fingerprint) submissionRef.current = { fingerprint, key: uniqueRequestKey() };
      const next = await client.create(input, submissionRef.current.key, controller.signal);
      if (!current()) return;
      submissionRef.current = null;
      setJob(next);
      setPollPaused(false);
      setHistory((current) => [next, ...current.filter((item) => item.id !== next.id)]);
      setStatusMessage(aiStatusText(STATE_LABEL_KEYS[next.state], STATE_LABELS[next.state]));
    } catch (caught) {
      if (current()) setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      if (current()) setBusy(false);
      if (abortRef.current === controller) abortRef.current = null;
    }
  };

  const cancel = async () => {
    if (!job || TERMINAL.has(job.state) || busy || abortRef.current) return;
    pollAbortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const operation = ++operationRef.current;
    const current = () => mountedRef.current && !controller.signal.aborted && operationRef.current === operation;
    setBusy(true);
    try {
      const next = await client.cancel(job.id, controller.signal);
      if (!current()) return;
      setJob(next);
      setPollPaused(false);
      setHistory((current) => [next, ...current.filter((item) => item.id !== next.id)]);
      setStatusMessage("3D 생성 작업을 취소했어요.");
    } catch (caught) {
      if (current()) { setError(caught instanceof Error ? caught.message : String(caught)); setPollPaused(true); }
    } finally {
      if (current()) setBusy(false);
      if (abortRef.current === controller) abortRef.current = null;
    }
  };

  const withArtifact = async (
    action: ((job: Studio3dGenerationJob, blob: Blob) => Promise<void> | void) | undefined,
  ) => {
    if (!job?.artifactRevision || !action || busy || abortRef.current) return;
    const controller = new AbortController();
    abortRef.current = controller;
    const operation = ++operationRef.current;
    const current = () => mountedRef.current && !controller.signal.aborted && operationRef.current === operation;
    setBusy(true);
    setError(null);
    try {
      const blob = await client.downloadArtifact(job.artifactRevision.id, controller.signal);
      if (!current()) return;
      await action(job, blob);
    } catch (caught) {
      if (current()) setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      if (current()) setBusy(false);
      if (abortRef.current === controller) abortRef.current = null;
    }
  };

  return (
    <section
      aria-label={translateCurrentStaticSourceText("domains.creator.ai.StudioAi3dGenerationPanel", "ko", "AI 3D 생성")}
      className={formatI18nTemplate(translateCurrentStaticSourceText("domains.creator.ai.StudioAi3dGenerationPanel", "en", "flex min-h-0 flex-col gap-3 rounded-xl border border-line bg-card p-3 text-fg {v0}"), { v0: String(className) })}
      data-studio-ai-3d-generation-panel="true"
    >
      <header>
        <h3 className="text-sm font-bold">{translateCurrentStaticSourceText("domains.creator.ai.StudioAi3dGenerationPanel", "ko", "AI 3D 생성")}</h3>
        <StudioAiConnectionBadge kind="provider-ready" detail={aiStatusText("studio.aiStatus.gen3d.selectedProvider", { provider: STUDIO_3D_PROVIDER_LABELS[provider] }, "{provider} 개인 키로 생성해요.")} className="mt-1" />
        <p className="mt-1 text-xs leading-relaxed text-fg-3">
          {aiStatusText("studio.aiStatus.gen3d.blenderWorkflow", "텍스트나 이미지로 만들고, 완성된 GLB를 장면·소재함·Blender에서 사용하세요.")}</p>
      </header>

      <div className="flex gap-1 overflow-x-auto" role="tablist" aria-label={translateCurrentStaticSourceText("domains.creator.ai.StudioAi3dGenerationPanel", "ko", "3D 생성 입력 방식")}>
        {(Object.keys(MODE_LABELS) as Studio3dGenerationMode[]).map((item) => {
          const ModeIcon = MODE_ICONS[item];
          return (
            <button
              key={item}
              type="button"
              role="tab"
              aria-selected={mode === item}
              disabled={busy || (item === "texture-only" && !textureSupported)}
              onClick={() => {
                setMode(item);
                setFiles([]);
                setModelFile(null);
                setError(null);
              }}
              className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full border border-line px-3 text-xs aria-selected:border-accent aria-selected:bg-accent/10"
            >
              <ModeIcon size={14} aria-hidden="true" className="shrink-0" />
              {MODE_LABELS[item]}
            </button>
          );
        })}
      </div>

      <Ai3dWorkflowDiagram activeMode={mode} />

      {mode === "text-to-3d" || mode === "texture-only" ? (
        <label className="grid gap-1 text-xs font-semibold">
          {translateCurrentStaticSourceText("domains.creator.ai.StudioAi3dGenerationPanel", "ko", "생성 설명")}<textarea
            aria-label={translateCurrentStaticSourceText("domains.creator.ai.StudioAi3dGenerationPanel", "ko", "생성 설명")}
            value={prompt}
            onChange={(event) => setPrompt(event.currentTarget.value)}
            maxLength={maxPromptLength}
            disabled={busy}
            rows={3}
            placeholder={mode === "texture-only" ? translateCurrentStaticSourceText("domains.creator.ai.StudioAi3dGenerationPanel", "ko", "예: 따뜻한 목재와 황동 장식") : translateCurrentStaticSourceText("domains.creator.ai.StudioAi3dGenerationPanel", "ko", "예: 웹툰 교실 배경용 단정한 학생 책상")}
            className="min-h-24 rounded-lg border border-line bg-panel p-2 font-normal"
          />
          <span className="text-right font-normal text-fg-3">{prompt.length} / {maxPromptLength}</span>
        </label>
      ) : null}

      {mode !== "text-to-3d" ? (
        <label className="grid gap-1 text-xs font-semibold">
          {mode === "multiview-to-3d" ? aiStatusText("studio.aiStatus.gen3d.referenceCount", { max: maxImages }, "참조 이미지 2–{max}장") : translateCurrentStaticSourceText("domains.creator.ai.StudioAi3dGenerationPanel", "ko", "참조 이미지 1장")}
          <input
            type="file"
            accept="image/*"
            multiple={mode === "multiview-to-3d"}
            disabled={busy}
            onChange={(event) => setFiles(Array.from(event.currentTarget.files ?? []))}
            className="min-h-11 rounded-lg border border-line bg-panel p-2"
          />
        </label>
      ) : null}
      {mode === "multiview-to-3d" && files.length > maxImages ? <p role="alert" className="text-xs text-bad">
        {aiStatusText("studio.aiStatus.gen3d.tooManyImages", { max: maxImages }, "이 공급자는 참조 이미지를 최대 {max}장까지 받아요. 이미지를 다시 선택해 주세요.")}
      </p> : null}
      {mode === "multiview-to-3d" && provider === "tripo-3d" ? <p className="text-xs text-fg-3">
        {aiStatusText("studio.aiStatus.gen3d.tripoViewOrder", "정면 → 왼쪽 → 뒷면 → 오른쪽 순서로 2–4장을 선택하세요.")}
      </p> : null}
      {mode === "texture-only" && provider === "meshy-3d" ? <p className="text-xs text-fg-3">
        {aiStatusText("studio.aiStatus.gen3d.textureStyle", "재질 설명이나 참조 이미지 중 한 가지만 입력하세요.")}
      </p> : null}
      {!textureSupported ? <p className="text-xs text-fg-3">
        {aiStatusText("studio.aiStatus.gen3d.tripoTextureNotice", "Tripo의 기존 모델 재질 편집은 Tripo Studio에서 진행하세요.")}
      </p> : null}

      {mode === "texture-only" ? (
        <label className="grid gap-1 text-xs font-semibold">
          {translateCurrentStaticSourceText("domains.creator.ai.StudioAi3dGenerationPanel", "ko", "원본 3D 모델")}<input
            type="file"
            accept=".glb,model/gltf-binary"
            disabled={busy}
            onChange={(event) => setModelFile(event.currentTarget.files?.[0] ?? null)}
            className="min-h-11 rounded-lg border border-line bg-panel p-2"
          />
        </label>
      ) : null}

      {mode !== "text-to-3d" ? (
        <p className={`rounded-lg border px-2.5 py-2 text-xs leading-relaxed ${inputWithinBudget ? "border-line bg-panel/50 text-fg-3" : "border-bad/35 bg-bad/10 text-bad"}`}>
          현재 전송 방식은 선택한 이미지와 모델 합계 10MB까지 지원해요. 선택됨 {(inputBytes / 1024 / 1024).toFixed(1)}MB / 10MB.
          서버 AI 인라인 전송은 10MB 계약으로 제한되지만, 더 큰 3D 모델(최대 {local3dLimitLabel})은 3D 배경·VRM 라이브러리에서 로컬 OPFS 우선으로 즉시 작업할 수 있어요.
        </p>
      ) : null}

      <div className="grid gap-2 sm:grid-cols-2">
        <label className="grid gap-1 text-xs font-semibold">
          {translateCurrentStaticSourceText("domains.creator.ai.StudioAi3dGenerationPanel", "ko", "품질 프리셋")}<select disabled={busy} value={preset} onChange={(event) => setPreset(event.currentTarget.value as typeof preset)} className="min-h-11 rounded-lg border border-line bg-panel px-2">
            <option value="blockout">{translateCurrentStaticSourceText("domains.creator.ai.StudioAi3dGenerationPanel", "ko", "빠른 블록아웃")}</option>
            <option value="webtoon">{translateCurrentStaticSourceText("domains.creator.ai.StudioAi3dGenerationPanel", "ko", "웹툰 기본")}</option>
            <option value="line-tone">{translateCurrentStaticSourceText("domains.creator.ai.StudioAi3dGenerationPanel", "ko", "선화·톤용")}</option>
            <option value="character">{translateCurrentStaticSourceText("domains.creator.ai.StudioAi3dGenerationPanel", "ko", "캐릭터·포즈용")}</option>
            <option value="quality">{translateCurrentStaticSourceText("domains.creator.ai.StudioAi3dGenerationPanel", "ko", "고품질 소재")}</option>
          </select>
        </label>
        <label className="grid gap-1 text-xs font-semibold">
          {translateCurrentStaticSourceText("domains.creator.ai.StudioAi3dGenerationPanel", "ko", "처리 경로")}<select
            aria-label="처리 경로"
            data-testid="studio-ai-3d-provider-select"
            value={provider}
            disabled={busy}
            onChange={(event) => {
              const next = availableProviders.find((item) => item === event.currentTarget.value);
              if (!next) return;
              setProvider(next);
              if (next === "tripo-3d" && mode === "texture-only") { setMode("text-to-3d"); setFiles([]); setModelFile(null); }
            }}
            className="min-h-11 rounded-lg border border-line bg-panel px-2 font-normal text-fg-2"
          >
            {availableProviders.map((item) => <option key={item} value={item}>{STUDIO_3D_PROVIDER_LABELS[item]}</option>)}
          </select>
        </label>
      </div>

      <details onToggle={(event) => setAdvanced(event.currentTarget.open)} className="rounded-lg border border-line bg-panel/50">
        <summary className="flex min-h-11 cursor-pointer items-center px-3 text-xs font-bold">{translateCurrentStaticSourceText("domains.creator.ai.StudioAi3dGenerationPanel", "ko", "고급 형상 설정")}</summary>
        <div className="grid gap-3 border-t border-line p-3 sm:grid-cols-2">
          <label className="grid gap-1 text-xs">{translateCurrentStaticSourceText("domains.creator.ai.StudioAi3dGenerationPanel", "en", "Seed")}<input type="number" min={0} max={65535} value={seed} onChange={(event) => setSeed(Math.max(0, Math.min(65_535, Number(event.currentTarget.value))))} className="min-h-11 rounded-lg border border-line bg-card px-2" /></label>
          <label className="grid gap-1 text-xs">{translateCurrentStaticSourceText("domains.creator.ai.StudioAi3dGenerationPanel", "ko", "목표 face 수")}<input type="number" min={500} max={2000000} value={targetFaceCount} onChange={(event) => setTargetFaceCount(Math.max(500, Math.min(2_000_000, Number(event.currentTarget.value))))} className="min-h-11 rounded-lg border border-line bg-card px-2" /></label>
        </div>
      </details>

      <div className="rounded-lg border border-warn/30 bg-warn/10 p-2 text-xs leading-relaxed text-fg-2">
        <strong>{translateCurrentStaticSourceText("domains.creator.ai.StudioAi3dGenerationPanel", "ko", "실행 전 확인")}</strong> {translateCurrentStaticSourceText("domains.creator.ai.StudioAi3dGenerationPanel", "ko", "· 외부 전송 있음 · 예상 비용 ")}{preset === "quality" ? translateCurrentStaticSourceText("domains.creator.ai.StudioAi3dGenerationPanel", "ko", "높음") : preset === "blockout" ? translateCurrentStaticSourceText("domains.creator.ai.StudioAi3dGenerationPanel", "ko", "낮음") : translateCurrentStaticSourceText("domains.creator.ai.StudioAi3dGenerationPanel", "ko", "보통")} {translateCurrentStaticSourceText("domains.creator.ai.StudioAi3dGenerationPanel", "ko", "· 결과 URL은 장기 저장하지 않고 서버가 즉시 내부 자산 revision으로 수집해요.")}</div>

      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => void create()} disabled={!inputValid || busy || Boolean(job && !TERMINAL.has(job.state))} className="min-h-11 flex-1 rounded-lg bg-accent px-4 text-xs font-bold text-on-accent disabled:opacity-50">
          {busy ? translateCurrentStaticSourceText("domains.creator.ai.StudioAi3dGenerationPanel", "ko", "처리 중…") : translateCurrentStaticSourceText("domains.creator.ai.StudioAi3dGenerationPanel", "ko", "3D 생성 시작")}
        </button>
        {job && !TERMINAL.has(job.state) ? (
          <button type="button" disabled={busy} onClick={() => void cancel()} className="min-h-11 rounded-lg border border-bad/40 px-4 text-xs font-bold text-bad disabled:opacity-50">{translateCurrentStaticSourceText("domains.creator.ai.StudioAi3dGenerationPanel", "ko", "취소")}</button>
        ) : null}
      </div>

      <Ai3dProgressStageBar job={job} busy={busy} />
      <div
        aria-label="현재 3D 생성 상태"
        aria-live="polite"
        aria-busy={Boolean(job && !TERMINAL.has(job.state))}
        role="status"
        className="rounded-lg border border-line/70 bg-panel/45 px-2.5 py-2 text-xs text-fg-2"
      >
        {job ? `${aiStatusText(STATE_LABEL_KEYS[job.state], STATE_LABELS[job.state])} · ${providerLabel(job.request.provider)} · ${aiStatusText("studio.aiStatus.gen3d.appBudget", { amount: job.estimatedCredits }, "앱 작업 예산 {amount}")}` : statusMessage}
      </div>
      {job && (job.state === "failed" || job.state === "expired" || job.state === "cancelled") ? (
        <div role="alert" data-testid="studio-ai-3d-terminal-issue" className="grid gap-1 rounded-lg border border-bad/30 bg-bad/10 p-2 text-xs leading-relaxed text-fg-2 [word-break:keep-all]">
          {job.terminalReason && job.terminalReason !== "user-cancelled" ? (
            <p><strong className="text-bad">{aiStatusText("studio.aiStatus.gen3d.failureReason", "실패 이유")}</strong> · {job.terminalReason}</p>
          ) : null}
          <p>{job.state === "cancelled" && job.terminalReason === "user-cancelled"
            ? aiStatusText("studio.aiStatus.gen3d.userCancelled", "직접 취소한 작업이에요. 크레딧이 차감된 경우 이미 제출된 작업이라 돌려주지 않아요. 내 키로 실행한 작업은 크레딧 차감이 없어요.")
            : aiStatusText("studio.aiStatus.gen3d.failureRefund", "크레딧이 차감된 작업이면 차감액을 자동으로 돌려줘요. 내 키로 실행한 작업은 크레딧 차감이 없어요. 다시 실행하면 새 작업으로 시작해요.")}</p>
        </div>
      ) : null}
      {error ? <p role="alert" className="rounded-lg border border-bad/30 bg-bad/10 p-2 text-xs text-bad">{error}</p> : null}
      {pollPaused && activeJobId ? <button type="button" disabled={busy} onClick={() => {
        setError(null); setPollPaused(false); setPollResume((value) => value + 1);
      }} className="min-h-11 rounded-lg border border-line px-3 text-xs font-semibold disabled:opacity-50">
        {aiStatusText("studio.aiStatus.gen3d.resumePolling", "기존 작업 상태 다시 확인")}
      </button> : null}

      {job?.state === "ready" && job.artifactRevision ? (
        <div className="grid gap-2 rounded-xl border border-good/35 bg-good/10 p-3">
          <strong className="text-xs text-good">{translateCurrentStaticSourceText("domains.creator.ai.StudioAi3dGenerationPanel", "ko", "검증된 GLB revision 준비 완료")}</strong>
          <span className="break-all font-mono text-xs text-fg-3">{job.artifactRevision.contentHashSha256}</span>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={busy} onClick={() => void withArtifact((item, blob) => downloadCreatorBlob(blob, `${item.id.replace(/[^a-zA-Z0-9._-]/gu, "-")}.glb`))} className="min-h-11 rounded-lg border border-line px-3 text-xs font-bold disabled:opacity-50">{aiStatusText("studio.aiStatus.gen3d.downloadGlb", "GLB 다운로드")}</button>
            {onInsertArtifact ? <button type="button" disabled={busy} onClick={() => void withArtifact(onInsertArtifact)} className="min-h-11 rounded-lg bg-accent px-3 text-xs font-bold text-on-accent disabled:opacity-50">{translateCurrentStaticSourceText("domains.creator.ai.StudioAi3dGenerationPanel", "ko", "장면에 삽입")}</button> : null}
            {onSaveArtifact ? <button type="button" disabled={busy} onClick={() => void withArtifact(onSaveArtifact)} className="min-h-11 rounded-lg border border-line px-3 text-xs font-bold disabled:opacity-50">{translateCurrentStaticSourceText("domains.creator.ai.StudioAi3dGenerationPanel", "ko", "소재로 저장")}</button> : null}
            {onOpenTextureEditor ? <button type="button" disabled={busy} onClick={() => void withArtifact(onOpenTextureEditor)} className="min-h-11 rounded-lg border border-line px-3 text-xs font-bold disabled:opacity-50">{translateCurrentStaticSourceText("domains.creator.ai.StudioAi3dGenerationPanel", "ko", "텍스처 편집")}</button> : null}
          </div>
        </div>
      ) : null}

      {history.length > 0 ? (
        <details className="rounded-lg border border-line">
          <summary className="flex min-h-11 cursor-pointer items-center px-3 text-xs font-bold">{translateCurrentStaticSourceText("domains.creator.ai.StudioAi3dGenerationPanel", "ko", "생성 작업 내역 ")}{history.length}{translateCurrentStaticSourceText("domains.creator.ai.StudioAi3dGenerationPanel", "ko", "건")}</summary>
          <ul className="max-h-48 overflow-y-auto border-t border-line p-2 text-xs">
            {history.slice(0, 20).map((item) => (
              <li key={item.id} className="flex min-h-11 items-center justify-between gap-2 border-b border-line/50 last:border-0">
                <button type="button" disabled={busy} onClick={() => {
                  operationRef.current += 1; pollAbortRef.current?.abort(); setJob(item);
                  setError(null); setPollPaused(false); setPollResume((value) => value + 1);
                }} className="min-h-11 min-w-0 flex-1 truncate text-left disabled:opacity-50">{MODE_LABELS[item.request.mode]} · {aiStatusText(STATE_LABEL_KEYS[item.state], STATE_LABELS[item.state])}</button>
                <span className="shrink-0 text-fg-3">{aiStatusText("studio.aiStatus.gen3d.appBudget", { amount: item.estimatedCredits }, "앱 작업 예산 {amount}")}</span>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </section>
  );
}
