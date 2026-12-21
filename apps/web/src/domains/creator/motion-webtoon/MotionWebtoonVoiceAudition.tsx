import { Square, Volume2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

import { AudioSpectrumMeter } from "@/shared/components/AudioSpectrumMeter";
import { useI18n } from "@/shared/lib/i18n";
import { getVoiceCharacterPreset, type VoiceCharacterPresetId } from "@/shared/voice/voice-character-presets";

export function useMotionVoiceAudition() {
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const lang = useI18n((state) => state.lang);

  useEffect(() => () => {
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
  }, []);

  const stop = useCallback(() => {
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    setActiveKey(null);
  }, []);

  const toggleSpeak = useCallback(
    (key: string, text: string, presetId: VoiceCharacterPresetId) => {
      if (activeKey === key) {
        stop();
        return;
      }
      if (
        typeof window === "undefined"
        || !("speechSynthesis" in window)
        || typeof SpeechSynthesisUtterance === "undefined"
      ) {
        setActiveKey(key);
        window.setTimeout(() => setActiveKey((cur) => (cur === key ? null : cur)), 900);
        return;
      }
      window.speechSynthesis.cancel();
      const preset = getVoiceCharacterPreset(presetId);
      const sample = text.trim()
        || (lang.startsWith("ko")
          ? `${preset.nameKo} 목소리 테스트입니다.`
          : `Testing ${preset.nameEn} voice.`);
      const utterance = new SpeechSynthesisUtterance(sample);
      utterance.lang = lang.startsWith("ko") ? "ko-KR" : "en-US";
      utterance.pitch = preset.pitch;
      utterance.rate = preset.rate;
      utterance.onend = () => setActiveKey((cur) => (cur === key ? null : cur));
      utterance.onerror = () => setActiveKey((cur) => (cur === key ? null : cur));
      setActiveKey(key);
      window.speechSynthesis.speak(utterance);
    },
    [activeKey, lang, stop],
  );

  return { activeKey, toggleSpeak, stop };
}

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
