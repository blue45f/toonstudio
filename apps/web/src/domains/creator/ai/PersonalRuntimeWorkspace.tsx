import { BookOpen, Box, Coins, Cpu, Download, Film, KeyRound, LifeBuoy, LoaderCircle, RefreshCw, Server, Square, X } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { SceneEmpty } from "@/domains/community/public/SceneEmpty";
import { MoreMenu } from "@/shared/components/scene/MoreMenu";
import { useUnifiedAiAuxSettings } from "@/shared/ai/unified-ai-settings";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

import {
  HOME_P2P_MAX_CHUNK_BYTES,
  TURN_FREE_SAFETY_CEILING_GB,
  buildHardwareViewportPreviewPlan,
  guardP2pPayloadAgainstPaidTurn,
} from "../edge-accelerators";

import { AI_RUNTIME_ANCHOR } from "./ai-studio-hub";
import {
  cancelPersonalInferenceJob,
  downloadPersonalInferenceArtifact,
  listPersonalInferenceJobs,
  personalInferenceCapabilities,
  submitPersonalInferenceJob,
  uploadPersonalInferenceAsset,
  type PersonalInferenceCapabilities,
  type PersonalInferenceJob,
  type PersonalInferenceMode,
  type PersonalMediaInferenceMode,
} from "./personal-inference-client";

const INPUT = "min-h-11 w-full rounded-xl border border-line bg-panel px-3 py-2 text-sm text-fg outline-none focus:border-accent focus-visible:ring-2 focus-visible:ring-accent/40";
const BUTTON = "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-line px-3 py-2 text-sm font-bold text-fg-2 hover:bg-raised hover:text-fg disabled:cursor-not-allowed disabled:opacity-50";
const POLL_INTERVAL_MS = 5_000;
const PROMPT_LIMIT = 2_000;

const TERMINAL_STATES: ReadonlySet<PersonalInferenceJob["state"]> = new Set(["succeeded", "failed", "cancelled", "interrupted"]);

const MODES: readonly {
  readonly id: PersonalMediaInferenceMode;
  readonly icon: LucideIcon;
  readonly title: { readonly ko: string; readonly en: string };
  readonly description: { readonly ko: string; readonly en: string };
}[] = [
  { id: "image-to-video", icon: Film, title: { ko: "컷 → 애니메이션", en: "Panel → animation" }, description: { ko: "원본 디자인을 참고한 짧은 움직임을 만들어요.", en: "Creates short motion based on the source design." } },
  { id: "image-to-3d", icon: Box, title: { ko: "2D → 3D", en: "2D → 3D" }, description: { ko: "캐릭터 그림 한 장으로 3D 모형을 만들어요.", en: "Infers a textured GLB from a single character image." } },
  { id: "model-to-2d", icon: Square, title: { ko: "3D → 웹툰 이미지", en: "3D → webtoon image" }, description: { ko: "3D 모형을 웹툰 그림으로 바꿔요.", en: "Converts a GLB render into a webtoon image." } },
];

const JOB_STATE_LABELS: Readonly<Record<PersonalInferenceJob["state"], { readonly ko: string; readonly en: string }>> = {
  queued: { ko: "대기 중", en: "Queued" },
  running: { ko: "변환 중", en: "Running" },
  succeeded: { ko: "완료", en: "Done" },
  failed: { ko: "실패", en: "Failed" },
  cancelled: { ko: "취소됨", en: "Cancelled" },
  interrupted: { ko: "중단됨", en: "Interrupted" },
};

function saveBlob(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  globalThis.setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

function errorMessage(cause: unknown, fallback: string): string {
  return cause instanceof Error ? cause.message : fallback;
}

/**
 * 사용자가 통합 AI 설정에 등록한 Creator Runtime으로 영상·3D 변환을 직접 요청하는 작업대.
 * 다른 GPU·모델·키로 자동 전환하지 않고, 같은 요청을 숨은 재시도로 다시 보내지 않는다.
 */
export function PersonalRuntimeWorkspace() {
  const bt = useBilingual("PersonalInferencePage");
  const aux = useUnifiedAiAuxSettings();
  const configured = Boolean(aux.settings.creatorRuntimeBaseUrl && aux.settings.creatorRuntimeToken);

  const [mode, setMode] = useState<PersonalMediaInferenceMode>("image-to-video");
  const [file, setFile] = useState<File | null>(null);
  const [prompt, setPrompt] = useState(() => bt("캐릭터의 외형과 색상을 유지하고 자연스럽게 눈을 깜빡이며 옷자락이 움직여요.", "Keep the character's look and colors; blink naturally while the clothes sway."));
  const [negative, setNegative] = useState("");
  const [seed, setSeed] = useState(42);
  const [frames, setFrames] = useState(49);
  const [steps, setSteps] = useState(30);
  const [strength, setStrength] = useState(0.45);
  const [yaw, setYaw] = useState(0);
  const [capabilities, setCapabilities] = useState<PersonalInferenceCapabilities | null>(null);
  const [jobs, setJobs] = useState<PersonalInferenceJob[]>([]);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const operation = useRef<AbortController | null>(null);

  const refresh = useCallback(async (signal?: AbortSignal) => {
    if (!configured) {
      setCapabilities(null);
      setJobs([]);
      return;
    }
    const [nextCapabilities, nextJobs] = await Promise.all([
      personalInferenceCapabilities(signal),
      listPersonalInferenceJobs(signal),
    ]);
    if (!signal?.aborted) {
      setCapabilities(nextCapabilities);
      setJobs(nextJobs);
    }
  }, [configured]);

  useEffect(() => {
    const controller = new AbortController();
    setError("");
    void refresh(controller.signal).catch((cause: unknown) => {
      if (!controller.signal.aborted) setError(errorMessage(cause, bt("내 컴퓨터 상태를 확인하지 못했어요.", "Couldn't check the cloud inference runtime status.")));
    });
    const timer = globalThis.setInterval(() => {
      if (!document.hidden && configured) void refresh(controller.signal).catch(() => undefined);
    }, POLL_INTERVAL_MS);
    return () => {
      controller.abort();
      globalThis.clearInterval(timer);
      operation.current?.abort();
    };
  }, [aux.revision, bt, configured, refresh]);

  const modeReady = capabilities?.engines[mode]?.configured === true;
  const localGpuGuardSummary = useMemo(() => {
    const directGuard = guardP2pPayloadAgainstPaidTurn({
      localCandidateType: "srflx",
      remoteCandidateType: "srflx",
      channel: "tiles",
      payloadKind: "tile-binary",
      payloadBytes: HOME_P2P_MAX_CHUNK_BYTES,
      chunkBytes: HOME_P2P_MAX_CHUNK_BYTES,
      e2eeVerified: true,
      monthlyTurnUsedGb: 0,
      monthlyTurnSafetyCeilingGb: TURN_FREE_SAFETY_CEILING_GB,
    });
    const previewPlan = buildHardwareViewportPreviewPlan({
      supportedHardwareCodecs: ["AV1", "VP9", "H.264"],
      targetWidth: 1920,
      targetHeight: 1080,
      targetFps: 60,
      localIceCandidateType: "srflx",
      remoteIceCandidateType: "srflx",
    });
    return { directGuard, previewPlan };
  }, []);

  const start = async () => {
    if (!file || busy || !configured) return;
    const controller = new AbortController();
    operation.current = controller;
    setBusy(true);
    setProgress(0);
    setError("");
    try {
      setNotice(bt("원본을 내 컴퓨터로 보내고 빠진 곳이 없는지 확인하고 있어요.", "Uploading the source to the managed cloud runtime in chunks and verifying with SHA-256…"));
      const assetId = await uploadPersonalInferenceAsset(file, controller.signal, setProgress);
      const job = await submitPersonalInferenceJob({
        mode,
        assets: [assetId],
        prompt: prompt.slice(0, PROMPT_LIMIT),
        negativePrompt: negative.slice(0, PROMPT_LIMIT),
        captions: [file.name.replace(/\.[^.]+$/u, "").slice(0, 800)],
        seed,
        frames,
        steps,
        strength,
        yaw,
      }, crypto.randomUUID(), controller.signal);
      setJobs((current) => [job, ...current.filter((item) => item.id !== job.id)]);
      setNotice(bt("내 컴퓨터가 작업을 받았어요. 같은 요청을 다시 보내지 않아요.", "The cloud runtime accepted the job. The same request won't be auto-resubmitted."));
    } catch (cause) {
      setError(errorMessage(cause, bt("만들기를 시작하지 못했어요.", "Couldn't start the cloud inference job.")));
    } finally {
      operation.current = null;
      setBusy(false);
    }
  };

  const cancel = async (job: PersonalInferenceJob) => {
    try {
      const next = await cancelPersonalInferenceJob(job.id);
      setJobs((current) => current.map((item) => item.id === next.id ? next : item));
    } catch (cause) {
      setError(errorMessage(cause, bt("취소 요청에 실패했어요.", "The cancel request failed.")));
    }
  };

  const download = async (job: PersonalInferenceJob, artifact: PersonalInferenceJob["artifacts"][number]) => {
    const controller = new AbortController();
    operation.current = controller;
    setBusy(true);
    setProgress(0);
    setError("");
    try {
      const blob = await downloadPersonalInferenceArtifact(job, artifact, controller.signal, setProgress);
      saveBlob(blob, artifact.name);
      setNotice(bt("결과 파일이 온전히 왔어요. 원고에 넣기 전에 모양과 권리를 확인하세요.", "SHA-256 integrity of the result file verified. Review its form and rights before importing into Studio."));
    } catch (cause) {
      setError(errorMessage(cause, bt("결과 파일을 받지 못했어요.", "Couldn't download the result file.")));
    } finally {
      operation.current = null;
      setBusy(false);
    }
  };

  const modeTitle = (id: PersonalInferenceMode) => {
    if (id === "storyboard-images") return bt("콘티 이미지 생성", "Storyboard images");
    const entry = MODES.find((item) => item.id === id);
    return entry ? bt(entry.title.ko, entry.title.en) : id;
  };

  const settingsHref = "/settings/ai?source=inference&section=advanced";
  const activeMode = MODES.find((item) => item.id === mode);
  const form = (
        <section id="ai-generation-settings" aria-labelledby="ai-generation-settings-title" className="scroll-mt-24">
          <h3 id="ai-generation-settings-title" className="sr-only">{bt("생성 설정", "Generation settings")}</h3>
          <div className="grid gap-4">
            <div className="flex flex-wrap items-center gap-3">
              <MoreMenu
                label={bt(`${activeMode?.title.ko ?? ""}, 변환 방식`, `${activeMode?.title.en ?? ""}, conversion modes`)}
                text={activeMode ? bt(activeMode.title.ko, activeMode.title.en) : undefined}
                items={MODES.map((item) => ({
                  id: item.id,
                  icon: item.icon,
                  label: bt(item.title.ko, item.title.en),
                  active: item.id === mode,
                  onSelect: () => { setMode(item.id); setFile(null); },
                }))}
              />
              <span className={cn("text-sm font-semibold", modeReady ? "text-good" : "text-fg-2")}>
                {modeReady ? capabilities?.engines[mode]?.model : bt("모델 준비 필요", "Model not ready")}
              </span>
            </div>
            {activeMode ? <p className="m-0 text-sm text-fg-2">{bt(activeMode.description.ko, activeMode.description.en)}</p> : null}
            <label className="grid gap-1 text-sm font-bold text-fg">{bt("원본 파일", "Source file")}
              <input className={INPUT} type="file" accept={mode === "model-to-2d" ? ".glb,model/gltf-binary" : "image/png,image/jpeg,image/webp"} onChange={(event) => setFile(event.target.files?.[0] ?? null)} />
            </label>
            <label className="grid gap-1 text-sm font-bold text-fg">{bt("연출·그림 설명", "Direction & image description")}
              <textarea className={cn(INPUT, "min-h-28")} maxLength={PROMPT_LIMIT} value={prompt} onChange={(event) => setPrompt(event.target.value)} />
            </label>
            <details className="border-y border-line text-sm">
              <summary className="min-h-11 cursor-pointer content-center font-bold">{bt("세부 조절", "Fine controls")}</summary>
              <div className="grid gap-3 pb-4">
            <label className="grid gap-1 text-sm font-bold text-fg">{bt("피하고 싶은 표현", "Expressions to avoid")}
                <textarea className={INPUT} maxLength={PROMPT_LIMIT} value={negative} onChange={(event) => setNegative(event.target.value)} />
              </label>

                <label>{bt("같은 결과 번호", "Seed")}<input className={INPUT} type="number" min={0} max={2_147_483_647} value={seed} onChange={(event) => setSeed(Number(event.target.value))} /></label>
                <label>{bt("그리는 횟수", "Steps")}<input className={INPUT} type="number" min={10} max={50} value={steps} onChange={(event) => setSteps(Number(event.target.value))} /></label>
                {mode === "image-to-video" ? <label>{bt("프레임", "Frames")}<select className={INPUT} value={frames} onChange={(event) => setFrames(Number(event.target.value))}><option value={33}>33</option><option value={49}>49</option><option value={81}>81</option></select></label> : null}
                {mode === "model-to-2d" ? <><label>{bt("스타일 강도", "Style strength")}<input className={INPUT} type="number" min={0.15} max={0.85} step={0.05} value={strength} onChange={(event) => setStrength(Number(event.target.value))} /></label><label>{bt("시점", "View angle")}<input className={INPUT} type="number" min={-180} max={180} step={15} value={yaw} onChange={(event) => setYaw(Number(event.target.value))} /></label></> : null}
              </div>
            </details>
            <button type="button" className={cn(BUTTON, "border-accent bg-accent text-on-accent hover:bg-accent hover:text-on-accent hover:opacity-90")} disabled={!configured || !file || busy || !modeReady} onClick={() => void start()}>
              {busy ? <LoaderCircle size={16} className="animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <Server size={16} aria-hidden="true" />} {bt("만들기", "Create")}
            </button>
            {!configured || !modeReady ? (
              <p className="text-xs leading-5 text-fg-3">
                {!configured
                  ? bt("컴퓨터를 연결하면 만들 수 있어요.", "Connect your computer to create.")
                  : bt("내 컴퓨터에 이 방식의 모델이 아직 없어요.", "Your computer doesn't have a model for this yet.")}
              </p>
            ) : null}
            {busy ? <button type="button" className={BUTTON} onClick={() => operation.current?.abort()}><X size={15} aria-hidden="true" /> {bt("현재 전송 중지", "Stop current transfer")}</button> : null}
            {busy ? <progress className="w-full accent-[var(--color-accent)]" max={100} value={progress} aria-label={bt("전송 진행률", "Transfer progress")}>{progress}%</progress> : null}
          </div>
        </section>
  );

  return (
    <section id={AI_RUNTIME_ANCHOR} aria-labelledby="ai-runtime-title" className="scroll-mt-24 space-y-5 outline-none!">
      <header className="flex items-center gap-2">
        <h2 id="ai-runtime-title" className="mr-auto text-xl font-bold text-fg">
          {bt("내 컴퓨터로 만들기", "Create on my computer")}
        </h2>
        <span className="inline-flex items-center gap-2 text-sm font-bold text-fg">
          <span aria-hidden="true" className={cn("size-2.5 rounded-full", configured ? "bg-good" : "border-2 border-warn")} />
          {configured ? bt("연결됨", "Connected") : bt("연결 전", "Not connected")}
        </span>
        <MoreMenu
          label={bt("컴퓨터 연결 더보기", "More for this computer")}
          items={[
            { id: "settings", label: bt("연결 설정", "Connection settings"), icon: Server, to: settingsHref },
            { id: "devices", label: bt("내 기기 점검", "Check my devices"), icon: Cpu, to: "/devices" },
            { id: "ollama", label: bt("Ollama 연결 안내", "Ollama guide"), icon: BookOpen, to: "/integrations" },
            { id: "help", label: bt("연결 문제 풀기", "Fix connection issues"), icon: LifeBuoy, to: "/help" },
          ]}
        />
      </header>

      {notice ? <p className="m-0 text-sm text-fg-2" role="status">{notice}</p> : null}
      {error ? <p className="m-0 border-l-4 border-bad pl-3 text-sm text-fg" role="alert">{error}</p> : null}

      {configured ? (
        <div className="grid gap-8 lg:grid-cols-2">
          {form}
          <section aria-labelledby="ai-runtime-jobs-title">
            <div className="flex items-center justify-between gap-2">
              <h3 id="ai-runtime-jobs-title" className="text-lg font-bold text-fg">{bt("만든 것", "Results")}</h3>
              <button type="button" className={BUTTON} aria-label={bt("새로고침", "Refresh")} onClick={() => void refresh().catch((cause: unknown) => setError(errorMessage(cause, bt("새로고침 실패", "Refresh failed"))))}><RefreshCw size={16} aria-hidden="true" /></button>
            </div>
            {jobs.length ? (
            <ul className="mt-4 grid gap-3">{jobs.map((job) => {
              const state = JOB_STATE_LABELS[job.state];
              return (
                <li key={job.id} className="rounded-xl border border-line bg-panel p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <strong className="text-sm text-fg">{modeTitle(job.mode)}</strong>
                      <p className="mt-1 text-xs text-fg-2">{bt(state.ko, state.en)} · {job.progress}% · {job.stage}</p>
                    </div>
                    {!TERMINAL_STATES.has(job.state) ? <button type="button" className={BUTTON} onClick={() => void cancel(job)}>{bt("취소", "Cancel")}</button> : null}
                  </div>
                  {job.error ? <p className="mt-2 text-xs text-bad">{job.error}</p> : null}
                  {job.artifacts.map((artifact) => <button key={artifact.name} type="button" className={cn(BUTTON, "mt-3")} onClick={() => void download(job, artifact)} disabled={busy}><Download size={15} aria-hidden="true" /> {artifact.name}</button>)}
                </li>
              );
            })}</ul>
            ) : (
              <SceneEmpty scene="film" text={bt("그림을 고르고 만들기를 눌러요", "Pick an image and press Create")} />
            )}
          </section>
        </div>
      ) : (
        <>
          <SceneEmpty
            scene="plug"
            text={bt("내 컴퓨터를 연결하면 시작해요", "Connect your computer to start")}
            action={{ label: bt("컴퓨터 연결", "Connect computer"), icon: Server, to: settingsHref }}
          >
            <p className="m-0 flex flex-wrap justify-center gap-x-4 gap-y-1 text-sm font-semibold text-fg-2">
              <span className="inline-flex items-center gap-1.5"><Coins size={16} aria-hidden="true" />{bt("내 비용만", "Only your cost")}</span>
              <span className="inline-flex items-center gap-1.5"><KeyRound size={16} aria-hidden="true" />{bt("주소와 암호", "Address and key")}</span>
            </p>
          </SceneEmpty>
          <details className="border-y border-line">
            <summary className="flex min-h-12 cursor-pointer items-center text-base font-bold text-fg">{bt("만들 것 미리 적기", "Prepare your request")}</summary>
            <div className="max-w-2xl pb-5">{form}</div>
          </details>
        </>
      )}

      <details data-local-home-gpu-bridge-card="true" className="border-b border-line">
        <summary className="flex min-h-12 cursor-pointer items-center text-base font-bold text-fg">{bt("연결하는 법", "How to connect")}</summary>
        <div className="grid max-w-3xl gap-3 pb-5">
          <p className="m-0 text-sm leading-6 text-fg-2">{bt("AI 설정에서 내 컴퓨터(Creator Runtime) 주소와 32자 이상의 토큰을 적으세요. CORS는 ToonStudio origin만 허용하세요.", "In AI settings, enter your Creator Runtime address and a token of 32+ characters. Allow only the ToonStudio origin in CORS.")}</p>
          <p className="m-0 text-sm leading-6 text-fg-2">{bt("브라우저가 내 컴퓨터로 바로 보내요. ToonStudio에 내는 돈은 없고, 유료 서비스로 넘기거나 몰래 다시 보내지 않아요.", "Your browser talks straight to your computer. Nothing is billed by ToonStudio, passed to paid services, or resent silently.")}</p>
          <p className="m-0 text-sm leading-6 text-fg-2 [word-break:keep-all]">
            {bt(
              `클라우드 서버 대신 집 PC 터미널에서 \`npx toonstudio gpu-pair --serve\`를 켜면 STUN 우선 직결(${localGpuGuardSummary.previewPlan.selectedCodec} 프리뷰 · 월 ${TURN_FREE_SAFETY_CEILING_GB}GB TURN 컷오프 · 초과 과금 ₩0)으로 로컬 AI와 GPU를 연결합니다.`,
              `Run \`npx toonstudio gpu-pair --serve\` on your home PC for STUN-first direct pairing (${localGpuGuardSummary.previewPlan.selectedCodec} preview · ${TURN_FREE_SAFETY_CEILING_GB}GB TURN cap · $0 overage) with local Ollama.`,
            )}
          </p>
        </div>
      </details>
    </section>
  );
}
