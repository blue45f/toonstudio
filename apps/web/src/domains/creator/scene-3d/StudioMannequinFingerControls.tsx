import { ChevronDown, Hand, LockKeyhole, LockKeyholeOpen } from "lucide-react";
import { useId, useState } from "react";

import { STUDIO_MANNEQUIN_FINGER_LABELS, STUDIO_MANNEQUIN_FINGER_NAMES } from "./studio-mannequin-model";
import {
  readMannequinGrip,
  type StudioFingerLockControls,
  type StudioGripTarget,
  type StudioLockedFinger,
} from "./studio-mannequin-finger-locks";
import type { StudioMannequinHandState } from "./studio-mannequin-ecorche-anatomy";
import type { StudioMannequinFigureId } from "./studio-mannequin-scene";

interface FingerControlsProps {
  readonly figure: StudioMannequinFigureId;
  readonly lead: StudioMannequinHandState;
  readonly partner: StudioMannequinHandState | null;
  readonly fingerLocks: StudioFingerLockControls;
  readonly setGrip: (target: StudioGripTarget, value: number, together: boolean) => void;
  readonly sync: boolean;
  readonly onSync: (value: boolean) => void;
  readonly disabled: boolean;
  readonly isKo: boolean;
}

const FINGER_LABELS_EN = { thumb: "Thumb", index: "Index", middle: "Middle", ring: "Ring", little: "Little" };
const FOCUS = "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent";
const buttonClass = (active: boolean) =>
  `flex min-h-11 min-w-11 flex-col items-center justify-center gap-0.5 rounded-lg border text-xs font-semibold ${FOCUS} `
  + (active ? "border-accent bg-accent-soft text-fg" : "border-line bg-card text-fg-2 hover:border-line-strong hover:text-fg");

/** 뷰포트 위에 도구를 띄우지 않고 기존 설정 영역 안에서만 펼친다. */
export function StudioMannequinFingerControls({
  figure, lead, partner, fingerLocks, setGrip, sync, onSync, disabled, isKo,
}: FingerControlsProps) {
  const [expanded, setExpanded] = useState(false);
  const [target, setTarget] = useState<StudioGripTarget>("both");
  const id = useId();
  const { locks, toggle, clear } = fingerLocks;
  const pick = (ko: string, en: string) => isKo ? ko : en;
  const actor = figure === "partner" ? pick("상대", "Partner") : pick("주인공", "Lead");
  const labels = { left: pick("왼손", "Left"), right: pick("오른손", "Right"), both: pick("양손", "Both") };
  const count = [...locks].filter(key => key.startsWith(`${figure}-`)).length;
  const together = Boolean(partner && sync);
  const grip = expanded ? readMannequinGrip(
    partner && together ? [["lead", lead], ["partner", partner]]
      : [[figure, figure === "partner" && partner ? partner : lead]], target, locks,
  ) : null;
  const gripLabel = pick("전체 쥐기", "Grip strength");
  const allLocked = pick("선택한 손가락이 모두 고정됐어요.", "All selected fingers are locked.");

  return (
    <section className="mb-3 min-w-0 rounded-xl border border-line bg-card [word-break:keep-all]">
      <button type="button" aria-expanded={expanded} aria-controls={id} aria-describedby={`${id}-count`}
        aria-label={pick("손가락 고정과 쥐기", "Finger locks and grip")}
        className={`flex min-h-11 w-full flex-wrap items-center gap-1.5 rounded-xl px-2 text-xs text-fg ${FOCUS}`}
        onClick={() => setExpanded(previous => !previous)}>
        <Hand size={15} aria-hidden />
        <span className="font-semibold">{pick("손가락 고정 · 쥐기", "Finger locks & grip")}</span>
        <span id={`${id}-count`} className="ml-auto text-fg-2">
          {actor} · {count}/10
        </span>
        <ChevronDown className={expanded ? "rotate-180" : undefined} size={15} aria-hidden />
      </button>
      <fieldset hidden={!expanded} disabled={disabled} id={id} className="min-w-0 border-0 p-0 disabled:opacity-60">
        {expanded ? (
          <div className="space-y-2 border-t border-line p-2 text-xs leading-relaxed text-fg-2">
            <p>{pick("손가락을 누르면 손 모양을 바꿔도 지금의 굽힘과 벌림이 유지돼요.", "Lock a finger to keep its current bend and spread when changing hand shapes.")}</p>
            {(["left", "right"] as const).map(side => (
              <div key={side} role="group" aria-label={`${actor} ${labels[side]}`}>
                <p className="mb-1 font-semibold text-fg">{actor} · {labels[side]}</p>
                <div className="grid grid-cols-[repeat(auto-fit,minmax(2.75rem,1fr))] gap-1">
                  {STUDIO_MANNEQUIN_FINGER_NAMES.map(finger => {
                    const key: StudioLockedFinger = `${figure}-${side}-${finger}`;
                    const locked = locks.has(key);
                    const name = pick(STUDIO_MANNEQUIN_FINGER_LABELS[finger], FINGER_LABELS_EN[finger]);
                    const Icon = locked ? LockKeyhole : LockKeyholeOpen;
                    return (
                      <button key={finger} type="button" aria-pressed={locked} className={buttonClass(locked)}
                        aria-label={pick(`${actor} ${labels[side]} ${name} 고정`, `Lock ${actor} ${labels[side]} ${name}`)}
                        onClick={() => toggle(key)}>
                        <Icon size={13} aria-hidden />{name}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
            <div className="flex flex-wrap items-center justify-between gap-1">
              <span>{pick(`고정 ${locks.size}개`, `${locks.size} locked`)}</span>
              <button type="button" disabled={!locks.size} onClick={() => clear()}
                className={`min-h-11 min-w-11 rounded-lg px-2 font-semibold text-fg disabled:opacity-60 ${FOCUS}`}>
                {partner ? pick("두 인물 고정 모두 해제", "Unlock both figures") : pick("손가락 고정 모두 해제", "Unlock all fingers")}
              </button>
            </div>
            <div className="border-t border-line pt-2">
              <div className="mb-2 flex items-center justify-between gap-1 font-semibold text-fg">
                <label htmlFor={`${id}-grip`}>{gripLabel}</label>
                <span className="tabular-nums">{grip === null ? pick("고정됨", "Locked") : `${grip}%`}</span>
              </div>
              {partner ? (
                <div role="group" aria-label={pick("쥐기를 조절할 인물", "Grip figures")} className="mb-1 grid grid-cols-2 gap-1">
                  <button type="button" aria-pressed={!together} className={buttonClass(!together)} onClick={() => onSync(false)}>
                    {pick(`${actor}만`, `${actor} only`)}
                  </button>
                  <button type="button" aria-pressed={together} className={buttonClass(together)} onClick={() => onSync(true)}>
                    {pick("두 인물 함께", "Both figures")}
                  </button>
                </div>
              ) : null}
              <div role="group" aria-label={pick("쥐기를 조절할 손", "Grip hands")} className="grid grid-cols-3 gap-1">
                {(["left", "both", "right"] as const).map(side => (
                  <button type="button" key={side} aria-pressed={target === side} className={buttonClass(target === side)}
                    aria-label={pick(`${labels[side]} 쥐기`, `${labels[side]} grip`)} onClick={() => setTarget(side)}>
                    {labels[side]}
                  </button>
                ))}
              </div>
              <input type="range" id={`${id}-grip`} className={`min-h-11 w-full min-w-0 accent-accent ${FOCUS}`}
                min={0} max={100} step={1} value={grip ?? 0} disabled={grip === null}
                aria-valuetext={grip === null ? allLocked : `${grip}%`} aria-describedby={`${id}-hint`}
                onChange={event => setGrip(target, event.currentTarget.valueAsNumber, together)} />
              <p id={`${id}-hint`}>{grip === null ? allLocked : pick("고정하지 않은 손가락의 평균 굽힘이에요. 왼쪽으로 밀면 손을 펴요.", "This is the average bend of unlocked fingers. Slide left to open the hand.")}</p>
              {partner ? <p>{pick("인물 선택은 빠른 손 모양에도 적용돼요.", "The same figures are used for quick hand shapes.")}</p> : null}
            </div>
            <p className="border-t border-line pt-2">{pick("고정은 편집 중에만 유지돼요. ‘모든 관절 초기화’는 선택한 인물의 고정도 풀어요.", "Locks last for this session. Resetting all joints also unlocks the selected figure.")}</p>
          </div>
        ) : null}
      </fieldset>
    </section>
  );
}
