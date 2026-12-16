import { useState } from "react";

import { STUDIO_FOCUS_RING } from "../../studio-panel-ui";
import { STUDIO_VRM_FINGER_NAMES, type StudioVrmFingerName } from "../../vrm/studio-vrm-finger-curl";
import { readStudioVrmFingerSpreadDegrees, studioVrmFingerSpreadControl } from "../../vrm/studio-vrm-hand-poses";
import { CharacterRangeControl } from "./CharacterSculptControls";
import { InspectorSection } from "./CharacterSculptInspectorParts";

import type { CharacterOutputHost } from "./character-sculpt-ui-contract";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

type Side = "left" | "right";

/** 선택한 손가락만 펼쳐 좁은 화면에서도 양손의 같은 마디를 나란히 확인한다. */
export function CharacterFingerSpreadControl({ h, sides, disabled }: {
  readonly h: CharacterOutputHost;
  readonly sides: readonly Side[];
  readonly disabled: boolean;
}) {
  const bt = useBilingual("CharacterFingerSpreadControl");
  const [finger, setFinger] = useState<StudioVrmFingerName>("index");
  if (typeof h.updateFingerSpread !== "function") return null;
  const locked = Boolean(disabled || h.vrmCreativeReadOnly || h.webcamActive || h.isCapturing || h.isThumbnailCapturing);
  const names = {
    thumb: bt("엄지", "Thumb"), index: bt("검지", "Index"), middle: bt("중지", "Middle"),
    ring: bt("약지", "Ring"), little: bt("새끼", "Little"),
  };
  const hint = finger === "middle"
    ? bt("중지는 양수일 때 검지 쪽으로 기울어요.", "Positive values tilt the middle finger toward the index finger.")
    : bt("양수는 벌리고 음수는 모아요. 굽힘은 그대로예요.", "Positive values spread the finger. Negative values bring it in. Curl stays the same.");
  return <InspectorSection title={bt("손가락 벌림", "Finger spread")} collapsible defaultOpen={false} hint={hint}>
    <select aria-label={bt("벌림을 조절할 손가락", "Finger to adjust")} value={finger} disabled={locked}
      className={cn("min-h-11 w-full min-w-0 rounded-lg border border-line bg-panel px-2 text-xs font-bold text-fg disabled:opacity-50", STUDIO_FOCUS_RING)}
      onChange={event => {
        const chosen = STUDIO_VRM_FINGER_NAMES.find(name => name === event.currentTarget.value);
        if (chosen) setFinger(chosen);
      }}>
      {STUDIO_VRM_FINGER_NAMES.map(name => <option key={name} value={name}>{names[name]}</option>)}
    </select>
    {sides.map(side => {
      const { min, max } = studioVrmFingerSpreadControl(side, finger);
      const hand = side === "left" ? bt("왼손", "Left") : bt("오른손", "Right");
      const available = h.canUpdateFingerSpread?.(side, finger) !== false;
      return <CharacterRangeControl key={side + finger} editOwner={h.fingerEditOwner}
        label={hand + " " + names[finger] + " " + bt("벌림", "spread")}
        value={readStudioVrmFingerSpreadDegrees(h.fingerEdits ?? {}, side, finger)}
        min={min} max={max} step={1} defaultValue={0} unit="°" disabled={locked || !available}
        hint={available ? undefined : bt("잠긴 관절이거나 이 모델에 없는 마디예요.", "This joint is locked or missing on this model.")}
        onCommit={value => h.updateFingerSpread?.(side, value, finger)} />;
    })}
  </InspectorSection>;
}
