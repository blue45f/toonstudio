import { Square, Volume2 } from "lucide-react";

import { AudioSpectrumMeter } from "@/shared/components/AudioSpectrumMeter";
import type { VoiceCharacterPresetId } from "@/shared/voice/voice-character-presets";

export function MotionVoiceAuditionButton({
  auditionKey,
  activeKey,
  text,
  presetId,
  label,
  onToggle,
}: {
  readonly auditionKey: string;
  readonly activeKey: string | null;
  readonly text: string;
  readonly presetId: VoiceCharacterPresetId;
  readonly label: string;
  readonly onToggle: (key: string, text: string, presetId: VoiceCharacterPresetId) => void;
}) {
  const active = activeKey === auditionKey;
  return (
    <button
      type="button"
      onClick={() => onToggle(auditionKey, text, presetId)}
      aria-pressed={active}
      aria-label={label}
      title={label}
      className="mw-btn mw-btn-small inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-1"
    >
      {active ? <Square size={13} aria-hidden="true" /> : <Volume2 size={14} aria-hidden="true" />}
      {active ? <AudioSpectrumMeter active bpm={118} bars={4} mode="speech" size="compact" /> : null}
    </button>
  );
}
