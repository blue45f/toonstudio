import { useLayoutEffect, useRef, useState } from "react";

import { STUDIO_POSE_SCOPES, isStudioPoseScope, type StudioPoseScope } from "../studio-humanoid-bones";

import { StudioVrmPoseMix } from "./StudioVrmPoseMix";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

const control = "min-h-11 min-w-11 rounded-lg border border-line bg-card px-2 text-xs font-bold text-fg-2 hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-45";

export function StudioVrmPoseClipboard({ disabled, onCopy, onPaste }: {
  disabled: boolean;
  onCopy: () => void;
  onPaste: (scope: StudioPoseScope, percent: number, signal: AbortSignal) => Promise<void>;
}) {
  const bt = useBilingual("StudioVrmPoseClipboard");
  const [scope, setScope] = useState<StudioPoseScope>("full");
  const [percent, setPercent] = useState(100);
  const [reading, setReading] = useState(false);
  const [failed, setFailed] = useState(false);
  const pending = useRef<AbortController | null>(null);
  useLayoutEffect(() => () => pending.current?.abort(), []);
  const blocked = disabled || reading;
  const paste = async () => {
    if (blocked || !percent || pending.current) return;
    const request = new AbortController();
    pending.current = request;
    setReading(true);
    setFailed(false);
    try {
      await onPaste(scope, percent, request.signal);
    } catch {
      if (!request.signal.aborted) setFailed(true);
    } finally {
      pending.current = null;
      if (!request.signal.aborted) setReading(false);
    }
  };
  const labels: Record<StudioPoseScope, string> = {
    full: bt("전신", "Full body"),
    upper: bt("상체", "Upper body"),
    lower: bt("하체", "Lower body"),
    "left-hand": bt("왼손", "Left hand"),
    "right-hand": bt("오른손", "Right hand"),
    "gaze-jaw": bt("시선·턱", "Gaze and jaw"),
  };
  return (
    <div className="mb-3 grid min-w-0 grid-cols-1 gap-1.5 [word-break:keep-all]" aria-busy={reading}>
      <div className="flex min-w-0 flex-wrap gap-1.5">
        <button type="button" disabled={blocked} onClick={onCopy} className={control}
          title={bt("양손과 표정을 포함해 전신 포즈 복사", "Copy full pose with both hands and expression")}>
          {bt("포즈 복사", "Copy pose")}
        </button>
        <select aria-label={bt("붙여넣을 부위", "Paste area")} disabled={blocked}
          className={control + " max-w-full grow basis-32"} value={scope} onChange={event => {
            const value = event.currentTarget.value;
            if (isStudioPoseScope(value)) setScope(value);
          }}>
          {STUDIO_POSE_SCOPES.map(value => <option key={value} value={value}>{labels[value]}</option>)}
        </select>
      </div>
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <div className="min-w-0 grow basis-40">
          <StudioVrmPoseMix source="clipboard" percent={percent} disabled={blocked} onChange={setPercent} />
        </div>
        <button type="button" disabled={blocked || !percent} onClick={paste} className={control + " grow"}>
          {reading ? bt("읽는 중…", "Reading…") : bt("붙여넣기", "Paste")}
        </button>
      </div>
      {failed && <p role="alert" className="text-xs font-semibold text-bad">
        {bt("포즈를 붙여넣지 못했어요. 다시 시도해 주세요.", "Could not paste the pose. Try again.")}
      </p>}
    </div>
  );
}
