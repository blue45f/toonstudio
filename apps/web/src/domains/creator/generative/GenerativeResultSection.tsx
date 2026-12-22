import { Box, Download, FileVideo, History, ImageIcon, Plus, Square } from "lucide-react";

import { cn } from "@/shared/lib/utils";

import { generativeMode, inferenceStateLabel } from "./generative-modes";
import { InferenceStepper } from "./GenerativeParts";
import { isInferenceTerminal, type InferenceJob } from "./media-inference-client";
import type { GeneratedResult } from "./useMediaInference";

export interface GenerativeResultSectionProps {
  readonly headingId: string;
  readonly job: InferenceJob | null;
  readonly history: readonly InferenceJob[] | null;
  readonly result: GeneratedResult | null;
  readonly busy: boolean;
  readonly secondaryButtonClass: string;
  readonly bt: (ko: string, en: string) => string;
  readonly onCancel: () => void;
  readonly onLoadResult: () => void;
  readonly onLoadHistory: () => void;
  readonly onSelectJob: (item: InferenceJob) => void;
  readonly onDownloadResult: (blob: Blob, name: string) => void;
  readonly onAddVideoToEditor: (result: GeneratedResult) => void;
  readonly onConvertModelTo2d: (result: GeneratedResult) => void;
}

/**
 * 생성 실험실 미디어 탭의 결과 확인·작업 이어서 확인 패널.
 */
export function GenerativeResultSection({
  headingId,
  job,
  history,
  result,
  busy,
  secondaryButtonClass,
  bt,
  onCancel,
  onLoadResult,
  onLoadHistory,
  onSelectJob,
  onDownloadResult,
  onAddVideoToEditor,
  onConvertModelTo2d,
}: GenerativeResultSectionProps) {
  const resultKind = result?.blob.type.startsWith("video/")
    ? "video"
    : result?.blob.type.startsWith("image/")
      ? "image"
      : result
        ? "model"
        : null;

  return (
    <section aria-labelledby={headingId} className="min-w-0 rounded-3xl border border-line bg-card/85 p-4 sm:p-6">
      <h2 id={headingId} className="mt-1 text-xl font-bold text-fg">
        {bt("결과 확인", "Review the result")}
      </h2>
      {job ? (
        <div className="mt-4 grid gap-3">
          <InferenceStepper state={job.state} />
          <p role="status" className="flex flex-wrap items-center gap-x-2 text-sm font-bold text-fg">
            {bt(inferenceStateLabel(job.state).ko, inferenceStateLabel(job.state).en)}
            <code className="text-xs font-normal text-fg-3">#{job.id.slice(0, 8)}</code>
          </p>
          {job.error ? (
            <p className="rounded-xl border border-bad/40 bg-bad/10 px-3 py-2 text-xs leading-5 text-fg">
              {job.error}
            </p>
          ) : null}
          <div className="flex flex-wrap gap-2">
            {!isInferenceTerminal(job.state) ? (
              <button type="button" className={secondaryButtonClass} onClick={onCancel}>
                <Square size={14} aria-hidden="true" />
                {bt("서버 작업 취소", "Cancel on server")}
              </button>
            ) : null}
            {job.state === "succeeded" && !result ? (
              <button
                type="button"
                className={cn(secondaryButtonClass, "border-accent/50 text-accent")}
                disabled={busy}
                onClick={onLoadResult}
              >
                <Download size={15} aria-hidden="true" />
                {bt("검증된 결과 불러오기", "Load the verified result")}
              </button>
            ) : null}
          </div>
        </div>
      ) : (
        <div className="mt-4 rounded-2xl border border-dashed border-line bg-panel/50 px-4 py-7 text-center">
          <ImageIcon size={26} className="mx-auto text-fg-3" aria-hidden="true" />
          <p className="mt-2 text-sm font-bold text-fg">{bt("아직 생성한 결과가 없어요", "No results yet")}</p>
          <div
            aria-hidden="true"
            className="mt-3 flex flex-wrap items-center justify-center gap-1.5 text-xs font-semibold text-fg-3"
          >
            {[bt("접수", "Received"), bt("대기", "Queued"), bt("생성", "Generating"), bt("완료", "Done")].map(
              (stepLabel, idx) => (
                <span key={stepLabel} className="inline-flex items-center gap-1.5">
                  {idx > 0 ? <span className="text-fg-3/60">→</span> : null}
                  <span className="rounded-full border border-line bg-card/80 px-2.5 py-0.5">
                    {idx + 1}. {stepLabel}
                  </span>
                </span>
              ),
            )}
          </div>
        </div>
      )}

      {result ? (
        <div className="mt-4 grid gap-3">
          <div className="overflow-hidden rounded-2xl border border-line bg-panel">
            {resultKind === "video" ? (
              <video controls muted playsInline src={result.url} className="max-h-[28rem] w-full object-contain" />
            ) : resultKind === "image" ? (
              <img
                src={result.url}
                alt={bt("AI 생성 결과", "AI-generated result")}
                className="max-h-[28rem] w-full object-contain"
              />
            ) : (
              <p className="flex items-center gap-2 p-5 text-sm font-bold text-fg">
                <Box size={18} className="text-accent" aria-hidden="true" />
                {bt(
                  `3D 모델 생성 완료 · ${Math.round(result.blob.size / 1024)}KB`,
                  `3D model ready · ${Math.round(result.blob.size / 1024)} KB`,
                )}
              </p>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={secondaryButtonClass}
              onClick={() =>
                onDownloadResult(
                  result.blob,
                  result.job.artifacts[0]?.name ?? `toonstudio-result-${result.job.id}`,
                )
              }
            >
              <Download size={15} aria-hidden="true" />
              {bt("원본 결과 다운로드", "Download result")}
            </button>
            {resultKind === "video" ? (
              <button
                type="button"
                className={secondaryButtonClass}
                onClick={() => onAddVideoToEditor(result)}
              >
                <Plus size={15} aria-hidden="true" />
                {bt("영상 편집에 추가", "Add to video editor")}
              </button>
            ) : null}
            {resultKind === "model" ? (
              <button
                type="button"
                className={secondaryButtonClass}
                onClick={() => onConvertModelTo2d(result)}
              >
                <FileVideo size={15} aria-hidden="true" />
                {bt("3D 미리보기 · 2D로 다시 변환", "Preview in 3D · convert back to 2D")}
              </button>
            ) : null}
          </div>
        </div>
      ) : null}

      <div className="mt-5 border-t border-line pt-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-fg">{bt("작업 이어서 확인", "Continue a previous job")}</h3>
          <button type="button" className={secondaryButtonClass} onClick={onLoadHistory}>
            <History size={15} aria-hidden="true" />
            {bt("내 작업 목록 불러오기", "Load my jobs")}
          </button>
        </div>
        {history ? (
          history.length ? (
            <ul className="mt-3 grid gap-1.5">
              {history.map((item) => {
                const itemMode = generativeMode(item.kind);
                const itemState = inferenceStateLabel(item.state);
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => onSelectJob(item)}
                      aria-current={job?.id === item.id ? "true" : undefined}
                      className={cn(
                        "flex min-h-11 w-full items-center justify-between gap-3 rounded-xl border px-3 text-left text-xs",
                        job?.id === item.id
                          ? "border-accent bg-accent-soft"
                          : "border-line bg-panel hover:border-line-strong",
                      )}
                    >
                      <span className="font-bold text-fg">{bt(itemMode.title.ko, itemMode.title.en)}</span>
                      <span className="text-fg-3">
                        {bt(itemState.ko, itemState.en)} · #{item.id.slice(0, 8)}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="mt-3 text-xs text-fg-3">{bt("저장된 작업이 없어요.", "No saved jobs.")}</p>
          )
        ) : null}
      </div>
    </section>
  );
}
