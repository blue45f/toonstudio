/**
 * 진행 3 · 3컷 시안: 본 작업 전에 시안 세 컷을 네 가지 기준으로 본다. 다 맞으면 통과, 하나라도 비면 보류.
 */

import { Check } from "lucide-react";

import { THREE_CUT_TRIAL_CHECKLIST, evaluateThreeCutTrialReadiness } from "../../plaza-global-sourcing-bridge";
import { usePlazaCopy } from "../plaza-copy";
import { plazaPrimaryProps } from "../plaza-primary-action";

import { STEP_BUTTON, STEP_NOTE } from "./plaza-step-ui";
import type { PlazaStepProps } from "./plaza-step-ui";

export function PlazaStepTrial({ post, slot, primaryId, progress }: PlazaStepProps) {
  const { isKo, pc } = usePlazaCopy();
  const L = (ko: string, en: string) => (isKo ? ko : en);
  const checked = progress.record.trialChecked;
  const readiness = evaluateThreeCutTrialReadiness(checked);
  const missing = readiness.totalCount - readiness.passedCount;
  const toggle = (id: string) =>
    progress.update({ trialChecked: checked.includes(id) ? checked.filter((item) => item !== id) : [...checked, id] });
  const record = () => (readiness.ready ? progress.complete(3) : progress.keepOpen(3));
  const primary = plazaPrimaryProps(primaryId, "step-3");

  return (
    <div className="flex flex-col gap-3" data-testid="plaza-step-trial">
      <p className={STEP_NOTE}>{L("본 작업 전에 시안 세 컷을 받아 네 가지를 봐요.", "Before the main job, check three sample panels against four points.")}</p>
      <ul className="flex flex-col gap-2">
        {THREE_CUT_TRIAL_CHECKLIST.map((item) => {
          const id = `plaza-trial-${post.postId}-${slot.slotId}-${item.id}`;
          const label = isKo ? item.labelKo : item.labelEn;
          return (
            <li key={item.id}>
              <label htmlFor={id} aria-label={label} className="flex min-h-11 cursor-pointer items-start gap-3 rounded-lg border border-line bg-canvas p-3 transition-colors duration-150 focus-within:border-accent motion-reduce:transition-none">
                <input id={id} type="checkbox" aria-describedby={`${id}-detail`} checked={checked.includes(item.id)} onChange={() => toggle(item.id)} className="mt-0.5 size-5 shrink-0 accent-[var(--color-fg)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-focus-ring)]" />
                <span className="min-w-0 [word-break:keep-all]">
                  <span className="block text-sm text-fg">{label}</span>
                  <span id={`${id}-detail`} className="block text-xs text-fg-3">{isKo ? item.detailKo : item.detailEn}</span>
                </span>
              </label>
            </li>
          );
        })}
      </ul>
      <p data-testid="plaza-trial-readiness-verdict" data-verdict={readiness.ready ? "pass" : "hold"} className="flex items-center gap-2 text-sm text-fg tabular-nums">
        {readiness.ready ? <Check className="size-4 shrink-0" strokeWidth={1.5} aria-hidden="true" /> : <span aria-hidden="true" className="size-4 shrink-0 rounded-full border border-dashed border-line-strong" />}
        {readiness.ready
          ? `${pc("step.trialPass")} · ${readiness.passedCount}/${readiness.totalCount}`
          : `${pc("step.trialHold")} · ${readiness.passedCount}/${readiness.totalCount} · ${L(`${missing}개 남았어요`, `${missing} left`)}`}
      </p>
      <div>
        <button type="button" className={`${STEP_BUTTON} ${primary.className}`} data-plaza-primary={primary["data-plaza-primary"]} onClick={record}>
          {readiness.ready ? L("통과로 남기기", "Record as passed") : L("보류로 남기기", "Record as on hold")}
        </button>
      </div>
    </div>
  );
}
