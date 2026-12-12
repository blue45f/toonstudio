import { useState } from "react";

import { STUDIO_POSE_SCOPES, isStudioPoseScope, type StudioPoseScope } from "../studio-humanoid-bones";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

const control = "min-h-11 min-w-11 rounded-lg border border-line bg-card px-2 text-xs font-bold text-fg-2 hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-45";

export function StudioVrmPoseClipboard({ disabled, onCopy, onPaste }: {
  disabled: boolean;
  onCopy: () => void;
  onPaste: (scope: StudioPoseScope) => void;
}) {
  const bt = useBilingual("StudioVrmPoseClipboard");
  const [scope, setScope] = useState<StudioPoseScope>("full");
  const labels: Record<StudioPoseScope, string> = {
    full: bt("전신", "Full body"),
    upper: bt("상체", "Upper body"),
    lower: bt("하체", "Lower body"),
    "left-hand": bt("왼손", "Left hand"),
    "right-hand": bt("오른손", "Right hand"),
    "gaze-jaw": bt("시선·턱", "Gaze and jaw"),
  };
  return (
    <div className="mb-3 grid grid-cols-[auto_minmax(0,1fr)_auto] gap-1.5 [word-break:keep-all]">
      <button type="button" disabled={disabled} onClick={onCopy} className={control}
        title={bt("양손과 표정을 포함해 전신 포즈 복사", "Copy full pose with both hands and expression")}>
        {bt("포즈 복사", "Copy pose")}
      </button>
      <select aria-label={bt("붙여넣을 부위", "Paste area")} disabled={disabled}
        className={control} value={scope} onChange={event => {
          const value = event.currentTarget.value;
          if (isStudioPoseScope(value)) setScope(value);
        }}>
        {STUDIO_POSE_SCOPES.map(value => <option key={value} value={value}>{labels[value]}</option>)}
      </select>
      <button type="button" disabled={disabled} onClick={() => onPaste(scope)} className={control}>
        {bt("붙여넣기", "Paste")}
      </button>
    </div>
  );
}
