import type { CSSProperties, KeyboardEvent, ReactNode } from "react";
import { Link } from "react-router-dom";

import { cn } from "@/shared/lib/utils";

import { PrintStage } from "../core/PrintStage";
import { StatusMark } from "../core/StatusMark";
import { printSlotStyle } from "../core/print-motion-schedule";
import type { Bi, PlateId } from "../core/print-types";
import { usePrintCopy } from "../core/use-print-copy";
import { StageGlyph } from "./StageGlyph";
import type { ProcessLayout, ProcessSelection, ProcessStep } from "./sequence-types";
import { taper } from "./stage-glyph-paint";
import "./process-strip.css";

export interface ProcessStripProps {
  readonly steps: readonly ProcessStep[];
  readonly current?: string;
  readonly done?: readonly string[];
  readonly plate: PlateId;
  readonly layout?: ProcessLayout;
  readonly outputs?: "all" | "current" | "none";
  readonly label: Bi;
  readonly reveal?: "view" | "session" | "none";
  /** 칸을 탭으로 고른다(목록이 tablist 가 된다). */
  readonly selection?: ProcessSelection;
  readonly sessionKey?: string;
  readonly className?: string;
}

const CELL_MS = 220;
const ARROW_MS = 120;
/** 칸 놓임 합계 ≤ 700ms: 마지막 칸 시작 ≤ 480ms, 칸 사이 ≤ 60ms. */
function cellAt(index: number, count: number): number {
  return Math.round(index * Math.min(60, 480 / Math.max(1, count - 1)));
}

const DONE_WORD: Bi = { ko: "끝냄", en: "done" };
const ARROW_PATH = `${taper(1, 7, 19, 7, 2.2)}M15 2.5l6 4.5-6 4.5`;

function Arrow({ at }: { readonly at: number }) {
  return (
    <svg className="ps-arrow pm-grow-x" viewBox="0 0 24 14" aria-hidden="true" focusable="false" style={printSlotStyle({ at, dur: ARROW_MS }) as CSSProperties}>
      <path d={ARROW_PATH} fill="var(--print-ink)" stroke="var(--print-ink)" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/**
 * 화살표로 이은 콘티 칸 — 단계 순서 도식. 지금 칸은 정지한 판 망점 + 굵은 먹 테두리(크기·자리 그대로).
 * 컨테이너 560px 미만에서 칸이 5개 이상이면 두 줄로 접히고, 4개 이하만 가로로 넘긴다.
 */
export function ProcessStrip({
  steps, current, done = [], plate, layout = "row", outputs = "current", label, reveal = "session", selection, sessionKey, className,
}: ProcessStripProps) {
  const { text } = usePrintCopy();
  const roots = layout === "branch" ? steps.filter((step) => !step.parent) : steps;
  const count = roots.length;
  const cols = Math.ceil(count / 2);
  const many = count >= 5;
  const interactive = Boolean(selection) || steps.some((step) => step.href);
  const doneSet = new Set(done);
  const stateOf = (id: string) => (id === (selection?.value ?? current) ? "current" : doneSet.has(id) ? "done" : "todo");

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (!selection) return;
    const keys: Record<string, number> = { ArrowRight: index + 1, ArrowLeft: index - 1, Home: 0, End: count - 1 };
    const target = keys[event.key];
    if (target === undefined) return;
    event.preventDefault();
    const next = roots[(target + count) % count];
    if (!next) return;
    selection.onChange(next.id);
    document.getElementById(selection.tabId(next.id))?.focus();
  };

  const body = (step: ProcessStep, index: number, children: ReactNode) => {
    if (selection) {
      const selected = selection.value === step.id;
      return (
        <button
          type="button"
          role="tab"
          id={selection.tabId(step.id)}
          aria-selected={selected}
          aria-controls={selection.panelId(step.id)}
          tabIndex={selected ? 0 : -1}
          className="ps-body"
          onClick={() => selection.onChange(step.id)}
          onKeyDown={(event) => onKeyDown(event, index)}
        >
          {children}
        </button>
      );
    }
    if (step.href) return <Link to={step.href} className="ps-body" aria-current={step.id === current ? "step" : undefined}>{children}</Link>;
    return <div className="ps-body" aria-current={step.id === current ? "step" : undefined}>{children}</div>;
  };

  const cellContent = (step: ProcessStep, index: number, at: number, last: boolean) => {
    const state = stateOf(step.id);
    const showOutputs = Boolean(step.outputs?.length) && (outputs === "all" || (outputs === "current" && state === "current"));
    return (
      <>
        <span className="ps-panel">
          <StageGlyph id={step.glyph} plate={plate} className="ps-glyph" />
          {state === "done" ? <span className="ps-done" aria-hidden="true"><StatusMark kind="done" size={20} /></span> : null}
          {!last && layout !== "branch" ? <Arrow at={at + 160} /> : null}
        </span>
        <span className="ps-caption">
          <span className="ps-num">{String(index + 1).padStart(2, "0")}</span>{" "}
          <span className="ps-label">{text(step.label)}</span>
          {state === "done" ? <span className="ps-sr"> · {text(DONE_WORD)}</span> : null}
        </span>
        {step.note ? <span className="ps-note">{text(step.note)}</span> : null}
        {showOutputs ? (
          <span className="ps-outputs" data-state={state}>
            {step.outputs?.map((output) => <span key={output.ko}>{text(output)}</span>)}
          </span>
        ) : null}
      </>
    );
  };

  const scrollProps = !interactive && !many
    ? { role: "region", tabIndex: 0, "aria-label": text(label) }
    : {};

  return (
    <PrintStage
      reveal={reveal === "none" ? "action" : reveal}
      budget={reveal === "none" ? "none" : "auto"}
      sessionKey={sessionKey ?? `ps:${steps.map((step) => step.id).join("|")}`}
      plate={plate}
      hideReplay
      className={cn("ps", className)}
      style={{ "--ps-count": count, "--ps-cols": cols } as CSSProperties}
    >
      <div className="ps-frame" data-layout={layout} data-many={many ? "true" : "false"} {...scrollProps}>
        <ol className="ps-list" role={selection ? "tablist" : undefined} aria-label={text(label)}>
          {roots.map((step, index) => {
            const at = cellAt(index, count);
            const children = layout === "branch" ? steps.filter((item) => item.parent === step.id) : [];
            return (
              <li
                key={step.id}
                role={selection ? "presentation" : undefined}
                className="ps-cell pm-set"
                data-state={stateOf(step.id)}
                data-gate={step.gate ? "true" : undefined}
                data-row-end={(index + 1) % cols === 0 ? "true" : undefined}
                style={{ "--ps-i": index, ...printSlotStyle({ at, dur: CELL_MS }) } as CSSProperties}
              >
                {body(step, index, cellContent(step, index, at, index === count - 1))}
                {children.length > 0 ? (
                  <ol className="ps-branch">
                    {children.map((child, childIndex) => (
                      <li key={child.id} className="ps-cell ps-cell--branch" data-state={stateOf(child.id)}>
                        {body(child, count + childIndex, cellContent(child, count + childIndex, at, true))}
                      </li>
                    ))}
                  </ol>
                ) : null}
              </li>
            );
          })}
        </ol>
      </div>
    </PrintStage>
  );
}
