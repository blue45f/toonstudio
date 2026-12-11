import { useEffect, useId, useRef, useState } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { GeneratedVideoOutputControls } from "./GeneratedVideoOutputControls";
import { generatedVideoMime } from "./generated-video-media";
import { DEFAULT_GENERATED_VIDEO_OUTPUT, type GeneratedVideoOutputSettings } from "./generated-video-output";
import type { MotionProductionRuntime } from "./motion-production-context";
import { downloadMotionOriginal } from "./motion-production-original";
import type { MotionWorkflowDocument } from "./motion-workflow";
import { motionWorkflowExportSource, motionWorkflowPathFingerprint } from "./motion-workflow-execution";

const BUTTON = "min-h-11 min-w-11 rounded-xl border border-line bg-card px-3 py-2 text-sm font-semibold text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50";
interface Props {
  readonly source: ReturnType<typeof motionWorkflowExportSource>;
  readonly nodeId: string;
  readonly runtime: Pick<MotionProductionRuntime, "scope" | "current" | "manager" | "readWorkflowState">;
  readonly draft: () => { readonly graph: MotionWorkflowDocument; readonly dirty: boolean; readonly saving: boolean };
  readonly captureStored: () => () => Promise<MotionWorkflowDocument | null>;
  readonly blocked: boolean;
  readonly runLocal: (run: () => Promise<void>) => Promise<void>;
  readonly onNotice: (message: string) => void;
}

/** 변환 중 다른 탭에서 원본 연결이나 저장 버전이 바뀌어도 이전 결과를 전달하지 않는다. */
function captureExport({ source, nodeId, draft, captureStored, runtime }: Props, signal: AbortSignal) {
  const stored = captureStored();
  const path = motionWorkflowPathFingerprint(draft().graph, nodeId);
  const expected = source.job;
  const checkDraft = () => {
    if (signal.aborted || !runtime.current()) throw new DOMException("Aborted", "AbortError");
    const { graph, dirty, saving } = draft();
    if (dirty || saving || motionWorkflowPathFingerprint(graph, nodeId) !== path) {
      throw new Error("내보낼 경로가 바뀌었어요. 현재 흐름을 저장하고 다시 변환해 주세요.");
    }
    return graph;
  };
  const verify = async () => {
    checkDraft();
    const [saved, state] = await Promise.all([stored(), runtime.readWorkflowState()]);
    const graph = checkDraft();
    if (state.scope !== runtime.scope || !saved || motionWorkflowPathFingerprint(saved, nodeId) !== path) {
      throw new Error("계정·작품이나 저장한 흐름이 바뀌었어요. 기록을 다시 읽고 변환해 주세요.");
    }
    const latest = motionWorkflowExportSource(graph, nodeId, state);
    const job = latest.job;
    if (job.id !== expected.id || job.scope !== expected.scope || job.fingerprint !== expected.fingerprint
      || job.providerId !== expected.providerId || !job.artifact || !expected.artifact || job.artifact.hash !== expected.artifact.hash
      || job.artifact.mime !== expected.artifact.mime || latest.requestedFormat !== source.requestedFormat || latest.formatMatches) {
      throw new Error("내보낼 영상 원본이 바뀌었어요. 실행 기록을 다시 확인해 주세요.");
    }
  };
  return { verify, checkDraft };
}

export function MotionWorkflowExport(props: Props) {
  const { source, blocked, runLocal, onNotice, runtime } = props;
  const t = useBilingual("studio.motion.workflow.export");
  const id = useId();
  const work = useRef<AbortController | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [outputSettings, setOutputSettings] = useState<GeneratedVideoOutputSettings>(DEFAULT_GENERATED_VIDEO_OUTPUT);
  const [includeSourceAudio, setIncludeSourceAudio] = useState(true);
  useEffect(() => () => { work.current?.abort(); work.current = null; }, []);
  const format = source.requestedFormat;
  if (source.formatMatches || (format !== "mp4" && format !== "webm")) return null;
  const convert = () => runLocal(async () => {
    const manager = runtime.manager;
    if (!manager || work.current) return;
    const controller = new AbortController();
    const { signal } = controller;
    work.current = controller;
    setProgress(0);
    try {
      const { verify, checkDraft } = captureExport(props, signal);
      await verify();
      checkDraft();
      const original = await manager.original(source.job.id);
      checkDraft();
      if (!original || original.id !== source.job.id || original.provenance?.origin !== "ai-generated"
        || "sha256:" + original.provenance.sourceSha256 !== source.job.artifact?.hash) {
        throw new Error("보관 원본과 생성 이력을 확인하지 못했어요. 실행 기록을 다시 읽어 주세요.");
      }
      const { exportGeneratedClips } = await import("./generated-video-export");
      await verify();
      checkDraft();
      const output = await exportGeneratedClips([{ ...original, caption: "" }], signal, (ratio) => {
        if (!runtime.current()) controller.abort();
        if (work.current === controller && !signal.aborted) setProgress(ratio);
      }, { format, outputSettings, includeSourceAudio });
      checkDraft();
      // 출력은 원본의 64MiB 상한보다 클 수 있으므로 컨테이너 서명만 검사한다.
      if (output.size <= 32 || output.type !== "video/" + format || await generatedVideoMime(output.slice(0, 32, output.type)) !== output.type) {
        throw new Error("변환한 영상의 파일 형식을 확인하지 못했어요. 원본은 그대로 보관돼 있어요.");
      }
      await verify();
      checkDraft();
      downloadMotionOriginal(output, `toonstudio-${source.job.id}.${format}`);
      onNotice(format.toUpperCase() + " · " + (includeSourceAudio
        ? t("원본 소리를 포함한 영상 다운로드를 시작했어요.", "Started downloading the video with source audio.")
        : t("무음 영상 다운로드를 시작했어요.", "Started downloading the silent video.")));
    } catch (cause) {
      if (!signal.aborted) throw cause;
      if (work.current === controller && runtime.current()) onNotice(t("영상 변환을 중단했어요. 원본은 그대로 있어요.", "Conversion stopped. The original is unchanged."));
    } finally {
      if (work.current === controller) { work.current = null; setProgress(null); }
    }
  });
  return <div className="min-w-0 space-y-3">
    <p className="text-sm leading-6 text-fg-2">{t("저장한 원본을 유지하고 이 기기에서 새 파일로 변환합니다. 변환한 영상에는 AI 생성 표시가 들어갑니다.", "Convert a copy on this device and keep the stored original. The new video includes an AI disclosure.")}</p>
    <GeneratedVideoOutputControls value={outputSettings} onChange={setOutputSettings} disabled={blocked} />
    <label htmlFor={id} className="block text-sm">{t("변환할 영상의 소리", "Converted video audio")}
      <select id={id} disabled={blocked} className="mt-1 min-h-11 min-w-0 w-full rounded-xl border border-line bg-card px-3 py-2 text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        value={includeSourceAudio ? "source" : "silent"} onChange={(event) => setIncludeSourceAudio(event.target.value !== "silent")}>
        <option value="source">{t("원본 소리 포함", "Include source audio")}</option>
        <option value="silent">{t("무음으로 내보내기", "Export without sound")}</option>
      </select>
    </label>
    <p className="text-sm text-fg-2">{t("소리가 없거나 읽을 수 없으면 변환을 멈춥니다. 소리가 필요 없을 때만 무음을 선택하세요.", "Conversion stops if source audio is missing or unreadable. Choose silent output only if you do not need audio.")}</p>
    {progress === null
      ? <button type="button" className={BUTTON} disabled={blocked || !runtime.manager} onClick={() => void convert()}>{format === "mp4"
        ? t("MP4로 변환해 내려받기", "Convert and download MP4") : t("WebM으로 변환해 내려받기", "Convert and download WebM")}</button>
      : <div className="flex flex-wrap items-center gap-2">
        <progress className="min-w-0 max-w-full" max={1} value={progress} aria-label={t("영상 변환 진행률", "Video conversion progress")} />
        <span className="text-sm tabular-nums">{Math.round(progress * 100)}%</span>
        <button type="button" className={BUTTON} onClick={() => work.current?.abort()}>{t("변환 중단", "Stop conversion")}</button>
      </div>}
  </div>;
}
