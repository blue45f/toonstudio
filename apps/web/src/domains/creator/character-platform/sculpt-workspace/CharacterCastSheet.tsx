import { ArrowLeftRight, Check, Users } from "lucide-react";
import { useRef, useState, type RefObject } from "react";

import { STUDIO_FOCUS_RING } from "../../studio-panel-ui";
import { CharacterCastArrangement } from "./CharacterCastArrangement";
import { CharacterCastRoster } from "./CharacterCastRoster";
import { suggestedCastPose } from "./character-cast-presentation";
import { CharacterEditorSheet } from "./CharacterEditorSheet";

import type { CharacterShaperInspectorProps } from "./character-sculpt-ui-contract";
import type { CharacterShaperDuoSceneState } from "./character-sculpt-duo-scene";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

type Props = {
  readonly setup: NonNullable<CharacterShaperInspectorProps["h"]["castSetup"]>;
  readonly binding: Pick<CharacterShaperInspectorProps["binding"], "commit" | "compareActive" | "busyReason" | "previewEntryId">;
  readonly locked: boolean;
  readonly onDismiss: () => void;
  readonly trigger: RefObject<HTMLButtonElement | null>;
};

export function CharacterCastSheet({ setup, binding, locked, trigger, onDismiss }: Props) {
  const bt = useBilingual("CharacterCastSheet");
  const [draft, setDraft] = useState({ ...setup.state, enabled: true });
  const [step, setStep] = useState<"people" | "positions">("people");
  const [poseChoice, setPose] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);
  const body = useRef<HTMLDivElement>(null);
  const busy = locked || binding.compareActive || Boolean(binding.busyReason || binding.previewEntryId);
  const suggestion = suggestedCastPose(draft);
  const seated = suggestion?.apply.kind === "pose" && suggestion.apply.presetId === "xp_chair_sit";
  // 마주 앉기를 새로 골랐을 때만 권한다. 다시 열어 간격만 바꿀 때는 작가가 다듬은 자세를 지킨다.
  const pose = poseChoice ?? (seated && setup.state.activePackId !== draft.activePackId);

  function edit(next: CharacterShaperDuoSceneState) {
    if (busy) return;
    setError(null);
    setDraft(next);
  }

  function accept() {
    if (busy) return;
    if (pose) {
      const result = suggestion && binding.commit(suggestion);
      if (!result?.ok) {
        setError(result?.reason || bt("추천 자세를 적용할 수 없어요. 주연의 자세를 유지해 주세요.", "Keep the lead's current pose. The suggested pose is unavailable."));
        return;
      }
    }
    setup.update(draft);
    onDismiss();
  }

  function returnToSolo() {
    if (busy) return;
    setup.update({ ...setup.state, enabled: false });
    onDismiss();
  }

  const footer = <div className="grid shrink-0 gap-2 border-t border-line bg-panel p-3">
    {error && <span role="alert" className="text-sm font-medium text-warn">{error}</span>}
    <div className="flex min-w-0 items-center justify-between gap-2">
      <button type="button" disabled={setup.state.enabled && busy} onClick={setup.state.enabled ? returnToSolo : onDismiss}
        className={cn("min-h-11 min-w-11 rounded-xl px-2 text-sm font-semibold text-fg-2 hover:bg-raised", STUDIO_FOCUS_RING)}>
        {setup.state.enabled ? bt("주연만 남기기", "Keep lead only") : bt("취소", "Cancel")}
      </button>
      <button type="button" disabled={busy || (pose && !suggestion)} onClick={accept}
        className={cn("inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-xl bg-accent px-4 text-sm font-bold text-on-accent disabled:cursor-not-allowed", STUDIO_FOCUS_RING)}>
        <Check size={16} aria-hidden />
        {bt(draft.actorCount + "인 구성 적용", "Apply cast of " + draft.actorCount)}
      </button>
    </div>
  </div>;

  return <CharacterEditorSheet kind="cast" label={bt("출연진과 배치", "Cast and positions")}
    triggerRef={trigger} onDismiss={onDismiss} feedback={footer}>
    <div ref={body} data-testid="shaper-duo-scene-panel" className="grid min-w-0 gap-2 sm:gap-3">
      <div role="group" aria-label={bt("편집할 내용", "Edit")} className="sticky top-0 z-10 grid grid-cols-2 gap-1.5 bg-card pb-1 sm:hidden">
        {(["people", "positions"] as const).map(value => {
          const people = value === "people";
          const Icon = people ? Users : ArrowLeftRight;
          return <button type="button" key={value} aria-pressed={step === value}
            onClick={() => {
              setStep(value);
              const scroller = body.current?.parentElement;
              if (scroller) scroller.scrollTop = 0;
            }}
            className={cn("inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-line text-sm font-bold text-fg-2 aria-pressed:border-accent aria-pressed:bg-accent-soft aria-pressed:text-accent", STUDIO_FOCUS_RING)}>
            <Icon size={16} aria-hidden />{people ? bt("인물 고르기", "Cast") : bt("배치 맞추기", "Positions")}
          </button>;
        })}
      </div>
      <div className="grid min-w-0 gap-4 sm:grid-cols-2">
        <div className={cn("min-w-0", step !== "people" && "hidden sm:block")}>
          <h3 className="mb-2 hidden text-sm font-bold sm:block">{bt("출연진", "Cast")}</h3>
          <CharacterCastRoster state={draft} onChange={edit} disabled={busy} />
        </div>
        <div className={cn("min-w-0", step !== "positions" && "hidden sm:block")}>
          <h3 className="mb-2 hidden text-sm font-bold sm:block">{bt("배치", "Positions")}</h3>
          <CharacterCastArrangement state={draft} disabled={busy} withPlacement onChange={edit} />
          <label className="mt-1 flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-line px-2 text-xs font-semibold text-fg">
            <input type="checkbox" checked={pose} disabled={busy || (!suggestion && !pose)}
              className="size-5 shrink-0 accent-accent" onChange={event => { setPose(event.currentTarget.checked); setError(null); }} />
            {seated ? bt("주연도 의자에 앉히기", "Seat the lead too") : bt("주연에게도 추천 자세 적용", "Apply suggested pose to the lead")}
          </label>
        </div>
      </div>
      <p className="text-xs leading-snug text-fg-2">
        <span className="sm:hidden">
          {bt("적용 후 아래의 ‘" + draft.actorCount + "인’으로 새 장면을 여세요.", "Next, tap ×" + draft.actorCount + " to create a scene.")}
        </span>
        <span className="hidden sm:inline">
          {bt("적용 후 ‘" + draft.actorCount + "인 새 장면 만들기’를 누르세요.", "Next, select “Create a scene with " + draft.actorCount + " characters”.")}
        </span>
      </p>
    </div>
  </CharacterEditorSheet>;
}
