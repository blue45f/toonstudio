import { ArrowRight, Check, X } from "lucide-react";
import { useState } from "react";

import { LAYOUT_UI_TYPE } from "@/shared/components/layout/layout-tokens";
import { buttonClass } from "@/shared/components/ui/button-utils";
import Link from "@/shared/navigation/router-link";
import { cn } from "@/shared/lib/utils";

export interface FirstRunChecklistStep {
  readonly id: string;
  readonly label: string;
  readonly description?: string;
  readonly href: string;
  readonly done?: boolean;
  /**
   * 완료 판정 방식. "auto"는 실제 기록으로 확인한 값(done)을 그대로 쓰고,
   * "manual"은 확인할 기록이 없어 사용자가 직접 체크한다(이 기기에 기억).
   */
  readonly source?: "auto" | "manual";
}

function manualStorageKey(storageKey: string | undefined): string | null {
  return storageKey ? `${storageKey}:manual` : null;
}

function readManualChecked(storageKey: string | undefined): ReadonlySet<string> {
  const key = manualStorageKey(storageKey);
  if (!key || typeof window === "undefined") return new Set();
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(key) ?? "[]");
    return new Set(Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === "string") : []);
  } catch {
    return new Set();
  }
}

function readSkipped(storageKey: string | undefined): boolean {
  if (!storageKey || typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(storageKey) === "skipped";
  } catch {
    return false;
  }
}

/**
 * 첫 진입 체크리스트 — 단계 목록, 진행 막대, 다음 행동 하나, 건너뛰기.
 * 완료한 단계는 체크와 함께 남고, 아직 안 한 첫 단계만 주 행동으로 강조한다.
 * 건너뛰면 storageKey가 있을 때 이 기기에 기억해 다시 띄우지 않는다.
 * 단계 행과 건너뛰기 버튼은 모두 터치 44px 이상이다.
 * 자동 확인 단계와 직접 체크 단계를 문구로 구분해, 확인 못 한 완료를 단정하지 않는다.
 */
export function FirstRunChecklist({
  title,
  steps,
  skipLabel,
  storageKey,
  onSkip,
  className,
  autoLabel = "자동 확인",
  manualLabel = "직접 체크",
}: {
  readonly title: string;
  readonly steps: readonly FirstRunChecklistStep[];
  readonly skipLabel: string;
  readonly storageKey?: string;
  readonly onSkip?: () => void;
  readonly className?: string;
  readonly autoLabel?: string;
  readonly manualLabel?: string;
}) {
  const [skipped, setSkipped] = useState(() => readSkipped(storageKey));
  const [manualChecked, setManualChecked] = useState(() => readManualChecked(storageKey));
  if (skipped || steps.length === 0) return null;

  const isDone = (step: FirstRunChecklistStep) =>
    step.source === "manual" ? manualChecked.has(step.id) : Boolean(step.done);
  const doneCount = steps.filter(isDone).length;
  const nextStepId = steps.find((step) => !isDone(step))?.id;

  const toggleManual = (stepId: string) => {
    const next = new Set(manualChecked);
    if (next.has(stepId)) next.delete(stepId);
    else next.add(stepId);
    setManualChecked(next);
    const key = manualStorageKey(storageKey);
    if (key) {
      try {
        window.localStorage.setItem(key, JSON.stringify([...next]));
      } catch {
        // 저장할 수 없어도 이번 화면에서는 유지한다.
      }
    }
  };

  const skip = () => {
    if (storageKey) {
      try {
        window.localStorage.setItem(storageKey, "skipped");
      } catch {
        // 저장할 수 없어도 이번 화면에서는 닫는다.
      }
    }
    setSkipped(true);
    onSkip?.();
  };

  return (
    <section
      data-slot="first-run-checklist"
      aria-label={title}
      className={cn("rounded-2xl border border-line bg-panel p-4 text-left sm:p-5", className)}
    >
      <div className="flex items-center gap-3">
        <h3 className={cn("min-w-0 flex-1 text-base", LAYOUT_UI_TYPE.title)}>{title}</h3>
        <span className={LAYOUT_UI_TYPE.meta} aria-hidden="true">
          {doneCount}/{steps.length}
        </span>
        <button
          type="button"
          onClick={skip}
          className={buttonClass({ variant: "quiet", size: "sm", className: "min-h-11 gap-1" })}
        >
          <X size={14} aria-hidden="true" />
          {skipLabel}
        </button>
      </div>
      <div
        role="progressbar"
        aria-label={title}
        aria-valuemin={0}
        aria-valuemax={steps.length}
        aria-valuenow={doneCount}
        className="mt-2 h-1.5 overflow-hidden rounded-full bg-raised"
      >
        <div
          aria-hidden="true"
          className="h-full rounded-full bg-accent transition-[width] duration-200 ease-out-expo motion-reduce:transition-none"
          style={{ width: `${(doneCount / steps.length) * 100}%` }}
        />
      </div>
      <ol className="mt-3 flex flex-col">
        {steps.map((step, index) => {
          const done = isDone(step);
          const isNext = step.id === nextStepId;
          return (
            <li
              key={step.id}
              data-step-source={step.source ?? "auto"}
              className={cn("flex items-center gap-1", index > 0 && "border-t border-line/60")}
            >
              <Link
                href={step.href}
                aria-current={isNext ? "step" : undefined}
                className="flex min-h-11 min-w-0 flex-1 items-center gap-3 rounded-lg px-2 py-2 hover:bg-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    "grid size-6 shrink-0 place-items-center rounded-full border text-xs font-bold tabular-nums",
                    done
                      ? "border-good bg-good text-on-accent"
                      : isNext
                        ? "border-accent bg-accent text-on-accent"
                        : "border-line-strong text-fg-2",
                  )}
                >
                  {done ? <Check size={13} /> : index + 1}
                </span>
                <span className="min-w-0 flex-1">
                  <span className={cn("block text-sm font-semibold [word-break:keep-all]", done ? "text-fg-2" : "text-fg")}>
                    {step.label}
                  </span>
                  {step.description ? (
                    <span className={cn("block", LAYOUT_UI_TYPE.caption)}>{step.description}</span>
                  ) : null}
                  {step.source ? (
                    <span className={cn("mt-0.5 block", LAYOUT_UI_TYPE.caption)}>
                      {step.source === "manual" ? manualLabel : autoLabel}
                    </span>
                  ) : null}
                </span>
                {isNext ? <ArrowRight size={16} aria-hidden="true" className="shrink-0 text-accent" /> : null}
              </Link>
              {step.source === "manual" ? (
                <button
                  type="button"
                  aria-pressed={done}
                  aria-label={`${step.label} ${manualLabel}`}
                  onClick={() => toggleManual(step.id)}
                  className={buttonClass({
                    variant: done ? "solid" : "outline",
                    size: "sm",
                    className: "min-h-11 shrink-0 gap-1",
                  })}
                >
                  {done ? <Check size={14} aria-hidden="true" /> : null}
                  {manualLabel}
                </button>
              ) : null}
            </li>
          );
        })}
      </ol>
    </section>
  );
}

export default FirstRunChecklist;
