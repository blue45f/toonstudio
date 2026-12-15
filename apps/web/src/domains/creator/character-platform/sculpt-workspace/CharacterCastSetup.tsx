import { Users } from "lucide-react";
import { useState } from "react";

import { STUDIO_FOCUS_RING } from "../../studio-panel-ui";
import { suggestedCastPose } from "./character-cast-presentation";
import {
  applyDuoPosePackToPrimaryHost, createDefaultDuoSceneState, type CharacterShaperDuoSceneState,
} from "./character-sculpt-duo-scene";
import { CharacterCastArrangement } from "./CharacterCastArrangement";
import { CharacterCastRoster } from "./CharacterCastRoster";
import { InspectorSection } from "./CharacterSculptInspectorParts";

import type { CharacterShaperInspectorProps } from "./character-sculpt-ui-contract";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

type Props = Pick<CharacterShaperInspectorProps, "h"> & {
  readonly binding: Pick<CharacterShaperInspectorProps["binding"], "busyReason" | "compareActive" | "previewEntryId" | "commit">;
  readonly locked: boolean;
};

/** 원고 전환을 사용할 수 없는 독립 작업실에서는 추천 자세만 적용한다. */
export function CharacterCastSetup({ h, binding, locked }: Props) {
  const bt = useBilingual("CharacterCastSetup");
  const [local, setLocal] = useState(createDefaultDuoSceneState);
  const [notice, setNotice] = useState<string | null>(null);
  const setup = h.castSetup;
  const state = setup?.state ?? local;
  const blocked = locked || binding.compareActive || Boolean(binding.previewEntryId || binding.busyReason);
  const update = (next: CharacterShaperDuoSceneState) => {
    if (blocked) return;
    setNotice(null);
    (setup?.update ?? setLocal)(next);
  };
  const applyPose = () => {
    if (blocked) return;
    const entry = suggestedCastPose(state);
    if (!entry) {
      setNotice(bt("이 자세는 선택한 캐릭터에 적용할 수 없어요.", "This pose is unavailable for this character."));
      return;
    }
    if (typeof binding.commit === "function") {
      const result = binding.commit(entry);
      if (!result.ok) {
        setNotice(result.reason || bt("자세를 적용할 수 없어요.", "Can't apply this pose."));
        return;
      }
    } else {
      applyDuoPosePackToPrimaryHost(h, state);
    }
    setNotice(bt("주연의 자세를 바꿨어요.", "Lead pose applied."));
  };

  const control = cn("flex min-h-11 min-w-11 items-center justify-center gap-1 rounded-xl border border-line bg-card px-2 text-xs font-semibold text-fg-2 hover:bg-raised [word-break:keep-all]", STUDIO_FOCUS_RING);
  return <InspectorSection title={bt("함께 연기하기", "Stage a scene")}
    hint={setup ? bt("주연의 현재 자세를 살려 새 배경에 함께 배치해요.", "Bring the cast into a new scene with the lead’s current pose.")
      : bt("원고에서 열면 상대역과 함께 배치할 수 있어요.", "Open from a manuscript to place characters together.")}>
    <div className="grid min-w-0 gap-2" data-testid="shaper-duo-scene-panel">
      <button type="button" className={control} disabled={blocked} aria-pressed={state.enabled}
        onClick={() => update({ ...state, enabled: !state.enabled })}>
        <Users size={15} aria-hidden />
        {state.enabled ? bt("주연만 남기기", "Keep only the lead") : bt("상대역 추가", "Add a partner")}
      </button>
      {state.enabled && <>
        {setup && <CharacterCastRoster state={state} onChange={update} disabled={blocked} />}
        <CharacterCastArrangement state={state} onChange={update} disabled={blocked} withPlacement={Boolean(setup)} />
        <button type="button" className={control} disabled={blocked} onClick={applyPose}>
          {bt("주연에게도 추천 자세 적용", "Apply suggested pose to lead")}
        </button>
        {notice && <p className="text-xs text-fg-2" role="status">{notice}</p>}
      </>}
    </div>
  </InspectorSection>;
}
