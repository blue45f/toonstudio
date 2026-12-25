/**
 * 진행 줄: 자리에 사람을 넣은 뒤의 일 다섯 단계(시작 묶음 → 작업 지시서 → 3컷 시안 → 원고 점검 → 확인 영수증).
 * 지금 단계 하나만 펼치고, 끝난 단계는 한 줄 요약 + [고치기]. 순서는 강제하지 않는다. 기록은 이 기기에만.
 */

import { Check } from "lucide-react";
import { useEffect } from "react";
import type { ReactNode } from "react";

import { evaluateThreeCutTrialReadiness } from "../plaza-global-sourcing-bridge";

import { usePlazaCopy } from "./plaza-copy";
import type { PlazaCopyKey } from "./plaza-copy";
import { PROGRESS_STEPS, currentProgressStep, usePlazaProgress } from "./plaza-progress-store";
import type { PlazaProgressRecord } from "./plaza-progress-store";
import type { PlazaActor, PlazaPerson, PlazaPost, PlazaPrimaryId, PlazaSlot, ProgressStep } from "./plaza-types";
import { PlazaStepBrief } from "./steps/PlazaStepBrief";
import { PlazaStepManuscriptCheck } from "./steps/PlazaStepManuscriptCheck";
import { PlazaStepReceipt } from "./steps/PlazaStepReceipt";
import { PlazaStepStarterPack } from "./steps/PlazaStepStarterPack";
import { PlazaStepTrial } from "./steps/PlazaStepTrial";
import { STEP_TEXT_BUTTON } from "./steps/plaza-step-ui";
import type { PlazaStepProps } from "./steps/plaza-step-ui";

export interface PlazaProgressProps {
  readonly post: PlazaPost;
  readonly slot: PlazaSlot;
  readonly assignee: PlazaPerson | undefined;
  readonly actor: PlazaActor;
  readonly primaryId: PlazaPrimaryId | null;
  /** 셸의 주 단추 판정 입력. */
  readonly onCurrentStepChange: (step: ProgressStep | null) => void;
}

const STEP_KEY: Readonly<Record<ProgressStep, PlazaCopyKey>> = { 1: "step.1", 2: "step.2", 3: "step.3", 4: "step.4", 5: "step.5" };

function renderStep(step: ProgressStep, props: PlazaStepProps): ReactNode {
  switch (step) {
    case 1:
      return <PlazaStepStarterPack {...props} />;
    case 2:
      return <PlazaStepBrief {...props} />;
    case 3:
      return <PlazaStepTrial {...props} />;
    case 4:
      return <PlazaStepManuscriptCheck {...props} />;
    default:
      return <PlazaStepReceipt {...props} />;
  }
}

function summaryOf(step: ProgressStep, record: PlazaProgressRecord, isKo: boolean): string {
  const L = (ko: string, en: string) => (isKo ? ko : en);
  switch (step) {
    case 1: {
      if (!record.kit) return "";
      const base = `${record.kit.canvasWidthPx}px · ${record.kit.dpi}dpi · ${record.kit.colorProfile}`;
      return record.kitSaved === "local" ? `${base} · ${L("이 기기에만", "this device only")}` : base;
    }
    case 2:
      return record.brief ? L(`공정 ${record.brief.termIds.length}개 · ${record.brief.cutCount}컷`, `${record.brief.termIds.length} tasks · ${record.brief.cutCount} panels`) : "";
    case 3: {
      const r = evaluateThreeCutTrialReadiness(record.trialChecked);
      return `${r.ready ? L("통과", "Pass") : L("보류", "Hold")} · ${r.passedCount}/${r.totalCount}`;
    }
    case 4:
      return record.checkPassed === true ? L("규격이 맞아요", "Matches the spec") : "";
    default:
      return record.receiptSha ? L(`파일 지문 ${record.receiptSha.slice(0, 12)}…`, `Fingerprint ${record.receiptSha.slice(0, 12)}…`) : "";
  }
}

export function PlazaProgress({ post, slot, assignee, actor, primaryId, onCurrentStepChange }: PlazaProgressProps) {
  const { pc, isKo } = usePlazaCopy();
  const progress = usePlazaProgress(post.postId, slot.slotId);
  const { record, reopen } = progress;
  const current = currentProgressStep(record);

  useEffect(() => {
    onCurrentStepChange(current);
  }, [current, onCurrentStepChange]);
  useEffect(() => () => onCurrentStepChange(null), [onCurrentStepChange]);

  const stepProps: PlazaStepProps = { post, slot, assignee, actor, primaryId, progress };
  const headingId = `plaza-progress-${post.postId}-${slot.slotId}`;

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-2 border-t border-line pt-3" data-testid="plaza-progress">
      <h3 id={headingId} className="text-sm font-medium text-fg">
        {pc("prog.head")}
        {assignee ? (
          <span className="font-normal text-fg-2">
            {" · "}
            <span data-user-content>{assignee.name}</span>
          </span>
        ) : null}
      </h3>
      <ol className="flex flex-col gap-1">
        {PROGRESS_STEPS.map((step, index) => {
          const done = record.done.includes(step);
          const open = step === current;
          const isLast = index === PROGRESS_STEPS.length - 1;
          const state: PlazaCopyKey = open ? "prog.now" : done ? "prog.done" : "prog.next";
          const summary = done && !open ? summaryOf(step, record, isKo) : "";
          return (
            <li
              key={step}
              aria-current={open ? "step" : undefined}
              data-plaza-step={step}
              data-plaza-step-state={open ? "now" : done ? "done" : "next"}
              className={`relative rounded-lg transition-colors duration-150 motion-reduce:transition-none ${
                open ? "border-l-2 border-accent bg-canvas/70 pl-2.5 pr-1" : "pl-2.5 pr-1"
              }`}
            >
              {!isLast ? (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute left-[1.3125rem] top-9 bottom-0 w-px"
                  style={{ backgroundColor: done ? "var(--color-good)" : "var(--color-line)" }}
                />
              ) : null}
              <div className="flex min-h-11 items-center gap-2">
                <button
                  type="button"
                  aria-expanded={open}
                  onClick={() => reopen(step)}
                  className="flex min-h-11 min-w-0 flex-1 items-center gap-3 rounded-lg text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-focus-ring)]"
                >
                  <span aria-hidden="true" className="relative z-[1] flex size-6 shrink-0 items-center justify-center">
                    {done && !open ? (
                      <span
                        className="flex size-6 items-center justify-center rounded-full border"
                        style={{
                          borderColor: "var(--color-good)",
                          backgroundColor: "color-mix(in srgb, var(--color-good) 16%, var(--color-panel))",
                          color: "var(--color-good)",
                        }}
                      >
                        <Check className="size-3.5" strokeWidth={2} />
                      </span>
                    ) : (
                      <span
                        className={`flex size-6 items-center justify-center rounded-full text-xs tabular-nums ${
                          open
                            ? "border border-accent bg-accent-soft font-semibold text-fg"
                            : "border border-dashed border-line-strong bg-panel text-fg-3"
                        }`}
                      >
                        {step}
                      </span>
                    )}
                  </span>
                  <span className={`min-w-0 text-sm [word-break:keep-all] ${open ? "font-semibold text-fg" : "text-fg-2"}`}>{pc(STEP_KEY[step])}</span>
                  <span
                    className={`shrink-0 text-xs ${
                      done && !open ? "font-medium" : open ? "font-medium text-accent" : "text-fg-3"
                    }`}
                    style={done && !open ? { color: "var(--color-good)" } : undefined}
                  >
                    {pc(state)}
                  </span>
                  {summary ? <span className="min-w-0 truncate text-xs text-fg-3 tabular-nums">{summary}</span> : null}
                </button>
                {done && !open ? (
                  <button type="button" className={STEP_TEXT_BUTTON} onClick={() => reopen(step)} aria-label={`${pc("prog.edit")} · ${pc(STEP_KEY[step])}`}>
                    {pc("prog.edit")}
                  </button>
                ) : null}
              </div>
              {open ? <div className="pb-4 pl-2 sm:pl-9">{renderStep(step, stepProps)}</div> : null}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
