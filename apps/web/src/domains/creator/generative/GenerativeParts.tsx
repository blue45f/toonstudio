import { Check, ChevronRight, CircleAlert, ImagePlus, LoaderCircle, RotateCcw } from "lucide-react";
import { useId, useState } from "react";

import { PageExtra } from "@/shared/components/scene/PageExtras";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";
import Link from "@/shared/navigation/router-link";

import { AiStudioConditionList } from "../ai/AiStudioSurfaceNav";
import { AI_HUB_PATH, AI_RUNTIME_ANCHOR } from "../ai/ai-studio-hub";
import {
  GENERATIVE_MODES,
  generativeMode,
  INFERENCE_STEPS,
  inferenceStepIndex,
  type GenerativeMode,
  type GenerativeModeReadiness,
} from "./generative-modes";

import type { InferenceJob, InferenceKind } from "./media-inference-client";
import type { MediaServerProbe } from "./useMediaInference";

const MODE_ART: Readonly<Record<InferenceKind, string>> = {
  "image-to-video": "/brand/ink-tide/jobs/effect.webp",
  "image-to-3d": "/brand/ink-tide/jobs/model.webp",
  "render-to-2d": "/brand/ink-tide/jobs/line.webp",
};

/** 준비 상태는 점과 두세 글자로. 색만으로 알리지 않는다. */
function ReadinessBadge({ readiness }: { readonly readiness: GenerativeModeReadiness }) {
  const bt = useBilingual("GenerativeParts.readiness");
  const label = readiness.state === "ready"
    ? bt("준비됨", "Ready")
    : readiness.state === "checking"
      ? bt("확인 중", "Checking")
      : readiness.state === "offline"
        ? bt("연결 안 됨", "Offline")
        : bt("준비 전", "Not ready");
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-fg-2">
      <span aria-hidden="true" className={cn(
        "size-2 rounded-full",
        readiness.state === "ready" ? "bg-good" : readiness.state === "checking" ? "bg-fg-3" : "border-2 border-warn",
      )} />
      {label}
    </span>
  );
}

/** 변환 방식을 고르는 그림 세 장. 고른 그림에만 테두리를 두른다. */
export function GenerativeModePicker({
  selected,
  readinessOf,
  disabled,
  onSelect,
}: {
  readonly selected: InferenceKind;
  readonly readinessOf: (kind: InferenceKind) => GenerativeModeReadiness;
  readonly disabled: boolean;
  readonly onSelect: (mode: GenerativeMode) => void;
}) {
  const bt = useBilingual("GenerativeModePicker");
  const titleId = useId();
  const current = generativeMode(selected);
  return (
    <section aria-labelledby={titleId}>
      <h2 id={titleId} className="sr-only">{bt("무엇으로 바꿔 볼까요?", "What would you like to create?")}</h2>
      <div className="grid grid-cols-3 gap-3 sm:max-w-2xl sm:gap-5" role="group" aria-label={bt("변환 방식", "Conversion mode")}>
        {GENERATIVE_MODES.map((mode) => {
          const active = mode.kind === selected;
          return (
            <button
              key={mode.kind}
              type="button"
              aria-pressed={active}
              disabled={disabled}
              onClick={() => onSelect(mode)}
              className="flex min-w-0 flex-col items-start text-left focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-55"
            >
              <img
                src={MODE_ART[mode.kind]}
                alt=""
                width={480}
                height={480}
                decoding="async"
                className={cn("aspect-[4/3] w-full object-cover", active && "outline-3 outline-accent")}
              />
              <strong className="mt-2 block text-sm font-bold text-fg">{bt(mode.title.ko, mode.title.en)}</strong>
              <ReadinessBadge readiness={readinessOf(mode.kind)} />
            </button>
          );
        })}
      </div>
      <PageExtra>
        <p className="m-0 text-sm leading-6 text-fg-2">{bt(current.summary.ko, current.summary.en)}</p>
        <p className="m-0 text-sm leading-6 text-fg-2"><b>{bt("넣을 것", "Input")}</b> · {bt(current.input.ko, current.input.en)}</p>
        <p className="m-0 text-sm leading-6 text-fg-2"><b>{bt("받는 것", "Output")}</b> · {bt(current.output.ko, current.output.en)}</p>
      </PageExtra>
    </section>
  );
}

/** 추론 서버 준비 상태와 사용 조건, 준비되지 않았을 때의 대안을 한 카드로 보여준다. */
export function MediaServerStatusCard({
  probe,
  mode,
  readiness,
  onRetry,
}: {
  readonly probe: MediaServerProbe;
  readonly mode: GenerativeMode;
  readonly readiness: GenerativeModeReadiness;
  readonly onRetry: () => void;
}) {
  const bt = useBilingual("MediaServerStatusCard");
  const ready = readiness.state === "ready";
  const headline = probe.phase === "checking"
    ? bt("서버를 확인하고 있어요.", "Checking the ToonStudio inference server…")
    : probe.phase === "failed"
      ? bt("서버에 연결하지 못했어요.", "Couldn't reach the inference server.")
      : ready
        ? bt(`${mode.title.ko} 준비됨`, `${mode.title.en} ready`)
        : bt("아직 준비 중인 방식이에요.", "This mode isn't ready yet.");
  return (
    <section aria-labelledby="generate-server-title" className="space-y-1">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className={cn("shrink-0", ready ? "text-good" : probe.phase === "checking" ? "text-fg-2" : "text-warn")}>
          {probe.phase === "checking"
            ? <LoaderCircle size={20} className="animate-spin motion-reduce:animate-none" aria-hidden="true" />
            : ready ? <Check size={20} aria-hidden="true" /> : <CircleAlert size={20} aria-hidden="true" />}
        </span>
        <h2 id="generate-server-title" className="mr-auto text-sm font-bold text-fg" aria-live="polite">{headline}</h2>
        {probe.phase !== "checking" ? (
          <button
            type="button"
            onClick={onRetry}
            aria-label={bt("다시 확인", "Check again")}
            className="inline-flex size-11 items-center justify-center rounded-lg text-fg-2 hover:bg-raised hover:text-fg focus-visible:outline-2 focus-visible:outline-accent"
          >
            <RotateCcw size={18} aria-hidden="true" />
          </button>
        ) : null}
      </div>
      {probe.phase === "failed" && probe.detail ? <p className="m-0 text-sm text-fg-2">{probe.detail}</p> : null}

      {!ready && probe.phase !== "checking" ? (
        <Link
          href={mode.alternative.href}
          className="inline-flex min-h-11 items-center gap-1 text-sm font-bold text-accent underline underline-offset-4"
        >
          {bt(mode.alternative.label.ko, mode.alternative.label.en)}
          <ChevronRight size={16} aria-hidden="true" />
        </Link>
      ) : null}

      <details className="group border-y border-line">
        <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-2 text-sm font-bold text-fg">
          {bt("비용·로그인·보내는 자료", "Cost, sign-in and data")}
          <ChevronRight size={16} className="transition-transform group-open:rotate-90 motion-reduce:transition-none" aria-hidden="true" />
        </summary>
        {readiness.state === "missing" && readiness.missing.length > 0 ? (
          <p className="m-0 text-sm leading-6 text-fg-2">
            {bt("준비가 필요한 항목", "Missing")}: {readiness.missing.join(", ")}
          </p>
        ) : null}
        <AiStudioConditionList surfaceId="generate" className="pb-3 pt-1" />
        <p className="m-0 pb-3 text-sm leading-6 text-fg-2">
          {bt("실제로 준비된 기능만 실행하고, 유료 서비스로 몰래 바꾸지 않아요. 캐릭터가 똑같이 나온다고 보장하지 않으니 결과를 확인하세요.", "Only features that are really ready run, and nothing silently switches to a paid service. Character likeness isn't guaranteed, so check the result.")}
        </p>
        {!ready && probe.phase !== "checking" ? (
          <Link href={`${AI_HUB_PATH}#${AI_RUNTIME_ANCHOR}`} className="inline-flex min-h-11 items-center gap-1 text-sm font-bold text-accent underline underline-offset-4">
            {bt("내 컴퓨터로 같은 변환 하기", "Run it on my computer")}
            <ChevronRight size={16} aria-hidden="true" />
          </Link>
        ) : null}
      </details>
    </section>
  );
}

/** 끌어 놓기와 클릭 선택을 모두 지원하는 파일 입력. 실제 input을 덮어 키보드 초점이 그대로 보인다. */
export function FileDropZone({
  label,
  hint,
  accept,
  fileName,
  disabled,
  onFile,
}: {
  readonly label: string;
  readonly hint: string;
  readonly accept: string;
  readonly fileName?: string;
  readonly disabled?: boolean;
  readonly onFile: (file: File) => void;
}) {
  const [dragging, setDragging] = useState(false);
  return (
    <div
      onDragOver={(event) => {
        if (disabled) return;
        event.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(event) => {
        event.preventDefault();
        setDragging(false);
        const file = event.dataTransfer.files[0];
        if (file && !disabled) onFile(file);
      }}
      className={cn(
        "relative rounded-2xl border border-dashed transition-colors focus-within:border-accent focus-within:ring-2 focus-within:ring-accent/35",
        dragging ? "border-accent bg-accent-soft" : "border-line-strong bg-canvas/60 hover:border-accent/60",
        disabled && "opacity-60",
      )}
    >
      <label className="flex min-h-28 cursor-pointer flex-col items-center justify-center gap-1 px-4 py-4 text-center">
        <ImagePlus size={22} className="text-accent" aria-hidden="true" />
        <span className="text-sm font-bold text-fg">{fileName ?? label}</span>
        <span className="text-xs leading-5 text-fg-3">{hint}</span>
        <input
          type="file"
          accept={accept}
          disabled={disabled}
          aria-label={label}
          className="absolute inset-0 cursor-pointer opacity-0 disabled:cursor-not-allowed"
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) onFile(file);
          }}
        />
      </label>
    </div>
  );
}

/** 접수 → 대기 → 생성 → 완료 단계를 색과 글자로 함께 보여준다. */
export function InferenceStepper({ state }: { readonly state: InferenceJob["state"] }) {
  const bt = useBilingual("InferenceStepper");
  const current = inferenceStepIndex(state);
  const halted = current === null;
  return (
    <ol className="grid grid-cols-4 gap-1.5" aria-label={bt("생성 진행 단계", "Generation steps")}>
      {INFERENCE_STEPS.map((step, index) => {
        const done = current !== null && index < current;
        const active = current === index;
        const complete = current === 3 && index === 3;
        return (
          <li
            key={step.en}
            aria-current={active ? "step" : undefined}
            className={cn(
              "flex min-w-0 flex-col items-center gap-1 rounded-xl border px-1 py-2 text-center text-xs font-bold",
              complete || done ? "border-good/40 bg-good/10 text-fg" : active ? "border-accent bg-accent-soft text-fg" : "border-line bg-card text-fg-3",
              halted && "opacity-60",
            )}
          >
            <span aria-hidden="true" className={cn(
              "grid size-6 place-items-center rounded-full text-xs",
              complete || done ? "bg-good text-canvas" : active ? "bg-accent text-on-accent" : "bg-raised text-fg-3",
            )}>
              {complete || done ? <Check size={13} /> : index + 1}
            </span>
            <span className="truncate">{bt(step.ko, step.en)}</span>
            <span className="sr-only">
              {complete || done ? bt("완료", "done") : active ? bt("진행 중", "in progress") : bt("대기", "pending")}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
