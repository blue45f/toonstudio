import { useEffect, useEffectEvent, useState, type ReactElement } from "react";

import { formatStudioShortcutChord } from "../studio-app-settings";
import { STUDIO_FOCUS_RING } from "../studio-panel-ui";
import { readRecordedChord } from "./studio-shortcut-recorder";
import { useT } from "@/shared/lib/i18n";
import { cn } from "@/shared/lib/utils";

/** 다이얼을 여는 키. 아래 단축키 목록처럼 버튼을 누르고 쓸 키를 눌러 정한다. */
export function StudioQuickDialTriggerField({ chord, onChange, onRecordStart }: {
  readonly chord: string;
  readonly onChange: (chord: string) => void;
  readonly onRecordStart?: () => void;
}): ReactElement {
  const t = useT();
  const [recording, setRecording] = useState(false);
  const shown = recording ? t("studio.settings.shortcuts.recordingState") : formatStudioShortcutChord(chord);

  const record = useEffectEvent((event: KeyboardEvent) => {
    if (event.isComposing || event.keyCode === 229) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    const clear = event.key === "Backspace" || event.key === "Delete";
    const next = clear ? "" : event.key === "Escape" ? chord : readRecordedChord(event);
    if (next === null) return;
    setRecording(false);
    if (next !== chord) onChange(next);
  });

  useEffect(() => {
    if (!recording) return;
    window.addEventListener("keydown", record, true);
    return () => window.removeEventListener("keydown", record, true);
  }, [recording]);

  return (
    <div className="rounded-lg border border-line bg-card px-2.5 py-2 text-xs text-fg-2">
      <span className="font-semibold text-fg">호출 단축키</span>
      <button
        type="button"
        aria-label={`8방향 퀵 다이얼 호출 단축키 ${shown}`}
        aria-pressed={recording}
        onBlur={() => setRecording(false)}
        onClick={() => {
          if (!recording) onRecordStart?.();
          setRecording(!recording);
        }}
        className={cn(
          "mt-1 min-h-11 w-full rounded-lg border border-line-strong bg-panel px-2.5 text-left font-mono text-xs text-fg",
          recording && "ring-2 ring-accent/40",
          STUDIO_FOCUS_RING,
        )}
      >
        {shown}
      </button>
    </div>
  );
}
